import { AuthService } from '../services/authService';

export interface DrawEvent {
  id: number;
  name: string;
  theme_key: string;
  theme_config: string | null;
  token: string;
  short_code: string | null;
  pin_hash: string;
  status: 'draft' | 'active' | 'closed';
  expires_at: string | null;
  created_at: string;
}

export interface DrawPrize {
  id: number;
  category_id: number;
  name: string;
  description: string | null;
  image_url: string | null;
  stock: number;
  stock_initial: number;
  sort_order: number;
  weight: number;
  effect_tier: 'STANDARD' | 'SPECIAL';
  is_active: number;
}

export interface DrawLog {
  id: number;
  event_id: number;
  category_id: number | null;
  prize_id: number | null;
  category_name: string;
  prize_name: string;
  prize_image_url: string | null;
  prize_description: string | null;
  effect_tier: 'STANDARD' | 'SPECIAL';
  nickname: string | null;
  idempotency_key: string;
  created_at: string;
}

/** Playable now: running, and not past its own expiry. */
export function isDrawEventPlayable(ev: DrawEvent | null | undefined): boolean {
  if (!ev || ev.status !== 'active') return false;
  if (ev.expires_at && new Date(ev.expires_at).getTime() < Date.now()) return false;
  return true;
}

export type ClaimOutcome = 'won' | 'lost' | 'duplicate';

export class DrawRepository {
  constructor(private db: D1Database) {}

  // ---- events ----------------------------------------------------------

  async listEvents() {
    const { results } = await this.db.prepare(`
      SELECT e.*,
        (SELECT COUNT(*) FROM draw_categories WHERE event_id = e.id) AS category_count,
        (SELECT COUNT(*) FROM draw_logs WHERE event_id = e.id) AS draw_count
      FROM draw_events e ORDER BY e.id DESC
    `).all();
    return results as any[];
  }

  async findEventById(id: number): Promise<DrawEvent | null> {
    return (await this.db.prepare('SELECT * FROM draw_events WHERE id = ?').bind(id).first()) as DrawEvent | null;
  }

  /** The link carries either the long token or the short code. */
  async findEventByCode(code: string): Promise<DrawEvent | null> {
    return (await this.db.prepare(
      'SELECT * FROM draw_events WHERE token = ? OR short_code = ?'
    ).bind(code, code.toUpperCase()).first()) as DrawEvent | null;
  }

  async createEvent(
    name: string, themeKey: string, themeConfig: string | null, pin: string | null,
    expiresAt: string | null, createdBy: number | null,
  ) {
    const token = crypto.randomUUID();
    const pinHash = pin ? await AuthService.hashPassword(pin) : '';
    const shortCode = await this.generateShortCode();
    const r = await this.db.prepare(
      `INSERT INTO draw_events (name, theme_key, theme_config, token, short_code, pin_hash, status, expires_at, created_by_crm_user_id)
       VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, ?)`
    ).bind(name, themeKey, themeConfig, token, shortCode, pinHash, expiresAt, createdBy).run();
    return { id: r.meta.last_row_id as number, token, shortCode };
  }

  async updateEvent(id: number, f: {
    name?: string; themeKey?: string; themeConfig?: string | null; status?: string;
    expiresAt?: string | null; pinHash?: string;
  }) {
    const sets: string[] = []; const vals: any[] = [];
    if (f.name !== undefined) { sets.push('name = ?'); vals.push(f.name); }
    if (f.themeKey !== undefined) { sets.push('theme_key = ?'); vals.push(f.themeKey); }
    if (f.themeConfig !== undefined) { sets.push('theme_config = ?'); vals.push(f.themeConfig); }
    if (f.status !== undefined) { sets.push('status = ?'); vals.push(f.status); }
    if (f.expiresAt !== undefined) { sets.push('expires_at = ?'); vals.push(f.expiresAt); }
    if (f.pinHash !== undefined) { sets.push('pin_hash = ?'); vals.push(f.pinHash); }
    if (!sets.length) return;
    await this.db.prepare(`UPDATE draw_events SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, id).run();
  }

  /** New secret link — the old one stops working immediately. */
  async rotateLink(id: number) {
    const token = crypto.randomUUID();
    const shortCode = await this.generateShortCode();
    await this.db.prepare('UPDATE draw_events SET token = ?, short_code = ? WHERE id = ?').bind(token, shortCode, id).run();
    return { token, shortCode };
  }

  async eventHasLogs(id: number): Promise<boolean> {
    return !!(await this.db.prepare('SELECT 1 FROM draw_logs WHERE event_id = ? LIMIT 1').bind(id).first());
  }

  async deleteEvent(id: number) {
    await this.db.prepare('DELETE FROM draw_events WHERE id = ?').bind(id).run();
  }

  private async generateShortCode(): Promise<string> {
    const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
    for (let attempt = 0; attempt < 8; attempt++) {
      const bytes = crypto.getRandomValues(new Uint8Array(6));
      const code = Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
      if (!(await this.db.prepare('SELECT id FROM draw_events WHERE short_code = ?').bind(code).first())) return code;
    }
    throw new Error('Could not generate a unique short code');
  }

  // ---- categories ------------------------------------------------------

  async listCategories(eventId: number, activeOnly = false) {
    const { results } = await this.db.prepare(
      `SELECT * FROM draw_categories WHERE event_id = ? ${activeOnly ? 'AND is_active = 1' : ''} ORDER BY sort_order, id`
    ).bind(eventId).all();
    return results as any[];
  }

  async findCategory(id: number) {
    return (await this.db.prepare('SELECT * FROM draw_categories WHERE id = ?').bind(id).first()) as any | null;
  }

  async createCategory(eventId: number, name: string, description: string | null, sortOrder: number) {
    const r = await this.db.prepare(
      'INSERT INTO draw_categories (event_id, name, description, sort_order) VALUES (?, ?, ?, ?)'
    ).bind(eventId, name, description, sortOrder).run();
    return r.meta.last_row_id as number;
  }

  async updateCategory(id: number, f: { name?: string; description?: string | null; sortOrder?: number; isActive?: boolean }) {
    const sets: string[] = []; const vals: any[] = [];
    if (f.name !== undefined) { sets.push('name = ?'); vals.push(f.name); }
    if (f.description !== undefined) { sets.push('description = ?'); vals.push(f.description); }
    if (f.sortOrder !== undefined) { sets.push('sort_order = ?'); vals.push(f.sortOrder); }
    if (f.isActive !== undefined) { sets.push('is_active = ?'); vals.push(f.isActive ? 1 : 0); }
    if (!sets.length) return;
    await this.db.prepare(`UPDATE draw_categories SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, id).run();
  }

  async deleteCategory(id: number) {
    await this.db.prepare('DELETE FROM draw_categories WHERE id = ?').bind(id).run();
  }

  /** Per category: does it still have anything that can be won? (Boolean only — no counts leave the server.) */
  async categoryAvailability(eventId: number): Promise<Set<number>> {
    const { results } = await this.db.prepare(`
      SELECT DISTINCT p.category_id AS id FROM draw_prizes p
      JOIN draw_categories c ON c.id = p.category_id
      WHERE c.event_id = ? AND p.is_active = 1 AND p.stock > 0 AND p.weight > 0
    `).bind(eventId).all();
    return new Set((results as any[]).map((r) => r.id));
  }

  // ---- prizes ----------------------------------------------------------

  async listPrizesForEvent(eventId: number): Promise<DrawPrize[]> {
    const { results } = await this.db.prepare(`
      SELECT p.* FROM draw_prizes p JOIN draw_categories c ON c.id = p.category_id
      WHERE c.event_id = ? ORDER BY p.sort_order, p.id
    `).bind(eventId).all();
    return results as unknown as DrawPrize[];
  }

  async findPrize(id: number) {
    return (await this.db.prepare(
      `SELECT p.*, c.event_id FROM draw_prizes p JOIN draw_categories c ON c.id = p.category_id WHERE p.id = ?`
    ).bind(id).first()) as (DrawPrize & { event_id: number }) | null;
  }

  async createPrize(categoryId: number, f: {
    name: string; description: string | null; imageUrl: string | null;
    stock: number; weight: number; effectTier: string;
  }) {
    // New prizes go to the end of their category's order.
    const r = await this.db.prepare(
      `INSERT INTO draw_prizes (category_id, name, description, image_url, stock, stock_initial, weight, effect_tier, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?,
         (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM draw_prizes WHERE category_id = ?))`
    ).bind(categoryId, f.name, f.description, f.imageUrl, f.stock, f.stock, f.weight, f.effectTier, categoryId).run();
    return r.meta.last_row_id as number;
  }

  async updatePrize(id: number, f: {
    name?: string; description?: string | null; imageUrl?: string | null; stock?: number;
    weight?: number; effectTier?: string; isActive?: boolean;
  }) {
    const sets: string[] = []; const vals: any[] = [];
    if (f.name !== undefined) { sets.push('name = ?'); vals.push(f.name); }
    if (f.description !== undefined) { sets.push('description = ?'); vals.push(f.description); }
    if (f.imageUrl !== undefined) { sets.push('image_url = ?'); vals.push(f.imageUrl); }
    if (f.stock !== undefined) {
      // Raising stock above what was ever loaded raises the "initial" mark too,
      // so "remaining / initial" in the dashboard never exceeds 100%.
      sets.push('stock = ?', 'stock_initial = MAX(stock_initial, ?)'); vals.push(f.stock, f.stock);
    }
    if (f.weight !== undefined) { sets.push('weight = ?'); vals.push(f.weight); }
    if (f.effectTier !== undefined) { sets.push('effect_tier = ?'); vals.push(f.effectTier); }
    if (f.isActive !== undefined) { sets.push('is_active = ?'); vals.push(f.isActive ? 1 : 0); }
    if (!sets.length) return;
    await this.db.prepare(`UPDATE draw_prizes SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, id).run();
  }

  /** How many times each prize has actually been given out (from the log, not from stock arithmetic). */
  async awardedCounts(eventId: number): Promise<Map<number, number>> {
    const { results } = await this.db.prepare(
      'SELECT prize_id AS id, COUNT(*) AS n FROM draw_logs WHERE event_id = ? AND prize_id IS NOT NULL GROUP BY prize_id'
    ).bind(eventId).all();
    return new Map((results as any[]).map((r) => [r.id, r.n]));
  }

  /** Rewrites a category's order to match the given prize ids, in one batch. */
  async reorderPrizes(categoryId: number, orderedIds: number[]) {
    await this.db.batch(orderedIds.map((id, i) =>
      this.db.prepare('UPDATE draw_prizes SET sort_order = ? WHERE id = ? AND category_id = ?').bind(i + 1, id, categoryId)
    ));
  }

  async listPrizeIds(categoryId: number): Promise<number[]> {
    const { results } = await this.db.prepare('SELECT id FROM draw_prizes WHERE category_id = ? ORDER BY sort_order, id').bind(categoryId).all();
    return (results as any[]).map((r) => r.id);
  }

  async deletePrize(id: number) {
    await this.db.prepare('DELETE FROM draw_prizes WHERE id = ?').bind(id).run();
  }

  /** The pool a draw picks from — already limited to what can really be won. */
  async drawablePrizes(categoryId: number): Promise<DrawPrize[]> {
    const { results } = await this.db.prepare(
      'SELECT * FROM draw_prizes WHERE category_id = ? AND is_active = 1 AND stock > 0 AND weight > 0'
    ).bind(categoryId).all();
    return results as unknown as DrawPrize[];
  }

  // ---- draws -----------------------------------------------------------

  async findLogByKey(eventId: number, key: string): Promise<DrawLog | null> {
    return (await this.db.prepare(
      'SELECT * FROM draw_logs WHERE event_id = ? AND idempotency_key = ?'
    ).bind(eventId, key).first()) as DrawLog | null;
  }

  /**
   * The only place stock goes down. Two statements in one D1 batch (a single
   * transaction):
   *   1. decrement, but only while stock > 0;
   *   2. write the log row, but only if (1) really changed a row.
   * SQLite serialises writes, so two tablets racing for the last unit cannot
   * both succeed: the loser's UPDATE changes 0 rows, its log insert is skipped,
   * and the caller re-picks from a refreshed pool.
   *
   * If the idempotency key was already used, the log insert violates the unique
   * index and the whole batch — including the decrement — rolls back, so a
   * retried request can never be charged twice.
   */
  async claim(prizeId: number, eventId: number, nickname: string | null, key: string): Promise<ClaimOutcome> {
    try {
      const res = await this.db.batch([
        this.db.prepare(
          'UPDATE draw_prizes SET stock = stock - 1 WHERE id = ? AND stock > 0 AND is_active = 1'
        ).bind(prizeId),
        this.db.prepare(`
          INSERT INTO draw_logs (event_id, category_id, prize_id, category_name, prize_name,
                                 prize_image_url, prize_description, effect_tier, nickname, idempotency_key)
          SELECT ?, c.id, p.id, c.name, p.name, p.image_url, p.description, p.effect_tier, ?, ?
          FROM draw_prizes p JOIN draw_categories c ON c.id = p.category_id
          WHERE p.id = ? AND changes() = 1
        `).bind(eventId, nickname, key, prizeId),
      ]);
      return (res[0].meta.changes ?? 0) === 1 ? 'won' : 'lost';
    } catch (e: any) {
      if (String(e?.message || e).includes('UNIQUE constraint failed')) return 'duplicate';
      throw e;
    }
  }

  async listLogs(eventId: number, limit: number, afterId: number) {
    const { results } = await this.db.prepare(
      `SELECT id, category_name, prize_name, effect_tier, nickname, created_at
       FROM draw_logs WHERE event_id = ? AND id > ? ORDER BY id DESC LIMIT ?`
    ).bind(eventId, afterId, limit).all();
    return results as any[];
  }
}
