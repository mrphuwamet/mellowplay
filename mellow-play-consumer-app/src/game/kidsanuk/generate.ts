import { blankChallenge } from './model.ts';
import type { Challenge } from './model.ts';

/**
 * Automatic challenge generator: give it the colours to use, how many challenges, and how the difficulty should move,
 * and it fills the set.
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

export type Plan =
  | 'alternate' // easy, hard, easy, hard ...
  | 'cycle'     // easy, medium, hard, easy, medium, hard ...
  | 'ramp'      // gets harder through the set: first third easy, middle medium, last third hard
  | 'fixed'     // one level for the whole set
  | 'random';

export const PLAN_NAMES: Record<Plan, string> = {
  alternate: 'สลับ ง่าย – ยาก',
  cycle: 'วน ง่าย – กลาง – ยาก',
  ramp: 'ค่อย ๆ ยากขึ้นทั้งชุด',
  fixed: 'ระดับเดียวทั้งชุด',
  random: 'สุ่มระดับ',
};

/** The level of each of `count` challenges under a plan. */
export function levelsFor(plan: Plan, count: number, fixed: Level = 2, rand: () => number = Math.random): Level[] {
  return Array.from({ length: count }, (_, i): Level => {
    switch (plan) {
      case 'alternate': return i % 2 === 0 ? 1 : 3;
      case 'cycle': return ((i % 3) + 1) as Level;
      case 'ramp': return i / count < 1 / 3 ? 1 : i / count < 2 / 3 ? 2 : 3;
      case 'fixed': return fixed;
      default: return (1 + Math.floor(rand() * 3)) as Level;
    }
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
  rand?: () => number;
}

/** One challenge's cells at a given level. `avoid` holds patterns already used, which are skipped when possible. */
export function generateCells(opts: GenOptions, level: Level, avoid: Set<string> = new Set()): { cells: string[]; duplicate: boolean } {
  const { colors, rows, cols } = opts;
  const rand = opts.rand ?? Math.random;
  if (colors.length < 2) throw new Error('ต้องเลือกอย่างน้อย 2 สี');
  let last: string[] = [];
  for (let attempt = 0; attempt < 80; attempt++) {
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
      // prefer colours not yet used much in this challenge, so they all appear
      const w = cands.map((c) => 1 / (1 + (usage.get(c) ?? 0) * 1.5));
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
 * Builds `count` challenges. Patterns are kept different from each other (and a challenge is never the same as the one
 * before it); with very few colours there are only so many different patterns, so some may have to repeat, and
 * `duplicates` says how many.
 */
export function generateChallenges(opts: GenOptions & { count: number; plan: Plan; level?: Level; startNumber?: number; existing?: string[][] }): GenResult {
  const rand = opts.rand ?? Math.random;
  const levels = levelsFor(opts.plan, opts.count, opts.level ?? 2, rand);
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
