#!/usr/bin/env python3
"""
Download curated high-quality open-source ambient/ASMR sounds from remvze/moodist
and inspect AudioCC-Lab/DeepASMR-NSpeech audio quality & trigger categories.
"""

from __future__ import annotations

import concurrent.futures
import json
import urllib.request
from pathlib import Path

ROOT = Path(r"e:\trae_project")
OUT_MOODIST = ROOT / "raw_audio" / "moodist"
OUT_MOODIST.mkdir(parents=True, exist_ok=True)

# 46 curated high-quality sounds from remvze/moodist mapped to our 5 bands
MOODIST_CURATED = [
    # Band A: Nature & Rain
    "public/sounds/nature/river.mp3",
    "public/sounds/nature/waterfall.mp3",
    "public/sounds/nature/droplets.mp3",
    "public/sounds/nature/jungle.mp3",
    "public/sounds/nature/waves.mp3",
    "public/sounds/nature/wind-in-trees.mp3",
    "public/sounds/nature/walk-in-snow.mp3",
    "public/sounds/nature/walk-on-leaves.mp3",
    "public/sounds/nature/walk-on-gravel.mp3",
    "public/sounds/animals/birds.mp3",
    "public/sounds/animals/crickets.mp3",
    "public/sounds/animals/frog.mp3",
    "public/sounds/animals/owl.mp3",
    "public/sounds/animals/seagulls.mp3",
    "public/sounds/animals/whale.mp3",
    "public/sounds/rain/light-rain.mp3",
    "public/sounds/rain/heavy-rain.mp3",
    "public/sounds/rain/rain-on-window.mp3",
    "public/sounds/rain/rain-on-leaves.mp3",
    "public/sounds/rain/rain-on-tent.mp3",
    "public/sounds/rain/rain-on-umbrella.mp3",
    "public/sounds/rain/rain-on-car-roof.mp3",
    "public/sounds/rain/thunder.mp3",
    # Band B: Objects & Tactile ASMR
    "public/sounds/things/keyboard.mp3",
    "public/sounds/things/typewriter.mp3",
    "public/sounds/things/paper.mp3",
    "public/sounds/things/clock.mp3",
    "public/sounds/things/vinyl-effect.mp3",
    "public/sounds/things/slide-projector.mp3",
    "public/sounds/things/boiling-water.mp3",
    "public/sounds/things/bubbles.mp3",
    "public/sounds/things/windshield-wipers.mp3",
    "public/sounds/things/ceiling-fan.mp3",
    # Band C: Indoor & Cozy Places / Transport
    "public/sounds/animals/cat-purring.mp3",
    "public/sounds/places/cafe.mp3",
    "public/sounds/places/library.mp3",
    "public/sounds/places/night-village.mp3",
    "public/sounds/places/temple.mp3",
    "public/sounds/places/underwater.mp3",
    "public/sounds/places/office.mp3",
    "public/sounds/places/laundry-room.mp3",
    "public/sounds/transport/inside-a-train.mp3",
    "public/sounds/transport/train.mp3",
    "public/sounds/transport/rowing-boat.mp3",
    "public/sounds/transport/sailboat.mp3",
    # Band D: Healing Instruments
    "public/sounds/things/wind-chimes.mp3",
    "public/sounds/things/singing-bowl.mp3",
]


def download_one(rel_path: str) -> tuple[str, int, str]:
    url = f"https://raw.githubusercontent.com/remvze/moodist/main/{rel_path}"
    # Keep category prefix in filename: e.g. things__keyboard.mp3
    parts = rel_path.split("/")
    cat = parts[-2]
    fname = f"{cat}__{parts[-1]}"
    dest = OUT_MOODIST / fname
    if dest.exists() and dest.stat().st_size > 1000:
        return (fname, dest.stat().st_size, "cached")
    req = urllib.request.Request(url, headers={"User-Agent": "aether-fetch"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = resp.read()
    dest.write_bytes(data)
    return (fname, len(data), "downloaded")


def main() -> None:
    print(f"Downloading {len(MOODIST_CURATED)} curated Moodist sounds to {OUT_MOODIST}...")
    results = []
    errors = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
        futs = {ex.submit(download_one, p): p for p in MOODIST_CURATED}
        for fut in concurrent.futures.as_completed(futs):
            p = futs[fut]
            try:
                fname, sz, status = fut.result()
                results.append({"file": fname, "source_path": p, "bytes": sz, "status": status})
            except Exception as e:
                errors.append((p, str(e)))

    results.sort(key=lambda x: x["file"])
    total_mb = sum(r["bytes"] for r in results) / (1024 * 1024)
    manifest = {
        "source": "https://github.com/remvze/moodist",
        "license_note": "MIT code; audio curated from CC0 & Pixabay free licenses (non-commercial & open use)",
        "count": len(results),
        "total_mb": round(total_mb, 2),
        "files": results,
    }
    (OUT_MOODIST / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"MOODIST_DONE: {len(results)} files ({total_mb:.2f} MB), errors={len(errors)}")
    for p, err in errors:
        print(f"  ERR {p}: {err}")

    # Inspect AudioCC-Lab/DeepASMR-NSpeech splits & first rows via datasets-server
    print("\nInspecting AudioCC-Lab/DeepASMR-NSpeech schema...")
    try:
        splits_url = "https://datasets-server.huggingface.co/splits?dataset=AudioCC-Lab/DeepASMR-NSpeech"
        splits = json.loads(urllib.request.urlopen(splits_url, timeout=15).read())
        print("SPLITS:", json.dumps(splits.get("splits", [])[:5], ensure_ascii=False))
        if splits.get("splits"):
            sp = splits["splits"][0]
            rows_url = (
                f"https://datasets-server.huggingface.co/rows?"
                f"dataset=AudioCC-Lab/DeepASMR-NSpeech&config={sp['config']}&split={sp['split']}&offset=0&length=5"
            )
            rows = json.loads(urllib.request.urlopen(rows_url, timeout=15).read())
            print("FEATURES:", [f["name"] for f in rows.get("features", [])])
            for r in rows.get("rows", [])[:5]:
                row = r.get("row", {})
                # Print compact metadata without huge arrays
                compact = {k: (v if not isinstance(v, list) else f"[list:{len(v)}]") for k, v in row.items()}
                print("  SAMPLE:", json.dumps(compact, ensure_ascii=False)[:260])
    except Exception as e:
        print("DEEPASMR_INSPECT_ERR:", e)


if __name__ == "__main__":
    main()
