import './style.css';
import { clamp, dampValue } from './core/physics';
import {
  BAND_CATALOG,
  getBandScenes,
  getSceneSpec,
  PHOTO_CLIMATE_BY_SUB,
  type BandId,
  type SubLevel,
} from './core/scenes';
import { store } from './core/state';
import { AudioEngine } from './engine/audio/AudioEngine';
import { OpticalRenderer } from './engine/webgl/Renderer';
import { DropZone } from './ui/DropZone';
import { MixerDrawer } from './ui/MixerDrawer';
import { TuningDial } from './ui/TuningDial';

const viewportEl = document.getElementById('viewport') as HTMLElement;
const glCanvas = document.getElementById('gl-canvas') as HTMLCanvasElement;
const dialCanvas = document.getElementById('dial-canvas') as HTMLCanvasElement;
const bandBar = document.getElementById('band-bar') as HTMLElement;
const subNotchBar = document.getElementById('sub-notch-bar') as HTMLElement;
const ignitionVeil = document.getElementById('ignition-veil') as HTMLElement;
const wardBtn = document.getElementById('ward-btn') as HTMLButtonElement;
const mixerBtn = document.getElementById('mixer-btn') as HTMLButtonElement;
const mixerDrawerEl = document.getElementById('mixer-drawer') as HTMLElement;
const wardFilament = document.getElementById('ward-filament') as HTMLElement;
const radioWhisper = document.getElementById('radio-whisper') as HTMLElement;
const radioFreqEl = document.getElementById('radio-freq') as HTMLElement;
const radioTextEl = document.getElementById('radio-text') as HTMLElement;
const postcardStamp = document.getElementById('postcard-stamp') as HTMLElement;
const postcardMetaEl = document.getElementById('postcard-meta') as HTMLElement;
const dialHintEl = document.getElementById('dial-hint') as HTMLElement;
const dropVeil = document.getElementById('drop-veil') as HTMLElement;
const photoInput = document.getElementById('photo-input') as HTMLInputElement;

const renderer = new OpticalRenderer(glCanvas);
const audio = new AudioEngine();

const isCoarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
let idleTimer: number | null = null;
let mixer: MixerDrawer;

function wakeHud(): void {
  viewportEl.classList.remove('is-idle');
  if (idleTimer !== null) window.clearTimeout(idleTimer);
  idleTimer = window.setTimeout(() => {
    if (store.current.ignited && !mixer?.isOpen()) {
      viewportEl.classList.add('is-idle');
    }
  }, isCoarsePointer ? 4800 : 3000);
}

function renderBandBar(): void {
  const activeBand = store.current.band;
  bandBar.innerHTML = '';
  let activeBtn: HTMLButtonElement | null = null;
  for (const b of BAND_CATALOG) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'band-pill';
    btn.setAttribute('role', 'tab');
    const isActive = b.id === activeBand;
    btn.setAttribute('aria-selected', String(isActive));
    btn.title = b.desc;
    btn.textContent = b.shortLabel;
    btn.addEventListener('click', () => {
      switchBand(b.id);
    });
    if (isActive) activeBtn = btn;
    bandBar.appendChild(btn);
  }
  if (activeBtn && window.innerWidth <= 640) {
    activeBtn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }
}

function switchBand(band: BandId, targetPos = 0): void {
  if (store.current.band === band && targetPos === store.current.dialPosition) return;
  audio.playRadioSweep();
  dial.setBand(band, targetPos);
  audio.syncFromState();
  renderBandBar();
  renderSubNotches();
  wakeHud();
}

function renderSubNotches(): void {
  const s = store.current;
  const spec = getSceneSpec(s.scene);
  const currentSub = s.subLevels[s.scene] ?? 0;

  subNotchBar.innerHTML = '';
  for (const sub of spec.subModes) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sub-notch';
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(sub.level === currentSub));
    btn.textContent = sub.label;
    btn.addEventListener('click', () => {
      setSubLevel(sub.level);
    });
    subNotchBar.appendChild(btn);
  }
  dialHintEl.textContent = `${spec.subModes[currentSub].hint} · ${spec.hint}`;
}

function setSubLevel(level: SubLevel): void {
  const s = store.current;
  const nextSubLevels = { ...s.subLevels, [s.scene]: level };
  store.patch({ subLevels: nextSubLevels });
  audio.playRatchetClick(0.85);
  wakeHud();

  if (s.scene === 'campfire') {
    const targetEnergy = [0.22, 0.50, 0.76, 0.96][level];
    store.patch({ fireEnergy: targetEnergy });
    if (level >= 2) {
      renderer.triggerStokeBurst(0.65);
      audio.playStokeBurst();
    }
  } else if ((s.scene === 'rain' || s.scene === 'rainy_car' || s.scene === 'tent_rain') && level === 3) {
    audio.triggerThunderNow();
  } else if (s.scene === 'photo' && s.photoProfile) {
    store.patch({
      photoProfile: {
        ...s.photoProfile,
        climate: PHOTO_CLIMATE_BY_SUB[level],
      },
    });
  }

  audio.syncFromState();
  audio.triggerSceneBroadcast();
  renderSubNotches();
}

const dial = new TuningDial(
  dialCanvas,
  (intensity) => audio.playRatchetClick(intensity),
  wakeHud,
  () => {
    audio.syncFromState();
    audio.triggerSceneBroadcast();
  }
);

mixer = new MixerDrawer(mixerDrawerEl, mixerBtn, audio, (recipe) => {
  const scenes = getBandScenes(recipe.band);
  const target = scenes.find((c) => c.id === recipe.scene);
  dial.setBand(recipe.band, target?.pos ?? 0);
  store.patch({
    subLevels: { ...store.current.subLevels, [recipe.scene]: recipe.subLevel },
    mixerLayers: recipe.mixerLayers.map((l) => ({ ...l })),
    triggerDensity: recipe.triggerDensity,
  });
  audio.playRadioSweep();
  audio.syncFromState();
  renderBandBar();
  renderSubNotches();
});

new DropZone(viewportEl, dropVeil, photoInput, (img) => {
  void audio.ignite().then(() => {
    store.patch({ ignited: true });
    ignitionVeil.classList.add('is-ignited');
    renderer.setPhotoImage(img);
    renderer.startDarkroomDevelop();
    dial.setBand('E', 0);
    audio.syncFromState();
    audio.triggerSceneBroadcast();
    renderBandBar();
    renderSubNotches();
    wakeHud();
  });
});

async function igniteArtifact(): Promise<void> {
  if (store.current.ignited) return;
  await audio.ignite();
  store.patch({ ignited: true });
  ignitionVeil.classList.add('is-ignited');
  wakeHud();
  window.setTimeout(() => {
    audio.triggerSceneBroadcast();
  }, 1400);
}

ignitionVeil.addEventListener('click', () => void igniteArtifact());
ignitionVeil.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    void igniteArtifact();
  }
});

wardBtn.addEventListener('click', () => {
  const next = !store.current.wardEnabled;
  wardBtn.setAttribute('aria-pressed', String(next));
  viewportEl.classList.toggle('ward-active', next);
  void audio.toggleWard(next);
  wakeHud();
});

store.subscribe((s, changed) => {
  if (changed === 'radioOnAir' || changed === 'radioText' || changed === 'radioFreq') {
    radioWhisper.classList.toggle('is-on-air', s.radioOnAir);
    radioFreqEl.textContent = s.radioFreq;
    radioTextEl.textContent = s.radioText;
  }

  if (changed === 'wardEnergy') {
    wardFilament.style.setProperty('--ward-energy', s.wardEnergy.toFixed(3));
  }

  if (changed === 'band') {
    renderBandBar();
  }

  if (changed === 'scene' || changed === 'photoProfile' || changed === 'subLevels') {
    const showStamp = s.scene === 'photo' && Boolean(s.photoProfile);
    postcardStamp.style.display = showStamp ? 'block' : 'none';
    if (showStamp && s.photoProfile) {
      postcardMetaEl.textContent = s.photoProfile.stampLabel;
    }
    renderSubNotches();
  }

  if (
    changed === 'fireEnergy' ||
    changed === 'windowOpen' ||
    changed === 'scene' ||
    changed === 'subLevels'
  ) {
    audio.syncFromState();
  }
});

renderBandBar();
renderSubNotches();

// 3D 视差传感器 + 场景直接物理触摸（拨火 / 开窗 / 交互式双耳采耳 & 材质敲击）
let canvasDragging = false;
let lastY = 0;
let lastX = 0;
let stokeCooldown = 0;
let touchCooldown = 0;

glCanvas.addEventListener('pointerdown', (e) => {
  // Tapping outside the open mixer drawer closes it cleanly (especially on mobile bottom sheet)
  if (mixer?.isOpen()) {
    void mixer.toggle(false);
    wakeHud();
    return;
  }

  canvasDragging = true;
  lastX = e.clientX;
  lastY = e.clientY;
  wakeHud();

  const uvX = clamp(e.clientX / Math.max(1, window.innerWidth), 0, 1);
  const uvY = clamp(e.clientY / Math.max(1, window.innerHeight), 0, 1);
  renderer.triggerTouchPulse(uvX, uvY);

  if (!store.current.ignited) return;
  const nx = clamp(uvX * 2 - 1, -1, 1);
  if (store.current.scene === 'wood_tapping') {
    const sub = store.current.subLevels.wood_tapping ?? 0;
    const preset = ['synth_tap_hollow_wood', 'synth_tap_glass', 'synth_tap_bamboo', 'synth_tap_desk'][sub];
    audio.triggerInteractiveTouch(preset, nx * 0.85, 0.78);
  } else if (store.current.scene === 'ear_care_asmr') {
    const sub = store.current.subLevels.ear_care_asmr ?? 0;
    const preset = sub === 1 ? 'synth_ear_cotton' : 'synth_ear_brush';
    audio.triggerInteractiveTouch(preset, nx * 0.92, 0.82);
  }
});

window.addEventListener('pointerup', () => {
  canvasDragging = false;
});

window.addEventListener('pointermove', (e) => {
  const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
  const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
  store.patch({ parallaxX: clamp(nx, -1, 1), parallaxY: clamp(ny, -1, 1) });
  wakeHud();

  if (!store.current.ignited) return;

  const dx = e.clientX - lastX;
  const dy = e.clientY - lastY;
  lastX = e.clientX;
  lastY = e.clientY;
  const speed = Math.hypot(dx, dy);
  const now = performance.now();

  if (store.current.scene === 'campfire') {
    const inFireZone = nx > -0.25 && nx < 0.72 && ny > -0.15 && ny < 0.80;
    if (inFireZone && speed > 14 && now - stokeCooldown > 280) {
      stokeCooldown = now;
      const nextEnergy = clamp(store.current.fireEnergy + 0.24, 0.2, 1.0);
      store.patch({ fireEnergy: nextEnergy });
      renderer.triggerStokeBurst(1.0);
      audio.playStokeBurst();
    }
  } else if (store.current.scene === 'rain' && canvasDragging) {
    const nextOpen = clamp(store.current.windowOpen - dy / (window.innerHeight * 0.6), 0, 1);
    store.patch({ windowOpen: nextOpen });
  } else if (store.current.scene === 'ear_care_asmr' && canvasDragging && speed > 6 && now - touchCooldown > 240) {
    touchCooldown = now;
    const sub = store.current.subLevels.ear_care_asmr ?? 0;
    const preset = sub === 1 ? 'synth_ear_cotton' : 'synth_ear_brush';
    audio.triggerInteractiveTouch(preset, clamp(nx, -0.95, 0.95), 0.78);
  }
});

window.addEventListener('deviceorientation', (e) => {
  if (e.gamma === null || e.beta === null) return;
  const px = clamp(e.gamma / 32, -1, 1);
  const py = clamp((e.beta - 38) / 32, -1, 1);
  store.patch({ parallaxX: px, parallaxY: py });
});

// 快捷键：1-8 切当前波段站点 / 上下键切档位 / M 打开叠音台 / R 触发电波
window.addEventListener('keydown', (e) => {
  if (!store.current.ignited) return;
  if ((e.target as HTMLElement | null)?.tagName === 'INPUT') return;

  if (e.key === 'm' || e.key === 'M') {
    void mixer.toggle();
  } else if (e.key === 'r' || e.key === 'R') {
    audio.triggerSceneBroadcast();
  } else if (e.key === ' ' || e.key === 'c' || e.key === 'C') {
    if (store.current.wardEnabled) {
      e.preventDefault();
      audio.triggerWardDemoPulse();
    }
  } else if (e.key >= '1' && e.key <= '8') {
    const idx = Number(e.key) - 1;
    if (idx < getBandScenes(store.current.band).length) {
      dial.snapTo(idx);
    }
  } else if (e.key === 'ArrowUp' || e.key === 'e' || e.key === 'E') {
    const cur = store.current.subLevels[store.current.scene] ?? 0;
    if (cur < 3) setSubLevel((cur + 1) as SubLevel);
  } else if (e.key === 'ArrowDown' || e.key === 'q' || e.key === 'Q') {
    const cur = store.current.subLevels[store.current.scene] ?? 0;
    if (cur > 0) setSubLevel((cur - 1) as SubLevel);
  }
});

const handleViewportResize = () => {
  renderer.resize();
  dial.resize();
};
window.addEventListener('resize', handleViewportResize);
window.addEventListener('orientationchange', () => {
  window.setTimeout(handleViewportResize, 120);
});
window.visualViewport?.addEventListener('resize', handleViewportResize);

// 60fps 主循环
let prevTime = performance.now();
function frame(now: number): void {
  const dt = Math.min((now - prevTime) * 0.001, 0.05);
  prevTime = now;

  if (store.current.ignited && store.current.scene === 'campfire') {
    const baseTarget = [0.20, 0.44, 0.68, 0.90][store.current.subLevels.campfire ?? 2];
    const cooled = dampValue(store.current.fireEnergy, Math.min(0.22, baseTarget), 0.012, dt);
    if (Math.abs(cooled - store.current.fireEnergy) > 0.0005) {
      store.patch({ fireEnergy: cooled });
    }
  }

  if (store.current.lightningFlash > 0.001) {
    const nextFlash = dampValue(store.current.lightningFlash, 0, 5.8, dt);
    store.patch({ lightningFlash: nextFlash < 0.005 ? 0 : nextFlash });
  }

  dial.step(dt);
  renderer.render(store.current, dt);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
