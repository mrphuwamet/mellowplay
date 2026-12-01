import axios from 'axios';
import { API_BASE_URL } from '../../utils/apiClient';

// A bare instance, not the app-wide apiClient: that one attaches whatever
// consumer login is in localStorage and treats any 401 as "your session
// expired", clearing it. A draw session is a separate credential with its own
// expiry, and a kid's tablet should never be able to sign a parent out.
const http = axios.create({ baseURL: `${API_BASE_URL}/draw`, timeout: 15000 });

export interface AccessInfo { name: string; themeKey: string; themeConfig?: any; open: boolean; requiresPin: boolean; isTest?: boolean }
export interface DrawCategory { id: number; name: string; description: string | null; available: boolean }
export interface DrawConfig { name: string; themeKey: string; themeConfig: any; categories: DrawCategory[]; isTest?: boolean }
export interface DrawResult {
  logId: number;
  categoryName: string;
  isTest?: boolean;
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
  async info(code: string, opts?: { test?: boolean; tt?: string }): Promise<AccessInfo> {
    const params: Record<string, string> = {};
    if (opts?.test) params.test = '1';
    if (opts?.tt) params.tt = opts.tt;
    return (await http.get(`/access/${encodeURIComponent(code)}/info`, { params })).data;
  },
  async verifyPin(code: string, pin: string, opts?: { isTest?: boolean; testToken?: string }): Promise<string> {
    return (await http.post(`/access/${encodeURIComponent(code)}/verify-pin`, {
      pin,
      ...(opts?.isTest ? { isTest: true } : {}),
      ...(opts?.testToken ? { testToken: opts.testToken } : {}),
    })).data.sessionToken;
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
