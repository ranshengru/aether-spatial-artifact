import { clamp, SpringDamper } from '../core/physics';
import { getBandScenes, type BandId, type SceneId } from '../core/scenes';
import { store } from '../core/state';

export class TuningDial {
  private ctx: CanvasRenderingContext2D;
  private spring = new SpringDamper(0, 155, 21);
  private dragging = false;
  private startPointerX = 0;
  private lastPointerX = 0;
  private dragMoved = 0;
  private lastTickIndex = 0;
  private lastStation: SceneId = 'campfire';
  private stationTimer: number | null = null;

  constructor(
    private canvas: HTMLCanvasElement,
    private onTick: (velocity: number) => void,
    private onActivity: () => void,
    private onStationSettled: (scene: SceneId) => void
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D context unavailable for dial');
    this.ctx = ctx;

    this.resize();
    this.bindEvents();
  }

  private getMaxPos(): number {
    return Math.max(0, getBandScenes(store.current.band).length - 1);
  }

  private getUnitCssPx(): number {
    const cssW = this.canvas.clientWidth || window.innerWidth || 580;
    return clamp(cssW * 0.33, 118, 158);
  }

  resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, Math.floor((rect.width || 580) * dpr));
    const h = Math.max(1, Math.floor((rect.height || 58) * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  setBand(band: BandId, targetPos = 0): void {
    const scenes = getBandScenes(band);
    const clampedPos = clamp(targetPos, 0, Math.max(0, scenes.length - 1));
    const targetScene = scenes[Math.round(clampedPos)] ?? scenes[0];
    this.spring.value = clampedPos;
    this.spring.target = clampedPos;
    this.spring.velocity = 0;
    this.lastStation = targetScene.id;
    store.patch({ band, scene: targetScene.id, dialPosition: clampedPos });
    this.onActivity();
  }

  snapTo(pos: number): void {
    this.spring.target = clamp(pos, 0, this.getMaxPos());
    this.onActivity();
  }

  step(dt: number): void {
    const maxPos = this.getMaxPos();
    const val = clamp(this.spring.step(dt), 0, maxPos);
    if (val !== this.spring.value) {
      this.spring.value = val;
      this.spring.velocity *= -0.2;
    }

    const tickStep = 0.05;
    const tickIdx = Math.round(val / tickStep);
    if (tickIdx !== this.lastTickIndex) {
      this.lastTickIndex = tickIdx;
      const speedNorm = clamp(Math.abs(this.spring.velocity) * 0.35 + 0.35, 0.25, 1.0);
      this.onTick(speedNorm);
    }

    const bandScenes = getBandScenes(store.current.band);
    const nearest = bandScenes.reduce((best, cur) =>
      Math.abs(cur.pos - val) < Math.abs(best.pos - val) ? cur : best
    );

    if (nearest.id !== store.current.scene) {
      store.patch({ scene: nearest.id, dialPosition: val });
      if (this.stationTimer !== null) window.clearTimeout(this.stationTimer);
      this.stationTimer = window.setTimeout(() => {
        if (store.current.scene !== this.lastStation) {
          this.lastStation = store.current.scene;
          this.onStationSettled(this.lastStation);
        }
      }, 420);
    } else {
      store.patch({ dialPosition: val });
    }

    this.draw(val);
  }

  private bindEvents(): void {
    this.canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.startPointerX = e.clientX;
      this.lastPointerX = e.clientX;
      this.dragMoved = 0;
      this.canvas.setPointerCapture(e.pointerId);
      this.onActivity();
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastPointerX;
      this.lastPointerX = e.clientX;
      this.dragMoved += Math.abs(dx);
      const delta = -dx / this.getUnitCssPx();
      this.spring.target = clamp(this.spring.target + delta, 0, this.getMaxPos());
      this.spring.impulse(delta * 14);
      this.onActivity();
    });

    const endDrag = (e: PointerEvent) => {
      if (!this.dragging) return;
      this.dragging = false;
      if (this.dragMoved < 8) {
        // Short tap on a station label: snap directly to the tapped station
        const rect = this.canvas.getBoundingClientRect();
        const tapOffset = this.startPointerX - (rect.left + rect.width * 0.5);
        const tappedPos = Math.round(
          clamp(this.spring.value + tapOffset / this.getUnitCssPx(), 0, this.getMaxPos())
        );
        this.spring.target = tappedPos;
        this.onActivity();
        if (e.type === 'pointerup') return;
      }
      this.spring.target = Math.round(clamp(this.spring.target, 0, this.getMaxPos()));
    };

    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);

    window.addEventListener(
      'wheel',
      (e) => {
        // Ignore wheel scrolling inside the Mixer Drawer
        if ((e.target as HTMLElement | null)?.closest('#mixer-drawer')) return;

        const maxPos = this.getMaxPos();
        const delta = Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 80) * 0.0028;
        this.spring.target = clamp(this.spring.target + delta, 0, maxPos);
        this.spring.impulse(delta * 12);
        this.onActivity();

        if (this.stationTimer !== null) window.clearTimeout(this.stationTimer);
        this.stationTimer = window.setTimeout(() => {
          this.spring.target = Math.round(clamp(this.spring.target, 0, this.getMaxPos()));
          if (store.current.scene !== this.lastStation) {
            this.lastStation = store.current.scene;
            this.onStationSettled(this.lastStation);
          }
        }, 380);
      },
      { passive: true }
    );
  }

  private draw(pos: number): void {
    // Keep backing store synced with CSS box (prevents aspect/center drift on mobile resize)
    this.resize();

    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const dpr = w / Math.max(1, this.canvas.clientWidth || 580);
    const bandScenes = getBandScenes(store.current.band);
    const maxPos = Math.max(0, bandScenes.length - 1);

    ctx.clearRect(0, 0, w, h);

    const centerX = Math.round(w * 0.5) + 0.5;
    const baseY = Math.round(h * 0.68) + 0.5;
    const unitPx = this.getUnitCssPx() * dpr;

    // Symmetric full-width horizontal rail with soft edge fade
    const railGrad = ctx.createLinearGradient(w * 0.04, 0, w * 0.96, 0);
    railGrad.addColorStop(0, 'rgba(242, 234, 222, 0)');
    railGrad.addColorStop(0.18, 'rgba(242, 234, 222, 0.22)');
    railGrad.addColorStop(0.5, 'rgba(242, 234, 222, 0.28)');
    railGrad.addColorStop(0.82, 'rgba(242, 234, 222, 0.22)');
    railGrad.addColorStop(1, 'rgba(242, 234, 222, 0)');
    ctx.strokeStyle = railGrad;
    ctx.lineWidth = Math.max(1, dpr * 0.85);
    ctx.beginPath();
    ctx.moveTo(w * 0.04, baseY);
    ctx.lineTo(w * 0.96, baseY);
    ctx.stroke();

    // Draw symmetric lead-in/lead-out minor ticks so ruler never looks lopsided at ends
    const minTickIdx = -40;
    const maxTickIdx = maxPos * 20 + 40;
    for (let i = minTickIdx; i <= maxTickIdx; i++) {
      const tickVal = i * 0.05;
      const x = centerX + (tickVal - pos) * unitPx;
      if (x < w * 0.04 || x > w * 0.96) continue;

      const edgeFade = Math.max(0, 1 - Math.pow(Math.abs(x - centerX) / (w * 0.46), 2));
      const inRange = i >= 0 && i <= maxPos * 20;
      const isMajor = inRange && i % 20 === 0;
      const isMid = i % 5 === 0;
      const tickH = (isMajor ? 14 : isMid ? 8 : 4.5) * dpr;

      ctx.strokeStyle = isMajor
        ? `rgba(232, 155, 84, ${0.88 * edgeFade})`
        : inRange
          ? `rgba(242, 234, 222, ${(isMid ? 0.40 : 0.22) * edgeFade})`
          : `rgba(242, 234, 222, ${(isMid ? 0.16 : 0.09) * edgeFade})`;
      ctx.lineWidth = Math.max(1, dpr * (isMajor ? 1.4 : 0.85));

      ctx.beginPath();
      ctx.moveTo(x, baseY - tickH * 0.5);
      ctx.lineTo(x, baseY + tickH * 0.5);
      ctx.stroke();
    }

    const isNarrow = (this.canvas.clientWidth || 580) <= 520;
    const activeLabelPx = isNarrow ? 16 : 16;
    const idleLabelPx = isNarrow ? 14 : 14;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
    ctx.shadowBlur = 8 * dpr;
    for (const st of bandScenes) {
      const x = centerX + (st.pos - pos) * unitPx;
      if (x < w * 0.05 || x > w * 0.95) continue;
      const dist = Math.abs(st.pos - pos);
      const isCurrent = dist < 0.28;
      const active = clamp(1 - dist * 1.0, 0.56, 1);
      ctx.font = `${isCurrent ? 600 : 500} ${Math.round((isCurrent ? activeLabelPx : idleLabelPx) * dpr)}px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif`;
      ctx.fillStyle = isCurrent
        ? `rgba(255, 246, 232, ${0.99 * active})`
        : `rgba(246, 240, 232, ${0.82 * active})`;
      ctx.fillText(st.dialLabel, x, baseY - 21 * dpr);
    }
    ctx.restore();

    // Crisp center alignment needle
    ctx.strokeStyle = 'rgba(232, 138, 66, 0.98)';
    ctx.lineWidth = Math.max(1.5, 1.6 * dpr);
    ctx.beginPath();
    ctx.moveTo(centerX, baseY - 12 * dpr);
    ctx.lineTo(centerX, baseY + 12 * dpr);
    ctx.stroke();
  }
}
