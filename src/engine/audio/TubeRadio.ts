import { store } from '../../core/state';
import { createPinkNoiseBuffer, createRoomIR, tryLoadAudioBuffer } from './noiseBuffers';
import type { FoleySynth } from './FoleySynth';

function makeTubeSaturationCurve(amount = 3.2): Float32Array<ArrayBuffer> {
  const samples = 1024;
  const buffer = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buffer);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    // 非对称软削波：产生温暖偶次谐波电子管特征
    curve[i] = Math.tanh(x * amount + 0.12 * x * x) / Math.tanh(amount);
  }
  return curve;
}

/**
 * 角落里的 1970s 模拟电子管老收音机 DSP 链路：
 * 300Hz-3.2kHz 窄带通 -> 电子管暖声饱和 -> 信号飘忽调制 & 交流底噪 -> 房间卷积混响 -> 左后方 3D HRTF 定位
 */
export class TubeRadio {
  private inputGain: GainNode;
  private bandpass: BiquadFilterNode;
  private shaper: WaveShaperNode;
  private driftGain: GainNode;
  private wetGain: GainNode;
  private dryGain: GainNode;
  private convolver: ConvolverNode;
  private panner: PannerNode;
  private tubeFloorGain: GainNode;
  private activeSource: AudioBufferSourceNode | null = null;
  private hideTimer: number | null = null;
  private bufferCache = new Map<string, AudioBuffer | null>();

  constructor(
    private ctx: AudioContext,
    private output: AudioNode,
    private foley: FoleySynth,
    private onDuckingChange: (ducking: boolean) => void
  ) {
    this.inputGain = ctx.createGain();
    this.inputGain.gain.value = 1.0;

    // 1. 窄带通滤波 (300Hz - 3.2kHz 中心约 1100Hz)
    this.bandpass = ctx.createBiquadFilter();
    this.bandpass.type = 'bandpass';
    this.bandpass.frequency.value = 1120;
    this.bandpass.Q.value = 1.05;

    // 2. 电子管暖声饱和
    this.shaper = ctx.createWaveShaper();
    this.shaper.curve = makeTubeSaturationCurve(3.4);
    this.shaper.oversample = '2x';

    // 3. 极低频短波信号飘忽调制
    this.driftGain = ctx.createGain();
    this.driftGain.gain.value = 0.92;
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.19;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 0.08;
    lfo.connect(lfoDepth).connect(this.driftGain.gain);
    lfo.start();

    // 4. 混入 -34dB 粉红噪底 + 50Hz 电子管交流嗡声
    this.tubeFloorGain = ctx.createGain();
    this.tubeFloorGain.gain.value = 0;
    const floorNoise = ctx.createBufferSource();
    floorNoise.buffer = createPinkNoiseBuffer(ctx, 4);
    floorNoise.loop = true;
    const floorGain = ctx.createGain();
    floorGain.gain.value = 0.024;
    floorNoise.connect(floorGain).connect(this.tubeFloorGain);
    floorNoise.start();

    const hum = ctx.createOscillator();
    hum.type = 'sine';
    hum.frequency.value = 100;
    const humGain = ctx.createGain();
    humGain.gain.value = 0.004;
    hum.connect(humGain).connect(this.tubeFloorGain);
    hum.start();

    this.tubeFloorGain.connect(this.bandpass);

    // 5. 房间卷积混响
    this.convolver = ctx.createConvolver();
    this.convolver.buffer = createRoomIR(ctx, 1.25, 3.0);
    this.dryGain = ctx.createGain();
    this.dryGain.gain.value = 0.72;
    this.wetGain = ctx.createGain();
    this.wetGain.gain.value = 0.34;

    // 6. 3D 空间声像定位：画面左后方木屋角落 (-2.2, -0.3, -2.5)
    this.panner = ctx.createPanner();
    this.panner.panningModel = 'HRTF';
    this.panner.distanceModel = 'inverse';
    this.panner.positionX.value = -2.2;
    this.panner.positionY.value = -0.3;
    this.panner.positionZ.value = -2.5;

    // 串联整个链条
    this.inputGain
      .connect(this.bandpass)
      .connect(this.shaper)
      .connect(this.driftGain);

    this.driftGain.connect(this.dryGain).connect(this.panner);
    this.driftGain.connect(this.convolver).connect(this.wetGain).connect(this.panner);
    this.panner.connect(this.output);
  }

  setReverbWet(wet: number): void {
    const now = this.ctx.currentTime;
    const clamped = Math.max(0.15, Math.min(0.65, wet));
    this.wetGain.gain.setTargetAtTime(clamped, now, 0.25);
    this.dryGain.gain.setTargetAtTime(1 - clamped * 0.45, now, 0.25);
  }

  async playBroadcast(broadcastId: string, freq: string, text: string): Promise<void> {
    this.stop();

    const now = this.ctx.currentTime;
    this.foley.playRadioTuningSweep(0.65);

    // 点亮收音机灯丝底噪 & 显示耳语字幕
    this.tubeFloorGain.gain.setTargetAtTime(1.0, now + 0.12, 0.25);
    this.onDuckingChange(true);
    store.patch({
      radioOnAir: true,
      radioFreq: freq,
      radioText: text,
    });

    const buffer = await this.loadBroadcast(broadcastId);
    const startDelay = 0.55;

    if (buffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(this.inputGain);
      src.onended = () => this.fadeOutRadio();
      src.start(this.ctx.currentTime + startDelay);
      this.activeSource = src;
    } else {
      // 尚未放入 Opus 人声文件时，保持温暖短波底噪与字幕静默呈现，12 秒后柔和隐退
      const fallbackDurationMs = Math.max(8000, Math.min(15000, text.length * 230));
      this.hideTimer = window.setTimeout(() => this.fadeOutRadio(), fallbackDurationMs);
    }
  }

  stop(): void {
    if (this.hideTimer !== null) {
      window.clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
    if (this.activeSource) {
      try {
        this.activeSource.onended = null;
        this.activeSource.stop();
      } catch {
        // ignore
      }
      this.activeSource = null;
    }
    this.tubeFloorGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.15);
    this.onDuckingChange(false);
    store.patch({ radioOnAir: false });
  }

  private fadeOutRadio(): void {
    this.tubeFloorGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.5);
    this.onDuckingChange(false);
    this.activeSource = null;
    this.hideTimer = window.setTimeout(() => {
      store.patch({ radioOnAir: false });
    }, 900);
  }

  private async loadBroadcast(id: string): Promise<AudioBuffer | null> {
    if (this.bufferCache.has(id)) {
      return this.bufferCache.get(id) ?? null;
    }
    const buf = await tryLoadAudioBuffer(this.ctx, `/audio/broadcasts/${id}.opus`);
    this.bufferCache.set(id, buf);
    return buf;
  }
}
