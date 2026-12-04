import { pickBroadcastPreset } from './broadcasts';
import { clamp } from './physics';
import type { ClimateKind, EnclosureKind, PhotoMoodProfile } from './state';

/**
 * 纯本地毫秒级像素解构：从任意拖入的照片提取色温、亮度、反差与空间密闭度，
 * 零网络等待即可生成匹配的声景、动态气候层与电波独白。
 */
export function analyzePhotoLocally(img: HTMLImageElement, fileName?: string): PhotoMoodProfile {
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  if (!ctx) {
    return buildFallbackProfile();
  }

  ctx.drawImage(img, 0, 0, size, size);
  const { data } = ctx.getImageData(0, 0, size, size);

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let sumLum = 0;
  let sumLumSq = 0;
  let sumSat = 0;
  let edgeEnergy = 0;

  const pixelCount = size * size;
  const lums = new Float32Array(pixelCount);

  for (let i = 0; i < pixelCount; i++) {
    const idx = i * 4;
    const r = data[idx] / 255;
    const g = data[idx + 1] / 255;
    const b = data[idx + 2] / 255;

    sumR += r;
    sumG += g;
    sumB += b;

    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    lums[i] = lum;
    sumLum += lum;
    sumLumSq += lum * lum;

    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    sumSat += maxC > 0.001 ? (maxC - minC) / maxC : 0;
  }

  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const p = y * size + x;
      const gx = Math.abs(lums[p + 1] - lums[p - 1]);
      const gy = Math.abs(lums[p + size] - lums[p - size]);
      edgeEnergy += gx + gy;
    }
  }

  const avgR = sumR / pixelCount;
  const avgG = sumG / pixelCount;
  const avgB = sumB / pixelCount;
  const luminance = sumLum / pixelCount;
  const variance = Math.max(0, sumLumSq / pixelCount - luminance * luminance);
  const contrast = clamp(Math.sqrt(variance) * 2.4, 0, 1);
  const saturation = clamp(sumSat / pixelCount, 0, 1);
  const edgeDensity = clamp(edgeEnergy / ((size - 2) * (size - 2) * 0.35), 0, 1);

  // 色温倾向：橙红对比蓝青
  const warmth = clamp(0.5 + (avgR * 0.85 + avgG * 0.15 - avgB) * 1.45, 0.05, 0.96);

  // 决定气候颗粒
  let climate: ClimateKind = 'dust';
  if (warmth > 0.62 && luminance < 0.58) {
    climate = 'embers';
  } else if (warmth < 0.43 && luminance > 0.62 && saturation < 0.28) {
    climate = 'snow';
  } else if (warmth < 0.52 || (contrast > 0.45 && luminance < 0.48)) {
    climate = 'rain';
  } else {
    climate = 'dust';
  }

  // 估计空间密闭度
  let enclosure: EnclosureKind = 'indoor';
  if (edgeDensity > 0.58 && luminance < 0.45) {
    enclosure = 'street';
  } else if (warmth > 0.62 && luminance < 0.48) {
    enclosure = 'cabin';
  } else if (contrast > 0.55 && edgeDensity > 0.42 && avgB > avgR) {
    enclosure = 'transit';
  }

  const reverbWet = enclosure === 'street' ? 0.52 : enclosure === 'transit' ? 0.38 : 0.28;

  const mix = {
    fire: climate === 'embers' ? 0.82 : warmth > 0.6 ? 0.35 : 0.1,
    rainLight: climate === 'rain' ? 0.45 : climate === 'snow' ? 0.15 : 0.12,
    rainMid: climate === 'rain' ? 0.72 : 0,
    rainHeavy: 0,
    windTrees: climate === 'dust' ? 0.35 : 0,
    wind: climate === 'snow' ? 0.68 : enclosure === 'street' ? 0.45 : 0.18,
    windHowl: 0,
    sea: 0,
    vinyl: 0.24 + (1 - contrast) * 0.22,
  };

  const preset = pickBroadcastPreset(climate, enclosure, warmth);
  const hour = new Date().getHours();
  const timeText = `${String(hour).padStart(2, '0')}:${String(new Date().getMinutes()).padStart(2, '0')}`;
  const climateZh: Record<ClimateKind, string> = {
    embers: '余烬',
    rain: '夜雨',
    snow: '微雪',
    dust: '浮尘',
  };
  const enclosureZh: Record<EnclosureKind, string> = {
    cabin: '木屋',
    indoor: '室内',
    street: '街角',
    transit: '车厢',
  };

  const cleanName = fileName ? fileName.replace(/\.[^.]+$/, '').slice(0, 14) : '显影切片';

  return {
    climate,
    enclosure,
    warmth,
    luminance,
    reverbWet,
    mix,
    broadcastId: preset.id,
    monologue: preset.text,
    freqLabel: preset.freq,
    stampLabel: `${cleanName} · ${enclosureZh[enclosure]} · ${climateZh[climate]} · ${timeText}`,
  };
}

function buildFallbackProfile(): PhotoMoodProfile {
  const preset = pickBroadcastPreset('rain', 'street', 0.42);
  return {
    climate: 'rain',
    enclosure: 'street',
    warmth: 0.42,
    luminance: 0.35,
    reverbWet: 0.45,
    mix: {
      fire: 0.14,
      rainLight: 0.35,
      rainMid: 0.72,
      rainHeavy: 0,
      windTrees: 0,
      wind: 0.38,
      windHowl: 0,
      sea: 0,
      vinyl: 0.26,
    },
    broadcastId: preset.id,
    monologue: preset.text,
    freqLabel: preset.freq,
    stampLabel: '暗房记忆 · 街角 · 夜雨',
  };
}

/**
 * 可选的云端多模态语义微调：若部署了 /api/tune 且配置了视觉模型 Key，则在后台无缝润色文案
 */
export async function tryEnhanceWithCloudTune(
  img: HTMLImageElement
): Promise<Partial<PhotoMoodProfile> | null> {
  try {
    const maxDim = 480;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    const imageDataUrl = c.toDataURL('image/jpeg', 0.68);

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 2400);

    const res = await fetch('/api/tune', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageDataUrl,
        localHour: new Date().getHours(),
      }),
      signal: controller.signal,
    });
    window.clearTimeout(timer);

    if (!res.ok) return null;
    const data = (await res.json()) as {
      enabled?: boolean;
      climate?: ClimateKind;
      enclosure?: EnclosureKind;
      monologue?: string;
    };
    if (!data.enabled) return null;

    return {
      climate: data.climate,
      enclosure: data.enclosure,
      monologue: data.monologue,
    };
  } catch {
    return null;
  }
}
