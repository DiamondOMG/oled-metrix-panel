-- Run once in a new Supabase project. Only the Next.js server calls these RPCs.
begin;

create table public.panel_rooms (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique check (code_hash ~ '^[0-9a-f]{64}$')
);

create table public.panel_items (
  room_id uuid not null references public.panel_rooms(id) on delete cascade,
  kind text not null check (kind in ('content', 'playlist', 'orders', 'clock', 'game', 'slot')),
  item_key text not null check (length(btrim(item_key)) between 1 and 100),
  body jsonb not null check (jsonb_typeof(body) = 'object'),
  primary key (room_id, kind, item_key),
  check (kind <> 'slot' or item_key in ('1', '2', '3', '4', '5'))
);

alter table public.panel_rooms enable row level security;
alter table public.panel_items enable row level security;
revoke all on public.panel_rooms, public.panel_items from public, anon, authenticated;
grant select, insert on public.panel_rooms to service_role;
grant select, insert, update, delete on public.panel_items to service_role;

-- The server derives the hash from the room code and a server-only secret.
create function public.panel_join(p_code_hash text) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  room uuid;
begin
  insert into public.panel_rooms (code_hash) values (p_code_hash)
    on conflict (code_hash) do nothing;
  select id into strict room from public.panel_rooms where code_hash = p_code_hash;
  return room;
end;
$$;

-- One change per dirty item; explicit JSON null deletes an item. An empty array only reads.
create function public.panel_sync(p_room_id uuid, p_changes jsonb default '[]'::jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  change jsonb;
  snapshot jsonb;
begin
  if jsonb_typeof(p_changes) is distinct from 'array' then
    raise exception 'Expected an array of changes' using errcode = '22023';
  end if;
  -- Serialize writes and their snapshots within this room, not across families.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_room_id::text, 0));
  perform 1 from public.panel_rooms where id = p_room_id;
  if not found then
    raise exception 'Unknown room' using errcode = '22023';
  end if;

  for change in select value from jsonb_array_elements(p_changes) loop
    if jsonb_typeof(change->'kind') is distinct from 'string'
       or jsonb_typeof(change->'item_key') is distinct from 'string'
       or not (change ? 'body') then
      raise exception 'Invalid change' using errcode = '22023';
    end if;
    if change->'body' = 'null'::jsonb then
      delete from public.panel_items
      where room_id = p_room_id and kind = change->>'kind' and item_key = change->>'item_key';
    else
      insert into public.panel_items (room_id, kind, item_key, body)
      values (p_room_id, change->>'kind', change->>'item_key', change->'body')
      on conflict (room_id, kind, item_key) do update set body = excluded.body;
    end if;
  end loop;

  select coalesce(jsonb_agg(jsonb_build_object(
    'kind', kind, 'item_key', item_key, 'body', body
  ) order by kind, item_key), '[]'::jsonb) into snapshot
  from public.panel_items where room_id = p_room_id;
  return snapshot;
end;
$$;

revoke execute on function public.panel_join(text), public.panel_sync(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.panel_join(text), public.panel_sync(uuid, jsonb) to service_role;
commit;
