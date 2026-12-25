import { useState } from "react";
import { Screen } from "./controls";
import type { SceneCategory } from "./default_scenes";
import type { Asset } from "./panel_data";

export const asset_categories: ["all" | SceneCategory, string][] = [
  ["all", "ทั้งหมด"],
  ["festival", "เทศกาล"],
  ["eyes", "ลูกตา"],
  ["mood", "อารมณ์"],
  ["general", "ทั่วไป"],
  ["other", "อื่นๆ"],
];

export function read_pref(key: string): string | null {
  if (typeof window === "undefined") return null;
  try { return window.localStorage.getItem(key); } catch { return null; }
}

export function write_pref(key: string, value: string) {
  if (typeof window === "undefined") return;
  try { window.localStorage.setItem(key, value); } catch {}
}

export function AssetPicker({
  assets,
  selected_id,
  on_pick,
}: {
  assets: Asset[];
  selected_id?: string;
  on_pick: (asset: Asset) => void;
}) {
  const [mine, set_mine] = useState(() => read_pref("panel-picker-tab") === "mine");
  const [cat, set_cat] = useState<"all" | SceneCategory>(() => {
    const saved = read_pref("panel-picker-cat");
    return asset_categories.some(([k]) => k === saved) ? (saved as "all" | SceneCategory) : "all";
  });

  const visible = assets.filter(asset => {
    if (!!asset.custom !== mine) return false;
    if (!mine && cat !== "all") return (asset.category ?? "other") === cat;
    return true;
  });

  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="row" role="group" aria-label="แหล่งสื่อ">
        {[false, true].map(custom => (
          <button
            key={String(custom)}
            type="button"
            aria-pressed={custom === mine}
            className={`chip${custom === mine ? " active" : ""}`}
            onClick={() => {
              set_mine(custom);
              write_pref("panel-picker-tab", custom ? "mine" : "builtin");
            }}
          >
            {custom ? "ของฉัน" : "พร้อมใช้"}
          </button>
        ))}
      </div>
      {!mine && (
        <div className="row wrap" role="group" aria-label="หมวดหมู่" style={{ gap: 6 }}>
          {asset_categories.map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={cat === key}
              className={`chip${cat === key ? " active" : ""}`}
              onClick={() => {
                set_cat(key);
                write_pref("panel-picker-cat", key);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {visible.length ? (
        <div className="tiles">
          {visible.map(asset => (
            <button
              key={asset.id}
              type="button"
              className={`card stack${selected_id === asset.id ? " selected" : ""}`}
              style={{ minWidth: 0, gap: 8 }}
              onClick={() => on_pick(asset)}
            >
              <Screen clip={asset} small />
              <span className="truncate">{asset.name}</span>
            </button>
          ))}
        </div>
      ) : (
        <small className="muted">{mine ? "ยังไม่มีสื่อของฉัน" : "ไม่มีสื่อในหมวดนี้"}</small>
      )}
    </div>
  );
}
