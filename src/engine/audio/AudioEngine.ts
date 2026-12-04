import { getSceneSpec } from '../../core/scenes';
import { store } from '../../core/state';
import { AcousticWard } from './AcousticWard';
import { AudioAssetPool, type SoundCatalogEntry } from './AudioAssetPool';
import { FoleySynth } from './FoleySynth';
import { Soundscape } from './Soundscape';
import { SpatialEventBus } from './SpatialEventBus';
import { TubeRadio } from './TubeRadio';

/**
 * 主声学引擎（数据驱动版）：
 * 协调 5 波段 × 30 场景、64 MB LRU 资产池、HRTF 空间微事件总线、32 种拟音、电子管广播与声学结界
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private duckGain!: GainNode;
  private lowShelf!: BiquadFilterNode;
  private pool!: AudioAssetPool;
  private spatialBus!: SpatialEventBus;
  private foley!: FoleySynth;
  private soundscape!: Soundscape;
  private tubeRadio!: TubeRadio;
  private ward!: AcousticWard;
  private catalogPromise: Promise<SoundCatalogEntry[]> | null = null;

  async ignite(): Promise<void> {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) throw new Error('Web Audio API unavailable');

      const ctx = new AudioCtx({ latencyHint: 'interactive' });
      this.ctx = ctx;

      // Critical for iOS Safari: resume synchronously inside the user gesture before any await
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }

      // Auto-resume if mobile OS suspends audio after screen lock or app switch
      const resumeOnReturn = () => {
        if (this.ctx && this.ctx.state === 'suspended' && store.current.ignited) {
          void this.ctx.resume().catch(() => {});
        }
      };
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') resumeOnReturn();
      });
      window.addEventListener('pointerdown', resumeOnReturn, { passive: true });

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 18;
      compressor.ratio.value = 3.5;
      compressor.attack.value = 0.008;
      compressor.release.value = 0.22;
      compressor.connect(ctx.destination);

      this.lowShelf = ctx.createBiquadFilter();
      this.lowShelf.type = 'lowshelf';
      this.lowShelf.frequency.value = 180;
      this.lowShelf.gain.value = 0;
      this.lowShelf.connect(compressor);

      this.duckGain = ctx.createGain();
      this.duckGain.gain.value = 1.0;
      this.duckGain.connect(this.lowShelf);

      this.pool = new AudioAssetPool(ctx);
      this.catalogPromise = this.pool.loadCatalog();
      await this.catalogPromise;

      this.spatialBus = new SpatialEventBus(ctx, this.duckGain);
      this.foley = new FoleySynth(ctx, compressor);
      this.soundscape = new Soundscape(ctx, this.duckGain, this.pool, this.spatialBus, this.foley, () => {
        store.patch({ lightningFlash: 1.0 });
      });
      this.tubeRadio = new TubeRadio(ctx, compressor, this.foley, (ducking) => {
        if (!this.ctx) return;
        this.duckGain.gain.setTargetAtTime(ducking ? 0.68 : 1.0, this.ctx.currentTime, 0.35);
      });
      this.ward = new AcousticWard(ctx, compressor, this.lowShelf);

      this.syncFromState();
    }

    if (this.ctx.state === 'suspended') {
      await this.ctx.resume().catch(() => {});
    }
  }

  async getCatalog(): Promise<SoundCatalogEntry[]> {
    if (this.pool) {
      if (this.catalogPromise) await this.catalogPromise;
      return this.pool.getAllEntries();
    }
    try {
      const resp = await fetch('/audio/sounds.json');
      if (resp.ok) {
        const data = await resp.json();
        return data.sounds ?? [];
      }
    } catch {
      // ignore
    }
    return [];
  }

  getPoolStats(): { cachedCount: number; pcmMB: number; maxMB: number } {
    return this.pool ? this.pool.getStats() : { cachedCount: 0, pcmMB: 0, maxMB: 64 };
  }

  syncFromState(): void {
    if (!this.ctx || !this.soundscape) return;
    const s = store.current;
    const spec = getSceneSpec(s.scene);
    const sub = s.subLevels[s.scene] ?? 0;
    const subSpec = spec.subModes[sub];

    const isPhotoCustom = s.scene === 'photo' && Boolean(s.photoProfile);
    const mix = isPhotoCustom && s.photoProfile ? s.photoProfile.mix : subSpec.mix;
    const synths = isPhotoCustom ? [] : subSpec.synths ?? [];
    const reverbWet = isPhotoCustom && s.photoProfile ? s.photoProfile.reverbWet : spec.reverbWet;

    this.tubeRadio.setReverbWet(reverbWet);
    this.soundscape.updateMix(mix, synths, s.mixerLayers, {
      fireEnergy: s.fireEnergy,
      windowOpen: s.windowOpen,
      seaCutoff: subSpec.seaCutoff ?? 3600,
      thunderChance: subSpec.thunderChance ?? 0,
      triggerDensity: s.triggerDensity,
      misophoniaFilter: s.misophoniaFilter,
    });
  }

  triggerThunderNow(): void {
    if (!this.ctx) return;
    this.soundscape.triggerThunderNow();
  }

  playRatchetClick(intensity = 0.7): void {
    if (!this.ctx) return;
    this.foley.playRatchetClick(intensity);
  }

  playRadioSweep(): void {
    if (!this.ctx) return;
    this.foley.playRadioTuningSweep(0.45);
  }

  playStokeBurst(): void {
    if (!this.ctx) return;
    this.foley.playStokeBurst();
  }

  /**
   * 交互式鼠标/手指触控触发：在采耳/敲击场景滑动或点击画面时实时发声
   */
  triggerInteractiveTouch(presetId: string, pan: number, gain = 0.72): void {
    if (!this.ctx) return;
    const nearField = presetId === 'synth_ear_brush' || presetId === 'synth_ear_cotton';
    const { node } = this.spatialBus.acquireOutputNode({ pan, nearField }, 1.2);
    this.foley.triggerPreset(presetId, gain, pan, node);
  }

  triggerSceneBroadcast(_preferredId?: string): void {
    // 已关闭全部人声电台播报，保持纯净无打扰声景体验
    this.tubeRadio?.stop();
  }

  async toggleWard(nextEnabled: boolean): Promise<boolean> {
    await this.ignite();
    if (!this.ctx) return false;

    if (nextEnabled) {
      store.patch({ wardEnabled: true });
      const micOk = await this.ward.enable();
      this.triggerSceneBroadcast('ward_activated');
      return micOk;
    } else {
      store.patch({ wardEnabled: false });
      this.ward.disable();
      return false;
    }
  }

  triggerWardDemoPulse(): void {
    if (!this.ctx || !store.current.wardEnabled) return;
    this.ward.triggerDemoPulse(0.95);
  }
}
