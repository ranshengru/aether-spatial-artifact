/**
 * 3D HRTF 空间微事件调度总线：
 * - 严格限制同时活跃的 HRTF PannerNode <= 6 个，超限时自动降级为 StereoPannerNode
 * - 支持静态前半球分布与近耳慢速轨迹（ear_care / brushing 左右耳平滑掠过）
 */
const MAX_ACTIVE_HRTF = 6;

export interface SpatialPlayOptions {
  pan?: number;         // [-1, 1]
  gain?: number;        // [0, 1.5]
  rate?: number;        // playbackRate
  nearField?: boolean;  // 超近场贴耳模式（如双耳采耳）
  sweepSec?: number;    // 轨迹扫过时长（秒）
}

export class SpatialEventBus {
  private activeHrtf = 0;

  constructor(
    private ctx: AudioContext,
    private output: AudioNode
  ) {}

  /**
   * 为任意瞬态音频节点提供 3D HRTF（或降级立体声）输出入口
   */
  acquireOutputNode(opts: SpatialPlayOptions = {}, durationSec = 1.2): { node: AudioNode; release: () => void } {
    const panVal = Math.max(-1, Math.min(1, opts.pan ?? (Math.random() - 0.5) * 1.4));
    const now = this.ctx.currentTime;

    if (this.activeHrtf < MAX_ACTIVE_HRTF && typeof this.ctx.createPanner === 'function') {
      this.activeHrtf += 1;
      const panner = this.ctx.createPanner();
      panner.panningModel = 'HRTF';
      panner.distanceModel = 'inverse';
      panner.refDistance = opts.nearField ? 0.18 : 1.0;
      panner.rolloffFactor = opts.nearField ? 1.4 : 0.8;

      const radius = opts.nearField ? 0.24 : 1.6 + Math.random() * 1.2;
      const startX = panVal * radius;
      const y = opts.nearField ? (Math.random() - 0.5) * 0.08 : (Math.random() - 0.3) * 0.6;
      const z = opts.nearField ? -0.06 : -Math.sqrt(Math.max(0.25, radius * radius - startX * startX));

      panner.positionX.setValueAtTime(startX, now);
      panner.positionY.setValueAtTime(y, now);
      panner.positionZ.setValueAtTime(z, now);

      if (opts.sweepSec && opts.sweepSec > 0.2) {
        const endX = -startX * 0.85;
        panner.positionX.linearRampToValueAtTime(endX, now + opts.sweepSec);
      }

      panner.connect(this.output);
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        this.activeHrtf = Math.max(0, this.activeHrtf - 1);
        try {
          panner.disconnect();
        } catch {
          // ignore
        }
      };

      window.setTimeout(release, Math.max(300, (durationSec + 0.35) * 1000));
      return { node: panner, release };
    }

    // Fallback: StereoPannerNode when active HRTF nodes >= 6
    const stereo = this.ctx.createStereoPanner();
    stereo.pan.setValueAtTime(Math.max(-1, Math.min(1, panVal)), now);
    stereo.connect(this.output);
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      try {
        stereo.disconnect();
      } catch {
        // ignore
      }
    };
    window.setTimeout(release, Math.max(300, (durationSec + 0.35) * 1000));
    return { node: stereo, release };
  }

  playBuffer(buf: AudioBuffer, opts: SpatialPlayOptions = {}): void {
    const rate = opts.rate ?? 1.0;
    const dur = buf.duration / Math.max(0.25, rate);
    const { node, release } = this.acquireOutputNode(opts, dur);

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;

    const gain = this.ctx.createGain();
    gain.gain.value = opts.gain ?? 0.5;

    src.connect(gain).connect(node);
    src.onended = release;
    src.start();
  }
}
