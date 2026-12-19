import axios from 'axios';
import { API_BASE_URL } from '../../utils/apiClient';
import type { ChallengeSet } from './model';

/**
 * Talks to the studio storage on the server (/admin/kidsanuk/...). It uses its own bare client, not the site-wide one, because
 * the site-wide client attaches the learner's login and redirects on 401; here a CRM staff token is needed, and a 401 just
 * means "sign in again" inside the studio.
 */
const http = axios.create({ baseURL: API_BASE_URL, timeout: 20000 });
const TOKEN_KEY = 'kk_staff_token_v1';
const USER_KEY = 'kk_staff_user_v1';

export interface StaffUser { id: number; fullName: string; email: string }
export interface ServerSet { id: string; version: number; sortOrder: number; updatedAt: string; updatedBy: string | null; data: ChallengeSet }
export interface ServerBeatMap { bpm: number; offsetSec: number; beatsPerBar: number; durationSec: number }
export interface HistoryItem { id: number; version: number; savedBy: string | null; savedAt: string; size: number }

/** What went wrong, in the terms the sync logic cares about. */
export class ApiError extends Error {
  kind: 'auth' | 'conflict' | 'invalid' | 'network' | 'server';
  status: number;
  body: any;
  constructor(kind: ApiError['kind'], status: number, message: string, body?: any) { super(message); this.kind = kind; this.status = status; this.body = body; }
}

function classify(e: any): ApiError {
  const status = e?.response?.status as number | undefined;
  const body = e?.response?.data;
  const msg = body?.message || e?.message || 'เกิดข้อผิดพลาด';
  if (!status) return new ApiError('network', 0, 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้');
  if (status === 401 || status === 403) return new ApiError('auth', status, 'ต้องเข้าสู่ระบบใหม่', body);
  if (status === 409) return new ApiError('conflict', status, msg, body);
  if (status >= 400 && status < 500) return new ApiError('invalid', status, msg, body);
  return new ApiError('server', status, msg, body);
}

// (kept in localStorage: the sign-in lasts a year, so a device only signs in once)
const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* blocked */ } },
  del: (k: string) => { try { localStorage.removeItem(k); } catch { /* blocked */ } },
};

export const getToken = () => store.get(TOKEN_KEY);
export function getUser(): StaffUser | null { try { return JSON.parse(store.get(USER_KEY) || 'null'); } catch { return null; } }
export function signOut() { store.del(TOKEN_KEY); store.del(USER_KEY); }

async function call<T>(fn: () => Promise<{ data: T }>): Promise<T> {
  try { return (await fn()).data; } catch (e) { const err = classify(e); if (err.kind === 'auth') signOut(); throw err; }
}
const auth = () => ({ headers: { Authorization: `Bearer ${getToken() ?? ''}` } });

export async function login(email: string, password: string): Promise<StaffUser> {
  try {
    const { data } = await http.post('/auth/admin/login', { email: email.trim(), password, longSession: true });
    if (!data?.token) throw new ApiError('invalid', 400, data?.message || 'เข้าสู่ระบบไม่สำเร็จ');
    const user: StaffUser = { id: data.user.id, fullName: data.user.fullName, email: data.user.email };
    store.set(TOKEN_KEY, data.token); store.set(USER_KEY, JSON.stringify(user));
    return user;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    const err = classify(e);
    // a wrong password comes back as 401/400: say so plainly rather than "sign in again"
    if (err.kind === 'auth' || err.kind === 'invalid') throw new ApiError('invalid', err.status, 'อีเมลหรือรหัสผ่านไม่ถูกต้อง');
    throw err;
  }
}

export const listSets = () => call<{ sets: ServerSet[]; deleted: { id: string; version: number }[] }>(() => http.get('/admin/kidsanuk/sets', auth()));
export const putSet = (id: string, data: ChallengeSet, baseVersion: number | null, sortOrder: number) =>
  call<{ set: { version: number } }>(() => http.put(`/admin/kidsanuk/sets/${encodeURIComponent(id)}`, { data, baseVersion, sortOrder }, auth()));
export const deleteSet = (id: string, baseVersion: number) =>
  call<{ success: boolean }>(() => http.delete(`/admin/kidsanuk/sets/${encodeURIComponent(id)}`, { ...auth(), params: { baseVersion } }));
export const listHistory = (id: string) => call<{ history: HistoryItem[] }>(() => http.get(`/admin/kidsanuk/sets/${encodeURIComponent(id)}/history`, auth()));
export const getHistory = (id: string, hid: number) => call<{ version: number; data: ChallengeSet }>(() => http.get(`/admin/kidsanuk/sets/${encodeURIComponent(id)}/history/${hid}`, auth()));
export const getBeatMap = () => call<{ beatMap: ServerBeatMap | null; version: number }>(() => http.get('/admin/kidsanuk/beatmap', auth()));
export const putBeatMap = (data: ServerBeatMap, baseVersion: number) => call<{ version: number }>(() => http.put('/admin/kidsanuk/beatmap', { data, baseVersion }, auth()));

/** Uploads a data: URL picture to the file store and returns its public address. */
export async function uploadImage(dataUrl: string): Promise<string> {
  const blob = await (await fetch(dataUrl)).blob();
  const ext = blob.type === 'image/jpeg' ? 'jpg' : 'png';
  const form = new FormData();
  form.append('file', blob, `celebration.${ext}`);
  form.append('folder', 'kidsanuk');
  const r = await call<{ success: boolean; url: string }>(() => http.post('/admin/upload', form, { ...auth(), timeout: 60000 }));
  if (!r.url) throw new ApiError('server', 500, 'อัปโหลดรูปไม่สำเร็จ');
  // the file store answers with the address of whichever server received the upload, which is the one we want
  return r.url;
}
