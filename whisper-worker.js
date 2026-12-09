// Runs the Whisper speech model in the background so the page never freezes.
import { pipeline, env, AutoProcessor, AutoModelForAudioFrameClassification } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.1';

env.allowLocalModels = false;

let asr = null;
let loadedKey = '';
let loading = null;

async function gpuInfo() {
  try {
    if (!self.navigator || !navigator.gpu) return null;
    const a = await navigator.gpu.requestAdapter();
    if (!a) return null;
    return { f16: a.features.has('shader-f16') };
  } catch { return null; }
}

function progress(p) {
  postMessage({
    type: 'progress',
    status: p.status, file: p.file || '',
    loaded: p.loaded || 0, total: p.total || 0, progress: p.progress || 0,
  });
}

async function load(model, wantGpu) {
  const key = model + '|' + wantGpu;
  if (asr && loadedKey === key) return;
  if (loading && loading.key === key) return loading.p;
  const p = (async () => {
    if (asr) { try { await asr.dispose(); } catch {} asr = null; loadedKey = ''; }
    const big = /large/.test(model);
    const gpu = wantGpu ? await gpuInfo() : null;
    let device = 'wasm';
    let opts = { device: 'wasm', dtype: 'q8', progress_callback: progress };
    if (gpu && (!big || gpu.f16)) {
      device = 'webgpu';
      opts = {
        device: 'webgpu',
        dtype: { encoder_model: gpu.f16 ? 'fp16' : 'fp32', decoder_model_merged: 'q4' },
        progress_callback: progress,
      };
    }
    try {
      asr = await pipeline('automatic-speech-recognition', model, opts);
    } catch (e) {
      if (device === 'wasm') throw e;
      device = 'wasm';
      asr = await pipeline('automatic-speech-recognition', model,
        { device: 'wasm', dtype: 'q8', progress_callback: progress });
    }
    // Warm up so the first real caption is quick.
    try { await asr(new Float32Array(16000), {}); } catch {}
    loadedKey = key;
    postMessage({ type: 'ready', model, device });
  })();
  loading = { key, p };
  try { await p; } finally { loading = null; }
}

self.onmessage = async (ev) => {
  const m = ev.data;
  try {
    if (m.type === 'load') {
      await load(m.model, m.gpu);
      postMessage({ type: 'loaded', id: m.id });
    } else if (m.type === 'transcribe') {
      await load(m.model, m.gpu);
      if (/moonshine/i.test(m.model)) { // Moonshine: fast, English, text only
        // cap how much it may write (~5 words a second) so it can't loop on noise
        const out = await asr(m.audio, { max_new_tokens: Math.ceil(m.audio.length / 16000 * 6.5) + 4, repetition_penalty: 1.15, no_repeat_ngram_size: 4 });
        postMessage({ type: 'result', id: m.id, text: out.text || '', chunks: [] });
        return;
      }
      const english = m.model.endsWith('.en');
      const o = { return_timestamps: !!m.timestamps };
      if (!english) {
        o.task = m.task === 'translate' ? 'translate' : 'transcribe';
        if (m.language && m.language !== 'auto') o.language = m.language;
      }
      const out = await asr(m.audio, o);
      postMessage({ type: 'result', id: m.id, text: out.text || '', chunks: out.chunks || [] });
    } else if (m.type === 'diarize') {
      postMessage({ type: 'result', id: m.id, segments: await diarize(m.audio) });
    }
  } catch (e) {
    postMessage({ type: 'error', id: m.id, message: String(e && e.message || e) });
  }
};

// Who is talking: pyannote segmentation (small, ~6 MB). Returns [{start, end, speaker}].
let dz = null;
async function diarize(audio) {
  if (!dz) {
    const id = 'onnx-community/pyannote-segmentation-3.0';
    dz = {
      proc: await AutoProcessor.from_pretrained(id),
      model: await AutoModelForAudioFrameClassification.from_pretrained(id, { dtype: 'fp32', device: 'wasm' }),
    };
  }
  const labels = dz.model.config.id2label || {};
  const out = [];
  const win = 16000 * 600; // 10 minutes at a time
  for (let s = 0; s < audio.length; s += win) {
    const part = audio.subarray(s, Math.min(audio.length, s + win));
    const inputs = await dz.proc(part);
    const { logits } = await dz.model(inputs);
    const segs = dz.proc.post_process_speaker_diarization(logits, part.length)[0];
    for (const g of segs) {
      const name = String(labels[g.id] ?? g.id);
      if (/no.?speaker/i.test(name)) continue;
      out.push({ start: g.start + s / 16000, end: g.end + s / 16000, speaker: name.split('+')[0], confidence: g.confidence });
    }
  }
  return out;
}
