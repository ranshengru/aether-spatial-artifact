import { createPinkNoiseBuffer, createWhiteNoiseBuffer, tryLoadAudioBuffer } from './noiseBuffers';

/**
 * 物理拟音与 ASMR 触发合成引擎（共 32 种零体积程序化拟音）：
 * - 保留原有 4 种（棘轮刻度、拨火爆裂、合成雨滴、调台静电）
 * - 新增 28 种：材质敲击（8）、摩擦/纸张/双耳采耳（6）、钟表机械（4）、疗愈泛音（6）、水声环境（4）
 */
export class FoleySynth {
  private whiteNoise: AudioBuffer;
  private pinkNoise: AudioBuffer;
  private tuningSweepBuffer: AudioBuffer | null = null;
  private earSide = 1; // Alternates left/right for binaural ear-care triggers

  constructor(
    private ctx: AudioContext,
    private output: AudioNode
  ) {
    this.whiteNoise = createWhiteNoiseBuffer(ctx, 2.0);
    this.pinkNoise = createPinkNoiseBuffer(ctx, 2.0);
    void tryLoadAudioBuffer(ctx, '/audio/events/tuning_sweep.opus').then((buf) => {
      this.tuningSweepBuffer = buf;
    });
  }

  /**
   * 统一按 presetId 触发 32 种拟音（支持自定义空间目标节点、音量与左右声道）
   */
  triggerPreset(presetId: string, gainScale = 0.6, panValue?: number, destNode?: AudioNode): void {
    const now = this.ctx.currentTime + 0.01;
    const out = destNode ?? this.output;
    const pan = panValue ?? (Math.random() - 0.5) * 1.2;

    switch (presetId) {
      case 'synth_ratchet':
        this.playRatchetClick(gainScale);
        return;
      case 'synth_wood_crackle':
        this.triggerWoodCrackle(now, pan, gainScale, out);
        return;
      case 'synth_raindrop':
        this.triggerRaindrop(now, pan, 0.55, out);
        return;
      case 'synth_radio_sweep':
        this.playRadioTuningSweep(0.55);
        return;

      // 8 Tactile Tapping
      case 'synth_tap_hollow_wood':
        this.playResonantTap(now, 310 + Math.random() * 55, 620, 0.055, gainScale * 0.22, pan, out);
        return;
      case 'synth_tap_solid_wood':
        this.playResonantTap(now, 490 + Math.random() * 80, 1150, 0.032, gainScale * 0.18, pan, out);
        return;
      case 'synth_tap_glass':
        this.playResonantTap(now, 2350 + Math.random() * 320, 4400, 0.045, gainScale * 0.12, pan, out);
        return;
      case 'synth_tap_ceramic':
        this.playResonantTap(now, 1680 + Math.random() * 240, 3200, 0.055, gainScale * 0.14, pan, out);
        return;
      case 'synth_tap_metal':
        this.playHarmonicStrike(now, [1420, 2910, 4380], 0.35, gainScale * 0.08, pan, out);
        return;
      case 'synth_tap_bamboo':
        this.playResonantTap(now, 640 + Math.random() * 90, 1480, 0.048, gainScale * 0.20, pan, out);
        return;
      case 'synth_tap_desk':
        this.playResonantTap(now, 185 + Math.random() * 40, 420, 0.045, gainScale * 0.22, pan, out);
        return;
      case 'synth_tap_keycap':
        this.playKeycapClick(now, gainScale * 0.18, pan, out);
        return;

      // 6 Friction, Paper & Binaural Ear-Care
      case 'synth_pencil_write':
        this.playFrictionStroke(now, 2400, 1.8, 0.16 + Math.random() * 0.22, gainScale * 0.11, pan, out, false);
        return;
      case 'synth_pen_scratch':
        this.playFrictionStroke(now, 3800, 3.2, 0.14 + Math.random() * 0.18, gainScale * 0.08, pan, out, false);
        return;
      case 'synth_page_turn':
        this.playFrictionStroke(now, 1550, 1.1, 0.38 + Math.random() * 0.24, gainScale * 0.14, pan, out, false);
        return;
      case 'synth_ear_brush': {
        this.earSide = -this.earSide;
        const p = panValue !== undefined ? panValue : this.earSide * 0.88;
        this.playEarCareTexture(now, 'feather', gainScale, p, out);
        return;
      }
      case 'synth_ear_cotton': {
        this.earSide = -this.earSide;
        const p = panValue !== undefined ? panValue : this.earSide * 0.92;
        this.playEarCareTexture(now, 'cotton', gainScale, p, out);
        return;
      }
      case 'synth_kraft_crinkle':
        this.playCrinkleBurst(now, gainScale * 0.11, pan, out);
        return;

      // 4 Clock & Mechanical
      case 'synth_clock_tick':
        this.playResonantTap(now, 1920, 3600, 0.016, gainScale * 0.14, pan * 0.3, out);
        return;
      case 'synth_pocket_watch':
        this.playResonantTap(now, 4200, 6800, 0.009, gainScale * 0.075, pan * 0.25, out);
        return;
      case 'synth_typewriter_bell':
        this.playHarmonicStrike(now, [2240, 4490, 6720], 0.55, gainScale * 0.08, pan * 0.4, out);
        return;
      case 'synth_vinyl_pop':
        this.triggerWoodCrackle(now, pan, gainScale * 0.45, out);
        return;

      // 6 Healing Harmonics
      case 'synth_bowl_low':
        this.playHarmonicStrike(now, [136.1, 272.8, 412.5, 558.0], 4.2, gainScale * 0.12, pan * 0.4, out);
        return;
      case 'synth_bowl_mid':
        this.playHarmonicStrike(now, [256.0, 514.2, 779.0], 3.4, gainScale * 0.10, pan * 0.5, out);
        return;
      case 'synth_bowl_high':
        this.playHarmonicStrike(now, [528.0, 1062.0, 1615.0], 2.6, gainScale * 0.075, pan * 0.6, out);
        return;
      case 'synth_chime_glass': {
        const base = [1046, 1175, 1318, 1568, 1760][Math.floor(Math.random() * 5)];
        this.playHarmonicStrike(now, [base, base * 2.02, base * 3.11], 1.8, gainScale * 0.07, pan, out);
        return;
      }
      case 'synth_chime_bamboo': {
        const base = [392, 440, 523, 587][Math.floor(Math.random() * 4)];
        this.playResonantTap(now, base, base * 2.1, 0.14, gainScale * 0.18, pan, out);
        return;
      }
      case 'synth_handpan_note': {
        const scale = [146.8, 220.0, 261.6, 293.7, 329.6, 349.2, 440.0];
        const f = scale[Math.floor(Math.random() * scale.length)];
        this.playHarmonicStrike(now, [f, f * 2.0, f * 3.01], 2.8, gainScale * 0.11, pan * 0.5, out);
        return;
      }

      // 4 Water & Nature Micro-events
      case 'synth_eaves_drop':
        this.triggerRaindrop(now, pan, 0.85, out);
        return;
      case 'synth_tea_pour':
        this.playTeaBubble(now, gainScale * 0.12, pan, out);
        return;
      case 'synth_distant_thunder':
        this.playFrictionStroke(now, 110, 0.9, 1.8 + Math.random() * 1.2, gainScale * 0.24, pan * 0.5, out, true);
        return;
      case 'synth_pine_gust':
        this.playFrictionStroke(now, 520, 1.4, 1.6 + Math.random() * 1.1, gainScale * 0.12, pan, out, true);
        return;
      default:
        this.playResonantTap(now, 420, 980, 0.04, gainScale * 0.16, pan, out);
    }
  }

  /**
   * 模拟双耳采耳（鹅毛棒 / 大棉棒）：
   * 1) 耳道低频温暖共振（110–260 Hz，模拟耳道轻堵的包裹感）
   * 2) 3.2–6.8 kHz 细密纤维摩擦包络（模拟鹅毛/棉纤维轻扫耳膜）
   */
  private playEarCareTexture(
    startTime: number,
    tool: 'feather' | 'cotton',
    strength: number,
    panValue: number,
    dest: AudioNode
  ): void {
    const dur = tool === 'cotton' ? 0.65 + Math.random() * 0.45 : 0.48 + Math.random() * 0.36;
    const panner = this.ctx.createStereoPanner();
    panner.pan.setValueAtTime(Math.max(-1, Math.min(1, panValue)), startTime);
    panner.connect(dest);

    // Layer 1: Low-frequency ear-canal resonance
    const lowSrc = this.ctx.createBufferSource();
    lowSrc.buffer = this.pinkNoise;
    const lowBp = this.ctx.createBiquadFilter();
    lowBp.type = 'bandpass';
    lowBp.frequency.setValueAtTime(tool === 'cotton' ? 165 : 220, startTime);
    lowBp.Q.setValueAtTime(tool === 'cotton' ? 1.8 : 1.3, startTime);

    const lowGain = this.ctx.createGain();
    const lowPeak = (tool === 'cotton' ? 0.24 : 0.14) * strength;
    lowGain.gain.setValueAtTime(0.0001, startTime);
    lowGain.gain.linearRampToValueAtTime(lowPeak, startTime + dur * 0.35);
    lowGain.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);
    lowSrc.connect(lowBp).connect(lowGain).connect(panner);
    lowSrc.start(startTime, Math.random() * 0.8, dur + 0.05);

    // Layer 2: Crisp fine fiber brushing
    const hiSrc = this.ctx.createBufferSource();
    hiSrc.buffer = this.whiteNoise;
    const hiBp = this.ctx.createBiquadFilter();
    hiBp.type = 'bandpass';
    hiBp.frequency.setValueAtTime(tool === 'feather' ? 4600 : 3100, startTime);
    hiBp.frequency.linearRampToValueAtTime(tool === 'feather' ? 3200 : 2100, startTime + dur);
    hiBp.Q.setValueAtTime(1.6, startTime);

    const hiGain = this.ctx.createGain();
    const hiPeak = (tool === 'feather' ? 0.075 : 0.048) * strength;
    hiGain.gain.setValueAtTime(0.0001, startTime);
    hiGain.gain.linearRampToValueAtTime(hiPeak, startTime + dur * 0.28);
    hiGain.gain.linearRampToValueAtTime(hiPeak * 0.6, startTime + dur * 0.65);
    hiGain.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);
    hiSrc.connect(hiBp).connect(hiGain).connect(panner);
    hiSrc.start(startTime, Math.random() * 0.8, dur + 0.05);
  }

  private playResonantTap(
    startTime: number,
    f1: number,
    f2: number,
    dur: number,
    peak: number,
    panValue: number,
    dest: AudioNode
  ): void {
    const panner = this.ctx.createStereoPanner();
    panner.pan.setValueAtTime(Math.max(-1, Math.min(1, panValue)), startTime);
    panner.connect(dest);

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(f1 * 1.15, startTime);
    osc.frequency.exponentialRampToValueAtTime(f1, startTime + dur * 0.6);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, startTime);
    g.gain.linearRampToValueAtTime(peak, startTime + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);
    osc.connect(g).connect(panner);
    osc.start(startTime);
    osc.stop(startTime + dur + 0.01);

    // Tactile transient click
    const nSrc = this.ctx.createBufferSource();
    nSrc.buffer = this.whiteNoise;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(f2, startTime);
    bp.Q.setValueAtTime(3.2, startTime);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.0001, startTime);
    ng.gain.linearRampToValueAtTime(peak * 0.55, startTime + 0.0012);
    ng.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.016);
    nSrc.connect(bp).connect(ng).connect(panner);
    nSrc.start(startTime, Math.random() * 1.2, 0.025);
  }

  private playKeycapClick(startTime: number, peak: number, panValue: number, dest: AudioNode): void {
    // Downstroke + subtle upstroke thock
    this.playResonantTap(startTime, 520 + Math.random() * 90, 2800, 0.024, peak, panValue, dest);
    this.playResonantTap(startTime + 0.055 + Math.random() * 0.03, 760, 3400, 0.016, peak * 0.55, panValue, dest);
  }

  private playFrictionStroke(
    startTime: number,
    freq: number,
    q: number,
    dur: number,
    peak: number,
    panValue: number,
    dest: AudioNode,
    usePink: boolean
  ): void {
    const src = this.ctx.createBufferSource();
    src.buffer = usePink ? this.pinkNoise : this.whiteNoise;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(freq * (0.88 + Math.random() * 0.24), startTime);
    bp.Q.setValueAtTime(q, startTime);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, startTime);
    g.gain.linearRampToValueAtTime(peak, startTime + dur * 0.28);
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);

    const panner = this.ctx.createStereoPanner();
    panner.pan.setValueAtTime(Math.max(-1, Math.min(1, panValue)), startTime);

    src.connect(bp).connect(g).connect(panner).connect(dest);
    src.start(startTime, Math.random() * 0.8, dur + 0.04);
  }

  private playCrinkleBurst(startTime: number, peak: number, panValue: number, dest: AudioNode): void {
    for (let i = 0; i < 4; i++) {
      const off = i * (0.035 + Math.random() * 0.045);
      this.playFrictionStroke(startTime + off, 2800 + Math.random() * 2400, 2.8, 0.045, peak, panValue, dest, false);
    }
  }

  private playHarmonicStrike(
    startTime: number,
    freqs: number[],
    dur: number,
    peak: number,
    panValue: number,
    dest: AudioNode
  ): void {
    const panner = this.ctx.createStereoPanner();
    panner.pan.setValueAtTime(Math.max(-1, Math.min(1, panValue)), startTime);
    panner.connect(dest);

    freqs.forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, startTime);
      const g = this.ctx.createGain();
      const partialGain = peak / Math.pow(idx + 1, 1.25);
      const partialDur = dur / Math.pow(idx + 1, 0.35);
      g.gain.setValueAtTime(0.0001, startTime);
      g.gain.linearRampToValueAtTime(partialGain, startTime + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, startTime + partialDur);
      osc.connect(g).connect(panner);
      osc.start(startTime);
      osc.stop(startTime + partialDur + 0.05);
    });
  }

  private playTeaBubble(startTime: number, peak: number, panValue: number, dest: AudioNode): void {
    for (let i = 0; i < 3; i++) {
      const t = startTime + i * (0.07 + Math.random() * 0.06);
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      const f = 380 + Math.random() * 340;
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * 1.75, t + 0.042);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(peak * 0.45, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.052);
      const p = this.ctx.createStereoPanner();
      p.pan.setValueAtTime(Math.max(-1, Math.min(1, panValue)), t);
      osc.connect(g).connect(p).connect(dest);
      osc.start(t);
      osc.stop(t + 0.06);
    }
  }

  /**
   * 徕卡光圈/精密棘轮“咔哒”微响
   */
  playRatchetClick(intensity = 0.7): void {
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoise;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2600 + Math.random() * 450, now);
    bp.Q.setValueAtTime(5.5, now);

    const gain = this.ctx.createGain();
    const peak = 0.055 * intensity;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.0012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.011);

    src.connect(bp).connect(gain).connect(this.output);
    src.start(now, Math.random() * 0.8, 0.018);

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(980, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.009);
    const oscGain = this.ctx.createGain();
    oscGain.gain.setValueAtTime(0.022 * intensity, now);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.012);
    osc.connect(oscGain).connect(this.output);
    osc.start(now);
    osc.stop(now + 0.015);
  }

  /**
   * 拨火添柴时的木柴翻动闷响 + 一簇脆裂火星
   */
  playStokeBurst(): void {
    const now = this.ctx.currentTime;

    const thud = this.ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(118, now);
    thud.frequency.exponentialRampToValueAtTime(44, now + 0.16);
    const thudGain = this.ctx.createGain();
    thudGain.gain.setValueAtTime(0.001, now);
    thudGain.gain.linearRampToValueAtTime(0.16, now + 0.015);
    thudGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    thud.connect(thudGain).connect(this.output);
    thud.start(now);
    thud.stop(now + 0.24);

    for (let i = 0; i < 6; i++) {
      const offset = 0.02 + Math.random() * 0.34;
      this.triggerWoodCrackle(now + offset, (Math.random() - 0.5) * 0.7, 0.6 + Math.random() * 0.4);
    }
  }

  triggerWoodCrackle(startTime: number, panValue: number, strength = 0.5, dest?: AudioNode): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoise;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1600 + Math.random() * 2800, startTime);
    bp.Q.setValueAtTime(2.6 + Math.random() * 2.5, startTime);

    const gain = this.ctx.createGain();
    const dur = 0.014 + Math.random() * 0.022;
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(0.09 * strength, startTime + 0.0015);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);

    const panner = this.ctx.createStereoPanner();
    panner.pan.setValueAtTime(Math.max(-1, Math.min(1, panValue)), startTime);

    src.connect(bp).connect(gain).connect(panner).connect(dest ?? this.output);
    src.start(startTime, Math.random() * 1.1, dur + 0.01);
  }

  triggerRaindrop(startTime: number, panValue: number, openness: number, dest?: AudioNode): void {
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    const baseFreq = 650 + Math.random() * 900;
    osc.frequency.setValueAtTime(baseFreq, startTime);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.45, startTime + 0.022);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(600 + openness * 6500, startTime);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(0.018 + openness * 0.02, startTime + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.036);

    const panner = this.ctx.createStereoPanner();
    panner.pan.setValueAtTime(Math.max(-1, Math.min(1, panValue)), startTime);

    osc.connect(lp).connect(gain).connect(panner).connect(dest ?? this.output);
    osc.start(startTime);
    osc.stop(startTime + 0.045);
  }

  /**
   * 老式收音机调频时的短波静电滋滋声与啸叫扫频
   */
  playRadioTuningSweep(duration = 0.65): void {
    const now = this.ctx.currentTime;
    const panner = this.ctx.createStereoPanner();
    panner.pan.setValueAtTime(-0.55, now);
    panner.connect(this.output);

    if (this.tuningSweepBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.tuningSweepBuffer;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.18, now + 0.06);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + Math.min(duration + 0.15, this.tuningSweepBuffer.duration));
      src.connect(gain).connect(panner);
      src.start(now);
      return;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoise;
    src.loop = true;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(680, now);
    bp.frequency.exponentialRampToValueAtTime(2200, now + duration * 0.45);
    bp.frequency.exponentialRampToValueAtTime(1100, now + duration);
    bp.Q.setValueAtTime(2.2, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.075, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(bp).connect(gain).connect(panner);
    src.start(now);
    src.stop(now + duration + 0.02);

    const het = this.ctx.createOscillator();
    het.type = 'sine';
    het.frequency.setValueAtTime(1950, now);
    het.frequency.exponentialRampToValueAtTime(780, now + duration * 0.7);
    const hetGain = this.ctx.createGain();
    hetGain.gain.setValueAtTime(0.0001, now);
    hetGain.gain.linearRampToValueAtTime(0.009, now + 0.06);
    hetGain.gain.exponentialRampToValueAtTime(0.0001, now + duration * 0.75);
    het.connect(hetGain).connect(panner);
    het.start(now);
    het.stop(now + duration);
  }
}
