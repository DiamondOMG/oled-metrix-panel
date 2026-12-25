#!/usr/bin/env python3
"""
Company OS Worker for Pixel Home AI Studio (96x16 LED Matrix).

Security design:
- Pull-only worker: polls Supabase `panel_items` for pending `ai-job-*` rows.
- Never executes AI-generated code. The LLM outputs a strict JSON drawing spec
  (pixels, rects, lines, circles, sprites) which this script validates and renders
  locally with Pillow into a 96x16 GIF/PNG <= 12 KiB.
"""

from __future__ import annotations

import base64
import io
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw

PANEL_W = 96
PANEL_H = 16
BYTE_LIMIT = 12 * 1024
MAX_FRAMES = 24
MAX_OPS_PER_FRAME = 120

SYSTEM_PROMPT = """You are a pixel-art designer for a 96x16 RGB LED Matrix display.
Return ONLY valid JSON (no markdown fences, no commentary).

Canvas: width={width}, height=16 (coordinates x: 0..{max_x}, y: 0..15).
Black (#000000) means LED off. Use bright, saturated colors that look vivid on an LED matrix.
{mode_instruction}

Output JSON schema:
{{
  "name": "short Thai or English title (<= 24 chars)",
  "fps": 6,
  "frames": [
    {{
      "bg": "#000000",
      "ops": [
        {{"t": "rect", "x": 0, "y": 12, "w": 48, "h": 4, "c": "#0044aa"}},
        {{"t": "px", "x": 10, "y": 4, "c": "#ffffff"}},
        {{"t": "line", "x1": 0, "y1": 0, "x2": 10, "y2": 10, "c": "#ffaa00"}},
        {{"t": "circle", "x": 20, "y": 8, "r": 4, "c": "#ff3366", "fill": true}},
        {{"t": "sprite", "x": 12, "y": 2, "rows": ["..rr..", ".rrrr.", "..rr.."], "pal": {{"r": "#ff2222"}}}}
      ]
    }}
  ]
}}

Rules:
- Keep sprites crisp, recognizable, and well-proportioned within 16 pixels tall.
- For animated GIFs, create 6 to 12 smooth frames with clear motion or blinking lights.
- Never include URLs, code, or extra text outside the JSON object.
"""


def load_env(path: Path) -> None:
    if not path.exists():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def parse_color(value: Any, default: tuple[int, int, int] = (0, 0, 0)) -> tuple[int, int, int]:
    if not isinstance(value, str):
        return default
    m = re.fullmatch(r"#?([0-9a-fA-F]{6})", value.strip())
    if not m:
        return default
    hx = m.group(1)
    return int(hx[0:2], 16), int(hx[2:4], 16), int(hx[4:6], 16)


def clamp_int(val: Any, lo: int, hi: int, default: int = 0) -> int:
    try:
        return max(lo, min(hi, int(round(float(val)))))
    except (TypeError, ValueError):
        return default


def render_frame(frame_spec: dict[str, Any], active_w: int) -> Image.Image:
    bg = parse_color(frame_spec.get("bg"), (0, 0, 0))
    img = Image.new("RGB", (PANEL_W, PANEL_H), (0, 0, 0))
    draw = ImageDraw.Draw(img)
    if bg != (0, 0, 0):
        draw.rectangle([0, 0, active_w - 1, PANEL_H - 1], fill=bg)

    ops = frame_spec.get("ops")
    if not isinstance(ops, list):
        return img

    for op in ops[:MAX_OPS_PER_FRAME]:
        if not isinstance(op, dict):
            continue
        t = op.get("t")
        if t == "px":
            x = clamp_int(op.get("x"), -100, 200)
            y = clamp_int(op.get("y"), -100, 200)
            if 0 <= x < active_w and 0 <= y < PANEL_H:
                img.putpixel((x, y), parse_color(op.get("c"), (255, 255, 255)))
        elif t == "rect":
            x = clamp_int(op.get("x"), -100, 200)
            y = clamp_int(op.get("y"), -100, 200)
            w = clamp_int(op.get("w"), 1, PANEL_W)
            h = clamp_int(op.get("h"), 1, PANEL_H)
            c = parse_color(op.get("c"), (255, 255, 255))
            x1, y1 = max(0, x), max(0, y)
            x2, y2 = min(active_w - 1, x + w - 1), min(PANEL_H - 1, y + h - 1)
            if x1 <= x2 and y1 <= y2:
                draw.rectangle([x1, y1, x2, y2], fill=c)
        elif t == "line":
            x1 = clamp_int(op.get("x1"), 0, active_w - 1)
            y1 = clamp_int(op.get("y1"), 0, PANEL_H - 1)
            x2 = clamp_int(op.get("x2"), 0, active_w - 1)
            y2 = clamp_int(op.get("y2"), 0, PANEL_H - 1)
            draw.line([x1, y1, x2, y2], fill=parse_color(op.get("c"), (255, 255, 255)), width=1)
        elif t == "circle":
            cx = clamp_int(op.get("x"), -20, active_w + 20)
            cy = clamp_int(op.get("y"), -20, PANEL_H + 20)
            r = clamp_int(op.get("r"), 1, 16)
            c = parse_color(op.get("c"), (255, 255, 255))
            box = [cx - r, cy - r, cx + r, cy + r]
            if op.get("fill", True):
                draw.ellipse(box, fill=c)
            else:
                draw.ellipse(box, outline=c)
        elif t == "sprite":
            sx = clamp_int(op.get("x"), -96, 96)
            sy = clamp_int(op.get("y"), -16, 16)
            rows = op.get("rows")
            pal = op.get("pal")
            if not isinstance(rows, list) or not isinstance(pal, dict):
                continue
            color_map = {str(k): parse_color(v) for k, v in pal.items() if isinstance(k, str) and len(k) == 1}
            for ry, row in enumerate(rows[:PANEL_H]):
                if not isinstance(row, str):
                    continue
                for rx, ch in enumerate(row[:PANEL_W]):
                    col = color_map.get(ch)
                    if col is not None:
                        px, py = sx + rx, sy + ry
                        if 0 <= px < active_w and 0 <= py < PANEL_H:
                            img.putpixel((px, py), col)

    # Mask right half when 48px test panel mode is active.
    if active_w < PANEL_W:
        draw.rectangle([active_w, 0, PANEL_W - 1, PANEL_H - 1], fill=(0, 0, 0))
    return img


def encode_media(spec: dict[str, Any], active_w: int, animated: bool, duration_s: float = 3.0) -> tuple[bytes, int, bool]:
    raw_frames = spec.get("frames")
    if not isinstance(raw_frames, list) or not raw_frames:
        raise ValueError("AI spec missing frames")

    frames_rgb = [render_frame(f, active_w) for f in raw_frames[:MAX_FRAMES] if isinstance(f, dict)]
    if not frames_rgb:
        raise ValueError("No valid frames in AI spec")

    if not animated or len(frames_rgb) == 1:
        buf = io.BytesIO()
        frames_rgb[0].save(buf, format="PNG", optimize=True)
        data = buf.getvalue()
        if len(data) > BYTE_LIMIT:
            raise ValueError(f"PNG exceeds 12 KiB ({len(data)} B)")
        return data, 0, False

    target_ms = max(1000, min(15000, round(duration_s * 1000)))

    # Quantize & shrink frame count if needed so GIF always fits <= 12 KiB and matches duration_s.
    frames = frames_rgb
    for colors in (64, 32, 16):
        while len(frames) >= 2:
            delay_ms = max(50, round(target_ms / len(frames)))
            pal_frames = [im.quantize(colors=colors, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE) for im in frames]
            buf = io.BytesIO()
            pal_frames[0].save(
                buf,
                format="GIF",
                save_all=True,
                append_images=pal_frames[1:],
                duration=delay_ms,
                loop=0,
                disposal=2,
                optimize=False,
            )
            data = buf.getvalue()
            if len(data) <= BYTE_LIMIT:
                return data, delay_ms * len(pal_frames), True
            # Drop every second frame if still too big.
            frames = frames[::2]
        frames = frames_rgb[::2] if len(frames_rgb) > 2 else frames_rgb[:2]

    raise ValueError("Generated GIF could not fit within 12 KiB")


def extract_json(text: str) -> dict[str, Any]:
    cleaned = text.strip()
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
    cleaned = re.sub(r"\s*```$", "", cleaned)
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start < 0 or end <= start:
        raise ValueError("AI did not return JSON")
    return json.loads(cleaned[start : end + 1])


def call_ai(prompt: str, active_w: int, animated: bool) -> dict[str, Any]:
    mode_instruction = (
        "Create an animated GIF with 6-12 frames."
        if animated
        else "Create a single crisp still frame (1 frame in frames array)."
    )
    sys_text = SYSTEM_PROMPT.format(width=active_w, max_x=active_w - 1, mode_instruction=mode_instruction)
    full_prompt = f"{sys_text}\n\nUser request: {prompt}"

    provider = os.environ.get("AI_PROVIDER", "agy").strip().lower()

    if provider == "agy":
        agy_bin = os.environ.get("AGY_BIN", str(Path.home() / ".local/bin/agy"))
        cmd = [
            agy_bin,
            "-p", full_prompt,
            "--output-format", "text",
            "--disable-slash-commands",
            "--print-timeout", "90s",
            "--effort", os.environ.get("AGY_EFFORT", "low"),
        ]
        model = os.environ.get("AGY_MODEL", "").strip()
        if model:
            cmd.extend(["--model", model])
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=110,
            check=False,
            cwd="/tmp",
        )
        if proc.returncode != 0:
            raise RuntimeError(f"agy failed: {(proc.stderr or proc.stdout).strip()[:200]}")
        return extract_json(proc.stdout)

    if provider == "gemini_cli":
        cli_bin = os.environ.get("GEMINI_CLI_BIN", "gemini")
        proc = subprocess.run(
            [cli_bin, "-p", full_prompt],
            capture_output=True,
            text=True,
            timeout=120,
            check=False,
        )
        if proc.returncode != 0:
            raise RuntimeError(f"gemini CLI failed: {proc.stderr.strip()[:200]}")
        return extract_json(proc.stdout)

    if provider == "gemini_api":
        api_key = os.environ.get("GEMINI_API_KEY", "").strip()
        if not api_key:
            raise RuntimeError("Missing GEMINI_API_KEY")
        model = os.environ.get("GEMINI_MODEL", "gemini-2.5-flash").strip()
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={urllib.parse.quote(api_key)}"
        payload = {
            "contents": [{"parts": [{"text": full_prompt}]}],
            "generationConfig": {"responseMimeType": "application/json", "temperature": 0.7},
        }
        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=60) as resp:
            result = json.loads(resp.read().decode("utf-8"))
        text = result["candidates"][0]["content"]["parts"][0]["text"]
        return extract_json(text)

    raise RuntimeError(f"Unsupported AI_PROVIDER: {provider}")


class SupabaseClient:
    def __init__(self, url: str, secret_key: str) -> None:
        self.url = url.rstrip("/")
        self.headers = {
            "apikey": secret_key,
            "Authorization": f"Bearer {secret_key}",
            "Content-Type": "application/json",
        }

    def request(self, method: str, path: str, body: Any = None) -> Any:
        data = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(f"{self.url}{path}", data=data, headers=self.headers, method=method)
        with urllib.request.urlopen(req, timeout=20) as resp:
            raw = resp.read()
            return json.loads(raw.decode("utf-8")) if raw else None

    def fetch_pending_jobs(self) -> list[dict[str, Any]]:
        query = "/rest/v1/panel_items?kind=eq.content&item_key=like.ai-job-*&body->>status=eq.pending&select=room_id,kind,item_key,body&limit=5"
        rows = self.request("GET", query)
        return rows if isinstance(rows, list) else []

    def sync_room(self, room_id: str, changes: list[dict[str, Any]]) -> None:
        self.request("POST", "/rest/v1/rpc/panel_sync", {"p_room_id": room_id, "p_changes": changes})


def process_job(db: SupabaseClient, row: dict[str, Any]) -> None:
    room_id = row["room_id"]
    item_key = row["item_key"]
    body = dict(row["body"])
    prompt = str(body.get("prompt", "")).strip()
    active_w = 48 if body.get("width") == 48 else 96
    animated = body.get("animated", True) is not False
    duration_s = float(body.get("duration_s", 3) or 3)
    job_name = str(body.get("name") or prompt[:24]).strip()[:32]

    print(f"[job] {item_key} ({active_w}px, animated={animated}, {duration_s}s): {prompt}", flush=True)

    # Mark processing
    body["status"] = "processing"
    db.sync_room(room_id, [{"kind": "content", "item_key": item_key, "body": body}])

    try:
        spec = call_ai(prompt, active_w, animated)
        media_bytes, ms, is_gif = encode_media(spec, active_w, animated, duration_s)
        mime = "image/gif" if is_gif else "image/png"
        data_url = f"data:{mime};base64,{base64.b64encode(media_bytes).decode('ascii')}"
        asset_key = f"user-ai-{item_key.removeprefix('ai-job-')}"
        final_name = job_name or str(spec.get("name", "AI Art"))[:32]

        body["status"] = "done"
        body["asset_id"] = asset_key
        body["finished_at"] = int(time.time() * 1000)
        body.pop("error", None)

        db.sync_room(
            room_id,
            [
                {
                    "kind": "content",
                    "item_key": asset_key,
                    "body": {
                        "name": final_name,
                        "src": data_url,
                        "ms": ms,
                        "animated": is_gif,
                        "ai_prompt": prompt,
                    },
                },
                {"kind": "content", "item_key": item_key, "body": body},
            ],
        )
        print(f"[done] {item_key} -> {asset_key} ({len(media_bytes)} B)", flush=True)
    except Exception as exc:
        body["status"] = "error"
        body["error"] = str(exc)[:180]
        db.sync_room(room_id, [{"kind": "content", "item_key": item_key, "body": body}])
        print(f"[error] {item_key}: {exc}", flush=True)


def self_test() -> None:
    sample = {
        "name": "Test Heart",
        "fps": 6,
        "frames": [
            {"bg": "#000000", "ops": [{"t": "sprite", "x": 20, "y": 4, "rows": [".r.r.", "rrrrr", ".rrr.", "..r.."], "pal": {"r": "#ff2255"}}]},
            {"bg": "#000000", "ops": [{"t": "sprite", "x": 20, "y": 3, "rows": [".r.r.", "rrrrr", ".rrr.", "..r.."], "pal": {"r": "#ff6699"}}]},
        ],
    }
    data, ms, is_gif = encode_media(sample, 96, True)
    assert is_gif and ms > 0 and len(data) <= BYTE_LIMIT, f"bad gif: {len(data)} B"
    png, png_ms, png_anim = encode_media(sample, 48, False)
    assert not png_anim and png_ms == 0 and len(png) <= BYTE_LIMIT, f"bad png: {len(png)} B"
    print(f"self_test OK: gif={len(data)} B ({ms} ms), png={len(png)} B")


def main() -> None:
    if "--self-test" in sys.argv:
        self_test()
        return

    load_env(Path(__file__).with_name(".env"))
    url = os.environ.get("SUPABASE_URL", "").strip()
    key = os.environ.get("SUPABASE_SECRET_KEY", "").strip()
    poll_s = max(2, int(os.environ.get("POLL_SECONDS", "5")))
    if not url or not key:
        sys.exit("Missing SUPABASE_URL or SUPABASE_SECRET_KEY in worker/.env")

    db = SupabaseClient(url, key)
    print(f"[worker] started (provider={os.environ.get('AI_PROVIDER', 'gemini_api')}, poll={poll_s}s)", flush=True)
    while True:
        try:
            for row in db.fetch_pending_jobs():
                process_job(db, row)
        except urllib.error.URLError as exc:
            print(f"[net] {exc}", flush=True)
        except Exception as exc:
            print(f"[loop] {exc}", flush=True)
        time.sleep(poll_s)


if __name__ == "__main__":
    main()
