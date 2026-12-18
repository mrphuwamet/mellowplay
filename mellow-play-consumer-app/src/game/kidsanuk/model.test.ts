// node --test src/game/kidsanuk/model.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blankChallenge, resizeChallenge, randomPairs, timeline, locate, challengeStartBeat, beatsInSong, validateSet, gapOf } from './model.ts';
import type { ChallengeSet } from './model.ts';

const rng = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const mk = (n: number, startBeat = 0, gapBeats: number | undefined = 4): ChallengeSet => ({ id: 's', episode: 'EP.5', title: 't', startBeat, gapBeats, challenges: Array.from({ length: n }, (_, i) => blankChallenge(`c${i}`)) });

test('the default rest is 8 beats (two rows)', () => {
  assert.equal(timeline({ ...mk(2), gapBeats: undefined }).gap, 8);
});

test('with a 4-beat rest (one row): a 2x4 challenge takes 8 beats then rests 4', () => {
  const tl = timeline(mk(10));
  assert.equal(tl.gap, 4);
  assert.deepEqual(tl.starts, [0, 12, 24, 36, 48, 60, 72, 84, 96, 108]);
  assert.deepEqual(tl.ends.slice(0, 3), [8, 20, 32]);
  assert.equal(tl.total, 116, '10 x 8 cells + 9 rests of 4; no rest after the last one');
});

test('the team\'s tuned map (156.52 bpm from 4.7238 s) fits the full set in the real 66.4 s song', () => {
  const beats = beatsInSong(66.4, 4.7238, 156.52);
  assert.equal(beats, 160);
  assert.ok(beats >= 116, 'room for 10 challenges with rests');
});

test('locate: play cells, then the rest (counting its beats), then the next challenge, then the end', () => {
  const s = mk(10); const tl = timeline(s);
  assert.deepEqual(locate(s, tl, -1), { state: 'intro', challenge: 0, cell: -1 });
  assert.deepEqual(locate(s, tl, 0), { state: 'play', challenge: 0, cell: 0 });
  assert.deepEqual(locate(s, tl, 7), { state: 'play', challenge: 0, cell: 7 });
  assert.deepEqual(locate(s, tl, 8), { state: 'rest', challenge: 0, next: 1, cell: -1, restIndex: 0 }, 'the beat after the 8th colour is a rest, not challenge 2');
  assert.deepEqual(locate(s, tl, 11), { state: 'rest', challenge: 0, next: 1, cell: -1, restIndex: 3 });
  assert.deepEqual(locate(s, tl, 12), { state: 'play', challenge: 1, cell: 0 }, 'challenge 2 starts after exactly one row of rest');
  assert.deepEqual(locate(s, tl, 115), { state: 'play', challenge: 9, cell: 7 });
  assert.equal(locate(s, tl, 116).state, 'end', 'no rest after the last challenge: the ending follows at once');
  assert.equal(locate(s, tl, 500).state, 'end');
});

test('every beat of the set is exactly one of play / rest, in order, with no gaps or overlaps', () => {
  const s = mk(10); const tl = timeline(s);
  let plays = 0, rests = 0, lastChallenge = 0;
  for (let b = 0; b < tl.total; b++) {
    const w = locate(s, tl, b);
    assert.ok(w.state === 'play' || w.state === 'rest', `beat ${b}`);
    if (w.state === 'play') plays++; else rests++;
    assert.ok(w.challenge >= lastChallenge); lastChallenge = w.challenge;
  }
  assert.equal(plays, 80); assert.equal(rests, 36);
});

test('rest of 0 puts challenges back to back; a longer rest is respected', () => {
  const none = mk(3, 0, 0); assert.deepEqual(timeline(none).starts, [0, 8, 16]); assert.equal(locate(none, timeline(none), 8).state, 'play');
  const long = mk(3, 0, 8); assert.deepEqual(timeline(long).starts, [0, 16, 32]); assert.equal(locate(long, timeline(long), 15).state, 'rest');
  assert.equal(gapOf({ ...mk(1), gapBeats: 99 }), 16, 'clamped');
  assert.equal(gapOf({ ...mk(1), gapBeats: -3 }), 0);
});

test('locate honours startBeat (an intro before challenge 1)', () => {
  const s = mk(3, 4); const tl = timeline(s);
  assert.equal(locate(s, tl, 3).state, 'intro');
  assert.deepEqual(locate(s, tl, 4), { state: 'play', challenge: 0, cell: 0 });
  assert.equal(challengeStartBeat(s, tl, 2), 4 + 24);
});

test('challenges of different sizes still line up, with the rest after each', () => {
  const s = mk(0); s.challenges = [blankChallenge('a', 1, 4), blankChallenge('b', 2, 4), blankChallenge('c', 2, 3)];
  const tl = timeline(s);
  assert.deepEqual(tl.starts, [0, 8, 20]); assert.deepEqual(tl.ends, [4, 16, 26]); assert.equal(tl.total, 26);
  assert.deepEqual(locate(s, tl, 15), { state: 'play', challenge: 1, cell: 7 });
  assert.equal(locate(s, tl, 16).state, 'rest');
  assert.deepEqual(locate(s, tl, 20), { state: 'play', challenge: 2, cell: 0 });
});

test('a single challenge has no rest; empty set never crashes', () => {
  const one = mk(1); const tl = timeline(one);
  assert.equal(tl.total, 8); assert.equal(locate(one, tl, 8).state, 'end');
  const none = mk(0); assert.equal(locate(none, timeline(none), 3).state, 'intro');
});

test('resize keeps what still fits and fills the rest', () => {
  let c = blankChallenge('x', 2, 4, '#111111');
  c.cells[0] = '#FF0000'; c.cells[5] = '#00FF00';
  const bigger = resizeChallenge(c, 3, 5, '#FFFFFF');
  assert.equal(bigger.cells.length, 15);
  assert.equal(bigger.cells[0], '#FF0000'); assert.equal(bigger.cells[1 * 5 + 1], '#00FF00');
  assert.equal(bigger.cells[14], '#FFFFFF');
  const smaller = resizeChallenge(bigger, 1, 2);
  assert.deepEqual(smaller.cells, ['#FF0000', '#111111']);
  assert.equal(resizeChallenge(c, 99, 99).rows, 4, 'clamped to the maximum'); assert.equal(resizeChallenge(c, 0, 0).cols, 2, 'and the minimum');
});

test('randomPairs: right size, colours come in pairs, neighbouring pairs differ', () => {
  for (let seed = 1; seed < 40; seed++) {
    const cells = randomPairs(2, 4, rng(seed));
    assert.equal(cells.length, 8);
    for (let i = 0; i < 8; i += 2) assert.equal(cells[i], cells[i + 1], 'a pair');
    for (let i = 2; i < 8; i += 2) assert.notEqual(cells[i], cells[i - 1], 'neighbouring pairs differ');
  }
  assert.equal(randomPairs(2, 3, rng(1)).length, 6, 'odd column counts still fill');
});

test('validateSet accepts good data (with or without a rest setting) and rejects broken data', () => {
  assert.ok(validateSet(mk(2))); assert.ok(validateSet(mk(2, 0, 8)));
  const bad = mk(1); bad.challenges[0].cells = ['#FFFFFF'];
  assert.ok(!validateSet(bad), 'wrong cell count');
  const bad2 = mk(1); bad2.challenges[0].cells[0] = 'red';
  assert.ok(!validateSet(bad2), 'not a hex colour');
  assert.ok(!validateSet(mk(1, 0, 99)), 'rest out of range'); assert.ok(!validateSet(mk(1, 0, 1.5)), 'rest not a whole number');
  assert.ok(!validateSet(null)); assert.ok(!validateSet({ id: 1 }));
});

test('validateSet: custom colours must be hex codes, and there is a limit', () => {
  const ok = { ...mk(1), customColors: ['#F67676', '#1abc9c'] };
  assert.ok(validateSet(ok));
  assert.ok(!validateSet({ ...mk(1), customColors: ['red'] }), 'not a hex code');
  assert.ok(!validateSet({ ...mk(1), customColors: Array(25).fill('#FFFFFF') }), 'more than 24');
  assert.ok(validateSet({ ...mk(1), customColors: Array(24).fill('#FFFFFF') }), 'exactly 24 is fine');
});
