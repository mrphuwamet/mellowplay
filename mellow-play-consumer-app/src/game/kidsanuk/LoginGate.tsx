import React, { useState } from 'react';
import { login } from './serverApi';

/** The studio is for staff: nothing is shown until someone signs in (with the CRM account). The sign-in then lasts a year on this device. */
const LoginGate: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try { await login(email, pw); onDone(); } catch (x: any) { setErr(x?.message || 'เข้าสู่ระบบไม่สำเร็จ'); setBusy(false); }
  };
  const inp = 'w-full rounded-lg bg-white/10 px-3 py-2.5 text-base text-white placeholder-white/40';
  return (
    <div className="fixed inset-0 flex items-center justify-center bg-[#1b1530] p-4 text-white" data-testid="login-gate">
      <form onSubmit={submit} className="w-full max-w-sm space-y-3 rounded-2xl bg-[#2d2257] p-6 shadow-2xl">
        <h1 className="text-xl font-extrabold">สตูดิโอ · คิดสนุก 1 2 3 4</h1>
        <p className="text-sm opacity-80">สำหรับเจ้าหน้าที่ ใช้อีเมลและรหัสผ่านเดียวกับ CRM เข้าครั้งเดียว เครื่องนี้จะจำไว้ 1 ปี</p>
        <label className="block text-sm">อีเมล<input className={inp} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus /></label>
        <label className="block text-sm">รหัสผ่าน<input className={inp} type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} required /></label>
        {err && <p className="rounded bg-red-500/30 p-2 text-sm" role="alert">{err}</p>}
        <button type="submit" disabled={busy} className="w-full rounded-xl bg-amber-300 py-2.5 text-base font-extrabold text-slate-900 disabled:opacity-60">{busy ? 'กำลังเข้า…' : 'เข้าสู่ระบบ'}</button>
      </form>
    </div>
  );
};

export default LoginGate;
