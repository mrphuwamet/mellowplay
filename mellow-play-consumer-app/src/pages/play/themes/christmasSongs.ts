import type { SongSpec } from './types';

/**
 * The background music. Every tune here is traditional and long out of copyright
 * ("Jingle Bells" 1857, "We Wish You a Merry Christmas" a much older English carol), and the
 * third is composed in code, so nothing is sampled from a recording and nothing needs a licence.
 * They are played by the synth in audio.ts, which is why this is data and not audio files.
 */

// Jingle Bells, chorus (4/4, key of C), one octave up so the bells sit comfortably.
const JINGLE: SongSpec = {
  name: 'Jingle Bells',
  bpm: 132,
  beatsPerBar: 4,
  shaker: true,
  chords: ['C', 'C', 'C', 'C', 'F', 'C', 'G', 'G', 'C', 'C', 'C', 'C', 'F', 'C', 'G', 'C'],
  melody: [
    // Jingle bells, jingle bells, jingle all the way
    ['E5', 1], ['E5', 1], ['E5', 2],
    ['E5', 1], ['E5', 1], ['E5', 2],
    ['E5', 1], ['G5', 1], ['C5', 1.5], ['D5', 0.5],
    ['E5', 4],
    // Oh what fun it is to ride in a one-horse open sleigh
    ['F5', 1], ['F5', 1], ['F5', 1.5], ['F5', 0.5],
    ['F5', 1], ['E5', 1], ['E5', 1], ['E5', 0.5], ['E5', 0.5],
    ['E5', 1], ['D5', 1], ['D5', 1], ['E5', 1],
    ['D5', 2], ['G5', 2],
    // Jingle bells, jingle bells, jingle all the way
    ['E5', 1], ['E5', 1], ['E5', 2],
    ['E5', 1], ['E5', 1], ['E5', 2],
    ['E5', 1], ['G5', 1], ['C5', 1.5], ['D5', 0.5],
    ['E5', 4],
    // Oh what fun it is to ride in a one-horse open sleigh
    ['F5', 1], ['F5', 1], ['F5', 1.5], ['F5', 0.5],
    ['F5', 1], ['E5', 1], ['E5', 1], ['E5', 0.5], ['E5', 0.5],
    ['G5', 1], ['G5', 1], ['F5', 1], ['D5', 1],
    ['C5', 4],
  ],
};

// We Wish You a Merry Christmas (3/4, key of C). The first bar is the pick-up.
const WE_WISH: SongSpec = {
  name: 'We Wish You a Merry Christmas',
  bpm: 126,
  beatsPerBar: 3,
  shaker: true,
  chords: ['C', 'C', 'F', 'G', 'G', 'C', 'F', 'G', 'C'],
  melody: [
    [null, 2], ['G4', 1],
    ['C5', 1], ['C5', 0.5], ['D5', 0.5], ['C5', 0.5], ['B4', 0.5],
    ['A4', 1], ['A4', 1], ['A4', 1],
    ['D5', 1], ['D5', 0.5], ['E5', 0.5], ['D5', 0.5], ['C5', 0.5],
    ['B4', 1], ['G4', 1], ['G4', 1],
    ['E5', 1], ['E5', 0.5], ['F5', 0.5], ['E5', 0.5], ['D5', 0.5],
    ['C5', 1], ['A4', 1], ['G4', 0.5], ['G4', 0.5],
    ['A4', 1], ['D5', 1], ['B4', 1],
    ['C5', 3],
  ],
};

// A tiny deterministic generator so the third tune is the same every time (and testable).
function rng(seed: number) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// "Snowfall": an original, gentle loop of falling chimes over C – Am – F – G.
function snowfall(): SongSpec {
  const rand = rng(1225);
  const chords = ['C', 'Am', 'F', 'G', 'C', 'Am', 'F', 'G'];
  // chord tones (and the colour notes around them) the chimes may land on
  const tones: Record<string, string[]> = {
    C: ['C5', 'E5', 'G5', 'C6', 'D5'],
    Am: ['A4', 'C5', 'E5', 'A5', 'G5'],
    F: ['F5', 'A5', 'C5', 'C6', 'G5'],
    G: ['G4', 'B4', 'D5', 'G5', 'A5'],
  };
  const melody: [string | null, number][] = [];
  let prev = -1;
  for (const c of chords) {
    for (let i = 0; i < 8; i++) {
      if (rand() < 0.28) { melody.push([null, 0.5]); continue; }
      let k = Math.floor(rand() * tones[c].length);
      if (k === prev) k = (k + 1) % tones[c].length; // never the same chime twice running
      prev = k;
      melody.push([tones[c][k], 0.5]);
    }
  }
  return { name: 'Snowfall', bpm: 84, beatsPerBar: 4, chords, melody, soft: true };
}

export const christmasSongs: SongSpec[] = [JINGLE, WE_WISH, snowfall()];
