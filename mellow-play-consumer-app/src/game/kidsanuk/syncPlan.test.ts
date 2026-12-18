import test from 'node:test';
import assert from 'node:assert/strict';
import { hashOf, planDown, planUp } from './syncPlan.ts';
import type { MetaMap } from './syncPlan.ts';
import type { ChallengeSet } from './model.ts';

const mk = (id: string, title = 't'): ChallengeSet => ({ id, episode: 'EP', title, startBeat: 0, challenges: [] });
const metaFor = (sets: ChallengeSet[], version = 1): MetaMap => Object.fromEntries(sets.map((s, i) => [s.id, { version, hash: hashOf(s, i) }]));
const remote = (s: ChallengeSet, version: number) => ({ id: s.id, version, data: s });
const none = new Set<string>();

test('hash changes with content and with position', () => {
  assert.notEqual(hashOf(mk('a', 'x'), 0), hashOf(mk('a', 'y'), 0));
  assert.notEqual(hashOf(mk('a'), 0), hashOf(mk('a'), 1));
  assert.equal(hashOf(mk('a'), 2), hashOf(mk('a'), 2));
});

test('down: a set this device has never seen is added', () => {
  const p = planDown([mk('a')], {}, [remote(mk('b'), 3)], [], none);
  assert.deepEqual(p.add.map((x) => x.id), ['b']);
});

test('down: a clean local set is replaced by a newer server version', () => {
  const l = [mk('a', 'old')];
  const p = planDown(l, metaFor(l, 1), [remote(mk('a', 'new'), 2)], [], none);
  assert.equal(p.replace.length, 1); assert.equal(p.conflicts.length, 0);
});

test('down: a dirty local set meeting a newer server version is a conflict, never overwritten', () => {
  const synced = [mk('a', 'old')];
  const meta = metaFor(synced, 1);
  const p = planDown([mk('a', 'edited here')], meta, [remote(mk('a', 'edited there'), 2)], [], none);
  assert.equal(p.conflicts.length, 1); assert.equal(p.replace.length, 0);
});

test('down: same version means nothing to do, even when dirty', () => {
  const synced = [mk('a')];
  const p = planDown([mk('a', 'edited')], metaFor(synced, 4), [remote(mk('a'), 4)], [], none);
  assert.deepEqual([p.replace, p.conflicts, p.add, p.remove].map((x) => x.length), [0, 0, 0, 0]);
});

test('down: no memory of the set but identical content is adopted, different content clashes', () => {
  assert.equal(planDown([mk('a')], {}, [remote(mk('a'), 2)], [], none).adopt.length, 1);
  assert.equal(planDown([mk('a', 'mine')], {}, [remote(mk('a', 'theirs'), 2)], [], none).conflicts.length, 1);
});

test('down: deleted on the server -> a clean local copy goes, a dirty one is a conflict', () => {
  const l = [mk('a')];
  assert.deepEqual(planDown(l, metaFor(l), [], [{ id: 'a' }], none).remove, ['a']);
  const dirty = [mk('a', 'edited')];
  const p = planDown(dirty, metaFor(l), [], [{ id: 'a' }], none);
  assert.equal(p.remove.length, 0); assert.equal(p.conflicts[0].remote, null);
});

test('down: a set never on the server is left alone', () => {
  const p = planDown([mk('local-only')], {}, [], [], none);
  assert.deepEqual([p.replace, p.conflicts, p.add, p.remove].map((x) => x.length), [0, 0, 0, 0]);
});

test('down: a set deleted here but not yet there does not come back', () => {
  const p = planDown([], metaFor([mk('a')]), [remote(mk('a'), 1)], [], new Set(['a']));
  assert.equal(p.add.length, 0);
});

test('up: only changed sets with a remembered version are sent, with that version', () => {
  const l = [mk('a'), mk('b')];
  const meta = metaFor(l, 7);
  const edited = [mk('a'), mk('b', 'changed')];
  const p = planUp(edited, meta, none, none, false);
  assert.deepEqual(p.save, [{ id: 'b', baseVersion: 7, index: 1 }]);
});

test('up: untouched sets the server never had are not uploaded (the samples), touched or new ones are', () => {
  const l = [mk('sample'), mk('mine'), mk('new')];
  assert.equal(planUp(l, {}, none, none, false).save.length, 0);
  assert.deepEqual(planUp(l, {}, new Set(['mine', 'new']), none, false).save.map((x) => x.id), ['mine', 'new']);
  assert.equal(planUp(l, {}, none, none, true).save.length, 3);
});

test('up: new sets are created with baseVersion null', () => {
  assert.equal(planUp([mk('n')], {}, new Set(['n']), none, false).save[0].baseVersion, null);
});

test('up: a set removed here is deleted there, using the remembered version', () => {
  const p = planUp([mk('b')], metaFor([mk('a'), mk('b')], 3), none, none, false);
  assert.deepEqual(p.del, [{ id: 'a', baseVersion: 3 }]);
});

test('up: a blocked (conflicting) set is neither saved nor deleted', () => {
  const l = [mk('a', 'changed')];
  const meta = metaFor([mk('a')], 2);
  assert.equal(planUp(l, meta, none, new Set(['a']), false).save.length, 0);
  assert.equal(planUp([], meta, none, new Set(['a']), false).del.length, 0);
});

test('up: reordering alone counts as a change', () => {
  const l = [mk('a'), mk('b')];
  const meta = metaFor(l, 1);
  assert.equal(planUp([l[1], l[0]], meta, none, none, false).save.length, 2);
});
