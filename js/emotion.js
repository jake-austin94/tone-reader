// Turns the measurements into an emotion label and a plain-English line.
// This is a rule-based reading of tone, helped by facial expression when a face is visible.
// colour: phrase colour. face: [brow tilt left, brow tilt right, brow height, eyes, mouth curve, mouth open]
export const EMOTIONS = {
  Excited:   { colour: '#FFC229', face: [0, 0, .5, 'happy', 1, .8], font: 'loud' },
  Impressed: { colour: '#FF9A5C', face: [0, 0, .5, 'happy', .9, .25], font: 'round' },
  Happy:     { colour: '#FFA8A0', face: [0, 0, .2, 'happy', 1, 0], font: 'round' },
  Curious:   { colour: '#59C7F9', face: [-.1, .5, .7, 'dot', .25, 0], font: 'lean' },
  Surprised: { colour: '#C79BFF', face: [0, 0, 1, 'wide', 0, .7], font: 'loud' },
  Sceptical: { colour: '#8DB8FF', face: [.35, -.6, .4, 'half', -.15, 0], font: 'lean' },
  Annoyed:   { colour: '#FF6557', face: [.8, .8, -.2, 'dot', -.9, 0], font: 'heavy' },
  Resigned:  { colour: '#B7C1CC', face: [-.4, -.4, .1, 'half', -.35, 0], font: 'plain' },
  Serious:   { colour: '#D3C5A5', face: [.3, .3, 0, 'dot', -.05, 0], font: 'plain' },
  Confident: { colour: '#5BD69A', face: [.15, .15, .2, 'dot', .55, 0], font: 'heavy' },
  Calm:      { colour: '#84D9D2', face: [0, 0, .1, 'shut', .4, 0], font: 'plain' },
  Hesitant:  { colour: '#E2B7D8', face: [-.6, -.6, .4, 'dot', -.25, .1], font: 'lean' }
};
const clip = (v, a = 1.5) => Math.max(-a, Math.min(a, v || 0)), up = v => Math.max(0, v), down = v => Math.max(0, -v);

export function readEmotion(x, wpm, face) {
  const p = clip(x.pitch / 3), l = clip(x.loud / 4.5), r = clip((x.range - 5) / 4.5), f = clip(x.final / 2.6),
    s = clip((wpm - 135) / 55), d = clip((x.stretch - 1.2) / .8), g = face || {};
  const smile = g.smile || 0, brow = g.browUp || 0, frown = g.browDown || 0, sad = g.mouthDown || 0, jaw = g.jaw || 0, tilt = g.browSkew || 0, nose = g.sneer || 0;
  const score = {
    Excited: .85 * p + .85 * l + .55 * r + .25 * s + .7 * smile + .3 * jaw - .5 * down(f) * .4 - .35,
    Impressed: .35 * p + .3 * l + .3 * r + .75 * up(d) - .3 * s + .8 * smile + .35 * brow - .35,
    Happy: .3 * p + 1.5 * smile - .25 * Math.abs(l) + .15 * r - .25,
    Curious: .95 * up(f) + .2 * p - .3 * l + .6 * brow - .5 * frown - .2,
    Surprised: .75 * p + .55 * r + 1.1 * brow + .5 * jaw - .3 * up(d) - .55,
    Sceptical: .75 * up(f) - .3 * p + .3 * r + .7 * frown + .8 * tilt - .5 * smile - .2,
    Annoyed: -.3 * p + .35 * l - .4 * r + .55 * down(f) + 1.0 * frown + .6 * nose - .9 * smile - .3,
    Resigned: -.6 * p - .6 * l - .4 * r + .45 * down(f) - .2 * s + .5 * sad - .6 * smile - .2,
    Serious: -.35 * p + .15 * l - .5 * r + .25 * down(f) + .35 * frown - .5 * smile - .05,
    Confident: .45 * l + .35 * down(f) + .2 * r + .2 * s + .15 * smile - .3 * frown - .3 * up(f) + .02,
    Calm: .3 - .35 * Math.abs(p) - .45 * Math.abs(l) - .35 * up(r) - .35 * Math.abs(f) - .15 * s - .5 * frown,
    Hesitant: -.5 * l + .3 * up(f) - .55 * s - .25 * r + .15 * brow + .1 * up(d) - .3
  };
  const e = Object.entries(score).map(([k, v]) => [k, Math.exp(v * 2.6)]), sum = e.reduce((a, b) => a + b[1], 0);
  const ranked = e.map(([k, v]) => ({ name: k, share: v / sum })).sort((a, b) => b.share - a.share);
  return { top: ranked[0].name, share: ranked[0].share, second: ranked[1].name, close: ranked[1].share > ranked[0].share * .72 };
}

const quote = w => `“${w.text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')}”`;
function act(w, all) {
  const x = w.x, L = all.reduce((a, b) => a + b.x.loud, 0) / all.length, louder = x.loud - L;
  if (x.stretch > 2 && x.dur > .45) return louder > 1.5 ? 'is stretched out in a big swell' : 'is stretched out';
  if (x.move > 2) return x.move > 5 ? 'curves sharply upward' : 'turns upward';
  if (x.move < -2) return louder < -1.5 ? 'trails away' : x.move < -5 ? 'drops away sharply' : 'falls';
  if (x.pitch > 3) return louder > 1 ? 'jumps out higher and louder' : 'lifts higher';
  if (x.pitch < -3) return louder > 1 ? 'lands low and firm' : 'dips low';
  if (louder > 2) return 'lands louder';
  if (louder < -2) return 'comes in softer';
  return 'stays level';
}
const also = r => r.close ? ` Also reads as ${r.second.toLowerCase()}.` : '';

export function describe(p, read) {
  const x = p.x, W = p.words;
  if (!W.length) {
    const h = x.pitch > 2 ? 'High pitch' : x.pitch < -2 ? 'Low pitch' : 'Mid pitch', l = x.loud > 2 ? 'louder than usual' : x.loud < -2 ? 'softer than usual' : 'normal volume';
    return `${h}, ${l}, ${x.final > 1.5 ? 'turning up' : x.final < -1.5 ? 'dropping' : 'level'} at the end.` + also(read);
  }
  const hero = W[p.hero] || W[0];
  if (W.length === 1) return `${quote(hero)} ${act(hero, W)}, ${x.loud > 2 ? 'louder' : x.loud < -2 ? 'softer' : 'about as loud'} ${Math.abs(x.loud) > 2 ? 'than' : 'as'} your usual voice.` + also(read);
  let other = W.at(-1); if (other === hero) other = W[0];
  const [a, b] = other.start < hero.start ? [other, hero] : [hero, other], i = W.indexOf(b), gap = b.start - W[i - 1].end;
  const va = act(a, W), vb = act(b, W);
  if (va === vb) return `${quote(a)} and ${quote(b)} both ${va.replace(/^is /, 'are ').replace(/^(\w+?)s\b/, (m, v) => m === 'is' ? 'are' : v)}.` + also(read);
  return `${quote(a)} ${va}, then ${quote(b)} ${vb}${gap > .18 ? ' after a small pause' : ''}.` + also(read);
}
