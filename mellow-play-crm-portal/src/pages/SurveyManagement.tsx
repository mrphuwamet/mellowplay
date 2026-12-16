import React, { useEffect, useState } from 'react';
import { copyText } from '../utils/clipboard';
import { API_URL } from '../config';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import {
  Typography, Box, CircularProgress, Grid, Button, Chip,
  TextField, MenuItem, Select, FormControl, InputLabel,
  IconButton, Paper, Stack, Alert, Switch, FormControlLabel,
  Dialog, DialogTitle, DialogContent, DialogActions,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow,
  Tabs, Tab, Snackbar, Menu, Popover, Tooltip,
  InputAdornment,
} from '@mui/material';
import {
  Add as AddIcon,
  Edit as EditIcon,
  Delete as DeleteIcon,
  ArrowBack as BackIcon,
  Save as SaveIcon,
  ArrowUpward as UpIcon,
  ArrowDownward as DownIcon,
  DragIndicator as DragIcon,
  DriveFileMoveOutlined as MovePageIcon,
  Title as HeadingIcon,
  Science as TestRunIcon,
  Article as ParagraphIcon,
  ShortText as TextFieldIcon,
  Notes as TextareaIcon,
  Numbers as NumberIcon,
  Event as DateIcon,
  ArrowDropDownCircle as SelectIcon,
  RadioButtonChecked as RadioIcon,
  CheckBox as CheckboxIcon,
  Badge as IdentityIcon,
  Link as LinkIcon,
  ListAlt as ResponsesIcon,
  ReceiptLong as PaymentsIcon,
  Image as ImageFieldIcon,
  Groups as ParticipantListIcon,
  AlternateEmail as EmailFieldIcon,
  LocalPhone as PhoneFieldIcon,
  Gavel as ConsentFieldIcon,
  HelpOutline as UnknownFieldIcon,
  CloudUpload as UploadIcon,
  Close as CloseIcon,
  SimCardDownload as PaperTemplateIcon,
  UploadFile as PaperImportIcon,
} from '@mui/icons-material';
import * as XLSX from 'xlsx';

import SessionManagement from './SessionManagement';
import RichTextEditor from '../components/RichTextEditor';
import OptionColorPicker from '../components/OptionColorPicker';
import ParticipantPricingEditor from '../components/ParticipantPricingEditor';

const API_BASE = `${API_URL}/api/v1/admin`;
const CONSUMER_APP_URL = (import.meta.env.VITE_CONSUMER_APP_URL as string) || 'https://mellowplay.co';

type FieldType = 'heading' | 'paragraph' | 'text' | 'textarea' | 'email' | 'phone' | 'number' | 'date' | 'select' | 'radio' | 'checkbox' | 'identity' | 'consent' | 'image' | 'participant_list';

/** A consent document this form can attach — see ConsentDocumentManagement. */
interface ConsentDocOption {
  id: number;
  doc_key: string;
  title: string;
  summary: string;
  version: number;
  is_required_default: number;
}

interface ScoredOption {
  label: string;
  points: number;
  /**
   * Optional colour for this choice. Purely presentational — scoring and
   * duplicate checks still key on the label text, so recolouring an option never
   * touches an answer that was already given.
   */
  color?: string;
  /**
   * Gives this option its own text box, for the "อื่น ๆ ระบุ ......" line every
   * paper form ends a list with. The typed text is stored beside the answer as
   * `${field_key}__other`, following the same companion-key convention the
   * person picker uses for `__realname`/`__nickname` — so the option itself
   * still counts as one clean tally in the summary instead of splintering into
   * a separate bar per thing anyone wrote.
   */
  allowText?: boolean;
}

interface FieldDraft {
  /**
   * config_json exactly as it was loaded. Anything in it that this screen has
   * no editor for is written back untouched on save — see carriedConfig.
   */
  rawConfig?: Record<string, any>;
  fieldKey: string;
  type: FieldType;
  label: string;
  required: boolean;
  options?: ScoredOption[]; // select/radio/checkbox
  scored?: boolean;         // select/radio/checkbox — per-field toggle for whether points count at all
  imageUrl?: string;        // image
  /**
   * Formatted version of the label (bold, colour), authored in the rich editor.
   * The plain label stays as-is and remains what exports, the responses table
   * and the summary read — a chart axis full of <strong> tags helps nobody.
   */
  labelHtml?: string;
  /**
   * identity only — whether the respondent's phone number is compulsory.
   * A feedback form does not need one; a form whose answers someone will be
   * called back about does, and asking politely gets it left blank.
   */
  phoneRequired?: boolean;
  /**
   * consent — which document is being agreed to, by its stable slug rather
   * than its row id, so the reference survives a document being re-keyed and
   * reads plainly in the stored config. See ConsentDocumentManagement.
   */
  consentDocKey?: string;
  /**
   * radio only — lay the options out as one horizontal rung row instead of a
   * stacked list. Stored as config, not as its own field type, so scoring, CSV
   * export, the answer-key stripping and the response charts all keep working
   * on it unchanged: a scale IS a single-choice question, drawn differently.
   */
  display?: 'scale';
  /** Optional captions for the two ends of the row ("น้อยที่สุด" … "มากที่สุด"). */
  scaleLowLabel?: string;
  scaleHighLabel?: string;
}

// Mirrors fitsScaleRow() in
// mellow-play-consumer-app/src/components/SurveyFillForm.tsx. Change both or
// the hint below starts lying about what the respondent will actually see.
const SCALE_MAX_OPTIONS = 7;
const SCALE_MAX_LABEL = 10;
const fitsScaleRow = (opts: { label: string }[] | undefined): boolean =>
  !!opts && opts.length >= 2 && opts.length <= SCALE_MAX_OPTIONS &&
  opts.every(o => (o.label || '').trim().length <= SCALE_MAX_LABEL);

// Filling five options and five point values by hand, once per question, is
// the reason a 10-item evaluation form never got built. These write the whole
// ladder in one click. Highest first, matching the paper forms these are
// transcribed from, where column (5) sits on the left.
const SCALE_PRESETS: { name: string; options: ScoredOption[]; low?: string; high?: string }[] = [
  {
    name: 'ตัวเลข 5–1',
    options: [5, 4, 3, 2, 1].map(n => ({ label: String(n), points: n })),
    low: 'เห็นด้วยมากที่สุด', high: 'เห็นด้วยน้อยที่สุด',
  },
  {
    name: 'ระดับความเห็น',
    options: [['มากที่สุด', 5], ['มาก', 4], ['ปานกลาง', 3], ['น้อย', 2], ['น้อยที่สุด', 1]]
      .map(([label, points]) => ({ label: label as string, points: points as number })),
  },
  {
    name: 'ระดับความพึงพอใจ',
    options: [['พอใจมากที่สุด', 5], ['พอใจมาก', 4], ['ปานกลาง', 3], ['ไม่พอใจ', 2], ['ไม่พอใจเลย', 1]]
      .map(([label, points]) => ({ label: label as string, points: points as number })),
  },
]

interface ScoreRange {
  min: number;
  max: number;
  resultText: string;
  /** Formatted copy of resultText — see FieldDraft.labelHtml for the pattern. */
  resultTextHtml?: string;
  imageUrl?: string;
}

/**
 * A field type this screen has never heard of still has to render.
 *
 * FIELD_TYPE_META is read by key with no guard, so a type added to the
 * backend before this builder learns about it crashed the whole editor with
 * "Cannot read properties of undefined (reading 'icon')" — which is what
 * participant_list did the moment a form containing one was opened. A form
 * builder that cannot open a form because one field is unfamiliar is the
 * wrong failure: show the type's name and let everything else be edited.
 */
const metaFor = (type: string): { label: string; icon: React.ReactNode } =>
  (FIELD_TYPE_META as Record<string, { label: string; icon: React.ReactNode }>)[type]
  ?? { label: type, icon: <UnknownFieldIcon fontSize="small" /> };

/** What the "add field" buttons and the type dropdown offer. */
const ADDABLE_FIELD_TYPES: FieldType[] = [
  'heading', 'paragraph', 'text', 'textarea', 'email', 'phone', 'number', 'date',
  'select', 'radio', 'checkbox', 'identity', 'consent', 'image',
];

const FIELD_TYPE_META: Record<FieldType, { label: string; icon: React.ReactNode }> = {
  heading: { label: 'หัวข้อ/คำอธิบาย', icon: <HeadingIcon fontSize="small" /> },
  // A passage to READ, not a question: a comprehension text, a scenario, an
  // instruction sheet. 'heading' renders bold and on one line, which is why
  // there was nowhere to put more than a title.
  paragraph: { label: 'เนื้อหาให้อ่าน (หลายบรรทัด)', icon: <ParagraphIcon fontSize="small" /> },
  text: { label: 'ข้อความสั้น', icon: <TextFieldIcon fontSize="small" /> },
  textarea: { label: 'ข้อความยาว', icon: <TextareaIcon fontSize="small" /> },
  email: { label: 'อีเมล', icon: <EmailFieldIcon fontSize="small" /> },
  phone: { label: 'เบอร์โทรศัพท์', icon: <PhoneFieldIcon fontSize="small" /> },
  number: { label: 'ตัวเลข', icon: <NumberIcon fontSize="small" /> },
  date: { label: 'วันที่', icon: <DateIcon fontSize="small" /> },
  select: { label: 'ตัวเลือก (Dropdown)', icon: <SelectIcon fontSize="small" /> },
  radio: { label: 'ตัวเลือก (Radio)', icon: <RadioIcon fontSize="small" /> },
  checkbox: { label: 'ช่องติ๊ก (หลายตัวเลือก)', icon: <CheckboxIcon fontSize="small" /> },
  identity: { label: 'ผู้ตอบแบบสอบถาม (ใครเป็นคนตอบ)', icon: <IdentityIcon fontSize="small" /> },
  // Not a checkbox with legal wording typed into its label: this one is tied
  // to a managed document, shows its full text on demand, and records which
  // version of that text the respondent actually saw — same system the
  // registration-form builder's consent field uses.
  consent: { label: 'ยินยอม (PDPA)', icon: <ConsentFieldIcon fontSize="small" /> },
  image: { label: 'รูปภาพ', icon: <ImageFieldIcon fontSize="small" /> },
  // Rendered here so a form that has one can be opened and edited. Left out
  // of ADDABLE_FIELD_TYPES below until this screen can edit its options and
  // their prices — offering a button that creates a field nobody can
  // configure is worse than not offering it.
  participant_list: { label: 'รายชื่อผู้เข้าร่วม (คิดเงินรายคน)', icon: <ParticipantListIcon fontSize="small" /> },
};

// Reused by both the field editor's own image field and the score-range
// result images below — same /admin/upload endpoint the rich-text editors
// already use for inline images.
const uploadImage = async (file: File): Promise<string> => {
  const fd = new FormData();
  fd.append('file', file);
  fd.append('folder', 'surveys');
  const res = await axios.post(`${API_URL}/api/v1/admin/upload`, fd);
  if (!res.data.success) throw new Error(res.data.message || 'Upload failed');
  return res.data.url;
};

const ImageUploadField = ({ label, url, onChange }: { label: string; url?: string; onChange: (url: string | undefined) => void }) => {
  const [uploading, setUploading] = useState(false);
  const inputId = `img-upload-${Math.random().toString(36).slice(2)}`;
  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try { onChange(await uploadImage(file)); } catch { /* leave the previous image in place on failure */ }
    finally { setUploading(false); }
  };
  return (
    <Stack direction="row" spacing={1.5} alignItems="center">
      {url && (
        <Box sx={{ position: 'relative' }}>
          <Box component="img" src={url} alt="" sx={{ width: 64, height: 64, borderRadius: 1.5, objectFit: 'cover', border: '1px solid #eee' }} />
          <IconButton size="small" onClick={() => onChange(undefined)}
            sx={{ position: 'absolute', top: -8, right: -8, bgcolor: 'white', boxShadow: 1, p: 0.25 }}>
            <CloseIcon sx={{ fontSize: 14 }} />
          </IconButton>
        </Box>
      )}
      <label htmlFor={inputId}>
        <input id={inputId} type="file" accept="image/*" hidden onChange={e => handleFile(e.target.files?.[0])} />
        <Button component="span" size="small" variant="outlined" startIcon={uploading ? <CircularProgress size={14} /> : <UploadIcon fontSize="small" />} disabled={uploading}>
          {url ? `เปลี่ยน${label}` : `อัปโหลด${label}`}
        </Button>
      </label>
    </Stack>
  );
};

// 'pretest'/'posttest' were merged into one 'test' kind: a before/after
// comparison is the SAME form answered twice (its rounds are counted per
// respondent), so offering two types only led staff into building two forms
// whose scores can't be compared. The old values stay mapped here for any row
// that predates the migration.
const FORM_KIND_META: Record<string, { label: string; color: 'default' | 'info' | 'warning' }> = {
  survey: { label: 'แบบสอบถาม', color: 'default' },
  test: { label: 'แบบทดสอบ', color: 'info' },
  pretest: { label: 'แบบทดสอบ', color: 'info' },
  posttest: { label: 'แบบทดสอบ', color: 'info' },
};

const normalizeFormKind = (raw?: string) =>
  raw === 'pretest' || raw === 'posttest' ? 'test' : (raw || 'survey');

// The plain-text twin of a formatted label, kept so a CSV export, the
// responses table and the summary charts stay readable text.
const stripHtml = (html: string): string =>
  html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();

const newFieldKey = () => (crypto as any).randomUUID ? crypto.randomUUID() : `f_${Date.now()}_${Math.random().toString(36).slice(2)}`;

const isChoiceType = (type: FieldType) => type === 'select' || type === 'radio' || type === 'checkbox';

/** The config keys this screen owns and therefore rebuilds on every save. */
const BUILDER_CONFIG_KEYS = [
  'scored', 'imageUrl', 'phoneRequired', 'display', 'scaleLowLabel', 'scaleHighLabel', 'labelHtml',
  'consentDocKey',
  // Written by an earlier build that had no email field type. Listed so a
  // save strips it rather than carrying a setting nothing reads any more.
  'receiptEmail',
];

/** Whatever else was in config_json, kept exactly as it was found. */
const carriedConfig = (field: FieldDraft): Record<string, any> => {
  const out: Record<string, any> = {};
  for (const [key, value] of Object.entries(field.rawConfig || {})) {
    if (!BUILDER_CONFIG_KEYS.includes(key)) out[key] = value;
  }
  return out;
};

const emptyField = (type: FieldType): FieldDraft => ({
  fieldKey: newFieldKey(),
  type,
  label: FIELD_TYPE_META[type].label,
  required: false,
  options: isChoiceType(type) ? [{ label: 'ตัวเลือก 1', points: 0 }] : undefined,
  scored: false,
});

const SectionLabel = ({ title }: { title: string }) => (
  <Typography variant="subtitle1" sx={{ fontWeight: 800, mb: 2 }}>{title}</Typography>
);

const SurveyManagement = () => {
  const navigate = useNavigate();
  const [forms, setForms] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [isEditing, setIsEditing] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  // Which option is mid-drag, scoped to the field it belongs to so an option
  // can never be dropped into a different question.
  const [dragOption, setDragOption] = useState<{ field: number; opt: number } | null>(null);
  // Only documents still in use — same list the registration form builder
  // offers. A retired one stays readable for the consents already given
  // against it, but must not be attachable to anything new.
  const [consentDocs, setConsentDocs] = useState<ConsentDocOption[]>([]);
  useEffect(() => {
    axios.get(`${API_BASE}/consent-documents/active`)
      .then(res => setConsentDocs(res.data.documents || []))
      .catch(() => setConsentDocs([]));
  }, []);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [formKind, setFormKind] = useState('survey');
  const [slug, setSlug] = useState('');
  const [isActive, setIsActive] = useState(true);
  // Money settings live on the form rather than on a field: a registration
  // fee and the account it is paid into belong to the whole thing.
  const [collectsPayment, setCollectsPayment] = useState(false);
  const [basePrice, setBasePrice] = useState<string>('');
  const [paymentAccount, setPaymentAccount] = useState<Record<string, string>>({});
  const [qrUploading, setQrUploading] = useState(false);
  const [topTab, setTopTab] = useState(0);
  const [sessionEditing, setSessionEditing] = useState(false);
  const [shuffleMode, setShuffleMode] = useState('none');
  const [shuffleOptions, setShuffleOptions] = useState(false);
  const [pages, setPages] = useState<FieldDraft[][]>([[]]);
  // Aligned to `pages` by position, so a pin travels with its page when
  // another is added or deleted rather than sliding onto its neighbour.
  const [pinnedPages, setPinnedPages] = useState<boolean[]>([]);
  const [activePage, setActivePage] = useState(0);
  // Which field's "move to page" menu is open, and where to anchor it.
  const [movePageMenu, setMovePageMenu] = useState<{ anchor: HTMLElement; fieldIdx: number } | null>(null);
  const [scoreRanges, setScoreRanges] = useState<ScoreRange[]>([]);

  const [itemToDelete, setItemToDelete] = useState<{ id: number; name: string } | null>(null);

  // ── Paper import (answers collected on paper, keyed in from a sheet) ──────
  // The template carries one column per question, so transcription is
  // copy-down-the-page; the import runs each row through the same scoring/
  // attempt-matching path online answers take, permanently marked
  // source='paper' with the CRM user who keyed it.
  const NAME_COL = 'ชื่อ-นามสกุล*';
  const PHONE_COL = 'เบอร์โทร';
  const ATTEMPT_COL = 'รอบ (Pre-Test/Post-Test)';
  const SIMPLE_TYPES = ['text', 'textarea', 'email', 'phone', 'number', 'date', 'select', 'radio', 'checkbox'];
  const [importForm, setImportForm] = useState<any | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [importResult, setImportResult] = useState<{ formName: string; inserted: number; errors: { row: number; message: string }[] } | null>(null);
  const importFileRef = React.useRef<HTMLInputElement | null>(null);

  const paperFields = (fields: any[]) =>
    fields.filter(f => SIMPLE_TYPES.includes(f.type));

  const fieldOptions = (f: any): string[] => {
    try { return (JSON.parse(f.options_json || '[]') as any[]).map(o => String(o.label)); } catch { return []; }
  };

  const downloadPaperTemplate = async (form: any) => {
    try {
      const res = await axios.get(`${API_BASE}/survey-forms/${form.id}`);
      if (!res.data.success) throw new Error(res.data.message);
      const fields = paperFields(res.data.form.fields || []);
      if (fields.length === 0) { setImportResult({ formName: form.name, inserted: 0, errors: [{ row: 0, message: 'ฟอร์มนี้ไม่มีคำถามที่นำเข้าจากกระดาษได้' }] }); return; }

      const headers = [NAME_COL, PHONE_COL, ATTEMPT_COL, ...fields.map(f => String(f.label))];
      const example = ['ตัวอย่าง (ลบแถวนี้)', '0812345678', 'Pre-Test',
        ...fields.map(f => (f.type === 'checkbox' ? fieldOptions(f).slice(0, 2).join(', ') : (fieldOptions(f)[0] ?? 'คำตอบ')))];
      const answerSheet = XLSX.utils.aoa_to_sheet([headers, example]);
      answerSheet['!cols'] = headers.map(h => ({ wch: Math.max(14, Math.min(40, h.length + 4)) }));

      // A second sheet lists every choice field's exact options — the import
      // rejects answers that match none, so staff can transcribe against it.
      const optionRows: string[][] = [['คำถาม', 'ตัวเลือกที่ใช้ได้ (พิมพ์ให้ตรงตัวอักษร)']];
      for (const f of fields) {
        const opts = fieldOptions(f);
        if (opts.length > 0) optionRows.push([String(f.label), opts.join(' / ')]);
      }
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, answerSheet, 'คำตอบ');
      if (optionRows.length > 1) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(optionRows), 'ตัวเลือก');
      XLSX.writeFile(wb, `paper-template-${form.id}.xlsx`);
    } catch (e: any) {
      setImportResult({ formName: form.name, inserted: 0, errors: [{ row: 0, message: e?.response?.data?.message || e.message || 'ดาวน์โหลดเทมเพลตไม่สำเร็จ' }] });
    }
  };

  const startPaperImport = (form: any) => {
    setImportForm(form);
    importFileRef.current?.click();
  };

  const handlePaperFile = async (file: File | null) => {
    const form = importForm;
    if (!file || !form) return;
    setImportBusy(true);
    try {
      const formRes = await axios.get(`${API_BASE}/survey-forms/${form.id}`);
      if (!formRes.data.success) throw new Error(formRes.data.message);
      const fields = paperFields(formRes.data.form.fields || []);
      const byLabel = new Map(fields.map(f => [String(f.label).trim(), f]));

      const wb = XLSX.read(await file.arrayBuffer());
      const sheet = wb.Sheets['คำตอบ'] || wb.Sheets[wb.SheetNames[0]];
      const grid: any[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
      if (grid.length < 2) throw new Error('ไฟล์ไม่มีแถวข้อมูล');

      const headers = grid[0].map((h: any) => String(h).trim());
      const nameIdx = headers.findIndex(h => h.startsWith('ชื่อ'));
      if (nameIdx === -1) throw new Error(`ไม่พบคอลัมน์ "${NAME_COL}" — ใช้ไฟล์จากปุ่มดาวน์โหลดเทมเพลตของฟอร์มนี้`);
      const phoneIdx = headers.findIndex(h => h.startsWith('เบอร์'));
      const attemptIdx = headers.findIndex(h => h.startsWith('รอบ'));
      const fieldCols = headers
        .map((h, idx) => ({ idx, field: byLabel.get(h) }))
        .filter(x => !!x.field) as { idx: number; field: any }[];
      if (fieldCols.length === 0) throw new Error('หัวคอลัมน์ไม่ตรงกับคำถามของฟอร์มนี้ — ตรวจว่าเลือกฟอร์มถูกใบ');

      const submissions: any[] = [];
      for (let r = 1; r < grid.length; r++) {
        const row = grid[r];
        const name = String(row[nameIdx] ?? '').trim();
        if (!name || name.includes('ตัวอย่าง')) continue; // blank/example rows skipped silently
        const answers: Record<string, string> = {};
        for (const { idx, field } of fieldCols) {
          const v = String(row[idx] ?? '').trim();
          if (v) answers[field.field_key] = v;
        }
        submissions.push({
          rowNo: r + 1, // 1-based sheet row, header is row 1
          respondentName: name,
          respondentPhone: phoneIdx >= 0 ? String(row[phoneIdx] ?? '').trim() : '',
          attemptLabel: attemptIdx >= 0 ? String(row[attemptIdx] ?? '').trim() : '',
          answers,
        });
      }
      if (submissions.length === 0) throw new Error('ไม่พบแถวข้อมูล (แถวตัวอย่างถูกข้ามให้อยู่แล้ว)');

      let inserted = 0;
      const errors: { row: number; message: string }[] = [];
      for (let i = 0; i < submissions.length; i += 100) {
        const res = await axios.post(`${API_BASE}/survey-forms/${form.id}/import`, { submissions: submissions.slice(i, i + 100) });
        if (!res.data.success) throw new Error(res.data.message);
        inserted += res.data.inserted ?? 0;
        errors.push(...(res.data.errors ?? []));
      }
      setImportResult({ formName: form.name, inserted, errors });
      fetchForms();
    } catch (e: any) {
      setImportResult({ formName: form.name, inserted: 0, errors: [{ row: 0, message: e?.response?.data?.message || e.message || 'นำเข้าไม่สำเร็จ' }] });
    } finally {
      setImportBusy(false);
      setImportForm(null);
    }
  };

  const fetchForms = () => {
    setLoading(true);
    axios.get(`${API_BASE}/survey-forms`)
      .then(res => { if (res.data.success) setForms(res.data.forms); })
      .finally(() => setLoading(false));
  };

  useEffect(() => { fetchForms(); }, []);

  const resetFormState = () => {
    setName(''); setDescription(''); setFormKind('survey'); setSlug(''); setIsActive(true);
    setCollectsPayment(false); setBasePrice(''); setPaymentAccount({});
    setShuffleMode('none'); setShuffleOptions(false);
    setPages([[]]); setPinnedPages([]); setActivePage(0); setScoreRanges([]); setSaveError(null);
  };

  const startCreate = () => {
    resetFormState();
    setEditId(null);
    setIsEditing(true);
  };

  const startEdit = async (id: number) => {
    resetFormState();
    setEditId(id);
    setIsEditing(true);
    setLoading(true);
    try {
      const res = await axios.get(`${API_BASE}/survey-forms/${id}`);
      if (res.data.success) {
        const form = res.data.form;
        setName(form.name || '');
        setDescription(form.description || '');
        setFormKind(normalizeFormKind(form.form_kind));
        setSlug(form.slug || '');
        setIsActive(!!form.is_active);
        setCollectsPayment(!!form.collects_payment);
        setBasePrice(form.base_price ? String(form.base_price) : '');
        try {
          const acc = form.payment_account_json ? JSON.parse(form.payment_account_json) : {};
          setPaymentAccount(acc && typeof acc === 'object' ? acc : {});
        } catch { setPaymentAccount({}); }
        setShuffleMode(form.shuffle_mode || (form.shuffle_questions ? 'within_section' : 'none'));
        setShuffleOptions(!!form.shuffle_options);
        try {
          const parsedPins = form.shuffle_pinned_pages ? JSON.parse(form.shuffle_pinned_pages) : [];
          setPinnedPages(Array.isArray(parsedPins) ? parsedPins.map(Boolean) : []);
        } catch { setPinnedPages([]); }
        try { setScoreRanges(form.score_ranges_json ? JSON.parse(form.score_ranges_json) : []); } catch { setScoreRanges([]); }

        const grouped: FieldDraft[][] = [];
        (form.fields || []).forEach((f: any) => {
          const pIdx = f.page_index ?? 0;
          if (!grouped[pIdx]) grouped[pIdx] = [];
          let config: any = {};
          try { config = f.config_json ? JSON.parse(f.config_json) : {}; } catch { /* malformed config shouldn't block loading the rest of the field */ }
          grouped[pIdx][f.field_index] = {
            // Kept whole so that saving does not throw away settings this
            // screen has no editor for — participant_list's options and their
            // prices live here, and rebuilding config_json from scratch
            // without them wiped a form's entire price list on save.
            rawConfig: config,
            fieldKey: f.field_key,
            type: f.type,
            label: f.label,
            required: !!f.required,
            options: f.options_json ? JSON.parse(f.options_json) : undefined,
            scored: !!config.scored,
            imageUrl: config.imageUrl,
            labelHtml: config.labelHtml,
            phoneRequired: !!config.phoneRequired,
            consentDocKey: config.consentDocKey,
            display: config.display === 'scale' ? 'scale' : undefined,
            scaleLowLabel: config.scaleLowLabel,
            scaleHighLabel: config.scaleHighLabel,
          };
        });
        const compacted = grouped.map(page => page.filter(Boolean));
        setPages(compacted.length > 0 ? compacted : [[]]);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    if (!name.trim()) { setSaveError('กรุณากรอกชื่อฟอร์ม'); return; }
    setSaving(true);
    setSaveError(null);
    try {
      const fields = pages.flatMap((page, pageIndex) => page.map((f, fieldIndex) => ({
        fieldKey: f.fieldKey,
        pageIndex,
        fieldIndex,
        type: f.type,
        label: f.label,
        required: f.required,
        // Only for the types that actually have options. A field switched
        // from Dropdown to ข้อความสั้น keeps its old options in the draft so
        // switching back restores them, but they must not be saved onto a
        // type that has no use for them.
        optionsJson: isChoiceType(f.type) && f.options ? JSON.stringify(f.options) : undefined,
        // config_json is rebuilt on every save so a setting stops applying
        // once its type changes — an image URL must not survive a switch to
        // "short text". Only the keys listed in BUILDER_CONFIG_KEYS are
        // rebuilt that way; everything else is carried across untouched,
        // because a key this screen cannot edit is a key it has no business
        // deleting.
        configJson: JSON.stringify({
          ...carriedConfig(f),
          ...(isChoiceType(f.type) ? { scored: !!f.scored } : {}),
          ...(f.type === 'image' ? { imageUrl: f.imageUrl } : {}),
          ...(f.type === 'identity' ? { phoneRequired: !!f.phoneRequired } : {}),
          ...(f.type === 'consent' && f.consentDocKey ? { consentDocKey: f.consentDocKey } : {}),
          ...(f.type === 'radio' && f.display === 'scale' ? {
            display: 'scale',
            scaleLowLabel: f.scaleLowLabel?.trim() || undefined,
            scaleHighLabel: f.scaleHighLabel?.trim() || undefined,
          } : {}),
          ...(f.labelHtml && stripHtml(f.labelHtml).trim() ? { labelHtml: f.labelHtml } : {}),
        }),
      })));
      const payload = {
        name, description, formKind, slug: slug.trim() || undefined, isActive,
        collectsPayment,
        basePrice: Number(basePrice) || 0,
        // null rather than {} when nothing is filled in, so the payment screen
        // shows no account block at all instead of an empty frame.
        paymentAccount: Object.values(paymentAccount).some(v => String(v || '').trim())
          ? paymentAccount
          : null,
        shuffleMode, shuffleOptions,
        shufflePinnedPages: pages.map((_, i) => !!pinnedPages[i]),
        scoreRanges, fields,
      };
      if (editId) {
        await axios.put(`${API_BASE}/survey-forms/${editId}`, payload);
      } else {
        await axios.post(`${API_BASE}/survey-forms`, payload);
      }
      setIsEditing(false);
      fetchForms();
    } catch (err: any) {
      setSaveError(err.response?.data?.message || 'บันทึกไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!itemToDelete) return;
    await axios.delete(`${API_BASE}/survey-forms/${itemToDelete.id}`);
    setItemToDelete(null);
    fetchForms();
  };

  const copyLink = (form: any) => {
    const url = `${CONSUMER_APP_URL}/survey/${form.slug || form.id}`;
    void copyText(url).then(done => { if (done) setLinkCopied(true); });
  };

  // Opens the real form, the way a respondent sees it — shuffling, scoring,
  // result screen and all — with ?test=1 so the answer is stored apart from
  // the real ones. A preview rendered inside the CRM would be a second
  // implementation of the form, and the bugs worth catching are exactly the
  // ones a reimplementation would not reproduce.
  const openTestRun = (form: any) => {
    window.open(`${CONSUMER_APP_URL}/survey/${form.slug || form.id}?test=1`, '_blank', 'noopener,noreferrer');
  };

  // ── Page/field editing helpers ──────────────────────────────────────────
  const addPage = () => {
    setPages([...pages, []]);
    setPinnedPages([...pinnedPages, false]);
    setActivePage(pages.length);
  };
  const togglePagePinned = (pageIdx: number) => {
    const next = pages.map((_, i) => !!pinnedPages[i]);
    next[pageIdx] = !next[pageIdx];
    setPinnedPages(next);
  };
  const removePage = (pageIdx: number) => {
    const next = pages.filter((_, i) => i !== pageIdx);
    setPages(next.length > 0 ? next : [[]]);
    setPinnedPages(pages.map((_, i) => !!pinnedPages[i]).filter((_, i) => i !== pageIdx));
    setActivePage(Math.max(0, Math.min(activePage, next.length - 1)));
  };
  const addField = (type: FieldType) => {
    const next = pages.map((page, i) => i === activePage ? [...page, emptyField(type)] : page);
    setPages(next);
  };
  /**
   * Change an existing field's type in place.
   *
   * Dropdown, Radio and ช่องติ๊ก differ only in how the same list of options is
   * presented, so picking the wrong one meant deleting the field and retyping
   * every option. The options carry across untouched — including their points —
   * and are kept even when switching to a type that ignores them, so a wrong
   * turn costs nothing.
   *
   * The label follows only while it is still the untouched default for the old
   * type; anything the author actually wrote is left alone.
   */
  const changeFieldType = (fieldIdx: number, nextType: FieldType) => {
    const field = pages[activePage]?.[fieldIdx];
    if (!field || field.type === nextType) return;
    const patch: Partial<FieldDraft> = { type: nextType };
    // metaFor on the current type too: changing a field AWAY from a type this
    // screen does not know is exactly when it would otherwise throw.
    if (field.label === metaFor(field.type).label) patch.label = metaFor(nextType).label;
    if (isChoiceType(nextType) && (!field.options || field.options.length === 0)) {
      patch.options = [{ label: 'ตัวเลือก 1', points: 0 }];
    }
    updateField(fieldIdx, patch);
  };

  const updateField = (fieldIdx: number, patch: Partial<FieldDraft>) => {
    const next = pages.map((page, i) => i === activePage
      ? page.map((f, j) => j === fieldIdx ? { ...f, ...patch } : f)
      : page);
    setPages(next);
  };
  const removeField = (fieldIdx: number) => {
    const next = pages.map((page, i) => i === activePage ? page.filter((_, j) => j !== fieldIdx) : page);
    setPages(next);
  };
  /**
   * Move a field to the end of another page.
   *
   * Splitting a form into one question per page used to mean deleting a field
   * and building it again on the right page, options and points included —
   * which is also how a question quietly loses its scoring.
   *
   * The editor follows the field rather than staying put: the field is gone
   * from the page still on screen, and watching it vanish is a worse answer to
   * "did that work?" than seeing where it landed.
   */
  const moveFieldToPage = (fieldIdx: number, targetPage: number) => {
    if (targetPage === activePage || targetPage < 0 || targetPage >= pages.length) return;
    const field = pages[activePage]?.[fieldIdx];
    if (!field) return;
    setPages(pages.map((page, i) => {
      if (i === activePage) return page.filter((_, j) => j !== fieldIdx);
      if (i === targetPage) return [...page, field];
      return page;
    }));
    setActivePage(targetPage);
    setMovePageMenu(null);
  };

  /**
   * Moves a field to a position, for the drag — same tool the registration
   * form builder offers. Separate from moveField's neighbour swap because a
   * drag is not a series of swaps: dropping item 1 onto item 5 has to take
   * the four in between along with it.
   */
  const reorderField = (fromIdx: number, toIdx: number) => {
    const page = pages[activePage];
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= page.length || toIdx >= page.length) return;
    const reordered = [...page];
    const [moved] = reordered.splice(fromIdx, 1);
    reordered.splice(toIdx, 0, moved);
    setPages(pages.map((p, i) => (i === activePage ? reordered : p)));
  };

  /**
   * Moves a page by dragging its tab, and keeps whichever page was open
   * still open — same reasoning as the registration form builder's
   * reorderPage, plus keeping pinnedPages lined up with the pages it
   * describes.
   */
  const reorderPage = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= pages.length || toIdx >= pages.length) return;
    const nextPages = [...pages];
    const [movedPage] = nextPages.splice(fromIdx, 1);
    nextPages.splice(toIdx, 0, movedPage);
    setPages(nextPages);
    const nextPinned = [...pinnedPages];
    const [movedPinned] = nextPinned.splice(fromIdx, 1);
    nextPinned.splice(toIdx, 0, movedPinned);
    setPinnedPages(nextPinned);
    setActivePage(prev => {
      if (prev === fromIdx) return toIdx;
      if (fromIdx < prev && prev <= toIdx) return prev - 1;
      if (toIdx <= prev && prev < fromIdx) return prev + 1;
      return prev;
    });
  };

  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const [pageDragFrom, setPageDragFrom] = useState<number | null>(null);
  const [pageDragOver, setPageDragOver] = useState<number | null>(null);

  const moveField = (fieldIdx: number, dir: -1 | 1) => {
    const page = pages[activePage];
    const targetIdx = fieldIdx + dir;
    if (targetIdx < 0 || targetIdx >= page.length) return;
    const reordered = [...page];
    [reordered[fieldIdx], reordered[targetIdx]] = [reordered[targetIdx], reordered[fieldIdx]];
    const next = pages.map((p, i) => i === activePage ? reordered : p);
    setPages(next);
  };

  if (loading && !isEditing) return <Box sx={{ display: 'flex', justifyContent: 'center', py: 10 }}><CircularProgress /></Box>;

  // ─── Edit/Create Form ────────────────────────────────────────────────────
  if (isEditing) {
    const currentPageFields = pages[activePage] || [];
    const hasAnyScored = pages.some(page => page.some(f => isChoiceType(f.type) && f.scored));
    const addScoreRange = () => setScoreRanges([...scoreRanges, { min: 0, max: 0, resultText: '' }]);
    const updateScoreRange = (i: number, patch: Partial<ScoreRange>) =>
      setScoreRanges(scoreRanges.map((r, ri) => ri === i ? { ...r, ...patch } : r));
    const removeScoreRange = (i: number) => setScoreRanges(scoreRanges.filter((_, ri) => ri !== i));
    return (
      <Box sx={{ pb: 12 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 4 }}>
          <IconButton onClick={() => setIsEditing(false)} sx={{ bgcolor: 'white', boxShadow: '0 2px 8px rgba(0,0,0,0.06)' }}><BackIcon /></IconButton>
          <Typography variant="h5" sx={{ fontWeight: 800 }}>
            {editId ? 'แก้ไขแบบสอบถาม/แบบทดสอบ' : 'สร้างแบบสอบถาม/แบบทดสอบใหม่'}
          </Typography>
        </Box>

        {saveError && <Alert severity="error" onClose={() => setSaveError(null)} sx={{ mb: 3 }}>{saveError}</Alert>}

        <Grid container spacing={3}>
          <Grid item xs={12}>
            <Paper sx={{ p: 3, borderRadius: 3, mb: 3 }}>
              <SectionLabel title="ข้อมูลทั่วไป" />
              <Grid container spacing={2}>
                <Grid item xs={12} sm={6}>
                  <TextField fullWidth label="ชื่อฟอร์ม" value={name} onChange={e => setName(e.target.value)} required />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <TextField fullWidth label="คำอธิบาย" value={description} onChange={e => setDescription(e.target.value)} />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <FormControl fullWidth>
                    <InputLabel>ประเภท</InputLabel>
                    <Select value={formKind} label="ประเภท" onChange={e => setFormKind(e.target.value)}>
                      <MenuItem value="survey">แบบสอบถาม (ไม่มีคะแนน)</MenuItem>
                      <MenuItem value="test">แบบทดสอบ (มีคะแนน · ตอบซ้ำเพื่อเทียบก่อน–หลังได้)</MenuItem>
                    </Select>
                  </FormControl>
                </Grid>
                <Grid item xs={12} sm={6}>
                  <TextField
                    fullWidth label="ลิงก์ (ไม่บังคับ)" value={slug}
                    onChange={e => setSlug(e.target.value.replace(/[^a-zA-Z0-9-_]/g, ''))}
                    helperText={`${CONSUMER_APP_URL}/survey/${slug || '(สุ่มจาก id อัตโนมัติถ้าเว้นว่าง)'}`}
                  />
                </Grid>
              </Grid>
              <Paper variant="outlined" sx={{ p: 2, borderRadius: 2.5, mt: 2 }}>
                <FormControlLabel
                  control={<Switch checked={collectsPayment} onChange={e => setCollectsPayment(e.target.checked)} />}
                  label={<Typography sx={{ fontWeight: 800 }}>เก็บเงินจากแบบฟอร์มนี้</Typography>}
                />
                {collectsPayment && (
                  <Box sx={{ mt: 1.5 }}>
                    <TextField
                      size="small" type="number" label="ค่าสมัครพื้นฐาน" value={basePrice}
                      onChange={e => setBasePrice(e.target.value)}
                      InputProps={{ endAdornment: <InputAdornment position="end">฿</InputAdornment> }}
                      helperText="เก็บทุกใบสมัคร ก่อนบวกสิ่งที่เลือกในฟอร์ม · ใส่ 0 ถ้าเงินมาจากตัวเลือกล้วน ๆ"
                      sx={{ maxWidth: 300 }}
                    />

                    <Typography variant="caption" sx={{ fontWeight: 800, display: 'block', mt: 2.5, mb: 1 }}>
                      QR พร้อมเพย์ (ไม่บังคับ) — สแกนจ่ายได้เลย ไม่ต้องพิมพ์เลขบัญชี
                    </Typography>
                    <Stack direction="row" spacing={2} alignItems="flex-start" sx={{ mb: 1 }}>
                      {paymentAccount.qrImageUrl ? (
                        <Box
                          component="img"
                          src={paymentAccount.qrImageUrl.startsWith('/api/v1/files/')
                            ? `${API_URL}${paymentAccount.qrImageUrl}`
                            : paymentAccount.qrImageUrl}
                          alt="QR พร้อมเพย์ที่อัปโหลดไว้"
                          sx={{ width: 120, height: 120, objectFit: 'contain', border: '1px solid #e2e8f0', borderRadius: 2, bgcolor: '#fff' }}
                        />
                      ) : (
                        <Box sx={{
                          width: 120, height: 120, border: '2px dashed #cbd5e1', borderRadius: 2,
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                          color: 'text.disabled', fontSize: 12, fontWeight: 700, textAlign: 'center', px: 1,
                        }}>
                          ยังไม่มี QR
                        </Box>
                      )}
                      <Stack spacing={1}>
                        <Button component="label" size="small" variant="outlined" disabled={qrUploading} sx={{ fontWeight: 700 }}>
                          {qrUploading ? 'กำลังอัปโหลด…' : (paymentAccount.qrImageUrl ? 'เปลี่ยนรูป QR' : 'อัปโหลดรูป QR')}
                          <input
                            hidden type="file" accept="image/*"
                            onChange={async e => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (!file) return;
                              setQrUploading(true);
                              try {
                                const url = await uploadImage(file);
                                setPaymentAccount(prev => ({ ...prev, qrImageUrl: url }));
                              } catch (err: any) {
                                // Same banner the save failures use, so an
                                // upload that fails is not the one thing on
                                // this screen that fails in silence.
                                setSaveError(err?.response?.data?.message || 'อัปโหลดรูป QR ไม่สำเร็จ');
                              } finally {
                                setQrUploading(false);
                              }
                            }}
                          />
                        </Button>
                        {paymentAccount.qrImageUrl && (
                          <Button
                            size="small" color="error"
                            onClick={() => setPaymentAccount(prev => { const next = { ...prev }; delete next.qrImageUrl; return next; })}
                            sx={{ fontWeight: 700 }}
                          >
                            เอารูปออก
                          </Button>
                        )}
                        <Typography variant="caption" color="text.secondary" sx={{ maxWidth: 260, display: 'block' }}>
                          บันทึกรูป QR จากแอปธนาคารแล้วอัปโหลดที่นี่ · ควรใส่เลขบัญชีด้านล่างไว้ด้วย เผื่อคนที่สแกนไม่ได้
                        </Typography>
                      </Stack>
                    </Stack>

                    <Typography variant="caption" sx={{ fontWeight: 800, display: 'block', mt: 2.5, mb: 1 }}>
                      บัญชีรับโอน — แสดงให้ผู้สมัครเห็นหลังกดส่ง
                    </Typography>
                    <Grid container spacing={1.5}>
                      {([
                        ['bankName', 'ธนาคาร', 'เช่น กสิกรไทย'],
                        ['accountName', 'ชื่อบัญชี', 'ชื่อตามหน้าสมุดบัญชี'],
                        ['accountNo', 'เลขบัญชี', 'xxx-x-xxxxx-x'],
                        ['promptPay', 'พร้อมเพย์ (ไม่บังคับ)', 'เบอร์โทรหรือเลขประจำตัว'],
                      ] as [string, string, string][]).map(([key, label, placeholder]) => (
                        <Grid item xs={12} sm={6} key={key}>
                          <TextField
                            size="small" fullWidth label={label} placeholder={placeholder}
                            value={paymentAccount[key] ?? ''}
                            onChange={e => setPaymentAccount(prev => ({ ...prev, [key]: e.target.value }))}
                          />
                        </Grid>
                      ))}
                      <Grid item xs={12}>
                        <TextField
                          size="small" fullWidth label="ข้อความเพิ่มเติม (ไม่บังคับ)"
                          placeholder="เช่น โอนแล้วแนบสลิปได้ที่หน้านี้เลย"
                          value={paymentAccount.note ?? ''}
                          onChange={e => setPaymentAccount(prev => ({ ...prev, note: e.target.value }))}
                        />
                      </Grid>
                    </Grid>

                    {/* The account number is the one thing on this screen that
                        a mistake in cannot be undone by editing later: the
                        money is already gone to somewhere else. */}
                    {!pages.some(page => page.some(f => f.type === 'email')) && (
                      <Alert severity="warning" sx={{ mt: 2, borderRadius: 2 }}>
                        ฟอร์มนี้ยังไม่มีช่องชนิด "อีเมล" — ผู้สมัครจะไม่ได้รับอีเมลยืนยันหลังแนบสลิป
                        เพิ่มช่องชนิดอีเมลลงในฟอร์มเพื่อให้ระบบรู้ว่าจะส่งไปที่ไหน
                      </Alert>
                    )}
                    {!String(paymentAccount.accountNo || '').trim() && !String(paymentAccount.promptPay || '').trim() && !String(paymentAccount.qrImageUrl || '').trim() && (
                      <Alert severity="warning" sx={{ mt: 2, borderRadius: 2 }}>
                        ยังไม่ได้ใส่เลขบัญชีหรือพร้อมเพย์ — ผู้สมัครจะเห็นยอดที่ต้องโอนแต่ไม่รู้ว่าโอนไปที่ไหน
                      </Alert>
                    )}
                  </Box>
                )}
              </Paper>

              <Stack direction="row" useFlexGap flexWrap="wrap" gap={3} alignItems="center" sx={{ mt: 2 }}>
                <FormControlLabel
                  control={<Switch checked={isActive} onChange={e => setIsActive(e.target.checked)} />}
                  label="เปิดใช้งาน"
                />
                <FormControl size="small" sx={{ minWidth: 260 }}>
                  <InputLabel>สลับลำดับข้อ</InputLabel>
                  <Select value={shuffleMode} label="สลับลำดับข้อ" onChange={e => setShuffleMode(e.target.value)}>
                    <MenuItem value="none">ไม่สลับ</MenuItem>
                    <MenuItem value="within_section">สลับภายใน Section</MenuItem>
                    <MenuItem value="sections">สลับลำดับ Section</MenuItem>
                    <MenuItem value="all">สลับทั้งชุด (ข้ามหัวข้อ)</MenuItem>
                      <MenuItem value="pages">สลับทั้งหน้า (สำหรับหน้าละข้อ)</MenuItem>
                  </Select>
                </FormControl>
                <FormControlLabel
                  control={<Switch checked={shuffleOptions} onChange={e => setShuffleOptions(e.target.checked)} />}
                  label="สลับลำดับตัวเลือก"
                />
              </Stack>
              {(shuffleMode !== 'none' || shuffleOptions) && (
                <Alert severity={shuffleMode === 'all' ? 'warning' : 'info'} sx={{ mt: 2 }}>
                  สุ่มลำดับใหม่ทุกครั้งที่เปิดฟอร์ม เพื่อไม่ให้จำตำแหน่งคำตอบได้ตอนทำรอบสอง ·
                  คะแนนไม่เพี้ยน เพราะระบบตรวจจากข้อความตัวเลือก ไม่ใช่ลำดับ{shuffleMode === 'pages' ? '' : ' · ไม่สลับข้ามหน้า'}
                  {shuffleMode === 'within_section' && ' · หัวข้อและรูปภาพอยู่ที่เดิม สลับเฉพาะข้อที่อยู่ใต้หัวข้อเดียวกัน'}
                  {shuffleMode === 'sections' && ' · แต่ละ Section ย้ายไปทั้งก้อนพร้อมหัวข้อ ข้อข้างในเรียงเดิม'}
                  {shuffleMode === 'all' && ' · โหมดนี้ย้ายข้อข้ามหัวข้อได้ เหมาะกับฟอร์มที่ไม่มี Section — ถ้าฟอร์มนี้มีหัวข้อแบ่งเรื่อง ข้อจะไปโผล่ใต้หัวข้อผิดเรื่อง'}
                  {shuffleMode === 'pages' && ' · สลับลำดับหน้าทั้งหน้า เนื้อหาในแต่ละหน้าเรียงเดิม — ใช้กับฟอร์มที่แยกหน้าละข้อ ซึ่งโหมดอื่นจะไม่สลับอะไรเลย'}
                </Alert>
              )}
            </Paper>

            <Paper sx={{ p: 3, borderRadius: 3, mb: 3 }}>
              <SectionLabel title="หน้าและฟิลด์" />

              <Tabs
                value={activePage}
                onChange={(_, v) => setActivePage(v)}
                variant="scrollable"
                scrollButtons="auto"
                sx={{ mb: 2, borderBottom: '1px solid #eee' }}
              >
                {pages.map((_, i) => (
                  <Tab
                    key={i}
                    label={`หน้า ${i + 1}`}
                    draggable
                    onDragStart={e => {
                      setPageDragFrom(i);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', String(i)); // Firefox needs a payload
                    }}
                    onDragEnd={() => { setPageDragFrom(null); setPageDragOver(null); }}
                    onDragOver={e => { if (pageDragFrom !== null) { e.preventDefault(); setPageDragOver(i); } }}
                    onDragLeave={() => setPageDragOver(prev => (prev === i ? null : prev))}
                    onDrop={e => {
                      e.preventDefault();
                      if (pageDragFrom !== null) reorderPage(pageDragFrom, i);
                      setPageDragFrom(null);
                      setPageDragOver(null);
                    }}
                    sx={{
                      fontWeight: 700, textTransform: 'none', cursor: 'grab',
                      '&:active': { cursor: 'grabbing' },
                      opacity: pageDragFrom === i ? 0.4 : 1,
                      borderLeft: pageDragOver === i && pageDragFrom !== null && pageDragFrom > i ? '3px solid' : undefined,
                      borderRight: pageDragOver === i && pageDragFrom !== null && pageDragFrom < i ? '3px solid' : undefined,
                      borderLeftColor: 'primary.main',
                      borderRightColor: 'primary.main',
                    }}
                  />
                ))}
              </Tabs>

              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }} flexWrap="wrap" gap={1}>
                <Button size="small" startIcon={<AddIcon />} onClick={addPage}>เพิ่มหน้า</Button>
                {pages.length > 1 && (
                  <Typography variant="caption" color="text.secondary">ลากแท็บหน้าเพื่อสลับลำดับได้</Typography>
                )}
                {/* Only offered for the mode it affects — on any other mode a
                    pinned page would be a switch that quietly does nothing. */}
                {shuffleMode === 'pages' && (
                  <FormControlLabel
                    control={<Switch size="small" checked={!!pinnedPages[activePage]} onChange={() => togglePagePinned(activePage)} />}
                    label={<Typography variant="caption" sx={{ fontWeight: 700 }}>ไม่สลับหน้านี้ (ตรึงไว้ที่เดิม)</Typography>}
                  />
                )}
                {pages.length > 1 && (
                  <Button size="small" color="error" onClick={() => removePage(activePage)}>ลบหน้านี้</Button>
                )}
              </Stack>

              <Stack spacing={2}>
                {currentPageFields.length === 0 && (
                  <Typography variant="body2" color="text.disabled" sx={{ py: 2, textAlign: 'center' }}>
                    ยังไม่มีฟิลด์ในหน้านี้ — เลือกเพิ่มฟิลด์ด้านล่าง
                  </Typography>
                )}
                {currentPageFields.map((field, idx) => (
                  <Paper
                    key={field.fieldKey}
                    variant="outlined"
                    onDragOver={e => { if (dragFrom !== null) { e.preventDefault(); setDragOver(idx); } }}
                    onDragLeave={() => setDragOver(prev => (prev === idx ? null : prev))}
                    onDrop={e => {
                      e.preventDefault();
                      if (dragFrom !== null) reorderField(dragFrom, idx);
                      setDragFrom(null);
                      setDragOver(null);
                    }}
                    sx={{
                      p: 2, borderRadius: 2,
                      opacity: dragFrom === idx ? 0.4 : 1,
                      borderTop: dragOver === idx && dragFrom !== null && dragFrom > idx ? '3px solid' : undefined,
                      borderBottom: dragOver === idx && dragFrom !== null && dragFrom < idx ? '3px solid' : undefined,
                      borderTopColor: 'primary.main',
                      borderBottomColor: 'primary.main',
                      transition: 'opacity .15s',
                    }}
                  >
                    <Stack direction="row" spacing={1.5} alignItems="flex-start">
                      {/* Only the handle is draggable, not the card — making the
                          card itself draggable would turn selecting text in any
                          field inside it into a drag instead. */}
                      <Tooltip title="ลากเพื่อจัดลำดับ">
                        <Box
                          draggable
                          onDragStart={e => {
                            setDragFrom(idx);
                            e.dataTransfer.effectAllowed = 'move';
                            e.dataTransfer.setData('text/plain', String(idx));
                          }}
                          onDragEnd={() => { setDragFrom(null); setDragOver(null); }}
                          sx={{
                            mt: 1.25, color: 'text.disabled', cursor: 'grab',
                            '&:active': { cursor: 'grabbing' },
                            display: 'flex', touchAction: 'none',
                          }}
                        >
                          <DragIcon fontSize="small" />
                        </Box>
                      </Tooltip>
                      <Box sx={{ mt: 1.5, color: 'text.secondary' }}>{metaFor(field.type).icon}</Box>
                      <Stack spacing={1.5} sx={{ flex: 1 }}>
                        <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap">
                          <FormControl size="small" sx={{ minWidth: 220 }}>
                            <InputLabel>ชนิดฟิลด์</InputLabel>
                            <Select
                              label="ชนิดฟิลด์"
                              value={field.type}
                              onChange={e => changeFieldType(idx, e.target.value as FieldType)}
                            >
                              {(ADDABLE_FIELD_TYPES.includes(field.type)
                                ? ADDABLE_FIELD_TYPES
                                : [field.type, ...ADDABLE_FIELD_TYPES]
                              ).map(t => (
                                <MenuItem key={t} value={t}>
                                  <Stack direction="row" spacing={1} alignItems="center">
                                    {metaFor(t).icon}
                                    <span>{metaFor(t).label}</span>
                                  </Stack>
                                </MenuItem>
                              ))}
                            </Select>
                          </FormControl>
                          {field.type !== 'heading' && field.type !== 'paragraph' && field.type !== 'image' && (
                            <FormControlLabel
                              control={<Switch size="small" checked={field.required} onChange={e => updateField(idx, { required: e.target.checked })} />}
                              label={<Typography variant="caption">จำเป็นต้องกรอก</Typography>}
                            />
                          )}
                          {isChoiceType(field.type) && (
                            <FormControlLabel
                              control={<Switch size="small" checked={!!field.scored} onChange={e => updateField(idx, { scored: e.target.checked })} />}
                              label={<Typography variant="caption">ให้คะแนน</Typography>}
                            />
                          )}
                          {field.type === 'participant_list' && (
                            <Box sx={{ width: '100%' }}>
                              <ParticipantPricingEditor
                                config={field.rawConfig || {}}
                                onChange={(next) => updateField(idx, { rawConfig: { ...(field.rawConfig || {}), ...next } })}
                              />
                            </Box>
                          )}
                          {field.type === 'identity' && (
                            <FormControlLabel
                              control={<Switch size="small" checked={!!field.phoneRequired} onChange={e => updateField(idx, { phoneRequired: e.target.checked })} />}
                              label={<Typography variant="caption">บังคับกรอกเบอร์โทร</Typography>}
                            />
                          )}
                          {field.type === 'radio' && (
                            <FormControlLabel
                              control={
                                <Switch
                                  size="small"
                                  checked={field.display === 'scale'}
                                  // Turning it on turns on scoring too: a scale
                                  // with no points behind it produces no average,
                                  // which is the only thing anyone reads a rating
                                  // form's results for.
                                  onChange={e => updateField(idx, e.target.checked
                                    ? { display: 'scale', scored: true }
                                    : { display: undefined })}
                                />
                              }
                              label={<Typography variant="caption">แสดงเป็นสเกลแถวเดียว</Typography>}
                            />
                          )}
                        </Stack>
                        {field.labelHtml === undefined ? (
                          <TextField
                            fullWidth size="small"
                            label={field.type === 'image' ? 'คำอธิบายรูป (ไม่บังคับ)' : field.type === 'paragraph' ? 'เนื้อหา (ขึ้นบรรทัดใหม่ได้)' : 'ข้อความ/คำถาม'}
                            value={field.label}
                            onChange={e => updateField(idx, { label: e.target.value })}
                            multiline={field.type === 'paragraph'}
                            minRows={field.type === 'paragraph' ? 6 : undefined}
                            helperText={field.type === 'paragraph' ? 'ผู้ทำแบบทดสอบจะเห็นข้อความนี้ตามที่พิมพ์ รวมถึงการเว้นบรรทัด' : undefined}
                          />
                        ) : (
                          <Box>
                            <Typography variant="caption" sx={{ fontWeight: 700, color: 'text.secondary' }}>
                              ข้อความ/คำถาม (จัดรูปแบบได้)
                            </Typography>
                            <RichTextEditor
                              value={field.labelHtml}
                              onChange={html => updateField(idx, { labelHtml: html, label: stripHtml(html) })}
                              uploadFolder="surveys"
                            />
                          </Box>
                        )}
                        <FormControlLabel
                          control={
                            <Switch
                              size="small"
                              checked={field.labelHtml !== undefined}
                              onChange={e => updateField(idx, e.target.checked
                                // Seeded from whatever plain text is already
                                // there, so turning this on never blanks the
                                // question someone just typed.
                                ? { labelHtml: field.label ? `<p>${field.label}</p>` : '' }
                                : { labelHtml: undefined })}
                            />
                          }
                          label={<Typography variant="caption">จัดรูปแบบข้อความ (สี / ตัวหนา)</Typography>}
                        />
                        {field.type === 'image' && (
                          <ImageUploadField label="รูป" url={field.imageUrl} onChange={imageUrl => updateField(idx, { imageUrl })} />
                        )}
                        {field.type === 'consent' && (() => {
                          const picked = consentDocs.find(d => d.doc_key === field.consentDocKey);
                          return (
                            <Box sx={{ width: '100%' }}>
                              <FormControl size="small" fullWidth>
                                <InputLabel>เอกสารที่ให้ยินยอม</InputLabel>
                                <Select
                                  value={consentDocs.some(d => d.doc_key === field.consentDocKey) ? field.consentDocKey : ''}
                                  label="เอกสารที่ให้ยินยอม"
                                  onChange={e => {
                                    const doc = consentDocs.find(d => d.doc_key === e.target.value);
                                    updateField(idx, {
                                      consentDocKey: e.target.value as string,
                                      // The document already says whether it is
                                      // refusable; carrying that over means the
                                      // rule lives in one place rather than
                                      // being re-decided per form.
                                      ...(doc ? { label: doc.title, required: doc.is_required_default !== 0 } : {}),
                                    });
                                  }}
                                >
                                  {consentDocs.length === 0 && <MenuItem value=""><em>ยังไม่มีเอกสาร — สร้างที่เมนู "เอกสารความยินยอม (PDPA)"</em></MenuItem>}
                                  {consentDocs.map(d => (
                                    <MenuItem key={d.doc_key} value={d.doc_key}>
                                      {d.title} (ฉบับที่ {d.version})
                                    </MenuItem>
                                  ))}
                                </Select>
                              </FormControl>
                              {picked && (
                                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
                                  ข้อความข้างช่องติ๊ก: "{picked.summary}" — ผู้ตอบเปิดอ่านฉบับเต็มได้ และระบบจะบันทึกว่ายินยอมกับฉบับที่ {picked.version}
                                </Typography>
                              )}
                            </Box>
                          );
                        })()}
                        {field.type === 'radio' && field.display === 'scale' && (
                          <Stack spacing={1.5} sx={{ p: 1.5, borderRadius: 2, bgcolor: '#faf9ff', border: '1px solid #ece8fa' }}>
                            <Typography variant="caption" sx={{ fontWeight: 700, color: 'text.secondary' }}>
                              สเกลนี้ใช้ตัวเลือกด้านล่างเป็นช่องให้กด เรียงจากซ้ายไปขวาตามลำดับที่กรอกไว้
                            </Typography>
                            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                              {SCALE_PRESETS.map(p => (
                                <Button
                                  key={p.name} size="small" variant="outlined"
                                  onClick={() => updateField(idx, {
                                    options: p.options.map(o => ({ ...o })),
                                    scored: true,
                                    scaleLowLabel: p.low,
                                    scaleHighLabel: p.high,
                                  })}
                                >{p.name}</Button>
                              ))}
                            </Stack>
                            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                              <TextField
                                size="small" label="ป้ายฝั่งซ้าย (ไม่บังคับ)" sx={{ flex: 1 }}
                                value={field.scaleLowLabel || ''}
                                onChange={e => updateField(idx, { scaleLowLabel: e.target.value })}
                              />
                              <TextField
                                size="small" label="ป้ายฝั่งขวา (ไม่บังคับ)" sx={{ flex: 1 }}
                                value={field.scaleHighLabel || ''}
                                onChange={e => updateField(idx, { scaleHighLabel: e.target.value })}
                              />
                            </Stack>
                            {/* Says what will actually happen on the phone rather
                                than assuming the row always fits: long options
                                fall back to the stacked list on their own. */}
                            {fitsScaleRow(field.options) ? (
                              <Alert severity="success" sx={{ py: 0.25 }}>
                                <Typography variant="caption">
                                  จะแสดงเป็นแถวเดียว {(field.options || []).length} ช่อง — กดได้สะดวกบนมือถือ
                                </Typography>
                              </Alert>
                            ) : (
                              <Alert severity="warning" sx={{ py: 0.25 }}>
                                <Typography variant="caption">
                                  ตัวเลือกยาวหรือมากเกินไป (เกิน {SCALE_MAX_OPTIONS} ช่อง หรือข้อความเกิน {SCALE_MAX_LABEL} ตัวอักษร)
                                  จะแสดงเป็นรายการแนวตั้งแบบเดิมเพื่อให้ยังอ่านออกบนมือถือ
                                </Typography>
                              </Alert>
                            )}
                          </Stack>
                        )}
                        {isChoiceType(field.type) && (
                          <Stack spacing={1}>
                            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                              ลากไอคอนจุดด้านซ้ายเพื่อจัดลำดับตัวเลือก · เปิด "มีช่องให้กรอก" ที่ตัวเลือกไหน
                              ผู้ตอบที่เลือกข้อนั้นจะได้ช่องพิมพ์เปิดขึ้นในตัวเลือกนั้นเลย
                            </Typography>
                            {(field.options || []).map((opt, oIdx) => (
                              <Stack
                                key={oIdx} direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap
                                onDragOver={e => e.preventDefault()}
                                onDrop={e => {
                                  e.preventDefault();
                                  if (dragOption && dragOption.field === idx && dragOption.opt !== oIdx) {
                                    const next = [...(field.options || [])];
                                    const [moved] = next.splice(dragOption.opt, 1);
                                    next.splice(oIdx, 0, moved);
                                    updateField(idx, { options: next });
                                  }
                                  setDragOption(null);
                                }}
                                sx={{
                                  transition: 'opacity 0.15s',
                                  opacity: dragOption?.field === idx && dragOption?.opt === oIdx ? 0.35 : 1,
                                  // An option that opens a text box is worth seeing at a
                                  // glance rather than by reading which switch is on.
                                  ...(opt.allowText
                                    ? { bgcolor: '#f6f3ff', borderRadius: 1.5, px: 0.75, mx: -0.75, py: 0.5 }
                                    : {}),
                                }}
                              >
                                {/* Only the handle is draggable. Making the whole row
                                    draggable swallows text selection inside its own
                                    inputs, which makes the labels awkward to edit. */}
                                <Box
                                  draggable
                                  onDragStart={() => setDragOption({ field: idx, opt: oIdx })}
                                  onDragEnd={() => setDragOption(null)}
                                  sx={{
                                    display: 'flex', alignItems: 'center', color: 'text.disabled',
                                    cursor: 'grab', '&:active': { cursor: 'grabbing' },
                                  }}
                                >
                                  <DragIcon fontSize="small" />
                                </Box>
                                <TextField
                                  size="small" label="ตัวเลือก" sx={{ flex: 1 }}
                                  value={opt.label}
                                  onChange={e => updateField(idx, {
                                    options: (field.options || []).map((o, i) => i === oIdx ? { ...o, label: e.target.value } : o),
                                  })}
                                />
                                {field.scored && (
                                  <TextField
                                    size="small" type="number" label="คะแนน" sx={{ width: 110 }}
                                    value={opt.points}
                                    onChange={e => updateField(idx, {
                                      options: (field.options || []).map((o, i) => i === oIdx ? { ...o, points: parseInt(e.target.value) || 0 } : o),
                                    })}
                                  />
                                )}
                                <OptionColorPicker
                                  value={opt.color}
                                  onChange={color => updateField(idx, {
                                    options: (field.options || []).map((o, i) => i === oIdx ? { ...o, color } : o),
                                  })}
                                />
                                {field.type !== 'select' && (
                                  <Tooltip title="ผู้ตอบที่เลือกตัวเลือกนี้จะได้ช่องพิมพ์ข้อความเปิดขึ้นในตัวเลือกนี้ — ใช้กับ &quot;อื่น ๆ ระบุ ......&quot;">
                                    <FormControlLabel
                                      sx={{ mr: 0 }}
                                      control={
                                        <Switch
                                          size="small"
                                          checked={!!opt.allowText}
                                          onChange={e => updateField(idx, {
                                            options: (field.options || []).map((o, i) => i === oIdx ? { ...o, allowText: e.target.checked || undefined } : o),
                                          })}
                                        />
                                      }
                                      label={
                                        <Typography variant="caption" sx={{ fontWeight: opt.allowText ? 700 : 400 }}>
                                          มีช่องให้กรอก
                                        </Typography>
                                      }
                                    />
                                  </Tooltip>
                                )}
                                <IconButton
                                  size="small" color="error"
                                  onClick={() => updateField(idx, { options: (field.options || []).filter((_, i) => i !== oIdx) })}
                                >
                                  <DeleteIcon fontSize="small" />
                                </IconButton>
                              </Stack>
                            ))}
                            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ alignSelf: 'flex-start' }}>
                              <Button
                                size="small" startIcon={<AddIcon />}
                                onClick={() => updateField(idx, {
                                  options: [...(field.options || []), { label: `ตัวเลือก ${(field.options?.length || 0) + 1}`, points: 0 }],
                                })}
                              >
                                เพิ่มตัวเลือก
                              </Button>
                              {/* The "อื่น ๆ ระบุ ......" line every paper form ends a
                                  list with, in one click and already switched on. Hidden
                                  once the field has one, since a second free-text option
                                  would share the same answer key as the first. */}
                              {field.type !== 'select' && !(field.options || []).some(o => o.allowText) && (
                                <Button
                                  size="small" startIcon={<AddIcon />} color="secondary"
                                  onClick={() => updateField(idx, {
                                    options: [...(field.options || []), { label: 'อื่น ๆ', points: 0, allowText: true }],
                                  })}
                                >
                                  เพิ่ม "อื่น ๆ" พร้อมช่องให้กรอก
                                </Button>
                              )}
                            </Stack>
                          </Stack>
                        )}
                      </Stack>
                      <Stack spacing={0.5}>
                        <IconButton size="small" disabled={idx === 0} onClick={() => moveField(idx, -1)}><UpIcon fontSize="small" /></IconButton>
                        <IconButton size="small" disabled={idx === currentPageFields.length - 1} onClick={() => moveField(idx, 1)}><DownIcon fontSize="small" /></IconButton>
                        {/* Only worth offering when there is somewhere else to
                            go — on a single-page form it would open an empty
                            menu. */}
                        {pages.length > 1 && (
                          <IconButton
                            size="small"
                            title="ย้ายไปหน้าอื่น"
                            onClick={e => setMovePageMenu({ anchor: e.currentTarget, fieldIdx: idx })}
                          >
                            <MovePageIcon fontSize="small" />
                          </IconButton>
                        )}
                        <IconButton size="small" color="error" onClick={() => removeField(idx)}><DeleteIcon fontSize="small" /></IconButton>
                      </Stack>
                    </Stack>
                  </Paper>
                ))}
              </Stack>

              <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, display: 'block', mt: 3, mb: 1 }}>
                เพิ่มฟิลด์ในหน้านี้
              </Typography>
              <Stack direction="row" flexWrap="wrap" gap={1}>
                {ADDABLE_FIELD_TYPES.map(type => (
                  <Button
                    key={type}
                    size="small"
                    variant="outlined"
                    startIcon={metaFor(type).icon}
                    onClick={() => addField(type)}
                    sx={{ textTransform: 'none', fontWeight: 700 }}
                  >
                    {metaFor(type).label}
                  </Button>
                ))}
              </Stack>
            </Paper>

            {hasAnyScored && (
              <Paper sx={{ p: 3, borderRadius: 3, mb: 3 }}>
                <SectionLabel title="เกณฑ์ผลการประเมิน" />
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 2 }}>
                  แสดงข้อความ (และรูป) ให้ผู้ตอบเห็นหลังส่งคำตอบ ตามช่วงคะแนนรวมที่ได้
                </Typography>
                <Stack spacing={2}>
                  {scoreRanges.map((range, i) => (
                    <Paper key={i} variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
                      <Stack spacing={1.5}>
                        <Stack direction="row" spacing={1.5}>
                          <TextField
                            size="small" type="number" label="คะแนนต่ำสุด" sx={{ width: 130 }}
                            value={range.min} onChange={e => updateScoreRange(i, { min: parseInt(e.target.value) || 0 })}
                          />
                          <TextField
                            size="small" type="number" label="คะแนนสูงสุด" sx={{ width: 130 }}
                            value={range.max} onChange={e => updateScoreRange(i, { max: parseInt(e.target.value) || 0 })}
                          />
                          <IconButton size="small" color="error" sx={{ ml: 'auto' }} onClick={() => removeScoreRange(i)}>
                            <DeleteIcon fontSize="small" />
                          </IconButton>
                        </Stack>
                        {range.resultTextHtml === undefined ? (
                          <TextField
                            fullWidth size="small" multiline minRows={2} label="ข้อความผลการประเมิน"
                            value={range.resultText} onChange={e => updateScoreRange(i, { resultText: e.target.value })}
                          />
                        ) : (
                          <Box>
                            <Typography variant="caption" sx={{ fontWeight: 700, color: 'text.secondary' }}>
                              ข้อความผลการประเมิน (จัดรูปแบบได้)
                            </Typography>
                            <RichTextEditor
                              value={range.resultTextHtml}
                              onChange={html => updateScoreRange(i, { resultTextHtml: html, resultText: stripHtml(html) })}
                              uploadFolder="surveys"
                            />
                          </Box>
                        )}
                        <FormControlLabel
                          control={
                            <Switch
                              size="small"
                              checked={range.resultTextHtml !== undefined}
                              onChange={e => updateScoreRange(i, e.target.checked
                                ? { resultTextHtml: range.resultText ? `<p>${range.resultText}</p>` : '' }
                                : { resultTextHtml: undefined })}
                            />
                          }
                          label={<Typography variant="caption">จัดรูปแบบข้อความ (สี / ตัวหนา)</Typography>}
                        />
                        <ImageUploadField label="รูป" url={range.imageUrl} onChange={imageUrl => updateScoreRange(i, { imageUrl })} />
                      </Stack>
                    </Paper>
                  ))}
                  <Button size="small" startIcon={<AddIcon />} sx={{ alignSelf: 'flex-start' }} onClick={addScoreRange}>
                    เพิ่มช่วงคะแนน
                  </Button>
                </Stack>
              </Paper>
            )}

            <Button
              variant="contained" size="large" startIcon={saving ? <CircularProgress size={18} color="inherit" /> : <SaveIcon />}
              disabled={saving} onClick={handleSave}
            >
              บันทึกฟอร์ม
            </Button>
          </Grid>
        </Grid>

      {/* One menu for the whole list rather than one per field — the pages
          it offers are the same either way, and mounting a Menu inside every
          field card is a lot of hidden markup for a rarely used action. */}
      <Menu
        anchorEl={movePageMenu?.anchor}
        open={!!movePageMenu}
        onClose={() => setMovePageMenu(null)}
      >
        {pages.map((page, i) => (
          i === activePage ? null : (
            <MenuItem key={i} onClick={() => movePageMenu && moveFieldToPage(movePageMenu.fieldIdx, i)}>
              ย้ายไปหน้า {i + 1} ({page.length} ฟิลด์)
            </MenuItem>
          )
        ))}
      </Menu>

      </Box>
    );
  }

  // ─── List View ───────────────────────────────────────────────────────────
  // Forms and sessions share this screen: a session is just a bundle of these
  // forms, and splitting them across two menu entries made staff hop back and
  // forth to build one thing. Session editing hides the tabs the same way form
  // editing does, so an editor is never framed by navigation it can't use.
  return (
    <Box>
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 3 }}>
        <Typography variant="h5" sx={{ fontWeight: 800 }}>แบบสอบถาม / แบบทดสอบ</Typography>
        {topTab === 0 && <Button variant="contained" startIcon={<AddIcon />} onClick={startCreate}>สร้างฟอร์มใหม่</Button>}
      </Stack>

      {!sessionEditing && (
        <Tabs value={topTab} onChange={(_, v) => setTopTab(v)} sx={{ mb: 3, borderBottom: '1px solid #eef0f3' }}>
          <Tab label="แบบฟอร์ม" sx={{ fontWeight: 700 }} />
          <Tab label="ชุดแบบฟอร์ม (Session)" sx={{ fontWeight: 700 }} />
          <Tab label="เปรียบเทียบ Session" sx={{ fontWeight: 700 }} />
        </Tabs>
      )}

      {topTab === 1 && <SessionManagement view="list" onEditingChange={setSessionEditing} />}
      {topTab === 2 && <SessionManagement view="compare" onEditingChange={setSessionEditing} />}

      {topTab === 0 && (
      <TableContainer component={Paper} sx={{ borderRadius: 3 }}>
        <Table>
          <TableHead>
            <TableRow>
              <TableCell sx={{ fontWeight: 700 }}>ชื่อฟอร์ม</TableCell>
              <TableCell sx={{ fontWeight: 700 }}>ประเภท</TableCell>
              <TableCell sx={{ fontWeight: 700 }}>เฉลย</TableCell>
              <TableCell sx={{ fontWeight: 700 }}>สถานะ</TableCell>
              <TableCell sx={{ fontWeight: 700 }} align="right">ผู้ตอบ</TableCell>
              <TableCell sx={{ fontWeight: 700 }} align="right">จัดการ</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {forms.length === 0 && (
              <TableRow><TableCell colSpan={6} align="center">
                <Typography variant="body2" color="text.disabled" sx={{ py: 4 }}>ยังไม่มีแบบสอบถาม/แบบทดสอบ</Typography>
              </TableCell></TableRow>
            )}
            {forms.map(form => (
              <TableRow key={form.id} hover>
                <TableCell sx={{ fontWeight: 700 }}>{form.name}</TableCell>
                <TableCell>
                  <Chip label={FORM_KIND_META[form.form_kind]?.label ?? form.form_kind} color={FORM_KIND_META[form.form_kind]?.color ?? 'default'} size="small" />
                </TableCell>
                <TableCell>
                  <Chip label={form.has_answer_key ? 'มีเฉลย' : 'ไม่มีเฉลย'} size="small" variant={form.has_answer_key ? 'filled' : 'outlined'} />
                </TableCell>
                <TableCell>
                  <Chip label={form.is_active ? 'ใช้งานอยู่' : 'ปิดใช้งาน'} color={form.is_active ? 'success' : 'default'} size="small" />
                </TableCell>
                {/* Counts a KPI can actually be read off: people, not rows.
                    A Pre/Post test counts one person twice in raw rows, and
                    trial runs used to be mixed in too — both made the old
                    single number read higher than the truth. The server now
                    excludes trials and sends people (attempt_no=1 rows) and
                    done-both (attempt_no=2 rows) separately. */}
                <TableCell align="right">
                  <Typography variant="body2" sx={{ fontWeight: 700 }}>
                    {(form as any).respondent_count ?? form.response_count} คน
                  </Typography>
                  {!!form.has_answer_key && (
                    <Typography variant="caption" sx={{ color: ((form as any).completed_both ?? 0) > 0 ? 'success.main' : 'text.secondary', fontWeight: 700, display: 'block' }}>
                      ครบ Pre+Post {(form as any).completed_both ?? 0} คน
                    </Typography>
                  )}
                  <Typography variant="caption" sx={{ color: 'text.disabled', fontWeight: 600, display: 'block' }}>
                    {form.response_count} ครั้ง
                  </Typography>
                </TableCell>
                <TableCell align="right">
                  <IconButton size="small" onClick={() => copyLink(form)} title="คัดลอกลิงก์"><LinkIcon fontSize="small" /></IconButton>
                  <IconButton size="small" color="warning" onClick={() => openTestRun(form)} title="ทดลองทำแบบทดสอบ (ผลเก็บแยก ไม่นับรวม)"><TestRunIcon fontSize="small" /></IconButton>
                  <IconButton size="small" onClick={() => navigate(`/crm/surveys/${form.id}/responses`)} title="ดูคำตอบ"><ResponsesIcon fontSize="small" /></IconButton>
                  <IconButton size="small" onClick={() => downloadPaperTemplate(form)} title="ดาวน์โหลดเทมเพลตกรอกคำตอบจากกระดาษ (Excel)"><PaperTemplateIcon fontSize="small" /></IconButton>
                  <IconButton size="small" disabled={importBusy} onClick={() => startPaperImport(form)} title="นำเข้าคำตอบที่เก็บจากกระดาษ (ไฟล์เทมเพลตที่กรอกแล้ว)"><PaperImportIcon fontSize="small" /></IconButton>
                  {/* Only on the forms that charge: an icon that opens an
                      empty payments table on an ordinary survey is a question
                      staff would have to answer for themselves every time. */}
                  {!!(form as any).collects_payment && (
                    <IconButton size="small" onClick={() => navigate(`/crm/surveys/${form.id}/payments`)} title="รายชื่อและสลิป"><PaymentsIcon fontSize="small" /></IconButton>
                  )}
                  <IconButton size="small" onClick={() => startEdit(form.id)}><EditIcon fontSize="small" /></IconButton>
                  <IconButton size="small" color="error" onClick={() => setItemToDelete({ id: form.id, name: form.name })}><DeleteIcon fontSize="small" /></IconButton>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      )}

      <Dialog open={!!itemToDelete} onClose={() => setItemToDelete(null)}>
        <DialogTitle>ยืนยันการลบ</DialogTitle>
        <DialogContent>
          <Typography>ต้องการลบ <strong>"{itemToDelete?.name}"</strong> ใช่หรือไม่? คำตอบที่มีคนตอบไว้แล้วจะถูกลบไปด้วย</Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setItemToDelete(null)}>ยกเลิก</Button>
          <Button color="error" variant="contained" onClick={handleDelete}>ลบ</Button>
        </DialogActions>
      </Dialog>

      <Snackbar open={linkCopied} autoHideDuration={2000} onClose={() => setLinkCopied(false)} message="คัดลอกลิงก์แล้ว" />

      {/* Paper import: hidden input shared by every row (importForm says whose),
          and the result dialog listing row-by-row rejections so staff can fix
          the sheet instead of guessing which line was wrong. */}
      <input ref={importFileRef} type="file" hidden accept=".xlsx,.xls,.csv"
        onChange={e => { const f = e.target.files?.[0] || null; e.target.value = ''; void handlePaperFile(f); }} />
      <Dialog open={!!importResult} onClose={() => setImportResult(null)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontWeight: 800 }}>ผลการนำเข้าคำตอบจากกระดาษ</DialogTitle>
        <DialogContent>
          {importResult && (
            <>
              <Typography variant="body2" sx={{ fontWeight: 700, mb: 1 }}>
                {importResult.formName} — นำเข้าสำเร็จ {importResult.inserted} แถว
                {importResult.errors.length > 0 ? ` · ไม่ผ่าน ${importResult.errors.length} แถว` : ''}
              </Typography>
              {importResult.inserted > 0 && (
                <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, display: 'block', mb: 1 }}>
                  ทุกแถวถูกบันทึกที่มาเป็น "กรอกจากกระดาษ" พร้อมชื่อผู้นำเข้า คะแนนและการจับคู่ Pre/Post คำนวณให้อัตโนมัติ
                </Typography>
              )}
              {importResult.errors.length > 0 && (
                <Box sx={{ maxHeight: 240, overflowY: 'auto', bgcolor: 'grey.50', borderRadius: 2, p: 1.5 }}>
                  {importResult.errors.map((er, i) => (
                    <Typography key={i} variant="caption" sx={{ display: 'block', color: 'error.main', fontWeight: 600 }}>
                      {er.row > 0 ? `แถว ${er.row}: ` : ''}{er.message}
                    </Typography>
                  ))}
                </Box>
              )}
            </>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setImportResult(null)} sx={{ fontWeight: 700 }}>ปิด</Button>
        </DialogActions>
      </Dialog>
      <Snackbar open={importBusy} message="กำลังนำเข้าคำตอบ..." />
    </Box>
  );
};

export default SurveyManagement;
