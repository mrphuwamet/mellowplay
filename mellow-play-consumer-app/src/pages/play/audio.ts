import type { SongSpec } from './themes/types';

/**
 * The game's sound: background music and effects, all synthesised with the Web Audio API.
 *
 * Nothing is downloaded and nothing is sampled, so there is no licensing to worry about and the
 * game starts instantly. Bells, a music box, soft pads, a sleigh-bell shaker, a brass fanfare and a
 * few whooshes are built from oscillators and filtered noise.
 *
 * Browsers refuse to make sound until the person has touched the page, so nothing plays until
 * unlock() is called from a tap. The music is scheduled a second or two ahead of the clock (not with
 * timers per note), so a busy frame cannot make it stutter.
 *
 * Every voice function takes a plain (context, destination, time) so the same code can render to an
 * OfflineAudioContext, which is how the sounds are checked without speakers.
 */

type Ctx = BaseAudioContext;

const NOTE: Record<string, number> = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
const midi = (n: string) => {
  const m = /^([A-G]#?)(\d)$/.exec(n);
  if (!m) throw new Error(`bad note ${n}`);
  return 12 * (parseInt(m[2], 10) + 1) + NOTE[m[1]];
};
const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

const CHORDS: Record<string, string[]> = {
  C: ['C4', 'E4', 'G4'], F: ['F3', 'A3', 'C4'], G: ['G3', 'B3', 'D4'], Am: ['A3', 'C4', 'E4'],
};

const noiseBuffers = new WeakMap<Ctx, AudioBuffer>();
function noise(ctx: Ctx): AudioBuffer {
  let b = noiseBuffers.get(ctx);
  if (!b) {
    b = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noiseBuffers.set(ctx, b);
  }
  return b;
}

// ---------------------------------------------------------------- voices

/** A struck bell / music box: a few sine partials, the upper ones dying faster. */
export function bell(ctx: Ctx, dest: AudioNode, t: number, m: number, dur: number, vel: number) {
  const f = hz(m);
  const out = ctx.createGain();
  out.gain.value = vel;
  out.connect(dest);
  const tail = Math.max(dur, 0.15) + 0.5;
  for (const [ratio, amp] of [[1, 1], [2, 0.34], [3.01, 0.16], [5.43, 0.07]] as const) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = f * ratio;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + tail / (0.7 + ratio * 0.45));
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + tail + 0.1);
  }
}

/** A soft sustained chord underneath. */
function pad(ctx: Ctx, dest: AudioNode, t: number, notes: number[], dur: number, vel: number) {
  for (const m of notes) {
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = hz(m);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vel, t + Math.min(0.35, dur * 0.4));
    g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.5);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.6);
  }
}

function bass(ctx: Ctx, dest: AudioNode, t: number, m: number, dur: number, vel: number) {
  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.value = hz(m);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vel, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(dest);
  o.start(t);
  o.stop(t + dur + 0.05);
}

/** Sleigh-bell shaker: a very short burst of high-passed noise. */
function shaker(ctx: Ctx, dest: AudioNode, t: number, vel: number) {
  const s = ctx.createBufferSource();
  s.buffer = noise(ctx);
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 6500;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vel, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
  s.connect(hp).connect(g).connect(dest);
  s.start(t, Math.random() * 0.5);
  s.stop(t + 0.1);
}

/** Filtered noise that sweeps in pitch: whooshes, risers, shimmer. */
function sweep(ctx: Ctx, dest: AudioNode, t: number, dur: number, f0: number, f1: number, vel: number, q = 1.2) {
  const s = ctx.createBufferSource();
  s.buffer = noise(ctx);
  s.loop = true;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = q;
  bp.frequency.setValueAtTime(f0, t);
  bp.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vel, t + dur * 0.35);
  g.gain.linearRampToValueAtTime(0.0001, t + dur);
  s.connect(bp).connect(g).connect(dest);
  s.start(t);
  s.stop(t + dur + 0.05);
}

/** A bright brass-like stab: detuned saws through an opening low-pass. */
function brass(ctx: Ctx, dest: AudioNode, t: number, notes: number[], dur: number, vel: number) {
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(500, t);
  lp.frequency.exponentialRampToValueAtTime(3200, t + 0.09);
  lp.frequency.exponentialRampToValueAtTime(900, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vel, t + 0.03);
  g.gain.setValueAtTime(vel, t + dur * 0.6);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  lp.connect(g).connect(dest);
  for (const m of notes) {
    for (const det of [-6, 6]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = hz(m);
      o.detune.value = det;
      o.connect(lp);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
  }
}

function thump(ctx: Ctx, dest: AudioNode, t: number, vel: number) {
  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(130, t);
  o.frequency.exponentialRampToValueAtTime(42, t + 0.22);
  const g = ctx.createGain();
  g.gain.setValueAtTime(vel, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
  o.connect(g).connect(dest);
  o.start(t);
  o.stop(t + 0.4);
}

/** A firework: a rising whistle, then a crack and a crackle. */
function firework(ctx: Ctx, dest: AudioNode, t: number, vel: number) {
  const w = ctx.createOscillator();
  w.type = 'sine';
  w.frequency.setValueAtTime(700, t - 0.22);
  w.frequency.exponentialRampToValueAtTime(2600, t);
  const wg = ctx.createGain();
  wg.gain.setValueAtTime(0.0001, t - 0.22);
  wg.gain.linearRampToValueAtTime(vel * 0.25, t - 0.05);
  wg.gain.linearRampToValueAtTime(0.0001, t);
  w.connect(wg).connect(dest);
  w.start(t - 0.22);
  w.stop(t + 0.02);

  const crack = ctx.createBufferSource();
  crack.buffer = noise(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1800;
  bp.Q.value = 0.6;
  const cg = ctx.createGain();
  cg.gain.setValueAtTime(vel, t);
  cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
  crack.connect(bp).connect(cg).connect(dest);
  crack.start(t);
  crack.stop(t + 0.3);
  thump(ctx, dest, t, vel * 0.55);
  for (let i = 0; i < 6; i++) shaker(ctx, dest, t + 0.08 + Math.random() * 0.35, vel * 0.5);
}

// ---------------------------------------------------------------- effects

export type SfxName = 'click' | 'pick' | 'release' | 'revealStandard' | 'revealSpecial' | 'error' | 'tree' | 'snowman' | 'crack';

export function playSfx(ctx: Ctx, dest: AudioNode, name: SfxName, t: number) {
  switch (name) {
    case 'click':
      bell(ctx, dest, t, midi('E6'), 0.08, 0.3);
      break;
    case 'pick': // caught a present: a bright up-turn and a little whoosh
      sweep(ctx, dest, t, 0.28, 500, 3200, 0.22);
      bell(ctx, dest, t + 0.03, midi('G5'), 0.15, 0.4);
      bell(ctx, dest, t + 0.11, midi('C6'), 0.3, 0.45);
      bell(ctx, dest, t + 0.19, midi('E6'), 0.4, 0.3);
      break;
    case 'release': // handed back: the same, falling away
      sweep(ctx, dest, t, 0.25, 2600, 450, 0.16);
      bell(ctx, dest, t, midi('E5'), 0.12, 0.3);
      bell(ctx, dest, t + 0.1, midi('C5'), 0.2, 0.28);
      break;
    case 'revealStandard': {
      // a rising shimmer of bells, then a soft chord
      ['C5', 'E5', 'G5', 'C6', 'E6', 'G6'].forEach((n, i) => bell(ctx, dest, t + i * 0.07, midi(n), 0.5, 0.42));
      sweep(ctx, dest, t, 0.9, 2500, 9000, 0.1, 0.8);
      pad(ctx, dest, t + 0.2, [midi('C4'), midi('E4'), midi('G4'), midi('C5')], 0.9, 0.07);
      break;
    }
    case 'revealSpecial': {
      // a short fanfare...
      thump(ctx, dest, t, 0.7);
      brass(ctx, dest, t, [midi('G3'), midi('D4'), midi('G4')], 0.22, 0.15);
      brass(ctx, dest, t + 0.24, [midi('G3'), midi('D4'), midi('G4')], 0.22, 0.15);
      brass(ctx, dest, t + 0.48, [midi('C4'), midi('E4'), midi('G4'), midi('C5')], 1.3, 0.19);
      // ...a cascade of bells up the scale...
      ['C5', 'D5', 'E5', 'G5', 'A5', 'C6', 'D6', 'E6', 'G6', 'C7'].forEach((n, i) => bell(ctx, dest, t + 0.1 + i * 0.06, midi(n), 0.6, 0.36));
      sweep(ctx, dest, t, 1.4, 1500, 10000, 0.14, 0.7);
      // ...and fireworks timed to the ones on screen (they start 0.16s after the reveal, 0.38s apart).
      for (let i = 0; i < 6; i++) firework(ctx, dest, t + 0.16 + 0.25 + i * 0.38, 0.32);
      pad(ctx, dest, t + 0.48, [midi('C3'), midi('G3'), midi('E4'), midi('C5')], 1.8, 0.09);
      break;
    }
    case 'error':
      bell(ctx, dest, t, midi('E4'), 0.15, 0.3);
      bell(ctx, dest, t + 0.13, midi('C4'), 0.25, 0.3);
      break;
    case 'tree':
      // twinkling Christmas tree ornaments + soft sleigh-bell shimmer
      ['E5', 'G5', 'B5', 'D6', 'G6'].forEach((n, i) => bell(ctx, dest, t + i * 0.045, midi(n), 0.35, 0.24));
      shaker(ctx, dest, t + 0.04, 0.14);
      shaker(ctx, dest, t + 0.16, 0.12);
      break;
    case 'snowman':
      // playful frosty hop arpeggio
      ['G5', 'C6', 'E6', 'G6'].forEach((n, i) => bell(ctx, dest, t + i * 0.055, midi(n), 0.28, 0.28));
      shaker(ctx, dest, t + 0.02, 0.12);
      break;
    case 'crack':
      thump(ctx, dest, t, 0.52);
      sweep(ctx, dest, t, 0.35, 700, 5600, 0.24, 0.9);
      ['C5', 'E5', 'G5', 'C6'].forEach((n, i) => bell(ctx, dest, t + i * 0.025, midi(n), 0.35, 0.32));
      shaker(ctx, dest, t + 0.02, 0.24);
      break;
  }
}

const TAP_SCALE = ['C5', 'D5', 'E5', 'G5', 'A5', 'C6', 'D6', 'E6', 'G6', 'A6', 'C7'];

function playTapSfx(ctx: Ctx, dest: AudioNode, t: number, progress: number) {
  const k = Math.max(0, Math.min(1, progress));
  const idx = Math.min(TAP_SCALE.length - 1, Math.round(k * (TAP_SCALE.length - 1)));
  thump(ctx, dest, t, 0.22 + k * 0.26);
  bell(ctx, dest, t + 0.005, midi(TAP_SCALE[idx]), 0.16 + k * 0.14, 0.3 + k * 0.14);
  shaker(ctx, dest, t + 0.01, 0.11 + k * 0.16);
}

/** The build-up while a present is opening: a riser, quickening ticks, then a held shimmer. */
export function startTension(ctx: Ctx, dest: AudioNode, t: number): { stop: (at: number) => void } {
  const bus = ctx.createGain();
  bus.gain.value = 1;
  bus.connect(dest);

  // rising tone with a tremolo that speeds up
  const o = ctx.createOscillator();
  o.type = 'sawtooth';
  o.frequency.setValueAtTime(110, t);
  o.frequency.exponentialRampToValueAtTime(620, t + 1.5);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(300, t);
  lp.frequency.exponentialRampToValueAtTime(2400, t + 1.5);
  const trem = ctx.createGain();
  trem.gain.value = 0.5;
  const lfo = ctx.createOscillator();
  lfo.frequency.setValueAtTime(6, t);
  lfo.frequency.linearRampToValueAtTime(22, t + 1.5);
  const lfoDepth = ctx.createGain();
  lfoDepth.gain.value = 0.4;
  lfo.connect(lfoDepth).connect(trem.gain);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.1, t + 0.4);
  g.gain.linearRampToValueAtTime(0.16, t + 1.5);
  o.connect(lp).connect(trem).connect(g).connect(bus);
  o.start(t); lfo.start(t);

  sweep(ctx, bus, t, 1.6, 400, 6000, 0.18, 0.9);
  // ticks that speed up
  let when = t, gap = 0.28;
  while (when < t + 1.6) {
    bell(ctx, bus, when, midi('A6'), 0.05, 0.18);
    shaker(ctx, bus, when, 0.18);
    when += gap; gap = Math.max(0.07, gap * 0.82);
  }
  // after the riser, keep the shimmer alive until told to stop
  const hold = ctx.createOscillator();
  hold.type = 'triangle';
  hold.frequency.value = 620;
  const hg = ctx.createGain();
  hg.gain.setValueAtTime(0.0001, t + 1.4);
  hg.gain.linearRampToValueAtTime(0.05, t + 1.7);
  const hl = ctx.createOscillator();
  hl.frequency.value = 18;
  const hd = ctx.createGain();
  hd.gain.value = 0.03;
  hl.connect(hd).connect(hg.gain);
  hold.connect(hg).connect(bus);
  hold.start(t + 1.4); hl.start(t + 1.4);

  return {
    stop(at: number) {
      bus.gain.cancelScheduledValues(at);
      bus.gain.setValueAtTime(bus.gain.value, at);
      bus.gain.linearRampToValueAtTime(0.0001, at + 0.1);
      for (const n of [o, lfo, hold, hl]) { try { n.stop(at + 0.15); } catch { /* already stopped */ } }
    },
  };
}

// ---------------------------------------------------------------- music

interface MusicEvent { t: number; kind: 'mel' | 'arp' | 'bass' | 'shk' | 'pad'; m?: number[]; dur: number; vel: number }

/** Turns a SongSpec into timed events (seconds from the start of the tune). */
export function buildEvents(song: SongSpec): { events: MusicEvent[]; duration: number } {
  const spb = 60 / song.bpm;
  const ev: MusicEvent[] = [];
  const leadVel = song.soft ? 0.26 : 0.4;
  let beat = 0;
  for (const [n, len] of song.melody) {
    if (n) ev.push({ t: beat * spb, kind: 'mel', m: [midi(n)], dur: Math.max(len * spb * 0.9, 0.18), vel: leadVel });
    beat += len;
  }
  const bars = Math.ceil(beat / song.beatsPerBar);
  for (let bar = 0; bar < bars; bar++) {
    const chord = (CHORDS[song.chords[bar % song.chords.length]] || CHORDS.C).map(midi);
    const t0 = bar * song.beatsPerBar * spb;
    ev.push({ t: t0, kind: 'bass', m: [chord[0] - 12], dur: spb * 1.8, vel: song.soft ? 0.2 : 0.3 });
    if (song.beatsPerBar === 4) ev.push({ t: t0 + 2 * spb, kind: 'bass', m: [chord[2] - 12], dur: spb * 1.6, vel: 0.18 });
    ev.push({ t: t0, kind: 'pad', m: chord, dur: song.beatsPerBar * spb, vel: song.soft ? 0.045 : 0.035 });
    for (let j = 0; j < song.beatsPerBar; j++) {
      ev.push({ t: t0 + (j + 0.5) * spb, kind: 'arp', m: [chord[(j + 1) % 3] + 12], dur: spb * 0.6, vel: song.soft ? 0.1 : 0.13 });
      if (song.shaker) ev.push({ t: t0 + (j + 0.5) * spb, kind: 'shk', dur: 0.07, vel: 0.1 });
    }
  }
  ev.sort((a, b) => a.t - b.t);
  return { events: ev, duration: bars * song.beatsPerBar * spb + 0.5 };
}

export function playMusicEvent(ctx: Ctx, dest: AudioNode, e: MusicEvent, at: number) {
  switch (e.kind) {
    case 'mel': case 'arp': bell(ctx, dest, at, e.m![0], e.dur, e.vel); break;
    case 'bass': bass(ctx, dest, at, e.m![0], e.dur, e.vel); break;
    case 'pad': pad(ctx, dest, at, e.m!, e.dur, e.vel); break;
    case 'shk': shaker(ctx, dest, at, e.vel); break;
  }
}

// ---------------------------------------------------------------- engine

/** A short stereo room, generated rather than loaded, so the bells shimmer instead of sounding dry. */
function makeReverb(ctx: Ctx): ConvolverNode {
  const len = Math.floor(ctx.sampleRate * 1.7);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.8);
  }
  const conv = ctx.createConvolver();
  conv.buffer = buf;
  return conv;
}

/** master -> gentle compressor -> speakers; music and effects buses each with a reverb send. */
export function buildGraph(ctx: Ctx) {
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 4;
  comp.connect(ctx.destination);
  const master = ctx.createGain();
  master.gain.value = 0.9;
  master.connect(comp);
  const reverb = makeReverb(ctx);
  const wet = ctx.createGain();
  wet.gain.value = 0.5;
  reverb.connect(wet).connect(master);
  const bus = (level: number, send: number) => {
    const g = ctx.createGain();
    g.gain.value = level;
    g.connect(master);
    const s = ctx.createGain();
    s.gain.value = send;
    g.connect(s).connect(reverb);
    return g;
  };
  return { master, music: bus(0.5, 0.35), sfx: bus(0.8, 0.3) };
}

export class GameAudio {
  private ctx: AudioContext | null = null;
  private graph: ReturnType<typeof buildGraph> | null = null;
  private songs: { events: MusicEvent[]; duration: number }[];
  private musicOn = true;
  private sfxOn = true;
  private unlocked = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private songIdx = 0;
  private songStart = 0;
  private cursor = 0;
  private tension: { stop: (at: number) => void } | null = null;
  private destroyed = false;

  constructor(songs: SongSpec[] = []) {
    this.songs = songs.map(buildEvents);
  }

  static supported(): boolean {
    return typeof window !== 'undefined' && !!(window.AudioContext || (window as any).webkitAudioContext);
  }

  /** Must be called from a tap. Safe to call repeatedly. */
  async unlock() {
    if (this.destroyed || !GameAudio.supported()) return;
    // Already running: do nothing, so a tap cannot restart the music's fade (or undo a duck).
    if (this.unlocked && this.ctx?.state === 'running') return;
    if (!this.ctx) {
      try {
        // iOS Safari 17+: treat this as media playback so the ringer switch does not silence it.
        const session = (navigator as any).audioSession;
        if (session) session.type = 'playback';
      } catch { /* not supported */ }
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      this.ctx = new AC();
      this.graph = buildGraph(this.ctx);
      document.addEventListener('visibilitychange', this.onVisibility);
    }
    if (this.ctx.state === 'suspended') { try { await this.ctx.resume(); } catch { /* needs another tap */ } }
    this.unlocked = true;
    this.applyMusic();
  }

  setMusic(on: boolean) { this.musicOn = on; this.applyMusic(); }
  setSfx(on: boolean) { this.sfxOn = on; if (!on) this.tensionStop(); }

  private applyMusic() {
    if (!this.ctx || !this.graph || !this.unlocked) return;
    const t = this.ctx.currentTime;
    const g = this.graph.music.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    // Fade rather than cut, in and out.
    g.linearRampToValueAtTime(this.musicOn ? 0.5 : 0.0001, t + (this.musicOn ? 2 : 0.4));
    if (this.musicOn && !this.timer && this.songs.length) this.startLoop();
  }

  private startLoop() {
    if (!this.ctx) return;
    this.songStart = this.ctx.currentTime + 0.3;
    this.cursor = 0;
    this.timer = setInterval(() => this.pump(), 250);
    this.pump();
  }

  /** Schedules whatever falls in the next ~1.5 s, rolling on to the next tune when one ends. */
  private pump() {
    if (!this.ctx || !this.graph || this.ctx.state !== 'running') return;
    const horizon = this.ctx.currentTime + 1.5;
    for (let guard = 0; guard < 400; guard++) {
      const song = this.songs[this.songIdx];
      const e = song.events[this.cursor];
      if (!e) {
        this.songStart += song.duration + 0.8;
        this.songIdx = (this.songIdx + 1) % this.songs.length;
        this.cursor = 0;
        continue;
      }
      const at = this.songStart + e.t;
      if (at > horizon) break;
      if (at >= this.ctx.currentTime - 0.05) playMusicEvent(this.ctx, this.graph.music, e, Math.max(at, this.ctx.currentTime));
      this.cursor++;
    }
  }

  private onVisibility = () => {
    if (!this.ctx) return;
    // A hidden tab should be silent, and pick up from "now" when it returns rather than race to catch up.
    if (document.hidden) this.ctx.suspend().catch(() => {});
    else this.ctx.resume().then(() => {
      if (this.ctx && this.timer) { this.songStart = this.ctx.currentTime + 0.2; this.cursor = 0; }
    }).catch(() => {});
  };

  private sfx(name: SfxName) {
    if (!this.ctx || !this.graph || !this.unlocked || !this.sfxOn || this.ctx.state !== 'running') return;
    playSfx(this.ctx, this.graph.sfx, name, this.ctx.currentTime + 0.01);
  }

  click() { this.sfx('click'); }
  pick() { this.sfx('pick'); }
  release() { this.sfx('release'); }
  error() { this.sfx('error'); }
  tree() { this.sfx('tree'); }
  snowman() { this.sfx('snowman'); }
  crack() { this.sfx('crack'); }

  tap(progress: number) {
    if (!this.ctx || !this.graph || !this.unlocked || !this.sfxOn || this.ctx.state !== 'running') return;
    playTapSfx(this.ctx, this.graph.sfx, this.ctx.currentTime + 0.005, progress);
  }

  tensionStart() {
    if (!this.ctx || !this.graph || !this.unlocked || !this.sfxOn || this.ctx.state !== 'running') return;
    this.tensionStop();
    this.tension = startTension(this.ctx, this.graph.sfx, this.ctx.currentTime + 0.01);
    this.duck(0.25, 0.3);
  }

  tensionStop() {
    if (this.tension && this.ctx) this.tension.stop(this.ctx.currentTime);
    this.tension = null;
  }

  reveal(tier: 'STANDARD' | 'SPECIAL') {
    this.tensionStop();
    this.sfx(tier === 'SPECIAL' ? 'revealSpecial' : 'revealStandard');
    // Let the moment be heard: the music dips under it, then comes back.
    this.duck(0.3, 0.15);
    window.setTimeout(() => this.duck(1, 1.5), tier === 'SPECIAL' ? 3200 : 2000);
  }

  /** Scale the music to `level` of its normal volume over `seconds`. */
  duck(level: number, seconds: number) {
    if (!this.ctx || !this.graph || !this.musicOn) return;
    const t = this.ctx.currentTime;
    const g = this.graph.music.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(0.5 * level, t + seconds);
  }

  destroy() {
    this.destroyed = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.tensionStop();
    this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.graph = null;
  }
}
