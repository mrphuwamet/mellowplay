import { Context } from 'hono';
import { Bindings, Variables } from '../types/env';
import { ConfigService } from '../services/configService';

type C = Context<{ Bindings: Bindings; Variables: Variables }>;

/**
 * Kidsanuk studio storage. One JSON document per challenge set, saved with optimistic locking: the client sends the
 * version it last saw (`baseVersion`) and a save made on top of an older version is refused with 409 and the current
 * server copy, so two people (or two tabs) can never silently overwrite each other.
 */

const MAX_BYTES = 300 * 1024;
const MAX_CHALLENGES = 60;
const MAX_CUSTOM_COLORS = 24;
const HISTORY_KEEP = 40;
const COALESCE_SECONDS = 120;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const HEX_RE = /^#[0-9A-Fa-f]{6}$/;

const bad = (c: C, message: string, status = 400, extra: Record<string, unknown> = {}) => c.json({ success: false, message, ...extra }, status as any);
const clip = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const isInt = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
const isNum = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

/** Rebuilds a set from a whitelist of fields, or returns an error message. Anything not listed here is dropped. */
export function cleanSet(raw: any, id: string): { ok: true; set: any } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'ข้อมูลชุดโจทย์ไม่ถูกต้อง' };
  if (!Array.isArray(raw.challenges)) return { ok: false, error: 'ต้องมีรายการโจทย์' };
  if (raw.challenges.length > MAX_CHALLENGES) return { ok: false, error: `มีโจทย์ได้ไม่เกิน ${MAX_CHALLENGES} ข้อ` };
  const challenges: any[] = [];
  const seen = new Set<string>();
  for (const [i, ch] of raw.challenges.entries()) {
    if (!ch || typeof ch !== 'object') return { ok: false, error: `โจทย์ข้อ ${i + 1} ไม่ถูกต้อง` };
    if (typeof ch.id !== 'string' || !ID_RE.test(ch.id) || seen.has(ch.id)) return { ok: false, error: `รหัสโจทย์ข้อ ${i + 1} ไม่ถูกต้อง` };
    seen.add(ch.id);
    if (!isInt(ch.rows, 1, 4) || !isInt(ch.cols, 2, 8)) return { ok: false, error: `ขนาดตารางข้อ ${i + 1} ไม่ถูกต้อง` };
    if (!Array.isArray(ch.cells) || ch.cells.length !== ch.rows * ch.cols || !ch.cells.every((x: unknown) => typeof x === 'string' && HEX_RE.test(x)))
      return { ok: false, error: `สีในโจทย์ข้อ ${i + 1} ไม่ถูกต้อง` };
    const out: any = { id: ch.id, title: clip(ch.title, 120), rows: ch.rows, cols: ch.cols, cells: ch.cells.map((x: string) => x.toUpperCase()) };
    if (ch.level === 1 || ch.level === 2 || ch.level === 3) out.level = ch.level;
    challenges.push(out);
  }
  const colorList = (v: unknown, name: string, max: number): string[] | { error: string } => {
    if (v == null) return [];
    if (!Array.isArray(v) || v.length > max || !v.every((x) => typeof x === 'string' && HEX_RE.test(x))) return { error: `รายการสี ${name} ไม่ถูกต้อง` };
    return v.map((x: string) => x.toUpperCase());
  };
  const custom = colorList(raw.customColors, 'customColors', MAX_CUSTOM_COLORS);
  if (!Array.isArray(custom)) return { ok: false, error: custom.error };
  const auto = colorList(raw.autoColors, 'autoColors', 40);
  if (!Array.isArray(auto)) return { ok: false, error: auto.error };
  const img = raw.celebrationImage == null ? '' : raw.celebrationImage;
  if (typeof img !== 'string' || (img !== '' && !(/^https?:\/\//i.test(img) && img.length <= 600)))
    return { ok: false, error: 'รูปฉลองต้องเป็นลิงก์ http(s) (อัปโหลดรูปก่อนบันทึก)' };
  if (!isInt(raw.startBeat ?? 0, 0, 100000)) return { ok: false, error: 'startBeat ไม่ถูกต้อง' };
  if (raw.gapBeats != null && !isInt(raw.gapBeats, 0, 16)) return { ok: false, error: 'gapBeats ต้องอยู่ระหว่าง 0-16' };
  const set: any = {
    id, episode: clip(raw.episode, 60), title: clip(raw.title, 160), startBeat: raw.startBeat ?? 0,
    gapBeats: raw.gapBeats ?? 8, gapShowsNext: raw.gapShowsNext !== false,
    challenges, customColors: custom, autoColors: auto, celebrationImage: img,
  };
  const size = new TextEncoder().encode(JSON.stringify(set)).length;
  if (size > MAX_BYTES) return { ok: false, error: 'ข้อมูลชุดโจทย์ใหญ่เกินไป' };
  return { ok: true, set };
}

export function cleanBeatMap(raw: any): { ok: true; map: any } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'ข้อมูลจังหวะไม่ถูกต้อง' };
  if (!isNum(raw.bpm, 30, 300) || !isNum(raw.offsetSec, 0, 600) || !isInt(raw.beatsPerBar, 1, 12) || !isNum(raw.durationSec, 1, 7200))
    return { ok: false, error: 'ค่าจังหวะ (bpm / offset / beatsPerBar / durationSec) ไม่ถูกต้อง' };
  if (raw.latencyMs != null && !isNum(raw.latencyMs, -500, 2000)) return { ok: false, error: 'latencyMs ไม่ถูกต้อง' };
  const sections = raw.sections == null ? [] : raw.sections;
  if (!Array.isArray(sections) || sections.length > 50 || !sections.every((s: any) => s && typeof s === 'object' && JSON.stringify(s).length <= 400))
    return { ok: false, error: 'sections ไม่ถูกต้อง' };
  const map: any = { bpm: raw.bpm, offsetSec: raw.offsetSec, beatsPerBar: raw.beatsPerBar, durationSec: raw.durationSec, sections };
  if (raw.latencyMs != null) map.latencyMs = raw.latencyMs;
  return { ok: true, map };
}

export class KidsanukController {
  private db(c: C) { return new ConfigService(c.env).db; }

  private async editor(c: C) {
    const id = c.get('crmUser')?.userId ?? null;
    let name = '';
    if (id != null) {
      const row = (await this.db(c).prepare('SELECT full_name FROM CRM_Users WHERE id = ?').bind(id).first()) as any;
      name = row?.full_name ?? '';
    }
    return { id, name };
  }

  private shape(r: any, withData = true) {
    return {
      id: r.id, version: r.version, status: r.status, sortOrder: r.sort_order,
      updatedAt: r.updated_at, updatedBy: r.updated_by_name || null,
      ...(withData ? { data: JSON.parse(r.data) } : {}),
    };
  }

  /** All sets (live ones; deleted ids are listed separately so another device can drop them). */
  async listSets(c: C) {
    const { results } = await this.db(c).prepare('SELECT * FROM ks_sets ORDER BY sort_order, created_at').all();
    const rows = (results ?? []) as any[];
    return c.json({
      success: true,
      sets: rows.filter((r) => !r.deleted_at).map((r) => this.shape(r)),
      deleted: rows.filter((r) => r.deleted_at).map((r) => ({ id: r.id, version: r.version, deletedAt: r.deleted_at })),
    });
  }

  async getSet(c: C) {
    const r = (await this.db(c).prepare('SELECT * FROM ks_sets WHERE id = ?').bind(c.req.param('id')).first()) as any;
    if (!r || r.deleted_at) return bad(c, 'ไม่พบชุดโจทย์', 404);
    return c.json({ success: true, set: this.shape(r) });
  }

  /**
   * Create or update. Body: { data, baseVersion, sortOrder? }. baseVersion null = "I believe this does not exist" (create, or
   * bring back a deleted one); otherwise it must equal the stored version.
   */
  async saveSet(c: C) {
    const id = c.req.param('id');
    if (!ID_RE.test(id)) return bad(c, 'รหัสชุดโจทย์ไม่ถูกต้อง');
    const body = await c.req.json().catch(() => null);
    if (!body) return bad(c, 'ข้อมูลไม่ถูกต้อง');
    const base = body.baseVersion;
    if (base !== null && !isInt(base, 1, 1e9)) return bad(c, 'baseVersion ไม่ถูกต้อง');
    const cleaned = cleanSet(body.data, id);
    if ("error" in cleaned) return bad(c, cleaned.error);
    const sortOrder = isInt(body.sortOrder ?? 0, 0, 100000) ? (body.sortOrder ?? 0) : 0;
    const json = JSON.stringify(cleaned.set);
    const db = this.db(c);
    const ed = await this.editor(c);
    const cur = (await db.prepare('SELECT * FROM ks_sets WHERE id = ?').bind(id).first()) as any;

    const conflict = () => bad(c, 'มีคนอื่นแก้ชุดนี้ไปแล้ว', 409, { current: cur && !cur.deleted_at ? this.shape(cur) : null, deleted: !!cur?.deleted_at });

    if (!cur) {
      if (base !== null) return bad(c, 'ไม่พบชุดโจทย์บนเซิร์ฟเวอร์', 409, { current: null, deleted: false });
      const r = await db.prepare('INSERT OR IGNORE INTO ks_sets (id, data, version, sort_order, updated_by, updated_by_name) VALUES (?, ?, 1, ?, ?, ?)')
        .bind(id, json, sortOrder, ed.id, ed.name).run();
      if (!r.meta.changes) { const again = (await db.prepare('SELECT * FROM ks_sets WHERE id = ?').bind(id).first()) as any; return bad(c, 'มีคนอื่นสร้างชุดนี้ไปแล้ว', 409, { current: this.shape(again), deleted: false }); }
      await this.pushHistory(c, id, 1, json, ed);
      const row = (await db.prepare('SELECT * FROM ks_sets WHERE id = ?').bind(id).first()) as any;
      return c.json({ success: true, set: this.shape(row, false) });
    }
    // an existing row: deleted ones can be revived only by a creator (baseVersion null); live ones need a matching version
    if (cur.deleted_at ? base !== null : base !== cur.version) return conflict();
    const r = await db.prepare(
      `UPDATE ks_sets SET data = ?, version = version + 1, sort_order = ?, updated_by = ?, updated_by_name = ?, updated_at = datetime('now'), deleted_at = NULL
        WHERE id = ? AND version = ?`).bind(json, sortOrder, ed.id, ed.name, id, cur.version).run();
    if (!r.meta.changes) { const again = (await db.prepare('SELECT * FROM ks_sets WHERE id = ?').bind(id).first()) as any; return bad(c, 'มีคนอื่นแก้ชุดนี้ไปแล้ว', 409, { current: again && !again.deleted_at ? this.shape(again) : null, deleted: !!again?.deleted_at }); }
    await this.pushHistory(c, id, cur.version + 1, json, ed);
    const row = (await db.prepare('SELECT * FROM ks_sets WHERE id = ?').bind(id).first()) as any;
    return c.json({ success: true, set: this.shape(row, false) });
  }

  /** Soft delete (kept so history can still restore it). Body or query: baseVersion. */
  async deleteSet(c: C) {
    const id = c.req.param('id');
    const body = await c.req.json().catch(() => ({}));
    const base = Number(c.req.query('baseVersion') ?? body?.baseVersion);
    if (!Number.isInteger(base)) return bad(c, 'baseVersion ไม่ถูกต้อง');
    const db = this.db(c);
    const ed = await this.editor(c);
    const cur = (await db.prepare('SELECT * FROM ks_sets WHERE id = ?').bind(id).first()) as any;
    if (!cur || cur.deleted_at) return c.json({ success: true, alreadyDeleted: true });
    if (cur.version !== base) return bad(c, 'มีคนอื่นแก้ชุดนี้ไปแล้ว', 409, { current: this.shape(cur), deleted: false });
    const r = await db.prepare(`UPDATE ks_sets SET deleted_at = datetime('now'), version = version + 1, updated_by = ?, updated_by_name = ?, updated_at = datetime('now') WHERE id = ? AND version = ? AND deleted_at IS NULL`)
      .bind(ed.id, ed.name, id, cur.version).run();
    if (!r.meta.changes) return bad(c, 'มีคนอื่นแก้ชุดนี้ไปแล้ว', 409);
    return c.json({ success: true });
  }

  async listHistory(c: C) {
    const { results } = await this.db(c).prepare('SELECT id, version, saved_by_name, saved_at, length(data) AS size FROM ks_set_history WHERE set_id = ? ORDER BY version DESC LIMIT ?')
      .bind(c.req.param('id'), HISTORY_KEEP).all();
    return c.json({ success: true, history: ((results ?? []) as any[]).map((h) => ({ id: h.id, version: h.version, savedBy: h.saved_by_name || null, savedAt: h.saved_at, size: h.size })) });
  }

  async getHistory(c: C) {
    const h = (await this.db(c).prepare('SELECT * FROM ks_set_history WHERE set_id = ? AND id = ?').bind(c.req.param('id'), Number(c.req.param('hid'))).first()) as any;
    if (!h) return bad(c, 'ไม่พบเวอร์ชันนี้', 404);
    return c.json({ success: true, version: h.version, savedAt: h.saved_at, savedBy: h.saved_by_name || null, data: JSON.parse(h.data) });
  }

  private async pushHistory(c: C, setId: string, version: number, json: string, ed: { id: number | null; name: string }) {
    const db = this.db(c);
    // by the same person within a couple of minutes: replace the last entry instead of adding one per keystroke-burst
    const last = (await db.prepare('SELECT id, saved_by, saved_at FROM ks_set_history WHERE set_id = ? ORDER BY version DESC LIMIT 1').bind(setId).first()) as any;
    const recent = last && last.saved_by === ed.id && (Date.now() - Date.parse(String(last.saved_at).replace(' ', 'T') + 'Z')) / 1000 < COALESCE_SECONDS;
    if (recent && version > 1) {
      await db.prepare(`UPDATE ks_set_history SET version = ?, data = ?, saved_by_name = ?, saved_at = datetime('now') WHERE id = ?`).bind(version, json, ed.name, last.id).run();
    } else {
      await db.prepare('INSERT INTO ks_set_history (set_id, version, data, saved_by, saved_by_name) VALUES (?, ?, ?, ?, ?)').bind(setId, version, json, ed.id, ed.name).run();
      await db.prepare(`DELETE FROM ks_set_history WHERE set_id = ? AND id NOT IN (SELECT id FROM ks_set_history WHERE set_id = ? ORDER BY version DESC LIMIT ?)`).bind(setId, setId, HISTORY_KEEP).run();
    }
  }

  async getBeatMap(c: C) {
    const r = (await this.db(c).prepare("SELECT * FROM ks_config WHERE key = 'beatmap'").first()) as any;
    if (!r) return c.json({ success: true, beatMap: null, version: 0 });
    return c.json({ success: true, beatMap: JSON.parse(r.value), version: r.version, updatedAt: r.updated_at, updatedBy: r.updated_by_name || null });
  }

  async saveBeatMap(c: C) {
    const body = await c.req.json().catch(() => null);
    if (!body) return bad(c, 'ข้อมูลไม่ถูกต้อง');
    const base = body.baseVersion;
    if (!isInt(base ?? 0, 0, 1e9)) return bad(c, 'baseVersion ไม่ถูกต้อง');
    const cleaned = cleanBeatMap(body.data);
    if ("error" in cleaned) return bad(c, cleaned.error);
    const db = this.db(c);
    const ed = await this.editor(c);
    const json = JSON.stringify(cleaned.map);
    const cur = (await db.prepare("SELECT * FROM ks_config WHERE key = 'beatmap'").first()) as any;
    const curV = cur ? cur.version : 0;
    if ((base ?? 0) !== curV) return bad(c, 'มีคนอื่นแก้ค่าจังหวะไปแล้ว', 409, { current: cur ? { beatMap: JSON.parse(cur.value), version: cur.version } : null });
    const r = cur
      ? await db.prepare(`UPDATE ks_config SET value = ?, version = version + 1, updated_by = ?, updated_by_name = ?, updated_at = datetime('now') WHERE key = 'beatmap' AND version = ?`).bind(json, ed.id, ed.name, curV).run()
      : await db.prepare(`INSERT OR IGNORE INTO ks_config (key, value, version, updated_by, updated_by_name) VALUES ('beatmap', ?, 1, ?, ?)`).bind(json, ed.id, ed.name).run();
    if (!r.meta.changes) return bad(c, 'มีคนอื่นแก้ค่าจังหวะไปแล้ว', 409);
    return c.json({ success: true, version: curV + 1 });
  }
}
