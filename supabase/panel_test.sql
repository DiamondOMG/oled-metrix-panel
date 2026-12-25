-- Run in the Supabase SQL Editor after panel_schema.sql. No real room codes.
begin;
do $$
begin
  if has_function_privilege('anon', 'public.panel_join(text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.panel_sync(uuid,jsonb)', 'EXECUTE')
     or has_table_privilege('anon', 'public.panel_items', 'SELECT') then
    raise exception 'Browser role has direct access';
  end if;
end;
$$;
set local role service_role;
do $$
declare
  code text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  room_a uuid := public.panel_join(code);
  room_b uuid := public.panel_join(reverse(code));
  result jsonb;
begin
  if public.panel_join(code) is distinct from room_a or room_a = room_b then
    raise exception 'Room reuse or isolation failed';
  end if;
  perform public.panel_sync(room_a, '[{"kind":"playlist","item_key":"morning","body":{"name":"เช้า"}}]');
  perform public.panel_sync(room_a, '[{"kind":"content","item_key":"cup","body":{"text":"น้ำผึ้ง"}}]');
  result := public.panel_sync(room_a, '[{"kind":"playlist","item_key":"morning","body":{"name":"กาแฟ"}}]');
  if result is distinct from '[{"kind":"content","item_key":"cup","body":{"text":"น้ำผึ้ง"}},{"kind":"playlist","item_key":"morning","body":{"name":"กาแฟ"}}]'::jsonb
     or public.panel_sync(room_b) is distinct from '[]'::jsonb then
    raise exception 'Last write or independent item failed';
  end if;
  begin
    perform public.panel_sync(room_a, '[{"kind":"slot","item_key":"1","body":{}},{"kind":"slot","item_key":"6","body":{}}]');
    raise exception 'Reserved slot accepted';
  exception when check_violation then null;
  end;
  if public.panel_sync(room_a) is distinct from result then
    raise exception 'Partial changes escaped failed batch';
  end if;
  result := public.panel_sync(room_a, '[{"kind":"content","item_key":"cup","body":null}]');
  if jsonb_array_length(result) <> 1 or result->0->>'kind' <> 'playlist' then
    raise exception 'Unexpected deletion';
  end if;
end;
$$;
rollback;
