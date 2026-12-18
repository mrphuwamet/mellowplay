import type { BeatMap } from './beatClock';

export type SlotShape = 'circle' | 'star' | 'square' | 'triangle' | 'diamond' | 'heart' | 'hexagon' | 'cross';

/** One coloured cell of a challenge. Colour, label and emoji are free; the shape is a second cue that does not depend on colour. */
export interface Slot {
  color: string;
  label: string;
  emoji: string;
  shape: SlotShape;
}

export const SHAPES: SlotShape[] = ['circle', 'star', 'square', 'triangle', 'diamond', 'heart', 'hexagon', 'cross'];

/**
 * Default beat map for Kidsanuk_1234.wav, MEASURED from the file (onset analysis of the real audio):
 *   - 78.26 BPM and a 66.400 s duration agree with the brief; the tempo does not drift over the whole song
 *     (the first and last quarters line up within 6 ms).
 *   - the first beat falls at ~0.724 s (the brief's 0.21 s scores worse than a random phase on this file).
 *   - which of the four beats is the bar's "1" cannot be decided from the audio alone (kick lands on 1 and 3),
 *     so it must be confirmed by ear with the metronome; the Calibrate tool exists for that.
 * Section start times are the brief's rough guesses, to be set by the team.
 */
export const DEFAULT_BEATMAP: BeatMap = {
  bpm: 78.26,
  offsetSec: 0.724,
  beatsPerBar: 4,
  durationSec: 66.4,
  latencyMs: 0,
  sections: [
    { name: 'ท่อน 1', startSec: 0 },
    { name: 'ท่อน 2', startSec: 24.6 },
    { name: 'ท่อน 3', startSec: 43.0 },
    { name: 'Outro', startSec: 60.8 },
  ],
};

/** Bright, well-separated colours (also distinguishable by shape for colour-blind children). */
export const DEFAULT_SLOTS: Slot[] = [
  { color: '#FF5A5F', label: '', emoji: '', shape: 'circle' },
  { color: '#FFD166', label: '', emoji: '', shape: 'star' },
  { color: '#06D6A0', label: '', emoji: '', shape: 'square' },
  { color: '#118AB2', label: '', emoji: '', shape: 'triangle' },
];

/** Black or white text, whichever reads better on `hex` (WCAG relative luminance). */
export function readableOn(hex: string): '#111827' | '#ffffff' {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return '#ffffff';
  const n = parseInt(m[1], 16);
  const lin = (c: number) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  // contrast with white = 1.05 / (L + 0.05); with near-black = (L + 0.05) / 0.07
  return 1.05 / (L + 0.05) >= (L + 0.05) / 0.07 ? '#ffffff' : '#111827';
}
