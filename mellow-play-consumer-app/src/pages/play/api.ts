import axios from 'axios';
import { API_BASE_URL } from '../../utils/apiClient';

// A bare instance, not the app-wide apiClient: that one attaches whatever
// consumer login is in localStorage and treats any 401 as "your session
// expired", clearing it. A draw session is a separate credential with its own
// expiry, and a kid's tablet should never be able to sign a parent out.
const http = axios.create({ baseURL: `${API_BASE_URL}/draw`, timeout: 15000 });

export interface AccessInfo { name: string; themeKey: string; open: boolean; requiresPin: boolean }
export interface DrawCategory { id: number; name: string; description: string | null; available: boolean }
export interface DrawConfig { name: string; themeKey: string; themeConfig: any; categories: DrawCategory[] }
export interface DrawResult {
  logId: number;
  categoryName: string;
  prize: { name: string; description: string | null; imageUrl: string | null; tier: 'STANDARD' | 'SPECIAL' };
}

const auth = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } });

export interface DrawError {
  status: number;
  code?: string;
  message: string;
  /** No response at all: offline, timeout, or the server unreachable. */
  network: boolean;
}

export function toDrawError(e: any): DrawError {
  const r = e?.response;
  return {
    status: r?.status ?? 0,
    code: r?.data?.code,
    message: r?.data?.message || e?.message || 'error',
    network: !r,
  };
}

export const drawApi = {
  async info(code: string): Promise<AccessInfo> {
    return (await http.get(`/access/${encodeURIComponent(code)}/info`)).data;
  },
  async verifyPin(code: string, pin: string): Promise<string> {
    return (await http.post(`/access/${encodeURIComponent(code)}/verify-pin`, { pin })).data.sessionToken;
  },
  async config(token: string): Promise<DrawConfig> {
    return (await http.get('/session/config', auth(token))).data;
  },
  async play(token: string, body: { categoryId: number; idempotencyKey: string; nickname?: string }): Promise<DrawResult> {
    return (await http.post('/session/play', body, auth(token))).data;
  },
};

/** Per-draw key; the server turns a repeat of it into "same prize, no second deduction". */
export function newIdempotencyKey(): string {
  const c: any = typeof crypto !== 'undefined' ? crypto : null;
  if (c?.randomUUID) return c.randomUUID();
  return `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
