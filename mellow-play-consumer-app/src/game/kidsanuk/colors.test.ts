// node --test src/game/kidsanuk/colors.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deltaE, isHex, isLight, luminance, normalizeHex, shade, similarPairs, SIMILAR_DELTA_E, parseHex } from './colors.ts';

// the show's ten colours (kept in step with PALETTE in model.ts by the last test of this file)
const SHOW = ['#F23B3B', '#FF7D1F', '#FFD21F', '#6AD14B', '#31B2F5', '#7CCBFA', '#9444D9', '#7A3411', '#111111', '#FFFFFF'];

test('normalizeHex accepts the forms people type and rejects the rest', () => {
  assert.equal(normalizeHex('#ff5a5f'), '#FF5A5F'); assert.equal(normalizeHex('ff5a5f'), '#FF5A5F');
  assert.equal(normalizeHex('#f00'), '#FF0000'); assert.equal(normalizeHex(' abc '), '#AABBCC');
  for (const bad of ['', '#12', '#GGGGGG', 'red', '#1234567', '12345']) assert.equal(normalizeHex(bad), null, bad);
  assert.ok(isHex('#00ff00')); assert.ok(!isHex('00ff00')); assert.ok(!isHex(5));
});

test('shade: 0 is the colour itself, + goes toward white, - toward black, the ends are white and black', () => {
  for (const c of SHOW.slice(0, 9)) { const [r, g, b] = parseHex(c), [r2, g2, b2] = parseHex(shade(c, 0)); assert.ok(Math.abs(r - r2) <= 1 && Math.abs(g - g2) <= 1 && Math.abs(b - b2) <= 1, `${c} -> ${shade(c, 0)}`); }
  assert.equal(shade('#F23B3B', 100), '#FFFFFF'); assert.equal(shade('#F23B3B', -100), '#000000');
  for (const c of ['#F23B3B', '#31B2F5', '#6AD14B', '#9444D9']) {
    assert.ok(luminance(shade(c, 30)) > luminance(c), `${c} lighter`); assert.ok(luminance(shade(c, -30)) < luminance(c), `${c} darker`);
    assert.ok(luminance(shade(c, 60)) > luminance(shade(c, 30)), 'monotonic up'); assert.ok(luminance(shade(c, -60)) < luminance(shade(c, -30)), 'monotonic down');
  }
});

test('shade keeps the hue: a darker red is still red, not brown or pink', () => {
  const [r, g, b] = parseHex(shade('#F23B3B', -35));
  assert.ok(r > g * 2 && r > b * 2, `still red: ${shade('#F23B3B', -35)}`);
  const [r2, g2, b2] = parseHex(shade('#31B2F5', 35)); assert.ok(b2 >= r2 && b2 >= g2, 'a lighter blue is still blue');
});

test('shade never produces an invalid colour, whatever it is given', () => {
  for (const c of SHOW) for (const p of [-1000, -100, -50, 0, 50, 100, 1000]) assert.ok(isHex(shade(c, p)), `${c} ${p}`);
});

test('deltaE: identical = 0, symmetric, and ordering matches what the eye sees', () => {
  assert.equal(deltaE('#F23B3B', '#F23B3B'), 0);
  assert.ok(Math.abs(deltaE('#F23B3B', '#31B2F5') - deltaE('#31B2F5', '#F23B3B')) < 1e-9);
  assert.ok(deltaE('#FFFFFF', '#000000') > 90, 'black and white are the most different');
  assert.ok(deltaE('#F23B3B', '#F53E3E') < 3, 'a barely different red is barely different');
  assert.ok(deltaE('#F23B3B', '#FFD21F') > 40, 'red vs yellow is clearly different');
  assert.ok(deltaE('#F23B3B', shade('#F23B3B', 10)) < deltaE('#F23B3B', shade('#F23B3B', 40)), 'further shade = further apart');
});

test('the show\'s own ten colours are all far enough apart (none is flagged as similar)', () => {
  assert.deepEqual(similarPairs(SHOW), []);
  let min = 1e9; for (let i = 0; i < SHOW.length; i++) for (let j = i + 1; j < SHOW.length; j++) min = Math.min(min, deltaE(SHOW[i], SHOW[j]));
  assert.ok(min > SIMILAR_DELTA_E, `closest pair is ${min.toFixed(1)} apart, the limit is ${SIMILAR_DELTA_E}`);
});

test('near-identical shades ARE flagged, clearly different shades are not', () => {
  const near = similarPairs(['#F23B3B', shade('#F23B3B', 8)]); assert.equal(near.length, 1);
  assert.deepEqual(similarPairs(['#F23B3B', shade('#F23B3B', 45)]), [], 'a clearly lighter red is distinguishable');
  assert.equal(similarPairs(['#F23B3B', '#F23B3B']).length, 1, 'the same colour twice is flagged');
});

test('isLight: white and pale shades need an outline, saturated colours do not', () => {
  assert.ok(isLight('#FFFFFF')); assert.ok(isLight(shade('#31B2F5', 85)));
  for (const c of ['#F23B3B', '#6AD14B', '#9444D9', '#111111', '#7A3411']) assert.ok(!isLight(c), c);
});

test('the colours listed here are the show\'s palette in model.ts', async () => {
  const { PALETTE } = await import('./model.ts');
  assert.deepEqual(PALETTE.map((p) => p.hex.toUpperCase()), SHOW);
});
