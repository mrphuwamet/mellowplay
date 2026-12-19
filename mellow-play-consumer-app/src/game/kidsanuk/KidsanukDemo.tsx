import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BeatClock } from './beatClock';
import type { BeatMap } from './beatClock';
import { AudioEngine } from './audioEngine';
import Stage from './Stage';
import StudioPanel from './StudioPanel';
import FullscreenBar from './FullscreenBar';
import SyncBar from './SyncBar';
import LoginGate from './LoginGate';
import { getToken } from './serverApi';
import { useServerSync } from './useServerSync';
import { Hooray, TitleCard } from './Overlays';
import { DEFAULT_BEATMAP } from './config';
import { FX_THEME_NAMES } from './effects';
import type { FxTheme } from './effects';
import { beatsInSong, challengeStartBeat, timeline } from './model';
import type { Where } from './model';
import { loadBeatMap, loadStudio, resetBeatMap, saveBeatMap, saveStudio } from './store';
import type { StudioState } from './store';
import audioUrl from '../../assets/audio/Kidsanuk_1234.wav?url';

type Status = 'loading' | 'ready' | 'playing' | 'paused' | 'ended' | 'error';

/** Beats of count-in before a challenge when the music jumps to it. */
const LEAD_BEATS = 4;
const fmt = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;

/**
 * The studio: the stage (slide-style board, title slide, "hooray" ending) beside the tools to choose, add, delete and
 * reorder challenges, paint their colours, and tune the beat map. Edits are kept in this browser at once, and (after signing
 * in with the CRM account) saved to the server automatically.
 */
const Studio: React.FC<{ onSignedOut: () => void }> = ({ onSignedOut }) => {
  const [studio, setStudioState] = useState<StudioState>(() => loadStudio());
  const [saveOk, setSaveOk] = useState(true);
  const [selected, setSelected] = useState(0);
  const [where, setWhere] = useState<Where | null>(null);
  const [follow, setFollow] = useState(true);
  // The tuned BPM / first beat / latency are remembered, so a reload does not undo the team's calibration.
  const initialMap = useMemo(() => loadBeatMap(), []);
  const [map, setMap] = useState<BeatMap>(initialMap);
  const clock = useMemo(() => new BeatClock(initialMap), [initialMap]);
  const [engine, setEngine] = useState<AudioEngine | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [started, setStarted] = useState(false);
  const [pos, setPos] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [metro, setMetro] = useState(false);
  const [sub, setSub] = useState(false);
  const [volume, setVolume] = useState(0.9);
  const [metroVol, setMetroVol] = useState(0.5);
  const [copied, setCopied] = useState(false);
  // effect style and strength, remembered on this device
  const [fx, setFx] = useState<{ theme: FxTheme; intensity: number }>(() => {
    try { const j = JSON.parse(localStorage.getItem('kk_fx_v1') || 'null'); if (j && j.theme in FX_THEME_NAMES && Number.isFinite(j.intensity)) return { theme: j.theme, intensity: Math.max(0, Math.min(1, j.intensity)) }; } catch { /* default */ }
    return { theme: 'sparkle', intensity: 0.8 };
  });
  useEffect(() => { try { localStorage.setItem('kk_fx_v1', JSON.stringify(fx)); } catch { /* blocked */ } }, [fx]);
  const rd = useRef<Record<string, HTMLElement | null>>({});
  const lastReadout = useRef(0);
  const engineRef = useRef<AudioEngine | null>(null);
  engineRef.current = engine;

  const set = studio.sets.find((s) => s.id === studio.activeSetId) ?? studio.sets[0];
  const tl = useMemo(() => timeline(set), [set]);
  const setRef = useRef(set); setRef.current = set;
  const tlRef = useRef(tl); tlRef.current = tl;
  const songBeats = beatsInSong(map.durationSec, map.offsetSec, map.bpm);

  const setStudio = useCallback((fn: (s: StudioState) => StudioState) => setStudioState((s) => fn(s)), []);
  useEffect(() => { setSaveOk(saveStudio(studio)); }, [studio]);
  useEffect(() => { saveBeatMap(map); }, [map]);
  // keep the selection inside the set when a set changes or shrinks
  useEffect(() => { if (selected > set.challenges.length - 1) setSelected(Math.max(0, set.challenges.length - 1)); }, [set, selected]);

  useEffect(() => {
    let e: AudioEngine;
    try { e = new AudioEngine(); } catch { setStatus('error'); setError('เบราว์เซอร์นี้ไม่รองรับเสียง (Web Audio)'); return; }
    setEngine(e);
    // Dev only: ?src= swaps the song (the sync tests use a click track with exactly known onsets); __kk exposes the engine and clock.
    let songUrl = audioUrl;
    if (import.meta.env.DEV) { songUrl = new URLSearchParams(window.location.search).get('src') || audioUrl; (window as any).__kk = { engine: e, clock }; }
    e.onEnded(() => setStatus('ended'));
    e.load(songUrl, (f) => setProgress(f))
      .then((b) => { setStatus('ready'); setMap((m) => { const next = { ...m, durationSec: +b.duration.toFixed(3) }; clock.setMap(next); return next; }); })
      .catch((err) => { setStatus('error'); setError(String(err?.message || err)); });
    return () => e.destroy();
  }, [clock]);

  const update = useCallback((patch: Partial<BeatMap>) => {
    setMap((m) => { const next = { ...m, ...patch }; clock.setMap(next); return next; });
    engineRef.current?.refreshMetronome();
  }, [clock]);

  // ---- saving on the server (sign in with the CRM account; edits are saved automatically) ----
  const mapUpdater = useCallback((fn: (m: BeatMap) => BeatMap) => {
    setMap((m) => { const next = fn(m); clock.setMap(next); return next; });
    engineRef.current?.refreshMetronome();
  }, [clock]);
  const sync = useServerSync({ studio, setStudio, map, setMap: mapUpdater });
  // the sign-in ran out or was removed: back to the sign-in page (unsaved edits stay on this device and are sent after signing in again)
  useEffect(() => { if (sync.status === 'signedOut') onSignedOut(); }, [sync.status, onSignedOut]);

  // ---- full screen --------------------------------------------------------------
  // The stage box (the picture plus the floating control bar) is what goes full screen, so the controls come with it.
  // Where the browser cannot do real full screen (iPhone Safari) the same box simply fills the page instead.
  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const [realFs, setRealFs] = useState(false);
  const [pseudoFs, setPseudoFs] = useState(false);
  const fs = realFs || pseudoFs;
  const [barVisible, setBarVisible] = useState(true);
  const barHold = useRef(false);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fsOn = useRef(false); fsOn.current = fs;

  const fsElement = () => (document as any).fullscreenElement || (document as any).webkitFullscreenElement || null;
  const enterFs = async () => {
    const el = stageBoxRef.current as any;
    if (!el) return;
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (req) { try { await req.call(el); return; } catch { /* refused: fall back to filling the page */ } }
    setPseudoFs(true);
  };
  const exitFs = async () => {
    if (fsElement()) { try { await ((document as any).exitFullscreen || (document as any).webkitExitFullscreen).call(document); } catch { /* ignore */ } }
    setPseudoFs(false);
  };
  const toggleFs = () => { if (fsOn.current) exitFs(); else enterFs(); };

  useEffect(() => {
    const sync = () => setRealFs(!!fsElement() && fsElement() === stageBoxRef.current);
    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('webkitfullscreenchange', sync);
    return () => { document.removeEventListener('fullscreenchange', sync); document.removeEventListener('webkitfullscreenchange', sync); };
  }, []);

  /** Show the bar, and (re)start the countdown that hides it again. */
  const poke = useCallback(() => {
    setBarVisible(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => { if (!barHold.current && fsOn.current) setBarVisible(false); }, 2000);
  }, []);
  // Hide at once (the hide button, or a tap on the picture). Mouse jitter right afterwards must not bring it straight back.
  const quietUntil = useRef(0);
  const hideBar = useCallback(() => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    barHold.current = false; quietUntil.current = Date.now() + 800;
    setBarVisible(false);
  }, []);
  const holdBar = useCallback((holding: boolean) => { barHold.current = holding; if (holding) poke(); }, [poke]);
  useEffect(() => { if (fs) poke(); else { setBarVisible(true); if (hideTimer.current) clearTimeout(hideTimer.current); } }, [fs, poke]);
  useEffect(() => () => { if (hideTimer.current) clearTimeout(hideTimer.current); }, []);

  // Keep the screen awake while the music plays (a TV or tablet would otherwise dim and sleep mid-song).
  useEffect(() => {
    let lock: any = null, gone = false;
    const acquire = async () => {
      try { if (status === 'playing' && 'wakeLock' in navigator && document.visibilityState === 'visible') { const l = await (navigator as any).wakeLock.request('screen'); if (gone) l.release?.().catch(() => {}); else lock = l; } } catch { /* not allowed or not supported */ }
    };
    acquire();
    const onVis = () => { if (document.visibilityState === 'visible') acquire(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { gone = true; document.removeEventListener('visibilitychange', onVis); lock?.release?.().catch(() => {}); };
  }, [status]);

  // ---- transport ----------------------------------------------------------------
  const startSecOf = (i: number) => Math.max(0, clock.timeOfBeat(challengeStartBeat(setRef.current, tlRef.current, i)) - LEAD_BEATS * clock.period);
  const play = async (from?: number) => { if (!engine) return; setStarted(true); await engine.play(from ?? (status === 'ended' ? 0 : undefined)); setStatus('playing'); };
  const pause = () => { engine?.pause(); setStatus('paused'); };
  const toggle = () => { if (status === 'playing') pause(); else if (status === 'ready' || status === 'paused' || status === 'ended') play(); };
  const seek = async (s: number) => { await engine?.seek(s); };
  const live = () => !!engineRef.current && (engineRef.current.playing || engineRef.current.songTime() > 0.01);

  /** Choose a challenge. If the music is running (or paused part-way) it jumps there; otherwise it just shows the grid. */
  const choose = useCallback((i: number) => {
    setSelected(i);
    if (live()) engineRef.current?.seek(startSecOf(i));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clock]);
  const playFrom = (i: number) => { setSelected(i); play(startSecOf(i)); };
  /** From the very start of the song (0:00), not from challenge 1's count-in. */
  const restart = () => { setWhere(null); setSelected(0); play(0); };

  const onWhere = useCallback((w: Where) => {
    setWhere(w);
    if (!follow) return;
    if (w.state === 'play') setSelected(w.challenge);
    else if (w.state === 'rest') setSelected(setRef.current.gapShowsNext !== false ? w.next : w.challenge);
  }, [follow]);

  useEffect(() => { if (engine) engine.setMetronome(metro, () => clock.map); }, [metro, engine, clock]);
  useEffect(() => { if (engine) { engine.metroSubdivide = sub; engine.refreshMetronome(); } }, [sub, engine]);
  useEffect(() => { engine?.setVolume(volume); }, [volume, engine]);
  useEffect(() => { engine?.setMetronomeVolume(metroVol); }, [metroVol, engine]);

  // Space = play/pause, left/right = previous/next challenge
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const t = ev.target as HTMLElement;
      const onRange = !!t && t.tagName === 'INPUT' && (t as HTMLInputElement).type === 'range';
      if (t && /INPUT|TEXTAREA|SELECT/.test(t.tagName) && !onRange) return;
      if (ev.code === 'Space') { ev.preventDefault(); toggle(); }
      else if (ev.code === 'Home') { ev.preventDefault(); restart(); }
      else if (ev.code === 'KeyF') { ev.preventDefault(); toggleFs(); }
      else if (ev.code === 'Escape' && pseudoFs) { ev.preventDefault(); exitFs(); }
      if (fsOn.current) poke();
      // (a focused slider uses the arrows itself; Alt + arrows belong to the editor's own shortcuts)
      else if ((ev.code === 'ArrowRight' || ev.code === 'ArrowLeft') && !onRange && !ev.altKey) {
        const n = setRef.current.challenges.length; if (!n) return;
        choose(Math.max(0, Math.min(n - 1, selected + (ev.code === 'ArrowRight' ? 1 : -1))));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const onFrame = useCallback((p: ReturnType<BeatClock['position']>, heard: number, fps: number) => {
    const now = performance.now();
    if (now - lastReadout.current < 100) return;
    lastReadout.current = now;
    const put = (k: string, v: string) => { const el = rd.current[k]; if (el && el.textContent !== v) el.textContent = v; };
    put('time', `${fmt(heard)} / ${fmt(engineRef.current?.duration ?? 0)}`);
    put('beat', p.beat < 0 ? '—' : `${p.beatIndex + 1}`);
    put('fps', fps.toFixed(0));
    const lat = engineRef.current ? engineRef.current.latencySec() * 1000 : 0;
    put('lat', lat ? `${lat.toFixed(0)} ms` : 'ไม่ทราบ');
    if (!dragging) setPos(heard);
  }, [dragging]);

  const period = 60 / map.bpm;
  const celebrating = where?.state === 'end' && started;
  const playingIndex = where?.state === 'play' ? where.challenge : -1;
  const btn = 'rounded-lg border border-white/30 bg-white/10 px-3 py-2 text-sm font-semibold text-white active:scale-95 disabled:opacity-40';
  const nudge = (ms: number) => update({ offsetSec: +(map.offsetSec + ms / 1000).toFixed(4) });
  const shiftBar = (dir: 1 | -1) => { const span = period * map.beatsPerBar; let o = map.offsetSec + dir * period; while (o < 0) o += span; while (o >= span) o -= span; update({ offsetSec: +o.toFixed(4) }); };
  const copyJson = async () => {
    try { await navigator.clipboard.writeText(JSON.stringify({ bpm: +map.bpm.toFixed(3), offsetSec: +map.offsetSec.toFixed(3), latencyMs: map.latencyMs ?? 0, beatsPerBar: map.beatsPerBar, durationSec: map.durationSec, sections: map.sections }, null, 2)); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard blocked */ }
  };

  return (
    <div className="fixed inset-0 flex flex-col bg-[#1b1530] text-white md:flex-row">
      {!sync.ready && <div className="absolute inset-0 z-[90] flex items-center justify-center bg-[#1b1530] text-lg font-bold" role="status" data-testid="loading-server">กำลังโหลดชุดโจทย์จากเซิร์ฟเวอร์…</div>}
      <div
        ref={stageBoxRef}
        className={(pseudoFs ? 'fixed inset-0 z-50 ' : 'relative min-h-0 flex-1 ') + 'bg-[#1b1530]'}
        style={{ cursor: fs && !barVisible ? 'none' : undefined }}
        onPointerMove={() => { if (fsOn.current && Date.now() > quietUntil.current) poke(); }}
        onPointerDown={() => { if (fsOn.current) { if (barVisible) hideBar(); else poke(); } }}
        onDoubleClick={toggleFs}
      >
        <Stage set={set} previewIndex={selected} clock={clock} engine={engine} onWhere={onWhere} onFrame={onFrame} fxTheme={fx.theme} fxIntensity={fx.intensity}>
          {!started && <TitleCard set={set} status={status === 'error' ? 'error' : status === 'loading' ? 'loading' : 'ready'} progress={progress} error={error} onStart={() => play(0)} />}
          {celebrating && <Hooray image={set.celebrationImage} onReplay={restart} />}
        </Stage>

        {!fs && (
          <button
            onClick={toggleFs} aria-label="เต็มจอ" title="เต็มจอ (F หรือดับเบิลคลิกที่เวที)"
            className="absolute right-3 top-3 z-30 flex h-11 w-11 items-center justify-center rounded-xl bg-black/45 text-xl text-white opacity-60 backdrop-blur hover:opacity-100"
          >⛶</button>
        )}

        {fs && (
          <FullscreenBar
            visible={barVisible} playing={status === 'playing'} canPlay={status !== 'loading' && status !== 'error'}
            pos={pos} duration={map.durationSec} selected={selected} count={set.challenges.length} playingIndex={playingIndex} volume={volume}
            onSeekPreview={(v) => { setDragging(true); setPos(v); }}
            onSeekCommit={(v) => { seek(v); setDragging(false); }}
            onChoose={choose} onToggle={toggle} onRestart={restart} onVolume={setVolume} onExit={exitFs} onHold={holdBar} onHide={hideBar}
          />
        )}
      </div>

      <aside className={'w-full shrink-0 overflow-y-auto bg-[#241b45] p-4 text-sm md:w-[400px]' + (pseudoFs ? ' hidden' : '')} aria-label="เครื่องมือ">
        <h1 className="mb-3 text-lg font-extrabold">สตูดิโอ · คิดสนุก 1 2 3 4</h1>

        <SyncBar user={sync.user} status={sync.status} message={sync.message} notice={sync.notice} onClearNotice={sync.clearNotice}
          autosave={sync.autosave} onAutosave={sync.setAutosave} savedAt={sync.savedAt} conflicts={sync.conflicts} onResolve={sync.resolve}
          onSave={sync.saveNow} onSignIn={sync.signIn} onSignOut={sync.signOut} loadHistory={sync.history} onRestore={sync.restore}
          activeSetId={set.id} activeSetName={set.title || set.episode} localOnly={sync.localOnly} />

        <div className="mb-2 flex flex-wrap gap-2">
          <button className={btn} onClick={toggle} disabled={status === 'loading' || status === 'error'}>{status === 'playing' ? '⏸ หยุด' : '▶ เล่น'}</button>
          <button className={btn} onClick={restart} disabled={status === 'loading' || status === 'error'} title="เริ่มเพลงใหม่ที่ 0:00 (ปุ่ม Home)">⏮ เริ่มใหม่ (0:00)</button>
          <button className={btn} onClick={() => playFrom(selected)} disabled={status === 'loading' || status === 'error'}>▶ เล่นจากข้อ {selected + 1}</button>
          <button className={btn} onClick={toggleFs} title="เต็มจอ (ปุ่ม F)">⛶ เต็มจอ</button>
        </div>
        <div className="mb-3">
          <input type="range" min={0} max={map.durationSec} step={0.01} value={pos} aria-label="เลื่อนเวลาเพลง" className="w-full"
            onChange={(e) => { setDragging(true); setPos(parseFloat(e.target.value)); }}
            onPointerUp={(e) => { seek(parseFloat((e.target as HTMLInputElement).value)); setDragging(false); }}
            onKeyUp={(e) => { if (e.key.startsWith('Arrow')) { seek(parseFloat((e.target as HTMLInputElement).value)); setDragging(false); } }} />
          <div className="-mt-1 text-right font-mono text-xs opacity-80" ref={(el) => { rd.current.time = el; }}>0:00.00 / 0:00.00</div>
        </div>
        <div className="mb-3 rounded-lg bg-black/20 p-2 text-xs">
          <div className="mb-1 flex items-center gap-2"><span>เอฟเฟกต์ตอนโฟกัส</span>
            <select value={fx.theme} onChange={(e) => setFx((f) => ({ ...f, theme: e.target.value as FxTheme }))} className="rounded bg-white/10 px-1 py-1" aria-label="ธีมเอฟเฟกต์">
              {(Object.keys(FX_THEME_NAMES) as FxTheme[]).map((k) => <option key={k} value={k} className="text-black">{FX_THEME_NAMES[k]}</option>)}
            </select></div>
          <label className="flex items-center gap-2">ความแรง <span className="w-9 font-mono">{Math.round(fx.intensity * 100)}%</span>
            <input type="range" min={0} max={100} step={5} value={Math.round(fx.intensity * 100)} aria-label="ความแรงเอฟเฟกต์" className="flex-1" onChange={(e) => setFx((f) => ({ ...f, intensity: parseInt(e.target.value, 10) / 100 }))} /></label>
        </div>
        <label className="mb-3 flex items-center gap-2 text-xs opacity-90"><input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> ให้รายการโจทย์เลื่อนตามเพลง</label>

        <StudioPanel studio={studio} setStudio={setStudio} selected={selected} onSelect={choose} playingIndex={playingIndex} songBeats={songBeats} saveOk={saveOk} />

        <details className="mt-4 rounded-lg bg-black/20 p-3">
          <summary className="cursor-pointer font-bold">จังหวะและเพลง (สำหรับผู้ดูแล)</summary>
          <div className="mt-3">
            <dl className="mb-3 grid grid-cols-2 gap-x-3 gap-y-1 rounded-lg bg-black/25 p-3 text-xs">
              <dt className="opacity-70">บีตที่</dt><dd ref={(el) => { rd.current.beat = el; }} className="font-mono">—</dd>
              <dt className="opacity-70">เฟรมเรต</dt><dd ref={(el) => { rd.current.fps = el; }} className="font-mono">—</dd>
              <dt className="opacity-70">ความหน่วงที่เบราว์เซอร์รายงาน</dt><dd ref={(el) => { rd.current.lat = el; }} className="font-mono">—</dd>
            </dl>
            <label className="mb-2 flex items-center gap-2"><input type="checkbox" checked={metro} onChange={(e) => setMetro(e.target.checked)} /> เสียงคลิกทุกบีต (สูงกว่าที่เลข 1)</label>
            <label className="mb-2 flex items-center gap-2"><input type="checkbox" checked={sub} onChange={(e) => setSub(e.target.checked)} /> คลิกครึ่งบีตด้วย</label>
            <label className="mb-3 block text-xs">ดังของคลิก <input type="range" min={0} max={1} step={0.05} value={metroVol} onChange={(e) => setMetroVol(parseFloat(e.target.value))} className="w-full" /></label>
            <label className="mb-2 block">BPM <input type="number" step={0.01} value={map.bpm} onChange={(e) => update({ bpm: parseFloat(e.target.value) || map.bpm })} className="ml-2 w-28 rounded bg-white/10 px-2 py-1 font-mono" /></label>
            <label className="mb-1 block">ตำแหน่งบีตแรก (วินาที) <input type="number" step={0.001} value={map.offsetSec} onChange={(e) => update({ offsetSec: parseFloat(e.target.value) || 0 })} className="ml-2 w-28 rounded bg-white/10 px-2 py-1 font-mono" /></label>
            <div className="mb-2 flex flex-wrap gap-1">{[-50, -10, -1, 1, 10, 50].map((v) => <button key={v} className={btn + ' !px-2 !py-1 font-mono'} onClick={() => nudge(v)}>{v > 0 ? '+' : ''}{v} ms</button>)}</div>
            <div className="mb-3 flex gap-2"><button className={btn} onClick={() => shiftBar(-1)}>◀ เลข 1 ถอย 1 บีต</button><button className={btn} onClick={() => shiftBar(1)}>ถัดไป ▶</button></div>
            <label className="mb-3 block">ชดเชยความหน่วง (ms) <span className="font-mono">{map.latencyMs ?? 0}</span>
              <input type="range" min={-200} max={500} step={5} value={map.latencyMs ?? 0} onChange={(e) => update({ latencyMs: parseInt(e.target.value, 10) })} className="w-full" />
              <span className="text-xs opacity-70">เสียงออกบลูทูธ/ทีวีช้ากว่าภาพ: เพิ่มค่านี้ให้ภาพช้าลงตาม</span></label>
            <label className="mb-3 block">ระดับเสียงเพลง <input type="range" min={0} max={1} step={0.05} value={volume} onChange={(e) => setVolume(parseFloat(e.target.value))} className="w-full" /></label>
            <button className={btn + ' mb-2 w-full'} onClick={copyJson}>{copied ? 'คัดลอกแล้ว ✓' : 'คัดลอกค่า Beat Map (JSON)'}</button>
            <button className={btn + ' w-full'} onClick={() => { resetBeatMap(); update({ bpm: DEFAULT_BEATMAP.bpm, offsetSec: DEFAULT_BEATMAP.offsetSec, latencyMs: 0 }); }}>คืนค่าเริ่มต้น ({DEFAULT_BEATMAP.bpm} BPM · {DEFAULT_BEATMAP.offsetSec} s)</button>
          </div>
        </details>
      </aside>
    </div>
  );
};

/** The studio, behind a sign-in. */
const KidsanukDemo: React.FC = () => {
  const [authed, setAuthed] = useState(() => !!getToken());
  const out = useCallback(() => setAuthed(false), []);
  return authed ? <Studio onSignedOut={out} /> : <LoginGate onDone={() => setAuthed(true)} />;
};

export default KidsanukDemo;
