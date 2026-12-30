import { measure, resample, buildPhrases, tidyWords, layWords, readPhrase, STEP, BANDS } from './analyse.js';
import { EMOTIONS } from './emotion.js';
import { drawFrame, loadFonts, SIZES, phraseAt, ball } from './draw.js';
import { FaceTrack, stillFace } from './face.js';
import { openVideo, exportVideo } from './export.js';
import { startLive } from './live.js';

const $ = id => document.getElementById(id), video = $('video'), view = $('view'), c = view.getContext('2d', { alpha: false });
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
let mode = 'start', format = 'vertical', A = null, blob = null, audio = null, hasPicture = false, live = null, recording = 0, name = 'video', url = null, job = 0, exporting = null;
const look = { hook: '', cards: true, captions: true, theme: 'light', safe: true, focus: null };
try { Object.assign(look, JSON.parse(localStorage.getItem('tone-look') || '{}')); } catch {}
const saveLook = () => { try { const { hook, focus, ...keep } = look; localStorage.setItem('tone-look', JSON.stringify(keep)); } catch {} };
const PLAY = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 2.5v15l12-7.5z"/></svg>', PAUSE = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 3h4v14H4zM12 3h4v14h-4z"/></svg>';
const clock = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

function show(next) {
  mode = next; for (const [id, on] of [['start', next === 'start'], ['busy', next === 'busy'], ['work', next === 'edit' || next === 'live'], ['again', next !== 'start'], ['editor', next === 'edit'], ['player', next === 'edit'], ['recbar', next === 'live']]) $(id).hidden = !on;
  scrollTo(0, 0);
}
function tell(text) { $('note').textContent = text || ''; $('note').hidden = !text; }
function setFormat(f) { format = f; [view.width, view.height] = SIZES[f]; $('work').classList.toggle('is-wide', f === 'wide'); document.querySelectorAll('[data-format]').forEach(b => b.setAttribute('aria-pressed', b.dataset.format === f)); if (!exporting) $('export').textContent = `Export ${f === 'wide' ? 'widescreen' : 'vertical'} video`; paint(); }

/* ---------- the running preview ---------- */
let last = -1;
function paint() {
  if (mode === 'edit' && A) {
    const t = Math.min(video.currentTime, A.dur);
    const v = hasPicture && video.readyState > 1 ? { src: video, w: video.videoWidth, h: video.videoHeight } : null;
    drawFrame(c, format, A, t, v, look, A.track.at(t));
    if (document.activeElement !== $('seek') || !video.paused) $('seek').value = t; $('clock').textContent = `${clock(t)} / ${clock(A.dur)}`;
    const now = A.phrases.indexOf(phraseAt(A, t)); if (now !== last) { last = now; document.querySelectorAll('.phrase').forEach((el, i) => el.dataset.now = i === now); }
  } else if (mode === 'live' && live) {
    live.seeFace(); const f = live.A.track.at(live.now), v = video.readyState > 1 ? { src: video, w: video.videoWidth, h: video.videoHeight, mirror: true } : null, aim = live.A.track.list.slice(-40);
    if (aim.length) { const x = 1 - aim.reduce((a, q) => a + q.cx, 0) / aim.length, y = aim.reduce((a, q) => a + q.cy, 0) / aim.length; look.focus = look.focus ? { x: look.focus.x * .92 + x * .08, y: look.focus.y * .92 + y * .08 } : { x, y }; }
    drawFrame(c, format, live.A, live.now, v, look, f && { x: 1 - f.x, y: f.y }, true);
    if (recording) $('recclock').textContent = clock((performance.now() - recording) / 1000);
  } else if (mode === 'start') demo();
}

/* ---------- reading a file ---------- */
const STEPS = [['listen', 'Measuring your voice'], ['face', 'Following your face'], ['words', 'Writing down the words']];
function step(id, state, part, text) {
  const li = $('step-' + id); li.dataset.s = state; const bar = li.querySelector('progress'); bar.hidden = state !== 'on'; if (part === null) bar.removeAttribute('value'); else bar.value = part || 0;
  li.querySelector('small').textContent = text || (state === 'done' ? 'Done' : '');
}
let worker;
const transcribe = samples => new Promise((done, fail) => {
  worker ||= new Worker(new URL('./words.worker.js', import.meta.url), { type: 'module' });
  worker.onerror = e => { worker = null; fail(new Error(e.message || 'The speech model could not start')); };
  worker.onmessage = ({ data: d }) => { if (d.words) done(d.words); else if (d.error) fail(new Error(d.error)); else if (d.working) step('words', 'on', null, 'Listening back to what you said'); else if (d.total) step('words', 'on', d.loaded / d.total, `Getting the speech model, first time only: ${Math.round(d.loaded / 1e6)} of ${Math.round(d.total / 1e6)} MB`); };
  worker.postMessage(samples);
});

async function followFace(dur, mine) {
  const track = new FaceTrack(), see = await stillFace(), every = dur > 90 ? .25 : .1, times = []; for (let t = 0; t < dur; t += every) times.push(t);
  let sink = null; try { sink = await openVideo(blob, { width: 640, poolSize: 1 }); } catch {}
  if (sink) { let i = 0; for await (const f of sink.canvasesAtTimestamps(times)) { if (mine !== job) return track; if (f) track.add(times[i], see(f.canvas)); if (++i % 4 === 0) { step('face', 'on', i / times.length); await new Promise(r => setTimeout(r)); } } }
  else { const k = document.createElement('canvas'); k.width = 640; k.height = Math.round(640 * video.videoHeight / video.videoWidth); const kc = k.getContext('2d');
    for (const [i, t] of times.entries()) { if (mine !== job) return track; await new Promise(r => { const id = setTimeout(r, 1200); video.onseeked = () => { clearTimeout(id); r(); }; video.currentTime = t; }); kc.drawImage(video, 0, 0, k.width, k.height); track.add(t, see(k)); step('face', 'on', i / times.length); } video.onseeked = null; }
  return track;
}

async function open(file, title) {
  const mine = ++job; video.pause(); video.autoplay = false; blob = file; name = (title || file.name || 'video').replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'video'; A = null; tell(''); $('exportNote').textContent = '';
  $('steps').innerHTML = STEPS.map(([id, t]) => `<li id="step-${id}"><span>${t}</span><progress max="1" value="0" hidden></progress><small></small></li>`).join(''); show('busy');
  const notes = [];
  try {
    if (url) URL.revokeObjectURL(url); url = URL.createObjectURL(file); video.srcObject = null; video.muted = false; video.src = url;
    const ready = new Promise((ok, no) => { video.onloadeddata = ok; video.onerror = () => no(new Error('This browser cannot play that file. Try an MP4, or open the app in Safari or Chrome.')); setTimeout(ok, 6000); }); video.load();
    step('listen', 'on', null);
    const ctx = new AudioContext(); try { audio = await ctx.decodeAudioData(await file.arrayBuffer()); } catch { throw new Error('No readable sound was found in that file, so there is nothing to measure.'); } finally { ctx.close(); }
    await ready; if (mine !== job) return; hasPicture = video.videoWidth > 0;
    const samples = await resample(audio), m = await measure(samples, p => step('listen', 'on', p)); if (mine !== job) return; step('listen', 'done');
    let track = new FaceTrack();
    if (hasPicture) { step('face', 'on', null, 'Getting the face model'); try { track = await followFace(audio.duration, mine); step('face', 'done', 0, track.list.length ? 'Done' : 'No face found, so emotion is read from the voice only'); } catch (e) { console.warn(e); step('face', 'done', 0, 'Skipped'); notes.push('Face tracking could not load, so emotion is read from the voice only.'); } } else step('face', 'done', 0, 'No picture in this file');
    if (mine !== job) return;
    let words = []; step('words', 'on', null, 'Getting the speech model');
    try { words = tidyWords(m, await transcribe(samples)); if (!words.length) notes.push('No words were heard. You can type them in under each phrase.'); } catch (e) { console.warn(e); notes.push('The speech model could not load, so there are no captions yet. Check your connection and try again, or type the words in under each phrase.'); }
    if (mine !== job) return; step('words', 'done');
    const face = (a, b) => track.expression(a, b); A = { m, dur: audio.duration, track, face, ...buildPhrases(m, words, face) };
    look.focus = track.focus(); $('seek').max = A.dur; video.pause(); video.currentTime = 0; last = -1; list(); show('edit'); setFormat(format); tell(notes.join(' '));
  } catch (e) { if (mine !== job) return; show('start'); alertStart(e.message); }
}
function alertStart(text) { let p = $('startNote'); if (!p) { p = document.createElement('p'); p.id = 'startNote'; p.className = 'notice'; p.setAttribute('role', 'alert'); document.querySelector('.intro').append(p); } p.textContent = text; p.hidden = !text; }

/* ---------- editing phrases ---------- */
const reread = p => readPhrase(A.m, p, A.speaker, A.face);
function list() {
  const box = $('phrases'); box.textContent = ''; last = -1;
  if (!A.phrases.length) { box.innerHTML = '<p class="small">No speech was found in this clip.</p>'; return; }
  A.phrases.forEach((p, i) => {
    const el = document.createElement('div'); el.className = 'phrase';
    el.innerHTML = `<div class="top"><span class="swatch"></span><select aria-label="Emotion for phrase ${i + 1}">${Object.keys(EMOTIONS).map(e => `<option>${e}</option>`).join('')}</select><button type="button" aria-label="Go to ${clock(p.start)}">${clock(p.start)} ›</button></div><div class="words" role="group" aria-label="Hero word"></div><details><summary>Edit words and note</summary><div><label class="field">Words<input type="text"></label><label class="field">Note on screen<textarea rows="2"></textarea></label><div class="row"></div></div></details>`;
    const sel = el.querySelector('select'), sw = el.querySelector('.swatch'), words = el.querySelector('.words'), text = el.querySelector('input'), note = el.querySelector('textarea'), row = el.querySelector('.row');
    const actions = () => { row.textContent = '';
    const act = (label, run) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'link'; b.textContent = label; b.onclick = () => { run(); list(); }; row.append(b); };
    const fresh = (ws, a, b) => reread({ words: ws, start: a, end: b });
    if (A.phrases[i + 1]) act('Join with next', () => { const q = A.phrases[i + 1]; A.phrases.splice(i, 2, fresh([...p.words, ...q.words], p.start, q.end)); });
    if (p.words.length > 1) act('Split at hero word', () => { const k = p.hero || 1, a = p.words.slice(0, k), b = p.words.slice(k); A.phrases.splice(i, 1, fresh(a, p.start, a.at(-1).end), fresh(b, b[0].start, p.end)); }); };
    const fill = () => {
      actions();
      sel.value = p.emotion; sw.style.background = EMOTIONS[p.emotion].colour; note.value = p.note; text.value = p.words.map(w => w.text).join(' '); words.textContent = '';
      p.words.forEach((w, k) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = w.text; b.setAttribute('aria-pressed', k === p.hero); b.onclick = () => { p.hero = k; p.heroSet = true; reread(p); fill(); words.children[k].focus(); }; words.append(b); });
    };
    sel.onchange = () => { p.emotion = sel.value; p.emotionSet = true; fill(); };
    note.oninput = () => { p.note = note.value; p.noteSet = true; };
    text.onchange = () => { const list = text.value.trim().split(/\s+/).filter(Boolean); if (list.length === p.words.length) list.forEach((t, k) => p.words[k].text = t); else { p.words = layWords(A.m, text.value, p.start, p.end); p.heroSet = false; } reread(p); fill(); };
    el.querySelector('.top button').onclick = () => { video.currentTime = p.start + .02; };
    fill(); box.append(el);
  });
}

/* ---------- controls ---------- */
$('choose').onclick = () => $('file').click();
$('file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) open(f); };
addEventListener('dragover', e => { e.preventDefault(); if (mode === 'start') document.body.classList.add('drag'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('drag'); });
addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('drag'); const f = e.dataTransfer.files[0]; if (f && mode === 'start') open(f); });
document.querySelectorAll('[data-format]').forEach(b => b.onclick = () => setFormat(b.dataset.format));
const toggle = () => { if (mode === 'edit' && !exporting) { if (video.paused) { if (video.currentTime >= A.dur - .05) video.currentTime = 0; video.play(); } else video.pause(); } };
$('play').innerHTML = PLAY; $('play').onclick = view.onclick = toggle;
video.onplay = () => { $('play').innerHTML = PAUSE; $('play').setAttribute('aria-label', 'Pause'); }; video.onpause = video.onended = () => { $('play').innerHTML = PLAY; $('play').setAttribute('aria-label', 'Play'); };
$('seek').oninput = e => { video.currentTime = +e.target.value; };
addEventListener('keydown', e => { if (e.code === 'Space' && mode === 'edit' && !e.target.closest('input,textarea,select,button,summary')) { e.preventDefault(); toggle(); } });
$('hook').oninput = e => look.hook = e.target.value;
for (const id of ['cards', 'captions', 'safe']) { $(id).checked = look[id]; $(id).onchange = e => { look[id] = e.target.checked; saveLook(); }; }
$('dark').checked = look.theme === 'dark'; $('dark').onchange = e => { look.theme = e.target.checked ? 'dark' : 'light'; saveLook(); };
function reset() { job++; exporting?.abort(); if (live) { live.stop(); live = null; } recording = 0; look.focus = null; video.pause(); if (mode !== 'busy' || !video.srcObject) { video.removeAttribute('src'); video.load(); } A = null; if (worker && mode === 'busy') { worker.terminate(); worker = null; } alertStart(''); show('start'); }
$('again').onclick = $('stopBusy').onclick = reset;

/* ---------- camera ---------- */
$('camera').onclick = async () => {
  alertStart('');
  if (!navigator.mediaDevices?.getUserMedia) return alertStart('The camera only works when the app is opened from a web address starting with https.');
  $('camera').disabled = true;
  try { video.removeAttribute('src'); tell(''); look.focus = null; live = await startLive(video, tell); $('rec').textContent = 'Record'; $('recclock').textContent = 'Live reading is on'; show('live'); setFormat(format); }
  catch (e) { alertStart(e.name === 'NotAllowedError' ? 'The camera or microphone is blocked. Allow both for this page in your browser, then try again.' : e.name === 'NotFoundError' ? 'No camera and microphone were found on this device.' : 'The camera could not start: ' + e.message); }
  $('camera').disabled = false;
};
$('rec').onclick = async () => {
  if (!recording) { live.record(); recording = performance.now(); $('rec').textContent = 'Stop and read it'; return; }
  recording = 0; $('rec').disabled = true; const clip = await live.finish(); live.stop(); live = null; $('rec').disabled = false; look.focus = null; open(clip, 'Recording');
};

/* ---------- export ---------- */
$('export').onclick = async () => {
  if (exporting) { exporting.abort(); return; }
  video.pause(); exporting = new AbortController(); const f = format, at = video.currentTime; $('export').textContent = 'Stop export'; $('prog').hidden = false; $('prog').value = 0; $('exportNote').textContent = 'Keep this tab open.';
  document.querySelectorAll('[data-format]').forEach(b => b.disabled = true);
  try {
    await loadFonts();
    const r = await exportVideo({ blob, video: hasPicture ? video : null, audio, A, look: { ...look }, format: f, signal: exporting.signal, onProgress: p => { $('prog').value = p; $('exportNote').textContent = `Keep this tab open. ${Math.round(p * 100)}%`; } });
    const a = document.createElement('a'), file = `${name} - ${f === 'wide' ? 'widescreen' : 'vertical'}.mp4`; a.href = URL.createObjectURL(r.blob); a.download = file; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4);
    $('exportNote').textContent = `Saved to your downloads as ${file}.` + (r.codec !== 'avc' || r.audio !== 'aac' ? ' This browser used a format Instagram may refuse. Export from Safari or Chrome on your Mac for a standard one.' : '');
  } catch (e) { console.warn(e); $('exportNote').textContent = e.name === 'AbortError' ? 'Export stopped.' : 'Export failed: ' + e.message; }
  exporting = null; $('prog').hidden = true; document.querySelectorAll('[data-format]').forEach(b => b.disabled = false); if (hasPicture && A) video.currentTime = at; setFormat(format);
};

/* ---------- the moving example on the first screen ---------- */
const D = $('demo').getContext('2d', { alpha: false }), head = document.createElement('canvas'); head.width = 1280; head.height = 720; const hc = head.getContext('2d');
const sample = (() => {
  const m = { f0: [], db: [], bands: [], length: 0 }, plan = [[.3, 1.7, 'Excited', [['Yes', 330, 280], ['finally', 380, 290]], 0, '“Yes” jumps out higher and louder, then “finally” falls.', 96], [2.2, 3.9, 'Sceptical', [['Are', 190, 180], ['you', 185, 200], ['sure', 210, 340]], 2, '“Are” stays level, then “sure” curves sharply upward.', 106], [4.4, 6, 'Annoyed', [['Not', 200, 190], ['again', 185, 150]], 1, '“Not” lands louder, then “again” drops away sharply.', 75]];
  const phrases = plan.map(([start, end, emotion, w, hero, note, wpm]) => { const d = (end - start) / w.length; return { start, end, emotion, hero, note, wpm, words: w.map(([text, a, b], i) => ({ text, a, b, start: start + i * d, end: start + (i + .86) * d })) }; });
  for (let i = 0; i < 660; i++) { const t = i * STEP, w = phrases.flatMap(p => p.words).find(w => t >= w.start && t < w.end), k = w ? (t - w.start) / (w.end - w.start) : 0, e = w ? Math.sin(Math.PI * Math.min(1, k * 1.1 + .05)) : 0; m.f0.push(w && k > .06 && k < .95 ? w.a + (w.b - w.a) * k + 5 * Math.sin(i / 3) : 0); m.db.push(w ? -34 + 20 * e + 2 * Math.sin(i * 1.7) : -58); for (let b = 0; b < BANDS; b++) m.bands.push(w ? Math.max(0, e * (.9 - Math.abs(b - 5 - 3 * Math.sin(i / 16)) * .07 + .16 * Math.sin(b * 2.1 + i / 7))) : 0); }
  m.length = 660; return { m, dur: 6.6, phrases, speaker: { pitch: 215 } };
})();
let shown = -1;
function demo() {
  const t = still ? 3.7 : (performance.now() / 1000) % 6.6; if (still && shown === document.fonts.status) return; shown = document.fonts.status;
  const p = phraseAt(sample, t), level = Math.max(0, (sample.m.db[Math.floor(t / STEP)] + 50) / 40); hc.fillStyle = '#2B3A42'; hc.fillRect(0, 0, 1280, 720); ball(hc, 640, 330 - level * 14, 205, p.emotion);
  drawFrame(D, 'vertical', sample, t, { src: head, w: 1280, h: 720 }, { ...look, hook: 'Three ways to say it, read from the voice alone', theme: 'light', cards: true, captions: true, focus: null }, { x: .4, y: .5 });
}
loadFonts(); show('start');
(function loop() { if (!exporting) paint(); requestAnimationFrame(loop); })();

