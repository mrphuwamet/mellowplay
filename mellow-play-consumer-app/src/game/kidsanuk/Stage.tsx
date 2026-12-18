import React, { useEffect, useRef } from 'react';
import { BeatClock, BeatEmitter } from './beatClock';
import type { BeatEvent } from './beatClock';
import type { AudioEngine } from './audioEngine';
import { readableOn } from './config';
import type { Slot, SlotShape } from './config';
import './kidsanuk.css';

const mod = (a: number, n: number) => ((a % n) + n) % n;

/** A shape drawn as SVG so it stays crisp at any size. */
const ShapeGlyph: React.FC<{ shape: SlotShape; color: string }> = ({ shape, color }) => {
  const common = { fill: color, stroke: color, strokeWidth: 2, strokeLinejoin: 'round' as const };
  return (
    <svg viewBox="0 0 100 100" className="kk-glyph" aria-hidden="true">
      {shape === 'circle' && <circle cx="50" cy="50" r="34" {...common} />}
      {shape === 'square' && <rect x="18" y="18" width="64" height="64" rx="8" {...common} />}
      {shape === 'triangle' && <polygon points="50,14 88,82 12,82" {...common} />}
      {shape === 'diamond' && <polygon points="50,10 90,50 50,90 10,50" {...common} />}
      {shape === 'star' && <polygon points="50,8 61,38 93,38 67,57 77,89 50,69 23,89 33,57 7,38 39,38" {...common} />}
      {shape === 'heart' && <path d="M50 86 C14 58 8 34 24 22 C36 13 48 20 50 30 C52 20 64 13 76 22 C92 34 86 58 50 86 Z" {...common} />}
      {shape === 'hexagon' && <polygon points="50,10 85,30 85,70 50,90 15,70 15,30" {...common} />}
      {shape === 'cross' && <path d="M38 14 H62 V38 H86 V62 H62 V86 H38 V62 H14 V38 H38 Z" {...common} />}
    </svg>
  );
};

export interface StageProps {
  slots: Slot[];
  clock: BeatClock;
  /** Where the music is. Null before the song exists: the stage then just shows the cells at rest. */
  engine: AudioEngine | null;
  onEvent?: (e: BeatEvent) => void;
  /** Called every frame with the latest answer, for readouts. */
  onFrame?: (pos: ReturnType<BeatClock['position']>, heard: number, fps: number) => void;
}

/**
 * The game stage: a counter (1, 2, 3, 4...) and one cell per colour. The cell for the current beat pops;
 * the rest dim. Everything moves from one animation-frame loop that asks the audio clock for the time and
 * the BeatClock for the beat — nothing is driven by timers — and writes straight to the elements, so a
 * 60 fps loop never goes through React.
 */
const Stage: React.FC<StageProps> = ({ slots, clock, engine, onEvent, onFrame }) => {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const cellRefs = useRef<(HTMLDivElement | null)[]>([]);
  const countRef = useRef<HTMLDivElement | null>(null);
  const handlers = useRef({ onEvent, onFrame });
  handlers.current = { onEvent, onFrame };
  const slotsRef = useRef(slots);
  slotsRef.current = slots;

  // keep a unit (1% of the frame's height) and the layout direction in step with the frame's size
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const apply = () => {
      const r = el.getBoundingClientRect();
      el.style.setProperty('--u', `${r.height / 100}px`);
      el.dataset.orient = r.width / r.height < 1 ? 'portrait' : 'landscape';
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const emitter = new BeatEmitter(clock);
    const off = emitter.on((e) => handlers.current.onEvent?.(e));
    let raf = 0;
    let lastNow = performance.now();
    let fps = 60;

    const tick = (now: number) => {
      fps += (1000 / Math.max(1, now - lastNow) - fps) * 0.05;
      lastNow = now;

      const heard = engine ? engine.heardTime() : 0;
      emitter.update(heard);
      const pos = clock.position(heard);
      const list = slotsRef.current;
      const n = list.length;
      // Before the first beat nothing is "on"; the cells rest at full brightness.
      const active = pos.beat < 0 ? -1 : mod(pos.beatIndex, n);
      const sinceBeat = pos.phase * clock.period; // seconds since this beat began
      const POP = 0.25;
      // up to ~1.15 and back within 250 ms: a quick rise, a softer settle
      const pop = sinceBeat < POP ? Math.sin(Math.PI * Math.pow(sinceBeat / POP, 0.6)) : 0;
      const down = pos.beat >= 0 && pos.beatInBar === 0;

      for (let i = 0; i < n; i++) {
        const el = cellRefs.current[i];
        if (!el) continue;
        const on = i === active;
        el.style.transform = on ? `scale(${1 + 0.15 * pop * (down ? 1.3 : 1)})` : 'scale(1)';
        el.dataset.state = active < 0 ? 'rest' : on ? 'on' : 'off';
      }
      const c = countRef.current;
      if (c) {
        const label = active < 0 ? '' : String(active + 1);
        if (c.textContent !== label) c.textContent = label;
        const s = 1 + (down ? 0.45 : 0.3) * pop;
        c.style.transform = `scale(${s}) rotate(${(on2(pos.beatIndex) ? 1 : -1) * 4 * pop}deg)`;
        c.dataset.down = down ? '1' : '0';
      }
      handlers.current.onFrame?.(pos, heard, fps);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); off(); };
  }, [clock, engine]);

  return (
    <div className="kk-letterbox">
      <div className="kk-frame" ref={frameRef}>
        <div className="kk-count" ref={countRef} aria-live="off" />
        <div className="kk-cells" style={{ ['--n' as any]: slots.length }}>
          {slots.map((s, i) => (
            <div
              key={i}
              ref={(el) => { cellRefs.current[i] = el; }}
              className="kk-cell"
              data-state="rest"
              style={{ background: s.color, color: readableOn(s.color) }}
            >
              <ShapeGlyph shape={s.shape} color={readableOn(s.color) === '#ffffff' ? 'rgba(255,255,255,0.28)' : 'rgba(17,24,39,0.18)'} />
              {s.emoji && <span className="kk-emoji">{s.emoji}</span>}
              <span className="kk-num">{i + 1}</span>
              {s.label && <span className="kk-label">{s.label}</span>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

// a tiny alternating sign so the counter tilts left, then right, on successive beats
function on2(i: number) { return (i & 1) === 0; }

export default Stage;
