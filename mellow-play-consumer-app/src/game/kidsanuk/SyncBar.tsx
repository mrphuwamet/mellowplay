import React, { useState } from 'react';
import type { HistoryItem } from './serverApi';
import type { Conflict, SyncStatus } from './useServerSync';
import type { StaffUser } from './serverApi';
import { Mini } from './StudioPanel';

const btn = 'rounded-lg border border-white/30 bg-white/10 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-white/20 active:scale-95 disabled:opacity-40';
const inp = 'w-full rounded bg-white/10 px-2 py-1.5 text-sm text-white placeholder-white/40';

const LABEL: Record<SyncStatus, { text: string; dot: string }> = {
  signedOut: { text: 'ยังไม่ได้เข้าสู่ระบบ · บันทึกไว้ในเครื่องนี้เท่านั้น', dot: 'bg-gray-400' },
  checking: { text: 'กำลังเช็กกับเซิร์ฟเวอร์…', dot: 'bg-sky-300 animate-pulse' },
  saved: { text: 'บันทึกบนเซิร์ฟเวอร์แล้ว', dot: 'bg-green-400' },
  pending: { text: 'มีการแก้ไขที่ยังไม่ได้บันทึก', dot: 'bg-amber-300' },
  saving: { text: 'กำลังบันทึก…', dot: 'bg-sky-300 animate-pulse' },
  offline: { text: 'ต่อเน็ตไม่ได้ · เก็บไว้ในเครื่อง จะลองบันทึกใหม่เอง', dot: 'bg-orange-400' },
  error: { text: 'บันทึกไม่สำเร็จ', dot: 'bg-red-400' },
  conflict: { text: 'มีคนอื่นแก้ชุดเดียวกัน · ต้องเลือกว่าจะใช้ของใคร', dot: 'bg-red-400 animate-pulse' },
};

interface Props {
  user: StaffUser | null;
  status: SyncStatus;
  message: string;
  notice: string;
  onClearNotice: () => void;
  autosave: boolean;
  onAutosave: (on: boolean) => void;
  savedAt: Date | null;
  conflicts: Conflict[];
  onResolve: (id: string, choice: 'mine' | 'theirs' | 'both') => void;
  onSave: () => void;
  onSignIn: (email: string, password: string) => Promise<void>;
  onSignOut: () => void;
  loadHistory: (id: string) => Promise<HistoryItem[]>;
  onRestore: (id: string, hid: number) => Promise<void>;
  activeSetId: string;
  activeSetName: string;
  localOnly: number;
}

const time = (d: Date) => d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

const SyncBar: React.FC<Props> = (p) => {
  const [dlg, setDlg] = useState<'login' | 'history' | null>(null);
  const L = LABEL[p.status];

  return (
    <section className="mb-3 rounded-xl border border-white/20 bg-white/5 p-2.5 text-xs" aria-label="การบันทึกบนเซิร์ฟเวอร์" data-testid="sync-bar" data-status={p.status}>
      <div className="flex items-center gap-2">
        <span className={'inline-block h-2.5 w-2.5 shrink-0 rounded-full ' + L.dot} aria-hidden />
        <span className="font-semibold" role="status" aria-live="polite">{L.text}</span>
        {p.savedAt && p.status === 'saved' && <span className="opacity-60">{time(p.savedAt)}</span>}
      </div>
      {p.message && <p className="mt-1 rounded bg-red-500/30 p-1.5">{p.message}</p>}
      {p.notice && <p className="mt-1 flex items-start justify-between gap-2 rounded bg-sky-500/25 p-1.5"><span>{p.notice}</span><button className="shrink-0 underline" onClick={p.onClearNotice}>ปิด</button></p>}

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {p.user ? (
          <>
            <button className={btn} onClick={p.onSave} disabled={p.status === 'saving' || p.status === 'conflict'} title="บันทึกตอนนี้ (Ctrl + S)">💾 บันทึกตอนนี้</button>
            <button className={btn} onClick={() => setDlg('history')} title="ดูและย้อนกลับไปเวอร์ชันก่อนหน้าของชุดนี้">🕘 ประวัติ</button>
            <label className="ml-auto flex items-center gap-1.5"><input type="checkbox" checked={p.autosave} onChange={(e) => p.onAutosave(e.target.checked)} /> บันทึกอัตโนมัติ</label>
          </>
        ) : (
          <button className={btn + ' border-amber-300 bg-amber-400/20'} onClick={() => setDlg('login')}>🔑 เข้าสู่ระบบเพื่อบันทึกบนเซิร์ฟเวอร์</button>
        )}
      </div>
      {p.user && <p className="mt-1.5 opacity-70">เข้าสู่ระบบเป็น {p.user.fullName} · <button className="underline" onClick={p.onSignOut}>ออก</button>{p.localOnly > 0 && <> · {p.localOnly} ชุดยังอยู่ในเครื่องเท่านั้น (แก้ชุดนั้นหรือกด “บันทึกตอนนี้” เพื่อขึ้นเซิร์ฟเวอร์)</>}</p>}

      {dlg === 'login' && !p.user && <LoginDialog onClose={() => setDlg(null)} onSignIn={p.onSignIn} />}
      {dlg === 'history' && p.user && <HistoryDialog setId={p.activeSetId} name={p.activeSetName} load={p.loadHistory} onRestore={p.onRestore} onClose={() => setDlg(null)} />}
      {p.conflicts.length > 0 && <ConflictDialog c={p.conflicts[0]} more={p.conflicts.length - 1} onResolve={p.onResolve} />}
    </section>
  );
};

const Modal: React.FC<{ title: string; onClose?: () => void; children: React.ReactNode; testId: string }> = ({ title, onClose, children, testId }) => (
  <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label={title} data-testid={testId}>
    <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-[#2d2257] p-4 text-sm text-white shadow-2xl">
      <div className="mb-3 flex items-center justify-between"><h2 className="text-base font-extrabold">{title}</h2>{onClose && <button className="text-lg leading-none opacity-70 hover:opacity-100" onClick={onClose} aria-label="ปิด">✕</button>}</div>
      {children}
    </div>
  </div>
);

const LoginDialog: React.FC<{ onClose: () => void; onSignIn: (e: string, p: string) => Promise<void> }> = ({ onClose, onSignIn }) => {
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setBusy(true); setErr('');
    try { await onSignIn(email, pw); onClose(); } catch (e: any) { setErr(e?.message || 'เข้าสู่ระบบไม่สำเร็จ'); setBusy(false); }
  };
  return (
    <Modal title="เข้าสู่ระบบเจ้าหน้าที่" onClose={onClose} testId="login-dialog">
      <form onSubmit={submit} className="space-y-2">
        <p className="text-xs opacity-80">ใช้อีเมลและรหัสผ่านเดียวกับที่เข้า CRM. ระบบจะจำไว้เฉพาะในแท็บนี้ ปิดแท็บแล้วต้องเข้าใหม่</p>
        <label className="block">อีเมล<input className={inp} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus /></label>
        <label className="block">รหัสผ่าน<input className={inp} type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} required /></label>
        {err && <p className="rounded bg-red-500/30 p-1.5" role="alert">{err}</p>}
        <div className="flex justify-end gap-2 pt-1"><button type="button" className={btn} onClick={onClose}>ยกเลิก</button><button type="submit" className={btn + ' bg-amber-400/30'} disabled={busy}>{busy ? 'กำลังเข้า…' : 'เข้าสู่ระบบ'}</button></div>
      </form>
    </Modal>
  );
};

const ConflictDialog: React.FC<{ c: Conflict; more: number; onResolve: (id: string, ch: 'mine' | 'theirs' | 'both') => void }> = ({ c, more, onResolve }) => (
  <Modal title="มีคนอื่นแก้ชุดนี้ไปแล้ว" testId="conflict-dialog">
    <p className="mb-2">ชุด “{c.title}” {c.remote ? 'ถูกแก้บนเซิร์ฟเวอร์ ระหว่างที่คุณก็แก้อยู่' : 'ถูกลบบนเซิร์ฟเวอร์ ระหว่างที่คุณก็แก้อยู่'}. เลือกว่าจะเก็บของใคร (ไม่มีอะไรถูกเขียนทับจนกว่าจะเลือก)</p>
    {c.remote && (
      <div className="mb-2 flex items-center gap-2 rounded bg-white/10 p-2 text-xs">
        <span>ของเซิร์ฟเวอร์ (เวอร์ชัน {c.remote.version})</span>
        <div className="flex gap-1 overflow-x-auto">{c.remote.data.challenges.slice(0, 4).map((ch) => <Mini key={ch.id} c={ch} size={7} />)}</div>
      </div>
    )}
    <div className="flex flex-col gap-1.5">
      <button className={btn + ' text-left'} onClick={() => onResolve(c.id, 'both')}><b>เก็บทั้งสอง</b> · ของฉันเป็นชุดใหม่ และใช้ของเซิร์ฟเวอร์ในชุดเดิม (ปลอดภัยที่สุด)</button>
      <button className={btn + ' text-left'} onClick={() => onResolve(c.id, 'mine')}><b>ใช้ของฉัน</b> · {c.remote ? 'เขียนทับของเซิร์ฟเวอร์ (เวอร์ชันนั้นยังดูได้ในประวัติ)' : 'สร้างชุดนี้กลับขึ้นเซิร์ฟเวอร์อีกครั้ง'}</button>
      <button className={btn + ' text-left'} onClick={() => onResolve(c.id, 'theirs')}><b>ใช้ของเซิร์ฟเวอร์</b> · {c.remote ? 'ทิ้งการแก้ไขของฉัน' : 'ลบชุดนี้ออกจากเครื่องนี้ด้วย'}</button>
    </div>
    {more > 0 && <p className="mt-2 text-xs opacity-70">ยังมีอีก {more} ชุดที่ต้องเลือก</p>}
  </Modal>
);

const HistoryDialog: React.FC<{ setId: string; name: string; load: (id: string) => Promise<HistoryItem[]>; onRestore: (id: string, hid: number) => Promise<void>; onClose: () => void }> = ({ setId, name, load, onRestore, onClose }) => {
  const [items, setItems] = useState<HistoryItem[] | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState<number | null>(null);
  React.useEffect(() => { load(setId).then(setItems).catch((e) => setErr(e?.message || 'โหลดประวัติไม่สำเร็จ')); }, [setId, load]);
  const restore = async (it: HistoryItem) => {
    if (!window.confirm(`ย้อนชุด “${name}” กลับไปเวอร์ชันที่บันทึกเมื่อ ${it.savedAt}?\nสิ่งที่แก้ไว้ตอนนี้จะอยู่ในประวัติเช่นกัน`)) return;
    setBusy(it.id);
    try { await onRestore(setId, it.id); onClose(); } catch (e: any) { setErr(e?.message || 'ย้อนไม่สำเร็จ'); setBusy(null); }
  };
  return (
    <Modal title={`ประวัติของ “${name}”`} onClose={onClose} testId="history-dialog">
      {err && <p className="mb-2 rounded bg-red-500/30 p-1.5">{err}</p>}
      {!items && !err && <p className="opacity-70">กำลังโหลด…</p>}
      {items && items.length === 0 && <p className="opacity-70">ยังไม่มีประวัติ</p>}
      <ul className="space-y-1.5">
        {items?.map((it, i) => (
          <li key={it.id} className="flex items-center justify-between gap-2 rounded bg-white/10 p-2 text-xs">
            <span>{it.savedAt} UTC<br /><span className="opacity-70">โดย {it.savedBy || 'ไม่ทราบ'} · เวอร์ชัน {it.version}{i === 0 ? ' (ล่าสุด)' : ''}</span></span>
            {i > 0 && <button className={btn} onClick={() => restore(it)} disabled={busy !== null}>ย้อนกลับมาเวอร์ชันนี้</button>}
          </li>
        ))}
      </ul>
    </Modal>
  );
};

export default SyncBar;
