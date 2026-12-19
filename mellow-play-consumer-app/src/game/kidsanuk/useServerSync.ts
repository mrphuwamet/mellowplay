import { useCallback, useEffect, useRef, useState } from 'react';
import type { BeatMap } from './beatClock';
import { uid } from './model';
import type { ChallengeSet } from './model';
import { blankSet, isPristineDefault } from './store';
import type { StudioState } from './store';
import * as api from './serverApi';
import type { HistoryItem, ServerBeatMap, StaffUser } from './serverApi';
import { hashOf, planDown, planUp } from './syncPlan';
import type { MetaMap, RemoteSet } from './syncPlan';

export type SyncStatus = 'signedOut' | 'checking' | 'saved' | 'pending' | 'saving' | 'offline' | 'error' | 'conflict';
export interface Conflict { id: string; title: string; remote: RemoteSet | null }

const META_KEY = 'kk_sync_meta_v1';
const AUTO_KEY = 'kk_autosave_v1';
const DEBOUNCE_MS = 1500;

interface Persisted { sets: MetaMap; beat?: { version: number; hash: string } }
const loadMeta = (): Persisted => { try { const j = JSON.parse(localStorage.getItem(META_KEY) || 'null'); if (j && typeof j.sets === 'object') return j; } catch { /* none */ } return { sets: {} }; };
const keepMeta = (m: Persisted) => { try { localStorage.setItem(META_KEY, JSON.stringify(m)); } catch { /* blocked: sync still works for this visit */ } };

/** Only the parts of the beat map that belong to the show; the delay of someone's Bluetooth speaker stays on their own device. */
const sharedMap = (m: BeatMap): ServerBeatMap => ({ bpm: m.bpm, offsetSec: m.offsetSec, beatsPerBar: m.beatsPerBar, durationSec: m.durationSec });
const mapHash = (m: BeatMap) => `${m.bpm}|${m.offsetSec}|${m.beatsPerBar}`;

interface Args {
  studio: StudioState;
  setStudio: (fn: (s: StudioState) => StudioState) => void;
  map: BeatMap;
  setMap: (fn: (m: BeatMap) => BeatMap) => void;
}

/**
 * Keeps the studio in step with the server: signs in with the CRM account, pulls what others changed, and saves edits
 * automatically a moment after the last change (or at once with "save now"). Each save names the version it was based on, so a
 * clash with someone else's edit is caught and shown instead of overwriting their work.
 */
export function useServerSync({ studio, setStudio, map, setMap }: Args) {
  const [user, setUser] = useState<StaffUser | null>(() => (api.getToken() ? api.getUser() : null));
  const [status, setStatus] = useState<SyncStatus>(() => (api.getToken() ? 'checking' : 'signedOut'));
  const [message, setMessage] = useState('');
  const [autosave, setAutosaveState] = useState<boolean>(() => { try { return localStorage.getItem(AUTO_KEY) !== '0'; } catch { return true; } });
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [conflicts, setConflicts] = useState<Conflict[]>([]);
  const [notice, setNotice] = useState('');

  const studioRef = useRef(studio); studioRef.current = studio;
  const mapRef = useRef(map); mapRef.current = map;
  const metaRef = useRef<Persisted>(loadMeta());
  const conflictsRef = useRef<Conflict[]>([]); conflictsRef.current = conflicts;
  const autosaveRef = useRef(autosave); autosaveRef.current = autosave;
  const userRef = useRef(user); userRef.current = user;
  const touched = useRef(new Set<string>());
  const beatTouched = useRef(false);
  const seed = useRef(false);                 // the server had nothing: put everything there once
  const blocked = useRef(new Set<string>());  // sets the server refused (invalid) or that clash: not retried until changed
  const loadHash = useRef(new Map<string, string>());
  const initialIds = useRef(new Set<string>());
  const running = useRef(false);
  const rerun = useRef(false);
  const retries = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const downDone = useRef(false);
  const [ready, setReady] = useState(false); // the first pull from the server has finished (or could not be done)

  /** Sets that must never go to the server: refused ones, conflicting ones, and untouched built-in samples / empty sets. */
  const effBlocked = () => {
    const b = new Set(blocked.current);
    for (const s of studioRef.current.sets) if (!metaRef.current.sets[s.id] && !touched.current.has(s.id) && isPristineDefault(s)) b.add(s.id);
    return b;
  };

  // remember what each set looked like when this page loaded, to tell "edited" from "just opened"
  useEffect(() => {
    studio.sets.forEach((s, i) => { loadHash.current.set(s.id, hashOf(s, i)); initialIds.current.add(s.id); });
    beatTouched.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const persist = () => keepMeta(metaRef.current);
  const setMeta = (id: string, version: number, hash: string) => { metaRef.current.sets[id] = { version, hash }; persist(); };
  const dropMeta = (id: string) => { delete metaRef.current.sets[id]; persist(); };

  /** True if something still needs to go to the server. */
  const hasWork = useCallback(() => {
    const m = metaRef.current;
    const p = planUp(studioRef.current.sets, m.sets, touched.current, effBlocked(), seed.current);
    const bm = mapRef.current;
    const beatDirty = m.beat ? m.beat.hash !== mapHash(bm) : (beatTouched.current || seed.current);
    return p.save.length > 0 || p.del.length > 0 || beatDirty;
  }, []);

  const finish = useCallback(() => {
    if (conflictsRef.current.length) { setStatus('conflict'); return; }
    setStatus(hasWork() ? 'pending' : 'saved');
  }, [hasWork]);

  const toConflict = (id: string, remote: RemoteSet | null) => {
    const title = studioRef.current.sets.find((s) => s.id === id)?.title || remote?.data.title || id;
    blocked.current.add(id);
    // (the ref is updated at once too, so the status computed at the end of this very pass already sees the conflict)
    if (!conflictsRef.current.some((c) => c.id === id)) conflictsRef.current = [...conflictsRef.current, { id, title, remote }];
    setConflicts((cs) => (cs.some((c) => c.id === id) ? cs : [...cs, { id, title, remote }]));
  };
  const remoteFrom = (id: string, body: any): RemoteSet | null => (body?.current && !body?.deleted ? { id, version: body.current.version, data: body.current.data } : null);

  /** Sends whatever changed. Safe to call at any time; overlapping calls are folded into one more pass. */
  const flush = useCallback(async () => {
    if (!api.getToken()) { setStatus('signedOut'); return; }
    if (running.current) { rerun.current = true; return; }
    running.current = true; setStatus('saving'); setMessage('');
    let refused = false; // the server turned a set down as invalid: keep showing that instead of "saved"
    try {
      for (let pass = 0; pass < 6; pass++) {
        rerun.current = false;
        const sets = studioRef.current.sets;
        const plan = planUp(sets, metaRef.current.sets, touched.current, effBlocked(), seed.current);
        for (const d of plan.del) {
          try { await api.deleteSet(d.id, d.baseVersion); dropMeta(d.id); }
          catch (e: any) {
            if (e.kind !== 'conflict') throw e;
            // someone changed a set that was deleted here: bring their version back rather than destroy it
            const r = remoteFrom(d.id, e.body);
            dropMeta(d.id);
            if (r) { studioRef.current = { ...studioRef.current, sets: [...studioRef.current.sets, r.data] }; setStudio(() => studioRef.current); setMeta(d.id, r.version, hashOf(r.data, studioRef.current.sets.length - 1)); setNotice(`ชุด “${r.data.title || r.data.episode}” ถูกคนอื่นแก้ไว้ จึงไม่ลบ และเอากลับมาแล้ว`); }
          }
        }
        for (const item of plan.save) {
          let s = sets.find((x) => x.id === item.id);
          if (!s) continue;
          try {
            if (s.celebrationImage.startsWith('data:')) {
              const url = await api.uploadImage(s.celebrationImage);
              const before = s.celebrationImage;
              s = { ...s, celebrationImage: url };
              setStudio((st) => ({ ...st, sets: st.sets.map((x) => (x.id === item.id && x.celebrationImage === before ? { ...x, celebrationImage: url } : x)) }));
            }
            const r = await api.putSet(item.id, s, item.baseVersion, item.index);
            setMeta(item.id, r.set.version, hashOf(s, item.index));
            touched.current.delete(item.id);
          } catch (e: any) {
            if (e.kind === 'conflict') { toConflict(item.id, remoteFrom(item.id, e.body)); continue; }
            if (e.kind === 'invalid') { blocked.current.add(item.id); refused = true; setMessage(`ชุด “${s.title || s.episode}”: ${e.message}`); setStatus('error'); continue; }
            throw e;
          }
        }
        // the beat map
        const m = metaRef.current;
        const bm = mapRef.current;
        if (m.beat ? m.beat.hash !== mapHash(bm) : (beatTouched.current || seed.current)) {
          try { const r = await api.putBeatMap(sharedMap(bm), m.beat?.version ?? 0); metaRef.current.beat = { version: r.version, hash: mapHash(bm) }; persist(); }
          catch (e: any) {
            if (e.kind !== 'conflict') throw e;
            const cur = e.body?.current;
            if (cur) { applyServerMap(cur.beatMap, cur.version); setNotice('ค่าจังหวะเพลงถูกคนอื่นแก้ไว้ ใช้ค่าล่าสุดจากเซิร์ฟเวอร์แล้ว'); }
          }
        }
        seed.current = false;
        if (!rerun.current && !planUp(studioRef.current.sets, metaRef.current.sets, touched.current, effBlocked(), false).save.length) break;
      }
      retries.current = 0;
      setSavedAt(new Date());
      if (!refused) finish();
    } catch (e: any) {
      if (e.kind === 'auth') { setUser(null); setStatus('signedOut'); setMessage('หมดเวลาเข้าสู่ระบบ กรุณาเข้าสู่ระบบอีกครั้ง'); }
      else if (e.kind === 'network') { setStatus('offline'); scheduleRetry(); }
      else { setStatus('error'); setMessage(e.message || 'บันทึกไม่สำเร็จ'); scheduleRetry(); }
    } finally { running.current = false; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const scheduleRetry = () => {
    if (timer.current) clearTimeout(timer.current);
    const wait = Math.min(60000, 5000 * 2 ** Math.min(retries.current++, 4));
    timer.current = setTimeout(() => { flush(); }, wait);
  };

  const applyServerMap = (sm: ServerBeatMap, version: number) => {
    setMap((m) => ({ ...m, bpm: sm.bpm, offsetSec: sm.offsetSec, beatsPerBar: sm.beatsPerBar }));
    metaRef.current.beat = { version, hash: `${sm.bpm}|${sm.offsetSec}|${sm.beatsPerBar}` }; persist();
  };

  /** Pull what the server has and merge it in. */
  const syncDown = useCallback(async () => {
    setStatus('checking');
    try {
      const [list, bm] = await Promise.all([api.listSets(), api.getBeatMap()]);
      const remote: RemoteSet[] = list.sets.map((s) => ({ id: s.id, version: s.version, data: s.data }));
      const cur = studioRef.current;
      const firstEver = !Object.keys(metaRef.current.sets).length;
      if (firstEver && remote.length === 0) seed.current = true;
      const pendingDeletes = new Set(Object.keys(metaRef.current.sets).filter((id) => !cur.sets.some((s) => s.id === id)));
      const plan = planDown(cur.sets, metaRef.current.sets, remote, list.deleted, pendingDeletes);
      // built-in samples and empty placeholder sets that were never saved are not the team's work: drop them, the server's sets take their place
      const junk = new Set(cur.sets.filter((s) => !metaRef.current.sets[s.id] && !touched.current.has(s.id) && isPristineDefault(s) && !remote.some((r) => r.id === s.id)).map((s) => s.id));
      let sets = cur.sets.map((s) => plan.replace.find((r) => r.id === s.id)?.data ?? s).filter((s) => !plan.remove.includes(s.id) && !junk.has(s.id));
      // sets from the server come first when this device has nothing of its own for them
      sets = [...sets, ...plan.add.map((r) => r.data)];
      if (sets.length === 0) { const nb = blankSet(); initialIds.current.add(nb.id); loadHash.current.set(nb.id, hashOf(nb, 0)); sets = [nb]; }
      const index = new Map(sets.map((s, i) => [s.id, i]));
      for (const r of [...plan.replace, ...plan.add]) setMeta(r.id, r.version, hashOf(r.data, index.get(r.id) ?? 0));
      for (const a of plan.adopt) { const i = index.get(a.id); if (i !== undefined) setMeta(a.id, a.version, hashOf(sets[i], i)); }
      for (const id of plan.remove) dropMeta(id);
      if (plan.replace.length || plan.add.length || plan.remove.length || junk.size || sets.length !== cur.sets.length || sets[0] !== cur.sets[0]) {
        const active = sets.some((s) => s.id === cur.activeSetId) ? cur.activeSetId : sets[0].id;
        // (the ref is updated at once: a save pass that starts before React re-renders must see these sets, or it would think they were deleted here)
        studioRef.current = { sets, activeSetId: active };
        setStudio(() => ({ sets, activeSetId: active }));
        if (plan.replace.length + plan.add.length) setNotice(`รับข้อมูลล่าสุดจากเซิร์ฟเวอร์แล้ว (${plan.replace.length + plan.add.length} ชุด)`);
      }
      for (const c of plan.conflicts) toConflict(c.id, c.remote);
      // the beat map is shared: the server's copy wins when it is newer than what this device last saw
      if (bm.beatMap && bm.version > (metaRef.current.beat?.version ?? 0)) {
        const m = mapRef.current;
        const same = bm.beatMap.bpm === m.bpm && bm.beatMap.offsetSec === m.offsetSec && bm.beatMap.beatsPerBar === m.beatsPerBar;
        if (!same && metaRef.current.beat) setNotice('ค่าจังหวะเพลงถูกปรับจากเครื่องอื่น ใช้ค่าล่าสุดแล้ว');
        applyServerMap(bm.beatMap, bm.version);
      } else if (!bm.beatMap && !metaRef.current.beat) seed.current = true;
      downDone.current = true; setReady(true);
      retries.current = 0;
      finish();
      if (hasWork()) flush();
    } catch (e: any) {
      if (e.kind === 'auth') { setUser(null); setStatus('signedOut'); }
      else if (e.kind === 'network') { setStatus('offline'); setReady(true); scheduleRetry(); }
      else { setStatus('error'); setMessage(e.message || 'ดึงข้อมูลไม่สำเร็จ'); setReady(true); }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // On open: if someone is already signed in (this tab), pull first, then send anything waiting
  useEffect(() => { if (api.getToken()) syncDown(); }, [syncDown]);

  // Track what was edited, and schedule the autosave
  useEffect(() => {
    const m = metaRef.current;
    studio.sets.forEach((s, i) => {
      const h = hashOf(s, i);
      if (!m.sets[s.id]) {
        const edited = !initialIds.current.has(s.id) || loadHash.current.get(s.id) !== h;
        if (edited) touched.current.add(s.id);
      } else if (blocked.current.has(s.id) && !conflictsRef.current.some((c) => c.id === s.id) && h !== m.sets[s.id].hash) {
        blocked.current.delete(s.id); // edited again after a refusal: try again
      }
    });
    if (!api.getToken() || !downDone.current) return;
    if (conflictsRef.current.length) return;
    if (hasWork()) {
      setStatus((st) => (st === 'saving' || st === 'offline' ? st : 'pending'));
      if (autosaveRef.current) { if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => { flush(); }, DEBOUNCE_MS); }
    } else setStatus((st) => (st === 'pending' ? 'saved' : st));
  }, [studio, hasWork, flush]);

  useEffect(() => {
    const m = metaRef.current;
    if (!m.beat) { if (downDone.current) beatTouched.current = true; }
    if (!api.getToken() || !downDone.current || conflictsRef.current.length) return;
    if (hasWork()) {
      setStatus((st) => (st === 'saving' || st === 'offline' ? st : 'pending'));
      if (autosaveRef.current) { if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => { flush(); }, DEBOUNCE_MS); }
    }
  }, [map.bpm, map.offsetSec, map.beatsPerBar, hasWork, flush]);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  // a connection that comes back is the moment to try again
  useEffect(() => { const on = () => { if (api.getToken() && hasWork()) flush(); }; window.addEventListener('online', on); return () => window.removeEventListener('online', on); }, [hasWork, flush]);
  // leaving with unsaved work: ask first
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (api.getToken() && (running.current || hasWork() || conflictsRef.current.length)) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasWork]);

  const saveNow = useCallback(() => {
    if (!api.getToken()) { setStatus('signedOut'); return; }
    touched.current.add(studioRef.current.activeSetId);
    if (timer.current) clearTimeout(timer.current);
    blocked.current = new Set([...blocked.current].filter((id) => conflictsRef.current.some((c) => c.id === id)));
    flush();
  }, [flush]);

  // Ctrl/Cmd + S
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') { e.preventDefault(); saveNow(); } };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [saveNow]);

  const signIn = useCallback(async (email: string, password: string) => {
    const u = await api.login(email, password);
    setUser(u); setMessage('');
    await syncDown();
  }, [syncDown]);

  const signOutNow = useCallback(() => { api.signOut(); setUser(null); setStatus('signedOut'); setConflicts([]); blocked.current.clear(); downDone.current = false; }, []);

  const setAutosave = useCallback((on: boolean) => {
    setAutosaveState(on);
    try { localStorage.setItem(AUTO_KEY, on ? '1' : '0'); } catch { /* ignore */ }
    if (on && api.getToken() && hasWork()) { if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => { flush(); }, 300); }
  }, [flush, hasWork]);

  const resolve = useCallback((id: string, choice: 'mine' | 'theirs' | 'both') => {
    const c = conflictsRef.current.find((x) => x.id === id);
    if (!c) return;
    const cur = studioRef.current;
    const idx = cur.sets.findIndex((s) => s.id === id);
    const mine = cur.sets[idx];
    const dropConflict = () => { blocked.current.delete(id); conflictsRef.current = conflictsRef.current.filter((x) => x.id !== id); setConflicts((cs) => cs.filter((x) => x.id !== id)); };
    const takeTheirs = () => {
      if (c.remote) { const r = c.remote; setStudio((s) => ({ ...s, sets: s.sets.map((x) => (x.id === id ? r.data : x)) })); setMeta(id, r.version, hashOf(r.data, Math.max(0, idx))); }
      else { dropMeta(id); setStudio((s) => { const sets = s.sets.filter((x) => x.id !== id); return sets.length ? { sets, activeSetId: sets.some((x) => x.id === s.activeSetId) ? s.activeSetId : sets[0].id } : s; }); }
    };
    if (choice === 'theirs') takeTheirs();
    else if (choice === 'mine') {
      if (c.remote) setMeta(id, c.remote.version, hashOf(c.remote.data, Math.max(0, idx))); // now "unsaved changes on top of their version"
      else { dropMeta(id); touched.current.add(id); }
    } else if (mine) {
      const copy: ChallengeSet = { ...mine, id: uid('set'), title: `${mine.title || mine.episode} (ของฉัน)`, challenges: mine.challenges.map((ch) => ({ ...ch, id: uid('ch') })) };
      takeTheirs();
      touched.current.add(copy.id);
      setStudio((s) => ({ ...s, sets: [...s.sets, copy] }));
    }
    dropConflict();
    setTimeout(() => { if (!conflictsRef.current.filter((x) => x.id !== id).length && api.getToken()) flush(); }, 50);
  }, [flush, setStudio]);

  const history = useCallback((id: string): Promise<HistoryItem[]> => api.listHistory(id).then((r) => r.history), []);
  /** Puts an earlier version into the studio as an ordinary edit (so it is saved as a new version, and nothing is lost). */
  const restore = useCallback(async (id: string, hid: number) => {
    const r = await api.getHistory(id, hid);
    setStudio((s) => ({ ...s, sets: s.sets.map((x) => (x.id === id ? { ...r.data, id } : x)) }));
  }, [setStudio]);

  const localOnly = studio.sets.filter((s) => !metaRef.current.sets[s.id]).length;

  return { ready, user, status, message, notice, clearNotice: () => setNotice(''), autosave, setAutosave, savedAt, conflicts, resolve, saveNow, signIn, signOut: signOutNow, history, restore, localOnly };
}
