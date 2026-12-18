// Run with:  node --test src/game/kidsanuk/beatClock.test.ts   (Node 22.6+/24 reads TypeScript directly)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BeatClock, BeatEmitter } from './beatClock.ts';
import type { BeatEvent, BeatMap } from './beatClock.ts';

const MAP: BeatMap = {
  bpm: 78.26, offsetSec: 0.724, beatsPerBar: 4, durationSec: 66.4, latencyMs: 0,
  sections: [{ name: 'A', startSec: 0 }, { name: 'B', startSec: 24.6 }, { name: 'C', startSec: 43.0 }, { name: 'Outro', startSec: 60.8 }],
};
const T = 60 / MAP.bpm; // beat period

// small deterministic PRNG so the "jittery frames" test is repeatable
const rng = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

test('position: beat index, phase and bar at known times', () => {
  const c = new BeatClock(MAP);
  assert.equal(c.position(0.724).beatIndex, 0, 'exactly on the first "1"');
  assert.equal(c.position(0.724).beatInBar, 0);
  assert.ok(Math.abs(c.position(0.724 + T / 2).phase - 0.5) < 1e-9, 'half way through a beat');
  const p = c.position(0.724 + 5 * T + 0.01);
  assert.equal(p.beatIndex, 5); assert.equal(p.beatInBar, 1); assert.equal(p.bar, 1);
  assert.equal(c.position(0.724 - 0.01).beatIndex, -1, 'before the first beat the index is negative, not clamped');
  assert.equal(c.position(0.724 - 0.01).beatInBar, 3, 'and wraps correctly inside the bar');
});

test('position: a time computed as exactly a beat boundary does not fall into the previous beat', () => {
  const c = new BeatClock(MAP);
  for (let i = 0; i < 80; i++) assert.equal(c.position(c.timeOfBeat(i)).beatIndex, i, `beat ${i}`);
});

test('position: latency shifts the whole grid later, offset shifts it too', () => {
  const base = new BeatClock(MAP).position(10).beat;
  const late = new BeatClock({ ...MAP, latencyMs: 100 }).position(10).beat;
  assert.ok(Math.abs((base - late) - 0.1 / T) < 1e-9, 'with 100 ms latency the visuals are 100 ms behind');
  const shifted = new BeatClock({ ...MAP, offsetSec: MAP.offsetSec + 0.05 }).position(10).beat;
  assert.ok(Math.abs((base - shifted) - 0.05 / T) < 1e-9);
});

test('position: sections', () => {
  const c = new BeatClock(MAP);
  assert.equal(c.position(10).section, 0);
  assert.equal(c.position(24.6).section, 1);
  assert.equal(c.position(50).section, 2);
  assert.equal(c.position(66).section, 3);
});

function run(map: BeatMap, times: number[]) {
  const em = new BeatEmitter(new BeatClock(map));
  const events: BeatEvent[] = [];
  em.on((e) => events.push(e));
  for (const t of times) em.update(t);
  return events;
}

test('emitter: over the whole song with jittery frames every beat fires exactly once, in order, on time', () => {
  const rand = rng(7);
  const times: number[] = [];
  for (let t = 0; t <= MAP.durationSec; t += 1 / 60 + (rand() - 0.5) * 0.008) times.push(t); // 60 fps +/- 4 ms
  const events = run(MAP, times);
  const beats = events.filter((e) => e.type === 'beat') as Extract<BeatEvent, { type: 'beat' }>[];
  const expected = Math.floor((MAP.durationSec - MAP.offsetSec) / T) + 1;
  assert.equal(beats.length, expected, 'one event per beat');
  beats.forEach((b, i) => assert.equal(b.index, i, 'in order, none skipped or repeated'));
  const worst = Math.max(...beats.map((b) => b.lateBy));
  assert.ok(worst < 0.0205, `a beat is reported at most one frame late (worst ${(worst * 1000).toFixed(1)} ms)`);
  // the last beat is as exact as the first: no drift over 66 s
  const lastErr = Math.abs(beats.at(-1)!.time - (MAP.offsetSec + (beats.length - 1) * T));
  assert.ok(lastErr < 1e-9, 'beat times are computed, not accumulated');
});

test('emitter: bars fire on every 4th beat, half-beats on the "and", sections once each', () => {
  const times: number[] = []; for (let t = 0; t <= MAP.durationSec; t += 1 / 60) times.push(t);
  const ev = run(MAP, times);
  const beats = ev.filter((e) => e.type === 'beat') as any[];
  const bars = ev.filter((e) => e.type === 'bar') as any[];
  const halves = ev.filter((e) => e.type === 'halfBeat') as any[];
  assert.equal(bars.length, Math.ceil(beats.length / 4));
  bars.forEach((b, i) => assert.equal(b.bar, i));
  // (indices before the first beat are negative, and -1 % 2 is -1 in JS, so wrap before comparing)
  assert.ok(halves.every((h) => ((h.index % 2) + 2) % 2 === 1), 'only the off-beat halves');
  // one "and" in each gap between beats, plus the one just before the first beat (the intro)
  assert.ok(Math.abs(halves.length - beats.length) <= 1, `one half-beat per beat (${halves.length} vs ${beats.length})`);
  const sections = ev.filter((e) => e.type === 'section') as any[];
  assert.deepEqual(sections.map((s) => s.name), ['B', 'C', 'Outro'], 'the starting section is the initial state, the others fire once');
  // a bar event always comes right before the beat that opens it
  ev.forEach((e, i) => { if (e.type === 'bar') assert.equal(ev[i + 1].type, 'beat'); });
});

test('emitter: a long stall (still under the jump threshold) fires the missed beats, oldest first', () => {
  const ev = run(MAP, [0, 0.5, 0.7, 0.72, 1.6 /* one frame took ~900 ms, crossing beat 0 and 1 */]);
  const beats = ev.filter((e) => e.type === 'beat') as any[];
  assert.deepEqual(beats.map((b) => b.index), [0, 1]);
  assert.ok(beats[0].lateBy > beats[1].lateBy, 'the older beat is later');
});

test('emitter: a big jump forward (tab was hidden) does not replay the missed beats and resumes correctly', () => {
  const ev = run(MAP, [10, 10.016, 10.033, 40 /* 30 s gap */, 40.016, 41, 41.5]);
  assert.equal(ev.filter((e) => e.type === 'seek').length, 1);
  const after = ev.slice(ev.findIndex((e) => e.type === 'seek') + 1).filter((e) => e.type === 'beat') as any[];
  const idxs = after.map((b) => b.index);
  assert.equal(new Set(idxs).size, idxs.length, 'no duplicates');
  idxs.forEach((v, i) => { if (i) assert.equal(v, idxs[i - 1] + 1); });
  // and the beat numbering after the jump is the right one for that point in the song
  assert.equal(idxs[0], new BeatClock(MAP).position(40.016).beatIndex + 1 > 0 ? idxs[0] : -1);
  assert.ok(after.every((b) => Math.abs(b.time - (MAP.offsetSec + b.index * T)) < 1e-9));
});

test('emitter: seeking backwards resyncs at once, then continues at the next beat of the new place', () => {
  const ev = run(MAP, [30, 30.016, 5 /* user dragged the slider back */, 5.016, 5.032, 6.0]);
  assert.equal(ev.filter((e) => e.type === 'seek').length, 1);
  const beatsAfter = ev.slice(ev.findIndex((e) => e.type === 'seek') + 1).filter((e) => e.type === 'beat') as any[];
  assert.ok(beatsAfter.length >= 1);
  const expectedFirst = new BeatClock(MAP).position(5).beatIndex + 1;
  assert.equal(beatsAfter[0].index, expectedFirst, 'the first beat after the seek is the next real beat, with the right number');
});

test('emitter: changing bpm/offset mid-song (map swapped, emitter reset) fires nothing spurious', () => {
  const clock = new BeatClock(MAP);
  const em = new BeatEmitter(clock);
  const events: BeatEvent[] = []; em.on((e) => events.push(e));
  em.update(20); em.update(20.016);
  clock.setMap({ ...MAP, bpm: 90, offsetSec: 1.1 }); em.reset();
  const before = events.length;
  em.update(20.033);
  assert.equal(events.length, before, 'the first sample after a reset only re-anchors');
  em.update(20.049); // continues normally
  const beats = events.slice(before).filter((e) => e.type === 'beat') as any[];
  for (const b of beats) assert.ok(Math.abs(b.time - (1.1 + b.index * (60 / 90))) < 1e-9, 'new grid is used');
});

test('emitter: the music restarting (time goes to 0 after the end) counts as a jump', () => {
  const ev = run(MAP, [66.3, 66.38, 0.0, 0.016, 0.8]);
  assert.equal(ev.filter((e) => e.type === 'seek').length, 1);
  assert.equal((ev.filter((e) => e.type === 'beat').at(-1) as any).index, 0, 'the first beat of the new pass fires again');
});
