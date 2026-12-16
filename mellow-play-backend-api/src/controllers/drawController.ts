import { Context } from 'hono';
import { Bindings, Variables } from '../types/env';
import { ConfigService } from '../services/configService';
import { AuthService } from '../services/authService';
import { DrawRepository, DrawEvent, DrawLog, isDrawEventPlayable } from '../repositories/drawRepository';
import { eligibleCandidates, pickWeighted } from '../services/drawEngine';

type C = Context<{ Bindings: Bindings; Variables: Variables }>;

const SESSION_SECONDS = 60 * 60 * 12;
const THEMES = ['christmas']; // add a key here when a new theme module ships
const TIERS = ['STANDARD', 'SPECIAL'];
const MAX_CLAIM_ATTEMPTS = 6;
const PIN_MAX_FAILS = 8;
const PIN_WINDOW_SECONDS = 15 * 60;

const bad = (c: C, message: string, status = 400) => c.json({ success: false, message }, status as any);
const str = (v: any, max: number) => (v == null ? null : String(v).trim().slice(0, max) || null);
const num = (v: any) => (v === '' || v == null ? NaN : Number(v));

// What the player is allowed to see of a result — and nothing else.
const publicPrize = (l: DrawLog) => ({
  logId: l.id,
  prize: { name: l.prize_name, description: l.prize_description, imageUrl: l.prize_image_url, tier: l.effect_tier },
  categoryName: l.category_name,
});

function isNotExpired(ev: DrawEvent | null | undefined): boolean {
  if (!ev) return false;
  return !(ev.expires_at && new Date(ev.expires_at).getTime() < Date.now());
}

/**
 * Stateless CRM-issued test token tied to both event ID and secret link token,
 * so rotating the event link invalidates previously copied test links too.
 */
async function makeTestToken(ev: DrawEvent, secret: string): Promise<string> {
  const data = new TextEncoder().encode(`draw_test:${ev.id}:${ev.token}`);
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, data);
  return Array.from(new Uint8Array(sig)).slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function verifyTestToken(ev: DrawEvent | null | undefined, token: string | null | undefined, secret: string): Promise<boolean> {
  if (!ev || !token || typeof token !== 'string') return false;
  const expected = await makeTestToken(ev, secret);
  if (token.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ token.charCodeAt(i);
  return diff === 0;
}

function parseThemeConfig(raw: string | null | undefined): any {
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

export class DrawController {
  private repo(c: C) { return new DrawRepository(new ConfigService(c.env).db); }

  // ======================================================================
  // Player side (public routes, outside /admin so the CRM gate is not in play)
  // ======================================================================

  /** Says only what the entry page needs: a name, a theme, and whether a PIN is asked for. */
  async accessInfo(c: C) {
    try {
      const ev = await this.repo(c).findEventByCode(c.req.param('code'));
      if (!ev) return bad(c, 'ลิงก์นี้ไม่ถูกต้อง', 404);
      const isTestReq = c.req.query('test') === '1';
      const tt = c.req.query('tt');
      const hasValidTestToken = tt ? await verifyTestToken(ev, tt, new ConfigService(c.env).jwtSecret) : false;
      // Test mode is only for the link the CRM issues (it carries a signed token). Asking for it
      // without one is refused outright, not quietly treated as a normal visit: a half-copied test
      // link must never turn into a real draw that spends stock.
      if (isTestReq && !hasValidTestToken) return bad(c, 'ลิงก์ทดสอบไม่ถูกต้อง', 403);
      if (ev.status === 'draft' && !hasValidTestToken) return bad(c, 'ลิงก์นี้ไม่ถูกต้อง', 404);
      const open = isDrawEventPlayable(ev) || (hasValidTestToken && ev.status === 'draft' && isNotExpired(ev));
      return c.json({
        success: true, name: ev.name, themeKey: ev.theme_key,
        themeConfig: parseThemeConfig(ev.theme_config),
        open, requiresPin: !!ev.pin_hash, isTest: isTestReq && open,
      });
    } catch (e: any) { return bad(c, e.message, 500); }
  }

  async verifyPin(c: C) {
    try {
      const config = new ConfigService(c.env);
      const ev = await this.repo(c).findEventByCode(c.req.param('code'));
      const body = await c.req.json().catch(() => ({ pin: '' }));
      const isTestReq = body.isTest === true;
      const hasValidTestToken = body.testToken ? await verifyTestToken(ev, String(body.testToken), config.jwtSecret) : false;
      // Without the CRM-issued token nobody gets a test session. Otherwise any player could ask for one,
      // draw unlimited simulated prizes, learn the whole prize pool and odds, and screenshot a fake win.
      if (isTestReq && !hasValidTestToken) return bad(c, 'ลิงก์ทดสอบไม่ถูกต้อง', 403);
      const playable = isDrawEventPlayable(ev) || (hasValidTestToken && ev?.status === 'draft' && isNotExpired(ev));
      if (!ev || !playable) return bad(c, 'ลิงก์นี้ถูกปิดหรือหมดอายุแล้ว', 403);

      if (ev.pin_hash) {
        // A 4-8 digit PIN on a public endpoint is guessable without a throttle.
        const ip = c.req.header('cf-connecting-ip') || 'unknown';
        const failKey = `draw_pin_fail:${ev.id}:${ip}`;
        const fails = parseInt((await config.kv.get(failKey)) || '0', 10);
        if (fails >= PIN_MAX_FAILS) return bad(c, 'ลองผิดหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่', 429);

        if (!(await AuthService.verifyPassword(String(body.pin || ''), ev.pin_hash))) {
          await config.kv.put(failKey, String(fails + 1), { expirationTtl: PIN_WINDOW_SECONDS });
          return bad(c, 'รหัสไม่ถูกต้อง', 401);
        }
        await config.kv.delete(failKey);
      }

      const sessionToken = await AuthService.generateTokenWithExpiry(
        { type: 'draw_access', eventId: ev.id, isTest: isTestReq }, config.jwtSecret, SESSION_SECONDS
      );
      return c.json({ success: true, sessionToken, expiresIn: SESSION_SECONDS, isTest: isTestReq });
    } catch (e: any) { return bad(c, e.message, 500); }
  }

  /** Resolves the Bearer session to a live event, re-checked on every call so closing an event bites at once. */
  private async sessionEvent(c: C): Promise<{ ev: DrawEvent; isTest: boolean } | Response> {
    const header = c.req.header('Authorization');
    const token = header?.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return bad(c, 'Unauthorized', 401);
    const payload = await AuthService.verifyToken(token, new ConfigService(c.env).jwtSecret);
    if (!payload || payload.type !== 'draw_access') return bad(c, 'Unauthorized', 401);
    const ev = await this.repo(c).findEventById(payload.eventId);
    const isTest = payload.isTest === true;
    const playable = isTest
      ? (!!ev && (ev.status === 'active' || ev.status === 'draft') && isNotExpired(ev))
      : isDrawEventPlayable(ev);
    if (!playable) return bad(c, 'กิจกรรมนี้ปิดแล้วหรือหมดอายุแล้ว', 403);
    return { ev: ev as DrawEvent, isTest };
  }

  /** Theme and category names. Deliberately no prizes, weights, stock or tiers. */
  async sessionConfig(c: C) {
    try {
      const sess = await this.sessionEvent(c);
      if (sess instanceof Response) return sess;
      const { ev, isTest } = sess;
      const repo = this.repo(c);
      const [categories, available] = await Promise.all([repo.listCategories(ev.id, true), repo.categoryAvailability(ev.id)]);
      const themeConfig = parseThemeConfig(ev.theme_config);
      return c.json({
        success: true, name: ev.name, themeKey: ev.theme_key, themeConfig, isTest,
        categories: categories.map((k) => ({ id: k.id, name: k.name, description: k.description, available: available.has(k.id) })),
      });
    } catch (e: any) { return bad(c, e.message, 500); }
  }

  async play(c: C) {
    try {
      const sess = await this.sessionEvent(c);
      if (sess instanceof Response) return sess;
      const { ev, isTest } = sess;
      const repo = this.repo(c);

      const body = await c.req.json().catch(() => ({}));
      const categoryId = parseInt(body.categoryId);
      const key = typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim() : '';
      if (!Number.isInteger(categoryId)) return bad(c, 'categoryId is required');
      if (key.length < 8 || key.length > 64) return bad(c, 'idempotencyKey is required');
      const nickname = str(body.nickname, 40);

      // Test mode simulates the exact weighted pick without deducting stock or writing logs.
      if (isTest) {
        const category = await repo.findCategory(categoryId);
        if (!category || category.event_id !== ev.id || !category.is_active) return bad(c, 'ไม่พบหมวดรางวัลนี้', 404);
        const pool = eligibleCandidates(await repo.drawablePrizes(categoryId));
        const chosen = pickWeighted(pool);
        if (!chosen) {
          return c.json({ success: false, code: 'CATEGORY_EXHAUSTED', message: 'รางวัลในหมวดนี้หมดแล้ว' }, 409);
        }
        return c.json({
          success: true,
          isTest: true,
          logId: 0,
          categoryName: category.name,
          prize: { name: chosen.name, description: chosen.description, imageUrl: chosen.image_url, tier: chosen.effect_tier },
        });
      }

      // A retry after a lost response: hand back the original result, deduct nothing.
      const prior = await repo.findLogByKey(ev.id, key);
      if (prior) return c.json({ success: true, replayed: true, ...publicPrize(prior) });

      const category = await repo.findCategory(categoryId);
      if (!category || category.event_id !== ev.id || !category.is_active) return bad(c, 'ไม่พบหมวดรางวัลนี้', 404);

      for (let attempt = 0; attempt < MAX_CLAIM_ATTEMPTS; attempt++) {
        // Filter first, pick second: a sold-out prize is never in the sum.
        const pool = eligibleCandidates(await repo.drawablePrizes(categoryId));
        const chosen = pickWeighted(pool);
        if (!chosen) {
          return c.json({ success: false, code: 'CATEGORY_EXHAUSTED', message: 'รางวัลในหมวดนี้หมดแล้ว' }, 409);
        }
        const outcome = await repo.claim(chosen.id, ev.id, nickname, key);
        if (outcome === 'won' || outcome === 'duplicate') {
          const log = await repo.findLogByKey(ev.id, key);
          if (log) return c.json({ success: true, replayed: outcome === 'duplicate', ...publicPrize(log) });
        }
        // 'lost': another device took the last unit between our read and write. Re-pick.
      }
      return c.json({ success: false, code: 'BUSY', message: 'ระบบกำลังยุ่ง กรุณาลองอีกครั้ง' }, 409);
    } catch (e: any) { return bad(c, e.message, 500); }
  }

  // ======================================================================
  // CRM side (under /admin/*, so requireCrmAuth applies)
  // ======================================================================

  async listEvents(c: C) {
    try { return c.json({ success: true, events: await this.repo(c).listEvents().then((r) => r.map(stripPin)) }); }
    catch (e: any) { return bad(c, e.message, 500); }
  }

  async createEvent(c: C) {
    try {
      const b = await c.req.json();
      const name = str(b.name, 120);
      if (!name) return bad(c, 'กรุณาระบุชื่อกิจกรรม');
      const themeKey = b.themeKey || 'christmas';
      if (!THEMES.includes(themeKey)) return bad(c, 'ธีมไม่ถูกต้อง');
      const pin = str(b.pin, 8);
      if (pin && !/^\d{4,8}$/.test(pin)) return bad(c, 'PIN ต้องเป็นตัวเลข 4-8 หลัก');
      const created = await this.repo(c).createEvent(
        name, themeKey, b.themeConfig ? JSON.stringify(b.themeConfig) : null, pin, b.expiresAt || null,
        c.get('crmUser')?.userId ?? null,
      );
      return c.json({ success: true, ...created });
    } catch (e: any) { return bad(c, e.message, 500); }
  }

  async getEvent(c: C) {
    try {
      const repo = this.repo(c);
      const id = parseInt(c.req.param('id'));
      const ev = await repo.findEventById(id);
      if (!ev) return bad(c, 'ไม่พบกิจกรรม', 404);
      const [categories, prizes, awarded, testToken] = await Promise.all([
        repo.listCategories(id), repo.listPrizesForEvent(id), repo.awardedCounts(id),
        makeTestToken(ev, new ConfigService(c.env).jwtSecret),
      ]);
      return c.json({
        success: true,
        event: { ...stripPin(ev), test_token: testToken },
        categories: categories.map((k) => {
          const mine = prizes.filter((p) => p.category_id === k.id);
          // The odds as they really are right now: out-of-stock prizes excluded,
          // the rest renormalised — exactly what the draw itself computes.
          const live = eligibleCandidates(mine.filter((p) => p.is_active));
          const total = live.reduce((s, p) => s + p.weight, 0);
          return {
            ...k,
            totalWeight: total,
            drawable: live.length > 0,
            // Counts for the whole category: what was loaded, what has gone, what is left.
            totals: {
              prizeTypes: mine.length,
              initial: mine.reduce((s, p) => s + p.stock_initial, 0),
              awarded: mine.reduce((s, p) => s + (awarded.get(p.id) ?? 0), 0),
              remaining: mine.reduce((s, p) => s + p.stock, 0),
            },
            prizes: mine.map((p) => ({
              ...p,
              awarded: awarded.get(p.id) ?? 0,
              effectivePct: total > 0 && live.some((x) => x.id === p.id) ? Math.round((p.weight / total) * 10000) / 100 : 0,
            })),
          };
        }),
      });
    } catch (e: any) { return bad(c, e.message, 500); }
  }

  async updateEvent(c: C) {
    try {
      const repo = this.repo(c);
      const id = parseInt(c.req.param('id'));
      if (!(await repo.findEventById(id))) return bad(c, 'ไม่พบกิจกรรม', 404);
      const b = await c.req.json();
      const f: any = {};
      if (b.name !== undefined) { f.name = str(b.name, 120); if (!f.name) return bad(c, 'กรุณาระบุชื่อกิจกรรม'); }
      if (b.themeKey !== undefined) { if (!THEMES.includes(b.themeKey)) return bad(c, 'ธีมไม่ถูกต้อง'); f.themeKey = b.themeKey; }
      if (b.themeConfig !== undefined) f.themeConfig = b.themeConfig ? JSON.stringify(b.themeConfig) : null;
      if (b.status !== undefined) { if (!['draft', 'active', 'closed'].includes(b.status)) return bad(c, 'สถานะไม่ถูกต้อง'); f.status = b.status; }
      if (b.expiresAt !== undefined) f.expiresAt = b.expiresAt || null;
      if (b.clearPin) f.pinHash = '';
      else if (b.pin !== undefined && b.pin !== null && String(b.pin).trim() !== '') {
        const pin = String(b.pin).trim();
        if (!/^\d{4,8}$/.test(pin)) return bad(c, 'PIN ต้องเป็นตัวเลข 4-8 หลัก');
        f.pinHash = await AuthService.hashPassword(pin);
      }
      await repo.updateEvent(id, f);
      return c.json({ success: true });
    } catch (e: any) { return bad(c, e.message, 500); }
  }

  async rotateLink(c: C) {
    try {
      const repo = this.repo(c);
      const id = parseInt(c.req.param('id'));
      const ev = await repo.findEventById(id);
      if (!ev) return bad(c, 'ไม่พบกิจกรรม', 404);
      const rotated = await repo.rotateLink(id);
      const testToken = await makeTestToken({ ...ev, ...rotated }, new ConfigService(c.env).jwtSecret);
      return c.json({ success: true, ...rotated, test_token: testToken });
    } catch (e: any) { return bad(c, e.message, 500); }
  }

  async deleteEvent(c: C) {
    try {
      const repo = this.repo(c);
      const id = parseInt(c.req.param('id'));
      // History is the record of what was given away; closing is the safe way to stop an event.
      if (await repo.eventHasLogs(id)) return bad(c, 'กิจกรรมนี้มีประวัติการจับรางวัลแล้ว ลบไม่ได้ — ให้ปิดกิจกรรมแทน', 409);
      await repo.deleteEvent(id);
      return c.json({ success: true });
    } catch (e: any) { return bad(c, e.message, 500); }
  }

  async createCategory(c: C) {
    try {
      const repo = this.repo(c);
      const eventId = parseInt(c.req.param('id'));
      if (!(await repo.findEventById(eventId))) return bad(c, 'ไม่พบกิจกรรม', 404);
      const b = await c.req.json();
      const name = str(b.name, 80);
      if (!name) return bad(c, 'กรุณาระบุชื่อหมวด');
      const id = await repo.createCategory(eventId, name, str(b.description, 300), Number.isFinite(num(b.sortOrder)) ? num(b.sortOrder) : 0);
      return c.json({ success: true, id });
    } catch (e: any) { return bad(c, e.message, 500); }
  }

  async updateCategory(c: C) {
    try {
      const repo = this.repo(c);
      const id = parseInt(c.req.param('id'));
      if (!(await repo.findCategory(id))) return bad(c, 'ไม่พบหมวด', 404);
      const b = await c.req.json();
      const f: any = {};
      if (b.name !== undefined) { f.name = str(b.name, 80); if (!f.name) return bad(c, 'กรุณาระบุชื่อหมวด'); }
      if (b.description !== undefined) f.description = str(b.description, 300);
      if (b.sortOrder !== undefined && Number.isFinite(num(b.sortOrder))) f.sortOrder = num(b.sortOrder);
      if (b.isActive !== undefined) f.isActive = !!b.isActive;
      await repo.updateCategory(id, f);
      return c.json({ success: true });
    } catch (e: any) { return bad(c, e.message, 500); }
  }

  async deleteCategory(c: C) {
    try { await this.repo(c).deleteCategory(parseInt(c.req.param('id'))); return c.json({ success: true }); }
    catch (e: any) { return bad(c, e.message, 500); }
  }

  /** Shared by create and update; returns an error message or null. */
  private validatePrizeFields(b: any, partial: boolean): string | null {
    if (b.name !== undefined && !str(b.name, 120)) return 'กรุณาระบุชื่อรางวัล';
    if (!partial && b.name === undefined) return 'กรุณาระบุชื่อรางวัล';
    if (b.stock !== undefined && !(Number.isInteger(num(b.stock)) && num(b.stock) >= 0)) return 'สต็อกต้องเป็นจำนวนเต็มตั้งแต่ 0';
    if (b.weight !== undefined && !(Number.isFinite(num(b.weight)) && num(b.weight) >= 0)) return 'น้ำหนักโอกาสต้องเป็นตัวเลขตั้งแต่ 0';
    if (b.effectTier !== undefined && !TIERS.includes(b.effectTier)) return 'ระดับเอฟเฟกต์ไม่ถูกต้อง';
    return null;
  }

  async createPrize(c: C) {
    try {
      const repo = this.repo(c);
      const categoryId = parseInt(c.req.param('id'));
      if (!(await repo.findCategory(categoryId))) return bad(c, 'ไม่พบหมวด', 404);
      const b = await c.req.json();
      const err = this.validatePrizeFields(b, false);
      if (err) return bad(c, err);
      const id = await repo.createPrize(categoryId, {
        name: str(b.name, 120)!, description: str(b.description, 500), imageUrl: str(b.imageUrl, 500),
        stock: b.stock === undefined ? 0 : num(b.stock), weight: b.weight === undefined ? 1 : num(b.weight),
        effectTier: b.effectTier || 'STANDARD',
      });
      return c.json({ success: true, id });
    } catch (e: any) { return bad(c, e.message, 500); }
  }

  async updatePrize(c: C) {
    try {
      const repo = this.repo(c);
      const id = parseInt(c.req.param('id'));
      if (!(await repo.findPrize(id))) return bad(c, 'ไม่พบรางวัล', 404);
      const b = await c.req.json();
      const err = this.validatePrizeFields(b, true);
      if (err) return bad(c, err);
      const f: any = {};
      if (b.name !== undefined) f.name = str(b.name, 120);
      if (b.description !== undefined) f.description = str(b.description, 500);
      if (b.imageUrl !== undefined) f.imageUrl = str(b.imageUrl, 500);
      if (b.stock !== undefined) f.stock = num(b.stock);
      if (b.weight !== undefined) f.weight = num(b.weight);
      if (b.effectTier !== undefined) f.effectTier = b.effectTier;
      if (b.isActive !== undefined) f.isActive = !!b.isActive;
      await repo.updatePrize(id, f);
      return c.json({ success: true });
    } catch (e: any) { return bad(c, e.message, 500); }
  }

  /** Body: { order: [prizeId, ...] } — must be exactly the category's current prizes. */
  async reorderPrizes(c: C) {
    try {
      const repo = this.repo(c);
      const categoryId = parseInt(c.req.param('id'));
      if (!(await repo.findCategory(categoryId))) return bad(c, 'ไม่พบหมวด', 404);
      const { order } = await c.req.json();
      const current = await repo.listPrizeIds(categoryId);
      const ids = Array.isArray(order) ? order.map((n: any) => parseInt(n)) : [];
      // A reorder is a permutation of what exists: a stale screen that is missing a
      // prize someone just added must not silently drop it from the order.
      const same = ids.length === current.length && new Set(ids).size === ids.length && ids.every((i) => current.includes(i));
      if (!same) return bad(c, 'รายการรางวัลเปลี่ยนไปแล้ว กรุณารีเฟรชแล้วลองใหม่', 409);
      await repo.reorderPrizes(categoryId, ids);
      return c.json({ success: true });
    } catch (e: any) { return bad(c, e.message, 500); }
  }

  async deletePrize(c: C) {
    try { await this.repo(c).deletePrize(parseInt(c.req.param('id'))); return c.json({ success: true }); }
    catch (e: any) { return bad(c, e.message, 500); }
  }

  /** Live history. `afterId` lets the dashboard poll for only what is new. */
  async listLogs(c: C) {
    try {
      const repo = this.repo(c);
      const id = parseInt(c.req.param('id'));
      const limit = Math.min(Math.max(parseInt(c.req.query('limit') || '100'), 1), 500);
      const afterId = Math.max(parseInt(c.req.query('afterId') || '0') || 0, 0);
      const [logs, prizes] = await Promise.all([repo.listLogs(id, limit, afterId), repo.listPrizesForEvent(id)]);
      return c.json({
        success: true, logs,
        stock: prizes.map((p) => ({ id: p.id, name: p.name, stock: p.stock, stockInitial: p.stock_initial })),
      });
    } catch (e: any) { return bad(c, e.message, 500); }
  }
}

// The PIN hash must never leave the server; the CRM only needs to know one is set.
function stripPin(ev: any) {
  const { pin_hash, ...rest } = ev;
  return { ...rest, has_pin: !!pin_hash };
}
