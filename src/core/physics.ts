/**
 * 半隐式欧拉弹簧阻尼器：用于调频刻度尺惯性回弹与视差丝滑插值
 */
export class SpringDamper {
  value: number;
  target: number;
  velocity = 0;

  constructor(
    initial = 0,
    public stiffness = 170,
    public damping = 22
  ) {
    this.value = initial;
    this.target = initial;
  }

  impulse(v: number): void {
    this.velocity += v;
  }

  step(dt: number): number {
    const clampedDt = Math.min(dt, 0.05);
    const force = (this.target - this.value) * this.stiffness;
    const damp = this.velocity * this.damping;
    this.velocity += (force - damp) * clampedDt;
    this.value += this.velocity * clampedDt;
    return this.value;
  }
}

/**
 * 线性/指数平滑追踪器，避免突变
 */
export function dampValue(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}
