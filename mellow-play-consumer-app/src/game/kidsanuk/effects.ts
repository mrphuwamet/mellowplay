/**
 * Effects for the cell that is "on": the bounce of the cell itself (pure functions of the time since the beat began) and a
 * canvas layer of sparkles, confetti or bubbles plus a ripple ring.
 *
 * Built to stay light on a tablet: particles live in fixed arrays (nothing is allocated per beat), sprites are drawn once,
 * and the count is capped. And built to be safe for children's eyes: everything is small and local to the cell, nothing
 * is additive or full-screen, so the picture never flashes; a beat at ~156 BPM is only ~2.6 times a second.
 */

export type FxTheme = 'sparkle' | 'confetti' | 'bubble' | 'minimal';
export const FX_THEME_NAMES: Record<FxTheme, string> = { sparkle: 'ประกายดาว', confetti: 'กระดาษสี', bubble: 'ฟองสบู่', minimal: 'เรียบ ๆ (ไม่มีอนุภาค)' };

export interface Bounce { y: number; sx: number; sy: number; rot: number }

/**
 * The cell's motion `t` seconds after its beat began: a hop with stretch on the way up and squash on landing, a spring
 * overshoot that settles, and a small wobble. `i` is the intensity 0..1, `down` is true on the first beat of a row.
 * y is in "u" (1% of the frame height); the caller multiplies by its pixel size.
 */
export function bounceAt(t: number, i: number, down: boolean, sign: 1 | -1): Bounce {
  const big = down ? 1.35 : 1;
  const HOP = 0.28;
  // (the hop is written 0 - ... rather than -(...) so that at zero intensity it is 0, not -0)
  let y = 0, st = 0, land = 0;
  if (t < HOP) { const x = t / HOP; y = 0 - (down ? 3.4 : 2.4) * i * 4 * x * (1 - x); st = Math.sin(Math.PI * x); land = x > 0.8 ? (x - 0.8) / 0.2 : 0; }
  const spring = 1 + 0.17 * i * big * Math.exp(-7 * t) * Math.cos(2 * Math.PI * 4.5 * t);
  const sx = spring * (1 - 0.06 * i * st + 0.09 * i * land);
  const sy = spring * (1 + 0.09 * i * st - 0.11 * i * land);
  const rot = sign * 5.5 * i * big * Math.exp(-9 * t) * Math.sin(2 * Math.PI * 5.5 * t);
  return { y, sx, sy, rot };
}

const KIND_STAR = 0, KIND_DOT = 1, KIND_RECT = 2, KIND_BUBBLE = 3;
const MAX = 260;
const RING_MAX = 8;
const ACCENTS = ['#FFD21F', '#FF7D1F', '#F23B3B', '#6AD14B', '#31B2F5', '#9444D9', '#FF8FB1']; // never white: the card is white

/**
 * The colour the effects use for a cell. A white (or near-white) cell would give a white ring and white sparkles on the white card,
 * invisible, so those get a soft violet instead; every other colour is used as it is.
 */
export function fxColor(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const lum = (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  return lum > 0.88 ? '#9A8CC9' : hex;
}

const mix = (hex: string, to: number) => { // lighten (to>0) or darken (to<0) a #RRGGBB
  const n = parseInt(hex.slice(1), 16); const f = (c: number) => Math.max(0, Math.min(255, Math.round(to >= 0 ? c + (255 - c) * to : c * (1 + to))));
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
};

export class FxLayer {
  private ctx: CanvasRenderingContext2D;
  private w = 1; private h = 1; private dpr = 1;
  private x = new Float32Array(MAX); private y = new Float32Array(MAX);
  private vx = new Float32Array(MAX); private vy = new Float32Array(MAX);
  private life = new Float32Array(MAX); private max = new Float32Array(MAX);
  private size = new Float32Array(MAX); private rot = new Float32Array(MAX); private vr = new Float32Array(MAX);
  private grav = new Float32Array(MAX); private kind = new Uint8Array(MAX); private phase = new Float32Array(MAX);
  private col: string[] = new Array(MAX).fill('#fff');
  private cursor = 0;
  private rings = Array.from({ length: RING_MAX }, () => ({ on: false, x: 0, y: 0, r: 0, age: 0, life: 0.45, color: '#fff', w: 1 }));
  private stars = new Map<string, HTMLCanvasElement>();
  /** Pixel size of one "u" (1% of the frame height). */
  u = 6;

  private canvas: HTMLCanvasElement;
  // (a plain field, not a constructor parameter property, so Node's built-in TypeScript mode can load this file for the tests)
  constructor(canvas: HTMLCanvasElement) { this.canvas = canvas; this.ctx = canvas.getContext('2d')!; }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const r = this.canvas.getBoundingClientRect();
    this.w = r.width; this.h = r.height;
    this.canvas.width = Math.round(this.w * this.dpr); this.canvas.height = Math.round(this.h * this.dpr);
  }

  private star(color: string) {
    let c = this.stars.get(color);
    if (c) return c;
    c = document.createElement('canvas'); c.width = c.height = 48;
    const g = c.getContext('2d')!;
    g.fillStyle = color; g.beginPath();
    for (let i = 0; i < 8; i++) { const r = i % 2 === 0 ? 22 : 6; const a = (i * Math.PI) / 4 - Math.PI / 2; g.lineTo(24 + Math.cos(a) * r, 24 + Math.sin(a) * r); }
    g.closePath(); g.fill();
    this.stars.set(color, c);
    return c;
  }

  private alloc() { const i = this.cursor; this.cursor = (this.cursor + 1) % MAX; return i; }

  /**
   * One beat's worth of effects at (x, y) (px in the canvas). `age` fast-forwards them when the frame that noticed the beat
   * was a little late, so they are in step with the cell's own bounce.
   */
  burst(x: number, y: number, color: string, theme: FxTheme, intensity: number, strong: boolean, tile: number, age = 0) {
    if (theme === 'minimal' || intensity <= 0.02) return;
    const u = this.u;
    // the ripple ring
    const ring = this.rings.find((r) => !r.on) || this.rings[0];
    ring.on = true; ring.x = x; ring.y = y; ring.r = tile * 0.45; ring.age = age; ring.life = strong ? 0.55 : 0.42; ring.color = color; ring.w = (strong ? 1.1 : 0.8) * u;
    const n = Math.round((strong ? 20 : 11) * intensity) + 2;
    const palette = [color, mix(color, 0.35), mix(color, -0.25), '#FFD21F', ACCENTS[(Math.random() * ACCENTS.length) | 0]];
    for (let k = 0; k < n; k++) {
      const p = this.alloc();
      const a = Math.random() * Math.PI * 2;
      const sp = (28 + Math.random() * 46) * u * (strong ? 1.25 : 1);
      this.x[p] = x + Math.cos(a) * tile * 0.3; this.y[p] = y + Math.sin(a) * tile * 0.3;
      this.vx[p] = Math.cos(a) * sp; this.vy[p] = Math.sin(a) * sp - 10 * u;
      this.max[p] = this.life[p] = 0.5 + Math.random() * 0.35 - age;
      this.col[p] = palette[(Math.random() * palette.length) | 0];
      this.rot[p] = Math.random() * 6.28; this.vr[p] = (Math.random() - 0.5) * 12; this.phase[p] = Math.random() * 6.28;
      if (theme === 'sparkle') { this.kind[p] = Math.random() < 0.7 ? KIND_STAR : KIND_DOT; this.size[p] = (1.6 + Math.random() * 2.6) * u; this.grav[p] = 18 * u; }
      else if (theme === 'confetti') { this.kind[p] = KIND_RECT; this.size[p] = (1.1 + Math.random() * 1.2) * u; this.grav[p] = 70 * u; }
      else { this.kind[p] = KIND_BUBBLE; this.size[p] = (1.2 + Math.random() * 2.2) * u; this.grav[p] = -26 * u; this.vx[p] *= 0.5; this.vy[p] = this.vy[p] * 0.5 - 14 * u; }
    }
  }

  update(dt: number) {
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) continue;
      const drag = Math.pow(0.12, dt);
      this.vx[i] *= drag; this.vy[i] = this.vy[i] * drag + this.grav[i] * dt;
      this.x[i] += this.vx[i] * dt; this.y[i] += this.vy[i] * dt; this.rot[i] += this.vr[i] * dt; this.phase[i] += dt * 9;
    }
    for (const r of this.rings) if (r.on) { r.age += dt; if (r.age >= r.life) r.on = false; }
  }

  draw() {
    const c = this.ctx;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, this.w, this.h);
    for (const r of this.rings) {
      if (!r.on) continue;
      const k = r.age / r.life, e = 1 - Math.pow(1 - k, 3);
      c.globalAlpha = Math.max(0, 0.65 * (1 - k)); c.strokeStyle = r.color; c.lineWidth = Math.max(1, r.w * (1 - k * 0.7));
      c.beginPath(); c.arc(r.x, r.y, r.r + e * r.r * 1.6, 0, Math.PI * 2); c.stroke();
    }
    for (let i = 0; i < MAX; i++) {
      const L = this.life[i];
      if (L <= 0) continue;
      const k = L / this.max[i];
      c.globalAlpha = Math.min(1, k * 2.2);
      const s = this.size[i] * (0.55 + 0.45 * k);
      switch (this.kind[i]) {
        case KIND_STAR: { c.save(); c.translate(this.x[i], this.y[i]); c.rotate(this.rot[i]); c.drawImage(this.star(this.col[i]), -s, -s, s * 2, s * 2); c.restore(); break; }
        case KIND_DOT: c.fillStyle = this.col[i]; c.beginPath(); c.arc(this.x[i], this.y[i], s * 0.45, 0, 6.2832); c.fill(); break;
        case KIND_RECT: { c.save(); c.translate(this.x[i], this.y[i]); c.rotate(this.rot[i]); c.fillStyle = this.col[i]; c.fillRect(-s, -s * 0.5 * Math.abs(Math.cos(this.phase[i])) - 1, s * 2, s * Math.abs(Math.cos(this.phase[i])) + 2); c.restore(); break; }
        default: { // bubble: a ring with a small highlight
          const wob = Math.sin(this.phase[i]) * s * 0.15;
          c.strokeStyle = this.col[i]; c.lineWidth = Math.max(1, s * 0.16);
          c.beginPath(); c.arc(this.x[i] + wob, this.y[i], s * 0.8, 0, 6.2832); c.stroke();
          c.fillStyle = '#ffffffcc'; c.beginPath(); c.arc(this.x[i] + wob - s * 0.28, this.y[i] - s * 0.28, s * 0.16, 0, 6.2832); c.fill();
        }
      }
    }
    c.globalAlpha = 1;
  }

  clear() { this.life.fill(0); this.rings.forEach((r) => { r.on = false; }); }
}
