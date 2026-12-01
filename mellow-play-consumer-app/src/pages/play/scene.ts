import type { DrawTheme } from './themes/types';

/**
 * The game's canvas layer: snow, ambient sparkles, the falling gifts and every
 * celebration particle, drawn by one requestAnimationFrame loop.
 *
 * Built for tablets that run for hours:
 *  - Nothing is allocated per frame. Particles live in fixed typed arrays
 *    (a ring buffer that overwrites the oldest), gifts are a fixed pool that is
 *    recycled when it leaves the screen, and every picture is a sprite painted
 *    once at start-up and only ever drawImage'd afterwards.
 *  - Falling gifts are canvas sprites, not DOM nodes, so a dozen of them cost
 *    no layout. Taps are hit-tested against their rectangles.
 *  - The loop stops while the tab is hidden, and `destroy()` removes every
 *    listener and cancels the frame, so unmounting leaves nothing running.
 *  - Device-pixel ratio is capped at 2, and the particle budget scales down on
 *    its own if frames start taking too long.
 */

export interface PickInfo {
  /** Viewport position of the tapped gift's centre. */
  x: number;
  y: number;
  /** Rendered size in CSS px. */
  size: number;
  paletteIndex: number;
}

export type SceneMode = 'browse' | 'idle';
export type Tier = 'STANDARD' | 'SPECIAL';

interface Gift {
  x: number; y: number; baseX: number; vy: number; size: number;
  phase: number; sway: number; spin: number; sprite: number; live: boolean;
}

const SPRITE = 320;
const MAX_PARTICLES = 1000;
const SNOW_MAX = 150;

// particle kinds
const K_SPARKLE = 0;
const K_CONFETTI = 1;
const K_DOT = 2;

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export class Scene {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private theme: DrawTheme;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private raf = 0;
  private last = 0;
  private clock = 0;
  private running = false;
  private destroyed = false;

  private mode: SceneMode = 'idle';
  private giftAlpha = 0;
  private quality: number;
  private slowFrames = 0;

  // sprites
  private giftSprites: HTMLCanvasElement[] = [];
  private giftUrls: (string | undefined)[] = [];
  private stars = new Map<string, HTMLCanvasElement>();
  private snowSprite: HTMLCanvasElement;
  private raysSprite: HTMLCanvasElement;

  // snow: x, y, vy, phase, size, alpha
  private snow = new Float32Array(SNOW_MAX * 6);
  private snowActive = 0;

  // gifts
  private gifts: Gift[] = [];

  // particles (struct of arrays)
  private px = new Float32Array(MAX_PARTICLES);
  private py = new Float32Array(MAX_PARTICLES);
  private pvx = new Float32Array(MAX_PARTICLES);
  private pvy = new Float32Array(MAX_PARTICLES);
  private plife = new Float32Array(MAX_PARTICLES);
  private pmax = new Float32Array(MAX_PARTICLES);
  private psize = new Float32Array(MAX_PARTICLES);
  private prot = new Float32Array(MAX_PARTICLES);
  private pvr = new Float32Array(MAX_PARTICLES);
  private pgrav = new Float32Array(MAX_PARTICLES);
  private pkind = new Uint8Array(MAX_PARTICLES);
  private pcol: string[] = new Array(MAX_PARTICLES).fill('#fff');
  private pcursor = 0;

  // flares (rotating light rays), shockwave rings, and scheduled firework shells
  private flares = Array.from({ length: 3 }, () => ({ on: false, x: 0, y: 0, t: 0, dur: 1, size: 1, spin: 0 }));
  private rings = Array.from({ length: 8 }, () => ({ on: false, x: 0, y: 0, t: 0, dur: 0.45, maxR: 120, col: '#ffe27a' }));
  private shots = Array.from({ length: 8 }, () => ({ on: false, at: 0, x: 0, y: 0 }));

  // aura around the opening box
  private aura = { x: 0, y: 0, level: 0, target: 0, carry: 0 };
  private ambientCarry = 0;
  private cometCarry = 0;

  onPick: ((info: PickInfo) => void) | null = null;

  constructor(canvas: HTMLCanvasElement, theme: DrawTheme, opts: { reducedMotion?: boolean } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: true })!;
    this.theme = theme;
    this.quality = opts.reducedMotion ? 0.4 : 1;

    theme.palettes.forEach((p) => {
      const c = document.createElement('canvas');
      c.width = c.height = SPRITE;
      theme.paintGift(c.getContext('2d')!, SPRITE, p);
      this.giftSprites.push(c);
    });
    [...theme.sparkleColors, ...theme.burst.standard, ...theme.burst.special].forEach((col) => this.starFor(col));
    this.snowSprite = this.makeSoftDot(theme.snowColor);
    this.raysSprite = this.makeRays();

    this.resize();
    this.initSnow();
    this.initGifts();

    window.addEventListener('resize', this.onResize);
    document.addEventListener('visibilitychange', this.onVisibility);
    canvas.addEventListener('pointerdown', this.onPointerDown);
  }

  // ---- lifecycle -----------------------------------------------------

  start() {
    if (this.running || this.destroyed) return;
    this.running = true;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  destroy() {
    this.destroyed = true;
    this.running = false;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.onPick = null;
    this.giftSprites.length = 0;
    this.stars.clear();
  }

  setMode(mode: SceneMode) {
    if (mode === this.mode) return;
    this.mode = mode;
    // Coming back to browsing: gifts spread across the screen (they fade in), so one is
    // catchable straight away instead of the whole shower still waiting above the top edge.
    if (mode === 'browse') this.initGifts(false);
  }

  /** Data-URL of a gift sprite, for the DOM element that takes over at the centre. */
  giftUrl(i: number): string {
    if (!this.giftUrls[i]) this.giftUrls[i] = this.giftSprites[i].toDataURL('image/png');
    return this.giftUrls[i]!;
  }

  /** Sparkles gathering around (x, y). level 0 = off, 1 = full tension. */
  setAura(x: number, y: number, level: number) {
    this.aura.x = x; this.aura.y = y; this.aura.target = level;
  }

  /** Emits a shimmering comet-like tail of twinkling stars and warm embers behind the flying sleigh. */
  emitCometTrail(x: number, y: number, dir: 1 | -1, scalePx: number, dt: number) {
    if (x < -120 || x > this.w + 120) return;
    const spread = Math.max(8, scalePx * 0.16);
    const speed = Math.max(40, scalePx * 0.9);
    this.cometCarry += dt * 56 * this.quality;
    const cometCols = ['#fffbe6', '#ffe27a', '#ffd25a', '#ffffff', '#bfe3ff'];
    while (this.cometCarry >= 1) {
      this.cometCarry -= 1;
      // Glowing comet-core ember
      const d = this.alloc();
      this.px[d] = x + rnd(-spread * 0.35, spread * 0.35);
      this.py[d] = y + rnd(-spread * 0.45, spread * 0.45);
      this.pvx[d] = -dir * rnd(speed * 0.45, speed * 1.15);
      this.pvy[d] = rnd(-16, 22);
      this.plife[d] = this.pmax[d] = rnd(0.55, 1.1);
      this.psize[d] = rnd(3.5, 7.5);
      this.prot[d] = 0; this.pvr[d] = 0;
      this.pgrav[d] = 14;
      this.pkind[d] = K_DOT;
      this.pcol[d] = cometCols[(Math.random() * 4) | 0];

      // Twinkling starlight trailing behind
      if (Math.random() < 0.72) {
        const s = this.alloc();
        this.px[s] = x - dir * rnd(0, spread * 0.8) + rnd(-spread * 0.5, spread * 0.5);
        this.py[s] = y + rnd(-spread * 0.85, spread * 0.85);
        this.pvx[s] = -dir * rnd(speed * 0.25, speed * 0.85);
        this.pvy[s] = rnd(-24, 24);
        this.plife[s] = this.pmax[s] = rnd(0.85, 1.6);
        this.psize[s] = rnd(6, 13.5);
        this.prot[s] = rnd(0, 6.28);
        this.pvr[s] = rnd(-3.5, 3.5);
        this.pgrav[s] = 10;
        this.pkind[s] = K_SPARKLE;
        this.pcol[s] = cometCols[(Math.random() * cometCols.length) | 0];
      }
    }
  }

  /** Twinkling ornaments & star burst when a player taps a Christmas tree. */
  treeSparkle(x: number, y: number, topX: number, topY: number) {
    const q = this.quality;
    const treeCols = ['#ffe27a', '#fff8d6', '#ff6b6b', '#7ae7d4', '#ffffff'];
    this.radial(topX, topY, Math.round(18 * q), 30, 140, ['#ffe27a', '#fffbe6', '#ffffff'], 0.6, 1.25, 10, 20, K_SPARKLE);
    this.radial(x, y, Math.round(22 * q), 35, 150, treeCols, 0.55, 1.15, 7, 35, K_SPARKLE);
    this.radial(x, y, Math.round(16 * q), 30, 130, treeCols, 0.45, 0.9, 4.5, 45, K_DOT);
  }

  /** Joyful golden sparkles when tapping Santa. */
  santaSparkle(x: number, y: number) {
    const q = this.quality;
    this.radial(x, y, Math.round(18 * q), 35, 145, ['#ffe27a', '#fff6c2', '#ffffff', '#ff9ec7'], 0.5, 1.05, 8.5, 25, K_SPARKLE);
  }

  /** Frosty icy-blue and snow sparkles when tapping the snowman. */
  snowmanSparkle(x: number, y: number) {
    const q = this.quality;
    this.ring(x, y, 95, 0.42, '#bfe3ff');
    this.radial(x, y, Math.round(18 * q), 35, 155, ['#ffffff', '#bfe3ff', '#7ae7d4', '#ffe27a'], 0.55, 1.1, 8.5, 25, K_SPARKLE);
    this.radial(x, y, Math.round(14 * q), 30, 130, ['#ffffff', '#bfe3ff'], 0.45, 0.9, 4.5, 40, K_DOT);
  }

  /** Punchy escalating burst when repeatedly tapping the chosen gift box. */
  tapBurst(x: number, y: number, progress: number) {
    const q = this.quality;
    const k = Math.max(0, Math.min(1, progress));
    const ringCols = ['#ffe27a', '#7ae7d4', '#ff9ec7', '#ffffff'];
    this.ring(x, y, 88 + k * 105, 0.36 + k * 0.14, ringCols[(Math.random() * ringCols.length) | 0]);
    this.radial(x, y, Math.round((10 + k * 16) * q), 65 + k * 70, 210 + k * 170, this.theme.burst.special, 0.45, 0.95, 7 + k * 4.5, 50, K_SPARKLE);
    this.radial(x, y, Math.round((8 + k * 10) * q), 50, 170 + k * 120, this.theme.sparkleColors, 0.35, 0.75, 4 + k * 2, 60, K_DOT);
    if (k >= 0.4) {
      this.radial(x, y, Math.round((4 + k * 14) * q), 90, 260 + k * 140, this.theme.burst.confetti, 0.7, 1.35, 7.5, 260, K_CONFETTI);
    }
  }

  /** Climax burst right as the final tap cracks the box open into tension/opening. */
  crackBurst(x: number, y: number) {
    const q = this.quality;
    this.ring(x, y, 220, 0.52, '#fff8d6');
    this.ring(x, y, 310, 0.68, '#ffd25a');
    this.flare(x, y, 0.8, 0.75, 1.1);
    this.radial(x, y, Math.round(34 * q), 110, 390, this.theme.burst.special, 0.65, 1.2, 10, 75, K_SPARKLE);
    this.radial(x, y, Math.round(24 * q), 130, 360, this.theme.burst.confetti, 0.85, 1.5, 8.5, 290, K_CONFETTI);
  }

  burst(x: number, y: number, tier: Tier) {
    const q = this.quality;
    const t = this.theme.burst;
    if (tier === 'STANDARD') {
      this.flare(x, y, 1.0, 1.3, 0.5);
      this.radial(x, y, Math.round(70 * q), 120, 420, t.standard, 0.9, 1.7, 9, 60, K_SPARKLE);
      this.radial(x, y, Math.round(26 * q), 60, 180, t.standard, 1.2, 2.2, 4, 40, K_DOT);
      return;
    }
    this.flare(x, y, 1.7, 2.4, 0.7);
    this.flare(x, y, 1.1, 1.8, -1.1);
    this.radial(x, y, Math.round(130 * q), 200, 760, t.special, 1.0, 2.0, 12, 90, K_SPARKLE);
    this.radial(x, y, Math.round(90 * q), 160, 620, t.confetti, 1.6, 3.0, 10, 380, K_CONFETTI);
    // a confetti shower from the top edge
    const rain = Math.round(130 * q);
    for (let i = 0; i < rain; i++) {
      const p = this.alloc();
      this.px[p] = rnd(0, this.w); this.py[p] = rnd(-this.h * 0.25, -10);
      this.pvx[p] = rnd(-40, 40); this.pvy[p] = rnd(140, 340);
      this.plife[p] = this.pmax[p] = rnd(2.4, 3.8);
      this.psize[p] = rnd(6, 11); this.prot[p] = rnd(0, 6.28); this.pvr[p] = rnd(-8, 8);
      this.pgrav[p] = 30; this.pkind[p] = K_CONFETTI;
      this.pcol[p] = t.confetti[(Math.random() * t.confetti.length) | 0];
    }
    // firework shells, fired from the loop on a clock so no timers are left behind
    const n = Math.min(this.shots.length, Math.max(2, Math.round(6 * q)));
    for (let i = 0; i < n; i++) {
      const s = this.shots[i];
      s.on = true; s.at = this.clock + 0.25 + i * 0.38;
      s.x = rnd(this.w * 0.15, this.w * 0.85); s.y = rnd(this.h * 0.12, this.h * 0.5);
    }
  }

  // ---- internals -----------------------------------------------------

  private onResize = () => { this.resize(); };

  private onVisibility = () => {
    if (document.hidden) {
      this.running = false;
      cancelAnimationFrame(this.raf);
    } else if (!this.destroyed) {
      this.running = false;
      this.start();
    }
  };

  private onPointerDown = (e: PointerEvent) => {
    if (this.mode !== 'browse' || !this.onPick) return;
    // Topmost first (gifts later in the array are drawn later).
    for (let i = this.gifts.length - 1; i >= 0; i--) {
      const g = this.gifts[i];
      if (!g.live) continue;
      const half = Math.max(g.size * 0.58, 40); // a fat-finger minimum
      if (Math.abs(e.clientX - g.x) <= half && Math.abs(e.clientY - g.y) <= half) {
        g.live = false;
        this.radial(g.x, g.y, Math.round(14 * this.quality), 40, 160, this.theme.sparkleColors, 0.5, 0.9, 7, 0, K_SPARKLE);
        this.onPick({ x: g.x, y: g.y, size: g.size, paletteIndex: g.sprite });
        return;
      }
    }
  };

  private resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.canvas.style.width = this.w + 'px';
    this.canvas.style.height = this.h + 'px';
    this.snowActive = Math.min(SNOW_MAX, Math.round((this.w * this.h) / 9000));
  }

  private initSnow() {
    for (let i = 0; i < SNOW_MAX; i++) this.resetSnow(i, true);
  }

  private resetSnow(i: number, anywhere: boolean) {
    const o = i * 6;
    this.snow[o] = rnd(0, this.w);
    this.snow[o + 1] = anywhere ? rnd(0, this.h) : rnd(-20, -4);
    this.snow[o + 2] = rnd(22, 70);
    this.snow[o + 3] = rnd(0, 6.28);
    this.snow[o + 4] = rnd(3, 9);
    this.snow[o + 5] = rnd(0.45, 0.95);
  }

  private giftCount() { return Math.max(6, Math.min(13, Math.round(this.w / 105))); }

  private initGifts(fromTop = false) {
    const n = this.giftCount();
    while (this.gifts.length < n) {
      this.gifts.push({ x: 0, y: 0, baseX: 0, vy: 0, size: 0, phase: 0, sway: 0, spin: 0, sprite: 0, live: false });
    }
    this.gifts.length = n;
    for (let i = 0; i < n; i++) {
      this.spawnGift(this.gifts[i], fromTop ? -(i / n) * this.h * 1.1 : rnd(-this.h * 0.2, this.h));
    }
  }

  private spawnGift(g: Gift, y: number) {
    const scale = Math.max(0.8, Math.min(1.5, Math.min(this.w, this.h) / 620));
    g.size = rnd(70, 108) * scale;
    g.baseX = rnd(g.size * 0.6, Math.max(g.size, this.w - g.size * 0.6));
    g.x = g.baseX;
    g.y = y;
    g.vy = rnd(55, 120) * Math.max(0.8, this.h / 800);
    g.phase = rnd(0, 6.28);
    g.sway = rnd(10, 28);
    g.spin = rnd(0.12, 0.3);
    g.sprite = (Math.random() * this.giftSprites.length) | 0;
    g.live = true;
  }

  private alloc(): number {
    const i = this.pcursor;
    this.pcursor = (this.pcursor + 1) % MAX_PARTICLES;
    return i;
  }

  private radial(x: number, y: number, count: number, s0: number, s1: number, cols: string[],
    l0: number, l1: number, size: number, grav: number, kind: number) {
    for (let n = 0; n < count; n++) {
      const p = this.alloc();
      const a = rnd(0, 6.2832);
      const sp = rnd(s0, s1);
      this.px[p] = x; this.py[p] = y;
      this.pvx[p] = Math.cos(a) * sp; this.pvy[p] = Math.sin(a) * sp;
      this.plife[p] = this.pmax[p] = rnd(l0, l1);
      this.psize[p] = rnd(size * 0.55, size * 1.15);
      this.prot[p] = rnd(0, 6.28); this.pvr[p] = rnd(-7, 7);
      this.pgrav[p] = grav; this.pkind[p] = kind;
      this.pcol[p] = cols[(Math.random() * cols.length) | 0];
    }
  }

  private flare(x: number, y: number, size: number, dur: number, spin: number) {
    const f = this.flares.find((s) => !s.on) || this.flares[0];
    f.on = true; f.x = x; f.y = y; f.t = 0; f.dur = dur; f.size = size; f.spin = spin;
  }

  private ring(x: number, y: number, maxR: number, dur: number, col: string) {
    const r = this.rings.find((s) => !s.on) || this.rings[0];
    r.on = true; r.x = x; r.y = y; r.t = 0; r.dur = dur; r.maxR = maxR; r.col = col;
  }

  // ---- sprites -------------------------------------------------------

  private starFor(color: string): HTMLCanvasElement {
    let c = this.stars.get(color);
    if (c) return c;
    c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const glow = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    glow.addColorStop(0, color);
    glow.addColorStop(0.25, color);
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    g.globalAlpha = 0.55; g.fillStyle = glow; g.fillRect(0, 0, 64, 64);
    g.globalAlpha = 1; g.fillStyle = color;
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const r = i % 2 === 0 ? 30 : 5;
      const a = (i * Math.PI) / 4 - Math.PI / 2;
      g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
    }
    g.closePath(); g.fill();
    this.stars.set(color, c);
    return c;
  }

  private makeSoftDot(color: string): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, color);
    grad.addColorStop(0.55, color);
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 32, 32);
    return c;
  }

  private makeRays(): HTMLCanvasElement {
    const S = 512;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d')!;
    g.translate(S / 2, S / 2);
    const rays = 14;
    for (let i = 0; i < rays; i++) {
      g.save();
      g.rotate((i / rays) * Math.PI * 2);
      const grad = g.createLinearGradient(0, 0, S / 2, 0);
      grad.addColorStop(0, 'rgba(255,244,190,0.95)');
      grad.addColorStop(1, 'rgba(255,244,190,0)');
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(0, -4);
      g.lineTo(S / 2, -S * 0.03);
      g.lineTo(S / 2, S * 0.03);
      g.lineTo(0, 4);
      g.closePath();
      g.fill();
      g.restore();
    }
    const core = g.createRadialGradient(0, 0, 0, 0, 0, S * 0.22);
    core.addColorStop(0, 'rgba(255,255,255,1)');
    core.addColorStop(1, 'rgba(255,240,180,0)');
    g.fillStyle = core;
    g.beginPath(); g.arc(0, 0, S * 0.22, 0, Math.PI * 2); g.fill();
    return c;
  }

  // ---- frame ---------------------------------------------------------

  private frame = (now: number) => {
    if (!this.running || this.destroyed) return;
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (dt > 0.05) dt = 0.05; // a stalled tab must not teleport everything

    // Adaptive quality: if frames keep running long, spend less on snow and bursts.
    if (dt > 0.026) {
      if (++this.slowFrames > 45 && this.quality > 0.35) { this.quality *= 0.8; this.slowFrames = 0; }
    } else if (this.slowFrames > 0) this.slowFrames--;

    this.clock += dt;
    this.update(dt);
    this.draw();
    this.raf = requestAnimationFrame(this.frame);
  };

  private update(dt: number) {
    const { w, h } = this;

    // snow
    const sn = Math.max(20, Math.round(this.snowActive * Math.min(1, this.quality + 0.3)));
    for (let i = 0; i < sn; i++) {
      const o = i * 6;
      this.snow[o + 3] += dt * 1.2;
      this.snow[o] += Math.sin(this.snow[o + 3]) * 14 * dt;
      this.snow[o + 1] += this.snow[o + 2] * dt;
      if (this.snow[o + 1] > h + 10) this.resetSnow(i, false);
      if (this.snow[o] < -10) this.snow[o] = w + 5; else if (this.snow[o] > w + 10) this.snow[o] = -5;
    }

    // gifts: fade with the mode, and do no work at all while hidden
    const target = this.mode === 'browse' ? 1 : 0;
    this.giftAlpha += (target - this.giftAlpha) * Math.min(1, dt * 6);
    if (this.giftAlpha < 0.01 && target === 0) this.giftAlpha = 0;
    if (this.giftAlpha > 0) {
      for (let i = 0; i < this.gifts.length; i++) {
        const g = this.gifts[i];
        if (!g.live) { if (this.mode === 'browse') this.spawnGift(g, -g.size); continue; }
        g.y += g.vy * dt;
        g.phase += dt * 1.4;
        g.x = g.baseX + Math.sin(g.phase) * g.sway;
        if (g.y - g.size > h) this.spawnGift(g, -g.size);
      }
    }

    // ambient sparkles
    this.ambientCarry += dt * 5 * this.quality;
    while (this.ambientCarry >= 1) {
      this.ambientCarry -= 1;
      const p = this.alloc();
      this.px[p] = rnd(0, w); this.py[p] = rnd(0, h * 0.8);
      this.pvx[p] = 0; this.pvy[p] = rnd(-6, 6);
      this.plife[p] = this.pmax[p] = rnd(1.4, 2.6);
      this.psize[p] = rnd(6, 13); this.prot[p] = 0; this.pvr[p] = 0;
      this.pgrav[p] = 0; this.pkind[p] = K_SPARKLE;
      this.pcol[p] = this.theme.sparkleColors[(Math.random() * this.theme.sparkleColors.length) | 0];
    }

    // aura: sparkles drawn in toward the box, thicker as tension rises
    const a = this.aura;
    a.level += (a.target - a.level) * Math.min(1, dt * 2.2);
    if (a.level > 0.02) {
      a.carry += dt * (6 + a.level * 70) * this.quality;
      while (a.carry >= 1) {
        a.carry -= 1;
        const ang = rnd(0, 6.2832);
        const r = rnd(70, 150) * (1 + (1 - a.level) * 0.3);
        const p = this.alloc();
        this.px[p] = a.x + Math.cos(ang) * r; this.py[p] = a.y + Math.sin(ang) * r;
        const life = rnd(0.45, 0.8);
        this.pvx[p] = (-Math.cos(ang) * r) / life; this.pvy[p] = (-Math.sin(ang) * r) / life;
        this.plife[p] = this.pmax[p] = life;
        this.psize[p] = rnd(7, 14); this.prot[p] = 0; this.pvr[p] = 0;
        this.pgrav[p] = 0; this.pkind[p] = K_SPARKLE;
        this.pcol[p] = this.theme.sparkleColors[(Math.random() * this.theme.sparkleColors.length) | 0];
      }
    }

    // firework shells
    for (let i = 0; i < this.shots.length; i++) {
      const s = this.shots[i];
      if (s.on && this.clock >= s.at) {
        s.on = false;
        const cols = this.theme.burst.special;
        this.radial(s.x, s.y, Math.round(38 * this.quality), 110, 300, cols, 0.9, 1.5, 6, 130, K_DOT);
        this.radial(s.x, s.y, Math.round(10 * this.quality), 20, 90, cols, 0.7, 1.1, 14, 0, K_SPARKLE);
      }
    }

    // flares & shockwave rings
    for (let i = 0; i < this.flares.length; i++) {
      const f = this.flares[i];
      if (f.on) { f.t += dt; if (f.t >= f.dur) f.on = false; }
    }
    for (let i = 0; i < this.rings.length; i++) {
      const r = this.rings[i];
      if (r.on) { r.t += dt; if (r.t >= r.dur) r.on = false; }
    }

    // particles
    const drag = Math.pow(0.25, dt);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (this.plife[i] <= 0) continue;
      this.plife[i] -= dt;
      if (this.plife[i] <= 0) continue;
      this.px[i] += this.pvx[i] * dt;
      this.py[i] += this.pvy[i] * dt;
      this.pvy[i] += this.pgrav[i] * dt;
      if (this.pkind[i] !== K_SPARKLE || this.pgrav[i] > 0) { this.pvx[i] *= drag; if (this.pkind[i] !== K_CONFETTI) this.pvy[i] *= drag; }
      this.prot[i] += this.pvr[i] * dt;
    }
  }

  private draw() {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    ctx.globalCompositeOperation = 'source-over';

    // snow
    const sn = Math.max(20, Math.round(this.snowActive * Math.min(1, this.quality + 0.3)));
    for (let i = 0; i < sn; i++) {
      const o = i * 6;
      const s = this.snow[o + 4];
      ctx.globalAlpha = this.snow[o + 5];
      ctx.drawImage(this.snowSprite, this.snow[o] - s / 2, this.snow[o + 1] - s / 2, s, s);
    }

    // gifts
    if (this.giftAlpha > 0.01) {
      ctx.globalAlpha = this.giftAlpha;
      for (let i = 0; i < this.gifts.length; i++) {
        const g = this.gifts[i];
        if (!g.live) continue;
        ctx.save();
        ctx.translate(g.x, g.y);
        ctx.rotate(Math.sin(g.phase * 0.9) * g.spin);
        ctx.drawImage(this.giftSprites[g.sprite], -g.size / 2, -g.size / 2, g.size, g.size);
        ctx.restore();
      }
    }

    // additive layers
    ctx.globalCompositeOperation = 'lighter';

    for (let i = 0; i < this.flares.length; i++) {
      const f = this.flares[i];
      if (!f.on) continue;
      const k = f.t / f.dur;
      const fade = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85;
      const r = Math.max(this.w, this.h) * (0.35 + k * 0.45) * f.size;
      ctx.globalAlpha = Math.max(0, fade) * 0.85;
      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.rotate(f.t * f.spin);
      ctx.drawImage(this.raysSprite, -r, -r, r * 2, r * 2);
      ctx.restore();
    }

    for (let i = 0; i < this.rings.length; i++) {
      const rg = this.rings[i];
      if (!rg.on) continue;
      const k = rg.t / rg.dur;
      const ease = 1 - Math.pow(1 - k, 3);
      const radius = 16 + ease * rg.maxR;
      ctx.globalAlpha = Math.max(0, (1 - k) * 0.85);
      ctx.strokeStyle = rg.col;
      ctx.lineWidth = Math.max(1.5, (1 - k) * 6.5);
      ctx.beginPath();
      ctx.arc(rg.x, rg.y, radius, 0, 6.2832);
      ctx.stroke();
    }

    for (let i = 0; i < MAX_PARTICLES; i++) {
      const life = this.plife[i];
      if (life <= 0) continue;
      const t = life / this.pmax[i]; // 1 → 0
      const kind = this.pkind[i];
      const s = this.psize[i];
      if (kind === K_SPARKLE) {
        // twinkle: swell in, then out
        const tw = Math.sin((1 - t) * Math.PI);
        ctx.globalAlpha = Math.min(1, tw * 1.2);
        const sz = s * (0.5 + tw * 0.8);
        ctx.save();
        ctx.translate(this.px[i], this.py[i]);
        ctx.rotate(this.prot[i]);
        ctx.drawImage(this.starFor(this.pcol[i]), -sz, -sz, sz * 2, sz * 2);
        ctx.restore();
      } else if (kind === K_DOT) {
        ctx.globalAlpha = Math.min(1, t * 1.4);
        ctx.fillStyle = this.pcol[i];
        ctx.beginPath();
        ctx.arc(this.px[i], this.py[i], s * 0.5 * (0.4 + t * 0.6), 0, 6.2832);
        ctx.fill();
      }
    }

    // confetti is opaque, so it is drawn in normal blending
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (this.plife[i] <= 0 || this.pkind[i] !== K_CONFETTI) continue;
      const t = this.plife[i] / this.pmax[i];
      ctx.globalAlpha = Math.min(1, t * 2.5);
      ctx.fillStyle = this.pcol[i];
      const s = this.psize[i];
      const flutter = Math.cos(this.prot[i] * 1.7);
      ctx.save();
      ctx.translate(this.px[i], this.py[i]);
      ctx.rotate(this.prot[i]);
      ctx.fillRect(-s / 2, (-s * 0.3 * flutter) / 1, s, s * 0.6 * Math.abs(flutter) + 1);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }
}
