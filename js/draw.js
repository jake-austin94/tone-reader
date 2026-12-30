// Draws one finished frame. Preview, live view and export all use this same function.
import { EMOTIONS } from './emotion.js';
import { STEP, BANDS, inflection } from './analyse.js';

export const SIZES = { vertical: [1080, 1920], wide: [1920, 1080] };
const THEMES = {
  light: { back: '#F4F3F0', card: '#FFFFFF', ink: '#17181A', soft: '#5F6268', line: '#DEDCD6', bar: '#C3C2BD', top: '#17181A', topInk: '#FFFFFF' },
  dark: { back: '#141517', card: '#202226', ink: '#F6F6F4', soft: '#A9ACB3', line: '#34363B', bar: '#565A61', top: '#0B0B0C', topInk: '#FFFFFF' }
};
const F = (w, s, f = 'Inter') => `${w} ${s}px ${f}, "Helvetica Neue", Arial, sans-serif`;
const CAPTION = {
  loud: { font: s => F(800, s), upper: true }, round: { font: s => F(800, s * 1.08, '"Baloo 2"') }, lean: { font: s => 'italic ' + F(700, s) },
  heavy: { font: s => F(400, s * 1.12, 'Anton'), upper: true }, plain: { font: s => F(700, s) }
};
export const loadFonts = () => Promise.all(['800 40px Inter', 'italic 700 40px Inter', '400 40px Anton', '800 40px "Baloo 2"'].map(f => document.fonts.load(f, 'Aa').catch(() => {})));

const box = (c, x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, r); };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function wrap(c, text, width, max) {
  const lines = []; let line = '';
  for (const w of text.split(/\s+/).filter(Boolean)) {
    const next = line ? line + ' ' + w : w;
    if (line && c.measureText(next).width > width) { lines.push(line); line = w; } else line = next;
  }
  if (line) lines.push(line);
  if (lines.length > max) { lines.length = max; let l = lines[max - 1]; while (l && c.measureText(l + '…').width > width) l = l.slice(0, -1); lines[max - 1] = l.trimEnd() + '…'; }
  return lines;
}
// Shrink long text until it fits rather than cutting it off.
function fit(c, text, font, size, min, width, max) {
  for (; size > min; size -= 2) { c.font = font(size); if (wrap(c, text, width, 99).length <= max) break; }
  c.font = font(size); return [size, wrap(c, text, width, max)];
}

export const phraseAt = (A, t) => { let p = null; for (const q of A.phrases) if (q.start - .08 <= t) p = q; return p || A.phrases[0] || null; };

// Numbers update 12 times a second so they can be read, and hold through tiny gaps.
export function readingsAt(A, t) {
  const m = A.m, i = clamp(Math.floor(Math.floor(t * 12) / 12 / STEP), 0, Math.max(0, m.length - 1));
  let k = i; while (k > 0 && i - k < 35 && !m.f0[k]) k--;
  let f = 0; if (m.f0[k]) { const near = m.f0.slice(Math.max(0, k - 3), k + 1).filter(Boolean); f = near.reduce((a, b) => a + b, 0) / near.length; }
  const p = phraseAt(A, t);
  return { pitch: f ? Math.round(f) : null, db: m.length ? Math.round(m.db[i]) : null, move: inflection(m, k * STEP) || (f ? 'Steady' : null), wpm: p?.wpm || null, about: p?.wpmGuessed, hero: p?.words[p.hero]?.text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '') || null, i };
}

export function ball(c, x, y, r, name) {
  const e = EMOTIONS[name], [bl, br, bh, eyes, mouth, open] = e.face;
  c.save(); c.translate(x, y);
  c.fillStyle = e.colour; c.beginPath(); c.arc(0, 0, r, 0, 7); c.fill();
  c.strokeStyle = c.fillStyle = '#17181A'; c.lineWidth = r * .1; c.lineCap = 'round'; c.lineJoin = 'round';
  for (const s of [-1, 1]) {
    const ex = s * r * .34, ey = -r * .08;
    c.beginPath();
    if (eyes === 'happy') { c.arc(ex, ey + r * .06, r * .14, Math.PI * 1.08, Math.PI * 1.92); c.stroke(); }
    else if (eyes === 'shut') { c.arc(ex, ey - r * .04, r * .14, Math.PI * .1, Math.PI * .9); c.stroke(); }
    else if (eyes === 'half') { c.moveTo(ex - r * .15, ey - r * .05); c.lineTo(ex + r * .15, ey - r * .05); c.stroke(); c.beginPath(); c.arc(ex, ey, r * .085, 0, Math.PI); c.fill(); }
    else { c.ellipse(ex, ey, r * (eyes === 'wide' ? .11 : .08), r * (eyes === 'wide' ? .15 : .11), 0, 0, 7); c.fill(); }
    const tilt = s < 0 ? bl : br, by = -r * (.38 + bh * .12); // positive tilt pulls the inner end down
    if (eyes !== 'shut') { c.beginPath(); c.moveTo(ex - s * r * .17, by + tilt * r * .12); c.lineTo(ex + s * r * .17, by - tilt * r * .12); c.stroke(); }
  }
  const my = r * .36, w = r * .32;
  c.beginPath();
  if (open > .2 && mouth > .3) { c.moveTo(-w, my - r * .1); c.lineTo(w, my - r * .1); c.quadraticCurveTo(w * .9, my + r * (.2 + open * .25), 0, my + r * (.2 + open * .25)); c.quadraticCurveTo(-w * .9, my + r * (.2 + open * .25), -w, my - r * .1); c.fill(); }
  else if (open > .3) { c.ellipse(0, my + r * .05, r * .13, r * (.1 + open * .12), 0, 0, 7); c.fill(); }
  else { c.moveTo(-w, my - mouth * r * .08); c.quadraticCurveTo(0, my + mouth * r * .3, w, my - mouth * r * .08 - (name === 'Sceptical' ? r * .1 : 0)); c.stroke(); }
  c.restore();
}

const ICON = {
  pitch: (c, s) => { c.moveTo(0, .5 * s); c.bezierCurveTo(.2 * s, -.35 * s, .3 * s, -.1 * s, .5 * s, .5 * s); c.bezierCurveTo(.7 * s, 1.1 * s, .8 * s, 1.35 * s, s, .5 * s); },
  loud: (c, s) => [.3, .7, 1, .6, .35].forEach((h, i) => { const x = s * (.06 + i * .22); c.moveTo(x, s * (.5 - h * .45)); c.lineTo(x, s * (.5 + h * .45)); }),
  pace: (c, s) => { c.arc(.5 * s, .58 * s, .42 * s, Math.PI * .85, Math.PI * 2.15); c.moveTo(.5 * s, .58 * s); c.lineTo(.74 * s, .32 * s); },
  move: (c, s, v) => { const a = v === 'Rising' ? [.8, .2] : v === 'Falling' ? [.2, .8] : [.5, .5]; c.moveTo(0, a[0] * s); c.lineTo(s, a[1] * s); const d = v === 'Rising' ? 1 : v === 'Falling' ? -1 : 0; if (d) { c.moveTo(.62 * s, a[1] * s); c.lineTo(s, a[1] * s); c.lineTo(s, (a[1] + d * .38) * s); } else { c.moveTo(.72 * s, .24 * s); c.lineTo(s, .5 * s); c.lineTo(.72 * s, .76 * s); } },
  hero: (c, s) => { for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + i * Math.PI * .8; c[i ? 'lineTo' : 'moveTo'](s * (.5 + .5 * Math.cos(a)), s * (.53 + .5 * Math.sin(a))); } c.closePath(); }
};
function icon(c, name, x, y, s, colour, v) { c.save(); c.translate(x, y); c.strokeStyle = colour; c.lineWidth = s * .11; c.lineCap = c.lineJoin = 'round'; c.beginPath(); ICON[name](c, s, v); c.stroke(); c.restore(); }

// Pitch scale shared by the timeline and the card, set from the speaker's own range.
function pitchScale(A) {
  const m = A.speaker.pitch, lo = Math.log2(m * .55), hi = Math.log2(m * 2.3);
  return f => clamp((Math.log2(f) - lo) / (hi - lo), 0, 1);
}

function timeline(c, A, t, x, y, w, h, T, live) {
  const m = A.m, total = Math.max(A.dur, 1), span = live ? 12 : total <= 16 ? total : 12;
  const from = live ? Math.max(0, t - span) : span === total ? 0 : clamp(Math.floor(t / (span - 1)) * (span - 1), 0, total - span);
  const X = s => x + (s - from) / span * w, axis = 40, H = h - axis, mid = y + H / 2, cur = phraseAt(A, t), ps = pitchScale(A);
  c.save(); box(c, x, y, w, h, 20); c.clip();
  for (const p of A.phrases) if (p === cur && p.end > from) { c.fillStyle = EMOTIONS[p.emotion].colour; c.globalAlpha = .32; box(c, X(p.start - .06), y, X(p.end + .06) - X(p.start - .06), H, 14); c.fill(); c.globalAlpha = 1; }
  c.strokeStyle = T.line; c.lineWidth = 2;
  const tick = span > 9 ? 2 : span > 4 ? 1 : .5; c.font = F(500, 24); c.fillStyle = T.soft; c.textBaseline = 'middle';
  for (let s = Math.ceil(from / tick) * tick; s < from + span; s += tick) {
    const tx = X(s); c.beginPath(); c.moveTo(tx, y); c.lineTo(tx, y + H); c.stroke();
    const mm = Math.floor(s / 60), ss = s % 60, label = `${mm}:${tick < 1 ? ss.toFixed(1).padStart(4, '0') : String(Math.floor(ss)).padStart(2, '0')}`;
    c.textAlign = tx < x + 24 ? 'left' : 'center'; if (tx + 34 < x + w) c.fillText(label, tx, y + H + axis / 2 + 2);
  }
  const step = 10, n = Math.floor(w / step), per = span / n;
  for (let b = 0; b < n; b++) {
    const s = from + b * per, i0 = Math.floor(s / STEP), i1 = Math.floor((s + per) / STEP); let v = -90;
    for (let i = i0; i <= i1 && i < m.length; i++) v = Math.max(v, m.db[i]);
    if (i0 >= m.length) break;
    const p = A.phrases.find(q => s >= q.start - .05 && s <= q.end + .05), hh = Math.max(3, clamp((v + 52) / 42, 0, 1) * H * .82);
    c.fillStyle = s <= t && p ? EMOTIONS[p.emotion].colour : T.bar; box(c, x + b * step + 2, mid - hh / 2, step - 4, hh, 3); c.fill();
  }
  c.strokeStyle = T.ink; c.lineWidth = 5; c.lineCap = c.lineJoin = 'round'; c.beginPath(); let on = false;
  for (let i = Math.max(0, Math.floor(from / STEP)); i < Math.min(m.length, (from + span) / STEP); i++) {
    if (!m.f0[i]) { on = false; continue; }
    const px = X(i * STEP), py = y + H - 14 - ps(m.f0[i]) * (H - 28); c[on ? 'lineTo' : 'moveTo'](px, py); on = true;
  }
  c.stroke();
  const hx = clamp(X(t), x + 3, x + w - 3); c.fillStyle = T.ink; c.fillRect(hx - 2.5, y, 5, H);
  c.beginPath(); c.moveTo(hx - 13, y); c.lineTo(hx + 13, y); c.lineTo(hx, y + 18); c.fill();
  c.restore();
}

function card(c, x, y, w, h) { box(c, x, y, w, h, 26); c.fillStyle = 'rgba(17,18,20,.74)'; c.fill(); }
function cards(c, A, t, R, k, face, colour) {
  const m = A.m, r = readingsAt(A, t), w = 232 * k, h = 206 * k, y = R.y + R.h * .2, pad = 22 * k, lx = R.x + 20 * k, rx = R.x + R.w - w - 20 * k - (R.inset || 0), ps = pitchScale(A);
  if (face) {
    const fx = R.map.x(face.x), fy = R.map.y(face.y), sx = lx + w, sy = y + h * .5;
    if (fx > sx + 30 * k && fx < rx && fy > R.y && fy < R.y + R.h) {
      c.strokeStyle = 'rgba(255,255,255,.9)'; c.lineWidth = 3 * k; const bend = Math.max(sx + 14 * k, fx - 74 * k);
      c.beginPath(); c.moveTo(sx, sy); c.lineTo(Math.min(sx + 40 * k, bend), sy); c.lineTo(bend, fy); c.lineTo(fx - 17 * k, fy); c.stroke();
      c.beginPath(); c.arc(fx, fy, 17 * k, 0, 7); c.stroke(); c.fillStyle = colour; for (const [a, b] of [[fx, fy], [sx, sy]]) { c.beginPath(); c.arc(a, b, 7 * k, 0, 7); c.fill(); }
    }
  }
  const head = (x, label, big, unit) => {
    card(c, x, y, w, h); c.textAlign = 'left'; c.textBaseline = 'alphabetic';
    c.fillStyle = '#D6D8DC'; c.font = F(600, 22 * k); c.fillText(label, x + pad, y + 36 * k);
    c.fillStyle = '#fff'; c.font = F(700, 42 * k); c.fillText(big, x + pad, y + 80 * k);
    const bw = c.measureText(big).width; c.font = F(500, 21 * k); c.fillStyle = '#D6D8DC'; c.fillText(unit, x + pad + bw + 8 * k, y + 80 * k);
  };
  let dot = null; if (face && R.map.x(face.x) > lx + w + 30 * k && R.map.x(face.x) < rx) dot = [lx + w, y + h * .5];
  head(lx, 'Pitch', r.pitch ? String(r.pitch) : '–', 'Hz');
  const gx = lx + pad, gw = w - pad * 2, gy = y + 96 * k, gh = 58 * k;
  c.strokeStyle = 'rgba(255,255,255,.2)'; c.lineWidth = 1.5 * k; c.beginPath(); for (let i = 0; i <= 2; i++) { c.moveTo(gx, gy + i * gh / 2); c.lineTo(gx + gw, gy + i * gh / 2); } c.stroke();
  c.strokeStyle = colour; c.lineWidth = 4.5 * k; c.lineCap = 'round'; c.beginPath(); let on = false, end = null; const last = Math.round(t / STEP), N = 90;
  for (let i = 0; i <= N; i++) { const f = m.f0[last - N + i]; if (!f) { on = false; continue; } const px = gx + i / N * gw, py = gy + gh - ps(f) * gh; c[on ? 'lineTo' : 'moveTo'](px, py); on = true; end = [px, py]; }
  c.stroke(); if (end) { c.fillStyle = '#fff'; c.beginPath(); c.arc(...end, 6 * k, 0, 7); c.fill(); }
  c.fillStyle = '#fff'; c.font = F(600, 21 * k); c.fillText(r.move || 'Quiet', gx, y + h - 17 * k);
  if (dot) { c.fillStyle = colour; c.beginPath(); c.arc(...dot, 7 * k, 0, 7); c.fill(); }
  head(rx, 'Spectrum', r.db === null ? '–' : String(r.db).replace('-', '−'), 'dBFS');
  const cols = BANDS, rows = 6, sx = rx + pad, cw = gw / cols, rh = gh / rows, b0 = r.i * BANDS;
  for (let a = 0; a < cols; a++) { const v = Math.round((m.bands[b0 + a] || 0) * rows); for (let b = 0; b < rows; b++) { c.fillStyle = b < v ? '#fff' : 'rgba(255,255,255,.2)'; c.beginPath(); c.arc(sx + (a + .5) * cw, gy + gh - (b + .5) * rh, Math.min(cw, rh) * .36, 0, 7); c.fill(); } }
  c.fillStyle = '#D6D8DC'; c.font = F(500, 19 * k); c.fillText('100 Hz', sx, y + h - 17 * k); c.textAlign = 'right'; c.fillText('7.4 kHz', sx + gw, y + h - 17 * k);
}

function captions(c, A, t, R, size) {
  const p = phraseAt(A, t); if (!p || !p.words.length || t < p.start - .05 || t > p.end + .35) return;
  // Show a few words at a time, revealed as they are spoken.
  const sets = []; let cur = [], len = 0;
  p.words.forEach((w, i) => { if (cur.length && (cur.length >= 4 || len + w.text.length > 17)) { sets.push(cur); cur = []; len = 0; } cur.push(i); len += w.text.length + 1; }); sets.push(cur);
  let set = sets[0]; for (const s of sets) if (p.words[s[0]].start - .03 <= t) set = s;
  const e = EMOTIONS[p.emotion], st = CAPTION[e.font], text = i => { const s = p.words[i].text; return st.upper ? s.toUpperCase() : s; };
  let k = 1; const widths = () => set.map(i => { c.font = st.font(size * k * (i === p.hero ? 1.34 : 1)); return c.measureText(text(i)).width; });
  let ws = widths(), gap = size * .26, total = ws.reduce((a, b) => a + b, 0) + gap * (set.length - 1); const max = R.w - 150;
  if (total > max) { k = max / total; ws = widths(); gap *= k; total = ws.reduce((a, b) => a + b, 0) + gap * (set.length - 1); }
  let x = R.x + (R.w - total) / 2; const y = R.y + R.h - size * .85; c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.save();
  c.shadowColor = 'rgba(0,0,0,.65)'; c.shadowBlur = 18; c.shadowOffsetY = 3;
  set.forEach((i, n) => { if (p.words[i].start - .04 <= t) { c.font = st.font(size * k * (i === p.hero ? 1.34 : 1)); c.fillStyle = i === p.hero ? e.colour : '#fff'; c.fillText(text(i), x, y); } x += ws[n] + gap; });
  c.restore();
}

function metric(c, x, y, w, name, label, value, unit, T) {
  icon(c, name, x, y + 2, 24, T.soft, value); c.textAlign = 'left'; c.textBaseline = 'alphabetic';
  c.font = F(500, 24); c.fillStyle = T.soft; c.fillText(label, x + 34, y + 23);
  let s = 42; c.font = F(700, s); const u = unit ? 58 : 0; while (s > 22 && c.measureText(value).width > w - u - 10) c.font = F(700, s -= 2);
  c.fillStyle = T.ink; c.fillText(value, x, y + 76); const vw = c.measureText(value).width;
  if (unit) { c.font = F(500, 22); c.fillStyle = T.soft; c.fillText(unit, x + vw + 7, y + 76); }
}
function metrics(c, A, t, x, y, w, T, cols) {
  const r = readingsAt(A, t), list = [['pitch', 'Pitch', r.pitch ? String(r.pitch) : '–', 'Hz'], ['loud', 'Loudness', r.db === null ? '–' : String(r.db).replace('-', '−'), 'dBFS'], ['pace', 'Pace', r.wpm ? (r.about ? '~' : '') + r.wpm : '–', 'wpm'], ['move', 'Inflection', r.move || '–', ''], ['hero', 'Hero word', r.hero || '–', '']];
  list.forEach((a, i) => { const col = i % cols, row = Math.floor(i / cols), cw = w / cols; metric(c, x + col * cw, y + row * 124, (cols === 3 && i === 4 ? 2 : 1) * cw - 12, ...a, T); });
}
function heading(c, p, x, y, w, T, size) {
  const r = size * .82; ball(c, x + r, y + r, r, p?.emotion || 'Calm'); const tx = x + r * 2 + 30, tw = w - r * 2 - 30;
  c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.fillStyle = T.ink; c.font = `800 ${size}px Inter, Arial`; c.fillText(p ? p.emotion : 'Listening', tx, y + size * .82);
  const [s, lines] = fit(c, p ? p.note : 'Say something to see the reading.', s => F(500, s), 31, 24, tw, 2); c.fillStyle = T.soft; lines.forEach((l, i) => c.fillText(l, tx, y + size * .82 + 46 + i * s * 1.28));
}

// v: { src, w, h } the picture for this moment. o: look settings. face: { x, y } from 0 to 1.
export function drawFrame(c, format, A, t, v, o, face, live = false) {
  const [W, H] = SIZES[format], T = THEMES[o.theme] || THEMES.light, p = phraseAt(A, t), colour = EMOTIONS[p?.emotion || 'Calm'].colour;
  c.save(); c.globalAlpha = 1; c.fillStyle = T.back; c.fillRect(0, 0, W, H);
  let R; const tall = v && v.h > v.w;
  if (format === 'vertical') R = { x: 0, y: 320, w: W, h: (tall ? 790 : 690) + (o.safe ? 0 : 150) }; else R = { x: 0, y: 0, w: 1230, h: H };
  if (format === 'vertical') {
    c.fillStyle = T.top; c.fillRect(0, 0, W, 320); c.fillStyle = T.topInk; c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    const [s, lines] = fit(c, o.hook || '', s => F(700, s), 62, 40, W - 140, 2); lines.forEach((l, i) => c.fillText(l, W / 2, 292 - (lines.length - 1 - i) * s * 1.16));
  }
  c.save(); c.beginPath(); c.rect(R.x, R.y, R.w, R.h); c.clip(); c.fillStyle = '#26282C'; c.fillRect(R.x, R.y, R.w, R.h);
  R.map = { x: a => R.x + a * R.w, y: a => R.y + a * R.h };
  if (v?.src) {
    const k = Math.max(R.w / v.w, R.h / v.h), dw = v.w * k, dh = v.h * k, fo = o.focus || { x: .5, y: tall ? .38 : .5 };
    const dx = clamp(R.x + R.w / 2 - fo.x * dw, R.x + R.w - dw, R.x), dy = clamp(R.y + R.h * .44 - fo.y * dh, R.y + R.h - dh, R.y);
    if (v.mirror) { c.save(); c.translate(dx + dw, dy); c.scale(-1, 1); c.drawImage(v.src, 0, 0, dw, dh); c.restore(); } else c.drawImage(v.src, dx, dy, dw, dh);
    R.map = { x: a => dx + a * dw, y: a => dy + a * dh };
    if (o.captions) { const g = c.createLinearGradient(0, R.y + R.h * .6, 0, R.y + R.h); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.45)'); c.fillStyle = g; c.fillRect(R.x, R.y, R.w, R.h); }
  }
  if (o.cards) cards(c, A, t, R, format === 'vertical' ? 1 : 1.12, face, colour);
  if (o.captions) captions(c, A, t, R, format === 'vertical' ? 74 : 86);
  c.restore();
  if (format === 'vertical') {
    const top = R.y + R.h, x = 48, w = W - 48 - (o.safe ? 150 : 48), g = tall ? 30 : 44;
    heading(c, p, x, top + g, w, T, 78);
    const y1 = top + g + 176; c.fillStyle = T.card; box(c, x - 16, y1, w + 32, 236, 24); c.fill(); timeline(c, A, t, x, y1 + 12, w, 216, T, live);
    metrics(c, A, t, x, y1 + 272, w, T, 5);
  } else {
    const x = R.w + 48, w = W - R.w - 96; let y = 64;
    c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.fillStyle = T.ink;
    if (o.hook) { const [s, lines] = fit(c, o.hook, s => F(700, s), 46, 32, w, 3); lines.forEach((l, i) => c.fillText(l, x, y + 34 + i * s * 1.18)); }
    heading(c, p, x, 290, w, T, 74);
    c.fillStyle = T.card; box(c, x - 16, 500, w + 32, 250, 24); c.fill(); timeline(c, A, t, x, 512, w, 230, T, live);
    metrics(c, A, t, x, 804, w, T, 3);
  }
  c.restore();
}
