import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BeatClock } from './beatClock';
import type { BeatMap } from './beatClock';
import { AudioEngine } from './audioEngine';
import Stage from './Stage';
import { DEFAULT_BEATMAP, DEFAULT_SLOTS } from './config';
import audioUrl from '../../assets/audio/Kidsanuk_1234.wav?url';

type Status = 'loading' | 'ready' | 'playing' | 'paused' | 'ended' | 'error';

const fmt = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;

/**
 * Step-2 demo: the real song, the BeatClock, the stage and a tuning panel, all on one page.
 *
 * It exists to answer one question by ear and eye before anything else is built on top: do the numbers and
 * the pop land on the drum? The metronome puts a click on every beat of the grid (higher on the "1"), so a
 * mis-set offset is audible at once, and the nudge buttons move it in 1/10/50 ms steps.
 */
const KidsanukDemo: React.FC = () => {
  const [map, setMap] = useState<BeatMap>(DEFAULT_BEATMAP);
  const clock = useMemo(() => new BeatClock(DEFAULT_BEATMAP), []);
  const [engine, setEngine] = useState<AudioEngine | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [progress, setProgress] = useState({ f: 0, phase: 'download' as 'download' | 'decode' });
  const [pos, setPos] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [metro, setMetro] = useState(false);
  const [sub, setSub] = useState(false);
  const [volume, setVolume] = useState(0.9);
  const [metroVol, setMetroVol] = useState(0.5);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const rd = useRef<Record<string, HTMLElement | null>>({});
  const lastReadout = useRef(0);
  const engineRef = useRef<AudioEngine | null>(null);
  engineRef.current = engine;

  useEffect(() => {
    let e: AudioEngine;
    try { e = new AudioEngine(); } catch (err: any) { setStatus('error'); setError('เบราว์เซอร์นี้ไม่รองรับเสียง (Web Audio)'); return; }
    setEngine(e);
    // Dev only: ?src= swaps the song (the sync tests use a click track whose onsets are known exactly), and
    // __kk exposes the engine and clock to those tests. Neither exists in a production build.
    let songUrl = audioUrl;
    if (import.meta.env.DEV) {
      songUrl = new URLSearchParams(window.location.search).get('src') || audioUrl;
      (window as any).__kk = { engine: e, clock };
    }
    e.onEnded(() => setStatus('ended'));
    e.load(songUrl, (f, phase) => setProgress({ f, phase }))
      .then(() => setStatus('ready'))
      .catch((err) => { setStatus('error'); setError(String(err?.message || err)); });
    return () => e.destroy();
  }, []);

  const update = useCallback((patch: Partial<BeatMap>) => {
    setMap((m) => {
      const next = { ...m, ...patch };
      clock.setMap(next);
      return next;
    });
    engineRef.current?.refreshMetronome();
  }, [clock]);

  const play = async () => { if (!engine) return; await engine.play(status === 'ended' ? 0 : undefined); setStatus('playing'); };
  const pause = () => { engine?.pause(); setStatus('paused'); };
  const toggle = () => { if (status === 'playing') pause(); else if (status === 'ready' || status === 'paused' || status === 'ended') play(); };
  const seek = async (s: number) => { await engine?.seek(s); };

  useEffect(() => {
    if (!engine) return;
    engine.setMetronome(metro, () => clock.map);
  }, [metro, engine, clock]);
  useEffect(() => { if (engine) { engine.metroSubdivide = sub; engine.refreshMetronome(); } }, [sub, engine]);
  useEffect(() => { engine?.setVolume(volume); }, [volume, engine]);
  useEffect(() => { engine?.setMetronomeVolume(metroVol); }, [metroVol, engine]);

  // Space = play/pause, arrows = back/forward one bar
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const t = ev.target as HTMLElement;
      if (t && /INPUT|TEXTAREA|SELECT/.test(t.tagName) && (t as HTMLInputElement).type !== 'range') return;
      if (ev.code === 'Space') { ev.preventDefault(); toggle(); }
      else if (ev.code === 'ArrowRight' || ev.code === 'ArrowLeft') {
        const e = engineRef.current; if (!e) return;
        const bar = (60 / clock.map.bpm) * clock.map.beatsPerBar;
        e.seek(e.songTime() + (ev.code === 'ArrowRight' ? bar : -bar));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const onFrame = useCallback((p: ReturnType<BeatClock['position']>, heard: number, fps: number) => {
    const now = performance.now();
    if (now - lastReadout.current < 100) return; // readouts at 10 Hz; the stage itself runs every frame
    lastReadout.current = now;
    const set = (k: string, v: string) => { const el = rd.current[k]; if (el && el.textContent !== v) el.textContent = v; };
    set('time', `${fmt(heard)} / ${fmt(engineRef.current?.duration ?? 0)}`);
    set('beat', p.beat < 0 ? '—' : `${p.beatIndex + 1}`);
    set('bar', p.beat < 0 ? '—' : `ห้อง ${p.bar + 1} · บีต ${p.beatInBar + 1}`);
    set('section', p.section >= 0 ? clock.map.sections[p.section].name : '—');
    set('fps', fps.toFixed(0));
    const lat = engineRef.current ? engineRef.current.latencySec() * 1000 : 0;
    set('lat', lat ? `${lat.toFixed(0)} ms` : 'ไม่ทราบ');
    if (!dragging) setPos(heard);
  }, [clock, dragging]);

  const period = 60 / map.bpm;
  const copyJson = async () => {
    try { await navigator.clipboard.writeText(JSON.stringify({ bpm: +map.bpm.toFixed(3), offsetSec: +map.offsetSec.toFixed(3), latencyMs: map.latencyMs ?? 0, beatsPerBar: map.beatsPerBar, durationSec: map.durationSec, sections: map.sections }, null, 2)); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard blocked */ }
  };

  const nudge = (ms: number) => update({ offsetSec: +(map.offsetSec + ms / 1000).toFixed(4) });
  // Move the "1" to the next beat of the bar (the audio alone cannot tell which of 4 is the bar's start).
  const shiftBar = (dir: 1 | -1) => {
    const span = period * map.beatsPerBar;
    let o = map.offsetSec + dir * period;
    while (o < 0) o += span;
    while (o >= span) o -= span;
    update({ offsetSec: +o.toFixed(4) });
  };

  const btn = 'rounded-lg border border-white/30 bg-white/10 px-3 py-2 text-sm font-semibold text-white active:scale-95';

  return (
    <div className="fixed inset-0 flex flex-col bg-[#0b1020] text-white md:flex-row">
      <div className="relative min-h-0 flex-1">
        <Stage slots={DEFAULT_SLOTS} clock={clock} engine={engine} onFrame={onFrame} />

        {status !== 'playing' && status !== 'paused' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/55 px-6 text-center">
            {status === 'loading' && (
              <>
                <p className="text-xl font-bold">กำลังโหลดเพลง…</p>
                <div className="h-3 w-64 overflow-hidden rounded-full bg-white/20">
                  <div className="h-full bg-amber-300 transition-all" style={{ width: `${Math.round(progress.f * 100)}%` }} />
                </div>
                <p className="text-sm opacity-80">{progress.phase === 'download' ? 'ดาวน์โหลด' : 'เตรียมเสียง'} {Math.round(progress.f * 100)}%</p>
              </>
            )}
            {(status === 'ready' || status === 'ended') && (
              <button onClick={play} className="rounded-full bg-amber-300 px-10 py-5 text-2xl font-extrabold text-slate-900 shadow-lg active:scale-95">
                {status === 'ended' ? 'เล่นอีกครั้ง' : 'แตะเพื่อเริ่ม'}
              </button>
            )}
            {status === 'error' && <p className="text-lg font-bold text-red-300">เล่นไม่ได้: {error}</p>}
          </div>
        )}
      </div>

      <aside className="w-full shrink-0 overflow-y-auto bg-[#111936] p-4 text-sm md:w-[360px]">
        <h1 className="mb-3 text-lg font-extrabold">ทดลองจังหวะ · คิดสนุก 1 2 3 4</h1>

        <div className="mb-3 flex gap-2">
          <button className={btn} onClick={toggle} disabled={status === 'loading' || status === 'error'}>{status === 'playing' ? '⏸ หยุด' : '▶ เล่น'}</button>
          <button className={btn} onClick={() => seek(0)}>⏮ เริ่มใหม่</button>
        </div>

        <input
          type="range" min={0} max={map.durationSec} step={0.01} value={pos} aria-label="เลื่อนเวลาเพลง"
          className="w-full"
          onChange={(e) => { setDragging(true); setPos(parseFloat(e.target.value)); }}
          onPointerUp={(e) => { seek(parseFloat((e.target as HTMLInputElement).value)); setDragging(false); }}
          onKeyUp={(e) => { if (e.key.startsWith('Arrow')) { seek(parseFloat((e.target as HTMLInputElement).value)); setDragging(false); } }}
        />
        <div className="mb-3 flex justify-between text-xs opacity-80">
          {map.sections.map((s) => <button key={s.name} className="underline" onClick={() => seek(s.startSec)}>{s.name}</button>)}
        </div>

        <dl className="mb-4 grid grid-cols-2 gap-x-3 gap-y-1 rounded-lg bg-black/25 p-3 text-xs">
          <dt className="opacity-70">เวลาเพลง</dt><dd ref={(el) => { rd.current.time = el; }} className="font-mono">—</dd>
          <dt className="opacity-70">บีตที่</dt><dd ref={(el) => { rd.current.beat = el; }} className="font-mono">—</dd>
          <dt className="opacity-70">ตำแหน่ง</dt><dd ref={(el) => { rd.current.bar = el; }} className="font-mono">—</dd>
          <dt className="opacity-70">ท่อน</dt><dd ref={(el) => { rd.current.section = el; }} className="font-mono">—</dd>
          <dt className="opacity-70">เฟรมเรต</dt><dd ref={(el) => { rd.current.fps = el; }} className="font-mono">—</dd>
          <dt className="opacity-70">ความหน่วงที่เบราว์เซอร์รายงาน</dt><dd ref={(el) => { rd.current.lat = el; }} className="font-mono">—</dd>
        </dl>

        <h2 className="mb-2 font-bold">ตรวจจังหวะด้วยหู</h2>
        <label className="mb-2 flex items-center gap-2">
          <input type="checkbox" checked={metro} onChange={(e) => setMetro(e.target.checked)} />
          เสียงคลิกทุกบีต (สูงกว่าที่เลข 1) — ถ้าคลิกตรงกับกลอง แปลว่าตั้งค่าถูก
        </label>
        <label className="mb-2 flex items-center gap-2">
          <input type="checkbox" checked={sub} onChange={(e) => setSub(e.target.checked)} /> คลิกครึ่งบีตด้วย
        </label>
        <label className="mb-3 block text-xs opacity-90">ดังของคลิก
          <input type="range" min={0} max={1} step={0.05} value={metroVol} onChange={(e) => setMetroVol(parseFloat(e.target.value))} className="w-full" />
        </label>

        <h2 className="mb-2 font-bold">ปรับค่า (ใช้กับเวทีทันที)</h2>
        <label className="mb-2 block">BPM
          <input type="number" step={0.01} value={map.bpm} onChange={(e) => update({ bpm: parseFloat(e.target.value) || map.bpm })}
            className="ml-2 w-28 rounded bg-white/10 px-2 py-1 font-mono" />
        </label>
        <label className="mb-1 block">ตำแหน่งบีตแรก (วินาที)
          <input type="number" step={0.001} value={map.offsetSec} onChange={(e) => update({ offsetSec: parseFloat(e.target.value) || 0 })}
            className="ml-2 w-28 rounded bg-white/10 px-2 py-1 font-mono" />
        </label>
        <div className="mb-2 flex flex-wrap gap-1">
          {[-50, -10, -1, 1, 10, 50].map((v) => <button key={v} className={btn + ' !px-2 !py-1 font-mono'} onClick={() => nudge(v)}>{v > 0 ? '+' : ''}{v} ms</button>)}
        </div>
        <div className="mb-3 flex gap-2">
          <button className={btn} onClick={() => shiftBar(-1)}>◀ เลข 1 ย้ายถอย 1 บีต</button>
          <button className={btn} onClick={() => shiftBar(1)}>ไปบีตถัดไป ▶</button>
        </div>
        <label className="mb-3 block">ชดเชยความหน่วง (ms) <span className="font-mono">{map.latencyMs ?? 0}</span>
          <input type="range" min={-200} max={500} step={5} value={map.latencyMs ?? 0} onChange={(e) => update({ latencyMs: parseInt(e.target.value, 10) })} className="w-full" />
          <span className="text-xs opacity-70">ใช้เมื่อเสียงออกบลูทูธหรือทีวีช้ากว่าภาพ: เพิ่มค่าให้เอฟเฟกต์ช้าลงตาม</span>
        </label>
        <label className="mb-3 block">ระดับเสียงเพลง
          <input type="range" min={0} max={1} step={0.05} value={volume} onChange={(e) => setVolume(parseFloat(e.target.value))} className="w-full" />
        </label>

        <button className={btn + ' w-full'} onClick={copyJson}>{copied ? 'คัดลอกแล้ว ✓' : 'คัดลอกค่า Beat Map (JSON)'}</button>
        <p className="mt-3 text-xs leading-relaxed opacity-70">
          ค่าเริ่มต้นวัดจากไฟล์เพลงจริง: 78.26 BPM, บีตแรก ≈ 0.724 วินาที เสียงพื้นฐานแยกไม่ออกว่าบีตไหนคือ "1" ของห้อง (กลองหนักทั้งบีต 1 และ 3) ให้ฟังเสียงคลิกแล้วกด "ไปบีตถัดไป" จนเลข 1 ตรงที่ทีมต้องการ
        </p>
      </aside>
    </div>
  );
};

export default KidsanukDemo;
