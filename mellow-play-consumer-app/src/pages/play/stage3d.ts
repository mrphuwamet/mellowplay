import {
  AdditiveBlending, Bone, CanvasTexture, Color, DirectionalLight, DoubleSide, Euler, Group, HemisphereLight, LinearFilter,
  Material, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PerspectiveCamera, PlaneGeometry, Quaternion,
  Scene as ThreeScene, Skeleton, SphereGeometry, SRGBColorSpace, Sprite, SpriteMaterial, Texture, TextureLoader,
  ACESFilmicToneMapping, Vector3, WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Stage3DConfig, StageProp } from './themes/types';
import { buildRiggedCharacter, RiggedKind } from './rig3d';

/**
 * The game's 3D layer (Three.js): the falling gift boxes, the centre-stage gift,
 * Santa and the set dressing, all from the theme's GLB.
 *
 * Sparkles, snow, confetti and fireworks are NOT drawn here; they stay on the 2D
 * overlay canvas (scene.ts), which already runs well and sits in front of this.
 *
 * Tablet budget, since this runs for hours on iPads:
 *  - one shared geometry and one shared material for every gift (clones share
 *    both); only the single centre-stage gift gets its own material, because
 *    that is the one whose glow and fade are animated;
 *  - ~70k triangles in the whole scene, no shadow maps (soft blob shadows are
 *    flat textured quads), no post-processing;
 *  - taps are hit-tested by projecting each gift to the screen, not by ray-casting
 *    triangles;
 *  - the pixel ratio is capped and steps itself down if frames run long;
 *  - the loop stops while the tab is hidden and destroy() disposes everything.
 */

export interface Pick3D { x: number; y: number; model: number }
export type StageMode = 'browse' | 'idle';

const FOV = 36;
const CAM_Z = 14.5;
const TAN = Math.tan((FOV / 2) * Math.PI / 180);

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const easeOutBack = (t: number) => { const c1 = 1.5, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

interface Faller {
  obj: Object3D; model: number; size: number; baseX: number; z: number;
  vy: number; sway: number; swayRate: number; phase: number; spin: number; tilt: number; live: boolean;
  /** Speed gusts: the fall speeds up and slows down on its own rhythm. */
  gustAmp: number; gustRate: number; gustPhase: number;
  aura: Sprite; auraMat: SpriteMaterial; auraColor: string;
}

type HeroState = 'none' | 'fly' | 'idle' | 'pop' | 'release';

export class Stage3D {
  static supported(): boolean {
    try {
      const c = document.createElement('canvas');
      return !!(c.getContext('webgl2') || c.getContext('webgl'));
    } catch { return false; }
  }

  static async create(canvas: HTMLCanvasElement, cfg: Stage3DConfig, opts: { reducedMotion?: boolean } = {}): Promise<Stage3D> {
    const [gltf, atlas] = await Promise.all([
      new GLTFLoader().loadAsync(cfg.modelUrl),
      new TextureLoader().loadAsync(cfg.atlasUrl),
    ]);
    return new Stage3D(canvas, cfg, gltf.scene, atlas, !!opts.reducedMotion);
  }

  onPick: ((p: Pick3D) => void) | null = null;
  onFlyerTrail: ((info: { x: number; y: number; dir: 1 | -1; scalePx: number; dt: number }) => void) | null = null;
  onTreeTap: ((info: { x: number; y: number; topX: number; topY: number }) => void) | null = null;
  onCharacterTap: ((info: { x: number; y: number }) => void) | null = null;
  onSnowmanTap: ((info: { x: number; y: number }) => void) | null = null;

  private renderer: WebGLRenderer;
  private scene = new ThreeScene();
  private camera = new PerspectiveCamera(FOV, 1, 0.1, 80);
  private cfg: Stage3DConfig;
  private source: Object3D;
  private atlas: Texture;
  private material: MeshStandardMaterial;
  private w = 1;
  private h = 1;
  private raf = 0;
  private last = 0;
  private clock = 0;
  private running = false;
  private destroyed = false;
  private reduced: boolean;
  private slow = 0;

  // falling gifts
  private fallers: Faller[] = [];
  private mode: StageMode = 'idle';
  private fallScale = 0;

  // standing models
  private skeletons: Skeleton[] = [];
  private character: {
    obj: Object3D; spec: StageProp; shadow: Mesh; baseScale: number; baseY: number; hop: number;
    bones?: Record<string, Bone>; eyelids: Mesh[]; blinkTimer: number; blinkT: number; doubleBlink: boolean;
  } | null = null;
  private props: {
    obj: Object3D; spec: StageProp; shadow: Mesh; baseScale: number; baseY: number;
    wobble: number; star?: Object3D; lightMat?: MeshStandardMaterial; bones?: Record<string, Bone>;
  }[] = [];
  private flyer: {
    group: Group; pullers: { obj: Object3D; baseX: number; baseZ: number; bones?: Record<string, Bone> }[]; sleighGlow: Sprite;
    state: 'wait' | 'fly'; t: number; wait: number; dir: 1 | -1;
    scale: number; baseY: number; halfSpan: number; z: number; seconds: number;
  } | null = null;
  private shadowTex: CanvasTexture;
  private glowTex: CanvasTexture;

  // the gift at centre stage
  private hero: {
    state: HeroState; obj: Object3D | null; mats: MeshStandardMaterial[]; glow: Sprite; model: number;
    t: number; fromPos: Vector3; fromQuat: Quaternion; fromScale: number;
    toPos: Vector3; toScale: number; tension: number; tensionTarget: number; pendingTarget: boolean;
    hitPulse: number; hitDir: 1 | -1; hitBoost: number;
  };
  private heroRect: { left: number; top: number; width: number; height: number } | null = null;
  private pendingFrom: { pos: Vector3; quat: Quaternion; scale: number; model: number; aura: string } | null = null;

  private constructor(canvas: HTMLCanvasElement, cfg: Stage3DConfig, source: Object3D, atlas: Texture, reduced: boolean) {
    this.canvas = canvas;
    this.cfg = cfg;
    this.source = source;
    this.reduced = reduced;

    this.renderer = new WebGLRenderer({ canvas, antialias: (window.devicePixelRatio || 1) < 2, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.28;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    // The palette is read as flat swatches: no mip-maps, or neighbouring colours bleed together.
    atlas.colorSpace = SRGBColorSpace;
    atlas.generateMipmaps = false;
    atlas.minFilter = LinearFilter;
    atlas.magFilter = LinearFilter;
    this.atlas = atlas;
    // A little self-lighting from the palette itself lifts the shadowed sides, so nothing goes muddy.
    this.material = new MeshStandardMaterial({ map: atlas, roughness: 0.45, metalness: 0.02, emissive: new Color(0xffffff), emissiveMap: atlas, emissiveIntensity: 0.12 });

    // lights: soft sky/ground fill, a warm key, and a cool rim so shapes pop off the dark sky
    this.scene.add(new HemisphereLight(cfg.light.sky, cfg.light.ground, 2.1));
    const key = new DirectionalLight(cfg.light.key, 3.4); key.position.set(3.5, 6, 6); this.scene.add(key);
    // A soft white fill from the other side of the camera, so faces turned away from the key are not dark.
    const fill = new DirectionalLight(0xffffff, 1.4); fill.position.set(-3, 2, 7); this.scene.add(fill);
    const rim = new DirectionalLight(cfg.light.rim, 1.8); rim.position.set(-5, 3, -4); this.scene.add(rim);

    this.camera.position.set(0, 0, CAM_Z);
    this.camera.lookAt(0, 0, 0);

    this.shadowTex = this.radialTexture([[0, 'rgba(0,0,0,0.55)'], [0.6, 'rgba(0,0,0,0.18)'], [1, 'rgba(0,0,0,0)']]);
    // White, so each sprite can tint it to its own colour.
    this.glowTex = this.radialTexture([[0, 'rgba(255,255,255,1)'], [0.32, 'rgba(255,255,255,0.5)'], [1, 'rgba(255,255,255,0)']]);

    const glowMat = new SpriteMaterial({ map: this.glowTex, color: 0xffd66e, blending: AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 });
    const glow = new Sprite(glowMat); glow.visible = false; this.scene.add(glow);
    this.hero = {
      state: 'none', obj: null, mats: [], glow, model: 0, t: 0, fromPos: new Vector3(), fromQuat: new Quaternion(), fromScale: 1,
      toPos: new Vector3(), toScale: 1, tension: 0, tensionTarget: 0, pendingTarget: false, hitPulse: 0, hitDir: 1, hitBoost: 0,
    };

    this.buildStanding();
    this.resize();

    window.addEventListener('resize', this.onResize);
    document.addEventListener('visibilitychange', this.onVisibility);
    canvas.addEventListener('pointerdown', this.onPointerDown);
  }
  private canvas: HTMLCanvasElement;

  // ---- public ---------------------------------------------------------

  start() {
    if (this.running || this.destroyed) return;
    this.running = true;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  setMode(mode: StageMode) {
    if (mode === this.mode) return;
    this.mode = mode;
    // Spread across the screen (not stacked above it) so a gift is catchable straight away;
    // the fade-in hides the pop.
    if (mode === 'browse') {
      // A box that was picked but not opened shrinks away (changing your mind); anything else is simply gone.
      if (this.hero.obj && (this.hero.state === 'idle' || this.hero.state === 'fly')) this.releaseHero(); else this.clearHero();
      this.populate(false);
    }
  }

  /** Tell the stage where, on screen, the centre-stage gift should rest (the DOM anchor's rect). */
  setHeroRect(rect: { left: number; top: number; width: number; height: number }) {
    this.heroRect = rect;
    this.hero.pendingTarget = true;
    if (this.pendingFrom) this.beginFly();
    else if (this.hero.obj) this.applyHeroTarget(false);
  }

  /** 0 = calm, 1 = shaking hard with light leaking out. */
  setTension(k: number) { this.hero.tensionTarget = k; }

  /** Snappy squash-and-stretch hit reaction when the player taps the gift box repeatedly. */
  pulseHero(progress: number) {
    const h = this.hero;
    if (!h.obj || (h.state !== 'idle' && h.state !== 'fly')) return;
    const k = clamp(progress, 0, 1);
    h.hitPulse = 1;
    h.hitDir = h.hitDir === 1 ? -1 : 1;
    h.hitBoost = Math.max(h.hitBoost, 0.35 + k * 0.65);
    h.tensionTarget = Math.max(h.tensionTarget, 0.14 + k * 0.72);
  }

  /** The box bursts open. */
  popHero() {
    const h = this.hero;
    if (!h.obj || h.state === 'pop') return;
    h.state = 'pop'; h.t = 0;
    h.mats.forEach((m) => { m.transparent = true; });
  }

  /** Give the picked box back: it shrinks away so another can be chosen. */
  releaseHero() {
    const h = this.hero;
    if (!h.obj || h.state === 'release') return;
    h.state = 'release'; h.t = 0; h.tensionTarget = 0;
    h.mats.forEach((m) => { m.transparent = true; });
    this.pendingFrom = null;
  }

  clearHero() {
    const h = this.hero;
    if (h.obj) { this.scene.remove(h.obj); h.mats.forEach((m) => m.dispose()); }
    h.obj = null; h.mats = []; h.state = 'none'; h.glow.visible = false;
    h.tension = 0; h.tensionTarget = 0; h.hitPulse = 0; h.hitBoost = 0;
    this.pendingFrom = null;
  }

  /** Draw calls and triangles for the last frame — for checking the budget. */
  stats() { const r = this.renderer.info.render; return { calls: r.calls, triangles: r.triangles }; }

  /** Santa celebrates. */
  cheer() { if (this.character) this.character.hop = 1; }

  /** Viewport px of the centre-stage gift (for aiming sparkles and bursts at it). */
  heroCentre(): { x: number; y: number } | null {
    if (!this.heroRect) return null;
    return { x: this.heroRect.left + this.heroRect.width / 2, y: this.heroRect.top + this.heroRect.height / 2 };
  }

  destroy() {
    this.destroyed = true;
    this.running = false;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.onPick = null;
    this.onFlyerTrail = null;
    this.onTreeTap = null;
    this.onCharacterTap = null;
    this.onSnowmanTap = null;
    this.clearHero();
    this.scene.traverse((o) => {
      const m = o as Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as Material | Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose();
    });
    this.skeletons.forEach((s) => s.dispose());
    this.skeletons.length = 0;
    this.material.dispose(); this.atlas.dispose(); this.shadowTex.dispose(); this.glowTex.dispose();
    // No forceContextLoss(): React may hand the same <canvas> to the next stage, and a
    // forcibly lost context cannot be reused.
    this.renderer.dispose();
  }

  // ---- geometry helpers -------------------------------------------------

  private visibleH(z: number) { return 2 * (CAM_Z - z) * TAN; }
  private visibleW(z: number) { return this.visibleH(z) * (this.w / this.h); }
  private unitsPerPx(z: number) { return this.visibleH(z) / this.h; }

  /** The point on the plane at depth z that appears at screen (px, py). */
  private screenToWorld(px: number, py: number, z: number, out = new Vector3()) {
    const u = this.unitsPerPx(z);
    return out.set((px - this.w / 2) * u, -(py - this.h / 2) * u, z);
  }

  private worldToScreen(v: Vector3) {
    const p = v.clone().project(this.camera);
    return { x: (p.x * 0.5 + 0.5) * this.w, y: (-p.y * 0.5 + 0.5) * this.h };
  }

  private radialTexture(stops: [number, string][]): CanvasTexture {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    stops.forEach(([o, col]) => grad.addColorStop(o, col));
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
    const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace;
    return t;
  }

  /** A shared-geometry, shared-material instance of a GLB node. */
  private instance(name: string): Object3D {
    const node = this.source.getObjectByName(name);
    if (!node) throw new Error(`3D model missing node "${name}"`);
    const o = node.clone(true);
    o.traverse((m) => { if ((m as Mesh).isMesh) (m as Mesh).material = this.material; });
    return o;
  }

  private makeShadow(): Mesh {
    const m = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ map: this.shadowTex, transparent: true, depthWrite: false, side: DoubleSide }));
    m.rotation.x = -Math.PI / 2;
    return m;
  }

  // ---- scenery ----------------------------------------------------------

  private instantiateOrRig(name: string): { obj: Object3D; bones?: Record<string, Bone> } {
    if (name === 'santa' || name === 'snowman' || name === 'reindeer') {
      const rig = buildRiggedCharacter(this.source, name as RiggedKind, this.material);
      this.skeletons.push(rig.skeleton);
      return { obj: rig.obj, bones: rig.bones };
    }
    return { obj: this.instance(name) };
  }

  private buildStanding() {
    const c = this.cfg.character;
    const { obj, bones: charBones } = this.instantiateOrRig(c.name);
    const shadow = this.makeShadow();
    const eyelids: Mesh[] = [];
    if (c.name === 'santa') {
      const lidGeo = new SphereGeometry(0.047, 10, 8);
      // Sample Santa's exact peach skin swatch (0.95, 0.64) on christmas-atlas.png so
      // the eyelids share this.material and match the face lighting seamlessly.
      const uv = lidGeo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.95, 0.64);
      lidGeo.translate(0, -0.042, 0);
      const headBone = charBones?.head;
      const headOffset = headBone ? [0.04, 0.55, 0.02] : [0, 0, 0];
      for (const [ex, ey, ez, ry] of [[-0.058, 0.562, 0.34, -0.32], [0.193, 0.562, 0.34, 0.32]] as const) {
        const lid = new Mesh(lidGeo, this.material);
        lid.position.set(ex - headOffset[0], ey - headOffset[1], ez - headOffset[2]);
        lid.rotation.y = ry;
        lid.scale.set(1.05, 0.01, 0.55);
        lid.visible = false;
        (headBone || obj).add(lid);
        eyelids.push(lid);
      }
    }
    this.scene.add(obj, shadow);
    this.character = { obj, spec: c, shadow, baseScale: 1, baseY: 0, hop: 0, bones: charBones, eyelids, blinkTimer: rnd(2.0, 4.0), blinkT: 0, doubleBlink: false };
    for (const spec of this.cfg.props) {
      const { obj: o, bones } = this.instantiateOrRig(spec.name);
      const s = this.makeShadow();
      let star: Object3D | undefined;
      let lightMat: MeshStandardMaterial | undefined;
      if (spec.name === 'tree') {
        star = o.getObjectByName('tree__Star') || undefined;
        const ornaments = o.getObjectByName('tree__Ornaments');
        if (star || ornaments) {
          lightMat = this.material.clone();
          lightMat.emissive = new Color(0xffffff);
          lightMat.emissiveMap = this.atlas;
          lightMat.emissiveIntensity = 0.16;
          [star, ornaments].forEach((part) => {
            part?.traverse((m) => { if ((m as Mesh).isMesh) (m as Mesh).material = lightMat!; });
          });
        }
      }
      this.scene.add(o, s);
      this.props.push({ obj: o, spec, shadow: s, baseScale: 1, baseY: 0, wobble: 0, star, lightMat, bones });
    }
    const fl = this.cfg.flyer;
    if (fl) {
      // The body with its pullers ahead of it (forward is local +z in the pack's models).
      const group = new Group();
      group.rotation.order = 'YXZ';
      group.add(this.instance(fl.body));
      const pullers = fl.pullers.map((name, i) => {
        const { obj: o, bones } = this.instantiateOrRig(name);
        const baseX = i % 2 === 0 ? -0.3 : 0.3;
        const baseZ = 1.3 + Math.floor(i / 2) * 0.9;
        o.position.set(baseX, 0, baseZ);
        group.add(o);
        return { obj: o, baseX, baseZ, bones };
      });
      const sleighGlowMat = new SpriteMaterial({
        map: this.glowTex, color: 0xffe07d, blending: AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.78,
      });
      const sleighGlow = new Sprite(sleighGlowMat);
      sleighGlow.position.set(0, 0.28, -0.58);
      sleighGlow.scale.setScalar(1.5);
      group.add(sleighGlow);
      group.visible = false;
      this.scene.add(group);
      this.flyer = { group, pullers, sleighGlow, state: 'wait', t: 0, wait: 1.5, dir: 1, scale: 1, baseY: 0, halfSpan: 1, z: fl.z, seconds: fl.seconds };
    }
  }

  /**
   * The height that scenery is sized against. On a landscape screen that is the screen height; on a
   * tall narrow one it is capped by the width, because a model sized to a phone's full height would be
   * wider than the phone. This is what lets Santa, the snowman and the trees all fit side by side in portrait.
   */
  private refHeight() { return Math.min(this.h, this.w * 1.25); }

  private place(obj: Object3D, shadow: Mesh, spec: StageProp) {
    const aspect = this.w / this.h;
    const show = !spec.minAspect || aspect >= spec.minAspect;
    obj.visible = shadow.visible = show;
    if (!show) return { scale: 1, y: 0 };
    const hPx = spec.height * this.refHeight();
    const scale = hPx * this.unitsPerPx(spec.z);
    // On narrow screens pull edge-hugging models inward so nothing is clipped.
    const inward = aspect < 1 ? (1 - aspect) * 0.14 : 0;
    const fx = spec.x < 0.5 ? spec.x + inward : spec.x - inward;
    const feet = this.screenToWorld(fx * this.w, spec.feet * this.h, spec.z);
    obj.position.copy(feet);
    obj.scale.setScalar(scale);
    obj.rotation.y = spec.rotY;
    shadow.position.set(feet.x, feet.y + 0.02, feet.z);
    shadow.scale.set(scale * 0.75, scale * 0.3, 1);
    return { scale, y: feet.y };
  }

  private layoutStanding() {
    if (this.character) {
      const r = this.place(this.character.obj, this.character.shadow, this.character.spec);
      this.character.baseScale = r.scale; this.character.baseY = r.y;
    }
    this.props.forEach((p) => {
      const r = this.place(p.obj, p.shadow, p.spec);
      p.baseScale = r.scale;
      p.baseY = r.y;
    });
    const fl = this.cfg.flyer;
    if (fl && this.flyer) {
      const f = this.flyer;
      f.scale = fl.height * this.refHeight() * this.unitsPerPx(fl.z);
      f.baseY = this.screenToWorld(0, fl.y * this.h, fl.z).y;
      // Starts and ends fully off-screen, however wide the screen is.
      f.halfSpan = this.visibleW(fl.z) / 2 + f.scale * 3.6;
    }
  }

  // ---- falling gifts ------------------------------------------------------

  private giftBase() {
    const vh = this.visibleH(0);
    return clamp(0.115 * vh, 0.8, 1.6) * Math.min(1, this.visibleW(0) / 6);
  }

  private populate(fromTop: boolean) {
    const n = clamp(Math.round(this.w / 130), 5, 10);
    while (this.fallers.length < n) {
      const idx = this.fallers.length;
      const model = idx % this.cfg.gifts.length;
      const obj = this.instance(this.cfg.gifts[model]);
      this.scene.add(obj);
      // The aura: a soft tinted glow behind the box. Its colour is drawn at random each time a box
      // appears and has no link to what is inside, because the prize is not decided until it is opened.
      const auraMat = new SpriteMaterial({ map: this.glowTex, color: 0xffffff, blending: AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.8 });
      const aura = new Sprite(auraMat);
      aura.scale.setScalar(3.4);
      obj.add(aura);
      this.fallers.push({
        obj, model, size: 1, baseX: 0, z: 0, vy: 0, sway: 0, swayRate: 1, phase: 0, spin: 0, tilt: 0, live: false,
        gustAmp: 0, gustRate: 1, gustPhase: 0, aura, auraMat, auraColor: '#ffffff',
      });
    }
    // Remove extras on shrink.
    while (this.fallers.length > n) { const f = this.fallers.pop()!; this.scene.remove(f.obj); f.auraMat.dispose(); }
    this.fallers.forEach((f, i) => this.spawn(f, fromTop ? this.visibleH(0) / 2 + 0.5 + (i / n) * this.visibleH(0) * 1.1 : null));
  }

  private spawn(f: Faller, y: number | null) {
    // Always nearer the camera than Santa (z 1.2) and the snowman (z 0.6), so a falling box passes in
    // front of them rather than through or behind them. Size is corrected for the nearer depth so
    // the boxes still look the same size on screen.
    f.z = rnd(1.9, 3.0);
    f.size = this.giftBase() * rnd(0.85, 1.25) * ((CAM_Z - f.z) / CAM_Z);
    const halfW = this.visibleW(f.z) / 2 - f.size * 0.7;
    f.baseX = rnd(-Math.max(halfW, 0.2), Math.max(halfW, 0.2));
    // Three speed classes plus gusts, so some boxes drift while others dart past, and each one
    // speeds up and slows down as it falls.
    const r = Math.random();
    const [lo, hi] = r < 0.3 ? [0.55, 0.9] : r < 0.75 ? [1.1, 1.9] : [2.2, 3.3];
    f.vy = rnd(lo, hi) * (this.visibleH(0) / 9.4);
    f.gustAmp = rnd(0.25, 0.55); f.gustRate = rnd(0.5, 1.7); f.gustPhase = rnd(0, 6.28);
    const colors = this.cfg.auraColors;
    f.auraColor = colors[(Math.random() * colors.length) | 0];
    f.auraMat.color.set(f.auraColor);
    f.sway = rnd(0.12, 0.4); f.swayRate = rnd(0.7, 1.4); f.phase = rnd(0, 6.28);
    f.spin = rnd(-0.7, 0.7); f.tilt = rnd(0.2, 0.5);
    const topY = this.visibleH(f.z) / 2 + f.size;
    const startY = y === null ? rnd(-this.visibleH(f.z) / 2, topY) : y;
    f.obj.position.set(f.baseX, startY, f.z);
    f.obj.rotation.set(rnd(0, 1), rnd(0, 6.28), 0);
    f.obj.visible = true;
    f.live = true;
  }

  // ---- input ----------------------------------------------------------------

  private onPointerDown = (e: PointerEvent) => {
    // 1. In browse mode, falling gifts in the foreground always win priority.
    if (this.mode === 'browse' && this.onPick && this.fallScale >= 0.5) {
      const order = this.fallers.filter((f) => f.live).sort((a, b) => b.z - a.z);
      for (const f of order) {
        const s = this.worldToScreen(f.obj.position);
        const rPx = Math.max((f.size * 0.62) / this.unitsPerPx(f.z), 40); // a fat-finger minimum
        if (Math.hypot(e.clientX - s.x, e.clientY - s.y) <= rPx) {
          f.live = false; f.obj.visible = false;
          this.pendingFrom = { pos: f.obj.position.clone(), quat: f.obj.quaternion.clone(), scale: f.size, model: f.model, aura: f.auraColor };
          if (this.heroRect) this.beginFly();
          this.onPick({ x: s.x, y: s.y, model: f.model });
          return;
        }
      }
    }

    // 2. Interactive Santa tap
    if (this.character && this.character.obj.visible) {
      const c = this.character;
      const feet = this.worldToScreen(new Vector3(c.obj.position.x, c.baseY, c.spec.z));
      const hPx = c.baseScale / this.unitsPerPx(c.spec.z);
      const halfW = Math.max(hPx * 0.38, 36);
      if (Math.abs(e.clientX - feet.x) <= halfW && e.clientY >= feet.y - hPx - 16 && e.clientY <= feet.y + 18) {
        this.cheer();
        this.onCharacterTap?.({ x: feet.x, y: feet.y - hPx * 0.55 });
        return;
      }
    }

    // 3. Interactive Snowman (foreground, in front of right tree)
    const snowmen = this.props.filter((p) => p.spec.name === 'snowman' && p.obj.visible);
    for (const sm of snowmen) {
      const feet = this.worldToScreen(new Vector3(sm.obj.position.x, sm.baseY, sm.spec.z));
      const hPx = sm.baseScale / this.unitsPerPx(sm.spec.z);
      const halfW = Math.max(hPx * 0.42, 40);
      if (Math.abs(e.clientX - feet.x) <= halfW && e.clientY >= feet.y - hPx - 18 && e.clientY <= feet.y + 20) {
        sm.wobble = 1;
        this.onSnowmanTap?.({ x: feet.x, y: feet.y - hPx * 0.55 });
        return;
      }
    }

    // 4. Interactive Christmas trees (nearest to camera first)
    const trees = this.props.filter((p) => p.spec.name === 'tree' && p.obj.visible).sort((a, b) => b.spec.z - a.spec.z);
    for (const tr of trees) {
      const feet = this.worldToScreen(new Vector3(tr.obj.position.x, tr.baseY, tr.spec.z));
      const hPx = tr.baseScale / this.unitsPerPx(tr.spec.z);
      const halfW = Math.max(hPx * 0.36, 40);
      const topY = feet.y - hPx;
      if (Math.abs(e.clientX - feet.x) <= halfW && e.clientY >= topY - 24 && e.clientY <= feet.y + 20) {
        tr.wobble = 1;
        this.onTreeTap?.({ x: feet.x, y: feet.y - hPx * 0.5, topX: feet.x, topY: topY + hPx * 0.08 });
        return;
      }
    }
  };

  // ---- hero -------------------------------------------------------------------

  private beginFly() {
    const from = this.pendingFrom;
    if (!from || !this.heroRect) return;
    this.pendingFrom = null;
    const h = this.hero;
    this.clearHero();
    const obj = this.instance(this.cfg.gifts[from.model]);
    // The centre-stage gift owns its materials so it can glow and fade on its own.
    const mats: MeshStandardMaterial[] = [];
    obj.traverse((m) => {
      if ((m as Mesh).isMesh) {
        const mm = this.material.clone();
        mm.emissive = new Color(0xffffff); mm.emissiveMap = this.atlas; mm.emissiveIntensity = 0.12;
        (m as Mesh).material = mm; mats.push(mm);
      }
    });
    obj.position.copy(from.pos); obj.quaternion.copy(from.quat); obj.scale.setScalar(from.scale);
    this.scene.add(obj);
    h.obj = obj; h.mats = mats; h.model = from.model; h.state = 'fly'; h.t = 0;
    h.fromPos.copy(from.pos); h.fromQuat.copy(from.quat); h.fromScale = from.scale;
    this.applyHeroTarget(true);
    (h.glow.material as SpriteMaterial).color.set(from.aura);
    h.glow.visible = true;
  }

  private applyHeroTarget(initial: boolean) {
    const r = this.heroRect, h = this.hero;
    if (!r) return;
    const z = 3.2;
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    h.toPos = this.screenToWorld(cx, cy, z);
    h.toScale = (Math.min(r.width, r.height) * this.unitsPerPx(z)) * 1.0;
    if (!initial && h.obj && h.state !== 'fly') { /* re-anchored after a resize: snapped in the frame loop */ }
  }

  // ---- loop ---------------------------------------------------------------------

  private onResize = () => this.resize();

  private onVisibility = () => {
    if (document.hidden) { this.running = false; cancelAnimationFrame(this.raf); }
    else if (!this.destroyed) { this.running = false; this.start(); }
  };

  private resize() {
    this.w = window.innerWidth; this.h = window.innerHeight;
    this.renderer.setSize(this.w, this.h, false);
    this.canvas.style.width = this.w + 'px'; this.canvas.style.height = this.h + 'px';
    this.camera.aspect = this.w / this.h;
    this.camera.updateProjectionMatrix();
    this.layoutStanding();
    if (this.fallers.length) this.populate(false);
    if (this.hero.obj) this.applyHeroTarget(false);
  }

  private frame = (now: number) => {
    if (!this.running || this.destroyed) return;
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (dt > 0.05) dt = 0.05;

    // If frames keep running long, trade sharpness for smoothness.
    if (dt > 0.026) {
      if (++this.slow > 60) {
        const pr = this.renderer.getPixelRatio();
        if (pr > 1) this.renderer.setPixelRatio(Math.max(1, pr * 0.8));
        this.slow = 0;
      }
    } else if (this.slow > 0) this.slow--;

    this.clock += dt;
    this.update(dt);
    this.renderer.render(this.scene, this.camera);
    this.raf = requestAnimationFrame(this.frame);
  };

  private update(dt: number) {
    const t = this.clock;

    // gifts fade in/out with the mode
    const target = this.mode === 'browse' ? 1 : 0;
    this.fallScale += (target - this.fallScale) * Math.min(1, dt * 7);
    if (Math.abs(target - this.fallScale) < 0.005) this.fallScale = target;
    const showFall = this.fallScale > 0.01;
    for (const f of this.fallers) {
      if (!showFall || !f.live) { if (!f.live) continue; f.obj.visible = false; continue; }
      f.obj.visible = true;
      f.phase += dt * f.swayRate;
      f.obj.position.y -= f.vy * (1 + f.gustAmp * Math.sin(t * f.gustRate + f.gustPhase)) * dt;
      f.auraMat.opacity = 0.75 + 0.2 * Math.sin(t * 2.3 + f.gustPhase);
      f.obj.position.x = f.baseX + Math.sin(f.phase) * f.sway;
      f.obj.rotation.y += f.spin * dt;
      f.obj.rotation.x = 0.35 + Math.sin(f.phase * 1.3) * f.tilt;
      f.obj.rotation.z = Math.sin(f.phase * 0.8) * 0.2;
      f.obj.scale.setScalar(f.size * easeOutCubic(this.fallScale));
      if (f.obj.position.y < -this.visibleH(f.z) / 2 - f.size) {
        if (this.mode === 'browse') this.spawn(f, this.visibleH(f.z) / 2 + f.size);
        else f.live = false;
      }
    }
    // After a pause, fallers that went inactive come back on the next browse via populate().

    // standing models: articulated bone animations + blinking + interactive props
    if (this.character) {
      const c = this.character;
      const sway = Math.sin(t * 1.05);
      const breathe = Math.sin(t * 1.9) * 0.015;
      let hop = 0;
      let hopStretch = 0;
      let hopTwist = 0;
      let cheerEnv = 0;
      if (c.hop > 0) {
        c.hop = Math.max(0, c.hop - dt / 1.45);
        const u = 1 - c.hop;
        const wave = 0.5 - 0.5 * Math.cos(u * Math.PI * 4);
        cheerEnv = Math.sin(u * Math.PI);
        hop = wave * 0.28 * cheerEnv * c.baseScale;
        hopStretch = (wave * 0.08 - 0.025) * cheerEnv;
        hopTwist = Math.sin(u * Math.PI * 6) * 0.14 * cheerEnv;
      }
      const sy = 1 + breathe + hopStretch;
      const sx = 1 / Math.sqrt(sy);
      c.obj.scale.set(c.baseScale * sx, c.baseScale * sy, c.baseScale * sx);
      c.obj.position.y = c.baseY + hop;
      c.obj.rotation.y = c.spec.rotY + sway * 0.06 + hopTwist * 0.5;
      const shScale = Math.max(0.72, 1 - (hop / Math.max(c.baseScale, 0.001)) * 0.7);
      c.shadow.scale.set(c.baseScale * 0.75 * shScale, c.baseScale * 0.3 * shScale, 1);

      const b = c.bones;
      if (b) {
        b.spine?.rotation.set(Math.sin(t * 1.9) * 0.035 + cheerEnv * 0.07, sway * 0.06, Math.sin(t * 1.15) * 0.045);
        b.head?.rotation.set(
          Math.sin(t * 1.9 - 0.5) * 0.055 - cheerEnv * 0.08,
          Math.sin(t * 0.85) * 0.18 + Math.sin(t * 0.37) * 0.06,
          Math.sin(t * 1.3) * 0.065 + cheerEnv * Math.sin(t * 11) * 0.09,
        );
        // Santa waves his raised left arm and swings his right arm naturally.
        b.armL?.rotation.set(Math.cos(t * 2.7) * 0.09, 0, Math.sin(t * 2.7) * 0.18 + cheerEnv * Math.sin(t * 13) * 0.36);
        b.armR?.rotation.set(-Math.sin(t * 1.9) * 0.12 + cheerEnv * Math.sin(t * 11) * 0.42, 0, -0.05 - Math.abs(Math.sin(t * 1.9)) * 0.06 - cheerEnv * 0.28);
      }

      // Eyelid blink
      if (c.eyelids.length) {
        if (c.blinkT > 0) {
          c.blinkT = Math.max(0, c.blinkT - dt / 0.17);
          const closed = Math.sin(c.blinkT * Math.PI);
          for (const lid of c.eyelids) {
            lid.visible = closed > 0.04;
            lid.scale.y = Math.max(0.01, closed * 0.88);
          }
          if (c.blinkT === 0 && c.doubleBlink) {
            c.doubleBlink = false;
            c.blinkTimer = 0.11;
          }
        } else {
          for (const lid of c.eyelids) lid.visible = false;
          c.blinkTimer -= dt;
          if (c.blinkTimer <= 0) {
            c.blinkT = 1;
            c.doubleBlink = Math.random() < 0.26;
            c.blinkTimer = rnd(2.6, 5.2);
          }
        }
      }
    }

    this.props.forEach((p, i) => {
      if (!p.obj.visible) return;
      const b = p.bones;
      if (p.wobble > 0) {
        if (p.spec.name === 'snowman') {
          p.wobble = Math.max(0, p.wobble - dt / 1.25);
          const u = 1 - p.wobble;
          const env = Math.sin(u * Math.PI);
          const hopWave = 0.5 - 0.5 * Math.cos(u * Math.PI * 4);
          const hop = hopWave * 0.28 * env * p.baseScale;
          const stretch = 1 + (hopWave * 0.1 - 0.03) * env;
          p.obj.position.y = p.baseY + hop;
          p.obj.rotation.y = p.spec.rotY + u * Math.PI * 2;
          p.obj.rotation.z = Math.sin(u * Math.PI * 6) * 0.1 * env;
          p.obj.rotation.x = 0;
          p.obj.scale.set(p.baseScale / Math.sqrt(stretch), p.baseScale * stretch, p.baseScale / Math.sqrt(stretch));
          const shScale = Math.max(0.7, 1 - (hop / Math.max(p.baseScale, 0.001)) * 0.7);
          p.shadow.scale.set(p.baseScale * 0.75 * shScale, p.baseScale * 0.3 * shScale, 1);
          if (b) {
            b.torso?.rotation.set(Math.sin(u * Math.PI * 4) * 0.08 * env, 0, Math.sin(u * Math.PI * 6) * 0.12 * env);
            b.head?.rotation.set(Math.sin(u * Math.PI * 6) * 0.22 * env, Math.sin(u * Math.PI * 4) * 0.18 * env, Math.cos(u * Math.PI * 6) * 0.12 * env);
            b.armL?.rotation.set(0, 0, Math.sin(u * Math.PI * 8) * 0.55 * env);
            b.armR?.rotation.set(0, 0, -Math.sin(u * Math.PI * 8) * 0.55 * env);
          }
        } else {
          p.wobble = Math.max(0, p.wobble - dt / 1.45);
          const env = p.wobble * p.wobble;
          const phase = (1 - p.wobble) * Math.PI * 6;
          const bounce = 1 + Math.sin(phase * 1.5) * 0.075 * env;
          p.obj.rotation.y = p.spec.rotY + Math.sin(t * 0.6 + i) * 0.05 + Math.sin(phase * 0.5) * 0.12 * env;
          p.obj.rotation.z = Math.sin(phase) * 0.15 * env;
          p.obj.rotation.x = Math.cos(phase * 0.8) * 0.065 * env;
          p.obj.scale.set(p.baseScale / Math.sqrt(bounce), p.baseScale * bounce, p.baseScale / Math.sqrt(bounce));
          if (p.star) p.star.rotation.y = (1 - p.wobble) * Math.PI * 4;
          if (p.lightMat) p.lightMat.emissiveIntensity = 0.16 + 0.92 * env * (0.65 + 0.35 * Math.sin(t * 22));
        }
      } else {
        p.obj.position.y = p.baseY;
        p.obj.rotation.y = p.spec.rotY + Math.sin(t * 0.6 + i) * 0.05;
        p.obj.rotation.z = 0;
        p.obj.rotation.x = 0;
        p.obj.scale.setScalar(p.baseScale);
        p.shadow.scale.set(p.baseScale * 0.75, p.baseScale * 0.3, 1);
        if (b && p.spec.name === 'snowman') {
          b.torso?.rotation.set(Math.sin(t * 1.8) * 0.03, 0, Math.sin(t * 1.35) * 0.06);
          b.head?.rotation.set(Math.sin(t * 1.8 - 0.5) * 0.05, Math.sin(t * 0.9 + 1) * 0.16, Math.cos(t * 1.35) * 0.08);
          b.armL?.rotation.set(0, 0, Math.sin(t * 2.4) * 0.22);
          b.armR?.rotation.set(0, 0, -Math.sin(t * 2.4 + 0.9) * 0.22);
        }
        if (p.star) p.star.rotation.y = 0;
        if (p.lightMat) p.lightMat.emissiveIntensity = 0.16;
      }
    });

    // The sleigh crosses the sky along a smooth arc with articulated galloping reindeer and a shimmering comet tail.
    const fl = this.flyer;
    if (fl) {
      if (fl.state === 'wait') {
        fl.wait -= dt;
        if (fl.wait <= 0) { fl.state = 'fly'; fl.t = 0; fl.dir = fl.dir === 1 ? -1 : 1; fl.group.visible = true; }
      } else {
        fl.t += dt;
        const p = clamp(fl.t / fl.seconds, 0, 1);
        const x = fl.dir === 1 ? -fl.halfSpan + 2 * fl.halfSpan * p : fl.halfSpan - 2 * fl.halfSpan * p;
        const yArc = Math.sin(p * Math.PI) * 0.34 * fl.scale + Math.sin(fl.t * 1.35) * 0.15 * fl.scale;
        fl.group.position.set(x, fl.baseY + yArc, fl.z);
        fl.group.scale.setScalar(fl.scale);
        // Faces the way it is going, turned slightly toward the viewer.
        fl.group.rotation.y = fl.dir * (Math.PI / 2 - 0.3);
        fl.group.rotation.x = -Math.cos(p * Math.PI) * 0.065 - Math.cos(fl.t * 1.35) * 0.045;
        fl.group.rotation.z = Math.sin(fl.t * 1.35) * 0.035 * fl.dir;
        fl.pullers.forEach((pr, i) => {
          const stride = fl.t * 5.6 + i * 0.9;
          const lift = Math.sin(stride);
          const lunge = Math.cos(stride);
          pr.obj.position.set(pr.baseX, lift * 0.1 + 0.05, pr.baseZ + lunge * 0.07);
          const b = pr.bones;
          if (b) {
            pr.obj.rotation.set(0, 0, Math.sin(stride * 0.5 + i) * 0.04);
            b.torso?.rotation.set(-lunge * 0.14, 0, 0);
            b.legFL?.rotation.set(Math.sin(stride) * 0.72 - 0.16, 0, 0);
            b.legFR?.rotation.set(Math.sin(stride + 0.45) * 0.72 - 0.16, 0, 0);
            b.legBL?.rotation.set(-Math.sin(stride - 0.75) * 0.66 + 0.16, 0, 0);
            b.legBR?.rotation.set(-Math.sin(stride - 0.3) * 0.66 + 0.16, 0, 0);
            b.neck?.rotation.set(Math.cos(stride) * 0.16 + 0.05, Math.sin(stride * 0.5) * 0.08, 0);
            b.tail?.rotation.set(Math.sin(stride * 2) * 0.24, 0, Math.cos(stride * 1.5) * 0.16);
          } else {
            pr.obj.rotation.set(-lunge * 0.24, 0, Math.sin(stride * 0.5 + i) * 0.05);
          }
        });
        const glowPulse = 1.45 + Math.sin(fl.t * 10) * 0.2;
        fl.sleighGlow.scale.setScalar(glowPulse);
        (fl.sleighGlow.material as SpriteMaterial).opacity = 0.72 + Math.sin(fl.t * 13) * 0.18;
        fl.group.updateMatrixWorld();
        if (this.onFlyerTrail) {
          const tailWorld = new Vector3(0, 0.26, -0.64).applyMatrix4(fl.group.matrixWorld);
          const tailScreen = this.worldToScreen(tailWorld);
          this.onFlyerTrail({ x: tailScreen.x, y: tailScreen.y, dir: fl.dir, scalePx: fl.scale / this.unitsPerPx(fl.z), dt });
        }
        if (p >= 1) { fl.state = 'wait'; fl.wait = rnd(2.5, 6); fl.group.visible = false; }
      }
    }

    this.updateHero(dt, t);
  }

  private updateHero(dt: number, t: number) {
    const h = this.hero;
    if (!h.obj || h.state === 'none') return;
    h.tension += (h.tensionTarget - h.tension) * Math.min(1, dt * (h.tensionTarget > h.tension ? 1.6 : 4));
    const k = h.tension;
    const calmQuat = new Quaternion().setFromEuler(new Euler(0.22, -0.4, 0));
    const glow = h.glow;

    if (h.state === 'release') {
      h.t += dt / 0.4;
      const p = clamp(h.t, 0, 1);
      const e = p * p;
      h.obj.scale.setScalar(h.toScale * (1 - e));
      h.obj.position.set(h.toPos.x, h.toPos.y + e * h.toScale * 0.5, h.toPos.z);
      h.mats.forEach((m) => { m.opacity = 1 - p; });
      glow.position.set(h.toPos.x, h.toPos.y, h.toPos.z - 0.6);
      (glow.material as SpriteMaterial).opacity *= 1 - p;
      if (p >= 1) this.clearHero();
      return;
    }

    glow.position.set(h.toPos.x, h.toPos.y, h.toPos.z - 0.6);

    if (h.state === 'fly') {
      h.t += dt / (this.reduced ? 0.01 : 0.62);
      const p = clamp(h.t, 0, 1);
      const e = easeOutBack(p);
      h.obj.position.lerpVectors(h.fromPos, h.toPos, e);
      h.obj.quaternion.slerpQuaternions(h.fromQuat, calmQuat, easeOutCubic(p));
      h.obj.scale.setScalar(h.fromScale + (h.toScale - h.fromScale) * e);
      glow.scale.setScalar(h.toScale * 3.4 * p); (glow.material as SpriteMaterial).opacity = 0.35 * p;
      if (p >= 1) h.state = 'idle';
      return;
    }

    if (h.state === 'idle') {
      // Calm: a gentle float. Taps & tension: squash-stretch recoil + growing shake and light leaking out.
      if (h.hitPulse > 0) h.hitPulse = Math.max(0, h.hitPulse - dt * 4.8);
      if (h.hitBoost > 0) h.hitBoost = Math.max(0, h.hitBoost - dt * 2.1);
      const hitWave = h.hitPulse > 0 ? Math.sin(h.hitPulse * Math.PI * 1.6) * h.hitPulse : 0;
      const shake = k;
      const bob = Math.sin(t * 2.2) * 0.08 * (1 - k);
      h.obj.position.set(
        h.toPos.x + Math.sin(t * 47) * 0.05 * shake * h.toScale + h.hitDir * hitWave * 0.06 * h.toScale,
        h.toPos.y + bob * h.toScale + Math.sin(t * 39) * 0.035 * shake * h.toScale + Math.abs(hitWave) * 0.06 * h.toScale,
        h.toPos.z,
      );
      const e = new Euler(
        0.22 + Math.sin(t * 31) * 0.09 * shake + hitWave * 0.2,
        -0.4 + Math.sin(t * 1.6) * 0.25 * (1 - k) + Math.sin(t * 25) * 0.1 * shake + h.hitDir * hitWave * 0.36,
        Math.sin(t * 2.2) * 0.07 * (1 - k) + Math.sin(t * 38) * 0.16 * shake + h.hitDir * hitWave * 0.24,
      );
      h.obj.quaternion.setFromEuler(e);
      const sy = 1 + Math.sin(t * 20) * 0.035 * shake + 0.05 * k - hitWave * 0.2;
      const sx = (1 + Math.sin(t * 20) * 0.035 * shake + 0.05 * k) / Math.sqrt(Math.max(0.6, sy));
      h.obj.scale.set(h.toScale * sx, h.toScale * sy, h.toScale * sx);
      const flicker = 0.12 + 0.62 * k + 0.65 * h.hitBoost + Math.sin(t * 24) * 0.12 * k;
      h.mats.forEach((m) => { m.emissiveIntensity = flicker; });
      glow.scale.setScalar(h.toScale * (3.4 + 1.6 * k + 0.9 * h.hitBoost + Math.sin(t * 6) * 0.15));
      (glow.material as SpriteMaterial).opacity = clamp(0.35 + 0.65 * k + 0.4 * h.hitBoost, 0, 1);
      return;
    }

    if (h.state === 'pop') {
      h.t += dt / 0.5;
      const p = clamp(h.t, 0, 1);
      // squash, then stretch up and burst
      let sx: number, sy: number;
      if (p < 0.22) { const q = Math.sin((p / 0.22) * Math.PI * 0.5); sx = 1 + 0.15 * q; sy = 1 - 0.25 * q; }
      else { sx = sy = 1 + easeOutCubic((p - 0.22) / 0.78) * 1.1; }
      h.obj.scale.set(h.toScale * sx, h.toScale * sy, h.toScale * sx);
      const fade = p < 0.22 ? 1 : 1 - (p - 0.22) / 0.78;
      h.mats.forEach((m) => { m.opacity = clamp(fade, 0, 1); m.emissiveIntensity = 1.0 * (1 - p * 0.5); });
      glow.scale.setScalar(h.toScale * (4.5 + p * 6));
      (glow.material as SpriteMaterial).opacity = clamp(1 - p * 1.1, 0, 1);
      if (p >= 1) { h.obj.visible = false; glow.visible = false; h.state = 'none'; }
    }
  }
}
