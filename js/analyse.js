// The measuring engine: pitch, loudness, spectrum, pace, inflection, hero word.
// Everything is computed from the audio samples. All audio arrives at 16 kHz mono.
import { readEmotion, describe } from './emotion.js';

export const RATE = 16000, HOP = 160, STEP = HOP / RATE, BANDS = 18;
const FFT = 1024, PITCH_WIN = 512, TAU_MIN = 26, TAU_MAX = 230; // about 70 to 615 Hz
const LOW = 100, HIGH = 7400;

export const semitones = (hz, ref) => 12 * Math.log2(hz / ref);
export const median = list => { if (!list.length) return NaN; const s = [...list].sort((a, b) => a - b); return s[s.length >> 1]; };
const mean = list => list.length ? list.reduce((a, b) => a + b, 0) / list.length : NaN;
const quantile = (list, q) => { if (!list.length) return NaN; const s = [...list].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

const hann = Float32Array.from({ length: FFT }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / (FFT - 1)));
const bandEdges = Array.from({ length: BANDS + 1 }, (_, i) => LOW * (HIGH / LOW) ** (i / BANDS) * FFT / RATE);

function fftPower(input) {
  const n = FFT, re = new Float32Array(n), im = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++) {
    re[j] = input[i] * hann[i];
    let m = n >> 1; while (m >= 1 && j & m) { j ^= m; m >>= 1; } j |= m;
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a), half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = i; k < i + half; k++) {
        const xr = re[k + half] * cr - im[k + half] * ci, xi = re[k + half] * ci + im[k + half] * cr;
        re[k + half] = re[k] - xr; im[k + half] = im[k] - xi; re[k] += xr; im[k] += xi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
  const p = new Float32Array(n / 2);
  for (let i = 0; i < n / 2; i++) p[i] = (re[i] ** 2 + im[i] ** 2) / (n * n / 16);
  return p;
}

// YIN pitch tracking. Returns 0 when the frame has no clear pitch.
const diff = new Float32Array(TAU_MAX + 2);
function yin(x, o) {
  let sum = 0, best = 0, bestV = 1;
  diff[0] = 1;
  for (let tau = 1; tau <= TAU_MAX + 1; tau++) {
    let d = 0;
    for (let i = 0; i < PITCH_WIN; i++) { const e = x[o + i] - x[o + i + tau]; d += e * e; }
    sum += d;
    diff[tau] = sum ? d * tau / sum : 1;
  }
  for (let tau = TAU_MIN; tau <= TAU_MAX; tau++) {
    if (diff[tau] < .16) {
      while (tau < TAU_MAX && diff[tau + 1] < diff[tau]) tau++;
      best = tau; bestV = diff[tau]; break;
    }
    if (diff[tau] < bestV) { bestV = diff[tau]; best = tau; }
  }
  if (!best || bestV > .32 || best <= TAU_MIN) return 0;
  const a = diff[best - 1], b = diff[best], c = diff[best + 1], den = a - 2 * b + c;
  return RATE / (best + (den ? (a - c) / (2 * den) : 0));
}

// Takes samples in any block size, so uploads and live speech share one engine.
export class Meter {
  constructor() {
    this.raw = []; this.f0 = []; this.db = []; this.bands = [];
    this.buf = new Float32Array(FFT); this.pending = [];
    this.floor = -60;
  }
  push(samples) {
    let i = 0;
    while (i < samples.length) {
      const need = HOP - this.pending.length, take = Math.min(need, samples.length - i);
      for (let k = 0; k < take; k++) this.pending.push(samples[i + k]);
      i += take;
      if (this.pending.length === HOP) {
        this.buf.copyWithin(0, HOP); this.buf.set(this.pending, FFT - HOP); this.pending.length = 0;
        this.frame();
      }
    }
  }
  frame() {
    const b = this.buf, from = FFT - 640; let e = 0;
    for (let i = from; i < FFT; i++) e += b[i] * b[i];
    const db = Math.max(-90, 10 * Math.log10(e / 640 + 1e-10));
    // Follow the room noise: drop quickly, rise slowly.
    this.floor += (db - this.floor) * (db < this.floor ? .2 : .0015);
    this.db.push(db);
    this.raw.push(db > -58 && db > this.floor + 7 ? yin(b, FFT - PITCH_WIN - TAU_MAX - 2) : 0);
    this.f0.push(0);
    const p = fftPower(b);
    for (let k = 0; k < BANDS; k++) {
      const lo = Math.floor(bandEdges[k]), hi = Math.max(lo + 1, Math.ceil(bandEdges[k + 1])); let m = 0;
      for (let j = lo; j < hi; j++) m = Math.max(m, p[j]);
      const level = 10 * Math.log10(m + 1e-12) + 6 * (k / BANDS); // small lift so consonants show
      this.bands.push(Math.min(1, Math.max(0, (level + 72) / 52)));
    }
  }
  // Frames are centred a little before the newest sample; shift so t lines up.
  get length() { return this.db.length; }
  clean(from = 0) {
    const { raw, f0 } = this, n = raw.length;
    from = Math.max(0, from);
    const mid = median(raw.slice(Math.max(0, from - 300)).filter(Boolean));
    for (let i = from; i < n; i++) {
      let v = raw[i];
      if (v && mid) { // fold octave slips back towards the speaker's own range and neighbours
        const near = []; for (let k = Math.max(0, i - 12); k <= Math.min(n - 1, i + 12); k++) if (raw[k]) near.push(raw[k]);
        const m = median(near);
        for (const c of [v / 2, v * 2]) if (Math.abs(semitones(c, m)) + 3 < Math.abs(semitones(v, m)) && c > 65 && c < 620) v = c;
      }
      f0[i] = v;
    }
    const src = f0.slice(from);
    for (let i = 0; i < src.length; i++) {
      if (!src[i]) continue;
      const w = []; for (let k = i - 2; k <= i + 2; k++) if (src[k]) w.push(src[k]);
      f0[from + i] = w.length < 3 ? 0 : median(w);
    }
  }
}

export async function resample(audioBuffer) {
  const n = Math.max(1, Math.ceil(audioBuffer.duration * RATE));
  const ctx = new OfflineAudioContext(1, n, RATE), s = ctx.createBufferSource();
  s.buffer = audioBuffer; s.connect(ctx.destination); s.start();
  return (await ctx.startRendering()).getChannelData(0);
}

export async function measure(samples, onProgress) {
  const m = new Meter(), size = RATE * 2;
  // Half a window of lead-in and tail keeps every reading centred on its moment.
  const lead = new Float32Array(samples.length + 320); lead.set(samples);
  m.push(lead.subarray(0, 320)); m.raw.length = m.f0.length = m.db.length = m.bands.length = 0;
  for (let i = 320; i < lead.length; i += size) {
    m.push(lead.subarray(i, i + size));
    onProgress?.(i / lead.length);
    await new Promise(r => setTimeout(r));
  }
  m.clean();
  return m;
}

export function speakerStats(m, from = 0) {
  const f = [], l = [];
  for (let i = from; i < m.length; i++) if (m.f0[i]) { f.push(m.f0[i]); l.push(m.db[i]); }
  return { pitch: median(f) || 180, loud: median(l) || -26, floor: m.floor };
}

// Stretches of speech, used when there are no words and to tidy word timings.
export function speechRuns(m, gap = .35) {
  const peak = quantile(m.db, .95), noise = quantile(m.db, .1), cut = Math.max(-56, Math.min(peak - 22, noise + (peak - noise) * .5));
  const runs = []; let s = -1, last = -1;
  for (let i = 0; i < m.length; i++) if (m.db[i] > cut) {
    if (s < 0) s = i; else if ((i - last) * STEP > gap) { runs.push([s, last]); s = i; }
    last = i;
  }
  if (s >= 0) runs.push([s, last]);
  return runs.filter(([a, b]) => (b - a) * STEP > .12).map(([a, b]) => ({ start: a * STEP, end: (b + 1) * STEP }));
}

const slice = (m, a, b) => {
  const i0 = Math.max(0, Math.round(a / STEP)), i1 = Math.min(m.length, Math.round(b / STEP)), f = [], ft = [], db = [];
  for (let i = i0; i < i1; i++) { db.push(m.db[i]); if (m.f0[i]) { f.push(m.f0[i]); ft.push(i * STEP); } }
  return { f, ft, db, i0, i1 };
};

// Pitch movement over a stretch, in semitones, from its first third to its last third.
function movement(f) {
  if (f.length < 6) return 0;
  const k = Math.max(3, Math.floor(f.length / 3));
  return semitones(median(f.slice(-k)), median(f.slice(0, k)));
}

export function inflection(m, t) {
  const i = Math.min(m.length - 1, Math.round(t / STEP)), f = [];
  for (let k = Math.max(0, i - 28); k <= i; k++) if (m.f0[k]) f.push(m.f0[k]);
  if (f.length < 8) return null;
  const k = Math.max(3, Math.floor(f.length / 3)), d = semitones(mean(f.slice(-k)), mean(f.slice(0, k)));
  return d > .9 ? 'Rising' : d < -.9 ? 'Falling' : 'Steady';
}

function syllables(m, a, b) {
  const { i0, i1 } = slice(m, a, b); let n = 0, last = -99;
  const s = i => mean([m.db[i - 2], m.db[i - 1], m.db[i], m.db[i + 1], m.db[i + 2]].filter(v => v !== undefined));
  let low = -90;
  for (let i = i0 + 1; i < i1 - 1; i++) {
    const v = s(i); low = Math.min(low, v);
    if (m.f0[i] && v >= s(i - 1) && v > s(i + 1) && v - low > 2.5 && i - last > 9) { n++; last = i; low = v; }
  }
  return Math.max(1, n);
}

export function wordFeatures(m, w, speaker) {
  const s = slice(m, w.start, w.end), loud = s.db.length ? 10 * Math.log10(mean(s.db.map(d => 10 ** (d / 10)))) : -90;
  return {
    pitch: s.f.length > 2 ? semitones(median(s.f), speaker.pitch) : 0,
    top: s.f.length > 2 ? semitones(quantile(s.f, .9), speaker.pitch) : 0,
    range: s.f.length > 5 ? semitones(quantile(s.f, .9), quantile(s.f, .1)) : 0,
    move: movement(s.f), loud, dur: w.end - w.start,
    stretch: (w.end - w.start) / (.12 + .065 * Math.max(2, w.text.replace(/[^\p{L}\p{N}]/gu, '').length))
  };
}

const SMALL = new Set('a an the and or but to of in on at is it i we you he she they so that this for with as be are was were my your our its'.split(' '));

// Hero word: the one given most push, by loudness, height, pitch movement and length.
export function pickHero(words) {
  let best = 0, top = -1e9;
  const L = median(words.map(w => w.x.loud)), P = median(words.map(w => w.x.top));
  words.forEach((w, i) => {
    const s = (w.x.loud - L) / 5 + (w.x.top - P) / 4 + w.x.range / 7 + Math.min(2, w.x.stretch - 1) * .6
      - (SMALL.has(w.text.toLowerCase().replace(/[^\p{L}']/gu, '')) ? 1.4 : 0);
    if (s > top) { top = s; best = i; }
  });
  return best;
}

export function groupWords(words) {
  const out = []; let cur = [];
  words.forEach((w, i) => {
    cur.push(w);
    const next = words[i + 1], gap = next ? next.start - w.end : 9, len = w.end - cur[0].start;
    if (!next || gap > .45 || (/[.?!…]["”']?$/.test(w.text) && (len > .9 || gap > .3)) || (/[,;:–—]$/.test(w.text) && len > 1.8) || (len > 3.2 && gap > .16) || cur.length >= 11) { out.push(cur); cur = []; }
  });
  return out.map(ws => ({ words: ws, start: ws[0].start, end: ws.at(-1).end }));
}

// Fill in everything measured about a phrase. Anything the person changed by hand is kept.
export function readPhrase(m, p, speaker, face) {
  const s = slice(m, p.start, p.end), F = s.f, near = speaker.pitch;
  p.words.forEach(w => w.x = wordFeatures(m, w, speaker));
  const tail = F.slice(-Math.min(F.length, 34)), dur = Math.max(.2, p.end - p.start);
  const voiced = s.db.filter((_, i) => m.f0[s.i0 + i]);
  let hi = 0, lo = 0;
  for (let i = s.i0; i < s.i1; i++) if (m.f0[i]) for (let k = 0; k < BANDS; k++) (k >= BANDS * .6) ? hi += m.bands[i * BANDS + k] : lo += m.bands[i * BANDS + k];
  p.x = {
    pitch: F.length ? semitones(median(F), near) : 0,
    range: F.length > 5 ? semitones(quantile(F, .92), quantile(F, .08)) : 0,
    move: movement(F), final: movement(tail),
    loud: voiced.length ? mean(voiced) - speaker.loud : -8,
    level: voiced.length ? mean(voiced) : -60,
    bright: lo ? hi / lo : 0, dur,
    stretch: p.words.length ? mean(p.words.map(w => w.x.stretch)) : 1
  };
  p.wpm = Math.round((p.words.length || syllables(m, p.start, p.end) / 1.45) / dur * 60);
  p.wpmGuessed = !p.words.length;
  p.face = face?.(p.start, p.end) || null;
  if (!p.heroSet) p.hero = p.words.length ? pickHero(p.words) : -1;
  const read = readEmotion(p.x, p.wpm, p.face);
  p.read = read;
  if (!p.emotionSet) p.emotion = read.top;
  if (!p.noteSet) p.note = describe(p, read);
  return p;
}

export function buildPhrases(m, words, face) {
  const speaker = speakerStats(m);
  const phrases = words.length ? groupWords(words) : speechRuns(m).map(r => ({ ...r, words: [] }));
  return { speaker, phrases: phrases.map(p => readPhrase(m, p, speaker, face)) };
}

// Pull loose transcript timings in to where the voice actually starts and stops.
export function tidyWords(m, words) {
  const runs = speechRuns(m, .12);
  return words.map(w => {
    let { start, end } = w; const hit = runs.filter(r => r.end > start + .02 && r.start < end - .02);
    if (hit.length) {
      if (start < hit[0].start) start = hit[0].start;
      if (end > hit.at(-1).end) end = hit.at(-1).end;
      if (hit.length > 1 && hit[1].start - hit[0].end > .35) { // spans a silence: keep the longer side
        const a = Math.min(end, hit[0].end) - start, b = end - hit[1].start;
        if (a >= b) end = hit[0].end; else start = hit[1].start;
      }
    }
    return { text: w.text, start, end: Math.max(end, start + .06) };
  });
}

// Give typed words timings by sharing out the voiced time according to their length.
export function layWords(m, text, start, end) {
  const list = text.trim().split(/\s+/).filter(Boolean); if (!list.length) return [];
  const live = speechRuns(m, .12).map(r => ({ start: Math.max(r.start, start), end: Math.min(r.end, end) })).filter(r => r.end > r.start);
  const runs = live.length ? live : [{ start, end }], total = runs.reduce((a, r) => a + r.end - r.start, 0);
  const size = list.map(w => 1.5 + w.length), sum = size.reduce((a, b) => a + b, 0);
  const at = d => { for (const r of runs) { if (d <= r.end - r.start + 1e-9) return r.start + d; d -= r.end - r.start; } return runs.at(-1).end; };
  let d = 0;
  return list.map((text, i) => { const a = at(d + 1e-4); d += size[i] / sum * total; return { text, start: a, end: Math.max(a + .06, at(d)) }; });
}
