/**
 * Colour helpers for custom shades: making a lighter or darker version of a colour, and judging whether two colours are
 * far enough apart for a child to tell them apart. Pure functions with no dependencies, so they can be tested on their own.
 */

export const HEX = /^#[0-9a-f]{6}$/i;
export const isHex = (s: unknown): s is string => typeof s === 'string' && HEX.test(s);

export function parseHex(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function toHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`.toUpperCase();
}

/** Accepts "#abc", "abc", "#aabbcc" or "aabbcc" and returns "#AABBCC", or null if it is not a colour. */
export function normalizeHex(input: string): string | null {
  let s = input.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(s)) s = s.split('').map((c) => c + c).join('');
  return /^[0-9a-f]{6}$/i.test(s) ? `#${s.toUpperCase()}` : null;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const hue = (p: number, q: number, t: number) => { if (t < 0) t += 1; if (t > 1) t -= 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  return [hue(p, q, h + 1 / 3) * 255, hue(p, q, h) * 255, hue(p, q, h - 1 / 3) * 255];
}

/**
 * A lighter (+) or darker (-) shade of a colour, keeping its hue. `pct` runs from -100 to +100 as a fraction of the way to
 * white (+) or to black (-): +50 is halfway to white, -50 halfway to black, 0 is the colour itself.
 */
export function shade(hex: string, pct: number): string {
  const [r, g, b] = parseHex(hex);
  const [h, s, l] = rgbToHsl(r, g, b);
  const k = Math.max(-100, Math.min(100, pct)) / 100;
  const l2 = k >= 0 ? l + (1 - l) * k : l + l * k;
  return toHex(...hslToRgb(h, s, Math.max(0, Math.min(1, l2))));
}

const lin = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };

/** WCAG relative luminance, 0 (black) .. 1 (white). */
export function luminance(hex: string): number {
  const [r, g, b] = parseHex(hex);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** Close to white: such a tile needs an outline to be seen on the white card. */
export const isLight = (hex: string) => isHex(hex) && luminance(hex) > 0.8;

function toLab(hex: string): [number, number, number] {
  const [r, g, b] = parseHex(hex).map(lin);
  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const fx = f(x), fy = f(y), fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** How different two colours look (CIE76 distance in Lab): ~2 is barely noticeable, 10+ is clear, 40+ is very different. */
export function deltaE(a: string, b: string): number {
  const [l1, a1, b1] = toLab(a), [l2, a2, b2] = toLab(b);
  return Math.sqrt((l1 - l2) ** 2 + (a1 - a2) ** 2 + (b1 - b2) ** 2);
}

/**
 * Below this two colours are easy to mix up for a child reading them off a screen across a room. Set just under the show's own closest
 * pair: blue and light blue are 15.7 apart, and the show already puts those side by side on its slides, so a limit above that would
 * wrongly warn about the show's own palette. A shade of red 10% lighter than the red is ~10 apart and is flagged; 20% lighter is ~19 and is not.
 */
export const SIMILAR_DELTA_E = 14;

export function similarPairs(colors: string[]): { a: string; b: string; de: number }[] {
  const out: { a: string; b: string; de: number }[] = [];
  for (let i = 0; i < colors.length; i++) for (let j = i + 1; j < colors.length; j++) {
    const de = deltaE(colors[i], colors[j]);
    if (de < SIMILAR_DELTA_E) out.push({ a: colors[i], b: colors[j], de });
  }
  return out;
}
