import React, { useEffect, useRef, useState } from 'react';
import { BeatClock } from './beatClock';
import type { AudioEngine } from './audioEngine';
import { locate, timeline } from './model';
import { FxLayer, bounceAt, fxColor } from './effects';
import type { FxTheme } from './effects';
import { readableOn } from './config';
import { isLight } from './colors';
import type { ChallengeSet, Where } from './model';
import './kidsanuk.css';

export interface StageProps {
  set: ChallengeSet;
  /** The challenge to show while the music is not running (the one selected in the editor). */
  previewIndex: number;
  clock: BeatClock;
  engine: AudioEngine | null;
  /** Fired when the music moves to another challenge or to the intro/end, not every frame. */
  onWhere?: (w: Where) => void;
  onFrame?: (pos: ReturnType<BeatClock['position']>, heard: number, fps: number) => void;
  /** Sparkles / confetti / bubbles on the cell that is on. */
  fxTheme?: FxTheme;
  /** 0..1: how big the bounce and how many particles. */
  fxIntensity?: number;
  /** Drawn inside the frame (so it scales with it): the title slide and the ending. */
  children?: React.ReactNode;
}

/**
 * The stage looks like one of the show's slides: the episode on top, the challenge's colour grid in a white card,
 * and 1-2-3-4 underneath. The cell the music is on pops with a ring of light; every cell stays fully coloured because
 * the children read the colours ahead. All motion is driven from one animation-frame loop that asks the audio clock for the
 * time and BeatClock for the beat, and writes straight to the elements (React only re-renders when the challenge changes).
 */
const Stage: React.FC<StageProps> = ({ set, previewIndex, clock, engine, onWhere, onFrame, fxTheme = 'sparkle', fxIntensity = 0.8, children }) => {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const tileRefs = useRef<(HTMLDivElement | null)[]>([]);
  const numRefs = useRef<(HTMLDivElement | null)[]>([]);
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [shown, setShown] = useState(previewIndex);
  const shownRef = useRef(previewIndex);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fxRef = useRef<FxLayer | null>(null);
  const uPx = useRef(6);
  const live = useRef({ set, previewIndex, onWhere, onFrame, fxTheme, fxIntensity });
  live.current = { set, previewIndex, onWhere, onFrame, fxTheme, fxIntensity };

  // while the music is stopped the stage follows the editor's selection
  useEffect(() => {
    if (!engine || (!engine.playing && engine.songTime() < 0.01)) { shownRef.current = previewIndex; setShown(previewIndex); }
  }, [previewIndex, engine, set.id]);

  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const fx = canvasRef.current ? new FxLayer(canvasRef.current) : null;
    fxRef.current = fx;
    const apply = () => {
      const h = el.getBoundingClientRect().height;
      el.style.setProperty('--u', `${h / 100}px`);
      uPx.current = h / 100;
      if (fx) { fx.u = h / 100; fx.resize(); }
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => { ro.disconnect(); fxRef.current = null; };
  }, []);

  useEffect(() => {
    let raf = 0, lastNow = performance.now(), fps = 60;
    let lastKey = '';
    let lastActive = -1, lastActiveKey = '';
    const reduced = typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastNow) / 1000);
      fps += (1000 / Math.max(1, now - lastNow) - fps) * 0.05;
      lastNow = now;
      const { set: s, previewIndex: pv } = live.current;
      const heard = engine ? engine.heardTime() : 0;
      const musicOn = !!engine && (engine.playing || engine.songTime() > 0.01);
      const pos = clock.position(heard);
      const tl = timeline(s);
      const w = locate(s, tl, pos.beatIndex);

      // which challenge to show: the one the music is in, else the editor's pick. During the rest between two challenges
      // it is the NEXT one (so the children can look at the new colours while 1-2-3-4 counts them in), unless the set says to hold.
      let want = pv;
      if (musicOn) {
        if (w.state === 'intro') want = 0;
        else if (w.state === 'rest') want = s.gapShowsNext !== false ? w.next : w.challenge;
        else want = w.challenge;
      }
      if (want !== shownRef.current && want < s.challenges.length) { shownRef.current = want; setShown(want); }
      const key = musicOn ? `${w.state}:${w.challenge}` : 'idle';
      if (key !== lastKey) { lastKey = key; if (musicOn) live.current.onWhere?.(w); }

      const ch = s.challenges[shownRef.current];
      const active = musicOn && w.state === 'play' && w.challenge === shownRef.current ? w.cell : -1;
      const sinceBeat = pos.phase * clock.period;
      const POP = 0.25;
      const pop = sinceBeat < POP ? Math.sin(Math.PI * Math.pow(sinceBeat / POP, 0.6)) : 0;
      if (ch) {
        const cols = ch.cols;
        // children who ask for less movement (the device's setting) get a calm version
        const intensity = reduced ? Math.min(0.25, live.current.fxIntensity) : live.current.fxIntensity;
        const theme: FxTheme = reduced ? 'minimal' : live.current.fxTheme;
        const u = uPx.current;
        const down = active >= 0 && active % cols === 0;
        const sign: 1 | -1 = active % 2 === 0 ? 1 : -1;
        for (let i = 0; i < ch.cells.length; i++) {
          const t = tileRefs.current[i];
          if (!t) continue;
          const on = i === active;
          if (on) {
            const b = bounceAt(sinceBeat, intensity, down, sign);
            t.style.transform = `translate3d(0, ${(b.y * u).toFixed(2)}px, 0) rotate(${b.rot.toFixed(2)}deg) scale(${b.sx.toFixed(4)}, ${b.sy.toFixed(4)})`;
          } else if (t.style.transform) t.style.transform = '';
          const st = on ? 'on' : active >= 0 && i < active ? 'past' : 'idle';
          if (t.dataset.state !== st) t.dataset.state = st;
        }
        // a new cell came on: give it its colour as a glow, and set off the sparkles and the ripple
        const aKey = `${ch.id}:${active}`;
        if (active >= 0 && aKey !== lastActiveKey) {
          const tEl = tileRefs.current[active], fEl = frameRef.current, fx = fxRef.current;
          if (tEl) {
            const fc = fxColor(ch.cells[active]);
            tEl.style.setProperty('--glow', fc);
            if (fx && fEl && sinceBeat < 0.2) {
              const r = tEl.getBoundingClientRect(), fr = fEl.getBoundingClientRect();
              fx.burst(r.left - fr.left + r.width / 2, r.top - fr.top + r.height / 2, fc, theme, intensity, down, Math.min(r.width, r.height), sinceBeat);
            }
          }
        }
        lastActive = active; lastActiveKey = active >= 0 ? aKey : '';
        // 1-2-3-4 pops on the cell being read, and also through the rest (a count-in), when no cell is lit
        const countCol = active >= 0 ? active % cols : musicOn && w.state === 'rest' ? w.restIndex % cols : -1;
        const activeCol = countCol;
        const activeRow = active >= 0 ? Math.floor(active / cols) : -1;
        const nb = bounceAt(sinceBeat, intensity, down, sign === 1 ? -1 : 1);
        for (let k = 0; k < cols; k++) {
          const nEl = numRefs.current[k];
          if (!nEl) continue;
          const on = k === activeCol;
          nEl.style.transform = on ? `translate3d(0, ${(nb.y * u * 0.7).toFixed(2)}px, 0) scale(${(1 + (nb.sx - 1) * 2.4).toFixed(4)})` : '';
          if ((nEl.dataset.on === '1') !== on) nEl.dataset.on = on ? '1' : '0';
          // while a cell is being read its number takes that cell's colour; during the count-in (or when off) it keeps the default
          const hex = on && active >= 0 ? fxColor(ch.cells[active]) : '';
          if ((nEl.dataset.c || '') !== hex) { nEl.dataset.c = hex; nEl.style.background = hex; nEl.style.color = hex ? readableOn(hex) : ''; }
        }
        for (let r = 0; r < ch.rows; r++) { const m = rowRefs.current[r]; if (m) m.dataset.on = r === activeRow ? '1' : '0'; }
      }
      const fxl = fxRef.current;
      if (fxl) { fxl.update(dt); fxl.draw(); }
      live.current.onFrame?.(pos, heard, fps);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [clock, engine]);

  const ch = set.challenges[Math.min(shown, Math.max(0, set.challenges.length - 1))];
  const total = set.challenges.length;

  return (
    <div className="kk-letterbox">
      <div className="kk-frame" ref={frameRef}>
        <div className="kk-blobs" aria-hidden="true" />
        <header className="kk-head">
          <div className="kk-logo">คิดสนุก <span>1 2 3 4</span></div>
          <div className="kk-eptitle"><b>{set.episode}</b>{set.title ? ` : ${set.title}` : ''}</div>
          <div className="kk-count">{total ? `${Math.min(shown + 1, total)}/${total}` : ''}</div>
        </header>
        {ch ? (
          <>
            {ch.title && <div className="kk-chtitle">{ch.title}</div>}
            <div className="kk-board-wrap">
              <div className="kk-board" style={{ ['--cols' as any]: ch.cols, ['--rows' as any]: ch.rows }}>
                {Array.from({ length: ch.rows }, (_, r) => (
                  <div key={r} className="kk-rowmark" ref={(el) => { rowRefs.current[r] = el; }} data-on="0" aria-hidden="true">▶</div>
                ))}
                <div className="kk-grid">
                  {ch.cells.map((hex, i) => (
                    <div key={`${ch.id}-${i}`} ref={(el) => { tileRefs.current[i] = el; }} className="kk-tile" data-state="idle"
                      data-light={isLight(hex) ? '1' : '0'} style={{ background: hex }} />
                  ))}
                </div>
              </div>
              <div className="kk-nums" style={{ ['--cols' as any]: ch.cols, ['--rows' as any]: ch.rows }}>
                {Array.from({ length: ch.cols }, (_, k) => (
                  <div key={k} ref={(el) => { numRefs.current[k] = el; }} className="kk-num" data-on="0">{k + 1}</div>
                ))}
              </div>
            </div>
          </>
        ) : (
          <div className="kk-empty">ยังไม่มีโจทย์ในชุดนี้</div>
        )}
        <canvas className="kk-fx" ref={canvasRef} aria-hidden="true" />
        {children}
      </div>
    </div>
  );
};

export default Stage;
