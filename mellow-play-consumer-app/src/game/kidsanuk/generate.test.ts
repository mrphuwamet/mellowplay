// node --test src/game/kidsanuk/generate.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateCells, generateChallenges, levelsFor, runsFor } from './generate.ts';
import { validateSet } from './model.ts';

const rng = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const RED = '#F23B3B', YELLOW = '#FFD21F', WHITE = '#FFFFFF', GREEN = '#6AD14B', BLUE = '#31B2F5';
const RYW = [RED, YELLOW, WHITE];

/** Lengths of the maximal same-colour runs in reading order. */
const runLengths = (cells: string[]) => { const out: number[] = []; let n = 1; for (let i = 1; i <= cells.length; i++) { if (i < cells.length && cells[i] === cells[i - 1]) n++; else { out.push(n); n = 1; } } return out; };

test('plans: the level of each challenge', () => {
  assert.deepEqual(levelsFor('alternate', 6), [1, 3, 1, 3, 1, 3], 'easy, hard, easy, hard');
  assert.deepEqual(levelsFor('cycle', 7), [1, 2, 3, 1, 2, 3, 1]);
  assert.deepEqual(levelsFor('ramp', 10), [1, 1, 1, 1, 2, 2, 2, 3, 3, 3], 'gets harder through the set');
  assert.deepEqual(levelsFor('fixed', 4, 3), [3, 3, 3, 3]);
  assert.ok(levelsFor('random', 50, 2, rng(3)).every((l) => l >= 1 && l <= 3));
  assert.equal(levelsFor('alternate', 0).length, 0);
});

test('runsFor: easy = pairs, hard = singles, medium = a mix; always adds up to the row', () => {
  assert.deepEqual(runsFor(4, 1), [2, 2]); assert.deepEqual(runsFor(3, 1), [2, 1]); assert.deepEqual(runsFor(8, 1), [2, 2, 2, 2]);
  assert.deepEqual(runsFor(4, 3), [1, 1, 1, 1]);
  for (let seed = 1; seed < 300; seed++) for (const cols of [2, 3, 4, 5, 6, 8]) {
    const r = runsFor(cols, 2, rng(seed));
    assert.equal(r.reduce((a, b) => a + b, 0), cols, `cols ${cols} seed ${seed}`);
    if (cols >= 3) assert.ok(r.includes(1) && r.includes(2), `medium row of ${cols} mixes 1- and 2-beat colours: ${r}`);
  }
});

test('each level produces exactly its rhythm, with only the chosen colours, across many random seeds', () => {
  for (let seed = 1; seed <= 400; seed++) {
    for (const cols of [4]) {
      const o = { colors: RYW, rows: 2, cols, rand: rng(seed) };
      const easy = generateCells(o, 1).cells, med = generateCells(o, 2).cells, hard = generateCells(o, 3).cells;
      for (const cells of [easy, med, hard]) { assert.equal(cells.length, 8); assert.ok(cells.every((c) => RYW.includes(c)), 'only the colours that were given'); }
      assert.ok(runLengths(easy).every((n) => n === 2), `easy is all pairs: ${runLengths(easy)} (seed ${seed})`);
      assert.ok(runLengths(hard).every((n) => n === 1), `hard changes every beat: ${runLengths(hard)} (seed ${seed})`);
      const m = runLengths(med); assert.ok(m.includes(1) && m.includes(2) && m.every((n) => n <= 2), `medium is a mix: ${m} (seed ${seed})`);
    }
  }
});

test('a colour never continues across the end of a row into the next (the rhythm cannot be longer than asked)', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const c = generateCells({ colors: RYW, rows: 2, cols: 4, rand: rng(seed) }, 1).cells;
    assert.notEqual(c[3], c[4], 'row 1 end differs from row 2 start');
  }
});

test('the brief\'s case: only red, yellow and white, ten challenges, easy and hard alternating', () => {
  const g = generateChallenges({ colors: RYW, rows: 2, cols: 4, count: 10, plan: 'alternate', rand: rng(42) });
  assert.equal(g.challenges.length, 10);
  assert.deepEqual(g.levels, [1, 3, 1, 3, 1, 3, 1, 3, 1, 3]);
  assert.deepEqual(g.challenges.map((c) => c.level), g.levels, 'each challenge remembers its level');
  for (const c of g.challenges) { assert.equal(c.cells.length, 8); assert.ok(c.cells.every((h) => RYW.includes(h)), 'nothing but red, yellow, white'); }
  g.challenges.forEach((c, i) => { const r = runLengths(c.cells); if (i % 2 === 0) assert.ok(r.every((n) => n === 2), `#${i + 1} easy`); else assert.ok(r.every((n) => n === 1), `#${i + 1} hard`); });
  const patterns = g.challenges.map((c) => c.cells.join(''));
  assert.equal(new Set(patterns).size, 10, 'all ten are different');
  assert.equal(g.duplicates, 0);
  for (let i = 1; i < 10; i++) assert.notEqual(patterns[i], patterns[i - 1]);
  assert.ok(g.challenges.map((c) => c.title).join() === Array.from({ length: 10 }, (_, i) => `โจทย์ ${i + 1}`).join());
});

test('every colour given shows up across a set (none is left out)', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const g = generateChallenges({ colors: [RED, YELLOW, WHITE, GREEN, BLUE], rows: 2, cols: 4, count: 10, plan: 'cycle', rand: rng(seed) });
    const seen = new Set(g.challenges.flatMap((c) => c.cells));
    assert.equal(seen.size, 5, `seed ${seed}`);
  }
});

test('with only two colours the patterns run out: it still works, and says how many had to repeat', () => {
  const g = generateChallenges({ colors: [RED, WHITE], rows: 2, cols: 4, count: 10, plan: 'alternate', rand: rng(1) });
  assert.equal(g.challenges.length, 10);
  assert.ok(g.duplicates > 0, 'two colours cannot make ten different alternating patterns');
  for (const c of g.challenges) assert.ok(c.cells.every((h) => h === RED || h === WHITE));
  assert.throws(() => generateCells({ colors: [RED], rows: 2, cols: 4 }, 1), /2 สี/);
  assert.throws(() => generateCells({ colors: [], rows: 2, cols: 4 }, 1));
});

test('patterns already in the set are avoided', () => {
  const existing = [generateCells({ colors: RYW, rows: 2, cols: 4, rand: rng(5) }, 1).cells];
  for (let seed = 1; seed < 80; seed++) {
    const g = generateChallenges({ colors: RYW, rows: 2, cols: 4, count: 3, plan: 'fixed', level: 1, existing, rand: rng(seed) });
    assert.ok(g.challenges.every((c) => c.cells.join('') !== existing[0].join('')));
  }
});

test('other grid sizes work (1 row, 3 columns, 4 rows of 6)', () => {
  for (const [rows, cols] of [[1, 4], [2, 3], [4, 6], [2, 2], [3, 8]]) for (const level of [1, 2, 3] as const) {
    const cells = generateCells({ colors: RYW, rows, cols, rand: rng(rows * 10 + cols + level) }, level).cells;
    assert.equal(cells.length, rows * cols);
    for (let i = 1; i < cells.length; i++) if (i % cols === 0) assert.notEqual(cells[i], cells[i - 1], 'a row never continues the previous row\'s colour');
  }
});

test('generated sets are valid, so they save, export and import', () => {
  const g = generateChallenges({ colors: RYW, rows: 2, cols: 4, count: 10, plan: 'ramp', rand: rng(9) });
  assert.ok(validateSet({ id: 's', episode: 'EP.5', title: '', startBeat: 0, autoColors: RYW, challenges: g.challenges }));
  assert.ok(!validateSet({ id: 's', episode: '', title: '', startBeat: 0, challenges: [{ ...g.challenges[0], level: 9 }] }), 'a bad level is rejected');
});

test('the same seed gives the same set (repeatable)', () => {
  const a = generateChallenges({ colors: RYW, rows: 2, cols: 4, count: 10, plan: 'alternate', rand: rng(77) });
  const b = generateChallenges({ colors: RYW, rows: 2, cols: 4, count: 10, plan: 'alternate', rand: rng(77) });
  assert.deepEqual(a.challenges.map((c) => c.cells), b.challenges.map((c) => c.cells));
});
