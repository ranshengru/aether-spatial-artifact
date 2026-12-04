import type { ClimateKind } from './state';

export type BandId = 'A' | 'B' | 'C' | 'D' | 'E';
export type VisualTemplateId = 'campfire' | 'rain' | 'wind' | 'sea' | 'photo';
export type AtmosMode = 'embers' | 'rain' | 'snow' | 'dust' | 'ripples';
export type SceneId = string;
export type SubLevel = 0 | 1 | 2 | 3;

export interface BandSpec {
  id: BandId;
  shortLabel: string;
  label: string;
  desc: string;
}

export interface SynthTriggerSpec {
  id: string;
  /** Average triggers per 10 seconds */
  rate: number;
  gain: number;
  /** Optional near-field ear-care sweep mode */
  nearField?: boolean;
}

export interface SubModeSpec {
  level: SubLevel;
  label: string;
  hint: string;
  broadcastId: string;
  mix: Record<string, number>;
  synths?: SynthTriggerSpec[];
  thunderChance?: number;
  seaCutoff?: number;
}

export interface SceneSpec {
  id: SceneId;
  band: BandId;
  /** Position within its band [0 .. bandScenes.length - 1] */
  pos: number;
  dialLabel: string;
  freq: string;
  hint: string;
  visualTemplate: VisualTemplateId;
  /** Dedicated high-atmosphere 16:9 darkroom plate (lazy-loaded into WebGL) */
  plateUrl?: string;
  atmosMode?: AtmosMode;
  warmth?: number;
  reverbWet: number;
  subModes: [SubModeSpec, SubModeSpec, SubModeSpec, SubModeSpec];
}

export const BAND_CATALOG: BandSpec[] = [
  { id: 'A', shortLabel: 'A 自然', label: 'A · 自然气候', desc: '炉火、听雨、风雪、夜海、溪流与夏夜' },
  { id: 'B', shortLabel: 'B 材质', label: 'B · 物体材质 ASMR', desc: '写字、翻书、键盘、敲击、毛刷、采耳与挂钟' },
  { id: 'C', shortLabel: 'C 情景', label: 'C · 室内生活情景', desc: '咖啡馆、夜班列车、茶室、雨夜车内与猫呼噜' },
  { id: 'D', shortLabel: 'D 疗愈', label: 'D · 乐器声音疗愈', desc: '藏式颂钵、雨夜手碟、风铃与深夜轻弦' },
  { id: 'E', shortLabel: 'E 显影', label: 'E · 胶片与显影', desc: '万物显影、电子管短波暖噪与深夜黑胶' },
];

function mkSub(
  level: SubLevel,
  label: string,
  hint: string,
  broadcastId: string,
  mix: Record<string, number>,
  extra?: Partial<Pick<SubModeSpec, 'synths' | 'thunderChance' | 'seaCutoff'>>
): SubModeSpec {
  return { level, label, hint, broadcastId, mix, ...extra };
}

export const SCENE_CATALOG: SceneSpec[] = [
  // =========================================================================
  // Band A · 自然气候 (8 站)
  // =========================================================================
  {
    id: 'campfire',
    band: 'A',
    pos: 0,
    dialLabel: '88.4 炉火',
    freq: '88.4 MHz · 炉边频段',
    hint: '拨过火堆添柴 · 切换火候',
    visualTemplate: 'campfire',
    reverbWet: 0.28,
    subModes: [
      mkSub(0, '微炭', '余温红炭，静谧低燃', 'campfire_night_01', { fire: 0.72, wind: 0.08, vinyl: 0.14 }),
      mkSub(1, '慢火', '轻舔木柴，柔和温润', 'campfire_night_02', { fire: 0.85, wind: 0.12, vinyl: 0.14 }),
      mkSub(2, '旺柴', '明焰跃动，噼啪作响', 'campfire_night_01', { fire: 0.94, b_fireplace: 0.32, wind: 0.16, vinyl: 0.12 }),
      mkSub(3, '烈焰', '炽盛火光，火星四溅', 'campfire_night_02', { fire: 1.0, b_fireplace: 0.45, wind: 0.20, vinyl: 0.10 }),
    ],
  },
  {
    id: 'rain',
    band: 'A',
    pos: 1,
    dialLabel: '93.6 听雨',
    freq: '93.6 MHz · 雨夜频率',
    hint: '上下推开窗缝 · 切换雨势',
    visualTemplate: 'rain',
    reverbWet: 0.38,
    subModes: [
      mkSub(0, '小雨', '细密微雨，沾湿屋檐', 'rain_light_01', { rainLight: 0.82, rainMid: 0.12, windTrees: 0.16, vinyl: 0.16 }),
      mkSub(1, '中雨', '雨点敲窗，雾气渐起', 'rain_window_01', { rainLight: 0.28, rainMid: 0.88, m_rain_on_window: 0.35, wind: 0.22, vinyl: 0.14 }),
      mkSub(2, '大雨', '倾盆水帘，街灯晕散', 'rain_heavy_01', { rainMid: 0.42, rainHeavy: 0.95, wind: 0.42, vinyl: 0.12 }),
      mkSub(3, '雷阵雨', '惊雷掠空，暴雨如注', 'rain_thunder_01', { rainMid: 0.34, rainHeavy: 1.0, b_storm: 0.35, wind: 0.56, vinyl: 0.10 }, { thunderChance: 0.88 }),
    ],
  },
  {
    id: 'wind',
    band: 'A',
    pos: 2,
    dialLabel: '98.4 风雪',
    freq: '98.4 MHz · 林间风雪',
    hint: '随风听林 · 切换风雪',
    visualTemplate: 'wind',
    reverbWet: 0.42,
    subModes: [
      mkSub(0, '微风', '夜风拂叶，林间低语', 'wind_breeze_01', { windTrees: 0.88, vinyl: 0.14 }),
      mkSub(1, '山风', '松涛起伏，薄雾穿行', 'wind_mountain_01', { windTrees: 0.42, wind: 0.84, b_wind: 0.30, vinyl: 0.12 }),
      mkSub(2, '初雪', '寒夜微雪，木屋孤灯', 'photo_cold_snow', { wind: 0.65, windHowl: 0.24, m_walk_in_snow: 0.28, fire: 0.12, vinyl: 0.18 }),
      mkSub(3, '暴雪', '朔风呼啸，漫天飞雪', 'wind_blizzard_01', { wind: 0.45, windHowl: 0.96, fire: 0.10, vinyl: 0.12 }),
    ],
  },
  {
    id: 'sea',
    band: 'A',
    pos: 3,
    dialLabel: '103.2 夜海',
    freq: '103.2 MHz · 远潮频段',
    hint: '听潮观澜 · 切换海况',
    visualTemplate: 'sea',
    reverbWet: 0.46,
    subModes: [
      mkSub(0, '静港', '夜港微澜，月影浮沉', 'sea_calm_01', { sea: 0.48, vinyl: 0.18 }, { seaCutoff: 850 }),
      mkSub(1, '轻潮', '浅汐拍岸，银波细碎', 'sea_tide_01', { sea: 0.78, b_waves: 0.28, windTrees: 0.14, vinyl: 0.14 }, { seaCutoff: 3200 }),
      mkSub(2, '夜涛', '长风卷浪，海雾弥漫', 'sea_swell_01', { sea: 0.94, m_waves: 0.35, wind: 0.42, vinyl: 0.10 }, { seaCutoff: 8800 }),
      mkSub(3, '狂澜', '暗礁涌涛，灯塔守夜', 'sea_storm_01', { sea: 1.0, windHowl: 0.52, vinyl: 0.08 }, { seaCutoff: 14500, thunderChance: 0.35 }),
    ],
  },
  {
    id: 'stream',
    band: 'A',
    pos: 4,
    dialLabel: '105.0 溪流',
    freq: '105.0 MHz · 山涧清泉',
    hint: '听水穿石 · 切换水势',
    visualTemplate: 'sea',
    reverbWet: 0.36,
    subModes: [
      mkSub(0, '细泉', '石隙微泉，清冽澄明', 'wind_breeze_01', { b_stream: 0.68, m_droplets: 0.24, vinyl: 0.10 }),
      mkSub(1, '林溪', '溪水潺潺，林鸟远鸣', 'wind_breeze_01', { m_river: 0.76, m_birds: 0.22, windTrees: 0.18 }),
      mkSub(2, '山涧', '急流绕石，雾气氤氲', 'wind_mountain_01', { m_river: 0.85, m_waterfall: 0.36, windTrees: 0.22 }),
      mkSub(3, '深瀑', '飞瀑低鸣，水汽扑面', 'sea_swell_01', { m_waterfall: 0.88, m_river: 0.45, m_droplets: 0.22 }),
    ],
  },
  {
    id: 'bamboo_forest',
    band: 'A',
    pos: 5,
    dialLabel: '106.4 竹林',
    freq: '106.4 MHz · 夏夜竹海',
    hint: '竹影婆娑 · 切换林境',
    visualTemplate: 'wind',
    reverbWet: 0.38,
    subModes: [
      mkSub(0, '静竹', '晚风过梢，竹叶微响', 'wind_breeze_01', { m_wind_in_trees: 0.74, vinyl: 0.12 }, { synths: [{ id: 'synth_chime_bamboo', rate: 1.2, gain: 0.45 }] }),
      mkSub(1, '林鸟', '幽林清啼，落叶轻踏', 'wind_breeze_01', { m_wind_in_trees: 0.62, b_birds: 0.40, m_walk_on_leaves: 0.22 }),
      mkSub(2, '雨竹', '细雨打叶，清脆空灵', 'rain_light_01', { m_rain_on_leaves: 0.82, m_wind_in_trees: 0.35 }),
      mkSub(3, '深林', '雨林虫鸣，层叠低语', 'wind_mountain_01', { m_jungle: 0.78, m_rain_on_leaves: 0.32, m_crickets: 0.28 }),
    ],
  },
  {
    id: 'summer_night',
    band: 'A',
    pos: 6,
    dialLabel: '107.8 虫鸣',
    freq: '107.8 MHz · 旷野夏夜',
    hint: '夏夜纳凉 · 切换野境',
    visualTemplate: 'wind',
    reverbWet: 0.34,
    subModes: [
      mkSub(0, '微虫', '田埂蟋蟀，静夜清凉', 'wind_breeze_01', { m_crickets: 0.72, b_summer_night: 0.35 }),
      mkSub(1, '蛙池', '荷塘蛙鸣，夏风轻拂', 'wind_breeze_01', { b_summer_night: 0.62, m_frog: 0.56, m_crickets: 0.35 }),
      mkSub(2, '夜村', '远村灯火，林鸮低啼', 'photo_dust_quiet', { m_night_village: 0.72, m_owl: 0.34, m_crickets: 0.30 }),
      mkSub(3, '营火', '野地篝火，虫声满坡', 'campfire_night_01', { fire: 0.62, m_crickets: 0.55, b_summer_night: 0.40 }),
    ],
  },
  {
    id: 'eaves_rain',
    band: 'A',
    pos: 7,
    dialLabel: '109.2 檐雨',
    freq: '109.2 MHz · 屋檐滴水',
    hint: '檐角听滴 · 切换雨景',
    visualTemplate: 'rain',
    reverbWet: 0.40,
    subModes: [
      mkSub(0, '残滴', '雨后檐角，水滴清响', 'rain_light_01', { m_droplets: 0.72, rainLight: 0.28 }, { synths: [{ id: 'synth_eaves_drop', rate: 3.5, gain: 0.52 }] }),
      mkSub(1, '伞下', '油纸伞面，雨珠滚落', 'rain_street_02', { m_rain_on_umbrella: 0.80, rainLight: 0.35 }),
      mkSub(2, '蕉窗', '雨打芭蕉，青瓦回响', 'rain_window_01', { m_rain_on_leaves: 0.78, m_rain_on_window: 0.38 }),
      mkSub(3, '夜霖', '绵绵长雨，远雷低沉', 'rain_heavy_01', { b_rain: 0.84, m_thunder: 0.32, m_droplets: 0.25 }, { thunderChance: 0.42 }),
    ],
  },

  // =========================================================================
  // Band B · 物体材质 ASMR (7 站)
  // =========================================================================
  {
    id: 'study_writing',
    band: 'B',
    pos: 0,
    dialLabel: '76.2 写字',
    freq: '76.2 MHz · 深夜书房',
    hint: '沙沙落笔 · 切换笔纸',
    visualTemplate: 'photo',
    reverbWet: 0.22,
    subModes: [
      mkSub(0, '铅笔', '木铅笔沙沙，微暖台灯', 'photo_dust_quiet', { m_library: 0.25, vinyl: 0.22 }, { synths: [{ id: 'synth_pencil_write', rate: 4.5, gain: 0.68 }] }),
      mkSub(1, '钢笔', '钢笔划纸，细密阻尼', 'photo_dust_quiet', { m_paper: 0.34, vinyl: 0.18 }, { synths: [{ id: 'synth_pen_scratch', rate: 4.2, gain: 0.62 }, { id: 'synth_page_turn', rate: 0.9, gain: 0.52 }] }),
      mkSub(2, '雨窗写', '雨夜伏案，落笔从容', 'rain_window_01', { m_rain_on_window: 0.42, m_paper: 0.30 }, { synths: [{ id: 'synth_pencil_write', rate: 4.0, gain: 0.64 }] }),
      mkSub(3, '专注', '钟摆伴写，心无旁骛', 'photo_dust_quiet', { m_clock: 0.32, m_paper: 0.36 }, { synths: [{ id: 'synth_pencil_write', rate: 4.8, gain: 0.66 }, { id: 'synth_clock_tick', rate: 5.0, gain: 0.42 }] }),
    ],
  },
  {
    id: 'library_pages',
    band: 'B',
    pos: 1,
    dialLabel: '78.4 翻书',
    freq: '78.4 MHz · 旧图书馆',
    hint: '纸页微响 · 切换节奏',
    visualTemplate: 'photo',
    reverbWet: 0.26,
    subModes: [
      mkSub(0, '静阅', '木架旧影，偶有翻页', 'photo_dust_quiet', { m_library: 0.64, m_paper: 0.32 }, { synths: [{ id: 'synth_page_turn', rate: 1.8, gain: 0.56 }] }),
      mkSub(1, '密翻', '脆纸摩挲，细节满耳', 'photo_dust_quiet', { m_paper: 0.72, m_library: 0.35 }, { synths: [{ id: 'synth_page_turn', rate: 3.6, gain: 0.65 }, { id: 'synth_kraft_crinkle', rate: 1.5, gain: 0.48 }] }),
      mkSub(2, '雨馆', '窗外细雨，馆内翻书', 'rain_light_01', { m_library: 0.52, m_paper: 0.45, rainLight: 0.38 }, { synths: [{ id: 'synth_page_turn', rate: 2.2, gain: 0.58 }] }),
      mkSub(3, '深夜', '老幻灯机与旧书档案', 'photo_dust_quiet', { m_library: 0.48, m_slide_projector: 0.34, m_paper: 0.42 }),
    ],
  },
  {
    id: 'mech_keyboard',
    band: 'B',
    pos: 2,
    dialLabel: '80.6 键盘',
    freq: '80.6 MHz · 敲击律动',
    hint: '清脆轴体 · 切换机型',
    visualTemplate: 'photo',
    reverbWet: 0.20,
    subModes: [
      mkSub(0, '轻敲', '安静打字，专注伴工', 'photo_dust_quiet', { m_keyboard: 0.68, vinyl: 0.14 }, { synths: [{ id: 'synth_tap_keycap', rate: 3.5, gain: 0.46 }] }),
      mkSub(1, '办公', '工位轻敲，效率心流', 'photo_dust_quiet', { m_keyboard: 0.76, m_office: 0.34 }),
      mkSub(2, '打字机', '复古机械，清脆回车', 'photo_dust_quiet', { m_typewriter: 0.78, vinyl: 0.16 }, { synths: [{ id: 'synth_typewriter_bell', rate: 0.9, gain: 0.48 }] }),
      mkSub(3, '雨夜码', '雨夜孤灯，键声绵密', 'rain_window_01', { m_keyboard: 0.70, m_rain_on_window: 0.42, m_clock: 0.20 }),
    ],
  },
  {
    id: 'wood_tapping',
    band: 'B',
    pos: 3,
    dialLabel: '82.8 敲击',
    freq: '82.8 MHz · 材质敲击',
    hint: '清脆触感 · 切换材质',
    visualTemplate: 'campfire',
    reverbWet: 0.18,
    subModes: [
      mkSub(0, '空心木', '指敲空木，温润低沉', 'photo_dust_quiet', { vinyl: 0.16 }, { synths: [{ id: 'synth_tap_hollow_wood', rate: 6.5, gain: 0.72 }, { id: 'synth_tap_solid_wood', rate: 3.2, gain: 0.56 }] }),
      mkSub(1, '玻璃瓷', '指甲敲玻璃与陶瓷轻碰', 'photo_dust_quiet', { vinyl: 0.14 }, { synths: [{ id: 'synth_tap_glass', rate: 5.5, gain: 0.64 }, { id: 'synth_tap_ceramic', rate: 3.5, gain: 0.58 }] }),
      mkSub(2, '竹与金属', '空竹慢敲，偶伴金属叮响', 'photo_dust_quiet', { vinyl: 0.14 }, { synths: [{ id: 'synth_tap_bamboo', rate: 5.2, gain: 0.68 }, { id: 'synth_tap_metal', rate: 2.0, gain: 0.46 }] }),
      mkSub(3, '指尖转', '指尖旋转与脆裂触发', 'photo_dust_quiet', { a_rotating_01: 0.65, vinyl: 0.12 }, { synths: [{ id: 'synth_tap_desk', rate: 5.0, gain: 0.62 }] }),
    ],
  },
  {
    id: 'brush_sweeping',
    band: 'B',
    pos: 4,
    dialLabel: '84.2 毛刷',
    freq: '84.2 MHz · 双耳刷扫',
    hint: '画笔毛刷 · 切换质感',
    visualTemplate: 'photo',
    reverbWet: 0.16,
    subModes: [
      mkSub(0, '软画笔', '48kHz 双耳画笔慢扫', 'photo_dust_quiet', { a_painting_01: 0.80, vinyl: 0.08 }),
      mkSub(1, '密刷', '双轨画笔交替抚过', 'photo_dust_quiet', { a_painting_02: 0.78, a_painting_03: 0.42 }),
      mkSub(2, '细刮擦', '细密梳齿刮擦触发', 'photo_dust_quiet', { a_scratching_01: 0.72, a_painting_01: 0.28 }),
      mkSub(3, '水雾刷', '轻柔水雾喷洒与刷扫', 'photo_dust_quiet', { a_spraying_01: 0.66, a_painting_02: 0.48 }),
    ],
  },
  {
    id: 'ear_care_asmr',
    band: 'B',
    pos: 5,
    dialLabel: '85.6 采耳',
    freq: '85.6 MHz · 双耳采耳',
    hint: '贴耳轻拂 · 切换工具',
    visualTemplate: 'photo',
    reverbWet: 0.15,
    subModes: [
      mkSub(0, '鹅毛棒', '双耳超近场鹅毛轻拂', 'photo_dust_quiet', { a_painting_01: 0.45, vinyl: 0.08 }, { synths: [{ id: 'synth_ear_brush', rate: 4.5, gain: 0.82, nearField: true }] }),
      mkSub(1, '大棉棒', '耳道低频温润揉擦', 'photo_dust_quiet', { a_painting_02: 0.35, vinyl: 0.08 }, { synths: [{ id: 'synth_ear_cotton', rate: 4.2, gain: 0.84, nearField: true }] }),
      mkSub(2, '木耳勺', '轻缓木勺与鹅毛交替', 'photo_dust_quiet', { a_scratching_02: 0.42, vinyl: 0.08 }, { synths: [{ id: 'synth_ear_brush', rate: 3.5, gain: 0.74, nearField: true }, { id: 'synth_tap_hollow_wood', rate: 2.2, gain: 0.45, nearField: true }] }),
      mkSub(3, '全套', '棉棒、鹅毛与双耳刷扫', 'photo_dust_quiet', { a_painting_01: 0.44, a_painting_03: 0.38 }, { synths: [{ id: 'synth_ear_cotton', rate: 3.6, gain: 0.78, nearField: true }, { id: 'synth_ear_brush', rate: 3.0, gain: 0.72, nearField: true }] }),
    ],
  },
  {
    id: 'vintage_clock',
    band: 'B',
    pos: 6,
    dialLabel: '87.0 挂钟',
    freq: '87.0 MHz · 时光刻度',
    hint: '规律滴答 · 切换空间',
    visualTemplate: 'campfire',
    reverbWet: 0.24,
    subModes: [
      mkSub(0, '木挂钟', '沉稳钟摆，安静催眠', 'photo_dust_quiet', { m_clock: 0.78, vinyl: 0.16 }),
      mkSub(1, '怀表', '细密秒针与老钟交织', 'photo_dust_quiet', { m_clock: 0.56, vinyl: 0.18 }, { synths: [{ id: 'synth_pocket_watch', rate: 8.0, gain: 0.54 }] }),
      mkSub(2, '炉边钟', '壁炉微炭，老钟慢走', 'campfire_night_01', { m_clock: 0.66, fire: 0.48, vinyl: 0.14 }),
      mkSub(3, '雨夜钟', '窗外小雨，屋内钟声', 'rain_light_01', { m_clock: 0.64, rainLight: 0.48, m_rain_on_window: 0.26 }),
    ],
  },

  // =========================================================================
  // Band C · 室内生活情景 (7 站)
  // =========================================================================
  {
    id: 'night_cafe',
    band: 'C',
    pos: 0,
    dialLabel: '90.2 咖啡',
    freq: '90.2 MHz · 深夜咖啡馆',
    hint: '暖灯杯碟 · 切换氛围',
    visualTemplate: 'campfire',
    reverbWet: 0.30,
    subModes: [
      mkSub(0, '静角', '打烊前的安静角落', 'photo_embers_dusk', { m_cafe: 0.64, vinyl: 0.16 }, { synths: [{ id: 'synth_tap_ceramic', rate: 1.4, gain: 0.44 }] }),
      mkSub(1, '街角店', '温和人声与杯碟轻响', 'photo_embers_dusk', { b_coffee_shop: 0.72, m_cafe: 0.35 }),
      mkSub(2, '雨窗座', '窗外夜雨，手边热拿铁', 'rain_street_02', { m_cafe: 0.58, m_rain_on_window: 0.52, m_boiling_water: 0.22 }),
      mkSub(3, '夜读', '咖啡馆里翻书与轻敲', 'photo_dust_quiet', { m_cafe: 0.52, m_paper: 0.38, m_keyboard: 0.28 }),
    ],
  },
  {
    id: 'night_train',
    band: 'C',
    pos: 1,
    dialLabel: '91.8 夜车',
    freq: '91.8 MHz · 绿皮夜车',
    hint: '铁轨摇篮 · 切换车程',
    visualTemplate: 'wind',
    reverbWet: 0.34,
    subModes: [
      mkSub(0, '卧铺', '低频铁轨，稳如摇篮', 'photo_cold_snow', { m_inside_a_train: 0.80, vinyl: 0.10 }),
      mkSub(1, '远行', '长途疾驰，车厢微震', 'wind_mountain_01', { b_train: 0.78, m_inside_a_train: 0.38 }),
      mkSub(2, '雨夜轨', '雨丝斜打车窗，夜车穿城', 'rain_street_02', { m_inside_a_train: 0.72, m_rain_on_window: 0.48 }),
      mkSub(3, '风雪线', '穿过风雪隧道的暖车厢', 'wind_blizzard_01', { m_train: 0.74, wind: 0.38, m_inside_a_train: 0.35 }),
    ],
  },
  {
    id: 'tea_room',
    band: 'C',
    pos: 2,
    dialLabel: '94.4 茶室',
    freq: '94.4 MHz · 日式茶室',
    hint: '炭火煮水 · 切换茶境',
    visualTemplate: 'campfire',
    reverbWet: 0.28,
    subModes: [
      mkSub(0, '候汤', '铁壶微沸，茶室清寂', 'campfire_night_01', { m_boiling_water: 0.70, fire: 0.30 }, { synths: [{ id: 'synth_tea_pour', rate: 1.2, gain: 0.52 }] }),
      mkSub(1, '沏茶', '水泡轻涌，瓷杯温润', 'campfire_night_02', { m_boiling_water: 0.62, m_bubbles: 0.38, fire: 0.24 }, { synths: [{ id: 'synth_tap_ceramic', rate: 1.5, gain: 0.46 }] }),
      mkSub(2, '雨茶', '庭院细雨，室内煮茶', 'rain_light_01', { m_boiling_water: 0.58, m_rain_on_leaves: 0.52, fire: 0.22 }),
      mkSub(3, '禅茶', '竹风微铃，古刹茶烟', 'photo_dust_quiet', { m_boiling_water: 0.52, m_temple: 0.42, m_wind_chimes: 0.24 }),
    ],
  },
  {
    id: 'rainy_car',
    band: 'C',
    pos: 3,
    dialLabel: '96.0 车内',
    freq: '96.0 MHz · 雨夜车内',
    hint: '停靠路边 · 切换雨势',
    visualTemplate: 'rain',
    reverbWet: 0.26,
    subModes: [
      mkSub(0, '小雨停', '雨落车顶，密闭安心', 'rain_street_02', { m_rain_on_car_roof: 0.80, vinyl: 0.14 }),
      mkSub(1, '雨刮', '雨刮轻摆，街灯倒影', 'rain_window_01', { m_rain_on_car_roof: 0.72, m_windshield_wipers: 0.56 }),
      mkSub(2, '暴雨躲', '倾盆暴雨，车内如堡垒', 'rain_heavy_01', { m_rain_on_car_roof: 0.88, rainHeavy: 0.42, m_windshield_wipers: 0.36 }),
      mkSub(3, '雷雨夜', '远雷滚过，独坐驾驶舱', 'rain_thunder_01', { m_rain_on_car_roof: 0.86, b_storm: 0.42 }, { thunderChance: 0.70 }),
    ],
  },
  {
    id: 'cat_fireside',
    band: 'C',
    pos: 4,
    dialLabel: '97.6 猫咪',
    freq: '97.6 MHz · 炉边猫咪',
    hint: '膝上呼噜 · 切换陪伴',
    visualTemplate: 'campfire',
    reverbWet: 0.22,
    subModes: [
      mkSub(0, '轻呼噜', '猫咪蜷缩，均匀低频震动', 'campfire_night_01', { m_cat_purring: 0.82, vinyl: 0.14 }),
      mkSub(1, '壁炉猫', '炉火融融，伴猫打盹', 'campfire_night_02', { m_cat_purring: 0.76, fire: 0.56 }),
      mkSub(2, '雨夜猫', '窗外听雨，怀里温热', 'rain_window_01', { m_cat_purring: 0.74, m_rain_on_window: 0.48 }),
      mkSub(3, '抚毛', '轻抚猫背与呼噜交织', 'campfire_night_01', { m_cat_purring: 0.78, a_painting_01: 0.34, fire: 0.28 }),
    ],
  },
  {
    id: 'tent_rain',
    band: 'C',
    pos: 5,
    dialLabel: '99.8 帐篷',
    freq: '99.8 MHz · 山野帐篷',
    hint: '蓬布听雨 · 切换露营',
    visualTemplate: 'rain',
    reverbWet: 0.32,
    subModes: [
      mkSub(0, '蓬雨', '雨珠击打帐篷帆布', 'rain_light_01', { m_rain_on_tent: 0.84, windTrees: 0.18 }),
      mkSub(1, '溪营', '帐篷雨声与远处山溪', 'rain_window_01', { m_rain_on_tent: 0.78, b_stream: 0.40 }),
      mkSub(2, '野风', '风过营地，蓬布微响', 'wind_breeze_01', { m_rain_on_tent: 0.74, wind: 0.44, m_crickets: 0.20 }),
      mkSub(3, '雷营', '山谷雷雨，躲在暖睡袋里', 'rain_thunder_01', { m_rain_on_tent: 0.90, m_thunder: 0.38 }, { thunderChance: 0.65 }),
    ],
  },
  {
    id: 'boat_harbor',
    band: 'C',
    pos: 6,
    dialLabel: '101.4 轻舟',
    freq: '101.4 MHz · 夜港轻舟',
    hint: '桨声灯影 · 切换水程',
    visualTemplate: 'sea',
    reverbWet: 0.40,
    subModes: [
      mkSub(0, '泊舟', '船身轻晃，水拍木舷', 'sea_calm_01', { b_boat: 0.76, sea: 0.28 }, { seaCutoff: 1400 }),
      mkSub(1, '摇橹', '木桨划水，夜湖寂静', 'sea_tide_01', { m_rowing_boat: 0.78, m_crickets: 0.22 }),
      mkSub(2, '夜帆', '帆索微响，乘风出海', 'sea_swell_01', { m_sailboat: 0.78, m_seagulls: 0.24, wind: 0.28 }),
      mkSub(3, '潜流', '沉入深海，万物静谧', 'sea_calm_01', { m_underwater: 0.80, m_whale: 0.34 }),
    ],
  },

  // =========================================================================
  // Band D · 乐器与声音疗愈 (5 站 — 含 Lyria 3 高保真音景)
  // =========================================================================
  {
    id: 'tibetan_bowl',
    band: 'D',
    pos: 0,
    dialLabel: '110.4 颂钵',
    freq: '110.4 MHz · 藏式颂钵',
    hint: '青铜泛音 · 切换深浅',
    visualTemplate: 'sea',
    reverbWet: 0.50,
    subModes: [
      mkSub(0, '天鹅绒', 'Lyria 青铜颂钵，极简留白', 'photo_dust_quiet', { l_velvet_bronze_sanctuary: 0.86 }),
      mkSub(1, '古钵', '双层颂钵与稀疏铜磬', 'photo_dust_quiet', { l_velvet_bronze_sanctuary: 0.66, m_singing_bowl: 0.42 }, { synths: [{ id: 'synth_bowl_low', rate: 0.9, gain: 0.48 }] }),
      mkSub(2, '雨钵', '细雨敲窗，伴钵冥想', 'rain_light_01', { l_velvet_bronze_sanctuary: 0.72, rainLight: 0.42 }),
      mkSub(3, '古刹', '山寺钟韵，深沉安神', 'photo_dust_quiet', { l_velvet_bronze_sanctuary: 0.62, m_temple: 0.52, m_wind_in_trees: 0.24 }),
    ],
  },
  {
    id: 'handpan_rain',
    band: 'D',
    pos: 1,
    dialLabel: '112.0 手碟',
    freq: '112.0 MHz · 雨夜手碟',
    hint: '空灵律动 · 切换伴境',
    visualTemplate: 'rain',
    reverbWet: 0.46,
    subModes: [
      mkSub(0, '独奏', 'Lyria 青铜手碟，催眠分解', 'rain_light_01', { l_weight_of_bronze: 0.86 }),
      mkSub(1, '雨碟', '手碟轻敲，雨滴沾窗', 'rain_window_01', { l_weight_of_bronze: 0.76, m_rain_on_window: 0.44 }),
      mkSub(2, '溪碟', '山涧清泉，伴手碟泛音', 'wind_breeze_01', { l_weight_of_bronze: 0.72, b_stream: 0.46 }),
      mkSub(3, '炉碟', '炉边余炭，温暖低鸣', 'campfire_night_01', { l_weight_of_bronze: 0.70, fire: 0.46 }),
    ],
  },
  {
    id: 'wind_chimes',
    band: 'D',
    pos: 2,
    dialLabel: '113.6 风铃',
    freq: '113.6 MHz · 屋檐风铃',
    hint: '晚风摇铃 · 切换材质',
    visualTemplate: 'wind',
    reverbWet: 0.44,
    subModes: [
      mkSub(0, '玻璃铃', '晚风拂过，玻璃轻叮', 'wind_breeze_01', { m_wind_chimes: 0.76, windTrees: 0.34 }, { synths: [{ id: 'synth_chime_glass', rate: 2.2, gain: 0.48 }] }),
      mkSub(1, '竹风铃', '空心竹铃，木质清脆', 'wind_breeze_01', { m_wind_in_trees: 0.56, m_wind_chimes: 0.42 }, { synths: [{ id: 'synth_chime_bamboo', rate: 2.6, gain: 0.58 }] }),
      mkSub(2, '雨铃', '微雨廊下，风铃稀疏', 'rain_light_01', { m_wind_chimes: 0.64, m_rain_on_leaves: 0.52 }),
      mkSub(3, '夏夜铃', '夏夜虫鸣与廊檐清铃', 'wind_breeze_01', { m_wind_chimes: 0.62, m_crickets: 0.48, b_summer_night: 0.30 }),
    ],
  },
  {
    id: 'midnight_felt',
    band: 'D',
    pos: 3,
    dialLabel: '115.2 轻弦',
    freq: '115.2 MHz · 深夜轻弦',
    hint: '毛毡柔音 · 切换助眠',
    visualTemplate: 'campfire',
    reverbWet: 0.48,
    subModes: [
      mkSub(0, '独夜', 'Lyria 毛毡轻弦，温柔包裹', 'photo_embers_dusk', { l_midnight_felt: 0.86 }),
      mkSub(1, '微雨', '深夜小雨，伴轻弦入眠', 'rain_light_01', { l_midnight_felt: 0.76, rainLight: 0.42 }),
      mkSub(2, '黑胶', '老唱片暖噪与轻弦交融', 'photo_embers_dusk', { l_midnight_felt: 0.78, m_vinyl_effect: 0.34 }),
      mkSub(3, '壁炉', '炉火低燃，极致安抚', 'campfire_night_01', { l_midnight_felt: 0.72, fire: 0.48 }),
    ],
  },
  {
    id: 'bronze_space',
    band: 'D',
    pos: 4,
    dialLabel: '116.8 深空',
    freq: '116.8 MHz · 青铜冥想',
    hint: '低频下沉 · 切换维度',
    visualTemplate: 'sea',
    reverbWet: 0.55,
    subModes: [
      mkSub(0, '重力', 'Lyria 深空青铜冥想', 'sea_calm_01', { l_bronze_gravity: 0.86 }),
      mkSub(1, '深海', '深海潜流与青铜共鸣', 'sea_calm_01', { l_bronze_gravity: 0.74, m_underwater: 0.48 }),
      mkSub(2, '鲸吟', '远海鲸歌，浩瀚宁静', 'sea_swell_01', { l_bronze_gravity: 0.68, m_whale: 0.48, sea: 0.32 }),
      mkSub(3, '双钵', '重力低鸣叠加天鹅绒颂钵', 'sea_calm_01', { l_bronze_gravity: 0.64, l_velvet_bronze_sanctuary: 0.54 }),
    ],
  },

  // =========================================================================
  // Band E · 近场轻语与显影 (3 站)
  // =========================================================================
  {
    id: 'photo',
    band: 'E',
    pos: 0,
    dialLabel: '107.6 显影',
    freq: '107.6 MHz · 万物调频',
    hint: '拖入任意照片造境 · 切换气候',
    visualTemplate: 'photo',
    reverbWet: 0.42,
    subModes: [
      mkSub(0, '浮尘', '光柱微尘，静谧旧影', 'photo_dust_quiet', { vinyl: 0.28, m_vinyl_effect: 0.22 }),
      mkSub(1, '夜雨', '雨丝斜落，暗巷回响', 'rain_street_02', { rainMid: 0.68, wind: 0.26, vinyl: 0.20 }),
      mkSub(2, '余烬', '暖光火星，温柔余温', 'photo_embers_dusk', { fire: 0.64, vinyl: 0.22 }),
      mkSub(3, '落雪', '银霜静落，极夜留白', 'photo_cold_snow', { wind: 0.54, windHowl: 0.22, vinyl: 0.20 }),
    ],
  },
  {
    id: 'whisper_radio',
    band: 'E',
    pos: 1,
    dialLabel: '108.4 短波',
    freq: '108.4 MHz · 深夜短波',
    hint: '电子管暖噪 · 纯净无声',
    visualTemplate: 'photo',
    reverbWet: 0.24,
    subModes: [
      mkSub(0, '纯底噪', '电子管暖声房间底噪', 'photo_dust_quiet', { vinyl: 0.52, m_vinyl_effect: 0.36 }),
      mkSub(1, '雨夜波', '窗外微雨，暖灯静候', 'rain_light_01', { vinyl: 0.34, rainLight: 0.56, m_vinyl_effect: 0.24 }),
      mkSub(2, '炉边波', '炉火微炭，暖管轻鸣', 'campfire_night_01', { vinyl: 0.32, fire: 0.54, m_vinyl_effect: 0.24 }),
      mkSub(3, '夜读波', '纸页翻动，静谧无言', 'photo_dust_quiet', { vinyl: 0.34, m_paper: 0.44 }, { synths: [{ id: 'synth_page_turn', rate: 1.4, gain: 0.48 }] }),
    ],
  },
  {
    id: 'vinyl_night',
    band: 'E',
    pos: 2,
    dialLabel: '109.6 黑胶',
    freq: '109.6 MHz · 深夜黑胶',
    hint: '温暖底噪 · 切换房间',
    visualTemplate: 'campfire',
    reverbWet: 0.30,
    subModes: [
      mkSub(0, '空转', '黑胶唱针空转，温暖爆豆', 'photo_embers_dusk', { m_vinyl_effect: 0.76, vinyl: 0.24 }, { synths: [{ id: 'synth_vinyl_pop', rate: 4.0, gain: 0.50 }] }),
      mkSub(1, '吊扇夜', '夏夜老吊扇与黑胶底噪', 'photo_dust_quiet', { m_vinyl_effect: 0.56, m_ceiling_fan: 0.52 }),
      mkSub(2, '洗衣房', '深夜洗衣房低鸣，极度催眠', 'photo_dust_quiet', { m_laundry_room: 0.72, m_vinyl_effect: 0.28 }),
      mkSub(3, '幻灯夜', '旧胶片幻灯机与黑胶余温', 'photo_embers_dusk', { m_slide_projector: 0.60, m_vinyl_effect: 0.46 }),
    ],
  },
];

export const PHOTO_CLIMATE_BY_SUB: [ClimateKind, ClimateKind, ClimateKind, ClimateKind] = [
  'dust',
  'rain',
  'embers',
  'snow',
];

const SCENE_VISUAL_META: Record<string, { plateUrl: string; atmosMode: AtmosMode; warmth: number }> = {
  // Band A (new 4 — all bespoke!)
  stream: { plateUrl: '/scenes/stream_plate.jpg', atmosMode: 'ripples', warmth: 0.32 },
  bamboo_forest: { plateUrl: '/scenes/bamboo_forest_plate.jpg', atmosMode: 'dust', warmth: 0.36 },
  summer_night: { plateUrl: '/scenes/summer_night_plate.jpg', atmosMode: 'embers', warmth: 0.62 },
  eaves_rain: { plateUrl: '/scenes/eaves_rain_plate.jpg', atmosMode: 'rain', warmth: 0.56 },
  // Band B (all 7 bespoke!)
  study_writing: { plateUrl: '/scenes/study_writing_plate.jpg', atmosMode: 'dust', warmth: 0.72 },
  library_pages: { plateUrl: '/scenes/library_pages_plate.jpg', atmosMode: 'dust', warmth: 0.68 },
  mech_keyboard: { plateUrl: '/scenes/mech_keyboard_plate.jpg', atmosMode: 'dust', warmth: 0.62 },
  wood_tapping: { plateUrl: '/scenes/wood_tapping_plate.jpg', atmosMode: 'dust', warmth: 0.66 },
  brush_sweeping: { plateUrl: '/scenes/brush_sweeping_plate.jpg', atmosMode: 'dust', warmth: 0.60 },
  ear_care_asmr: { plateUrl: '/scenes/ear_care_plate.jpg', atmosMode: 'dust', warmth: 0.70 },
  vintage_clock: { plateUrl: '/scenes/vintage_clock_plate.jpg', atmosMode: 'dust', warmth: 0.74 },
  // Band C (all 7 bespoke!)
  night_cafe: { plateUrl: '/scenes/night_cafe_plate.jpg', atmosMode: 'rain', warmth: 0.78 },
  night_train: { plateUrl: '/scenes/night_train_plate.jpg', atmosMode: 'snow', warmth: 0.42 },
  tea_room: { plateUrl: '/scenes/tea_room_plate.jpg', atmosMode: 'embers', warmth: 0.76 },
  rainy_car: { plateUrl: '/scenes/rainy_car_plate.jpg', atmosMode: 'rain', warmth: 0.50 },
  cat_fireside: { plateUrl: '/scenes/cat_fireside_plate.jpg', atmosMode: 'embers', warmth: 0.84 },
  tent_rain: { plateUrl: '/scenes/tent_rain_plate.jpg', atmosMode: 'rain', warmth: 0.64 },
  boat_harbor: { plateUrl: '/scenes/boat_harbor_plate.jpg', atmosMode: 'ripples', warmth: 0.44 },
  // Band D (all 5 bespoke!)
  tibetan_bowl: { plateUrl: '/scenes/tibetan_bowl_plate.jpg', atmosMode: 'ripples', warmth: 0.76 },
  handpan_rain: { plateUrl: '/scenes/handpan_rain_plate.jpg', atmosMode: 'rain', warmth: 0.56 },
  wind_chimes: { plateUrl: '/scenes/wind_chimes_plate.jpg', atmosMode: 'dust', warmth: 0.52 },
  midnight_felt: { plateUrl: '/scenes/midnight_felt_plate.jpg', atmosMode: 'embers', warmth: 0.72 },
  bronze_space: { plateUrl: '/scenes/bronze_space_plate.jpg', atmosMode: 'ripples', warmth: 0.46 },
  // Band E (photo uses its own darkroom shader + 2 bespoke!)
  whisper_radio: { plateUrl: '/scenes/whisper_radio_plate.jpg', atmosMode: 'dust', warmth: 0.72 },
  vinyl_night: { plateUrl: '/scenes/vinyl_night_plate.jpg', atmosMode: 'dust', warmth: 0.76 },
};

export function getSceneSpec(id: SceneId): SceneSpec {
  const base = SCENE_CATALOG.find((s) => s.id === id) ?? SCENE_CATALOG[0];
  const vis = SCENE_VISUAL_META[base.id];
  return vis ? { ...base, ...vis } : base;
}

export function getBandScenes(band: BandId): SceneSpec[] {
  return SCENE_CATALOG.filter((s) => s.band === band).map((s) => {
    const vis = SCENE_VISUAL_META[s.id];
    return vis ? { ...s, ...vis } : s;
  });
}
