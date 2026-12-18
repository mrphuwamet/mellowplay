import React, { useEffect, useRef, useState } from 'react';
import { DEFAULT_GAP_BEATS, MAX_COLS, MAX_GAP_BEATS, MAX_ROWS, MIN_COLS, MIN_ROWS, PALETTE, blankChallenge, gapOf, randomPairs, resizeChallenge, timeline, uid } from './model';
import type { Challenge, ChallengeSet } from './model';
import { exportSet, importSets } from './store';
import { MAX_CUSTOM_COLORS } from './model';
import { SIMILAR_DELTA_E, deltaE, isLight, normalizeHex, shade, similarPairs } from './colors';
import { readableOn } from './config';
import { ALL_LEVELS, ARRANGEMENT_NAMES, LEVEL_NAMES, generateCells, generateChallenges, nextLevel } from './generate';
import type { Arrangement, Level } from './generate';
import type { StudioState } from './store';

const btn = 'rounded-lg border border-white/30 bg-white/10 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-white/20 active:scale-95 disabled:opacity-40';
const field = 'w-full rounded bg-white/10 px-2 py-1.5 text-sm text-white placeholder-white/40';

/** A challenge drawn small, like a slide in a slide sorter. */
export const Mini: React.FC<{ c: Challenge; size?: number }> = ({ c, size = 11 }) => (
  <div style={{ display: 'grid', gridTemplateColumns: `repeat(${c.cols}, ${size}px)`, gap: 2, padding: 3, background: '#fff', borderRadius: 4 }}>
    {c.cells.map((h, i) => <div key={i} style={{ width: size, height: size, borderRadius: 2, background: h, boxShadow: isLight(h) ? 'inset 0 0 0 1px #ccc' : 'none' }} />)}
  </div>
);

interface Props {
  studio: StudioState;
  setStudio: (fn: (s: StudioState) => StudioState) => void;
  selected: number;
  /** Choose a challenge; the page also jumps the music to it. */
  onSelect: (i: number) => void;
  playingIndex: number;
  songBeats: number;
  saveOk: boolean;
}

const StudioPanel: React.FC<Props> = ({ studio, setStudio, selected, onSelect, playingIndex, songBeats, saveOk }) => {
  const set = studio.sets.find((s) => s.id === studio.activeSetId) ?? studio.sets[0];
  const tl = timeline(set);
  const ch = set.challenges[selected] as Challenge | undefined;
  const [paint, setPaint] = useState(PALETTE[0].hex);
  const painting = useRef(false);
  const [msg, setMsg] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);
  const imgRef = useRef<HTMLInputElement | null>(null);
  // ---- auto generator settings
  // which difficulty levels may be generated (any non-empty choice), and how they are laid out
  const [levelsOn, setLevelsOn] = useState<Level[]>([1, 3]);
  const [arrangement, setArrangement] = useState<Arrangement>('alternate');
  // a challenge need not use every colour that was ticked
  const [allowPartial, setAllowPartial] = useState(false);
  const [minColors, setMinColors] = useState(2);
  const toggleLevel = (l: Level) => setLevelsOn((cur) => (cur.includes(l) ? (cur.length > 1 ? cur.filter((x) => x !== l) : cur) : [...cur, l].sort() as Level[]));
  const [genCount, setGenCount] = useState(10);
  const [genRows, setGenRows] = useState(2);
  const [genCols, setGenCols] = useState(4);
  const [genMsg, setGenMsg] = useState('');
  const custom = set.customColors ?? [];
  /** The show's ten colours followed by the custom ones this set added. */
  const allColors = [...PALETTE, ...custom.map((hex, i) => ({ name: `สีกำหนดเอง ${i + 1}`, hex }))];
  const autoColors = set.autoColors && set.autoColors.length ? set.autoColors : PALETTE.slice(0, 4).map((p) => p.hex);
  // ---- custom shade maker
  const [baseHex, setBaseHex] = useState('#FF5A5F');
  const [hexText, setHexText] = useState('#FF5A5F');
  const [shadePct, setShadePct] = useState(0);
  const shaded = shade(baseHex, shadePct);
  const similar = similarPairs(autoColors);

  useEffect(() => { const up = () => { painting.current = false; }; window.addEventListener('pointerup', up); return () => window.removeEventListener('pointerup', up); }, []);

  // Shortcuts to step through the challenges while editing. Alt + arrows and PageUp / PageDown work even while typing in a field
  // (plain arrows would move the text cursor there, so the page leaves those to the field and handles them only elsewhere).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const n = set.challenges.length;
      if (!n) return;
      const alt = e.altKey && (e.code === 'ArrowLeft' || e.code === 'ArrowRight');
      const page = e.code === 'PageUp' || e.code === 'PageDown';
      if (!alt && !page) return;
      e.preventDefault(); // (Alt + left is also the browser's "back": it must not navigate away from the page being edited)
      const dir = e.code === 'ArrowRight' || e.code === 'PageDown' ? 1 : -1;
      onSelect(Math.max(0, Math.min(n - 1, selected + dir)));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, set.challenges.length, onSelect]);
  const flash = (m: string) => { setMsg(m); setTimeout(() => setMsg(''), 3500); };

  const upSet = (fn: (s: ChallengeSet) => ChallengeSet) => setStudio((st) => ({ ...st, sets: st.sets.map((s) => (s.id === set.id ? fn(s) : s)) }));
  const upCh = (i: number, fn: (c: Challenge) => Challenge) => upSet((s) => ({ ...s, challenges: s.challenges.map((c, k) => (k === i ? fn(c) : c)) }));

  // ---- sets
  const addSet = () => {
    const c = blankChallenge('โจทย์ 1'); c.cells = randomPairs(2, 4);
    const s: ChallengeSet = { id: uid('set'), episode: `EP.${studio.sets.length + 1}`, title: '', startBeat: 0, challenges: [c], celebrationImage: '' };
    setStudio((st) => ({ sets: [...st.sets, s], activeSetId: s.id })); onSelect(0);
  };
  const dupSet = () => {
    const s: ChallengeSet = { ...set, id: uid('set'), title: `${set.title} (สำเนา)`, challenges: set.challenges.map((c) => ({ ...c, id: uid('ch'), cells: [...c.cells] })) };
    setStudio((st) => ({ sets: [...st.sets, s], activeSetId: s.id })); onSelect(0);
  };
  const delSet = () => {
    if (studio.sets.length <= 1) { flash('ต้องมีอย่างน้อย 1 ชุด'); return; }
    if (!window.confirm(`ลบชุด "${set.episode} ${set.title}" และโจทย์ทั้ง ${set.challenges.length} ข้อ?`)) return;
    setStudio((st) => { const sets = st.sets.filter((s) => s.id !== set.id); return { sets, activeSetId: sets[0].id }; }); onSelect(0);
  };

  // ---- challenges
  const addChallenge = () => {
    const base = ch ?? blankChallenge();
    const c = blankChallenge(`โจทย์ ${set.challenges.length + 1}`, base.rows, base.cols);
    if (autoColors.length >= 2) {
      const lv: Level = nextLevel(levelsOn, arrangement, set.challenges.length);
      c.cells = generateCells({ colors: autoColors, rows: c.rows, cols: c.cols, allowPartial, minColors }, lv, new Set(set.challenges.map((x) => x.cells.join('')))).cells; c.level = lv;
    } else c.cells = randomPairs(c.rows, c.cols);
    const at = (ch ? selected : set.challenges.length - 1) + 1;
    upSet((s) => ({ ...s, challenges: [...s.challenges.slice(0, at), c, ...s.challenges.slice(at)] })); onSelect(at);
  };
  const dupChallenge = (i: number) => {
    const src = set.challenges[i]; const c = { ...src, id: uid('ch'), title: src.title ? `${src.title} (สำเนา)` : '', cells: [...src.cells] };
    upSet((s) => ({ ...s, challenges: [...s.challenges.slice(0, i + 1), c, ...s.challenges.slice(i + 1)] })); onSelect(i + 1);
  };
  const delChallenge = (i: number) => {
    if (!window.confirm(`ลบโจทย์ข้อ ${i + 1}?`)) return;
    upSet((s) => ({ ...s, challenges: s.challenges.filter((_, k) => k !== i) })); onSelect(Math.max(0, Math.min(i, set.challenges.length - 2)));
  };
  const move = (i: number, d: -1 | 1) => {
    const j = i + d; if (j < 0 || j >= set.challenges.length) return;
    upSet((s) => { const a = [...s.challenges]; [a[i], a[j]] = [a[j], a[i]]; return { ...s, challenges: a }; }); onSelect(j);
  };

  // (colours changed by hand are no longer the generated pattern, so the level label is dropped)
  const paintCell = (i: number) => upCh(selected, (c) => ({ ...c, level: undefined, cells: c.cells.map((h, k) => (k === i ? paint : h)) }));

  // ---- custom colours
  const pickBase = (hex: string) => { setBaseHex(hex.toUpperCase()); setHexText(hex.toUpperCase()); setShadePct(0); };
  // (a newly typed colour starts from itself: any shade left on the slider belonged to the colour before it)
  const onHexText = (v: string) => { setHexText(v); const n = normalizeHex(v); if (n) { setBaseHex(n); setShadePct(0); } };
  const addCustom = () => {
    const hex = shaded;
    if (allColors.some((c) => c.hex.toUpperCase() === hex)) { flash('มีสีนี้อยู่ในพาเลตแล้ว'); return; }
    if (custom.length >= MAX_CUSTOM_COLORS) { flash(`เพิ่มได้สูงสุด ${MAX_CUSTOM_COLORS} สี ลบสีที่ไม่ใช้ก่อน`); return; }
    // the closest colour already in the palette: if it is hard to tell apart, say so (the colour is still added)
    const nearest = allColors.map((c) => ({ c, de: deltaE(hex, c.hex) })).sort((a, b) => a.de - b.de)[0];
    upSet((s) => ({ ...s, customColors: [...(s.customColors ?? []), hex] }));
    setPaint(hex);
    flash(`เพิ่มสี ${hex} แล้ว` + (nearest && nearest.de < SIMILAR_DELTA_E ? ` — แต่ใกล้กับ "${nearest.c.name}" มาก เด็กอาจแยกไม่ออก` : ''));
  };
  const removeCustom = (hex: string) => upSet((s) => ({ ...s, customColors: (s.customColors ?? []).filter((h) => h !== hex), autoColors: s.autoColors?.filter((h) => h !== hex) }));

  // ---- auto generator
  const toggleAutoColor = (hex: string) => {
    const has = autoColors.includes(hex);
    const next = allColors.map((p) => p.hex).filter((h) => (h === hex ? !has : autoColors.includes(h)));
    upSet((s) => ({ ...s, autoColors: next }));
  };
  const generate = (mode: 'replace' | 'append') => {
    if (autoColors.length < 2) { setGenMsg('เลือกอย่างน้อย 2 สีก่อน'); return; }
    const count = Math.max(1, Math.min(60, genCount));
    if (mode === 'replace' && set.challenges.length > 0 && !window.confirm(`แทนที่โจทย์ทั้ง ${set.challenges.length} ข้อของชุดนี้ด้วยโจทย์ใหม่ ${count} ข้อ? (ที่แก้ไว้จะหาย)`)) return;
    const g = generateChallenges({
      colors: autoColors, rows: genRows, cols: genCols, count, levels: levelsOn, arrangement, allowPartial, minColors,
      startNumber: mode === 'append' ? set.challenges.length + 1 : 1,
      existing: mode === 'append' ? set.challenges.map((c) => c.cells) : [],
    });
    upSet((s) => ({ ...s, autoColors, challenges: mode === 'replace' ? g.challenges : [...s.challenges, ...g.challenges] }));
    onSelect(mode === 'replace' ? 0 : set.challenges.length);
    const n = (l: Level) => g.levels.filter((x) => x === l).length;
    setGenMsg(`สร้าง ${count} ข้อแล้ว: ง่าย ${n(1)} · กลาง ${n(2)} · ยาก ${n(3)}` + (g.duplicates ? ` · มีรูปแบบซ้ำกัน ${g.duplicates} ข้อ (สีน้อยเกินไป รูปแบบไม่พอ ลองเพิ่มสี)` : ' · ไม่ซ้ำกันเลย'));
  };
  /** Re-roll the selected challenge at a chosen level, using the set's colours and avoiding the other challenges' patterns. */
  const reroll = (level: Level) => {
    if (!ch) return;
    if (autoColors.length < 2) { flash('เลือกอย่างน้อย 2 สีในส่วน "สุ่มโจทย์อัตโนมัติ" ก่อน'); return; }
    const others = new Set(set.challenges.filter((_, k) => k !== selected).map((c) => c.cells.join('')));
    const r = generateCells({ colors: autoColors, rows: ch.rows, cols: ch.cols, allowPartial, minColors }, level, others);
    upCh(selected, (c) => ({ ...c, cells: r.cells, level }));
  };

  // ---- files
  const download = (name: string, text: string) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name; a.click(); URL.revokeObjectURL(a.href); };
  const doImport = async (f: File | undefined) => {
    if (!f) return;
    try { const sets = importSets(await f.text()); setStudio((st) => ({ sets: [...st.sets, ...sets], activeSetId: sets[0].id })); onSelect(0); flash(`นำเข้า ${sets.length} ชุดแล้ว`); }
    catch (e: any) { flash(e?.message || 'นำเข้าไม่สำเร็จ'); }
    if (fileRef.current) fileRef.current.value = '';
  };
  const doImage = async (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith('image/')) { flash('ต้องเป็นไฟล์รูปภาพ'); return; }
    try {
      const bmp = await createImageBitmap(f);
      const k = Math.min(1, 1000 / Math.max(bmp.width, bmp.height));
      const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
      cv.getContext('2d')!.drawImage(bmp, 0, 0, cv.width, cv.height);
      let url = cv.toDataURL('image/png');
      if (url.length > 900_000) url = cv.toDataURL('image/jpeg', 0.85); // photos shrink far better as JPEG; the cartoon art stays PNG
      if (url.length > 1_200_000) { flash('รูปใหญ่เกินไป ลองย่อรูปก่อน'); return; }
      upSet((s) => ({ ...s, celebrationImage: url })); flash('ตั้งรูปตอนจบแล้ว');
    } catch { flash('อ่านรูปไม่ได้'); }
    if (imgRef.current) imgRef.current.value = '';
  };

  const fits = songBeats >= tl.total + set.startBeat;

  return (
    <div className="text-sm text-white">
      {!saveOk && <p className="mb-2 rounded bg-red-500/30 p-2 text-xs">บันทึกในเครื่องไม่สำเร็จ (พื้นที่เต็มหรือถูกบล็อก) งานล่าสุดอาจหาย ให้ส่งออกไฟล์ JSON เก็บไว้</p>}
      {msg && <p className="mb-2 rounded bg-amber-300/25 p-2 text-xs">{msg}</p>}

      {/* ---------------- sets ---------------- */}
      <h2 className="mb-2 font-bold">ชุดโจทย์ (ตอน)</h2>
      <select className={field + ' mb-2'} value={set.id} onChange={(e) => { setStudio((st) => ({ ...st, activeSetId: e.target.value })); onSelect(0); }} aria-label="เลือกชุดโจทย์">
        {studio.sets.map((s) => <option key={s.id} value={s.id} className="text-black">{s.episode} {s.title}</option>)}
      </select>
      <div className="mb-2 flex gap-2">
        <input className={field} style={{ width: '30%' }} value={set.episode} onChange={(e) => upSet((s) => ({ ...s, episode: e.target.value }))} placeholder="EP.5" aria-label="ตอน" />
        <input className={field} value={set.title} onChange={(e) => upSet((s) => ({ ...s, title: e.target.value }))} placeholder="ชื่อตอน เช่น สีไฟยามค่ำคืน" aria-label="ชื่อตอน" />
      </div>
      <div className="mb-3 flex flex-wrap gap-1.5">
        <button className={btn} onClick={addSet}>＋ ชุดใหม่</button>
        <button className={btn} onClick={dupSet}>ทำซ้ำชุด</button>
        <button className={btn} onClick={delSet}>ลบชุด</button>
        <button className={btn} onClick={() => download(`${set.episode || 'set'}.json`, exportSet(set))}>ส่งออก JSON</button>
        <button className={btn} onClick={() => fileRef.current?.click()}>นำเข้า JSON</button>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => doImport(e.target.files?.[0])} />
      </div>
      <div className="mb-3 flex items-center gap-2 text-xs">
        <button className={btn} onClick={() => imgRef.current?.click()}>รูปกราฟิกตอนจบ…</button>
        {set.celebrationImage && <><img src={set.celebrationImage} alt="" className="h-8 rounded bg-white/90" /><button className={btn} onClick={() => upSet((s) => ({ ...s, celebrationImage: '' }))}>ใช้ของเดิม</button></>}
        {!set.celebrationImage && <span className="opacity-70">ตอนนี้ใช้ภาพเด็กเชียร์ที่มากับระบบ</span>}
        <input ref={imgRef} type="file" accept="image/*" hidden onChange={(e) => doImage(e.target.files?.[0])} />
      </div>

      {/* ---------------- challenge list ---------------- */}
      <h2 className="mb-1 font-bold">โจทย์ในชุดนี้ ({set.challenges.length} ข้อ)</h2>
      <div className="mb-2 rounded-lg bg-black/20 p-2 text-xs">
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <span>เว้นจังหวะก่อนโจทย์ถัดไป</span>
          <input type="number" min={0} max={MAX_GAP_BEATS} value={gapOf(set)} aria-label="บีตที่เว้น" className="w-14 rounded bg-white/10 px-1 py-0.5"
            onChange={(e) => upSet((s) => ({ ...s, gapBeats: Math.max(0, Math.min(MAX_GAP_BEATS, parseInt(e.target.value, 10) || 0)) }))} />
          <span>บีต</span>
          {[0, 4, 8].map((g) => <button key={g} className={btn + ' !px-2 !py-0.5'} onClick={() => upSet((s) => ({ ...s, gapBeats: g }))}>{g === 0 ? 'ไม่เว้น' : `${g / 4} แถว`}</button>)}
        </div>
        <label className="flex items-center gap-2 opacity-90"><input type="checkbox" checked={set.gapShowsNext !== false} onChange={(e) => upSet((s) => ({ ...s, gapShowsNext: e.target.checked }))} /> ช่วงเว้น: โชว์โจทย์ถัดไปไว้ก่อน (เลข 1-2-3-4 นับนำ)</label>
        <p className="mt-1 opacity-60">ค่ามาตรฐาน {DEFAULT_GAP_BEATS} บีต (1 แถว) ช่วงเว้นไม่มีช่องไหนสว่าง</p>
      </div>
      <p className={'mb-2 text-xs ' + (fits ? 'opacity-70' : 'font-semibold text-amber-300')}>
        {tl.total} บีต · เพลงรองรับ {songBeats} บีต {fits ? '✓ พอดี' : `— เกินเพลง ${set.startBeat + tl.total - songBeats} บีต โจทย์ท้ายชุดจะเล่นไม่ทัน`}
      </p>
      <ul className="mb-2 max-h-64 space-y-1 overflow-y-auto pr-1">
        {set.challenges.map((c, i) => (
          <li key={c.id} className={'flex items-center gap-2 rounded-lg p-1.5 ' + (i === selected ? 'bg-white/20 ring-1 ring-amber-300' : 'bg-white/5 hover:bg-white/10')}>
            <button className="flex flex-1 items-center gap-2 text-left" onClick={() => onSelect(i)} aria-label={`เลือกโจทย์ข้อ ${i + 1}`}>
              <span className="w-6 text-center font-mono text-xs opacity-80">{i + 1}</span>
              <Mini c={c} />
              <span className="min-w-0 flex-1 truncate text-xs">{c.title || '—'}</span>
              {c.level && <span className={'rounded-full px-1.5 py-0.5 text-[10px] font-bold ' + (c.level === 1 ? 'bg-green-500/30 text-green-200' : c.level === 2 ? 'bg-amber-400/30 text-amber-200' : 'bg-red-500/30 text-red-200')}>{LEVEL_NAMES[c.level]}</span>}
              {i === playingIndex && <span className="text-amber-300" title="กำลังเล่น">♪</span>}
            </button>
            <button className={btn + ' !px-1.5'} disabled={i === 0} onClick={() => move(i, -1)} aria-label="เลื่อนขึ้น">▲</button>
            <button className={btn + ' !px-1.5'} disabled={i === set.challenges.length - 1} onClick={() => move(i, 1)} aria-label="เลื่อนลง">▼</button>
            <button className={btn + ' !px-1.5'} onClick={() => dupChallenge(i)} aria-label="ทำซ้ำ" title="ทำซ้ำ">⧉</button>
            <button className={btn + ' !px-1.5'} onClick={() => delChallenge(i)} aria-label="ลบ" title="ลบ">🗑</button>
          </li>
        ))}
      </ul>
      <button className={btn + ' mb-4 w-full'} onClick={addChallenge}>＋ เพิ่มโจทย์ 1 ข้อ (สุ่มจากสีที่เลือก)</button>

      {/* ---------------- custom shades ---------------- */}
      <div className="mb-4 rounded-xl bg-black/20 p-3">
        <h2 className="mb-1 font-bold">🎨 สีของชุดนี้ · เฉดกำหนดเอง</h2>
        <p className="mb-2 text-xs opacity-80">เพิ่มสีเฉดไหนก็ได้ แล้วใช้ระบายและให้ตัวสุ่มเลือกได้ เริ่มจากแตะสีในพาเลต หรือเลือก/พิมพ์รหัสสีเอง แล้วลากปรับให้อ่อน-เข้มขึ้น</p>
        <div className="mb-2 flex flex-wrap gap-1" aria-label="เริ่มจากสี">
          {allColors.map((p) => <button key={p.hex} title={p.name} aria-label={`เริ่มจาก ${p.name}`} onClick={() => pickBase(p.hex)} className="h-6 w-6 rounded-full" style={{ background: p.hex, boxShadow: p.hex.toUpperCase() === baseHex ? '0 0 0 2px #fff, 0 0 0 3px #fbbf24' : 'inset 0 0 0 1px rgba(255,255,255,0.35)' }} />)}
        </div>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <input type="color" value={baseHex.toLowerCase()} onChange={(e) => pickBase(e.target.value)} aria-label="เลือกสีตั้งต้น" className="h-10 w-12 rounded bg-transparent" />
          <input type="text" value={hexText} onChange={(e) => onHexText(e.target.value)} placeholder="#RRGGBB" aria-label="รหัสสี" maxLength={7} className={field + ' !w-24 font-mono'} />
          <span aria-hidden="true">→</span>
          <div role="img" aria-label={`ตัวอย่างเฉด ${shaded}`} className="h-10 w-16 rounded-lg" style={{ background: shaded, boxShadow: isLight(shaded) ? 'inset 0 0 0 2px #d9d4e4' : 'inset 0 -3px 0 rgba(0,0,0,0.15)' }} />
          <code className="text-xs" data-testid="shade-hex">{shaded}</code>
        </div>
        <label className="mb-1 block text-xs">เฉด <span className="font-mono">{shadePct > 0 ? '+' : ''}{shadePct}%</span> <span className="opacity-60">(เข้มกว่า ◀ ▶ อ่อนกว่า)</span>
          <input type="range" min={-80} max={80} step={5} value={shadePct} onChange={(e) => setShadePct(parseInt(e.target.value, 10))} aria-label="ปรับเฉด" className="w-full" /></label>
        <div className="flex flex-wrap items-center gap-2">
          <button className={btn} onClick={addCustom} disabled={!normalizeHex(hexText)}>＋ เพิ่มเป็นสีของชุด</button>
          <button className={btn} onClick={() => setShadePct(0)}>รีเซ็ตเฉด</button>
        </div>
        {custom.length > 0 && (
          <div className="mt-2"><p className="mb-1 text-xs opacity-80">สีที่เพิ่มไว้ ({custom.length}/{MAX_CUSTOM_COLORS})</p>
            <div className="flex flex-wrap gap-1.5">
              {custom.map((h) => (<span key={h} className="relative inline-block">
                <button title={h} aria-label={`ใช้สี ${h}`} onClick={() => setPaint(h)} className="h-8 w-8 rounded-full" style={{ background: h, boxShadow: paint === h ? '0 0 0 3px #fff, 0 0 0 5px #fbbf24' : 'inset 0 0 0 1px rgba(255,255,255,0.4)' }} />
                <button aria-label={`ลบสี ${h}`} title="ลบสีนี้" onClick={() => removeCustom(h)} className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-black/70 text-[10px] leading-none text-white">×</button>
              </span>))}
            </div></div>
        )}
      </div>

      {/* ---------------- auto generator ---------------- */}
      <div className="mb-4 rounded-xl bg-black/20 p-3">
        <h2 className="mb-1 font-bold">🎲 สุ่มโจทย์อัตโนมัติ</h2>
        <p className="mb-2 text-xs opacity-80">เลือกสีที่จะใช้ แล้วให้ระบบสุ่มเรียงสีให้ สีที่ติดกันจะไม่ซ้ำกัน</p>
        <div className="mb-2 flex flex-wrap items-center gap-1.5" role="group" aria-label="สีที่ใช้สุ่ม">
          {allColors.map((p) => { const on = autoColors.includes(p.hex); return (
            <button key={p.hex} role="checkbox" aria-checked={on} aria-label={`ใช้สี${p.name}`} title={p.name} onClick={() => toggleAutoColor(p.hex)}
              className="relative h-9 w-9 rounded-full text-base font-black" style={{ background: p.hex, opacity: on ? 1 : 0.28, boxShadow: on ? '0 0 0 3px #fff, 0 0 0 5px #fbbf24' : 'inset 0 0 0 1px rgba(255,255,255,0.4)', color: readableOn(p.hex) }}>{on ? '✓' : ''}</button>
          ); })}
          <span className={'ml-1 text-xs ' + (autoColors.length < 2 ? 'font-semibold text-amber-300' : 'opacity-80')}>ใช้ {autoColors.length} สี{autoColors.length < 2 ? ' (ต้องมีอย่างน้อย 2)' : ''}</span>
        </div>
        {similar.length > 0 && (
          <p className="mb-2 rounded bg-amber-300/20 p-2 text-xs text-amber-200" role="alert">
            สีบางคู่ที่เลือกใกล้กันมาก เด็กอาจแยกไม่ออก:{' '}
            {similar.map((p, i) => (<span key={i} className="mr-2 inline-flex items-center gap-1 whitespace-nowrap"><i className="inline-block h-3 w-3 rounded-full" style={{ background: p.a, boxShadow: 'inset 0 0 0 1px rgba(255,255,255,.5)' }} />↔<i className="inline-block h-3 w-3 rounded-full" style={{ background: p.b, boxShadow: 'inset 0 0 0 1px rgba(255,255,255,.5)' }} /></span>))}
          </p>
        )}
        <div className="mb-2 flex flex-wrap items-center gap-3 text-xs">
          <label>จำนวน <input type="number" min={1} max={60} value={genCount} onChange={(e) => setGenCount(parseInt(e.target.value, 10) || 1)} className="w-14 rounded bg-white/10 px-1 py-0.5" aria-label="จำนวนโจทย์ที่จะสุ่ม" /> ข้อ</label>
          <label>แถว <input type="number" min={MIN_ROWS} max={MAX_ROWS} value={genRows} onChange={(e) => setGenRows(Math.max(MIN_ROWS, Math.min(MAX_ROWS, parseInt(e.target.value, 10) || 2)))} className="w-12 rounded bg-white/10 px-1 py-0.5" /></label>
          <label>ช่อง/แถว <input type="number" min={MIN_COLS} max={MAX_COLS} value={genCols} onChange={(e) => setGenCols(Math.max(MIN_COLS, Math.min(MAX_COLS, parseInt(e.target.value, 10) || 4)))} className="w-12 rounded bg-white/10 px-1 py-0.5" /></label>
        </div>
        <div className="mb-2 text-xs">
          <p className="mb-1 opacity-80">ระดับที่จะสุ่มให้ (เลือกได้หลายระดับ อย่างน้อย 1)</p>
          <div className="mb-2 flex flex-wrap items-center gap-1.5" role="group" aria-label="ระดับความยากที่ใช้">
            {ALL_LEVELS.map((l) => {
              const on = levelsOn.includes(l);
              return (
                <button key={l} role="checkbox" aria-checked={on} aria-label={`ระดับ${LEVEL_NAMES[l]}`} onClick={() => toggleLevel(l)}
                  className={'rounded-full border px-3 py-1 font-bold ' + (on ? (l === 1 ? 'border-green-300 bg-green-500/40' : l === 2 ? 'border-amber-300 bg-amber-400/40' : 'border-red-300 bg-red-500/40') : 'border-white/25 bg-white/5 opacity-60')}>
                  {on ? '✓ ' : ''}{LEVEL_NAMES[l]}
                </button>
              );
            })}
            <label className="ml-1 flex items-center gap-1">จัดเรียง
              <select value={arrangement} onChange={(e) => setArrangement(e.target.value as Arrangement)} disabled={levelsOn.length < 2} className="rounded bg-white/10 px-1 py-1 disabled:opacity-40" aria-label="การจัดเรียงระดับ">
                {(Object.keys(ARRANGEMENT_NAMES) as Arrangement[]).map((k) => <option key={k} value={k} className="text-black">{ARRANGEMENT_NAMES[k]}</option>)}
              </select></label>
          </div>
          <label className="mb-1 flex items-center gap-2"><input type="checkbox" checked={allowPartial} onChange={(e) => setAllowPartial(e.target.checked)} /> ไม่ต้องใช้ครบทุกสีในแต่ละข้อ (แต่ละข้อสุ่มเลือกว่าจะใช้สีไหนบ้าง)</label>
          {allowPartial && (
            <label className="ml-6 flex items-center gap-2">อย่างน้อย
              <input type="number" min={2} max={Math.max(2, autoColors.length)} value={minColors} onChange={(e) => setMinColors(Math.max(2, Math.min(Math.max(2, autoColors.length), parseInt(e.target.value, 10) || 2)))} className="w-12 rounded bg-white/10 px-1 py-0.5" aria-label="ขั้นต่ำสีต่อข้อ" /> สีต่อข้อ</label>
          )}
        </div>
        <p className="mb-2 text-[11px] opacity-70">ง่าย = สีละ 2 บีต · กลาง = ผสมสีละ 1 กับ 2 บีต · ยาก = เปลี่ยนสีทุกบีต</p>
        <div className="flex flex-wrap gap-1.5">
          <button className={btn} onClick={() => generate('replace')} disabled={autoColors.length < 2}>สุ่มทั้งชุดใหม่</button>
          <button className={btn} onClick={() => generate('append')} disabled={autoColors.length < 2}>เพิ่มต่อท้ายชุด</button>
        </div>
        {genMsg && <p className="mt-2 text-xs text-amber-200">{genMsg}</p>}
      </div>

      {/* ---------------- editor ---------------- */}
      {ch && (
        <>
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-bold">แก้โจทย์ข้อ {selected + 1}<span className="text-xs font-normal opacity-70"> / {set.challenges.length}</span></h2>
            <div className="flex gap-1.5">
              <button className={btn} disabled={selected <= 0} onClick={() => onSelect(selected - 1)} aria-label="ย้อนกลับไปโจทย์ก่อนหน้า" title="ย้อนกลับ (← หรือ PageUp)">◀ ย้อนกลับ</button>
              <button className={btn} disabled={selected >= set.challenges.length - 1} onClick={() => onSelect(selected + 1)} aria-label="ไปโจทย์ถัดไป" title="ถัดไป (→ หรือ PageDown)">ถัดไป ▶</button>
            </div>
          </div>
          <p className="mb-2 text-[11px] opacity-60">ปุ่มลัด: ← → (หรือ PageUp / PageDown) · ขณะพิมพ์ชื่อโจทย์ใช้ Alt + ← → หรือ PageUp / PageDown</p>
          <input className={field + ' mb-2'} value={ch.title} onChange={(e) => upCh(selected, (c) => ({ ...c, title: e.target.value }))} placeholder="ชื่อโจทย์ (ไม่ใส่ก็ได้)" aria-label="ชื่อโจทย์" />
          <div className="mb-2 flex items-center gap-3 text-xs">
            <label>แถว <input type="number" min={MIN_ROWS} max={MAX_ROWS} value={ch.rows} className="w-14 rounded bg-white/10 px-1 py-0.5" onChange={(e) => upCh(selected, (c) => resizeChallenge(c, parseInt(e.target.value, 10) || c.rows, c.cols))} /></label>
            <label>ช่องต่อแถว <input type="number" min={MIN_COLS} max={MAX_COLS} value={ch.cols} className="w-14 rounded bg-white/10 px-1 py-0.5" onChange={(e) => upCh(selected, (c) => resizeChallenge(c, c.rows, parseInt(e.target.value, 10) || c.cols))} /></label>
            <span className="opacity-70">= {ch.rows * ch.cols} บีต</span>
          </div>

          <p className="mb-1 text-xs opacity-80">เลือกสีแล้วแตะ (หรือลากนิ้ว) บนช่องเพื่อระบาย</p>
          <div className="mb-2 flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="สี">
            {allColors.map((p) => (
              <button key={p.hex} role="radio" aria-checked={paint === p.hex} aria-label={p.name} title={p.name} onClick={() => setPaint(p.hex)}
                className="h-8 w-8 rounded-full" style={{ background: p.hex, boxShadow: paint === p.hex ? '0 0 0 3px #fff, 0 0 0 5px #fbbf24' : 'inset 0 0 0 1px rgba(255,255,255,0.4)' }} />
            ))}
            <label className="ml-1 flex items-center gap-1 text-xs opacity-80">สีอื่น <input type="color" value={paint} onChange={(e) => setPaint(e.target.value.toUpperCase())} className="h-8 w-8 rounded bg-transparent" /></label>
          </div>
          <div className="mb-2 select-none rounded-xl bg-white p-2" style={{ touchAction: 'none' }}>
            <div style={{ display: 'grid', gridTemplateColumns: `repeat(${ch.cols}, 1fr)`, gap: 5 }}>
              {ch.cells.map((h, i) => (
                <div key={i} role="button" aria-label={`ช่อง ${i + 1}`}
                  onPointerDown={(e) => { e.preventDefault(); painting.current = true; paintCell(i); }}
                  onPointerEnter={() => { if (painting.current) paintCell(i); }}
                  style={{ aspectRatio: '1', borderRadius: 8, background: h, cursor: 'pointer', boxShadow: isLight(h) ? 'inset 0 0 0 2px #d9d4e4' : 'inset 0 -3px 0 rgba(0,0,0,0.12)' }} />
              ))}
            </div>
          </div>
          <div className="mb-4 flex flex-wrap gap-1.5">
            <span className="w-full text-xs opacity-80">สุ่มข้อนี้ใหม่ (ใช้สีที่เลือกไว้ด้านบน):</span>
            {([1, 2, 3] as Level[]).map((l) => <button key={l} className={btn} onClick={() => reroll(l)}>🎲 {LEVEL_NAMES[l]}</button>)}
            <button className={btn} onClick={() => upCh(selected, (c) => ({ ...c, level: undefined, cells: c.cells.map(() => paint) }))}>เทสีนี้ทั้งหมด</button>
            <button className={btn} onClick={() => upCh(selected, (c) => ({ ...c, level: undefined, cells: c.cells.map(() => '#FFFFFF') }))}>ล้างเป็นขาว</button>
          </div>
        </>
      )}
    </div>
  );
};

export default StudioPanel;
