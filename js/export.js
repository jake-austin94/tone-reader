// Renders every frame and writes an MP4 with the original sound.
import { drawFrame, SIZES } from './draw.js';
export const media = () => import('https://cdn.jsdelivr.net/npm/mediabunny@1.66.7/dist/bundles/mediabunny.min.mjs');
const FPS = 30;

export async function openVideo(blob, options = {}) {
  const M = await media(), input = new M.Input({ formats: M.ALL_FORMATS, source: new M.BlobSource(blob) }), track = await input.getPrimaryVideoTrack();
  if (!track || !await track.canDecode()) return null;
  return new M.CanvasSink(track, options);
}

export async function exportVideo({ blob, video, audio, A, look, format, onProgress, signal }) {
  const M = await media(), [W, H] = SIZES[format], canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const c = canvas.getContext('2d', { alpha: false }), sink = video ? await openVideo(blob, { poolSize: 2 }).catch(() => null) : null;
  if (!globalThis.VideoEncoder) throw new Error('This browser cannot make video files. Use an up-to-date Chrome, Edge or Safari.');
  const fmt = new M.Mp4OutputFormat({ fastStart: 'in-memory' }), out = new M.Output({ format: fmt, target: new M.BufferTarget() });
  const vc = await M.getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], { width: W, height: H }), ac = await M.getFirstEncodableAudioCodec(['aac', 'opus', 'mp3'], { numberOfChannels: audio.numberOfChannels, sampleRate: audio.sampleRate });
  if (!vc) throw new Error('This browser has no video encoder for this size. Try Chrome or Safari on your Mac.');
  const vs = new M.CanvasSource(canvas, { codec: vc, bitrate: 11e6 }), as = ac && new M.AudioBufferSource({ codec: ac, bitrate: 192e3 });
  out.addVideoTrack(vs, { frameRate: FPS }); if (as) out.addAudioTrack(as);
  await out.start();
  const n = Math.max(1, Math.floor(A.dur * FPS)), rate = audio.sampleRate; let sent = 0;
  const sound = async until => { // one second at a time, just ahead of the picture
    while (as && sent < audio.length && sent / rate < until) {
      const len = Math.min(rate, audio.length - sent), part = new AudioBuffer({ length: len, sampleRate: rate, numberOfChannels: audio.numberOfChannels });
      for (let ch = 0; ch < audio.numberOfChannels; ch++) part.copyToChannel(audio.getChannelData(ch).subarray(sent, sent + len), ch);
      await as.add(part); sent += len;
    }
  };
  const seek = t => new Promise(done => { const ok = () => { clearTimeout(id); video.removeEventListener('seeked', ok); done(); }, id = setTimeout(ok, 1500); video.addEventListener('seeked', ok); video.currentTime = t; });
  const frames = sink?.canvasesAtTimestamps((function* () { for (let i = 0; i < n; i++) yield i / FPS; })());
  let shot = null;
  try {
    for (let i = 0; i < n; i++) {
      if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
      const t = i / FPS;
      if (frames) { const f = (await frames.next()).value; if (f) shot = { src: f.canvas, w: f.canvas.width, h: f.canvas.height }; }
      else if (video) { await seek(t); shot = { src: video, w: video.videoWidth, h: video.videoHeight }; }
      drawFrame(c, format, A, t, shot, look, A.track?.at(t)); await sound(t + 1); await vs.add(t, 1 / FPS);
      if (i % 5 === 0) { onProgress(i / n); await new Promise(r => setTimeout(r)); }
    }
    await sound(Infinity); await out.finalize();
  } catch (e) { await frames?.return?.(); await out.cancel().catch(() => {}); throw e; }
  onProgress(1);
  return { blob: new Blob([out.target.buffer], { type: 'video/mp4' }), codec: vc, audio: ac };
}
