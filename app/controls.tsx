import Image from "next/image";
import { useEffect, useRef, type ReactNode } from "react";
import type { Clip } from "./media";

const paths = {
  back: "M15 5l-7 7 7 7", next: "M9 5l7 7-7 7", close: "M6 6l12 12M6 18 18 6", plus: "M12 4v16M4 12h16",
  upload: "M12 16V3m-5 5 5-5 5 5M3 15v4q0 2 2 2h14q2 0 2-2v-4",
  send: "M21 3 3 10l8 3 3 8 7-18Zm0 0L11 13", check: "m4 12 5 5L20 6",
  bluetooth: "M6 6l12 12-6 4V2l6 4L6 18", cloud: "M6 18h12a4 4 0 0 0 0-8 6.5 6.5 0 0 0-12.5-1A4.5 4.5 0 0 0 6 18Z",
  offline: "M3 3l18 18M8 6a6.5 6.5 0 0 1 10 4 4 4 0 0 1 2 7M5 9a4.5 4.5 0 0 0 1 9h9",
  sync: "M20 11a8 8 0 0 0-14-4L3 10m0-5v5h5m-4 3a8 8 0 0 0 14 4l3-3m0 5v-5h-5",
  settings: "M4 7h5m4 0h7M4 17h10m4 0h2M9 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0M14 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0",
  playlist: "M3 5h17M3 12h9M3 19h7m5-9 7 5-7 5Z",
  gallery: "M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM3 17l5-5 4 4 4-6 5 7M8 8h.1",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18Zm0 4v5l4 2",
  game: "M7 3h10q4 0 4 4v10q0 4-4 4H7q-4 0-4-4V7q0-4 4-4ZM8 8h.3M12 12h.3M16 16h.3",
  orders: "M3 8h14v6q0 5-5 5H8q-5 0-5-5Zm14 1h2a3 3 0 0 1 0 6h-2M7 3v2m4-2v2m4-2v2M3 22h15",
  slots: "M5 4h14q2 0 2 2v10q0 2-2 2H5q-2 0-2-2V6q0-2 2-2Zm3 17h8M7 11h.2m4.6 0h.2m4.6 0h.2",
  play: "M6 4v16l14-8Z", stop: "M5 5h14v14H5Z", text: "M4 8V5h16v3M12 5v15m-4 0h8",
  delete: "M3 6h18M9 6V3h6v3m4 0-1 15H6L5 6m5 4v7m4-7v7", handle: "M5 8h14M5 12h14M5 16h14",
  up: "M5 15l7-7 7 7", down: "M5 9l7 7 7-7", bell: "M3 17h18l-2-4v-3a7 7 0 0 0-14 0v3Zm7 3q2 3 4 0",
  heart: "M12 21 4 13C-2 5 7 0 12 7 17 0 26 5 20 13Z", star: "M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1Z",
  home: "M3 11l9-8 9 8v10h-6v-7H9v7H3Z", edit: "M4 16 17 3l4 4-13 13-5 1Z M14 6l4 4",
  ai: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Zm6 12 .9 2.1L21 18l-2.1.9L18 21l-.9-2.1L15 18l2.1-.9L18 15ZM6 15l.7 1.6L8.3 17l-1.6.7L6 19.3l-.7-1.6L3.7 17l1.6-.7L6 15Z",
};
export type SymbolName = keyof typeof paths;
export function Icon({ name, size = 22 }: { name: SymbolName; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={name === "game" ? 2.4 : 1.85} strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>;
}

export function Screen({ clip, small = false }: { clip?: Clip; small?: boolean }) {
  return <div className={small ? "screen small" : "screen"}>
    {clip && <Image src={clip.src} width={96} height={16} alt={small ? "" : "ตัวอย่างบนป้ายไฟ"} unoptimized loading="eager" />}
  </div>;
}

export function Sheet({ title, close, children, busy }: { title: string; close: () => void; children: ReactNode; busy?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return <dialog ref={dialog} aria-label={title} onCancel={event => { event.preventDefault(); if (!busy) close(); }}>
    <div className="stack">
      <div className="row"><h2 className="grow">{title}</h2><button className="icon" aria-label="ปิด" disabled={busy} onClick={close}><Icon name="close" /></button></div>
      {children}
    </div>
  </dialog>;
}
