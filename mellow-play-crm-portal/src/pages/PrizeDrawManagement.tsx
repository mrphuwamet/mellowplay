import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControl, IconButton, InputLabel, LinearProgress, MenuItem, Paper, Select, Stack, Switch, Tab, Table,
  TableBody, TableCell, TableHead, TableRow, Tabs, TextField, Tooltip, Typography,
} from '@mui/material';
import {
  Add as AddIcon, Delete as DeleteIcon, Edit as EditIcon, ContentCopy as CopyIcon,
  OpenInNew as OpenIcon, Refresh as RotateIcon, ArrowBack as BackIcon, CardGiftcard as GiftIcon,
  AddPhotoAlternate as ImageIcon, ArrowUpward as UpIcon, ArrowDownward as DownIcon, FileDownload as ExportIcon,
  Science as ScienceIcon,
} from '@mui/icons-material';
import axios from 'axios';
import { QRCodeSVG } from 'qrcode.react';
import { API_URL, CONSUMER_APP_URL } from '../config';
import { copyText } from '../utils/clipboard';
import { uploadEditorImage } from '../utils/imageUpload';
import { downloadCsv, CsvCell } from '../utils/csvExport';

const API = `${API_URL}/api/v1/admin/prize-draw`;

/**
 * Prize draw ("gacha") control room.
 *
 * Staff create an event, give it categories (age bands, tiers — any names) and
 * prizes with a stock and a relative weight, then hand out the event link.
 *
 * Rates are WEIGHTS, not percentages. The percentage beside each prize is what
 * the draw will actually do right now: sold-out prizes are left out and the
 * rest renormalised, so typed numbers that "add to 100" would stop being true
 * the moment anything ran out.
 */

interface DrawEventRow {
  id: number; name: string; theme_key: string; theme_config?: string | null; status: 'draft' | 'active' | 'closed';
  short_code: string; token: string; test_token?: string; has_pin: boolean; expires_at: string | null;
  category_count?: number; draw_count?: number;
}
interface Prize {
  id: number; name: string; description: string | null; image_url: string | null;
  stock: number; stock_initial: number; weight: number; effect_tier: 'STANDARD' | 'SPECIAL';
  is_active: number; effectivePct: number; sort_order: number; awarded: number;
}
interface Category {
  id: number; name: string; description: string | null; sort_order: number; is_active: number;
  drawable: boolean; totalWeight: number; prizes: Prize[];
  totals: { prizeTypes: number; initial: number; awarded: number; remaining: number };
}
interface LogRow { id: number; category_name: string; prize_name: string; effect_tier: string; nickname: string | null; created_at: string }
interface StockRow { id: number; name: string; stock: number; stockInitial: number }

const STATUS_LABEL: Record<string, string> = { draft: 'ร่าง', active: 'เปิดใช้งาน', closed: 'ปิดแล้ว' };
const STATUS_COLOR: Record<string, 'default' | 'success' | 'error'> = { draft: 'default', active: 'success', closed: 'error' };
const TIER_LABEL = { STANDARD: 'รางวัลทั่วไป', SPECIAL: 'รางวัลพิเศษ' };

const playUrl = (e: DrawEventRow) => `${CONSUMER_APP_URL}/play/${e.short_code}`;
const errMsg = (e: any) => e?.response?.data?.message || e?.message || 'เกิดข้อผิดพลาด';
// D1 stores UTC without a zone marker.
const fmtTime = (s: string) => new Date(s.replace(' ', 'T') + 'Z').toLocaleString('th-TH');

// A prize name that starts with = + - @ would be run as a formula when the file is opened in Excel.
const safeCell = (v: string | null | undefined): string => {
  const t = v ?? '';
  return /^[=+\-@\t\r]/.test(t) ? `'${t}` : t;
};

/**
 * The prize list as a spreadsheet: one row per prize in the order staff set,
 * grouped by category, with a totals row per category. "แจกไปแล้ว" is counted
 * from the draw history, not worked out from stock, so it stays right even if
 * someone edited the stock by hand.
 */
function exportPrizeList(event: DrawEventRow, categories: Category[]) {
  const headers = ['หมวด', 'ลำดับ', 'ชื่อรางวัล', 'ระดับเอฟเฟกต์', 'จำนวนตั้งต้น', 'แจกไปแล้ว', 'คงเหลือ', 'น้ำหนักโอกาส', 'โอกาสจริงตอนนี้ (%)', 'สถานะ'];
  const rows: CsvCell[][] = [];
  let grand = { initial: 0, awarded: 0, remaining: 0 };
  for (const cat of categories) {
    cat.prizes.forEach((p, i) => rows.push([
      safeCell(cat.name), i + 1, safeCell(p.name), p.effect_tier === 'SPECIAL' ? 'รางวัลพิเศษ' : 'รางวัลทั่วไป',
      p.stock_initial, p.awarded, p.stock, p.weight, p.stock > 0 && p.is_active ? p.effectivePct : 0, p.is_active ? 'เปิด' : 'ปิด',
    ]));
    rows.push([safeCell(cat.name) + ' (รวม)', '', `${cat.totals.prizeTypes} รายการ`, '', cat.totals.initial, cat.totals.awarded, cat.totals.remaining, '', '', '']);
    grand = { initial: grand.initial + cat.totals.initial, awarded: grand.awarded + cat.totals.awarded, remaining: grand.remaining + cat.totals.remaining };
  }
  rows.push(['รวมทั้งกิจกรรม', '', '', '', grand.initial, grand.awarded, grand.remaining, '', '', '']);
  const date = new Date().toISOString().slice(0, 10);
  downloadCsv(`รายการของรางวัล-${event.name}-${date}`, headers, rows);
}

const PrizeDrawManagement: React.FC = () => {
  const [events, setEvents] = useState<DrawEventRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const loadEvents = useCallback(async () => {
    try {
      const r = await axios.get(`${API}/events`);
      setEvents(r.data.events);
    } catch (e) { setError(errMsg(e)); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { loadEvents(); }, [loadEvents]);

  if (selectedId !== null) {
    return <EventDetail id={selectedId} onBack={() => { setSelectedId(null); loadEvents(); }} />;
  }

  return (
    <Box sx={{ p: { xs: 2, md: 3 } }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 2 }}>
        <Stack direction="row" spacing={1} alignItems="center">
          <GiftIcon color="primary" />
          <Typography variant="h5" fontWeight={700}>จับรางวัล (Prize Draw)</Typography>
        </Stack>
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreateOpen(true)}>สร้างกิจกรรม</Button>
      </Stack>
      {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>{error}</Alert>}
      {loading ? <CircularProgress /> : events.length === 0 ? (
        <Paper sx={{ p: 4, textAlign: 'center', color: 'text.secondary' }}>ยังไม่มีกิจกรรม กด "สร้างกิจกรรม" เพื่อเริ่มต้น</Paper>
      ) : (
        <Stack spacing={1.5}>
          {events.map((e) => (
            <Paper key={e.id} sx={{ p: 2, cursor: 'pointer', '&:hover': { boxShadow: 3 } }} onClick={() => setSelectedId(e.id)}>
              <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={2}>
                <Box>
                  <Typography fontWeight={700}>{e.name}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    {e.category_count ?? 0} หมวด · จับไปแล้ว {e.draw_count ?? 0} ครั้ง{e.has_pin ? ' · มี PIN' : ''}
                  </Typography>
                </Box>
                <Chip size="small" label={STATUS_LABEL[e.status]} color={STATUS_COLOR[e.status]} />
              </Stack>
            </Paper>
          ))}
        </Stack>
      )}
      <CreateEventDialog open={createOpen} onClose={() => setCreateOpen(false)}
        onCreated={(id) => { setCreateOpen(false); loadEvents(); setSelectedId(id); }} />
    </Box>
  );
};

const CreateEventDialog: React.FC<{ open: boolean; onClose: () => void; onCreated: (id: number) => void }> = ({ open, onClose, onCreated }) => {
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await axios.post(`${API}/events`, { name, pin: pin || undefined, themeKey: 'christmas' });
      setName(''); setPin('');
      onCreated(r.data.id);
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>สร้างกิจกรรมจับรางวัล</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          {err && <Alert severity="error">{err}</Alert>}
          <TextField label="ชื่อกิจกรรม" value={name} onChange={(e) => setName(e.target.value)} autoFocus fullWidth />
          <TextField label="PIN เข้าร่วม (ตัวเลข 4-8 หลัก, เว้นว่างได้)" value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))} fullWidth />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>ยกเลิก</Button>
        <Button variant="contained" disabled={busy || !name.trim()} onClick={submit}>สร้าง</Button>
      </DialogActions>
    </Dialog>
  );
};

// ---------------------------------------------------------------------------

const EventDetail: React.FC<{ id: number; onBack: () => void }> = ({ id, onBack }) => {
  const [event, setEvent] = useState<DrawEventRow | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [tab, setTab] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [prizeDialog, setPrizeDialog] = useState<{ category: Category; prize: Prize | null } | null>(null);
  const [catDialog, setCatDialog] = useState<{ category: Category | null } | null>(null);
  const [pinDialog, setPinDialog] = useState(false);
  const [bgLogoUploading, setBgLogoUploading] = useState(false);
  const bgLogoFileRef = useRef<HTMLInputElement | null>(null);

  const parsedThemeConfig = useMemo<Record<string, any>>(() => {
    if (!event?.theme_config) return {};
    try { return JSON.parse(event.theme_config) || {}; } catch { return {}; }
  }, [event?.theme_config]);

  const load = useCallback(async () => {
    try {
      const r = await axios.get(`${API}/events/${id}`);
      setEvent(r.data.event); setCategories(r.data.categories);
    } catch (e) { setError(errMsg(e)); }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  // Every mutation goes through here: surface the server's message, then refresh.
  const act = async (fn: () => Promise<any>) => {
    try { await fn(); setError(null); await load(); } catch (e) { setError(errMsg(e)); }
  };

  // Swap a prize with its neighbour and save the whole category's order.
  const movePrize = (cat: Category, prize: Prize, dir: -1 | 1) => {
    const ids = cat.prizes.map((p) => p.id);
    const i = ids.indexOf(prize.id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    act(() => axios.put(`${API}/categories/${cat.id}/prizes/order`, { order: ids }));
  };

  if (!event) return <Box sx={{ p: 3 }}>{error ? <Alert severity="error">{error}</Alert> : <CircularProgress />}</Box>;

  const url = playUrl(event);
  const testUrl = event.test_token
    ? `${url}?test=1&tt=${encodeURIComponent(event.test_token)}`
    : `${url}?test=1`;
  const anyDrawable = categories.some((c) => c.is_active && c.drawable);
  const backgroundLogoUrl: string = typeof parsedThemeConfig.backgroundLogoUrl === 'string' ? parsedThemeConfig.backgroundLogoUrl : '';

  const saveBackgroundLogo = async (nextUrl: string | null) => {
    const next: Record<string, any> = { ...parsedThemeConfig };
    if (nextUrl) next.backgroundLogoUrl = nextUrl;
    else delete next.backgroundLogoUrl;
    await act(() => axios.put(`${API}/events/${id}`, { themeConfig: Object.keys(next).length ? next : null }));
  };

  const uploadBackgroundLogo = async (file: File) => {
    setBgLogoUploading(true);
    try {
      const r = await uploadEditorImage(file, 'prize-draw');
      if (!r) throw new Error('อัปโหลดไม่สำเร็จ');
      await saveBackgroundLogo(r.url);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBgLogoUploading(false);
    }
  };

  return (
    <Box sx={{ p: { xs: 2, md: 3 } }}>
      <Button startIcon={<BackIcon />} onClick={onBack} sx={{ mb: 1 }}>กลับ</Button>
      {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>{error}</Alert>}

      <Paper sx={{ p: 2, mb: 2 }}>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={3} alignItems={{ md: 'flex-start' }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
              <Typography variant="h6" fontWeight={700}>{event.name}</Typography>
              <Chip size="small" label={STATUS_LABEL[event.status]} color={STATUS_COLOR[event.status]} />
            </Stack>
            <Stack direction="row" spacing={2} alignItems="center" sx={{ mt: 1.5 }} flexWrap="wrap">
              <FormControl size="small" sx={{ minWidth: 150 }}>
                <InputLabel>สถานะ</InputLabel>
                <Select label="สถานะ" value={event.status}
                  onChange={(e) => act(() => axios.put(`${API}/events/${id}`, { status: e.target.value }))}>
                  <MenuItem value="draft">ร่าง (ยังไม่เปิดลิงก์)</MenuItem>
                  <MenuItem value="active">เปิดใช้งาน</MenuItem>
                  <MenuItem value="closed">ปิดแล้ว</MenuItem>
                </Select>
              </FormControl>
              <FormControl size="small" sx={{ minWidth: 150 }}>
                <InputLabel>ธีม</InputLabel>
                <Select label="ธีม" value={event.theme_key}
                  onChange={(e) => act(() => axios.put(`${API}/events/${id}`, { themeKey: e.target.value }))}>
                  <MenuItem value="christmas">Santa &amp; Christmas</MenuItem>
                </Select>
              </FormControl>
              <Button size="small" onClick={() => setPinDialog(true)}>{event.has_pin ? 'เปลี่ยน/ลบ PIN' : 'ตั้ง PIN'}</Button>
              <Button size="small" startIcon={<ExportIcon />} disabled={categories.every((c) => c.prizes.length === 0)}
                onClick={() => exportPrizeList(event, categories)}>ส่งออกรายการรางวัล (CSV)</Button>
            </Stack>
            <Stack direction="row" gap={1} flexWrap="wrap" sx={{ mt: 1.5 }}>
              <Chip size="small" variant="outlined" label={`ตั้งต้น ${categories.reduce((s, c) => s + c.totals.initial, 0)} ชิ้น`} />
              <Chip size="small" variant="outlined" color="primary" label={`แจกไปแล้ว ${categories.reduce((s, c) => s + c.totals.awarded, 0)}`} />
              <Chip size="small" variant="outlined" color="success" label={`คงเหลือ ${categories.reduce((s, c) => s + c.totals.remaining, 0)}`} />
            </Stack>
            {event.status === 'active' && !anyDrawable && (
              <Alert severity="warning" sx={{ mt: 2 }}>กิจกรรมเปิดอยู่ แต่ยังไม่มีหมวดที่มีรางวัลเหลือให้จับ</Alert>
            )}
            <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 2 }} flexWrap="wrap">
              <TextField size="small" value={url} InputProps={{ readOnly: true }} sx={{ minWidth: 280 }} label="ลิงก์สำหรับผู้เล่น" />
              <Tooltip title="คัดลอก"><IconButton onClick={() => copyText(url)}><CopyIcon /></IconButton></Tooltip>
              <Tooltip title="เปิดหน้าเล่นจริง"><IconButton component="a" href={url} target="_blank" rel="noopener noreferrer"><OpenIcon /></IconButton></Tooltip>
              <Tooltip title="สร้างลิงก์ใหม่ (ลิงก์เดิมใช้ไม่ได้ทันที)">
                <IconButton onClick={() => {
                  if (window.confirm('สร้างลิงก์ใหม่? ลิงก์เดิมและ QR เดิมจะใช้ไม่ได้ทันที')) act(() => axios.post(`${API}/events/${id}/rotate-link`));
                }}><RotateIcon /></IconButton>
              </Tooltip>
              <Button size="small" variant="outlined" color="warning" startIcon={<ScienceIcon />}
                component="a" href={testUrl} target="_blank" rel="noopener noreferrer"
                disabled={event.status === 'closed'}>
                ทดลองเล่น (ไม่หักสต็อก)
              </Button>
              <Tooltip title="คัดลอกลิงก์ทดสอบ (ไม่หักสต็อก)">
                <span>
                  <IconButton size="small" color="warning" disabled={event.status === 'closed'} onClick={() => copyText(testUrl)}>
                    <CopyIcon fontSize="small" />
                  </IconButton>
                </span>
              </Tooltip>
            </Stack>
            <Typography variant="caption" color="text.secondary">
              รหัสสั้น {event.short_code}{event.has_pin ? ' · ผู้เล่นต้องใส่ PIN' : ' · ไม่มี PIN'}
            </Typography>
            <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap" sx={{ mt: 2, pt: 1.5, borderTop: '1px solid', borderColor: 'divider' }}>
              {backgroundLogoUrl ? (
                <Box sx={{ width: 64, height: 44, p: 0.75, borderRadius: 1.5, bgcolor: '#14265d', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Box component="img" src={backgroundLogoUrl} alt="Background Logo" sx={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
                </Box>
              ) : (
                <Box sx={{ width: 64, height: 44, borderRadius: 1.5, bgcolor: 'action.hover', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'text.disabled' }}>
                  <ImageIcon fontSize="small" />
                </Box>
              )}
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="body2" fontWeight={600}>โลโก้งานในพื้นหลัง (Background)</Typography>
                <Typography variant="caption" color="text.secondary">แสดงกลางพื้นหลังขนาดประมาณ 30% ของพื้นที่ฉาก</Typography>
              </Box>
              <Button size="small" variant="outlined" startIcon={bgLogoUploading ? <CircularProgress size={14} /> : <ImageIcon />}
                disabled={bgLogoUploading} onClick={() => bgLogoFileRef.current?.click()}>
                {backgroundLogoUrl ? 'เปลี่ยนโลโก้งาน' : 'อัปโหลดโลโก้งาน'}
              </Button>
              {backgroundLogoUrl && (
                <Button size="small" color="inherit" disabled={bgLogoUploading} onClick={() => saveBackgroundLogo(null)}>นำออก</Button>
              )}
              <input ref={bgLogoFileRef} type="file" accept="image/*" hidden
                onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadBackgroundLogo(f); e.target.value = ''; }} />
            </Stack>
          </Box>
          <Box sx={{ p: 1, bgcolor: '#fff', borderRadius: 1, alignSelf: { xs: 'flex-start', md: 'center' } }}>
            <QRCodeSVG value={url} size={120} />
          </Box>
        </Stack>
      </Paper>

      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 2 }}>
        <Tab label="หมวดและรางวัล" />
        <Tab label="ประวัติการจับรางวัล" />
      </Tabs>

      {tab === 0 && (
        <Stack spacing={2}>
          {categories.map((cat) => (
            <CategoryCard key={cat.id} cat={cat}
              onEditCategory={() => setCatDialog({ category: cat })}
              onDeleteCategory={() => {
                if (window.confirm(`ลบหมวด "${cat.name}" และรางวัลทั้งหมดในหมวด?`)) act(() => axios.delete(`${API}/categories/${cat.id}`));
              }}
              onToggleCategory={(v) => act(() => axios.put(`${API}/categories/${cat.id}`, { isActive: v }))}
              onAddPrize={() => setPrizeDialog({ category: cat, prize: null })}
              onEditPrize={(p) => setPrizeDialog({ category: cat, prize: p })}
              onMovePrize={(p, dir) => movePrize(cat, p, dir)}
              onTogglePrize={(p, v) => act(() => axios.put(`${API}/prizes/${p.id}`, { isActive: v }))}
              onDeletePrize={(p) => {
                if (window.confirm(`ลบรางวัล "${p.name}"? (ประวัติเดิมยังอยู่)`)) act(() => axios.delete(`${API}/prizes/${p.id}`));
              }} />
          ))}
          <Box><Button startIcon={<AddIcon />} onClick={() => setCatDialog({ category: null })}>เพิ่มหมวดรางวัล</Button></Box>
        </Stack>
      )}
      {tab === 1 && <LogsPanel eventId={id} />}

      {catDialog && (
        <CategoryDialog category={catDialog.category} onClose={() => setCatDialog(null)}
          onSave={(body) => act(async () => {
            if (catDialog.category) await axios.put(`${API}/categories/${catDialog.category.id}`, body);
            else await axios.post(`${API}/events/${id}/categories`, body);
            setCatDialog(null);
          })} />
      )}
      {prizeDialog && (
        <PrizeDialog category={prizeDialog.category} prize={prizeDialog.prize} onClose={() => setPrizeDialog(null)}
          onSave={(body) => act(async () => {
            if (prizeDialog.prize) await axios.put(`${API}/prizes/${prizeDialog.prize.id}`, body);
            else await axios.post(`${API}/categories/${prizeDialog.category.id}/prizes`, body);
            setPrizeDialog(null);
          })} />
      )}
      {pinDialog && (
        <PinDialog hasPin={event.has_pin} onClose={() => setPinDialog(false)}
          onSave={(body) => act(async () => { await axios.put(`${API}/events/${id}`, body); setPinDialog(false); })} />
      )}
    </Box>
  );
};

const CategoryCard: React.FC<{
  cat: Category;
  onEditCategory: () => void; onDeleteCategory: () => void; onToggleCategory: (v: boolean) => void;
  onAddPrize: () => void; onEditPrize: (p: Prize) => void; onTogglePrize: (p: Prize, v: boolean) => void; onDeletePrize: (p: Prize) => void;
  onMovePrize: (p: Prize, dir: -1 | 1) => void;
}> = ({ cat, onEditCategory, onDeleteCategory, onToggleCategory, onAddPrize, onEditPrize, onTogglePrize, onDeletePrize, onMovePrize }) => (
  <Paper sx={{ p: 2, opacity: cat.is_active ? 1 : 0.6 }}>
    <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" spacing={1}>
      <Box>
        <Typography fontWeight={700}>{cat.name}</Typography>
        {cat.description && <Typography variant="body2" color="text.secondary">{cat.description}</Typography>}
        <Typography variant="caption" color="text.secondary">
          {cat.totals.prizeTypes} รายการ · ตั้งต้น {cat.totals.initial} · แจกไปแล้ว {cat.totals.awarded} · คงเหลือ {cat.totals.remaining}
        </Typography>
      </Box>
      <Stack direction="row" alignItems="center" spacing={0.5}>
        {cat.is_active && !cat.drawable && <Chip size="small" color="warning" label="ไม่มีรางวัลให้จับ" />}
        <Tooltip title="แสดงให้ผู้เล่นเลือก"><Switch checked={!!cat.is_active} onChange={(_, v) => onToggleCategory(v)} /></Tooltip>
        <IconButton size="small" onClick={onEditCategory}><EditIcon fontSize="small" /></IconButton>
        <IconButton size="small" onClick={onDeleteCategory}><DeleteIcon fontSize="small" /></IconButton>
      </Stack>
    </Stack>

    <Box sx={{ overflowX: 'auto' }}>
      <Table size="small" sx={{ mt: 1 }}>
        <TableHead>
          <TableRow>
            <TableCell align="center" sx={{ width: 84 }}>ลำดับ</TableCell><TableCell>รางวัล</TableCell><TableCell>เอฟเฟกต์</TableCell>
            <TableCell align="right">สต็อก</TableCell><TableCell align="right">แจกไปแล้ว</TableCell><TableCell align="right">น้ำหนัก</TableCell>
            <TableCell align="right">โอกาสจริงตอนนี้</TableCell><TableCell align="center">เปิด</TableCell><TableCell />
          </TableRow>
        </TableHead>
        <TableBody>
          {cat.prizes.map((p, idx) => (
            <TableRow key={p.id} sx={{ opacity: p.is_active ? 1 : 0.5 }}>
              <TableCell align="center" sx={{ whiteSpace: 'nowrap' }}>
                <Stack direction="row" alignItems="center" justifyContent="center">
                  <Typography variant="body2" fontWeight={700} sx={{ minWidth: 18 }}>{idx + 1}</Typography>
                  <Stack>
                    <IconButton size="small" sx={{ p: 0 }} disabled={idx === 0} onClick={() => onMovePrize(p, -1)}><UpIcon fontSize="inherit" /></IconButton>
                    <IconButton size="small" sx={{ p: 0 }} disabled={idx === cat.prizes.length - 1} onClick={() => onMovePrize(p, 1)}><DownIcon fontSize="inherit" /></IconButton>
                  </Stack>
                </Stack>
              </TableCell>
              <TableCell>
                <Stack direction="row" spacing={1.5} alignItems="center">
                  {p.image_url
                    ? <Box component="img" src={p.image_url} sx={{ width: 40, height: 40, objectFit: 'cover', borderRadius: 1 }} />
                    : <Box sx={{ width: 40, height: 40, bgcolor: 'action.hover', borderRadius: 1 }} />}
                  <Typography variant="body2" fontWeight={600}>{p.name}</Typography>
                </Stack>
              </TableCell>
              <TableCell>
                <Chip size="small" color={p.effect_tier === 'SPECIAL' ? 'warning' : 'default'} label={TIER_LABEL[p.effect_tier]} />
              </TableCell>
              <TableCell align="right">
                <Typography variant="body2" color={p.stock === 0 ? 'error' : undefined}>
                  {p.stock} / {p.stock_initial}
                </Typography>
                <LinearProgress variant="determinate" value={p.stock_initial ? (p.stock / p.stock_initial) * 100 : 0} sx={{ height: 4, borderRadius: 2 }} />
              </TableCell>
              <TableCell align="right">{p.awarded}</TableCell>
              <TableCell align="right">{p.weight}</TableCell>
              <TableCell align="right">{p.stock === 0 ? <Chip size="small" label="หมด" color="error" /> : `${p.effectivePct}%`}</TableCell>
              <TableCell align="center"><Switch size="small" checked={!!p.is_active} onChange={(_, v) => onTogglePrize(p, v)} /></TableCell>
              <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                <IconButton size="small" onClick={() => onEditPrize(p)}><EditIcon fontSize="small" /></IconButton>
                <IconButton size="small" onClick={() => onDeletePrize(p)}><DeleteIcon fontSize="small" /></IconButton>
              </TableCell>
            </TableRow>
          ))}
          {cat.prizes.length === 0 && (
            <TableRow><TableCell colSpan={9} sx={{ color: 'text.secondary' }}>ยังไม่มีรางวัลในหมวดนี้</TableCell></TableRow>
          )}
        </TableBody>
      </Table>
    </Box>
    <Button size="small" startIcon={<AddIcon />} onClick={onAddPrize} sx={{ mt: 1 }}>เพิ่มรางวัล</Button>
  </Paper>
);

const CategoryDialog: React.FC<{ category: Category | null; onClose: () => void; onSave: (b: any) => void }> = ({ category, onClose, onSave }) => {
  const [name, setName] = useState(category?.name ?? '');
  const [description, setDescription] = useState(category?.description ?? '');
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>{category ? 'แก้ไขหมวด' : 'เพิ่มหมวดรางวัล'}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField label="ชื่อหมวด (เช่น อายุ 3-5 ปี)" value={name} onChange={(e) => setName(e.target.value)} autoFocus fullWidth />
          <TextField label="คำอธิบายสั้น ๆ (ไม่บังคับ)" value={description} onChange={(e) => setDescription(e.target.value)} fullWidth />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>ยกเลิก</Button>
        <Button variant="contained" disabled={!name.trim()} onClick={() => onSave({ name, description })}>บันทึก</Button>
      </DialogActions>
    </Dialog>
  );
};

const PrizeDialog: React.FC<{ category: Category; prize: Prize | null; onClose: () => void; onSave: (b: any) => void }> = ({ category, prize, onClose, onSave }) => {
  const [name, setName] = useState(prize?.name ?? '');
  const [description, setDescription] = useState(prize?.description ?? '');
  const [imageUrl, setImageUrl] = useState(prize?.image_url ?? '');
  const [stock, setStock] = useState(String(prize?.stock ?? 1));
  const [weight, setWeight] = useState(String(prize?.weight ?? 1));
  const [tier, setTier] = useState<'STANDARD' | 'SPECIAL'>(prize?.effect_tier ?? 'STANDARD');
  const [uploading, setUploading] = useState(false);
  const [uploadErr, setUploadErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  // Preview of the chance this prize would have, against the others that are
  // actually in play (in stock, enabled, weight above zero).
  const preview = useMemo(() => {
    const w = Number(weight); const s = Number(stock);
    const others = category.prizes.filter((p) => p.id !== prize?.id && p.is_active && p.stock > 0 && p.weight > 0);
    const othersTotal = others.reduce((sum, p) => sum + p.weight, 0);
    if (!(w > 0) || !(s > 0)) return { pct: 0, note: 'ไม่มีโอกาสถูกจับ (น้ำหนักหรือสต็อกเป็น 0)' };
    return { pct: Math.round((w / (w + othersTotal)) * 10000) / 100, note: '' };
  }, [weight, stock, category.prizes, prize?.id]);

  const upload = async (file: File) => {
    setUploading(true); setUploadErr(null);
    try {
      const r = await uploadEditorImage(file, 'prize-draw');
      if (!r) throw new Error('อัปโหลดไม่สำเร็จ');
      setImageUrl(r.url);
    } catch (e) { setUploadErr(errMsg(e)); } finally { setUploading(false); }
  };

  const valid = name.trim() && Number.isInteger(Number(stock)) && Number(stock) >= 0 && Number(weight) >= 0 && weight !== '';

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>{prize ? 'แก้ไขรางวัล' : `เพิ่มรางวัลใน "${category.name}"`}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField label="ชื่อรางวัล" value={name} onChange={(e) => setName(e.target.value)} autoFocus fullWidth />
          <TextField label="รายละเอียด (ไม่บังคับ)" value={description} onChange={(e) => setDescription(e.target.value)} fullWidth multiline minRows={2} />
          <Stack direction="row" spacing={2} alignItems="center">
            {imageUrl
              ? <Box component="img" src={imageUrl} sx={{ width: 72, height: 72, objectFit: 'cover', borderRadius: 1 }} />
              : <Box sx={{ width: 72, height: 72, bgcolor: 'action.hover', borderRadius: 1 }} />}
            <Button startIcon={uploading ? <CircularProgress size={16} /> : <ImageIcon />} disabled={uploading} onClick={() => fileRef.current?.click()}>
              {imageUrl ? 'เปลี่ยนรูป' : 'อัปโหลดรูปรางวัล'}
            </Button>
            {imageUrl && <Button color="inherit" onClick={() => setImageUrl('')}>เอารูปออก</Button>}
            <input ref={fileRef} type="file" accept="image/*" hidden
              onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ''; }} />
          </Stack>
          {uploadErr && <Alert severity="error">{uploadErr}</Alert>}
          <Stack direction="row" spacing={2}>
            <TextField label="สต็อก (จำนวน)" type="number" value={stock} onChange={(e) => setStock(e.target.value)} fullWidth inputProps={{ min: 0, step: 1 }} />
            <TextField label="น้ำหนักโอกาส" type="number" value={weight} onChange={(e) => setWeight(e.target.value)} fullWidth inputProps={{ min: 0, step: 'any' }}
              helperText="ค่าสัมพันธ์ ไม่ต้องรวมเป็น 100" />
          </Stack>
          <FormControl fullWidth>
            <InputLabel>ระดับเอฟเฟกต์</InputLabel>
            <Select label="ระดับเอฟเฟกต์" value={tier} onChange={(e) => setTier(e.target.value as any)}>
              <MenuItem value="STANDARD">STANDARD — รางวัลทั่วไป</MenuItem>
              <MenuItem value="SPECIAL">SPECIAL — รางวัลพิเศษ / Jackpot</MenuItem>
            </Select>
          </FormControl>
          <Alert severity={preview.pct === 0 ? 'warning' : tier === 'SPECIAL' && preview.pct > 25 ? 'warning' : 'info'}>
            {preview.note || `โอกาสได้รางวัลนี้ ≈ ${preview.pct}% ของการจับแต่ละครั้ง (เทียบกับรางวัลอื่นที่ยังมีของ)`}
            {!preview.note && tier === 'SPECIAL' && preview.pct > 25 ? ' — สูงสำหรับรางวัลพิเศษ ตรวจสอบอีกครั้ง' : ''}
          </Alert>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>ยกเลิก</Button>
        <Button variant="contained" disabled={!valid || uploading}
          onClick={() => onSave({ name, description, imageUrl: imageUrl || null, stock: Number(stock), weight: Number(weight), effectTier: tier })}>บันทึก</Button>
      </DialogActions>
    </Dialog>
  );
};

const PinDialog: React.FC<{ hasPin: boolean; onClose: () => void; onSave: (b: any) => void }> = ({ hasPin, onClose, onSave }) => {
  const [pin, setPin] = useState('');
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>PIN เข้าร่วมกิจกรรม</DialogTitle>
      <DialogContent>
        <TextField sx={{ mt: 1 }} label="PIN ใหม่ (ตัวเลข 4-8 หลัก)" value={pin} autoFocus fullWidth
          onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))} />
      </DialogContent>
      <DialogActions>
        {hasPin && <Button color="error" onClick={() => onSave({ clearPin: true })}>ลบ PIN</Button>}
        <Button onClick={onClose}>ยกเลิก</Button>
        <Button variant="contained" disabled={pin.length < 4} onClick={() => onSave({ pin })}>บันทึก</Button>
      </DialogActions>
    </Dialog>
  );
};

/** Live history: polls for only what is new, so a busy event stays cheap. */
const LogsPanel: React.FC<{ eventId: number }> = ({ eventId }) => {
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [stock, setStock] = useState<StockRow[]>([]);
  const lastId = useRef(0);

  useEffect(() => {
    let stopped = false;
    lastId.current = 0; setLogs([]);
    const tick = async () => {
      if (document.hidden) return;
      try {
        const r = await axios.get(`${API}/events/${eventId}/logs`, { params: { afterId: lastId.current, limit: 200 } });
        if (stopped) return;
        setStock(r.data.stock);
        const fresh: LogRow[] = r.data.logs;
        if (fresh.length) {
          lastId.current = Math.max(lastId.current, ...fresh.map((l) => l.id));
          setLogs((prev) => [...fresh, ...prev].slice(0, 500));
        }
      } catch { /* the next tick retries */ }
    };
    tick();
    const t = setInterval(tick, 5000);
    return () => { stopped = true; clearInterval(t); };
  }, [eventId]);

  return (
    <Stack spacing={2}>
      <Paper sx={{ p: 2 }}>
        <Typography fontWeight={700} sx={{ mb: 1 }}>สต็อกคงเหลือ (อัปเดตทุก 5 วินาที)</Typography>
        <Stack direction="row" gap={1} flexWrap="wrap">
          {stock.map((s) => (
            <Chip key={s.id} label={`${s.name}: ${s.stock}/${s.stockInitial}`} color={s.stock === 0 ? 'error' : s.stock <= 2 ? 'warning' : 'default'} variant="outlined" />
          ))}
        </Stack>
      </Paper>
      <Paper sx={{ overflowX: 'auto' }}>
        <Table size="small">
          <TableHead>
            <TableRow><TableCell>เวลา</TableCell><TableCell>ผู้เล่น</TableCell><TableCell>หมวด</TableCell><TableCell>รางวัลที่ได้</TableCell><TableCell>ระดับ</TableCell></TableRow>
          </TableHead>
          <TableBody>
            {logs.map((l) => (
              <TableRow key={l.id}>
                <TableCell>{fmtTime(l.created_at)}</TableCell>
                <TableCell>{l.nickname || '—'}</TableCell>
                <TableCell>{l.category_name}</TableCell>
                <TableCell>{l.prize_name}</TableCell>
                <TableCell><Chip size="small" color={l.effect_tier === 'SPECIAL' ? 'warning' : 'default'} label={l.effect_tier === 'SPECIAL' ? 'พิเศษ' : 'ทั่วไป'} /></TableCell>
              </TableRow>
            ))}
            {logs.length === 0 && <TableRow><TableCell colSpan={5} sx={{ color: 'text.secondary' }}>ยังไม่มีการจับรางวัล</TableCell></TableRow>}
          </TableBody>
        </Table>
      </Paper>
    </Stack>
  );
};

export default PrizeDrawManagement;
