import { blankChallenge } from './model.ts';
import type { Challenge } from './model.ts';

/**
 * Automatic challenge generator: give it the colours to use, which difficulty levels are allowed and how they are arranged, and it
 * fills the set.
 *
 * Difficulty is about what the child has to do on the beat, so it is built from RUNS (how many beats a colour stays):
 *   level 1 (easy)   every colour lasts 2 beats      red red yellow yellow     - the pattern changes every other beat
 *   level 2 (medium) a mix of 2-beat and 1-beat runs  red red yellow white      - some changes come quickly
 *   level 3 (hard)   the colour changes every beat    red yellow white yellow   - no resting
 * Neighbouring runs always differ (also across the end of one row and the start of the next), so a run is never
 * accidentally longer than it was meant to be, and the level is exactly what was asked for.
 */

export type Level = 1 | 2 | 3;
export const LEVEL_NAMES: Record<Level, string> = { 1: 'ง่าย', 2: 'กลาง', 3: 'ยาก' };
export const ALL_LEVELS: Level[] = [1, 2, 3];

/** How the allowed levels are laid out across the set. */
export type Arrangement =
  | 'alternate' // take the allowed levels in turn: easy, hard, easy, hard ...  (or easy, medium, hard, easy ...)
  | 'ramp'      // gets harder through the set: the first part easiest, the last part hardest
  | 'random';   // any allowed level, at random

export const ARRANGEMENT_NAMES: Record<Arrangement, string> = {
  alternate: 'สลับกันไป (เช่น ง่าย-ยาก-ง่าย-ยาก)',
  ramp: 'ค่อย ๆ ยากขึ้นทั้งชุด',
  random: 'สุ่มระดับ',
};

/** The allowed levels, de-duplicated and easiest first. Throws if none is allowed. */
export function normalizeLevels(levels: Level[]): Level[] {
  const l = ALL_LEVELS.filter((x) => levels.includes(x));
  if (!l.length) throw new Error('ต้องเลือกอย่างน้อย 1 ระดับ');
  return l;
}

/** The level of the `index`-th challenge when levels are taken in turn (or at random). */
export function nextLevel(levels: Level[], arrangement: Arrangement, index: number, rand: () => number = Math.random): Level {
  const l = normalizeLevels(levels);
  return arrangement === 'random' ? l[Math.floor(rand() * l.length)] : l[((index % l.length) + l.length) % l.length];
}

/** The level of each of `count` challenges, using only the allowed levels. */
export function levelsFor(levels: Level[], arrangement: Arrangement, count: number, rand: () => number = Math.random): Level[] {
  const l = normalizeLevels(levels);
  return Array.from({ length: count }, (_, i): Level => {
    if (arrangement === 'ramp') return l[Math.min(l.length - 1, Math.floor((i * l.length) / count))];
    if (arrangement === 'random') return l[Math.floor(rand() * l.length)];
    return l[i % l.length];
  });
}

/** How long each colour lasts across one row of `cols` cells. */
export function runsFor(cols: number, level: Level, rand: () => number = Math.random): number[] {
  if (level === 1) { const r: number[] = []; for (let left = cols; left > 0; left -= r[r.length - 1]) r.push(left >= 2 ? 2 : 1); return r; }
  if (level === 3) return Array(cols).fill(1);
  // medium needs both a 2-beat and a 1-beat run, which takes at least 3 cells; a 2-cell row cannot hold both
  if (cols < 3) return rand() < 0.5 ? runsFor(cols, 1, rand) : runsFor(cols, 3, rand);
  for (let guard = 0; guard < 60; guard++) {
    const r: number[] = [];
    for (let left = cols; left > 0;) { const p = left >= 2 && rand() < 0.5 ? 2 : 1; r.push(p); left -= p; }
    if (r.includes(1) && r.includes(2)) return r;
  }
  return [2, ...Array(cols - 2).fill(1)];
}

export interface GenOptions {
  /** Hex colours to draw from (at least 2). */
  colors: string[];
  rows: number;
  cols: number;
  /**
   * When true a challenge does not have to use every colour given: each one draws its own random subset (at least `minColors`
   * of them). When false (default) the colours are spread so that they all tend to appear in each challenge.
   */
  allowPartial?: boolean;
  /** With allowPartial: the fewest colours one challenge may use (default 2, never more than were given). */
  minColors?: number;
  rand?: () => number;
}

/** A random subset of `colors` with between `min` and all of them. */
function pickSubset(colors: string[], min: number, rand: () => number): string[] {
  const lo = Math.max(2, Math.min(min, colors.length));
  const n = lo + Math.floor(rand() * (colors.length - lo + 1));
  const pool = [...colors];
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  return pool.slice(0, n);
}

/** One challenge's cells at a given level. `avoid` holds patterns already used, which are skipped when possible. */
export function generateCells(opts: GenOptions, level: Level, avoid: Set<string> = new Set()): { cells: string[]; duplicate: boolean } {
  const { rows, cols } = opts;
  const rand = opts.rand ?? Math.random;
  if (opts.colors.length < 2) throw new Error('ต้องเลือกอย่างน้อย 2 สี');
  let last: string[] = [];
  for (let attempt = 0; attempt < 80; attempt++) {
    // (a new subset on every attempt, so a pattern that is already taken can also be avoided by using other colours)
    const colors = opts.allowPartial ? pickSubset(opts.colors, opts.minColors ?? 2, rand) : opts.colors;
    const runs: number[] = [];
    for (let r = 0; r < rows; r++) runs.push(...runsFor(cols, level, rand));
    // (a run never spans two rows: each row's runs are laid out on their own, so a row always starts a new colour)
    const usage = new Map<string, number>();
    const cells: string[] = [];
    let prev = '', prev2 = '';
    for (const len of runs) {
      let cands = colors.filter((c) => c !== prev);
      // on the hard level with 3+ colours, mostly avoid the "A B A B" rhythm
      if (level === 3 && colors.length >= 3 && rand() < 0.7) { const f = cands.filter((c) => c !== prev2); if (f.length) cands = f; }
      // prefer colours not yet used much in this challenge, so they all appear (unless partial use was asked for)
      const w = cands.map((c) => (opts.allowPartial ? 1 : 1 / (1 + (usage.get(c) ?? 0) * 1.5)));
      let pick = rand() * w.reduce((a, b) => a + b, 0), idx = 0;
      for (; idx < cands.length - 1; idx++) { pick -= w[idx]; if (pick < 0) break; }
      const c = cands[idx];
      for (let k = 0; k < len; k++) cells.push(c);
      usage.set(c, (usage.get(c) ?? 0) + len);
      prev2 = prev; prev = c;
    }
    last = cells;
    if (!avoid.has(cells.join(''))) return { cells, duplicate: false };
  }
  return { cells: last, duplicate: true };
}

export interface GenResult { challenges: Challenge[]; levels: Level[]; duplicates: number }

/**
 * Builds `count` challenges using only the allowed `levels`, laid out by `arrangement`. Patterns are kept different from each
 * other (and a challenge is never the same as the one before it); with very few colours there are only so many different
 * patterns, so some may have to repeat, and `duplicates` says how many.
 */
export function generateChallenges(opts: GenOptions & { count: number; levels: Level[]; arrangement: Arrangement; startNumber?: number; existing?: string[][] }): GenResult {
  const rand = opts.rand ?? Math.random;
  const levels = levelsFor(opts.levels, opts.arrangement, opts.count, rand);
  const used = new Set<string>((opts.existing ?? []).map((c) => c.join('')));
  const out: Challenge[] = [];
  let duplicates = 0;
  levels.forEach((lv, i) => {
    const { cells, duplicate } = generateCells(opts, lv, used);
    if (duplicate) duplicates++;
    used.add(cells.join(''));
    const c = blankChallenge(`โจทย์ ${(opts.startNumber ?? 1) + i}`, opts.rows, opts.cols);
    c.cells = cells; c.level = lv;
    out.push(c);
  });
  return { challenges: out, levels, duplicates };
}
