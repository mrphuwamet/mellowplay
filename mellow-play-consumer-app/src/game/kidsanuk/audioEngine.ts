import type { BeatMap } from './beatClock';

/**
 * AudioEngine: loads the song into memory, plays it through Web Audio, and answers "where is the music
 * right now, as the person hears it".
 *
 * Why a decoded AudioBuffer and not an <audio> tag: a buffer starts on a sample-exact time and its
 * position is computed from the audio clock, so beats stay locked to the sound. An <audio> element's
 * currentTime is coarse and varies by browser.
 *
 * Browsers will not make sound until the person has touched the page. The context is created (suspended)
 * up front so the song can be fetched and decoded while the "tap to start" screen is showing; play() is
 * what resumes it, and must be called from that tap.
 */

export type LoadProgress = (fraction: number, phase: 'download' | 'decode') => void;

const AC: typeof AudioContext | undefined = typeof window !== 'undefined'
  ? (window.AudioContext || (window as any).webkitAudioContext) : undefined;

export class AudioEngine {
  static supported() { return !!AC; }

  readonly ctx: AudioContext;
  private master: GainNode;
  private metroGain: GainNode;
  buffer: AudioBuffer | null = null;

  private source: AudioBufferSourceNode | null = null;
  private startCtx = 0;
  private startSong = 0;
  private pausedAt = 0;
  playing = false;
  private endedListeners = new Set<() => void>();

  // metronome (used to check the beat grid by ear)
  private metroOn = false;
  private metroTimer: ReturnType<typeof setInterval> | null = null;
  private metroNext = 0;
  private metroMap: (() => BeatMap) | null = null;
  metroSubdivide = false;

  constructor() {
    if (!AC) throw new Error('Web Audio is not supported here');
    this.ctx = new AC({ latencyHint: 'interactive' });
    this.master = this.ctx.createGain();
    this.master.connect(this.ctx.destination);
    this.metroGain = this.ctx.createGain();
    this.metroGain.gain.value = 0.5;
    this.metroGain.connect(this.ctx.destination);
  }

  get duration() { return this.buffer?.duration ?? 0; }

  /** Downloads with progress, then decodes. Resolves when the song is ready to play instantly. */
  async load(url: string, onProgress?: LoadProgress): Promise<AudioBuffer> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`song download failed (${res.status})`);
    const total = Number(res.headers.get('content-length')) || 0;
    let bytes: Uint8Array;
    if (res.body && total) {
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let got = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value); got += value.length;
        onProgress?.(Math.min(1, got / total), 'download');
      }
      bytes = new Uint8Array(got);
      let o = 0; for (const c of chunks) { bytes.set(c, o); o += c.length; }
    } else {
      bytes = new Uint8Array(await res.arrayBuffer());
    }
    onProgress?.(1, 'download');
    onProgress?.(0, 'decode');
    // Safari older than 14.1 only has the callback form of decodeAudioData.
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    this.buffer = await new Promise<AudioBuffer>((resolve, reject) => {
      const p = this.ctx.decodeAudioData(ab, resolve, reject);
      if (p && typeof (p as Promise<AudioBuffer>).then === 'function') (p as Promise<AudioBuffer>).then(resolve, reject);
    });
    onProgress?.(1, 'decode');
    return this.buffer;
  }

  setVolume(v: number) { this.master.gain.value = Math.max(0, Math.min(1, v)); }

  // ---- transport ---------------------------------------------------------------

  /** Position in the song of the sample the audio thread is producing (before any output delay). */
  songTime(): number {
    if (!this.playing) return this.pausedAt;
    return Math.min(this.duration, this.startSong + Math.max(0, this.ctx.currentTime - this.startCtx));
  }

  /**
   * Position of the sound the person is hearing right now. The audio thread works a little ahead of the
   * speakers (buffering, Bluetooth, TV processing); where the browser can say how far, we subtract it,
   * otherwise the effects would land early.
   */
  heardTime(): number {
    if (!this.playing) return this.pausedAt;
    const lat = this.latencySec();
    return Math.min(this.duration, this.startSong + Math.max(0, this.ctx.currentTime - lat - this.startCtx));
  }

  /** The browser's own estimate of how far ahead of the speakers the audio clock runs (seconds). */
  latencySec(): number {
    const c = this.ctx as AudioContext & { outputLatency?: number; getOutputTimestamp?: () => { contextTime?: number; performanceTime?: number } };
    let lat = 0;
    try {
      const ts = c.getOutputTimestamp?.();
      if (ts && ts.contextTime && ts.performanceTime) {
        // contextTime is what the output is playing at performanceTime; extrapolate to now.
        const atOutput = ts.contextTime + (performance.now() - ts.performanceTime) / 1000;
        lat = c.currentTime - atOutput;
      } else lat = (c.outputLatency ?? 0) + (c.baseLatency ?? 0);
    } catch { lat = 0; }
    // Ignore nonsense (negative, or more than a second): some browsers report 0 or garbage at first.
    return lat > 0 && lat < 1 ? lat : 0;
  }

  async play(from = this.pausedAt) {
    if (!this.buffer) throw new Error('song not loaded');
    await this.ctx.resume();
    this.stopSource();
    const start = Math.max(0, Math.min(from, Math.max(0, this.duration - 0.01)));
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffer;
    src.connect(this.master);
    // Start a hair in the future: scheduled on a sample boundary it is exact; "now" would be late by however long this call took.
    this.startCtx = this.ctx.currentTime + 0.05;
    this.startSong = start;
    src.start(this.startCtx, start);
    src.onended = () => {
      if (this.source !== src) return; // replaced by a seek/pause, not the natural end
      this.playing = false;
      this.pausedAt = this.duration;
      this.stopMetronomeTimer();
      this.endedListeners.forEach((l) => l());
    };
    this.source = src;
    this.playing = true;
    this.resetMetronome(start);
  }

  pause() {
    if (!this.playing) return;
    this.pausedAt = this.songTime();
    this.playing = false;
    this.stopSource();
    this.stopMetronomeTimer();
  }

  async seek(sec: number) {
    const to = Math.max(0, Math.min(sec, this.duration));
    if (this.playing) await this.play(to); else this.pausedAt = to;
  }

  onEnded(l: () => void) { this.endedListeners.add(l); return () => this.endedListeners.delete(l); }

  private stopSource() {
    const s = this.source;
    this.source = null; // clear first so its onended is recognised as "replaced"
    if (s) { try { s.stop(); } catch { /* already stopped */ } try { s.disconnect(); } catch { /* ok */ } }
  }

  // ---- metronome -----------------------------------------------------------------

  setMetronome(on: boolean, getMap: () => BeatMap) {
    this.metroOn = on;
    this.metroMap = getMap;
    if (!on) { this.stopMetronomeTimer(); return; }
    if (this.playing) this.resetMetronome(this.songTime());
  }
  setMetronomeVolume(v: number) { this.metroGain.gain.value = Math.max(0, Math.min(1, v)); }

  /** Called when the grid is edited while it is sounding, so the clicks follow immediately. */
  refreshMetronome() { if (this.metroOn && this.playing) this.resetMetronome(this.songTime()); }

  private resetMetronome(fromSong: number) {
    this.stopMetronomeTimer();
    if (!this.metroOn || !this.metroMap) return;
    const m = this.metroMap();
    const step = m.bpm > 0 ? 60 / m.bpm / (this.metroSubdivide ? 2 : 1) : 1;
    this.metroNext = Math.ceil((fromSong - m.offsetSec) / step - 1e-9);
    // A short look-ahead (not one timer per click): clicks are placed on the audio clock itself.
    this.metroTimer = setInterval(() => this.pumpMetronome(), 25);
    this.pumpMetronome();
  }

  private pumpMetronome() {
    if (!this.metroOn || !this.metroMap || !this.playing) return;
    const m = this.metroMap();
    const sub = this.metroSubdivide ? 2 : 1;
    const step = 60 / m.bpm / sub;
    const horizon = this.ctx.currentTime + 0.15;
    for (let guard = 0; guard < 16; guard++) {
      const songAt = m.offsetSec + this.metroNext * step;
      const at = this.startCtx + (songAt - this.startSong);
      if (at > horizon) break;
      if (at >= this.ctx.currentTime - 0.02) {
        const isBeat = this.metroNext % sub === 0;
        const beatIdx = Math.floor(this.metroNext / sub);
        const downbeat = isBeat && ((beatIdx % m.beatsPerBar) + m.beatsPerBar) % m.beatsPerBar === 0;
        this.click(Math.max(at, this.ctx.currentTime), downbeat ? 'bar' : isBeat ? 'beat' : 'half');
      }
      this.metroNext++;
    }
  }

  private click(at: number, kind: 'bar' | 'beat' | 'half') {
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'square';
    o.frequency.value = kind === 'bar' ? 2200 : kind === 'beat' ? 1500 : 1000;
    const peak = kind === 'bar' ? 0.9 : kind === 'beat' ? 0.6 : 0.3;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(peak, at + 0.001);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.045);
    o.connect(g).connect(this.metroGain);
    o.start(at);
    o.stop(at + 0.06);
  }

  private stopMetronomeTimer() { if (this.metroTimer) clearInterval(this.metroTimer); this.metroTimer = null; }

  destroy() {
    this.stopSource();
    this.stopMetronomeTimer();
    this.endedListeners.clear();
    this.ctx.close().catch(() => {});
  }
}
