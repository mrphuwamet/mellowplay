/**
 * The content model of the game: a SET (an episode, e.g. "EP.5 สีไฟยามค่ำคืน") holds CHALLENGES (the
 * 10 slides), and a challenge is a small grid of colours read left to right, row by row, one cell per beat.
 *
 * Why this shape: the show's slides are 2 rows x 4 cells. A row is one bar (4 beats), cells may repeat
 * colours (yellow, yellow, red, red), and the challenges follow one another through the song: with 10
 * challenges of 8 beats the whole set is 80 beats, which fills the 66-second track. So a set's challenges
 * are laid out end to end on the beat grid, and "choosing a challenge" means jumping the music to its start.
 */

export interface Challenge {
  id: string;
  title: string;
  rows: number;
  cols: number;
  /** Row-major hex colours, length rows * cols. */
  cells: string[];
  /** 1 easy, 2 medium, 3 hard: set when the challenge was generated, cleared when someone edits the colours by hand. */
  level?: 1 | 2 | 3;
}

export interface ChallengeSet {
  id: string;
  /** Short label, e.g. "EP.5". */
  episode: string;
  /** e.g. "สีไฟยามค่ำคืน". */
  title: string;
  /** Beat (counted from the beat map's first "1") at which challenge 1 begins. */
  startBeat: number;
  /** Beats of rest between one challenge and the next (default 4 = one row). During the rest nothing is lit. */
  gapBeats?: number;
  /** During the rest, already show the NEXT challenge (with 1-2-3-4 counting in) rather than holding the one just played. Default true. */
  gapShowsNext?: boolean;
  challenges: Challenge[];
  /** Colours added by the team on top of the show's ten (any shade). Usable for painting and for the generator. */
  customColors?: string[];
  /** The colours the auto-generator draws from for this set (remembered so a later re-roll uses the same ones). */
  autoColors?: string[];
  /** A data: URL for a custom "hooray" picture shown at the end. Empty = the built-in graphic. */
  celebrationImage?: string;
}

export interface PaletteColor { name: string; hex: string }

/** The colours the show uses on its slides. */
export const PALETTE: PaletteColor[] = [
  { name: 'แดง', hex: '#F23B3B' },
  { name: 'ส้ม', hex: '#FF7D1F' },
  { name: 'เหลือง', hex: '#FFD21F' },
  { name: 'เขียว', hex: '#6AD14B' },
  { name: 'ฟ้า', hex: '#31B2F5' },
  { name: 'ฟ้าอ่อน', hex: '#7CCBFA' },
  { name: 'ม่วง', hex: '#9444D9' },
  { name: 'น้ำตาล', hex: '#7A3411' },
  { name: 'ดำ', hex: '#111111' },
  { name: 'ขาว', hex: '#FFFFFF' },
];

export const MAX_CUSTOM_COLORS = 24;

export const MIN_ROWS = 1, MAX_ROWS = 4, MIN_COLS = 2, MAX_COLS = 8;

let counter = 0;
export const uid = (p = 'id') => `${p}_${Date.now().toString(36)}${(counter++).toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;

export function blankChallenge(title = '', rows = 2, cols = 4, color = '#FFFFFF'): Challenge {
  return { id: uid('ch'), title, rows, cols, cells: Array(rows * cols).fill(color) };
}

/** Resizes the grid, keeping the cells that still fit and filling new ones with `fill`. */
export function resizeChallenge(c: Challenge, rows: number, cols: number, fill = '#FFFFFF'): Challenge {
  rows = Math.max(MIN_ROWS, Math.min(MAX_ROWS, rows));
  cols = Math.max(MIN_COLS, Math.min(MAX_COLS, cols));
  const cells: string[] = [];
  for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) cells.push(r < c.rows && k < c.cols ? c.cells[r * c.cols + k] : fill);
  // (a resized grid is no longer the generated pattern, so its level is dropped)
  return { ...c, rows, cols, cells, level: undefined };
}

/**
 * Fills a grid the way the show's slides read: colours come in pairs (two beats each), and neighbouring
 * pairs always differ so the pattern stays readable. `rand` is injectable so tests are repeatable.
 */
export function randomPairs(rows: number, cols: number, rand: () => number = Math.random, colors = PALETTE.map((p) => p.hex)): string[] {
  const out: string[] = [];
  let last = '';
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < cols; k += 2) {
      let c = colors[Math.floor(rand() * colors.length)];
      for (let guard = 0; c === last && guard < 20; guard++) c = colors[Math.floor(rand() * colors.length)];
      last = c;
      out.push(c);
      if (k + 1 < cols) out.push(c);
    }
  }
  return out;
}

export const DEFAULT_GAP_BEATS = 8;
export const MAX_GAP_BEATS = 16;
/** Rest beats between challenges for this set. */
export const gapOf = (s: ChallengeSet) => Math.max(0, Math.min(MAX_GAP_BEATS, Math.floor(s.gapBeats ?? DEFAULT_GAP_BEATS)));

export interface Timeline {
  /** Beat (relative to the set's start) at which each challenge begins. */
  starts: number[];
  /** Beat at which each challenge's last cell is over (its rest, if any, follows). */
  ends: number[];
  gap: number;
  /** Beats from the start to the end of the LAST challenge's cells. There is no rest after the last one: the ending follows at once. */
  total: number;
}

export function timeline(set: ChallengeSet): Timeline {
  const starts: number[] = [], ends: number[] = [];
  const gap = gapOf(set);
  let acc = 0;
  for (const c of set.challenges) { starts.push(acc); ends.push(acc + c.rows * c.cols); acc += c.rows * c.cols + gap; }
  return { starts, ends, gap, total: ends.length ? ends[ends.length - 1] : 0 };
}

export type Where =
  | { state: 'intro'; challenge: 0; cell: -1 }
  | { state: 'play'; challenge: number; cell: number }
  /** The rest after `challenge`; `next` is the one about to start; `restIndex` counts the rest beats from 0. */
  | { state: 'rest'; challenge: number; next: number; cell: -1; restIndex: number }
  | { state: 'end'; challenge: number; cell: -1 };

/** Which challenge and cell the music is on, given the beat counted from the beat map's first "1". */
export function locate(set: ChallengeSet, tl: Timeline, beatIndex: number): Where {
  const rel = beatIndex - set.startBeat;
  const n = set.challenges.length;
  if (n === 0 || rel < 0) return { state: 'intro', challenge: 0, cell: -1 };
  if (rel >= tl.total) return { state: 'end', challenge: Math.max(0, n - 1), cell: -1 };
  let lo = 0, hi = n - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (tl.starts[mid] <= rel) lo = mid; else hi = mid - 1; }
  if (rel >= tl.ends[lo]) return { state: 'rest', challenge: lo, next: Math.min(n - 1, lo + 1), cell: -1, restIndex: rel - tl.ends[lo] };
  return { state: 'play', challenge: lo, cell: rel - tl.starts[lo] };
}

/** Beat (from the first "1") where challenge `i` starts. */
export const challengeStartBeat = (set: ChallengeSet, tl: Timeline, i: number) => set.startBeat + (tl.starts[i] ?? 0);

/** How many whole beats fit in the song after the beat map's first "1". */
export const beatsInSong = (durationSec: number, offsetSec: number, bpm: number) => Math.max(0, Math.floor(((durationSec - offsetSec) * bpm) / 60));

export function validateSet(s: unknown): s is ChallengeSet {
  const x = s as ChallengeSet;
  return !!x && typeof x.id === 'string' && Array.isArray(x.challenges)
    && (x.gapBeats === undefined || (Number.isInteger(x.gapBeats) && x.gapBeats >= 0 && x.gapBeats <= MAX_GAP_BEATS))
    && (x.customColors === undefined || (Array.isArray(x.customColors) && x.customColors.length <= MAX_CUSTOM_COLORS && x.customColors.every((h) => /^#[0-9a-f]{6}$/i.test(h))))
    && (x.autoColors === undefined || (Array.isArray(x.autoColors) && x.autoColors.every((h) => /^#[0-9a-f]{6}$/i.test(h))))
    && x.challenges.every((c) => c && typeof c.id === 'string' && (c.level === undefined || c.level === 1 || c.level === 2 || c.level === 3) && Number.isInteger(c.rows) && Number.isInteger(c.cols)
      && c.rows >= MIN_ROWS && c.rows <= MAX_ROWS && c.cols >= MIN_COLS && c.cols <= MAX_COLS
      && Array.isArray(c.cells) && c.cells.length === c.rows * c.cols && c.cells.every((h) => /^#[0-9a-f]{6}$/i.test(h)));
}
