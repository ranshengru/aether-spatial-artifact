import type { ClimateKind, EnclosureKind } from './state';

export interface BroadcastPreset {
  id: string;
  freq: string;
  climate: ClimateKind;
  enclosure: EnclosureKind | 'any';
  warmthRange: [number, number];
  text: string;
}

export const BROADCAST_PRESETS: BroadcastPreset[] = [
  {
    id: 'campfire_night_01',
    freq: '88.4 MHz · 炉边频段',
    climate: 'embers',
    enclosure: 'cabin',
    warmthRange: [0.55, 1],
    text: '木柴烧到最后只剩红炭的时候，屋子反而最安静。如果你此刻还醒着，别急着赶路，先把湿掉的念头烘干。',
  },
  {
    id: 'campfire_night_02',
    freq: '88.4 MHz · 炉边频段',
    climate: 'embers',
    enclosure: 'cabin',
    warmthRange: [0.5, 1],
    text: '窗外是几点已经不重要了。炉火每爆开一颗火星，就替你把白天的噪音烧掉一点。',
  },
  {
    id: 'rain_light_01',
    freq: '93.6 MHz · 小雨频段',
    climate: 'rain',
    enclosure: 'indoor',
    warmthRange: [0, 0.6],
    text: '只是刚打湿屋檐的一场小雨，连风都放轻了脚步。把窗留一条细缝，足够听见整条巷子的呼吸。',
  },
  {
    id: 'rain_window_01',
    freq: '93.6 MHz · 雨夜频率',
    climate: 'rain',
    enclosure: 'indoor',
    warmthRange: [0, 0.55],
    text: '整座城市都隔着这层起雾的玻璃。推开一道缝，风会进来，刚才没说完的话也会被雨水接住。',
  },
  {
    id: 'rain_heavy_01',
    freq: '93.6 MHz · 暴雨频段',
    climate: 'rain',
    enclosure: 'street',
    warmthRange: [0, 0.55],
    text: '雨势厚得像一道水帘，把霓虹和车声都揉成了模糊的光斑。今晚外面太吵，收音机替你把门关好。',
  },
  {
    id: 'rain_thunder_01',
    freq: '93.6 MHz · 雷雨警报',
    climate: 'rain',
    enclosure: 'street',
    warmthRange: [0, 0.55],
    text: '远空的闪电刚替黑夜按了一次快门，紧接着就是压得很低的雷声。没关系，屋里依然干燥而暖。',
  },
  {
    id: 'rain_street_02',
    freq: '107.6 MHz · 雨夜显影',
    climate: 'rain',
    enclosure: 'street',
    warmthRange: [0, 0.6],
    text: '路灯在水洼里碎成金色的旧底片。有些夜晚注定走不快，不如就在屋檐下听两分钟雨。',
  },
  {
    id: 'wind_breeze_01',
    freq: '98.4 MHz · 林间微风',
    climate: 'dust',
    enclosure: 'cabin',
    warmthRange: [0.2, 0.7],
    text: '风经过松针的时候声音很轻，像有人在翻一本很久没打开的旧书。山里的夜，比城市多出半拍空白。',
  },
  {
    id: 'wind_mountain_01',
    freq: '98.4 MHz · 山风松涛',
    climate: 'dust',
    enclosure: 'street',
    warmthRange: [0.1, 0.65],
    text: '山风一阵一阵掠过屋顶，把远处的雾吹散又聚拢。左边林子深处的那盏灯，今夜也在替你亮着。',
  },
  {
    id: 'wind_blizzard_01',
    freq: '98.4 MHz · 极夜暴雪',
    climate: 'snow',
    enclosure: 'cabin',
    warmthRange: [0, 0.45],
    text: '暴雪贴着木屋墙面呼啸而过，反而显得壁炉这边格外安稳。任它外面天寒地冻，这一刻只管取暖。',
  },
  {
    id: 'photo_cold_snow',
    freq: '98.4 MHz · 初雪频段',
    climate: 'snow',
    enclosure: 'street',
    warmthRange: [0, 0.45],
    text: '雪落下来的时候，连远处的高架桥都学会了轻声说话。把领口竖高一点，前面还有一盏灯亮着。',
  },
  {
    id: 'sea_calm_01',
    freq: '103.2 MHz · 静港夜泊',
    climate: 'dust',
    enclosure: 'street',
    warmthRange: [0, 0.6],
    text: '防波堤后面的水几乎不动，只有很轻的潮水舔过石阶。所有未完的思绪，今晚都可以先停泊在这里。',
  },
  {
    id: 'sea_tide_01',
    freq: '103.2 MHz · 浅汐拍岸',
    climate: 'rain',
    enclosure: 'street',
    warmthRange: [0, 0.6],
    text: '海浪每一次退回去，都顺手带走一点白天的疲惫。听着这固定的节拍，呼吸会不知不觉慢下来。',
  },
  {
    id: 'sea_swell_01',
    freq: '103.2 MHz · 深海夜涛',
    climate: 'rain',
    enclosure: 'street',
    warmthRange: [0, 0.6],
    text: '海风把远处的雾吹到了岸边，浪声变得沉而宽广。天亮以前，那座灯塔会一直按自己的频率闪烁。',
  },
  {
    id: 'sea_storm_01',
    freq: '103.2 MHz · 暗礁狂澜',
    climate: 'rain',
    enclosure: 'street',
    warmthRange: [0, 0.55],
    text: '外海的涌浪正猛烈撞向暗礁，带着远方的湿气与低吼。站在安全的岸边听一场风浪，也是一种自由。',
  },
  {
    id: 'photo_embers_dusk',
    freq: '107.6 MHz · 余温波段',
    climate: 'embers',
    enclosure: 'street',
    warmthRange: [0.58, 1],
    text: '画面里的颜色像刚熄灭的晚霞，还留着一点温度。收音机就在左后方，替你守着这点余热。',
  },
  {
    id: 'photo_dust_quiet',
    freq: '107.6 MHz · 暗房频段',
    climate: 'dust',
    enclosure: 'any',
    warmthRange: [0, 1],
    text: '所有被定格下来的瞬间，其实都藏着当时的空气密度。闭上眼睛听三秒，房间就会自己展开。',
  },
  {
    id: 'ward_activated',
    freq: '107.9 MHz · 声学结界',
    climate: 'embers',
    enclosure: 'any',
    warmthRange: [0, 1],
    text: '外面的嘈杂正在被炉火吸纳。不用躲避现实的声音，它们穿过火光以后，都会变成背景里的风。',
  },
];

let lastUsedId = '';

export function pickBroadcastPreset(
  climate: ClimateKind,
  enclosure: EnclosureKind,
  warmth: number,
  preferredId?: string
): BroadcastPreset {
  if (preferredId) {
    const exact = BROADCAST_PRESETS.find((p) => p.id === preferredId);
    if (exact) {
      lastUsedId = exact.id;
      return exact;
    }
  }

  let bestScore = -Infinity;
  let bestPreset = BROADCAST_PRESETS[0];

  for (const preset of BROADCAST_PRESETS) {
    if (preset.id === 'ward_activated') continue;
    let score = 0;
    if (preset.climate === climate) score += 4;
    if (preset.enclosure === enclosure) score += 2.5;
    else if (preset.enclosure === 'any') score += 1;

    if (warmth >= preset.warmthRange[0] && warmth <= preset.warmthRange[1]) {
      score += 2;
    }
    if (preset.id === lastUsedId) score -= 5;
    score += Math.random() * 0.4;

    if (score > bestScore) {
      bestScore = score;
      bestPreset = preset;
    }
  }

  lastUsedId = bestPreset.id;
  return bestPreset;
}
