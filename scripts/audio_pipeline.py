#!/usr/bin/env python3
"""
Aether Spatial Artifact — Automated FFmpeg Audio Pipeline & Sound Catalog Generator.

Processes raw audio from:
  - raw_audio/moodist/*.mp3        (47 curated ambient/object/place tracks)
  - raw_audio/github_cc0/*.ogg/wav (11 Blanket beds + 4 CC0 tactile events)
  - raw_audio/deepasmr/*.wav       (15 lossless 48 kHz binaural ASMR triggers)
  - raw_audio/*.mp3                (4 Lyria 3 healing tracks; skips copyrighted ref files)

Outputs:
  - Normalized (-23 LUFS beds / -18 LUFS events, TP <= -1.5 dBTP) seamless-loop .opus + .m4a
  - Unified public/audio/sounds.json manifest (including existing 39 opus + 32 FoleySynth presets)
"""

from __future__ import annotations

import concurrent.futures
import json
import re
import subprocess
from pathlib import Path
from typing import Any

ROOT = Path(r"e:\trae_project")
RAW_DIR = ROOT / "raw_audio"
PUB_AUDIO = ROOT / "public" / "audio"
BEDS_DIR = PUB_AUDIO / "beds"
EVENTS_DIR = PUB_AUDIO / "events"
BEDS_DIR.mkdir(parents=True, exist_ok=True)
EVENTS_DIR.mkdir(parents=True, exist_ok=True)

# Chinese display names & metadata for Moodist tracks
MOODIST_META: dict[str, tuple[str, str, list[str]]] = {
    "nature__river": ("山涧溪流", "nature", ["nature", "water"]),
    "nature__waterfall": ("林间瀑布", "nature", ["nature", "water"]),
    "nature__droplets": ("洞穴水滴", "nature", ["nature", "water", "crisp"]),
    "nature__jungle": ("热带雨林", "nature", ["nature"]),
    "nature__waves": ("远岸海浪", "nature", ["nature", "water"]),
    "nature__wind-in-trees": ("风吹林梢", "nature", ["nature", "wind"]),
    "nature__walk-in-snow": ("雪地漫步", "tactile", ["nature", "crisp"]),
    "nature__walk-on-leaves": ("落叶脚步", "tactile", ["nature", "crisp"]),
    "nature__walk-on-gravel": ("碎石漫步", "tactile", ["nature", "crisp"]),
    "animals__birds": ("林间鸟鸣", "nature", ["nature"]),
    "animals__crickets": ("夏夜蟋蟀", "nature", ["nature"]),
    "animals__frog": ("夏夜蛙鸣", "nature", ["nature"]),
    "animals__owl": ("深夜猫头鹰", "nature", ["nature"]),
    "animals__seagulls": ("海鸥远鸣", "nature", ["nature"]),
    "animals__whale": ("深海鲸歌", "healing", ["nature", "deep"]),
    "animals__cat-purring": ("炉边猫呼噜", "indoor", ["cozy", "asmr"]),
    "rain__light-rain": ("细雨微澜", "nature", ["rain"]),
    "rain__heavy-rain": ("倾盆暴雨", "nature", ["rain"]),
    "rain__rain-on-window": ("雨滴敲窗", "nature", ["rain", "indoor"]),
    "rain__rain-on-leaves": ("雨打芭蕉", "nature", ["rain", "nature"]),
    "rain__rain-on-tent": ("雨打帐篷", "nature", ["rain", "cozy"]),
    "rain__rain-on-umbrella": ("撑伞听雨", "nature", ["rain", "crisp"]),
    "rain__rain-on-car-roof": ("雨打车顶", "indoor", ["rain", "transit"]),
    "rain__thunder": ("远空闷雷", "nature", ["rain", "deep"]),
    "things__keyboard": ("机械键盘", "tactile", ["crisp", "focus", "asmr"]),
    "things__typewriter": ("老式打字机", "tactile", ["crisp", "focus", "asmr"]),
    "things__paper": ("翻阅纸张", "tactile", ["crisp", "asmr"]),
    "things__clock": ("老式挂钟", "tactile", ["crisp", "focus"]),
    "things__vinyl-effect": ("黑胶底噪", "tactile", ["cozy", "warm"]),
    "things__slide-projector": ("老式幻灯机", "tactile", ["crisp", "warm"]),
    "things__boiling-water": ("茶壶煮水", "indoor", ["cozy", "water"]),
    "things__bubbles": ("水中气泡", "tactile", ["water", "crisp"]),
    "things__windshield-wipers": ("雨夜雨刮器", "indoor", ["transit", "crisp"]),
    "things__ceiling-fan": ("老式吊扇", "indoor", ["cozy", "deep"]),
    "things__wind-chimes": ("屋檐风铃", "healing", ["healing", "crisp"]),
    "things__singing-bowl": ("静心颂钵", "healing", ["healing", "deep"]),
    "places__cafe": ("深夜咖啡馆", "indoor", ["cozy", "focus"]),
    "places__library": ("旧图书馆", "indoor", ["cozy", "focus"]),
    "places__night-village": ("静谧夜村", "nature", ["nature", "cozy"]),
    "places__temple": ("古刹钟韵", "healing", ["healing", "cozy"]),
    "places__underwater": ("深海潜流", "healing", ["water", "deep"]),
    "places__office": ("静谧书房", "indoor", ["focus"]),
    "places__laundry-room": ("洗衣房低鸣", "indoor", ["cozy", "deep"]),
    "transport__inside-a-train": ("绿皮夜车车厢", "indoor", ["transit", "deep"]),
    "transport__train": ("铁轨行进", "indoor", ["transit", "deep"]),
    "transport__rowing-boat": ("木舟轻划", "nature", ["water", "cozy"]),
    "transport__sailboat": ("夜海帆船", "nature", ["water", "wind"]),
}

BLANKET_META: dict[str, tuple[str, str, list[str]]] = {
    "blanket__birds": ("清晨林鸟", "nature", ["nature"]),
    "blanket__boat": ("港湾轻舟", "nature", ["water"]),
    "blanket__coffee-shop": ("街角咖啡屋", "indoor", ["cozy", "focus"]),
    "blanket__fireplace": ("木屋壁炉", "nature", ["fire", "cozy"]),
    "blanket__rain": ("绵密夜雨", "nature", ["rain"]),
    "blanket__storm": ("雷雨交加", "nature", ["rain", "deep"]),
    "blanket__stream": ("清泉流水", "nature", ["nature", "water"]),
    "blanket__summer-night": ("夏夜虫鸣", "nature", ["nature"]),
    "blanket__train": ("夜班列车", "indoor", ["transit", "deep"]),
    "blanket__waves": ("夜海潮汐", "nature", ["water"]),
    "blanket__wind": ("山谷夜风", "nature", ["wind"]),
}

LYRIA_META: dict[str, tuple[str, str, list[str], float]] = {
    "Velvet_Bronze_Sanctuary": ("天鹅绒青铜颂钵", "healing", ["healing", "deep", "lyria"], 24.0),
    "Weight_of_Bronze": ("雨夜青铜手碟", "healing", ["healing", "deep", "lyria"], 24.0),
    "Midnight_Felt": ("深夜毛毡轻弦", "healing", ["healing", "warm", "lyria"], 28.0),
    "Bronze_Gravity": ("深空青铜冥想", "healing", ["healing", "deep", "lyria"], 26.0),
}

DEEPASMR_VERB_CN = {
    "painting": ("画笔轻扫", "tactile", ["asmr", "brushing"]),
    "scratching": ("细密刮擦", "tactile", ["asmr", "sensitive_scrape"]),
    "rotating": ("指尖旋转", "tactile", ["asmr", "crisp"]),
    "spraying": ("水雾轻喷", "tactile", ["asmr", "water"]),
    "whispering": ("近场气声轻语", "radio", ["asmr", "sensitive_whisper"]),
}


def slugify(s: str) -> str:
    return re.sub(r"[^a-z0-9_]+", "_", s.lower()).strip("_")


def probe_duration(path: Path) -> float:
    out = subprocess.check_output(
        [
            "ffprobe", "-v", "error",
            "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1",
            str(path),
        ],
        text=True,
    ).strip()
    try:
        return float(out)
    except ValueError:
        return 10.0


def transcode_loop_bed(src: Path, out_base: Path, target_sec: float = 20.0, lufs: float = -23.0, fade_sec: float = 1.4) -> tuple[int, int]:
    """Extract a steady segment, apply equal-power seamless crossfade loop, loudnorm, export Opus + M4A."""
    opus_path = out_base.with_suffix(".opus")
    m4a_path = out_base.with_suffix(".m4a")
    if opus_path.exists() and opus_path.stat().st_size > 2000 and m4a_path.exists() and m4a_path.stat().st_size > 2000:
        return opus_path.stat().st_size, m4a_path.stat().st_size

    dur = probe_duration(src)
    # Choose a middle steady segment if source is long enough
    fade = min(fade_sec, dur * 0.18)
    clip_len = min(target_sec, max(4.0, dur - fade))
    start = max(0.0, min(dur - clip_len - fade, dur * 0.22)) if dur > clip_len + fade + 1.0 else 0.0

    # Seamless crossfade: split [start .. start+clip_len] and [start+clip_len .. start+clip_len+fade],
    # overlap tail onto head with acrossfade or simple fade-in/out if short
    if dur >= clip_len + fade + 0.2:
        filt = (
            f"[0:a]atrim=start={start:.2f}:duration={clip_len + fade:.2f},asetpts=PTS-STARTPTS,"
            f"loudnorm=I={lufs}:TP=-1.5:LRA=11,asplit=2[a][b];"
            f"[a]atrim=start={fade:.2f}:duration={clip_len:.2f},asetpts=PTS-STARTPTS[main];"
            f"[b]atrim=start=0:duration={fade:.2f},asetpts=PTS-STARTPTS[head];"
            f"[main][head]acrossfade=d={fade:.2f}:c1=tri:c2=tri,atrim=duration={clip_len:.2f}[out]"
        )
    else:
        filt = (
            f"[0:a]atrim=start=0:duration={clip_len:.2f},asetpts=PTS-STARTPTS,"
            f"afade=t=in:st=0:d={fade*0.5:.2f},afade=t=out:st={max(0.1, clip_len - fade*0.5):.2f}:d={fade*0.5:.2f},"
            f"loudnorm=I={lufs}:TP=-1.5:LRA=11[out]"
        )

    # Primary: 48 kHz stereo Opus 64 kbps
    subprocess.run(
        [
            "ffmpeg", "-y", "-v", "error", "-i", str(src),
            "-filter_complex", filt, "-map", "[out]",
            "-ar", "48000", "-ac", "2", "-c:a", "libopus", "-b:a", "64k", "-vbr", "on",
            str(opus_path),
        ],
        check=True,
    )
    # Safari fallback: 48 kHz stereo AAC-LC 64 kbps (.m4a)
    subprocess.run(
        [
            "ffmpeg", "-y", "-v", "error", "-i", str(opus_path),
            "-ar", "48000", "-ac", "2", "-c:a", "aac", "-b:a", "64k", "-movflags", "+faststart",
            str(m4a_path),
        ],
        check=True,
    )
    return opus_path.stat().st_size, m4a_path.stat().st_size


def transcode_event(src: Path, out_base: Path, lufs: float = -18.0) -> tuple[int, int]:
    """Transcode short tactile event to 48 kHz mono Opus 48 kbps + M4A fallback."""
    opus_path = out_base.with_suffix(".opus")
    m4a_path = out_base.with_suffix(".m4a")
    if opus_path.exists() and opus_path.stat().st_size > 500 and m4a_path.exists():
        return opus_path.stat().st_size, m4a_path.stat().st_size

    filt = f"loudnorm=I={lufs}:TP=-1.5:LRA=9,silenceremove=stop_periods=-1:stop_duration=0.35:stop_threshold=-55dB"
    subprocess.run(
        [
            "ffmpeg", "-y", "-v", "error", "-i", str(src),
            "-af", filt, "-ar", "48000", "-ac", "1", "-c:a", "libopus", "-b:a", "48k",
            str(opus_path),
        ],
        check=True,
    )
    subprocess.run(
        [
            "ffmpeg", "-y", "-v", "error", "-i", str(opus_path),
            "-ar", "48000", "-ac", "1", "-c:a", "aac", "-b:a", "48k", "-movflags", "+faststart",
            str(m4a_path),
        ],
        check=True,
    )
    return opus_path.stat().st_size, m4a_path.stat().st_size


def build_synth_entries() -> list[dict[str, Any]]:
    """32 zero-byte procedural FoleySynth presets (4 existing + 28 new ASMR triggers)."""
    specs = [
        # Existing 4
        ("synth_ratchet", "精密棘轮刻度", "tactile", ["crisp"], 0.45),
        ("synth_wood_crackle", "炉火火星爆裂", "nature", ["fire", "crisp"], 0.55),
        ("synth_raindrop", "合成雨滴轻落", "nature", ["rain", "water"], 0.45),
        ("synth_radio_sweep", "短波调台静电", "radio", ["warm"], 0.40),
        # 8 Tactile Tapping
        ("synth_tap_hollow_wood", "空心木块轻敲", "tactile", ["asmr", "crisp", "tapping"], 0.65),
        ("synth_tap_solid_wood", "实木桌面指敲", "tactile", ["asmr", "crisp", "tapping"], 0.60),
        ("synth_tap_glass", "指甲轻敲玻璃杯", "tactile", ["asmr", "crisp", "tapping"], 0.55),
        ("synth_tap_ceramic", "陶瓷茶杯轻碰", "tactile", ["asmr", "crisp", "tapping"], 0.55),
        ("synth_tap_metal", "细金属轻叮", "tactile", ["asmr", "crisp", "tapping"], 0.45),
        ("synth_tap_bamboo", "空心竹筒轻敲", "tactile", ["asmr", "crisp", "tapping"], 0.60),
        ("synth_tap_desk", "指腹慢敲书桌", "tactile", ["asmr", "tapping"], 0.60),
        ("synth_tap_keycap", "机械键帽咔嗒", "tactile", ["asmr", "crisp", "focus"], 0.55),
        # 6 Friction, Paper & Binaural Ear-Care
        ("synth_pencil_write", "铅笔沙沙写字", "tactile", ["asmr", "focus", "brushing"], 0.60),
        ("synth_pen_scratch", "钢笔划过纸面", "tactile", ["asmr", "focus", "sensitive_scrape"], 0.55),
        ("synth_page_turn", "旧书轻柔翻页", "tactile", ["asmr", "crisp", "focus"], 0.60),
        ("synth_ear_brush", "双耳鹅毛棒采耳", "tactile", ["asmr", "brushing", "ear_care"], 0.72),
        ("synth_ear_cotton", "耳道大棉棒揉擦", "tactile", ["asmr", "brushing", "ear_care"], 0.72),
        ("synth_kraft_crinkle", "揉搓牛皮纸", "tactile", ["asmr", "crisp", "sensitive_scrape"], 0.55),
        # 4 Clock & Mechanical
        ("synth_clock_tick", "老式挂钟滴答", "tactile", ["focus", "crisp"], 0.55),
        ("synth_pocket_watch", "怀表细密秒针", "tactile", ["focus", "crisp"], 0.45),
        ("synth_typewriter_bell", "打字机回车叮响", "tactile", ["crisp", "warm"], 0.50),
        ("synth_vinyl_pop", "黑胶随机爆豆", "tactile", ["warm", "cozy"], 0.50),
        # 6 Healing Harmonics
        ("synth_bowl_low", "藏式大颂钵低音", "healing", ["healing", "deep"], 0.65),
        ("synth_bowl_mid", "青铜颂钵中音", "healing", ["healing", "deep"], 0.60),
        ("synth_bowl_high", "铜磬清透泛音", "healing", ["healing", "crisp"], 0.50),
        ("synth_chime_glass", "玻璃风铃轻摇", "healing", ["healing", "crisp"], 0.55),
        ("synth_chime_bamboo", "竹筒风铃慢撞", "healing", ["healing", "warm"], 0.58),
        ("synth_handpan_note", "手碟稀疏单音", "healing", ["healing", "deep"], 0.60),
        # 4 Water & Nature Micro-events
        ("synth_eaves_drop", "屋檐深水滴落", "nature", ["water", "crisp"], 0.55),
        ("synth_tea_pour", "茶壶倾倒气泡", "indoor", ["water", "cozy"], 0.58),
        ("synth_distant_thunder", "远山低频闷雷", "nature", ["rain", "deep"], 0.55),
        ("synth_pine_gust", "松林阵风拂过", "nature", ["wind", "nature"], 0.52),
    ]
    return [
        {
            "id": sid,
            "name": name,
            "type": "synth",
            "category": cat,
            "synthPreset": sid,
            "defaultGain": gain,
            "tags": tags,
        }
        for sid, name, cat, tags, gain in specs
    ]


def main() -> None:
    jobs: list[tuple[str, Path, Path, str, dict[str, Any]]] = []

    # 1. Existing 9 beds (kept untouched)
    existing_beds = [
        ("fire", "炉火底燃", "/audio/beds/fire_bed", "nature", ["fire", "cozy"], 0.78),
        ("rainLight", "微雨沾檐", "/audio/beds/rain_light_bed", "nature", ["rain"], 0.56),
        ("rainMid", "雨夜敲窗", "/audio/beds/rain_bed", "nature", ["rain"], 0.62),
        ("rainHeavy", "倾盆水帘", "/audio/beds/rain_heavy_bed", "nature", ["rain"], 0.60),
        ("windTrees", "夜风拂林", "/audio/beds/wind_trees_bed", "nature", ["wind", "nature"], 0.46),
        ("wind", "山风穿雾", "/audio/beds/wind_bed", "nature", ["wind"], 0.42),
        ("windHowl", "朔风呼啸", "/audio/beds/wind_howl_bed", "nature", ["wind"], 0.48),
        ("sea", "夜海潮涌", "/audio/beds/sea_bed", "nature", ["water"], 0.70),
        ("vinyl", "房间暖底噪", "/audio/beds/room_tone", "indoor", ["warm", "cozy"], 0.18),
    ]
    catalog: list[dict[str, Any]] = []
    for sid, name, src_base, cat, tags, gain in existing_beds:
        catalog.append({
            "id": sid,
            "name": name,
            "type": "bed",
            "category": cat,
            "srcBase": src_base,
            "hasM4a": False,
            "defaultGain": gain,
            "tags": tags,
        })

    # 2. Moodist 47 tracks -> seamless loop beds
    for mp3 in sorted((RAW_DIR / "moodist").glob("*.mp3")):
        stem = mp3.stem
        if stem not in MOODIST_META:
            continue
        name, cat, tags = MOODIST_META[stem]
        sid = "m_" + slugify(stem.split("__", 1)[-1])
        out_base = BEDS_DIR / sid
        jobs.append((
            "bed", mp3, out_base, "20",
            {
                "id": sid, "name": name, "type": "bed", "category": cat,
                "srcBase": f"/audio/beds/{sid}", "hasM4a": True, "defaultGain": 0.62, "tags": tags,
            },
        ))

    # 3. GitHub CC0 Blanket (11 beds) + sound-cc0 (4 tactile events)
    for f in sorted((RAW_DIR / "github_cc0").glob("*")):
        if f.suffix.lower() == ".ogg" and f.stem in BLANKET_META:
            name, cat, tags = BLANKET_META[f.stem]
            sid = "b_" + slugify(f.stem.replace("blanket__", ""))
            out_base = BEDS_DIR / sid
            jobs.append((
                "bed", f, out_base, "20",
                {
                    "id": sid, "name": name, "type": "bed", "category": cat,
                    "srcBase": f"/audio/beds/{sid}", "hasM4a": True, "defaultGain": 0.60, "tags": tags,
                },
            ))
        elif f.suffix.lower() == ".wav" and f.stem.startswith("cc0__"):
            sid = "c_" + slugify(f.stem.replace("cc0__", ""))
            out_base = EVENTS_DIR / sid
            cn_map = {"c_bell1": "清脆铜铃", "c_metal1": "金属轻敲", "c_steel1": "钢片微响", "c_switch1": "机械开关咔嗒"}
            jobs.append((
                "event", f, out_base, "0",
                {
                    "id": sid, "name": cn_map.get(sid, sid), "type": "event", "category": "tactile",
                    "srcBase": f"/audio/events/{sid}", "hasM4a": True, "defaultGain": 0.55, "tags": ["asmr", "crisp"],
                },
            ))

    # 4. DeepASMR-NSpeech 15 lossless 48kHz stereo triggers -> 10s binaural loops
    for wav in sorted((RAW_DIR / "deepasmr").glob("*.wav")):
        verb = wav.stem.split("__")[0]
        idx = wav.stem.split("__")[1] if "__" in wav.stem else "01"
        base_cn, cat, tags = DEEPASMR_VERB_CN.get(verb, (verb, "tactile", ["asmr"]))
        sid = f"a_{slugify(verb)}_{idx}"
        out_base = BEDS_DIR / sid
        jobs.append((
            "bed", wav, out_base, "10",
            {
                "id": sid, "name": f"{base_cn} {idx}", "type": "bed", "category": cat,
                "srcBase": f"/audio/beds/{sid}", "hasM4a": True, "defaultGain": 0.66, "tags": tags,
            },
        ))

    # 5. Lyria 3 4 healing tracks (explicitly allowlisted, skipping any non-allowlisted reference audio)
    for stem, (name, cat, tags, sec) in LYRIA_META.items():
        mp3 = RAW_DIR / f"{stem}.mp3"
        if not mp3.exists():
            continue
        sid = "l_" + slugify(stem)
        out_base = BEDS_DIR / sid
        jobs.append((
            "bed", mp3, out_base, str(sec),
            {
                "id": sid, "name": name, "type": "bed", "category": cat,
                "srcBase": f"/audio/beds/{sid}", "hasM4a": True, "defaultGain": 0.68, "tags": tags,
            },
        ))

    print(f"Processing {len(jobs)} raw audio jobs with 6 parallel FFmpeg workers...", flush=True)
    opus_total = 0
    m4a_total = 0
    errors = []

    def run_job(job):
        kind, src, out_base, sec_str, entry = job
        if kind == "bed":
            sec = float(sec_str)
            lufs = -18.0 if entry["id"].startswith("a_") else -23.0
            op_sz, m4_sz = transcode_loop_bed(src, out_base, target_sec=sec, lufs=lufs)
        else:
            op_sz, m4_sz = transcode_event(src, out_base, lufs=-18.0)
        return entry, op_sz, m4_sz

    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
        futs = [ex.submit(run_job, j) for j in jobs]
        for fut in concurrent.futures.as_completed(futs):
            try:
                entry, op_sz, m4_sz = fut.result()
                entry["opusBytes"] = op_sz
                catalog.append(entry)
                opus_total += op_sz
                m4a_total += m4_sz
            except Exception as e:
                errors.append(str(e))

    # Add 32 procedural FoleySynth entries
    catalog.extend(build_synth_entries())

    # Sort deterministically by type then id
    catalog.sort(key=lambda x: (x["type"], x["category"], x["id"]))

    sounds_json = {
        "version": 1,
        "count": len(catalog),
        "bedsCount": sum(1 for x in catalog if x["type"] == "bed"),
        "eventsCount": sum(1 for x in catalog if x["type"] == "event"),
        "synthsCount": sum(1 for x in catalog if x["type"] == "synth"),
        "sounds": catalog,
    }
    out_json = PUB_AUDIO / "sounds.json"
    out_json.write_text(json.dumps(sounds_json, indent=2, ensure_ascii=False), encoding="utf-8")

    # Quality Gate summary
    existing_opus_bytes = sum(p.stat().st_size for p in PUB_AUDIO.rglob("*.opus"))
    print(f"PIPELINE_DONE: catalog={len(catalog)} entries (beds={sounds_json['bedsCount']}, events={sounds_json['eventsCount']}, synths={sounds_json['synthsCount']})")
    print(f"NEW_OPUS_MB: {opus_total / 1e6:.2f} MB | NEW_M4A_MB: {m4a_total / 1e6:.2f} MB | TOTAL_PUBLIC_OPUS_MB: {existing_opus_bytes / 1e6:.2f} MB")
    print(f"ERRORS: {len(errors)}")
    for e in errors[:5]:
        print("  ERR:", e)


if __name__ == "__main__":
    main()
