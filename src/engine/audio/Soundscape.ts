import type { SynthTriggerSpec } from '../../core/scenes';
import type { MixerLayerState, SoundscapeMix, TriggerDensity } from '../../core/state';
import type { AudioAssetPool } from './AudioAssetPool';
import type { FoleySynth } from './FoleySynth';
import { createBrownNoiseBuffer, createPinkNoiseBuffer, tryLoadAudioBuffer } from './noiseBuffers';
import type { SpatialEventBus } from './SpatialEventBus';

interface ActiveBed {
  id: string;
  gain: GainNode;
  filter: BiquadFilterNode;
  panner: StereoPannerNode;
  source: AudioBufferSourceNode | null;
  disposeTimer: number | null;
  hasRef: boolean;
  disposed: boolean;
}

/**
 * 数据驱动多层声景引擎：
 * - 按需从 AudioAssetPool 懒加载底噪床，退出 600ms 淡出释放 RefCount
 * - 支持主场景 + 最多 5 路自由叠音层（按 soundId 去重，叠层优先）
 * - 支持多路并发 Gain Staging 衰减补偿、恐音症平滑静音、触发密度切换与 HRTF 微事件调度
 */
export class Soundscape {
  private activeBeds = new Map<string, ActiveBed>();
  private brownFallback: AudioBuffer;
  private pinkFallback: AudioBuffer;

  private fireLevel = 0.72;
  private rainLevel = 0;
  private windowOpen = 0.18;
  private thunderChance = 0;
  private densityMult = 1.0;
  private misophoniaFilter = false;
  private activeSynths: Array<{ id: string; rate: number; gain: number; pan?: number; nearField?: boolean }> = [];
  private activeEventLayers: Array<{ id: string; rate: number; gain: number; pan: number }> = [];

  private eventTimer: number | null = null;
  private thunderTimer: number | null = null;
  private crackleSamples: AudioBuffer[] = [];
  private raindropSamples: AudioBuffer[] = [];
  private thunderSamples: AudioBuffer[] = [];

  constructor(
    private ctx: AudioContext,
    private output: AudioNode,
    private pool: AudioAssetPool,
    private spatialBus: SpatialEventBus,
    private foley: FoleySynth,
    private onLightningFlash: () => void
  ) {
    this.brownFallback = createBrownNoiseBuffer(ctx, 8);
    this.pinkFallback = createPinkNoiseBuffer(ctx, 8);

    void this.preloadCoreEvents();
    this.scheduleNextMicroEvent();
    this.scheduleNextThunder();
  }

  updateMix(
    sceneMix: SoundscapeMix,
    sceneSynths: SynthTriggerSpec[],
    mixerLayers: MixerLayerState[],
    opts: {
      fireEnergy: number;
      windowOpen: number;
      seaCutoff?: number;
      thunderChance?: number;
      triggerDensity: TriggerDensity;
      misophoniaFilter: boolean;
    }
  ): void {
    const now = this.ctx.currentTime;
    this.windowOpen = opts.windowOpen;
    this.thunderChance = opts.thunderChance ?? 0;
    this.densityMult = opts.triggerDensity === 'active' ? 1.65 : 0.78;
    this.misophoniaFilter = opts.misophoniaFilter;

    // 1. Merge beds: sceneMix + mixerLayers (deduplicated by soundId, user layer overrides)
    const desiredBeds = new Map<string, { gain: number; pan: number }>();
    for (const [id, rawGain] of Object.entries(sceneMix)) {
      if (rawGain > 0.005) {
        desiredBeds.set(id, { gain: rawGain, pan: 0 });
      }
    }

    const nextSynths: Array<{ id: string; rate: number; gain: number; pan?: number; nearField?: boolean }> = [];
    const nextEvents: Array<{ id: string; rate: number; gain: number; pan: number }> = [];

    for (const syn of sceneSynths) {
      nextSynths.push({ id: syn.id, rate: syn.rate, gain: syn.gain, nearField: syn.nearField });
    }

    for (const layer of mixerLayers) {
      if (layer.gain <= 0.005) continue;
      const entry = this.pool.getEntry(layer.soundId);
      const kind = entry?.type ?? (layer.soundId.startsWith('synth_') ? 'synth' : 'bed');
      if (kind === 'synth') {
        // Deduplicate synth by id: user layer overrides
        const idx = nextSynths.findIndex((s) => s.id === layer.soundId);
        const item = {
          id: layer.soundId,
          rate: 3.2 * layer.density,
          gain: layer.gain,
          pan: layer.pan,
          nearField: entry?.tags.includes('ear_care'),
        };
        if (idx >= 0) nextSynths[idx] = item;
        else nextSynths.push(item);
      } else if (kind === 'event') {
        nextEvents.push({ id: layer.soundId, rate: 2.0 * layer.density, gain: layer.gain, pan: layer.pan });
      } else {
        desiredBeds.set(layer.soundId, { gain: layer.gain, pan: layer.pan });
      }
    }

    this.activeSynths = nextSynths;
    this.activeEventLayers = nextEvents;

    // Track fire & rain levels for legacy micro-event generators
    const rawFire = desiredBeds.get('fire')?.gain ?? 0;
    this.fireLevel = rawFire * (0.35 + opts.fireEnergy * 0.78);
    this.rainLevel = Math.max(
      desiredBeds.get('rainLight')?.gain ?? 0,
      desiredBeds.get('rainMid')?.gain ?? 0,
      desiredBeds.get('rainHeavy')?.gain ?? 0
    );

    // Gain Staging compensation when many layers play concurrently (prevent clipping before Master Compressor)
    const activeCount = Math.max(1, desiredBeds.size);
    const stagingComp = activeCount <= 2 ? 1.0 : 1.0 / Math.sqrt(activeCount * 0.55);

    const openMult = 0.65 + opts.windowOpen * 0.45;
    const rainCutoff = 460 * Math.pow(31, opts.windowOpen);
    const seaCutoff = opts.seaCutoff ?? 3600;

    // 2. Mount or update desired beds
    for (const [id, spec] of desiredBeds.entries()) {
      const bed = this.ensureBed(id);
      if (bed.disposeTimer !== null) {
        window.clearTimeout(bed.disposeTimer);
        bed.disposeTimer = null;
      }

      const mutedByFilter = this.misophoniaFilter && this.pool.isSensitive(id);
      let g = mutedByFilter ? 0 : spec.gain * stagingComp;

      // Apply scene-specific dynamic curves for original interactive beds
      if (id === 'fire') {
        g = mutedByFilter ? 0 : spec.gain * (0.35 + opts.fireEnergy * 0.78) * stagingComp;
        bed.filter.frequency.setTargetAtTime(1600 + opts.fireEnergy * 9600, now, 0.3);
      } else if (id === 'rainLight' || id === 'rainMid' || id === 'rainHeavy') {
        g = mutedByFilter ? 0 : spec.gain * openMult * stagingComp;
        bed.filter.frequency.setTargetAtTime(rainCutoff, now, 0.18);
      } else if (id === 'wind') {
        g = mutedByFilter ? 0 : spec.gain * (0.6 + opts.windowOpen * 0.45) * stagingComp;
      } else if (id === 'sea') {
        bed.filter.frequency.setTargetAtTime(seaCutoff, now, 0.35);
      }

      const entryScale = this.pool.getEntry(id)?.defaultGain ?? 0.65;
      bed.gain.gain.setTargetAtTime(g * entryScale, now, 0.28);
      bed.panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, spec.pan)), now, 0.15);
    }

    // 3. Fade out & release beds no longer desired
    for (const [id, bed] of this.activeBeds.entries()) {
      if (!desiredBeds.has(id) && bed.disposeTimer === null) {
        bed.gain.gain.setTargetAtTime(0, now, 0.18);
        bed.disposeTimer = window.setTimeout(() => {
          this.teardownBed(id);
        }, 720);
      }
    }
  }

  triggerThunderNow(): void {
    this.onLightningFlash();
    if (this.thunderSamples.length === 0) return;
    const buf = this.thunderSamples[Math.floor(Math.random() * this.thunderSamples.length)];
    window.setTimeout(() => {
      this.spatialBus.playBuffer(buf, {
        pan: (Math.random() - 0.5) * 0.65,
        gain: 0.68,
        rate: 0.92 + Math.random() * 0.16,
      });
    }, 180);
  }

  dispose(): void {
    if (this.eventTimer !== null) window.clearTimeout(this.eventTimer);
    if (this.thunderTimer !== null) window.clearTimeout(this.thunderTimer);
    for (const id of Array.from(this.activeBeds.keys())) {
      this.teardownBed(id);
    }
  }

  private ensureBed(id: string): ActiveBed {
    const existing = this.activeBeds.get(id);
    if (existing) return existing;

    const gain = this.ctx.createGain();
    gain.gain.value = 0;

    const filter = this.ctx.createBiquadFilter();
    filter.type = id === 'vinyl' ? 'highpass' : 'lowpass';
    filter.frequency.value = id === 'vinyl' ? 140 : 14000;

    const panner = this.ctx.createStereoPanner();
    panner.pan.value = 0;

    gain.connect(filter).connect(panner).connect(this.output);

    const bed: ActiveBed = {
      id,
      gain,
      filter,
      panner,
      source: null,
      disposeTimer: null,
      hasRef: false,
      disposed: false,
    };
    this.activeBeds.set(id, bed);

    void this.pool.getBuffer(id).then((decoded) => {
      if (bed.disposed) return;
      const src = this.ctx.createBufferSource();
      if (decoded) {
        src.buffer = decoded;
        this.pool.acquire(id);
        bed.hasRef = true;
      } else {
        src.buffer = id.includes('fire') || id.includes('sea') ? this.brownFallback : this.pinkFallback;
      }
      src.loop = true;
      src.connect(bed.gain);
      const offset = Math.random() * Math.min(2, Math.max(0.1, src.buffer.duration * 0.4));
      src.start(0, offset);
      bed.source = src;
    });

    return bed;
  }

  private teardownBed(id: string): void {
    const bed = this.activeBeds.get(id);
    if (!bed) return;
    bed.disposed = true;
    if (bed.disposeTimer !== null) {
      window.clearTimeout(bed.disposeTimer);
      bed.disposeTimer = null;
    }
    if (bed.source) {
      try {
        bed.source.stop();
        bed.source.disconnect();
      } catch {
        // ignore
      }
      bed.source = null;
    }
    try {
      bed.gain.disconnect();
      bed.filter.disconnect();
      bed.panner.disconnect();
    } catch {
      // ignore
    }
    if (bed.hasRef) {
      this.pool.release(id);
      bed.hasRef = false;
    }
    this.activeBeds.delete(id);
  }

  private async preloadCoreEvents(): Promise<void> {
    const loads: Promise<void>[] = [];
    for (let i = 1; i <= 4; i++) {
      loads.push(
        tryLoadAudioBuffer(this.ctx, `/audio/events/wood_pop_0${i}.opus`).then((b) => {
          if (b) this.crackleSamples.push(b);
        }),
        tryLoadAudioBuffer(this.ctx, `/audio/events/raindrop_0${i}.opus`).then((b) => {
          if (b) this.raindropSamples.push(b);
        })
      );
    }
    for (let i = 1; i <= 3; i++) {
      loads.push(
        tryLoadAudioBuffer(this.ctx, `/audio/events/thunder_0${i}.opus`).then((b) => {
          if (b) this.thunderSamples.push(b);
        })
      );
    }
    await Promise.all(loads);
  }

  private scheduleNextMicroEvent(): void {
    const delayMs = 240 + Math.random() * 260;
    this.eventTimer = window.setTimeout(() => {
      const now = this.ctx.currentTime;
      const tickSec = delayMs / 1000;

      // 1. Legacy fire crackles
      if (this.fireLevel > 0.14 && Math.random() < (0.28 + this.fireLevel * 0.4) * this.densityMult) {
        const pan = (Math.random() - 0.5) * 0.85;
        if (this.crackleSamples.length > 0) {
          this.spatialBus.playBuffer(
            this.crackleSamples[Math.floor(Math.random() * this.crackleSamples.length)],
            { pan, gain: 0.35 * this.fireLevel, rate: 0.88 + Math.random() * 0.28 }
          );
        } else {
          this.foley.triggerWoodCrackle(now + 0.01, pan, 0.45 * this.fireLevel);
        }
      }

      // 2. Legacy raindrops
      if (this.rainLevel > 0.15 && Math.random() < (0.20 + this.rainLevel * 0.38) * this.densityMult) {
        const pan = (Math.random() - 0.5) * 1.1;
        if (this.raindropSamples.length > 0) {
          this.spatialBus.playBuffer(
            this.raindropSamples[Math.floor(Math.random() * this.raindropSamples.length)],
            {
              pan,
              gain: 0.25 * this.rainLevel * (0.4 + this.windowOpen * 0.6),
              rate: 0.9 + Math.random() * 0.25,
            }
          );
        } else {
          this.foley.triggerRaindrop(now + 0.01, pan, this.windowOpen);
        }
      }

      // 3. Data-driven procedural synth triggers (scene + custom mixer layers)
      for (const syn of this.activeSynths) {
        if (this.misophoniaFilter && this.pool.isSensitive(syn.id)) continue;
        const p = (syn.rate / 10) * tickSec * this.densityMult;
        if (Math.random() < p) {
          const pan = syn.pan !== undefined ? syn.pan : (Math.random() - 0.5) * 1.4;
          const { node } = this.spatialBus.acquireOutputNode(
            { pan, nearField: syn.nearField, sweepSec: syn.nearField ? 1.4 : 0 },
            1.6
          );
          this.foley.triggerPreset(syn.id, syn.gain, pan, node);
        }
      }

      // 4. Custom short event layers from Mixer
      for (const ev of this.activeEventLayers) {
        if (this.misophoniaFilter && this.pool.isSensitive(ev.id)) continue;
        const p = (ev.rate / 10) * tickSec * this.densityMult;
        if (Math.random() < p) {
          void this.pool.getBuffer(ev.id).then((buf) => {
            if (!buf) return;
            this.spatialBus.playBuffer(buf, {
              pan: ev.pan || (Math.random() - 0.5) * 1.2,
              gain: ev.gain * 0.65,
              rate: 0.9 + Math.random() * 0.22,
            });
          });
        }
      }

      this.scheduleNextMicroEvent();
    }, delayMs);
  }

  private scheduleNextThunder(): void {
    const delayMs = 4500 + Math.random() * 6500;
    this.thunderTimer = window.setTimeout(() => {
      if (this.thunderChance > 0.1 && Math.random() < this.thunderChance) {
        this.triggerThunderNow();
      }
      this.scheduleNextThunder();
    }, delayMs);
  }
}
