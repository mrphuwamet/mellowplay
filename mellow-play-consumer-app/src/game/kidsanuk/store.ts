import { blankChallenge, randomPairs, uid, validateSet } from './model';
import type { ChallengeSet } from './model';
import type { BeatMap } from './beatClock';
import { DEFAULT_BEATMAP } from './config';

/**
 * Where the studio keeps the team's sets for now: this browser's localStorage, with JSON export/import to move
 * them between machines. (The CRM, step 4, replaces this with the database; the shapes stay the same.)
 */

const KEY = 'kk_studio_v1';

export interface StudioState { sets: ChallengeSet[]; activeSetId: string }

function seeded(seed: number) { let a = seed; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function sampleSet(episode: string, title: string, seed: number): ChallengeSet {
  const rand = seeded(seed);
  return {
    id: uid('set'), episode, title, startBeat: 0, gapBeats: 8, gapShowsNext: true, celebrationImage: '',
    challenges: Array.from({ length: 10 }, (_, i) => { const c = blankChallenge(`โจทย์ ${i + 1}`); c.cells = randomPairs(2, 4, rand); return c; }),
  };
}

/** Three starter sets named after the episodes. The colours are RANDOM SAMPLES for trying the game; the team replaces them. */
export function sampleSets(): ChallengeSet[] {
  return [sampleSet('EP.5', 'สีไฟยามค่ำคืน', 5), sampleSet('EP.6', 'สัตว์พูดได้', 6), sampleSet('EP.7', 'โลก', 7)];
}

/** A set that is exactly one of the built-in samples, or an untouched blank one: nothing the team made, so never worth keeping or uploading. */
export function isPristineDefault(s: ChallengeSet): boolean {
  const blank = s.title === '' && s.challenges.length === 1 && s.challenges[0].cells.every((c) => c.toUpperCase() === '#FFFFFF');
  if (blank) return true;
  return sampleSpecs().some((p) => p.episode === s.episode && p.title === s.title && p.cells.length === s.challenges.length && p.cells.every((cells, i) => cells.join('') === s.challenges[i].cells.join('')));
}
function sampleSpecs() { return sampleSets().map((x) => ({ episode: x.episode, title: x.title, cells: x.challenges.map((c) => c.cells) })); }

export function blankSet(): ChallengeSet {
  return { id: uid('set'), episode: 'EP.1', title: '', startBeat: 0, gapBeats: 8, gapShowsNext: true, celebrationImage: '', challenges: [blankChallenge('โจทย์ 1')] };
}

export function loadStudio(): StudioState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const j = JSON.parse(raw);
      const sets = (Array.isArray(j.sets) ? j.sets : []).filter(validateSet) as ChallengeSet[];
      if (sets.length) return { sets, activeSetId: sets.some((s) => s.id === j.activeSetId) ? j.activeSetId : sets[0].id };
    }
  } catch { /* corrupt or blocked storage: start from the samples */ }
  // nothing stored yet: start with one empty set (the team's real sets arrive from the server after sign-in)
  const sets = [blankSet()];
  return { sets, activeSetId: sets[0].id };
}

/** Returns false if the browser refused (storage full or blocked), so the UI can say so instead of silently losing work. */
export function saveStudio(s: StudioState): boolean {
  try { localStorage.setItem(KEY, JSON.stringify(s)); return true; } catch { return false; }
}

const MAP_KEY = 'kk_beatmap_v1';

/** The beat map the team tuned (BPM, first beat, latency). Kept so a reload does not throw their calibration away. */
export function loadBeatMap(): BeatMap {
  try {
    const j = JSON.parse(localStorage.getItem(MAP_KEY) || 'null');
    if (j && Number.isFinite(j.bpm) && j.bpm > 20 && j.bpm < 400 && Number.isFinite(j.offsetSec) && j.offsetSec >= 0 && j.offsetSec < 600) {
      return { ...DEFAULT_BEATMAP, bpm: j.bpm, offsetSec: j.offsetSec, latencyMs: Number.isFinite(j.latencyMs) ? j.latencyMs : 0, beatsPerBar: Number.isInteger(j.beatsPerBar) && j.beatsPerBar > 0 ? j.beatsPerBar : 4 };
    }
  } catch { /* corrupt or blocked */ }
  return { ...DEFAULT_BEATMAP };
}
export function saveBeatMap(m: BeatMap): boolean {
  try { localStorage.setItem(MAP_KEY, JSON.stringify({ bpm: m.bpm, offsetSec: m.offsetSec, latencyMs: m.latencyMs ?? 0, beatsPerBar: m.beatsPerBar })); return true; } catch { return false; }
}
export function resetBeatMap() { try { localStorage.removeItem(MAP_KEY); } catch { /* ignore */ } }

export const exportSet = (s: ChallengeSet) => JSON.stringify(s, null, 2);

/** Accepts one set or an array of sets; every challenge must be valid or the whole file is rejected. */
export function importSets(text: string): ChallengeSet[] {
  const j = JSON.parse(text);
  const list = Array.isArray(j) ? j : [j];
  if (!list.length || !list.every(validateSet)) throw new Error('ไฟล์ไม่ถูกต้อง: ตรวจโครงสร้างโจทย์ไม่ผ่าน');
  // fresh ids so an import can never overwrite or collide with an existing set
  return (list as ChallengeSet[]).map((s) => ({ ...s, id: uid('set'), challenges: s.challenges.map((c) => ({ ...c, id: uid('ch') })) }));
}
