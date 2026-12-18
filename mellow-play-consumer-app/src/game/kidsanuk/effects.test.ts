// node --test src/game/kidsanuk/effects.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bounceAt } from './effects.ts';

const sample = (i: number, down: boolean, sign: 1 | -1) => Array.from({ length: 200 }, (_, k) => bounceAt(k * 0.002, i, down, sign)); // 0 .. 0.4 s

test('at full intensity the cell pops straight away, then settles back to rest', () => {
  const at0 = bounceAt(0, 1, false, 1);
  assert.ok(at0.sx > 1.1 && at0.sy > 1.1, 'starts bigger than normal: an immediate pop');
  const rest = bounceAt(0.6, 1, false, 1);
  assert.ok(Math.abs(rest.sx - 1) < 0.01 && Math.abs(rest.sy - 1) < 0.01 && Math.abs(rest.y) < 1e-9 && Math.abs(rest.rot) < 0.1, 'and is at rest well before the next beat');
});

test('it hops: lifts off, peaks, and is back on the ground by the end of the hop', () => {
  const s = sample(1, false, 1);
  assert.ok(s.every((b) => b.y <= 1e-9), 'only ever upward (negative y)');
  const peak = Math.min(...s.map((b) => b.y));
  assert.ok(peak < -2, `a visible hop (${peak.toFixed(2)} u)`);
  assert.ok(Math.abs(bounceAt(0.28, 1, false, 1).y) < 1e-9, 'landed');
});

test('squash and stretch: taller and thinner on the way up, wider and shorter on landing', () => {
  const up = bounceAt(0.1, 1, false, 1), land = bounceAt(0.27, 1, false, 1);
  assert.ok(up.sy / up.sx > land.sy / land.sx, 'the cell is tall going up and squashed when it lands');
  assert.ok(land.sy / land.sx < 1, 'squashed at landing');
});

test('the wobble alternates direction with the sign passed in, and fades out', () => {
  const a = sample(1, false, 1), b = sample(1, false, -1);
  a.forEach((x, k) => assert.ok(Math.abs(x.rot + b[k].rot) < 1e-9, 'mirror images'));
  assert.ok(Math.max(...a.map((x) => Math.abs(x.rot))) > 1.5, 'visible');
  assert.ok(Math.abs(bounceAt(0.5, 1, false, 1).rot) < 0.1, 'gone by the next beat');
});

test('the first beat of a row is stronger than the others', () => {
  const n = sample(1, false, 1), d = sample(1, true, 1);
  assert.ok(Math.max(...d.map((b) => b.sx)) > Math.max(...n.map((b) => b.sx)));
  assert.ok(Math.min(...d.map((b) => b.y)) < Math.min(...n.map((b) => b.y)), 'and hops higher');
});

test('intensity scales it, and 0 means no movement at all', () => {
  // (=== treats -0 and 0 as the same, as the screen does)
  for (const b of sample(0, true, 1)) { assert.ok(b.y === 0 && b.rot === 0); assert.ok(Math.abs(b.sx - 1) < 1e-9 && Math.abs(b.sy - 1) < 1e-9); }
  const half = Math.min(...sample(0.5, false, 1).map((b) => b.y)), full = Math.min(...sample(1, false, 1).map((b) => b.y));
  assert.ok(Math.abs(half / full - 0.5) < 0.01, 'half the intensity, half the hop');
});

test('never extreme or broken: always finite and within sensible bounds', () => {
  for (const down of [false, true]) for (const i of [0, 0.3, 1]) for (const b of sample(i, down, 1)) {
    for (const v of [b.y, b.sx, b.sy, b.rot]) assert.ok(Number.isFinite(v));
    assert.ok(b.sx > 0.7 && b.sx < 1.5 && b.sy > 0.7 && b.sy < 1.5, `scale ${b.sx.toFixed(2)} x ${b.sy.toFixed(2)}`);
    assert.ok(Math.abs(b.rot) < 10, 'rotation stays small');
  }
});

test('fxColor: white and near-white cells get a visible tone, other colours are untouched', async () => {
  const { fxColor } = await import('./effects.ts');
  assert.equal(fxColor('#FFFFFF'), '#9A8CC9'); assert.equal(fxColor('#FAFAFA'), '#9A8CC9');
  for (const c of ['#F23B3B', '#FFD21F', '#6AD14B', '#31B2F5', '#9444D9', '#7A3411', '#111111', '#7CCBFA', '#FF7D1F']) assert.equal(fxColor(c), c, c);
});
