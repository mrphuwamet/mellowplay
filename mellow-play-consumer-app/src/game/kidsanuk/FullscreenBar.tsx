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
  /** Kept on while a finger or the pointer is on the bar, so it never hides under someone who is using it. */
  onHold: (holding: boolean) => void;
}

/**
 * The controls that stay available in full screen: play/pause, restart, previous/next challenge, a strip to jump to any challenge,
 * the song position, volume and a way out. It floats over the bottom of the screen, fades away when nobody has touched the screen
 * for a few seconds (so the picture on a TV is clean) and returns with any movement or tap. Buttons are 48 px or larger for fingers.
 */
const FullscreenBar: React.FC<FullscreenBarProps> = (p) => {
  const big = 'flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl border border-white/30 bg-white/10 px-3 text-base font-bold text-white active:scale-95 disabled:opacity-40';
  return (
    <div
      className={'absolute inset-x-0 bottom-0 z-40 px-3 pb-3 transition-opacity duration-200 ' + (p.visible ? 'opacity-100' : 'pointer-events-none opacity-0')}
      data-testid="fs-bar" data-visible={p.visible ? '1' : '0'}
      onPointerEnter={() => p.onHold(true)} onPointerLeave={() => p.onHold(false)}
      onPointerDown={(e) => { e.stopPropagation(); p.onHold(true); }} onPointerUp={() => p.onHold(false)} onPointerCancel={() => p.onHold(false)}
      onDoubleClick={(e) => e.stopPropagation()}
      role="toolbar" aria-label="ควบคุมในโหมดเต็มจอ"
    >
      <div className="mx-auto max-w-[960px] rounded-2xl bg-[#1b1530]/85 p-3 text-white shadow-2xl backdrop-blur">
        {/* song position */}
        <div className="mb-2 flex items-center gap-3">
          <span className="w-12 text-right font-mono text-sm tabular-nums" aria-hidden="true">{fmt(p.pos)}</span>
          <input
            type="range" min={0} max={p.duration || 1} step={0.01} value={Math.min(p.pos, p.duration || 1)} aria-label="เลื่อนเวลาเพลง"
            className="h-8 flex-1" style={{ touchAction: 'none' }}
            onChange={(e) => p.onSeekPreview(parseFloat(e.target.value))}
            onPointerUp={(e) => p.onSeekCommit(parseFloat((e.target as HTMLInputElement).value))}
            onKeyUp={(e) => { if (e.key.startsWith('Arrow')) p.onSeekCommit(parseFloat((e.target as HTMLInputElement).value)); }}
          />
          <span className="w-12 font-mono text-sm tabular-nums" aria-hidden="true">{fmt(p.duration)}</span>
        </div>
        {/* transport */}
        <div className="mb-2 flex flex-wrap items-center justify-center gap-2">
          <button className={big} onClick={p.onRestart} disabled={!p.canPlay} aria-label="เริ่มใหม่ที่ 0:00" title="เริ่มใหม่ (0:00)">⏮</button>
          <button className={big} onClick={() => p.onChoose(Math.max(0, p.selected - 1))} disabled={!p.canPlay || p.selected <= 0} aria-label="โจทย์ก่อนหน้า">◀ ข้อก่อน</button>
          <button className={big + ' min-w-[88px] !bg-amber-300 !text-slate-900'} onClick={p.onToggle} disabled={!p.canPlay} aria-label={p.playing ? 'หยุด' : 'เล่น'}>{p.playing ? '⏸ หยุด' : '▶ เล่น'}</button>
          <button className={big} onClick={() => p.onChoose(Math.min(p.count - 1, p.selected + 1))} disabled={!p.canPlay || p.selected >= p.count - 1} aria-label="โจทย์ถัดไป">ข้อถัดไป ▶</button>
          <label className="ml-2 flex items-center gap-2 text-sm"><span aria-hidden="true">🔊</span>
            <input type="range" min={0} max={1} step={0.05} value={p.volume} aria-label="ระดับเสียงเพลง" className="w-24" style={{ touchAction: 'none' }} onChange={(e) => p.onVolume(parseFloat(e.target.value))} /></label>
          <button className={big + ' ml-2'} onClick={p.onExit} aria-label="ออกจากโหมดเต็มจอ" title="ออกจากเต็มจอ (Esc)">✕ ออก</button>
        </div>
        {/* jump to any challenge */}
        <div className="flex items-center gap-2">
          <span className="shrink-0 text-xs opacity-70">โจทย์</span>
          <div className="flex flex-1 gap-1.5 overflow-x-auto pb-1" role="group" aria-label="เลือกโจทย์" style={{ touchAction: 'pan-x' }}>
            {Array.from({ length: p.count }, (_, i) => (
              <button
                key={i} onClick={() => p.onChoose(i)} aria-label={`ไปโจทย์ข้อ ${i + 1}`} aria-current={i === p.selected ? 'true' : undefined}
                className={'relative min-h-[44px] min-w-[44px] shrink-0 rounded-lg border text-base font-bold active:scale-95 ' + (i === p.selected ? 'border-amber-300 bg-amber-300 text-slate-900' : 'border-white/30 bg-white/10 text-white')}
              >
                {i + 1}{i === p.playingIndex && <span className="absolute -right-0.5 -top-0.5 text-[10px]" aria-hidden="true">♪</span>}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export default FullscreenBar;
