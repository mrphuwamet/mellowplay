import React from 'react';

const fmt = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(0).padStart(2, '0')}`;

export interface FullscreenBarProps {
  visible: boolean;
  playing: boolean;
  canPlay: boolean;
  /** Song position and length, in seconds. */
  pos: number;
  duration: number;
  /** 0-based index of the selected challenge, how many there are, and which one the music is in (-1 if none). */
  selected: number;
  count: number;
  playingIndex: number;
  volume: number;
  onSeekPreview: (s: number) => void;
  onSeekCommit: (s: number) => void;
  onChoose: (i: number) => void;
  onToggle: () => void;
  onRestart: () => void;
  onVolume: (v: number) => void;
  onExit: () => void;
  /** Hide the bar right now. */
  onHide: () => void;
  /** Kept on while a finger or the pointer is on the bar, so it never hides under someone who is using it. */
  onHold: (holding: boolean) => void;
}

/**
 * The controls that stay available in full screen, kept small so they do not cover the challenge: one slim row with the song
 * position, one row with play/pause, restart, previous/next, the numbered strip to jump to any challenge, volume, hide and exit.
 * It floats over the bottom edge and fades away quickly when nobody has touched the screen (or at once with the hide button or a
 * tap on the picture), and returns with a tap or any movement. Buttons are at least 40 px for fingers.
 */
const FullscreenBar: React.FC<FullscreenBarProps> = (p) => {
  const b = 'flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg border border-white/30 bg-white/10 px-2 text-sm font-bold text-white active:scale-95 disabled:opacity-40';
  return (
    <div
      className={'absolute inset-x-0 bottom-0 z-40 px-2 pb-1.5 transition-opacity duration-100 ' + (p.visible ? 'opacity-100' : 'pointer-events-none opacity-0')}
      data-testid="fs-bar" data-visible={p.visible ? '1' : '0'}
      onPointerEnter={() => p.onHold(true)} onPointerLeave={() => p.onHold(false)}
      onPointerDown={(e) => { e.stopPropagation(); p.onHold(true); }} onPointerUp={() => p.onHold(false)} onPointerCancel={() => p.onHold(false)}
      onDoubleClick={(e) => e.stopPropagation()}
      role="toolbar" aria-label="ควบคุมในโหมดเต็มจอ"
    >
      <div className="mx-auto max-w-[960px] rounded-xl bg-[#1b1530]/80 px-2 py-1.5 text-white shadow-xl backdrop-blur">
        <div className="mb-1 flex items-center gap-2">
          <span className="w-10 text-right font-mono text-xs tabular-nums" aria-hidden="true">{fmt(p.pos)}</span>
          <input
            type="range" min={0} max={p.duration || 1} step={0.01} value={Math.min(p.pos, p.duration || 1)} aria-label="เลื่อนเวลาเพลง"
            className="h-6 flex-1" style={{ touchAction: 'none' }}
            onChange={(e) => p.onSeekPreview(parseFloat(e.target.value))}
            onPointerUp={(e) => p.onSeekCommit(parseFloat((e.target as HTMLInputElement).value))}
            onKeyUp={(e) => { if (e.key.startsWith('Arrow')) p.onSeekCommit(parseFloat((e.target as HTMLInputElement).value)); }}
          />
          <span className="w-10 font-mono text-xs tabular-nums" aria-hidden="true">{fmt(p.duration)}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button className={b} onClick={p.onRestart} disabled={!p.canPlay} aria-label="เริ่มใหม่ที่ 0:00" title="เริ่มใหม่ (0:00)">⏮</button>
          <button className={b} onClick={() => p.onChoose(Math.max(0, p.selected - 1))} disabled={!p.canPlay || p.selected <= 0} aria-label="โจทย์ก่อนหน้า">◀</button>
          <button className={b + ' min-w-[76px] !bg-amber-300 !text-slate-900'} onClick={p.onToggle} disabled={!p.canPlay} aria-label={p.playing ? 'หยุด' : 'เล่น'}>{p.playing ? '⏸ หยุด' : '▶ เล่น'}</button>
          <button className={b} onClick={() => p.onChoose(Math.min(p.count - 1, p.selected + 1))} disabled={!p.canPlay || p.selected >= p.count - 1} aria-label="โจทย์ถัดไป">▶</button>
          <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto" role="group" aria-label="เลือกโจทย์" style={{ touchAction: 'pan-x' }}>
            {Array.from({ length: p.count }, (_, i) => (
              <button
                key={i} onClick={() => p.onChoose(i)} aria-label={`ไปโจทย์ข้อ ${i + 1}`} aria-current={i === p.selected ? 'true' : undefined}
                className={'relative min-h-[36px] min-w-[36px] shrink-0 rounded-md border text-sm font-bold active:scale-95 ' + (i === p.selected ? 'border-amber-300 bg-amber-300 text-slate-900' : 'border-white/30 bg-white/10 text-white')}
              >
                {i + 1}{i === p.playingIndex && <span className="absolute -right-0.5 -top-1 text-[9px]" aria-hidden="true">♪</span>}
              </button>
            ))}
          </div>
          <label className="hidden items-center gap-1 text-xs sm:flex"><span aria-hidden="true">🔊</span>
            <input type="range" min={0} max={1} step={0.05} value={p.volume} aria-label="ระดับเสียงเพลง" className="w-16" style={{ touchAction: 'none' }} onChange={(e) => p.onVolume(parseFloat(e.target.value))} /></label>
          <button className={b} onClick={p.onHide} aria-label="ซ่อนแถบควบคุม" title="ซ่อน (แตะที่ภาพก็ซ่อนได้)">▼</button>
          <button className={b} onClick={p.onExit} aria-label="ออกจากโหมดเต็มจอ" title="ย่อจอ ออกจากเต็มจอ (Esc)">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /></svg>
          </button>
        </div>
      </div>
    </div>
  );
};

export default FullscreenBar;
