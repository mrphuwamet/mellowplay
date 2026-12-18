import React, { useEffect, useRef } from 'react';
import type { ChallengeSet } from './model';

const REDUCED = () => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The opening slide: the episode name on the pastel background, then a big start button (the tap the browser needs for sound). */
export const TitleCard: React.FC<{ set: ChallengeSet; status: 'loading' | 'ready' | 'error'; progress: number; error?: string; onStart: () => void }> = ({ set, status, progress, error, onStart }) => (
  <div className="kk-overlay">
    <div className="kk-blobs" aria-hidden="true" />
    <div className="kk-bigtitle">คิดสนุก <span>1 2 3 4</span></div>
    <div className="kk-subtitle"><b>{set.episode}</b>{set.title ? ` : ${set.title}` : ''}</div>
    {status === 'loading' && (<>
      <div className="kk-progress" aria-label="กำลังโหลดเพลง"><div style={{ width: `${Math.round(progress * 100)}%` }} /></div>
      <div style={{ fontSize: 'calc(var(--u) * 3.2)', opacity: 0.7 }}>กำลังโหลดเพลง {Math.round(progress * 100)}%</div>
    </>)}
    {status === 'ready' && <button className="kk-startbtn" onClick={onStart}>แตะเพื่อเริ่ม</button>}
    {status === 'error' && <div style={{ color: '#d32f2f', fontWeight: 700 }}>เล่นไม่ได้: {error}</div>}
  </div>
);

/** Three cheering kids with party poppers: the built-in "hooray" picture, drawn as SVG so it stays sharp at any size. */
const Kid: React.FC<{ x: number; y: number; skin: string; hair: string; shirt: string; cone: string; hearts?: boolean; flip?: boolean }> = ({ x, y, skin, hair, shirt, cone, hearts, flip }) => (
  <g transform={`translate(${x} ${y}) scale(${flip ? -1 : 1} 1)`}>
    {/* arms up, each holding a popper */}
    <path d="M-30 20 L-62 -34" stroke={skin} strokeWidth="15" strokeLinecap="round" />
    <path d="M30 20 L62 -34" stroke={skin} strokeWidth="15" strokeLinecap="round" />
    <g transform="translate(-66 -44) rotate(-28)"><polygon points="0,-34 -13,4 13,4" fill={cone} /><rect x="-13" y="2" width="26" height="6" rx="3" fill="#fff" opacity="0.8" /></g>
    <g transform="translate(66 -44) rotate(28)"><polygon points="0,-34 -13,4 13,4" fill={cone} /><rect x="-13" y="2" width="26" height="6" rx="3" fill="#fff" opacity="0.8" /></g>
    {/* body */}
    <rect x="-36" y="10" width="72" height="78" rx="28" fill={shirt} />
    {/* head */}
    <circle cx="0" cy="-22" r="40" fill={skin} />
    <path d={`M-40 -26 Q-38 -66 0 -66 Q38 -66 40 -26 Q24 -48 0 -46 Q-24 -48 -40 -26 Z`} fill={hair} />
    {/* face */}
    {hearts ? (<>
      <path d="M-22 -24 c-6 -8 -16 0 -9 8 l9 8 l9 -8 c7 -8 -3 -16 -9 -8z" fill="#ff4d6d" />
      <path d="M22 -24 c-6 -8 -16 0 -9 8 l9 8 l9 -8 c7 -8 -3 -16 -9 -8z" fill="#ff4d6d" />
    </>) : (<>
      <ellipse cx="-15" cy="-22" rx="5" ry="7" fill="#2a2140" /><ellipse cx="15" cy="-22" rx="5" ry="7" fill="#2a2140" />
      <circle cx="-13.5" cy="-24.5" r="1.8" fill="#fff" /><circle cx="16.5" cy="-24.5" r="1.8" fill="#fff" />
    </>)}
    <circle cx="-27" cy="-6" r="7" fill="#ff9aa2" opacity="0.65" /><circle cx="27" cy="-6" r="7" fill="#ff9aa2" opacity="0.65" />
    <path d="M-17 -4 Q0 16 17 -4 Z" fill="#8a1c3a" /><path d="M-9 3 Q0 11 9 3 Q0 6 -9 3 Z" fill="#ff7a8a" />
  </g>
);

export const Hooray: React.FC<{ image?: string; onReplay: () => void }> = ({ image, onReplay }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // confetti: a fixed pool, recycled, so it costs the same however long the screen stays up
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const ctx = cv.getContext('2d')!;
    const COLORS = ['#F23B3B', '#FF7D1F', '#FFD21F', '#6AD14B', '#31B2F5', '#9444D9', '#FF8FB1'];
    const N = REDUCED() ? 30 : 130;
    const P = Array.from({ length: N }, () => ({ x: 0, y: 0, vx: 0, vy: 0, r: 0, vr: 0, w: 0, h: 0, c: '', f: 0 }));
    let W = 0, H = 0, dpr = 1, raf = 0, last = performance.now();
    const reset = (p: typeof P[number], first: boolean) => {
      p.x = Math.random() * W; p.y = first ? Math.random() * -H : -20 - Math.random() * 60;
      p.vx = (Math.random() - 0.5) * 60; p.vy = 90 + Math.random() * 160;
      p.r = Math.random() * 6.28; p.vr = (Math.random() - 0.5) * 9;
      p.w = 8 + Math.random() * 8; p.h = 5 + Math.random() * 7; p.c = COLORS[(Math.random() * COLORS.length) | 0]; p.f = Math.random() * 6.28;
    };
    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      const r = cv.getBoundingClientRect(); W = r.width; H = r.height;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    };
    resize();
    P.forEach((p) => reset(p, true));
    const ro = new ResizeObserver(resize); ro.observe(cv);
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      for (const p of P) {
        p.f += dt * 4; p.x += (p.vx + Math.sin(p.f) * 30) * dt; p.y += p.vy * dt; p.r += p.vr * dt;
        if (p.y > H + 20) reset(p, false);
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r);
        ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.f))) ;
        ctx.restore();
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, []);

  return (
    <div className="kk-overlay kk-hooray" role="status">
      <div className="kk-hooray-text">เย้! เก่งมาก!</div>
      {image ? (
        <img className="kk-hooray-art" src={image} alt="" draggable={false} />
      ) : (
        <svg className="kk-hooray-art" viewBox="0 0 440 230" aria-hidden="true">
          <Kid x={95} y={110} skin="#f6c9a4" hair="#5b3a29" shirt="#ff8fb1" cone="#ffd21f" flip />
          <Kid x={220} y={104} skin="#e9b58b" hair="#2b1d16" shirt="#31b2f5" cone="#ff7d1f" hearts />
          <Kid x={345} y={110} skin="#fbd5b5" hair="#b5651d" shirt="#6ad14b" cone="#9444d9" />
        </svg>
      )}
      <div className="kk-hooray-sub">ทำได้ครบทุกโจทย์เลย!</div>
      <button className="kk-startbtn" onClick={onReplay}>เล่นอีกครั้ง</button>
      <canvas className="kk-confetti" ref={canvasRef} aria-hidden="true" />
    </div>
  );
};
