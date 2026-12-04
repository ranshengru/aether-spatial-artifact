import { SCENE_CATALOG, type BandId, type SceneId, type SubLevel } from './scenes';

export type { BandId, SceneId, SubLevel };
export type ClimateKind = 'embers' | 'rain' | 'snow' | 'dust';
export type EnclosureKind = 'cabin' | 'indoor' | 'street' | 'transit';
export type TriggerDensity = 'slow' | 'active';

/** Data-driven gain map keyed by soundId in public/audio/sounds.json */
export type SoundscapeMix = Record<string, number>;

export interface MixerLayerState {
  soundId: string;
  /** Volume [0, 1] */
  gain: number;
  /** Stereo/HRTF azimuth [-1, 1] */
  pan: number;
  /** Trigger rate multiplier for synth/event layers [0.3, 2.0] */
  density: number;
}

export interface SavedRecipe {
  name: string;
  band: BandId;
  scene: SceneId;
  subLevel: SubLevel;
  mixerLayers: MixerLayerState[];
  triggerDensity: TriggerDensity;
}

export interface PhotoMoodProfile {
  climate: ClimateKind;
  enclosure: EnclosureKind;
  warmth: number;
  luminance: number;
  reverbWet: number;
  mix: SoundscapeMix;
  broadcastId: string;
  monologue: string;
  freqLabel: string;
  stampLabel: string;
}

export interface ArtifactState {
  ignited: boolean;
  band: BandId;
  scene: SceneId;
  /** 每个场景内的 4 档精细层级 (0–3) */
  subLevels: Record<string, SubLevel>;
  /** 当前波段内的连续调频刻度位置 [0, bandScenes.length - 1] */
  dialPosition: number;
  /** 自由叠音台（最多 5 路自定义声音层，独立于主场景常驻） */
  mixerLayers: MixerLayerState[];
  /** 全局微事件触发密度预设（慢速助眠 / 密集强触发） */
  triggerDensity: TriggerDensity;
  /** 恐音症敏感源平滑静音开关（屏蔽 sensitive_scrape / sensitive_whisper） */
  misophoniaFilter: boolean;
  /** 篝火能量 [0.16, 1.0]，无人拨火时缓慢回落至暗红炭火 */
  fireEnergy: number;
  /** 深夜听雨开窗度 [0.0, 1.0] */
  windowOpen: number;
  /** 雷阵雨闪电瞬态亮度 [0.0, 1.0] */
  lightningFlash: number;
  /** 声学结界是否开启 */
  wardEnabled: boolean;
  /** 声学结界实时吸纳强度 [0.0, 1.0] */
  wardEnergy: number;
  /** 3D 视差目标坐标 [-1, 1] */
  parallaxX: number;
  parallaxY: number;
  /** 拖入照片的显影进度 [0, 1] 与情绪特征 */
  photoDeveloping: number;
  photoProfile: PhotoMoodProfile | null;
  /** 当前电波播报状态 */
  radioOnAir: boolean;
  radioFreq: string;
  radioText: string;
}

type Listener = (state: Readonly<ArtifactState>, changedKey?: keyof ArtifactState) => void;

const INITIAL_SUB_LEVELS: Record<string, SubLevel> = {};
for (const sc of SCENE_CATALOG) {
  INITIAL_SUB_LEVELS[sc.id] = 0;
}
INITIAL_SUB_LEVELS.campfire = 2;
INITIAL_SUB_LEVELS.rain = 1;
INITIAL_SUB_LEVELS.wind = 2;
INITIAL_SUB_LEVELS.sea = 1;
INITIAL_SUB_LEVELS.photo = 1;

const RECIPES_STORAGE_KEY = 'aether_sound_recipes_v1';

class StateStore {
  private state: ArtifactState = {
    ignited: false,
    band: 'A',
    scene: 'campfire',
    subLevels: INITIAL_SUB_LEVELS,
    dialPosition: 0,
    mixerLayers: [],
    triggerDensity: 'slow',
    misophoniaFilter: false,
    fireEnergy: 0.72,
    windowOpen: 0.18,
    lightningFlash: 0,
    wardEnabled: false,
    wardEnergy: 0,
    parallaxX: 0,
    parallaxY: 0,
    photoDeveloping: 1,
    photoProfile: {
      climate: 'rain',
      enclosure: 'street',
      warmth: 0.44,
      luminance: 0.24,
      reverbWet: 0.48,
      mix: {
        fire: 0.1,
        rainLight: 0.2,
        rainMid: 0.72,
        rainHeavy: 0.1,
        wind: 0.35,
        vinyl: 0.24,
      },
      broadcastId: 'rain_street_02',
      monologue: '路灯在水洼里碎成金色的旧底片。有些夜晚注定走不快，不如就在屋檐下听两分钟雨。',
      freqLabel: '107.6 MHz · 显影波段',
      stampLabel: '雨夜长椅 · 街角 · 夜雨',
    },
    radioOnAir: false,
    radioFreq: '88.4 MHz · 炉边频段',
    radioText: '',
  };

  private listeners = new Set<Listener>();

  get current(): Readonly<ArtifactState> {
    return this.state;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  patch(partial: Partial<ArtifactState>): void {
    const keys = Object.keys(partial) as (keyof ArtifactState)[];
    let changed = false;
    let firstChanged: keyof ArtifactState | undefined;

    for (const k of keys) {
      if (this.state[k] !== partial[k]) {
        (this.state as unknown as Record<string, unknown>)[k] = partial[k];
        if (!changed) firstChanged = k;
        changed = true;
      }
    }

    if (!changed) return;
    for (const fn of this.listeners) {
      fn(this.state, firstChanged);
    }
  }

  loadRecipes(): SavedRecipe[] {
    try {
      const raw = window.localStorage.getItem(RECIPES_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  saveRecipe(name: string): SavedRecipe[] {
    const s = this.state;
    const recipe: SavedRecipe = {
      name: name.trim() || `配方 ${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`,
      band: s.band,
      scene: s.scene,
      subLevel: s.subLevels[s.scene] ?? 0,
      mixerLayers: s.mixerLayers.map((l) => ({ ...l })),
      triggerDensity: s.triggerDensity,
    };
    const next = [recipe, ...this.loadRecipes().filter((r) => r.name !== recipe.name)].slice(0, 12);
    try {
      window.localStorage.setItem(RECIPES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore quota errors
    }
    return next;
  }

  deleteRecipe(name: string): SavedRecipe[] {
    const next = this.loadRecipes().filter((r) => r.name !== name);
    try {
      window.localStorage.setItem(RECIPES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    return next;
  }
}

export const store = new StateStore();
