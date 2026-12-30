// Speech to text, on this device. The model downloads once (about 80 MB) and the browser keeps it.
import { pipeline } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';
let ready;
onmessage = async ({ data }) => {
  try {
    const parts = {};
    ready ||= pipeline('automatic-speech-recognition', 'onnx-community/whisper-base_timestamped', {
      device: 'wasm', dtype: 'q8',
      progress_callback: p => { if (p.status === 'progress' && p.total) { parts[p.file] = [p.loaded, p.total]; const s = Object.values(parts).reduce((a, b) => [a[0] + b[0], a[1] + b[1]], [0, 0]); postMessage({ loaded: s[0], total: s[1] }); } }
    });
    const run = await ready; postMessage({ working: true });
    const out = await run(data, { return_timestamps: 'word', chunk_length_s: 30, stride_length_s: 5, language: 'english', task: 'transcribe' });
    const words = [];
    for (const c of out.chunks || []) {
      const text = c.text.trim(); if (!text || /^[\[(].*[\])]$/.test(text)) continue;
      const start = c.timestamp[0] ?? words.at(-1)?.end ?? 0; words.push({ text, start, end: c.timestamp[1] ?? start + .35 });
    }
    postMessage({ words });
  } catch (e) { ready = null; postMessage({ error: String(e?.message || e) }); }
};
