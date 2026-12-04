#!/usr/bin/env python3
"""
Fast HTTP-Range cherry-picker for AudioCC-Lab/DeepASMR-NSpeech:
Reads ONLY the lightweight text columns (verb, caption, object, audio_id) via HTTP Range
requests, then fetches ONLY the minimal Parquet row groups needed to cover our target
tactile ASMR triggers (tapping, brushing, scratching, rubbing, scraping, writing, cutting,
flipping, pouring, bubbling, crackling, ticking, typing) without downloading 817 MB shards!
"""

from __future__ import annotations

import collections
import json
import re
from pathlib import Path

import fsspec
import pyarrow.parquet as pq

ROOT = Path(r"e:\trae_project")
OUT_DIR = ROOT / "raw_audio" / "deepasmr"
OUT_DIR.mkdir(parents=True, exist_ok=True)

SHARDS = [
    "https://huggingface.co/datasets/AudioCC-Lab/DeepASMR-NSpeech/resolve/main/parquet/test-00000-of-00003.parquet",
    "https://huggingface.co/datasets/AudioCC-Lab/DeepASMR-NSpeech/resolve/main/parquet/test-00001-of-00003.parquet",
]

# Core tactile ASMR triggers we want to complete (compact, high-variety)
TARGET_QUOTAS = {
    "tapping": 4,
    "brushing": 4,
    "rubbing": 3,
    "scraping": 3,
    "writing": 3,
    "cutting": 3,
    "flipping": 3,
    "pouring": 2,
    "bubbling": 2,
    "crackling": 2,
    "tearing": 2,
    "ticking": 2,
    "typing": 2,
    "tinkling": 2,
}


def slugify(text: str) -> str:
    s = re.sub(r"[^a-zA-Z0-9]+", "_", text.strip().lower()).strip("_")
    return s[:48] or "clip"


def main() -> None:
    manifest_path = OUT_DIR / "manifest.json"
    existing_files = []
    existing_ids = set()
    counts = collections.Counter()

    if manifest_path.exists():
        old = json.loads(manifest_path.read_text(encoding="utf-8"))
        for item in old.get("files", []):
            existing_files.append(item)
            existing_ids.add(item.get("audio_id", ""))
            counts[str(item.get("verb", "")).lower()] += 1

    fs = fsspec.filesystem("https", client_kwargs={"headers": {"User-Agent": "aether-fetch"}})
    added = 0

    for url in SHARDS:
        needed_verbs = {v for v, q in TARGET_QUOTAS.items() if counts[v] < q}
        if not needed_verbs:
            break
        print(f"Scanning metadata via HTTP Range: {url.split('/')[-1]} ...", flush=True)
        with fs.open(url, "rb") as f:
            pf = pq.ParquetFile(f)
            print(f"  Row groups: {pf.num_row_groups}, total rows: {pf.metadata.num_rows}", flush=True)

            # Read ONLY lightweight text columns first (<100 KB total!)
            rg_hits = []
            for rg_idx in range(pf.num_row_groups):
                meta_tbl = pf.read_row_group(rg_idx, columns=["audio_id", "verb", "caption", "subject", "object"])
                verbs_in_rg = collections.Counter(
                    str(v).strip().lower() for v in meta_tbl.column("verb").to_pylist()
                )
                matched = {v: verbs_in_rg[v] for v in needed_verbs if verbs_in_rg[v] > 0}
                if matched:
                    rg_hits.append((rg_idx, matched, meta_tbl.num_rows))

            # Sort row groups by how many needed verbs they cover (greedy minimal download!)
            rg_hits.sort(key=lambda x: len(x[1]), reverse=True)
            print(f"  Matched {len(rg_hits)} row groups; cherry-picking minimal set...", flush=True)

            for rg_idx, matched, _ in rg_hits:
                still_needed = {v for v, q in TARGET_QUOTAS.items() if counts[v] < q}
                if not still_needed:
                    break
                if not (still_needed & set(matched.keys())):
                    continue

                print(f"  Fetching row group {rg_idx} for {sorted(still_needed & set(matched.keys()))}...", flush=True)
                tbl = pf.read_row_group(rg_idx)
                seen_obj_in_rg = set()
                for r in tbl.to_pylist():
                    verb = str(r.get("verb", "")).strip().lower()
                    if verb not in TARGET_QUOTAS or counts[verb] >= TARGET_QUOTAS[verb]:
                        continue
                    aid = str(r.get("audio_id", ""))
                    if aid in existing_ids:
                        continue
                    obj = str(r.get("object", "")).strip().lower()
                    if (verb, obj) in seen_obj_in_rg and counts[verb] >= 1:
                        continue

                    audio = r.get("audio")
                    raw_bytes = audio.get("bytes") if isinstance(audio, dict) else (bytes(audio) if isinstance(audio, (bytes, bytearray)) else None)
                    if not raw_bytes or len(raw_bytes) < 50_000:
                        continue

                    caption = str(r.get("caption", verb))
                    counts[verb] += 1
                    seen_obj_in_rg.add((verb, obj))
                    existing_ids.add(aid)

                    fname = f"{verb}__{counts[verb]:02d}__{slugify(caption)}.wav"
                    (OUT_DIR / fname).write_bytes(raw_bytes)
                    existing_files.append({
                        "file": fname,
                        "verb": verb,
                        "caption": caption,
                        "subject": r.get("subject", ""),
                        "object": r.get("object", ""),
                        "audio_id": aid,
                        "bytes": len(raw_bytes),
                    })
                    added += 1

    manifest = {
        "source": "https://huggingface.co/datasets/AudioCC-Lab/DeepASMR-NSpeech",
        "license": "CC-BY-NC-4.0 (Non-commercial research use)",
        "count": len(existing_files),
        "verbs": dict(counts),
        "files": existing_files,
    }
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"DEEPASMR_RANGE_DONE: added={added}, total={len(existing_files)} WAV files across {len(counts)} verbs", flush=True)
    for k, v in counts.most_common():
        print(f"  {k}: {v}", flush=True)


if __name__ == "__main__":
    main()
