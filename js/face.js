// Finds the face: where to point the marker, how to frame the shot, and what the expression is doing.
const V = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0';
const makers = {};
const load = mode => makers[mode] ||= (async () => {
  const { FaceLandmarker, FilesetResolver } = await import(V + '/vision_bundle.mjs'), files = await FilesetResolver.forVisionTasks(V + '/wasm');
  const make = delegate => FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: new URL('../models/face_landmarker.task', import.meta.url).href, delegate }, runningMode: mode, numFaces: 1, outputFaceBlendshapes: true });
  try { return await make('GPU'); } catch { return await make('CPU'); }
})();
function read(r) {
  const p = r.faceLandmarks?.[0]; if (!p) return null;
  const b = Object.fromEntries((r.faceBlendshapes?.[0]?.categories || []).map(c => [c.categoryName, c.score])), two = k => ((b[k + 'Left'] || 0) + (b[k + 'Right'] || 0)) / 2;
  const left = p[205].x < p[425].x ? p[205] : p[425]; // the cheek nearest the pitch card
  return { x: left.x, y: left.y, cx: p[1].x, cy: p[1].y, smile: two('mouthSmile'), mouthDown: two('mouthFrown'), browDown: two('browDown'), jaw: b.jawOpen || 0, sneer: two('noseSneer'),
    browUp: Math.max(b.browInnerUp || 0, two('browOuterUp')), browSkew: Math.abs((b.browOuterUpLeft || 0) - (b.browOuterUpRight || 0)) };
}
export async function liveFace() { const m = await load('VIDEO'); let last = 0; return video => { const now = Math.max(last + 1, performance.now()); last = now; return read(m.detectForVideo(video, now)); }; }
export async function stillFace() { const m = await load('IMAGE'); return canvas => read(m.detect(canvas)); }

const KEYS = ['smile', 'mouthDown', 'browDown', 'jaw', 'sneer', 'browUp', 'browSkew'];
export class FaceTrack {
  constructor(list = []) { this.list = list; }
  add(t, f) { if (f) this.list.push({ t, ...f }); }
  at(t) {
    const L = this.list; if (!L.length) return null;
    let i = 0, j = L.length; while (i < j) { const k = (i + j) >> 1; if (L[k].t < t) i = k + 1; else j = k; }
    const a = L[Math.max(0, i - 1)], b = L[Math.min(L.length - 1, i)]; if (Math.min(Math.abs(a.t - t), Math.abs(b.t - t)) > .6) return null;
    const k = b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 0; return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
  }
  focus() { const L = this.list; if (!L.length) return null; const m = k => { const s = L.map(f => f[k]).sort((a, b) => a - b); return s[s.length >> 1]; }; return { x: m('cx'), y: m('cy') }; }
  // Expression over a phrase, part absolute and part compared with this person's usual face.
  expression(a, b) {
    const L = this.list, s = L.filter(f => f.t >= a - .1 && f.t <= b + .1); if (!s.length) return null;
    const avg = (list, k) => list.reduce((x, f) => x + f[k], 0) / list.length;
    return Object.fromEntries(KEYS.map(k => { const v = avg(s, k), base = L.length > 20 ? avg(L, k) : 0; return [k, v * .5 + Math.max(0, v - base * .8) * .7]; }));
  }
}
