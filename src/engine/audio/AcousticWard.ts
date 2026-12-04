import { clamp, dampValue } from '../../core/physics';
import { store } from '../../core/state';
import { createPinkNoiseBuffer } from './noiseBuffers';

/**
 * 「声学结界」：纯本地麦克风 FFT 分析，不录音不上传。
 * 通过 3 秒滑动基线追踪 + 防自激上限，把现场杂音（拍手/人声）实时包裹融进暖频掩蔽层里。
 */
export class AcousticWard {
  private stream: MediaStream | null = null;
  private analyser: AnalyserNode | null = null;
  private bins: Uint8Array<ArrayBuffer> | null = null;
  private maskingGain: GainNode;
  private maskingFilter: BiquadFilterNode;
  private rafId: number | null = null;

  private baselineRms = 0.04;
  private envelope = 0;
  private demoPulse = 0;
  private lastTime = performance.now();

  constructor(
    private ctx: AudioContext,
    private output: AudioNode,
    private lowShelfBoost: BiquadFilterNode
  ) {
    // 暖频粉红噪声掩蔽层
    this.maskingGain = ctx.createGain();
    this.maskingGain.gain.value = 0;

    this.maskingFilter = ctx.createBiquadFilter();
    this.maskingFilter.type = 'lowpass';
    this.maskingFilter.frequency.value = 620;

    const noise = ctx.createBufferSource();
    noise.buffer = createPinkNoiseBuffer(ctx, 6);
    noise.loop = true;
    noise.connect(this.maskingFilter).connect(this.maskingGain).connect(this.output);
    noise.start();
  }

  async enable(): Promise<boolean> {
    if (this.stream) return true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      this.stream = stream;
      const source = this.ctx.createMediaStreamSource(stream);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.smoothingTimeConstant = 0.65;
      source.connect(this.analyser);
      this.bins = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
      this.baselineRms = 0.05;
      this.lastTime = performance.now();
      this.loop();
      return true;
    } catch {
      // 麦克风被拒或无硬件时仍允许开启结界，支持快捷键演示模拟拍手响应
      this.lastTime = performance.now();
      this.loop();
      return false;
    }
  }

  disable(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    this.analyser = null;
    this.bins = null;
    this.envelope = 0;
    this.demoPulse = 0;
    const now = this.ctx.currentTime;
    this.maskingGain.gain.setTargetAtTime(0, now, 0.25);
    this.lowShelfBoost.gain.setTargetAtTime(0, now, 0.25);
    store.patch({ wardEnergy: 0 });
  }

  /**
   * 演示应急兜底：若舞台没麦或权限被拦，按 Space/C 也可模拟一次真实拍手瞬态脉冲
   */
  triggerDemoPulse(strength = 0.92): void {
    this.demoPulse = Math.max(this.demoPulse, strength);
  }

  private loop = (): void => {
    if (!store.current.wardEnabled) return;

    const nowMs = performance.now();
    const dt = Math.min((nowMs - this.lastTime) * 0.001, 0.05);
    this.lastTime = nowMs;

    let rawTransient = 0;
    if (this.analyser && this.bins) {
      this.analyser.getByteFrequencyData(this.bins);
      let sumSq = 0;
      for (let i = 0; i < this.bins.length; i++) {
        const v = this.bins[i] / 255;
        sumSq += v * v;
      }
      const rms = Math.sqrt(sumSq / this.bins.length);
      // 3 秒慢速底噪基线，抑制扬声器持续自激
      this.baselineRms = dampValue(this.baselineRms, Math.min(rms, 0.35), 0.35, dt);
      const delta = Math.max(0, rms - this.baselineRms * 1.18);
      rawTransient = clamp(delta * 4.5 + Math.max(0, rms - 0.16) * 1.6, 0, 1);
    }

    this.demoPulse = dampValue(this.demoPulse, 0, 2.2, dt);
    const target = Math.max(rawTransient, this.demoPulse);

    // 快起慢落包络：拍手瞬间火光和暖频一跳，随后柔和回落
    const rate = target > this.envelope ? 14.0 : 1.15;
    this.envelope = dampValue(this.envelope, target, rate, dt);

    const audioNow = this.ctx.currentTime;
    // 硬上限锁死 +6dB 暖频抬升与安全粉红掩蔽
    this.maskingGain.gain.setTargetAtTime(0.03 + this.envelope * 0.18, audioNow, 0.06);
    this.maskingFilter.frequency.setTargetAtTime(480 + this.envelope * 520, audioNow, 0.08);
    this.lowShelfBoost.gain.setTargetAtTime(this.envelope * 6.0, audioNow, 0.06);

    store.patch({ wardEnergy: this.envelope });
    this.rafId = requestAnimationFrame(this.loop);
  };
}
