// Camera and microphone, read as you speak.
import { Meter, RATE, STEP, speakerStats, readPhrase } from './analyse.js';
import { liveFace, FaceTrack } from './face.js';

const TAP = `registerProcessor('tap',class extends AudioWorkletProcessor{constructor(){super();this.b=[];this.n=0}process(i){const c=i[0][0];if(c){this.b.push(c.slice());this.n+=c.length;if(this.n>=1024){const o=new Float32Array(this.n);let k=0;for(const b of this.b){o.set(b,k);k+=b.length}this.port.postMessage(o);this.b=[];this.n=0}}return true}})`;

export async function startLive(video, onNote) {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 }, facingMode: 'user' }, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  const ctx = new AudioContext(); await ctx.resume();
  const url = URL.createObjectURL(new Blob([TAP], { type: 'text/javascript' })); await ctx.audioWorklet.addModule(url); URL.revokeObjectURL(url);
  const src = ctx.createMediaStreamSource(stream), tap = new AudioWorkletNode(ctx, 'tap', { numberOfOutputs: 0 }); src.connect(tap);
  video.srcObject = stream; video.muted = true; await video.play();
  const m = new Meter(), A = { m, dur: 0, phrases: [], speaker: { pitch: 180, loud: -26 }, track: new FaceTrack() }; m.floor = -50;
  const words = []; let pos = 0, tail = new Float32Array(0), stopped = false, cur = null, quiet = 0, lastRead = 0, peak = -40;

  // Average down to 16 kHz, whatever rate the microphone runs at.
  const ratio = ctx.sampleRate / RATE;
  const down = x => {
    const all = new Float32Array(tail.length + x.length); all.set(tail); all.set(x, tail.length); const out = [];
    while (pos + ratio <= all.length) { let s = 0, n = 0; for (let i = Math.floor(pos); i < pos + ratio; i++) { s += all[i]; n++; } out.push(s / n); pos += ratio; }
    const keep = Math.floor(pos); tail = all.slice(keep); pos -= keep; return out;
  };
  const refresh = p => { const near = words.filter(w => w.at >= p.start - .25 && w.at <= p.end + .7); p.words = near.map((w, i) => ({ text: w.text, start: Math.max(p.start, w.at - .1), end: Math.min(p.end + .05, near[i + 1]?.at ?? p.end) })).filter(w => w.end > w.start); readPhrase(m, p, A.speaker, (a, b) => A.track.expression(a, b)); };
  tap.port.onmessage = ({ data }) => {
    if (stopped) return;
    const before = m.length; m.push(down(data)); m.clean(Math.max(0, before - 20)); const now = m.length * STEP; A.dur = now;
    for (let i = before; i < m.length; i++) {
      peak = Math.max(m.db[i], peak - .004); const talking = m.db[i] > Math.max(m.floor + 9, peak - 26, -55);
      if (talking) { quiet = 0; if (!cur) { cur = { start: i * STEP, end: i * STEP, words: [] }; cur.fresh = true; } cur.end = i * STEP; }
      else if (cur && (++quiet > 45 || (quiet > 18 && cur.end - cur.start > 4))) { if (A.phrases.includes(cur)) refresh(cur); cur = null; quiet = 0; }
    }
    if (now - lastRead > .2) {
      lastRead = now; if (m.f0.slice(-1500).filter(Boolean).length > 60) A.speaker = speakerStats(m, Math.max(0, m.length - 6000));
      if (cur && cur.end - cur.start > .3) { if (cur.fresh) { delete cur.fresh; A.phrases.push(cur); } refresh(cur); }
      else if (A.phrases.length && now - A.phrases.at(-1).end < 1.5) refresh(A.phrases.at(-1)); // words can arrive late
    }
  };

  let look = null, faceAt = 0; liveFace().then(f => look = f).catch(() => onNote('Face tracking could not load, so emotion is read from your voice only.'));
  const seeFace = () => { if (look && video.readyState > 1 && performance.now() - faceAt > 80) { faceAt = performance.now(); try { A.track.add(A.dur, look(video)); if (A.track.list.length > 6000) A.track.list.splice(0, 3000); } catch { look = null; } } };

  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition; let rec;
  if (Speech) {
    let seen = [];
    rec = new Speech(); rec.continuous = true; rec.interimResults = true; rec.lang = 'en-GB';
    rec.onresult = e => { for (let i = e.resultIndex; i < e.results.length; i++) { const tokens = e.results[i][0].transcript.trim().split(/\s+/).filter(Boolean), had = seen[i] ||= []; tokens.forEach((text, k) => { if (had[k]) had[k].text = text; else words.push(had[k] = { text, at: Math.max(words.at(-1)?.at + .05 || 0, A.dur - .4) }); }); while (had.length > tokens.length) { const w = had.pop(); words.splice(words.indexOf(w), 1); } } };
    rec.onend = () => { seen = []; if (!stopped) try { rec.start(); } catch {} };
    rec.onerror = e => { if (['not-allowed', 'service-not-allowed', 'audio-capture', 'language-not-supported'].includes(e.error)) { rec.onend = null; onNote('Live words are not available in this browser. Everything else still works, and words are added after you record.'); } };
    try { rec.start(); } catch {}
  } else onNote('Live words need Chrome, Edge or Safari. Everything else still works, and words are added after you record.');

  let recorder, parts = [];
  return {
    A, seeFace, get now() { return A.dur; },
    record() { const type = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t)); parts = []; recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 12e6, audioBitsPerSecond: 192e3 }); recorder.ondataavailable = e => e.data.size && parts.push(e.data); recorder.start(1000); },
    finish: () => new Promise(done => { recorder.onstop = () => done(new Blob(parts, { type: recorder.mimeType.split(';')[0] })); recorder.stop(); }),
    stop() { stopped = true; if (rec) { rec.onend = null; try { rec.abort(); } catch {} } stream.getTracks().forEach(t => t.stop()); ctx.close(); video.srcObject = null; }
  };
}
