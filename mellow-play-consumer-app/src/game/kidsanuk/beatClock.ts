/**
 * BeatClock: turns "where the music is right now" into "which beat, how far into it".
 *
 * It is deliberately pure: it holds no timers and no audio. It is handed a song time (seconds on the
 * music's own timeline, taken from the audio clock) and answers with arithmetic. Because nothing is
 * counted up frame by frame, nothing can drift: after a stalled frame, a hidden tab or a seek, the very
 * next answer is exactly right.
 *
 *   beat = (songTime - offsetSec - latency) / (60 / bpm)
 *
 * BeatEmitter sits on top and turns those answers into events (beat, halfBeat, bar, section), firing each
 * boundary exactly once, in order, and staying quiet (rather than flooding) when time jumps.
 */

export interface Section { name: string; startSec: number }

export interface BeatMap {
  bpm: number;
  /** Song time of a bar's first beat (the "1"). */
  offsetSec: number;
  beatsPerBar: number;
  durationSec: number;
  /** Delay between the audio clock and what the person hears/sees (Bluetooth, TV). Positive = visuals later. */
  latencyMs?: number;
  sections: Section[];
}

export interface BeatPosition {
  /** The song time this answer is for (after latency compensation). */
  time: number;
  /** Continuous beats since the first "1"; negative before it. */
  beat: number;
  beatIndex: number;
  /** 0..1 through the current beat. */
  phase: number;
  beatInBar: number;
  bar: number;
  /** Index of the half-beat (2 per beat). Odd = the "and". */
  halfIndex: number;
  /** Index into sections, or -1 before the first one. */
  section: number;
}

// Floating point: a time computed as exactly a beat boundary can land a hair below it.
const EPS = 1e-9;

export class BeatClock {
  map: BeatMap;
  // (plain field, not a constructor parameter property: Node's built-in TypeScript mode, used by the tests, rejects that shorthand)
  constructor(map: BeatMap) { this.map = map; }

  setMap(map: BeatMap) { this.map = map; }

  get period() { return 60 / this.map.bpm; }
  get latencySec() { return (this.map.latencyMs ?? 0) / 1000; }

  /** Song time at which beat `i` (0 = the first "1") sounds, before latency compensation. */
  timeOfBeat(i: number) { return this.map.offsetSec + i * this.period; }

  position(songTime: number): BeatPosition {
    const { map } = this;
    const t = songTime - this.latencySec;
    const beat = (t - map.offsetSec) / this.period;
    const beatIndex = Math.floor(beat + EPS);
    const b = map.beatsPerBar;
    let section = -1;
    for (let i = 0; i < map.sections.length; i++) if (t + EPS >= map.sections[i].startSec) section = i;
    return {
      time: t,
      beat,
      beatIndex,
      phase: Math.min(1, Math.max(0, beat - beatIndex)),
      beatInBar: ((beatIndex % b) + b) % b,
      bar: Math.floor(beatIndex / b),
      halfIndex: Math.floor(beat * 2 + EPS),
      section,
    };
  }
}

export type BeatEvent =
  | { type: 'beat'; index: number; beatInBar: number; bar: number; time: number; lateBy: number }
  | { type: 'halfBeat'; index: number; time: number; lateBy: number }
  | { type: 'bar'; bar: number; time: number; lateBy: number }
  | { type: 'section'; index: number; name: string; time: number; lateBy: number }
  | { type: 'seek'; to: number };

export type BeatListener = (e: BeatEvent) => void;

/**
 * Turns successive song times into events. Call update() once per animation frame.
 *
 * Normal frames (even a slow one) fire every boundary crossed, oldest first, each with `lateBy`: how long
 * ago it actually fell. A jump (a seek, a backgrounded tab, the music restarting) is not played back
 * through the missed beats: it fires one 'seek' and re-anchors silently.
 */
export class BeatEmitter {
  private last: BeatPosition | null = null;
  private lastRawTime = NaN;
  private listeners = new Set<BeatListener>();
  /** A step bigger than this (or any step backwards) counts as a jump. */
  jumpThresholdSec = 1.0;

  private clock: BeatClock;
  constructor(clock: BeatClock) { this.clock = clock; }

  on(l: BeatListener) { this.listeners.add(l); return () => this.listeners.delete(l); }
  private emit(e: BeatEvent) { this.listeners.forEach((l) => l(e)); }

  /** Forget the last position (e.g. after loading a new beat map) without firing anything. */
  reset() { this.last = null; this.lastRawTime = NaN; }

  update(songTime: number) {
    const pos = this.clock.position(songTime);
    const prev = this.last;
    const step = songTime - this.lastRawTime;
    this.last = pos;
    this.lastRawTime = songTime;
    if (!prev) return; // first sample: nothing has "happened" yet
    if (step < 0 || step > this.jumpThresholdSec) { this.emit({ type: 'seek', to: songTime }); return; }

    const { map } = this.clock;
    const b = map.beatsPerBar;
    // Section changes first, so a listener sees the new section before that beat's effects.
    for (let s = prev.section + 1; s <= pos.section; s++) {
      const at = map.sections[s].startSec;
      this.emit({ type: 'section', index: s, name: map.sections[s].name, time: at, lateBy: pos.time - at });
    }
    // Walk the half-beats crossed: even = on a beat, odd = the "and".
    for (let h = prev.halfIndex + 1; h <= pos.halfIndex; h++) {
      const at = map.offsetSec + (h / 2) * this.clock.period;
      if (h % 2 === 0) {
        const index = h / 2;
        const bar = Math.floor(index / b);
        const beatInBar = ((index % b) + b) % b;
        if (beatInBar === 0) this.emit({ type: 'bar', bar, time: at, lateBy: pos.time - at });
        this.emit({ type: 'beat', index, beatInBar, bar, time: at, lateBy: pos.time - at });
      } else {
        this.emit({ type: 'halfBeat', index: h, time: at, lateBy: pos.time - at });
      }
    }
  }
}
