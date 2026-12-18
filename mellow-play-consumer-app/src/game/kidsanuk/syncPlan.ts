import type { ChallengeSet } from './model.ts';

/**
 * The pure decisions behind server sync (no network, no React), so they can be tested.
 *
 * Every set the server knows is remembered here as { version, hash }: the version we last saw on the server and the fingerprint
 * of the content at that moment. A local set is CLEAN when its fingerprint still equals the remembered one, DIRTY otherwise.
 */
export interface Meta { version: number; hash: string }
export type MetaMap = Record<string, Meta>;
export interface RemoteSet { id: string; version: number; data: ChallengeSet }

/** A short fingerprint of a set and its place in the list (reordering counts as a change, because the server keeps the order). */
export function hashOf(set: ChallengeSet, index: number): string {
  const s = JSON.stringify(set) + '|' + index;
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36) + ':' + s.length;
}

export interface DownPlan {
  /** Server sets that replace the local copy (the local one had no unsaved changes). */
  replace: RemoteSet[];
  /** Server sets this device has never seen. */
  add: RemoteSet[];
  /** Local sets to drop because someone deleted them on the server and they had no unsaved changes. */
  remove: string[];
  /** Local sets with unsaved changes that the server has moved on from. */
  conflicts: { id: string; remote: RemoteSet | null }[];
  /** Server sets that match local content already: just remember their version. */
  adopt: { id: string; version: number }[];
}

/**
 * Compares what is on this device with what the server has.
 * `pendingDeletes` are sets deleted here but not yet deleted there: they must not come back from the server.
 */
export function planDown(
  local: ChallengeSet[], meta: MetaMap, remote: RemoteSet[], remoteDeleted: { id: string }[], pendingDeletes: Set<string>,
): DownPlan {
  const plan: DownPlan = { replace: [], add: [], remove: [], conflicts: [], adopt: [] };
  const localIdx = new Map(local.map((s, i) => [s.id, i]));
  const remoteIds = new Set(remote.map((r) => r.id));
  for (const r of remote) {
    if (pendingDeletes.has(r.id)) continue;
    const i = localIdx.get(r.id);
    if (i === undefined) { plan.add.push(r); continue; }
    const m = meta[r.id];
    const localHash = hashOf(local[i], i);
    if (!m) {
      // never synced from this device: identical content is just adopted; different content is a real clash
      if (hashOf(r.data, i) === localHash || JSON.stringify(r.data) === JSON.stringify(local[i])) plan.adopt.push({ id: r.id, version: r.version });
      else plan.conflicts.push({ id: r.id, remote: r });
      continue;
    }
    if (r.version === m.version) continue; // nothing new there
    if (r.version < m.version) continue;   // (cannot normally happen; ignore rather than go backwards)
    if (localHash === m.hash) plan.replace.push(r);
    else plan.conflicts.push({ id: r.id, remote: r });
  }
  const gone = new Set(remoteDeleted.map((d) => d.id));
  for (const s of local) {
    if (remoteIds.has(s.id) || !meta[s.id]) continue; // still there, or never on the server
    if (!gone.has(s.id)) continue;                    // (not listed as deleted either: leave it alone)
    const i = localIdx.get(s.id)!;
    if (hashOf(s, i) === meta[s.id].hash) plan.remove.push(s.id);
    else plan.conflicts.push({ id: s.id, remote: null });
  }
  return plan;
}

export interface UpPlan {
  /** Local sets to save, each with the version it is based on (null = create). */
  save: { id: string; baseVersion: number | null; index: number }[];
  /** Sets removed here that still exist on the server. */
  del: { id: string; baseVersion: number }[];
}

/**
 * What to send. A set with a remembered version is sent whenever it changed. A set the server has never had is sent only when
 * it is new here or was edited since this page loaded (`touched`), or when `everything` is set (the Save button), so the
 * untouched sample sets that ship with the studio do not pile up on the server.
 */
export function planUp(
  local: ChallengeSet[], meta: MetaMap, touched: Set<string>, blocked: Set<string>, everything: boolean,
): UpPlan {
  const save: UpPlan['save'] = [];
  local.forEach((s, index) => {
    if (blocked.has(s.id)) return;
    const m = meta[s.id];
    if (m) { if (hashOf(s, index) !== m.hash) save.push({ id: s.id, baseVersion: m.version, index }); return; }
    if (everything || touched.has(s.id)) save.push({ id: s.id, baseVersion: null, index });
  });
  const here = new Set(local.map((s) => s.id));
  const del = Object.entries(meta).filter(([id]) => !here.has(id) && !blocked.has(id)).map(([id, m]) => ({ id, baseVersion: m.version }));
  return { save, del };
}
