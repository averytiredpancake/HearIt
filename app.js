// HearIt Captions: live captions, audio file transcription, and speech-to-text.
const $ = (s) => document.querySelector(s);
const SR16 = 16000;

/* ---------------- small helpers ---------------- */
let toastTimer;
function toast(msg, ms = 3500) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), ms);
}
function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('Copied'); }
  catch { toast('Could not copy. Select the text and press Ctrl+C.'); }
}
const mb = (b) => (b / 1048576).toFixed(0) + ' MB';
const clock = (s) => { s = Math.max(0, s); const m = Math.floor(s / 60), x = Math.floor(s % 60); return `${m}:${String(x).padStart(2, '0')}`; };
const srtTime = (s) => {
  const ms = Math.round(s * 1000), h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60,
    sec = Math.floor(ms / 1000) % 60, r = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')},${String(r).padStart(3, '0')}`;
};
const LANG_TAG = { en: 'en-US', es: 'es-ES', fr: 'fr-FR', de: 'de-DE', pt: 'pt-BR', ja: 'ja-JP', ko: 'ko-KR', zh: 'zh-CN', hi: 'hi-IN', ar: 'ar-SA', ru: 'ru-RU', tl: 'fil-PH' };

/* ---------------- settings ---------------- */
const DEF = {
  src: 'system', engine: 'auto', localSR: false, fileSpeed: 1, filePlay: true, dgKey: '', showInterim: false, skipUnclear: true,
  liveModel: 'auto',
  delay: 0, upd: 1, size: 34, lines: 3, lang: 'en', theme: 'wb', pos: 'bottom',
  seg: 12, clearAfter: 8, sounds: false, mask: false, gpu: true, fixes: '',
  fileEngine: 'whisper', fileModel: 'auto', fileLang: 'auto', fileTs: true,
  dictEngine: 'auto', cmds: true, capMode: 'words', v: 5,
};
let S = { ...DEF };
try {
  const saved = JSON.parse(localStorage.getItem('hearit.settings') || '{}');
  if (!saved.v) for (const k of ['seg', 'sounds']) delete saved[k];
  if ((saved.v || 0) < 4) for (const k of ['engine', 'dictEngine', 'fileEngine', 'showInterim', 'liveModel', 'fileModel', 'seg', 'gpu']) delete saved[k];
  if ((saved.v || 0) < 5) for (const k of ['engine', 'dictEngine', 'localSR']) delete saved[k];
  Object.assign(S, saved, { v: 5 });
} catch {}
function save() { try { localStorage.setItem('hearit.settings', JSON.stringify(S)); } catch {} }

const LABELS = {
  delay: (v) => v == 0 ? 'none' : v + ' s', upd: (v) => v + ' s', size: (v) => v + ' px', lines: (v) => v,
  seg: (v) => v + ' s', clearAfter: (v) => v == 0 ? 'never' : v + ' s',
};
const THEMES = {
  wb: ['#ffffff', 'rgba(0,0,0,.85)'], yb: ['#ffe14d', 'rgba(0,0,0,.9)'],
  bw: ['#111111', 'rgba(255,255,255,.95)'], clear: ['#ffffff', 'rgba(0,0,0,.35)'],
};

function bindSettings() {
  for (const key of Object.keys(DEF)) {
    const el = document.getElementById(key);
    if (!el) continue;
    if (el.type === 'checkbox') el.checked = !!S[key]; else el.value = S[key];
    const out = document.getElementById(key === 'clearAfter' ? 'clearV' : key + 'V');
    const show = () => {
      if (out && LABELS[key]) out.textContent = LABELS[key](S[key]);
      if (el.type === 'range') el.style.setProperty('--p', ((el.value - el.min) / (el.max - el.min)) * 100 + '%');
    };
    show();
    el.addEventListener(el.tagName === 'TEXTAREA' || el.type === 'range' ? 'input' : 'change', () => {
      S[key] = el.type === 'checkbox' ? el.checked : el.type === 'range' ? Number(el.value) : el.value;
      show(); save(); onSettingChanged(key);
    });
  }
  document.querySelectorAll('#srcSeg button').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.v === S.src));
    b.onclick = () => {
      if (live) { toast('Stop captions first to change where they listen.'); return; }
      S.src = b.dataset.v; save();
      document.querySelectorAll('#srcSeg button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    };
  });
  const capSegs = document.querySelectorAll('.capSeg button');
  const markCap = () => capSegs.forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.v === S.capMode)));
  capSegs.forEach((b) => { b.onclick = () => { S.capMode = b.dataset.v; save(); markCap(); }; });
  markCap();
  $('#resetSet').onclick = () => { const k = S.dgKey; S = { ...DEF, dgKey: k }; save(); location.reload(); };
  $('#dgKey').addEventListener('input', () => { S.dgKey = $('#dgKey').value.trim(); save(); showEngineBits(); });
  $('#dgTest').onclick = testKey;
  applyCaptionStyle();
  showEngineBits();
}
function showEngineBits() {
  const usesDg = S.engine === 'deepgram' || S.fileEngine === 'deepgram' || S.dictEngine === 'deepgram';
  $('#dgBox').style.display = usesDg ? '' : 'none';
  $('#liveModelBox').style.display = ['whisper', 'auto'].includes(S.engine) ? '' : 'none';
  $('#updBox').style.display = ['whisper', 'auto'].includes(S.engine) ? '' : 'none';
  $('#segBox').style.display = ['whisper', 'auto'].includes(S.engine) ? '' : 'none';
  $('#fileModelBox').style.display = S.fileEngine === 'whisper' ? '' : 'none';
  $('#localBox').hidden = ![S.engine, S.fileEngine, S.dictEngine].includes('browser');
  $('#fileChromeBox').style.display = S.fileEngine === 'browser' ? '' : 'none';
  $('#fileKeyHint').hidden = !(S.fileEngine === 'deepgram' && !S.dgKey.trim());
}
function onSettingChanged(key) {
  if (['engine', 'fileEngine', 'dictEngine', 'dgKey'].includes(key)) showEngineBits();
  if (['size', 'lines', 'theme', 'pos'].includes(key)) applyCaptionStyle();
  
  if (key === 'fixes') fixList = null;
  if (key === 'fileTs') $('#transcript').classList.toggle('nots', !S.fileTs);
}
function applyCaptionStyle() {
  const [fg, bg] = THEMES[S.theme] || THEMES.wb;
  for (const root of [document.documentElement, pipWin && pipWin.document.documentElement].filter(Boolean)) {
    root.style.setProperty('--cap-size', S.size + 'px');
    root.style.setProperty('--cap-lines', S.lines);
    root.style.setProperty('--cap-fg', fg);
    root.style.setProperty('--cap-bg', bg);
  }
  $('#stage').classList.toggle('top', S.pos === 'top');
  $('#transcript').classList.toggle('nots', !S.fileTs);
}

/* ---------------- text clean-up: word fixes, swear filter, sound labels ---------------- */
let fixList = null;
function getFixes() {
  if (fixList) return fixList;
  fixList = [];
  for (const line of S.fixes.split('\n')) {
    const i = line.indexOf('=');
    if (i < 1) continue;
    const heard = line.slice(0, i).trim(), meant = line.slice(i + 1).replace(/^>/, '').trim();
    if (!heard) continue;
    const esc = heard.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    fixList.push([new RegExp(`\\b${esc}\\b`, 'gi'), meant]);
  }
  return fixList;
}
const SWEARS = /\b(f+u+c+k\w*|motherf\w*|shit\w*|bullshit|bitch\w*|asshole\w*|dick(head)?s?|puss(y|ies)|cunt\w*|bastard\w*|nigg\w*|whore\w*|slut\w*)\b/gi;
const FAKE = /^(thank you\.?|thanks for watching[.!]*|thank you for watching[.!]*|please subscribe[.!]*|you\.?|bye\.?|\.+|subtitles by .*)$/i;
const FOREIGN = /foreign language|speaking in [a-z]+|\[foreign\]|\(foreign\)|non-english/i;

function clean(text, { live = false, sounds = S.sounds } = {}) {
  if (S.skipUnclear && FOREIGN.test(text || '')) return '';
  let t = (text || '').replace(/\[\s*BLANK_AUDIO\s*\]|\[\s*silence\s*\]/gi, ' ');
  if (!sounds) t = t.replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*/g, ' ');
  t = t.replace(/\s+/g, ' ').trim();
  if (live && FAKE.test(t)) return '';
  for (const [re, to] of getFixes()) t = t.replace(re, to);
  if (S.mask) t = t.replace(SWEARS, (w) => w[0] + '*'.repeat(w.length - 1));
  return t;
}

/* ---------------- status bar ---------------- */
let statusHideTimer;
function setStatus(text, frac) {
  clearTimeout(statusHideTimer);
  $('#status').classList.add('on'); $('#statusText').textContent = text;
  $('#statusBar').style.width = Math.round(Math.max(0, Math.min(1, frac || 0)) * 100) + '%';
}
function hideStatus(after = 0) {
  clearTimeout(statusHideTimer);
  statusHideTimer = setTimeout(() => $('#status').classList.remove('on'), after);
}

/* ---------------- Whisper worker ---------------- */
let worker, reqId = 0;
const pending = new Map();
const dl = new Map();
let device = '';
function makeWorker() {
  worker = new Worker('whisper-worker.js', { type: 'module' });
  worker.onmessage = ({ data: m }) => {
    if (m.type === 'progress') {
      if (m.file && (m.status === 'progress' || m.status === 'initiate' || m.status === 'download')) {
        const old = dl.get(m.file) || { l: 0, t: 0 };
        dl.set(m.file, { l: m.loaded || old.l, t: m.total || old.t });
        let l = 0, t = 0; for (const v of dl.values()) { l += v.l; t += v.t; }
        if (quietLoad) { if (t > 1e6 && !modelCached) setPill(Math.round(l / t * 100)); }
        else if (t > 1e6) setStatus(modelCached ? `Loading the AI from this computer… ${Math.round(l / t * 100)}%` : `Downloading the AI… ${mb(l)} of ${mb(t)} (only the first time, then it's saved)`, l / t);
        else setStatus('Getting the AI ready…', 0.05);
      }
    } else if (m.type === 'ready') {
      dl.clear(); device = m.device; setPill('ready');
      try { localStorage.setItem('hearit.ai.' + m.model, '1'); } catch {}
      if (quietLoad) {}
      else if (m.device === 'webgpu') { setStatus('AI ready · running on your graphics card ✓', 1); hideStatus(1500); }
      else if (!sessionStorage.getItem('hearit.cpuWarned')) {
        try { sessionStorage.setItem('hearit.cpuWarned', '1'); } catch {}
        setStatus('AI ready. It is running on your processor, so it may be slower. Updating Chrome and your graphics driver can speed it up.', 1); hideStatus(6000);
      } else hideStatus();
    } else if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id);
      if (m.type === 'error') p.rej(new Error(m.message)); else p.res(m);
    }
  };
  worker.onerror = (e) => {
    setStatus('The speech model could not start: ' + (e.message || 'unknown error') + '. Check your internet for the first download.', 0);
  };
}
function ask(msg, transfer = []) {
  if (!worker) makeWorker();
  const id = ++reqId;
  return new Promise((res, rej) => { pending.set(id, { res, rej }); worker.postMessage({ ...msg, id }, transfer); });
}
function resetWorker() {
  aiPromise = null; aiModel = null;
  if (worker) worker.terminate();
  for (const p of pending.values()) p.rej(new Error('stopped'));
  pending.clear(); dl.clear(); worker = null;
}
let gpuCache;
async function gpuInfo() {
  if (gpuCache !== undefined) return gpuCache;
  try { const a = navigator.gpu && await navigator.gpu.requestAdapter(); gpuCache = a ? { f16: a.features.has('shader-f16') } : null; }
  catch { gpuCache = null; }
  return gpuCache;
}
async function resolveModel(m, lang) {
  if (m !== 'auto') return m;
  const g = S.gpu ? await gpuInfo() : null;
  const en = !lang || lang === 'en' || lang === 'auto' && S.lang === 'en';
  if (g) return en ? 'onnx-community/whisper-small.en' : 'onnx-community/whisper-small';
  return en ? 'onnx-community/whisper-base.en' : 'onnx-community/whisper-base';
}
let modelCached = false;
async function isCached(model) {
  try {
    const c = await caches.open('transformers-cache');
    return (await c.keys()).some((k) => k.url.includes('/' + model + '/') && k.url.includes('.onnx'));
  } catch { return false; }
}
try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch {} // keep the AI saved
let quietLoad = false, aiPromise = null, aiModel = null;
function setPill(v) {
  const p = $('#aiPill');
  clearTimeout(setPill.t);
  if (v === 'ready' && p.hidden) return; // loaded quietly from this computer: no badge needed
  p.hidden = false;
  if (v === 'ready') { p.textContent = 'AI ready'; p.className = 'pill ok'; setPill.t = setTimeout(() => { p.hidden = true; }, 3000); }
  else if (v === 'fail') { p.textContent = 'AI unavailable'; p.className = 'pill'; }
  else { p.textContent = modelCached ? `Loading AI ${v}%` : `Getting AI ${v}%`; p.className = 'pill'; }
}
// Loads the AI once. quiet = in the background without the big status bar.
function ensureAI(model, quiet) {
  if (!quiet) quietLoad = false;
  if (aiModel === model && aiPromise) {
    if (!quiet && $('#aiPill').className !== 'pill ok') setStatus('Getting the AI ready…', 0.05);
    return aiPromise;
  }
  quietLoad = !!quiet; aiModel = model;
  aiPromise = loadModel(model).catch((e) => { aiPromise = null; setPill('fail'); throw e; });
  return aiPromise;
}
async function loadModel(model) {
  modelCached = await isCached(model);
  if (quietLoad) { if (!modelCached) setPill(0); return ask({ type: 'load', model, gpu: S.gpu }); }
  setStatus(modelCached ? 'Loading the AI from this computer…' : 'Getting the AI ready…', 0.02);
  return ask({ type: 'load', model, gpu: S.gpu });
}
function transcribe(audio, model, { timestamps = false, language = 'en' } = {}) {
  const copy = audio.slice();
  return ask({ type: 'transcribe', audio: copy, model, gpu: S.gpu, timestamps, language }, [copy.buffer]);
}

/* ---------------- audio capture ---------------- */
const TAP_URL = URL.createObjectURL(new Blob([`
class Tap extends AudioWorkletProcessor {
  constructor(){ super(); this.buf = new Float32Array(4096); this.n = 0; }
  process(inputs){
    const ch = inputs[0];
    if (ch && ch.length) {
      const len = ch[0].length;
      for (let i = 0; i < len; i++) {
        let s = 0; for (let c = 0; c < ch.length; c++) s += ch[c][i];
        this.buf[this.n++] = s / ch.length;
        if (this.n === this.buf.length) { this.port.postMessage(this.buf); this.buf = new Float32Array(4096); this.n = 0; }
      }
    }
    return true;
  }
}
registerProcessor('tap', Tap);`], { type: 'text/javascript' }));

class Down { // turns any sample rate into 16 kHz
  constructor(rate) { this.r = rate / SR16; this.pos = 0; this.carry = new Float32Array(0); }
  push(x) {
    const buf = new Float32Array(this.carry.length + x.length);
    buf.set(this.carry); buf.set(x, this.carry.length);
    const out = new Float32Array(Math.floor((buf.length - this.pos) / this.r) + 1);
    let t = this.pos, k = 0;
    while (t + this.r <= buf.length) {
      const a = Math.floor(t), b = Math.max(a + 1, Math.floor(t + this.r));
      let s = 0; for (let i = a; i < b; i++) s += buf[i];
      out[k++] = s / (b - a); t += this.r;
    }
    const keep = Math.floor(t);
    this.carry = buf.slice(keep); this.pos = t - keep;
    return out.subarray(0, k);
  }
}
class Buf {
  constructor() { this.data = new Float32Array(SR16 * 30); this.len = 0; }
  push(x) {
    if (this.len + x.length > this.data.length) {
      const n = new Float32Array(Math.max(this.data.length * 2, this.len + x.length));
      n.set(this.data.subarray(0, this.len)); this.data = n;
    }
    this.data.set(x, this.len); this.len += x.length;
  }
  drop(n) { n = Math.min(n, this.len); this.data.copyWithin(0, n, this.len); this.len -= n; }
  get(n = this.len) { return this.data.slice(0, n); }
}
async function capture(stream, onChunk) {
  const ms = new MediaStream(stream.getAudioTracks());
  let ctx, src;
  try { ctx = new AudioContext({ sampleRate: SR16 }); src = ctx.createMediaStreamSource(ms); }
  catch { try { ctx && ctx.close(); } catch {} ctx = new AudioContext(); src = ctx.createMediaStreamSource(ms); }
  await ctx.audioWorklet.addModule(TAP_URL);
  const node = new AudioWorkletNode(ctx, 'tap');
  const mute = ctx.createGain(); mute.gain.value = 0;
  src.connect(node); node.connect(mute); mute.connect(ctx.destination);
  const down = new Down(ctx.sampleRate);
  node.port.onmessage = (e) => {
    const raw = e.data; let s = 0;
    for (let i = 0; i < raw.length; i++) s += raw[i] * raw[i];
    onChunk(down.push(raw), Math.sqrt(s / raw.length));
  };
  if (ctx.state === 'suspended') await ctx.resume();
  return { close() { node.port.onmessage = null; try { ctx.close(); } catch {} } };
}
function rmsOf(a, from, to) { let s = 0; for (let i = from; i < to; i++) s += a[i] * a[i]; return Math.sqrt(s / Math.max(1, to - from)); }
function quietIdx(a, from, to) { // quietest 0.1 s spot between from and to
  from = Math.max(0, Math.floor(from)); to = Math.min(a.length, Math.floor(to));
  const win = SR16 * 0.1, step = SR16 * 0.05; let best = to, bestR = Infinity;
  for (let i = from; i + win <= to; i += step) { const r = rmsOf(a, i, i + win); if (r < bestR) { bestR = r; best = i + win / 2; } }
  return Math.floor(best);
}

/* ---------------- recognition (Chrome built-in) ---------------- */
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
// Chrome speech: the same engine family as Chrome/Chromebook Live Caption. No account needed.
// track = any audio MediaStreamTrack (computer sound, mic, or a file being played). null = default mic.
function startChromeRec(track, lang, h) {
  const tag = LANG_TAG[lang] || 'en-US';
  let stopped = false, cur = null, local = false, netFails = 0;
  const make = () => {
    const r = new SpeechRec();
    r.continuous = true; r.interimResults = true; r.lang = tag; r.maxAlternatives = 1;
    if (local && 'processLocally' in r) r.processLocally = true;
    r.onresult = (e) => {
      netFails = 0;
      let int = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i], t = res[0].transcript.trim();
        if (res.isFinal) { if (t) h.onFinal(t, res[0].confidence || 0); }
        else int += (int ? ' ' : '') + t;
      }
      h.onInterim && h.onInterim(int);
    };
    r.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      if (e.error === 'network' && netFails++ < 3) return; // retry quietly
      if (local && (e.error === 'language-not-supported' || e.error === 'service-not-allowed')) { local = false; return; }
      stopped = true; h.onError(e.error);
    };
    r.onend = () => { if (!stopped) setTimeout(() => !stopped && begin(), 30); }; // sessions time out; keep going seamlessly
    return r;
  };
  const begin = () => {
    cur = make();
    try { track ? cur.start(track) : cur.start(); }
    catch (err) {
      if (track && !cur.__retried) { stopped = true; h.onError('track-unsupported'); }
      else { stopped = true; h.onError('start-failed'); }
    }
  };
  (async () => {
    if (S.localSR && SpeechRec.available) {
      try {
        const st = await SpeechRec.available({ langs: [tag], processLocally: true });
        if (st === 'available') local = true;
        else if (st !== 'unavailable' && SpeechRec.install) {
          h.onStatus && h.onStatus('downloading');
          SpeechRec.install({ langs: [tag], processLocally: true }).then((ok) => {
            if (ok && !stopped) { local = true; h.onStatus && h.onStatus('local'); try { cur && cur.stop(); } catch {} }
          }).catch(() => {});
        }
      } catch {}
    }
    if (stopped) return;
    h.onStatus && h.onStatus(local ? 'local' : 'cloud');
    begin();
  })();
  return { stop() { stopped = true; try { cur && cur.stop(); } catch {} }, get local() { return local; } };
}
const unclearChrome = () => false; // never throw away what was heard
function recErrorText(code) {
  if (code === 'track-unsupported') return 'Your Chrome is too old to caption computer sound. Update Chrome (Settings → About Chrome), or switch the engine to Whisper.';
  if (code === 'not-allowed' || code === 'service-not-allowed') return 'Speech permission was blocked. Click the icon left of the web address, allow the microphone, and refresh.';
  if (code === 'network') return 'Chrome speech lost the internet. Turn on "Run on this computer" in Settings, or switch the engine to Whisper.';
  if (code === 'language-not-supported') return 'Chrome speech does not support that language here. Pick English or switch to Whisper.';
  if (code === 'audio-capture') return 'No microphone was found.';
  return 'Speech recognition stopped: ' + code;
}

function chromeLabel(s) {
  return s === 'local' ? 'Listening · on this computer' : s === 'downloading' ? 'Listening · downloading on-device speech (~60 MB)…' : 'Listening · Chrome speech';
}

/* ---------------- Deepgram Nova-3 (cloud, streaming) ---------------- */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function keyterms() {
  if (S.lang !== 'en') return [];
  const out = new Set();
  for (const line of S.fixes.split('\n')) {
    const i = line.indexOf('=');
    const term = (i >= 0 ? line.slice(i + 1).replace(/^>/, '') : line).trim();
    if (term && term.length < 40) out.add(term);
    if (out.size >= 20) break;
  }
  return [...out];
}
function dgUrl(lang = S.lang) {
  const p = new URLSearchParams({
    model: 'nova-3', language: lang, smart_format: 'true', punctuate: 'true',
    interim_results: 'true', endpointing: '300', utterance_end_ms: '1000',
    encoding: 'linear16', sample_rate: '16000', channels: '1',
  });
  if (S.mask) p.set('profanity_filter', 'true');
  for (const k of keyterms()) p.append('keyterm', k);
  return 'wss://api.deepgram.com/v1/listen?' + p;
}
// Opens a live connection. h = { onFinal(text, msg), onInterim(text), onClose(event, wasOpen) }
function openDeepgram(h, lang) {
  const ws = new WebSocket(dgUrl(lang), ['token', S.dgKey.trim()]);
  let queue = [], pend = new Int16Array(1600), pn = 0, opened = false, doneRes;
  const done = new Promise((r) => (doneRes = r));
  ws.onopen = () => { opened = true; for (const b of queue) ws.send(b); queue = []; h.onOpen && h.onOpen(); };
  ws.onmessage = (e) => {
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.type !== 'Results') return;
    const alt = m.channel && m.channel.alternatives && m.channel.alternatives[0];
    if (!alt) return;
    const t = (alt.transcript || '').trim();
    if (m.is_final) {
      const w = alt.words || [];
      const avg = w.length ? w.reduce((s, x) => s + (x.confidence || 0), 0) / w.length : (alt.confidence || 0);
      const unclear = S.skipUnclear && t && (avg < 0.6 || alt.confidence < 0.5);
      h.onFinal(unclear ? '' : t, m);
    } else if (h.onInterim) h.onInterim(t, m);
  };
  ws.onclose = (e) => { doneRes(e); h.onClose && h.onClose(e, opened); };
  const sendRaw = (b) => { if (ws.readyState === 1) ws.send(b); else if (ws.readyState === 0) queue.push(b); };
  const endMsg = () => { try { if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'CloseStream' })); } catch {} };
  return {
    ws,
    push(f) {
      for (let i = 0; i < f.length; i++) {
        const v = Math.max(-1, Math.min(1, f[i]));
        pend[pn++] = v < 0 ? v * 32768 : v * 32767;
        if (pn === pend.length) { sendRaw(pend.buffer); pend = new Int16Array(1600); pn = 0; }
      }
    },
    async finish() { // send the last bit, wait for the final words
      if (pn) { sendRaw(pend.slice(0, pn).buffer); pn = 0; }
      while (ws.readyState === 0) await sleep(50);
      endMsg();
      const t = setTimeout(() => { try { ws.close(); } catch {} }, 20000);
      await done; clearTimeout(t);
    },
    close() { endMsg(); setTimeout(() => { try { ws.close(); } catch {} }, 1500); },
  };
}
function needKey() {
  if (S.dgKey.trim()) return false;
  document.querySelector('nav [data-tab="live"]').click();
  $('#liveSettings').scrollIntoView({ behavior: 'smooth' });
  $('#dgKey').focus();
  setStatus('Paste your free Deepgram key into Settings first (or switch the engine to Offline Whisper).', 0);
  return true;
}
function testKey() {
  const out = $('#dgTestOut');
  if (!S.dgKey.trim()) { out.textContent = 'Paste a key first.'; return; }
  out.textContent = 'Testing…';
  let ok = false;
  const dg = openDeepgram({
    onOpen: () => { ok = true; out.textContent = 'Key works ✓'; dg.close(); },
    onFinal() {},
    onClose: (e, opened) => { if (!opened && !ok) out.textContent = 'That key did not work. Copy it again from Deepgram.'; },
  });
}

/* ---------------- Append-only captions: shown words never change ---------------- */
const normW = (w) => w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');
const splitW = (t) => (t || '').split(/\s+/).filter(Boolean);
function releasable(hyp, stable) {
  if (S.capMode === 'words') return stable;
  const re = S.capMode === 'sentences' ? /[.!?…]["')\]]*$/ : /[.,!?;:…—–]["')\]]*$/;
  let n = 0;
  for (let i = 0; i < stable; i++) if (re.test(hyp[i])) n = i + 1;
  if (stable - n > (S.capMode === 'sentences' ? 28 : 12)) n = stable; // long run-on: don't wait forever
  return n;
}
// Releases words only once the recognizer has heard them the same way twice in a row.
class Releaser {
  constructor(out) { this.out = out; this.reset(); }
  reset() { this.prev = []; this.shown = 0; }
  update(hyp, final) {
    let n;
    if (final) n = hyp.length;
    else {
      let s = 0;
      while (s < hyp.length && s < this.prev.length && normW(hyp[s]) === normW(this.prev[s])) s++;
      this.prev = hyp;
      n = releasable(hyp, s);
    }
    if (n > this.shown) { const piece = hyp.slice(this.shown, n).join(' '); this.shown = n; if (piece) this.out(piece); }
    if (final) this.reset();
  }
  consume(k) { this.shown = Math.max(0, this.shown - k); this.prev = this.prev.slice(k); }
}

/* ---------------- Whisper live: works through music, no waiting for pauses ---------------- */
class WhisperStream {
  constructor(model, lang, h) {
    Object.assign(this, { model, lang, h });
    this.seg = new Buf(); this.lastSpeech = -1; this.floor = 0.01;
    this.busy = false; this.stopped = false; this.lastRun = 0;
    this.rel = new Releaser((t) => h.onFinal(t));
    this.timer = setInterval(() => this.tick(), 100);
  }
  push(x, rms) {
    if (this.stopped) return;
    this.seg.push(x);
    this.floor = rms < this.floor ? rms : this.floor + (rms - this.floor) * 0.002;
    if (rms > Math.max(0.008, this.floor * 3)) this.lastSpeech = this.seg.len;
  }
  wordsOf(r) { return splitW(clean(r.text, { live: true })); }
  async tick() {
    if (this.busy || this.stopped) return;
    const seg = this.seg, len = seg.len;
    if (this.lastSpeech < 0) { if (len > SR16) seg.drop(len - SR16 * 0.3); return; }
    if (len < SR16 * 0.6) return;
    const endUtt = (len - this.lastSpeech) / SR16 >= 0.8;
    const gap = S.capMode === 'words' ? 300 : 550;
    if (!endUtt && performance.now() - this.lastRun < gap) return;
    this.lastRun = performance.now();
    const cut = endUtt ? Math.min(len, this.lastSpeech + SR16 * 0.3) : len;
    this.busy = true;
    try {
      const r = await transcribe(seg.get(cut), this.model, { language: this.lang, timestamps: true });
      if (this.stopped) return;
      if (endUtt) { // speaker paused: finish this bit and start fresh
        this.rel.update(this.wordsOf(r), true);
        seg.drop(cut); this.lastSpeech -= cut; if (this.lastSpeech <= 0) this.lastSpeech = -1;
        return;
      }
      this.rel.update(this.wordsOf(r), false);
      // Drop audio for phrases that are finished and already on screen, so it keeps up during music.
      const dur = cut / SR16; let k = 0, dropTo = 0;
      for (const c of r.chunks || []) {
        const end = c.timestamp && c.timestamp[1];
        if (end == null || end > dur - 1.2) break;
        const cw = splitW(clean(c.text, { live: true })).length;
        if (k + cw > this.rel.shown) break;
        k += cw; dropTo = end;
      }
      if (dropTo > 0) {
        const d = Math.floor(dropTo * SR16);
        seg.drop(d); this.lastSpeech = Math.max(-1, this.lastSpeech - d); this.rel.consume(k);
      } else if (dur > 16) { // safety net: never fall behind
        this.rel.update(this.wordsOf(r), true);
        const d = quietIdx(seg.data, len - SR16 * 1.5, len - SR16 * 0.2);
        seg.drop(d); this.lastSpeech = Math.max(-1, this.lastSpeech - d);
      }
      if (seg.len > SR16 * 30) setStatus('Your computer is falling behind. Pick a smaller AI size in Settings.', 0);
    } catch (e) { if (e.message !== 'stopped') this.h.onError && this.h.onError(e); }
    finally { this.busy = false; }
  }
  async flush() { // finish whatever was said before Stop
    this.stopped = true; clearInterval(this.timer);
    while (this.busy) await sleep(40);
    if (this.lastSpeech > SR16 * 0.3) {
      try { const r = await transcribe(this.seg.get(Math.min(this.seg.len, this.lastSpeech + SR16 * 0.3)), this.model, { language: this.lang }); this.rel.update(this.wordsOf(r), true); } catch {}
    } else this.rel.update(this.rel.prev, true);
  }
  stop() { this.stopped = true; clearInterval(this.timer); }
}

/* ---------------- LIVE CAPTIONS ---------------- */
let live = null;
let capLines = [], capInterim = '', lastShown = 0;
const historyItems = [];
let pipWin = null, pipCaps = null;

function renderCaps(animateLast = false) {
  for (const box of [$('#caps'), pipCaps].filter(Boolean)) {
    if (!capLines.length && !capInterim) { box.replaceChildren(); continue; }
    const wrap = document.createElement('div');
    capLines.forEach((t, i) => {
      const s = document.createElement('span'); s.textContent = t + ' ';
      if (animateLast && i === capLines.length - 1) s.className = 'ph';
      wrap.append(s);
    });
    if (capInterim) { const s = document.createElement('span'); s.className = 'interim'; s.textContent = capInterim; wrap.append(s); }
    box.replaceChildren(wrap);
  }
  $('#idle').style.opacity = live || capLines.length ? '0' : '1';
}
function emit(kind, text) {
  const run = () => {
    if (kind === 'final') { capLines.push(text); if (capLines.length > 12) capLines.shift(); capInterim = ''; addHistory(text); }
    else capInterim = text;
    if (text) lastShown = Date.now();
    renderCaps(kind === 'final');
  };
  if (S.delay > 0) setTimeout(run, S.delay * 1000); else run();
}
function addHistory(text) {
  const h = $('#history');
  if (!historyItems.length) h.textContent = '';
  const time = new Date();
  historyItems.push({ time, text });
  h.append(document.createTextNode(text + ' '));
  h.scrollTop = h.scrollHeight;
}
setInterval(() => {
  if (S.clearAfter > 0 && (capLines.length || capInterim) && Date.now() - lastShown > S.clearAfter * 1000) {
    capLines = []; capInterim = ''; renderCaps();
  }
}, 1000);

async function getSource() {
  if (S.src === 'mic') {
    return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  }
  if (!navigator.mediaDevices.getDisplayMedia) throw new Error('NOSHARE');
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: true,
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: false },
    systemAudio: 'include', selfBrowserSurface: 'exclude', surfaceSwitching: 'include', preferCurrentTab: false,
  });
  if (!stream.getAudioTracks().length) { stream.getTracks().forEach((t) => t.stop()); throw new Error('NOAUDIO'); }
  return stream;
}

async function startLive() {
  if (live) return stopLive();
  if (fileRun) { toast('Wait for the file to finish, or press Stop on the file tab.'); return; }
  let engine = S.engine;
  if (engine === 'deepgram' && needKey()) return;
  if (engine === 'auto' && !SpeechRec) engine = 'whisper';
  if (engine === 'browser' && !SpeechRec) {
    toast('This browser has no Chrome speech. Using Whisper. For the best captions, use Chrome or Edge.', 5000);
    engine = 'whisper';
  }
  const btn = $('#liveStart'); btn.disabled = true;
  let stream;
  try {
    stream = await getSource();
  } catch (e) {
    btn.disabled = false;
    const n = e.name || e.message;
    if (n === 'NOAUDIO') setStatus('No sound was shared. Press Start again. In the pop-up pick a Chrome tab (turn on "Share tab audio") or Entire screen (turn on "Share system audio"). On a Mac, only tab audio works.', 0);
    else if (n === 'NOSHARE') setStatus('This browser cannot capture computer sound. Use Chrome or Edge on a computer, or switch to Microphone.', 0);
    else if (n === 'NotAllowedError') setStatus('Permission was not given. Press Start again and allow it.', 0);
    else setStatus('Could not start: ' + (e.message || n), 0);
    return;
  }
  hideStatus();
  live = { stream, engine, seg: new Buf(), lastSpeech: -1, floor: 0.01, busy: false, ready: false, retries: 0 };
  stream.getTracks().forEach((t) => t.addEventListener('ended', () => live && live.stream === stream && stopLive()));
  live.cap = await capture(stream, (x, rms) => {
    level = rms;
    if (!live) return;
    if (live.engine === 'deepgram') { if (live.dg) live.dg.push(x); return; }
    if (live.ws) live.ws.push(x, rms);
  });
  btn.disabled = false; btn.textContent = 'Stop captions'; btn.className = 'btn stop';
  capLines = []; capInterim = ''; renderCaps();
  live.rel = new Releaser((t) => emit('final', t));

  if (engine === 'deepgram') { connectLiveDeepgram(live); return; }
  if (engine === 'auto') { // instant Chrome speech now, switch to the Whisper AI the moment it's ready
    const me = live;
    const model = await resolveModel(S.liveModel, S.lang);
    me.rec = startChromeRec(stream.getAudioTracks()[0], S.lang, {
      onStatus: () => { if (live === me && me.rec) $('#liveState').innerHTML = '<span class="live-dot"></span>Listening · instant mode, AI on the way'; },
      onFinal: (t) => { if (live === me) me.rel.update(splitW(clean(t)), true); },
      onInterim: (t) => { if (live === me && me.rec) me.rel.update(splitW(clean(t)), false); },
      onError: () => {},
    });
    $('#liveState').innerHTML = '<span class="live-dot"></span>Listening · instant mode, AI on the way';
    ensureAI(model, true).then(() => {
      if (live !== me) return;
      const old = me.rec; me.rec = null;
      me.ws = new WhisperStream(model, S.lang, {
        onFinal: (t) => { if (live === me && t) emit('final', t); },
        onError: (e) => setStatus('Caption error: ' + e.message, 0),
      });
      setTimeout(() => { try { old.stop(); } catch {} me.rel.update(me.rel.prev, true); }, 1200); // small overlap, no gap
      $('#liveState').innerHTML = '<span class="live-dot"></span>Listening · Whisper AI';
    }).catch(() => {});
    return;
  }
  if (engine === 'browser') {
    const me = live;
    me.rec = startChromeRec(stream.getAudioTracks()[0], S.lang, {
      onStatus: (s) => { if (live === me) $('#liveState').innerHTML = '<span class="live-dot"></span>' + chromeLabel(s); },
      onFinal: (t) => { if (live === me) me.rel.update(splitW(clean(t)), true); },
      onInterim: (t) => { if (live === me) me.rel.update(splitW(clean(t)), false); },
      onError: (c) => { if (live === me) { setStatus(recErrorText(c), 0); stopLive(); } },
    });
    return;
  }
  $('#liveState').textContent = 'Loading AI…';
  const me = live;
  const model = await resolveModel(S.liveModel, S.lang);
  try { await ensureAI(model, false); }
  catch (e) { if (live === me) { setStatus('The AI failed to load: ' + e.message + '. Check your internet for the first download.', 0); stopLive(); } return; }
  if (live !== me) return;
  me.ws = new WhisperStream(model, S.lang, {
    onFinal: (t) => { if (live === me && t) emit('final', t); },
    onError: (e) => setStatus('Caption error: ' + e.message, 0),
  });
  $('#liveState').innerHTML = '<span class="live-dot"></span>Listening · AI on this computer';
}

function connectLiveDeepgram(me) {
  $('#liveState').textContent = 'Connecting…';
  me.dg = openDeepgram({
    onOpen: () => { if (live === me) { me.retries = 0; $('#liveState').innerHTML = '<span class="live-dot"></span>Listening (Deepgram)'; } },
    onFinal: (t) => { if (live === me) me.rel.update(splitW(clean(t)), true); },
    onInterim: (t) => { if (live === me && t) me.rel.update(splitW(clean(t)), false); },
    onClose: (e, opened) => {
      if (live !== me) return;
      if (!opened) { setStatus('Could not connect to Deepgram. Check your key with "Test key", and your internet.', 0); stopLive(); return; }
      if (me.retries++ < 5) { $('#liveState').textContent = 'Reconnecting…'; setTimeout(() => live === me && connectLiveDeepgram(me), 800); }
      else { setStatus('Lost the connection to Deepgram. Press Start again.', 0); stopLive(); }
    },
  });
}

function stopLive() {
  if (!live) return;
  const l = live; live = null;
  if (l.ws) l.ws.stop();
  if (l.rec) l.rec.stop();
  if (l.dg) l.dg.close();
  if (l.cap) l.cap.close();
  l.stream.getTracks().forEach((t) => t.stop());
  const btn = $('#liveStart'); btn.textContent = 'Start captions'; btn.className = 'btn primary'; btn.disabled = false;
  $('#liveState').textContent = ''; level = 0;
  if (capInterim) { capInterim = ''; renderCaps(); }
}

async function popOut() {
  if (pipWin) { pipWin.close(); return; }
  if (!('documentPictureInPicture' in window)) {
    toast('Pop-out needs Chrome or Edge on a computer. Try Full screen instead.', 5000); return;
  }
  try {
    pipWin = await documentPictureInPicture.requestWindow({ width: 760, height: Math.round(S.size * 1.3 * S.lines + 50) });
  } catch (e) { toast('Could not pop out: ' + e.message); return; }
  const d = pipWin.document;
  const link = d.createElement('link'); link.rel = 'stylesheet';
  link.href = 'https://fonts.googleapis.com/css2?family=Geist:wght@600&display=swap';
  const st = d.createElement('style');
  st.textContent = `html,body{margin:0;height:100%;background:var(--cap-bg);overflow:hidden}
  .caps{box-sizing:border-box;height:100%;color:var(--cap-fg);font:600 var(--cap-size)/1.32 "Geist",system-ui,sans-serif;letter-spacing:-.01em;
  padding:.3em .6em;display:flex;flex-direction:column;justify-content:flex-end;overflow:hidden}
  .interim{opacity:.55}.ph{animation:capIn .6s cubic-bezier(.22,1,.36,1)}
  @keyframes capIn{from{opacity:0;filter:blur(8px);transform:translateY(6px)}to{opacity:1;filter:none;transform:none}}
  .caps:empty::before{content:"Listening…";opacity:.45}`;
  d.head.append(link, st);
  pipCaps = d.createElement('div'); pipCaps.className = 'caps'; d.body.append(pipCaps);
  applyCaptionStyle(); renderCaps();
  $('#popBtn').textContent = 'Close pop-out';
  pipWin.addEventListener('pagehide', () => { pipWin = null; pipCaps = null; $('#popBtn').textContent = 'Pop out captions'; });
}

$('#liveStart').onclick = startLive;
$('#popBtn').onclick = popOut;
$('#fsBtn').onclick = () => {
  const st = $('#stage');
  if (document.fullscreenElement) document.exitFullscreen();
  else if (st.requestFullscreen) st.requestFullscreen().catch(() => toast('Full screen is not allowed here.'));
};
const historyText = () => historyItems.map((h) => `[${h.time.toLocaleTimeString()}] ${h.text}`).join('\n');
$('#histCopy').onclick = () => copyText(historyItems.map((h) => h.text).join(' '));
$('#histSave').onclick = () => historyItems.length ? download('captions.txt', historyText()) : toast('Nothing captioned yet.');
$('#histClear').onclick = () => {
  historyItems.length = 0; $('#history').innerHTML = '<span class="hint">Cleared.</span>';
  capLines = []; capInterim = ''; renderCaps();
};

/* ---------------- AUDIO FILE → TEXT ---------------- */
let fileObj = null, fileRun = null, fileLines = [];
const drop = $('#drop');
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => {
  e.preventDefault(); drop.classList.remove('over');
  const f = e.dataTransfer.files[0]; if (f) setFile(f);
});
$('#fileIn').onchange = (e) => { const f = e.target.files[0]; if (f) setFile(f); };
function setFile(f) {
  fileObj = f;
  const p = $('#player'); if (p.src) URL.revokeObjectURL(p.src);
  p.src = URL.createObjectURL(f); p.hidden = false;
  $('#fileName').textContent = `${f.name} · ${mb(f.size) === '0 MB' ? '<1 MB' : mb(f.size)}`;
  $('#fileGo').disabled = false;
}
async function decodeFile(f) {
  const data = await f.arrayBuffer();
  const ctx = new AudioContext();
  let ab;
  try { ab = await ctx.decodeAudioData(data); } finally { ctx.close(); }
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(ab.duration * SR16)), SR16);
  const s = off.createBufferSource(); s.buffer = ab; s.connect(off.destination); s.start();
  return (await off.startRendering()).getChannelData(0);
}
function splitAudio(a, max = 28) {
  const out = []; let s = 0;
  while (s < a.length) {
    let e = Math.min(a.length, s + max * SR16);
    if (e < a.length) e = quietIdx(a, e - 5 * SR16, e);
    if (e <= s) e = Math.min(a.length, s + max * SR16);
    out.push([s, e]); s = e;
  }
  return out;
}
function addFileLine(start, end, text) {
  const box = $('#transcript');
  if (!fileLines.length) box.textContent = '';
  fileLines.push({ start, end, text });
  const ln = document.createElement('div'); ln.className = 'ln';
  const tm = document.createElement('time'); tm.textContent = clock(start);
  const sp = document.createElement('span'); sp.textContent = text;
  ln.append(tm, sp);
  ln.onclick = () => { const p = $('#player'); p.currentTime = start; p.play().catch(() => {}); };
  box.append(ln); box.scrollTop = box.scrollHeight;
}
$('#fileGo').onclick = async () => {
  if (!fileObj || fileRun) return;
  if (S.fileEngine === 'deepgram' && needKey()) return;
  if (S.fileEngine === 'whisper' && live && live.engine === 'whisper') { toast('Stop live captions first. Both use the same speech model.'); return; }
  fileLines = []; $('#transcript').innerHTML = '<span class="hint">Working…</span>';
  const run = (fileRun = { stop: false });
  $('#fileGo').disabled = true; $('#fileStop').hidden = false;
  try {
    setStatus('Reading the audio file…', 0.02);
    if (S.fileEngine === 'browser' && SpeechRec) { await fileViaChrome(fileObj, run); return; }
    const audio = await decodeFile(fileObj);
    if (S.fileEngine === 'deepgram') { await fileViaDeepgram(audio, run); return; }
    const parts = splitAudio(audio);
    const fmodel = await resolveModel(S.fileModel, S.fileLang);
    await ensureAI(fmodel, false);
    const t0 = performance.now();
    const fileLang = S.fileLang === 'auto' ? S.lang : S.fileLang;
    const quiet = Math.max(0.0004, rmsOf(audio, 0, audio.length) * 0.06); // relative, so quiet recordings still work
    let wake = null; try { wake = await navigator.wakeLock.request('screen'); } catch {}
    let lastText = '';
    try {
      for (let i = 0; i < parts.length; i++) {
        if (run.stop) break;
        const [s, e] = parts[i];
        const done = s / audio.length, el = (performance.now() - t0) / 1000;
        const eta = done > 0.02 ? Math.round(el / done * (1 - done)) : null;
        setStatus(`AI is reading the file… ${Math.round(done * 100)}%${eta != null ? ` · about ${clock(eta)} left` : ''}`, done);
        for (const ln of await readPiece(audio, s, e, fmodel, fileLang, quiet, run)) {
          if (ln.t === lastText) continue; // drop repeated lines
          lastText = ln.t; addFileLine(ln.a, ln.b, ln.t);
        }
      }
    } finally { try { wake && wake.release(); } catch {} }
    if (!run.stop) {
      setStatus(`Done · ${fileLines.length} lines`, 1); hideStatus(2500);
      if (!fileLines.length) $('#transcript').innerHTML = '<span class="hint">No words were found. If this is a song, loud music can drown out the singing. Try AI size "Large Turbo" in File settings.</span>';
    }
  } catch (e) {
    if (e.message !== 'stopped') setStatus('Could not transcribe: ' + (e.name === 'EncodingError' ? 'this file type could not be read. Try an MP3 or WAV.' : e.message), 0);
  } finally {
    fileRun = null; $('#fileGo').disabled = false; $('#fileStop').hidden = true;
  }
};
// Reads one piece of a file. Whisper sometimes stops before the piece is over,
// so this keeps going from where it stopped until the piece is really finished.
async function readPiece(audio, s, e, model, lang, quiet, run) {
  const out = [];
  let start = s;
  for (let pass = 0; pass < 8 && start < e - SR16 * 0.8 && !run.stop; pass++) {
    const piece = audio.subarray(start, e), dur = (e - start) / SR16, off = start / SR16;
    if (rmsOf(piece, 0, piece.length) < quiet) break;
    let r;
    try { r = await transcribe(piece, model, { timestamps: true, language: lang }); }
    catch (err) {
      if (err.message === 'stopped') throw err;
      try { r = await transcribe(piece, model, { timestamps: false, language: lang }); }
      catch (err2) { if (err2.message === 'stopped') throw err2; out.push({ a: off, b: off + dur, t: '[could not read this part]' }); break; }
    }
    const chunks = (r.chunks || []).filter((c) => c.text && c.text.trim());
    if (!chunks.length) { const t = clean(r.text, { sounds: true }); if (t) out.push({ a: off, b: off + dur, t }); break; }
    let lastEnd = 0;
    for (const c of chunks) {
      const a = c.timestamp && c.timestamp[0] != null ? c.timestamp[0] : lastEnd;
      let b = c.timestamp && c.timestamp[1] != null ? c.timestamp[1] : null;
      if (b == null || b <= a) b = Math.min(dur, a + Math.max(1.5, c.text.trim().split(/\s+/).length * 0.35));
      lastEnd = Math.max(lastEnd, Math.min(b, dur));
      const t = clean(c.text, { sounds: true }); if (t) out.push({ a: a + off, b: b + off, t });
    }
    if (dur - lastEnd < 1.5) break; // reached the end of this piece
    const next = start + Math.max(SR16 * 0.5, Math.floor(lastEnd * SR16));
    if (rmsOf(audio, next, e) < quiet) break; // the rest is silence
    start = next; // Whisper stopped early: keep reading from there
  }
  return out;
}
async function fileViaChrome(f, run) {
  const ctx = new AudioContext();
  let ab;
  try { ab = await ctx.decodeAudioData(await f.arrayBuffer()); } catch (e) { ctx.close(); throw e; }
  const src = ctx.createBufferSource(); src.buffer = ab;
  const rate = Number(S.fileSpeed) || 1; src.playbackRate.value = rate;
  const dest = ctx.createMediaStreamDestination(); src.connect(dest);
  const an = ctx.createAnalyser(); an.fftSize = 512; src.connect(an);
  if (S.filePlay) src.connect(ctx.destination);
  let failed = null, lastEnd = 0, t0 = 0;
  const pos = () => Math.max(0, (ctx.currentTime - t0) * rate);
  const rec = startChromeRec(dest.stream.getAudioTracks()[0], S.fileLang === 'auto' ? S.lang : S.fileLang, {
    onFinal: (t, conf) => {
      if (unclearChrome(conf)) return; t = clean(t); if (!t) return;
      const now = Math.min(ab.duration, pos());
      const start = Math.max(lastEnd, now - Math.max(1, t.split(' ').length * 0.32));
      addFileLine(start, Math.max(start + 0.5, now), t); lastEnd = now;
    },
    onError: (c) => { failed = recErrorText(c); },
  });
  await sleep(400); // let recognition get ready before the audio starts
  if (ctx.state === 'suspended') await ctx.resume();
  t0 = ctx.currentTime; src.start();
  run.stopAudio = () => { try { src.stop(); } catch {} };
  const buf = new Float32Array(512);
  await new Promise((res) => {
    src.onended = () => { clearInterval(iv); res(); };
    var iv = setInterval(() => {
      if (run.stop || failed || pos() > ab.duration + 0.3) { clearInterval(iv); try { src.stop(); } catch {} res(); return; }
      an.getFloatTimeDomainData(buf); level = rmsOf(buf, 0, buf.length);
      setStatus(`Listening… ${clock(Math.min(pos(), ab.duration))} of ${clock(ab.duration)}${rate !== 1 ? ` at ${rate}× speed` : ''}`, pos() / ab.duration);
    }, 250);
  });
  if (!run.stop && !failed) { setStatus('Finishing the last words…', 0.99); await sleep(1800); }
  rec.stop(); ctx.close();
  if (failed) { setStatus(failed, 0); return; }
  if (run.stop) return;
  setStatus(`Done · ${fileLines.length} lines`, 1); hideStatus(2500);
  if (!fileLines.length) $('#transcript').innerHTML = '<span class="hint">No clear speech was heard in this file.</span>';
}
async function fileViaDeepgram(audio, run) {
  let failed = null;
  const dg = openDeepgram({
    onFinal: (t, m) => { t = clean(t); if (t) addFileLine(m.start, m.start + m.duration, t); },
    onClose: (e, opened) => { if (!opened) failed = 'Could not connect to Deepgram. Check your key with "Test key" on the Live captions tab.'; },
  }, S.fileLang === 'auto' ? S.lang : S.fileLang);
  run.dg = dg;
  const step = SR16 / 2; // half a second of audio every 25 ms = about 20x real time
  for (let i = 0; i < audio.length; i += step) {
    if (run.stop || failed || dg.ws.readyState > 1) break;
    dg.push(audio.subarray(i, i + step));
    if (i % (SR16 * 10) < step) setStatus(`Listening… ${clock(i / SR16)} of ${clock(audio.length / SR16)}`, i / audio.length);
    await sleep(25);
  }
  if (run.stop) { dg.close(); return; }
  setStatus('Finishing the last words…', 0.99);
  await dg.finish();
  if (failed) { setStatus(failed, 0); return; }
  setStatus(`Done · ${fileLines.length} lines`, 1); hideStatus(2500);
  if (!fileLines.length) $('#transcript').innerHTML = '<span class="hint">No clear English speech was heard in this file.</span>';
}
$('#fileStop').onclick = () => {
  if (!fileRun) return;
  fileRun.stop = true;
  if (fileRun.dg) fileRun.dg.close(); else if (fileRun.stopAudio) fileRun.stopAudio(); else resetWorker();
  setStatus('Stopped. What was done so far is kept below.', 0); hideStatus(3000);
};
const fileText = () => fileLines.map((l) => (S.fileTs ? `[${clock(l.start)}] ` : '') + l.text).join('\n');
const baseName = () => (fileObj ? fileObj.name.replace(/\.[^.]+$/, '') : 'transcript');
$('#fCopy').onclick = () => fileLines.length ? copyText(fileText()) : toast('No transcript yet.');
$('#fTxt').onclick = () => fileLines.length ? download(baseName() + '.txt', fileText()) : toast('No transcript yet.');
$('#fSrt').onclick = () => fileLines.length
  ? download(baseName() + '.srt', fileLines.map((l, i) => `${i + 1}\n${srtTime(l.start)} --> ${srtTime(l.end)}\n${l.text}\n`).join('\n'))
  : toast('No transcript yet.');
$('#player').addEventListener('timeupdate', () => {
  const t = $('#player').currentTime;
  document.querySelectorAll('#transcript .ln').forEach((el, i) => {
    const l = fileLines[i]; el.style.background = l && t >= l.start && t < l.end ? 'var(--panel2)' : '';
  });
});

/* ---------------- SPEECH TO TEXT (dictation) ---------------- */
const ta = $('#dictText');
const undoStack = [];
let dict = null;
try { ta.value = localStorage.getItem('hearit.dict') || ''; } catch {}
ta.addEventListener('input', () => { try { localStorage.setItem('hearit.dict', ta.value); } catch {} });

function applyCommands(t) {
  if (!S.cmds) return t;
  return t
    .replace(/\s*\b(new paragraph)\b\s*/gi, '\n\n')
    .replace(/\s*\b(new line|next line)\b\s*/gi, '\n')
    .replace(/\s*\b(period|full stop)\b/gi, '.')
    .replace(/\s*\bcomma\b/gi, ',')
    .replace(/\s*\bquestion mark\b/gi, '?')
    .replace(/\s*\bexclamation (point|mark)\b/gi, '!')
    .replace(/\s*\bcolon\b/gi, ':');
}
function insertText(raw) {
  let t = raw.trim();
  if (!t) return;
  if (S.cmds && /^(delete that|scratch that|undo that)[.!]?$/i.test(t)) { undo(); return; }
  t = applyCommands(clean(t, { sounds: false }));
  undoStack.push(ta.value); if (undoStack.length > 100) undoStack.shift();
  const pos = ta.selectionStart ?? ta.value.length, end = ta.selectionEnd ?? pos;
  const before = ta.value.slice(0, pos), after = ta.value.slice(end);
  if (!before.trim() || /[.!?]\s*$|\n\s*$/.test(before)) t = t.charAt(0).toUpperCase() + t.slice(1);
  if (before && !/\s$/.test(before) && !/^[.,!?:\n]/.test(t)) t = ' ' + t;
  ta.value = before + t + after;
  const p = before.length + t.length; ta.setSelectionRange(p, p);
  ta.dispatchEvent(new Event('input'));
}
function undo() {
  if (!undoStack.length) { toast('Nothing to undo.'); return; }
  ta.value = undoStack.pop(); ta.dispatchEvent(new Event('input'));
}
async function startDict() {
  if (dict) return stopDict();
  const btn = $('#dictGo');
  if (S.dictEngine === 'deepgram') {
    if (needKey()) return;
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch { setStatus('Microphone permission was blocked. Click the icon left of the web address and allow the microphone.', 0); return; }
    const me = (dict = { stream, rel: new Releaser(insertText) });
    me.dg = openDeepgram({
      onOpen: () => { $('#dictState').innerHTML = '<span class="live-dot"></span>Listening… talk now'; },
      onFinal: (t) => { me.rel.update(splitW(t), true); }, // also keeps the last words after Stop
      onInterim: (t) => { if (dict === me) me.rel.update(splitW(t), false); },
      onClose: (e, opened) => {
        if (dict !== me) return;
        setStatus(opened ? 'Lost the connection to Deepgram. Press Start talking again.' : 'Could not connect to Deepgram. Check your key with "Test key" on the Live captions tab.', 0);
        stopDict();
      },
    });
    me.cap = await capture(stream, (x, rms) => { level = rms; me.dg.push(x); });
    $('#dictState').textContent = 'Connecting…';
    btn.textContent = 'Stop'; btn.className = 'btn stop';
    return;
  }
  if ((S.dictEngine === 'browser' || S.dictEngine === 'auto') && SpeechRec) {
    let stream = null;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch { setStatus('Microphone permission was blocked. Click the icon left of the web address and allow the microphone.', 0); return; }
    const me = (dict = { stream, rel: new Releaser(insertText) });
    me.cap = await capture(stream, (x, rms) => { level = rms; if (me.ws) me.ws.push(x, rms); });
    if (S.dictEngine === 'auto') {
      const model = await resolveModel(S.liveModel, S.lang);
      ensureAI(model, true).then(() => {
        if (dict !== me || !me.rec) return;
        const old = me.rec; me.rec = null;
        me.ws = new WhisperStream(model, S.lang, { onFinal: (t) => insertText(t), onError: (e) => setStatus('Speech error: ' + e.message, 0) });
        setTimeout(() => { try { old.stop(); } catch {} me.rel.update(me.rel.prev, true); }, 1200);
        $('#dictState').innerHTML = '<span class="live-dot"></span>Talk now · Whisper AI';
      }).catch(() => {});
    }
    me.rec = startChromeRec(stream.getAudioTracks()[0], S.lang, {
      onStatus: (s) => { if (dict === me && me.rec) $('#dictState').innerHTML = '<span class="live-dot"></span>' + (S.dictEngine === 'auto' ? 'Talk now · instant mode, AI on the way' : chromeLabel(s).replace('Listening', 'Talk now')); },
      onFinal: (t) => { me.rel.update(splitW(t), true); },
      onInterim: (t) => { if (dict === me && me.rec) me.rel.update(splitW(t), false); },
      onError: (c) => { if (dict === me && S.dictEngine !== 'auto') { setStatus(recErrorText(c), 0); stopDict(); } },
    });
    if (S.dictEngine === 'auto' && me.rec) $('#dictState').innerHTML = '<span class="live-dot"></span>Talk now · instant mode, AI on the way';
  } else {
    if (live && live.engine === 'whisper') { toast('Stop live captions first.'); return; }
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch { setStatus('Microphone permission was blocked. Click the icon left of the web address and allow it.', 0); return; }
    const me = (dict = { stream });
    btn.textContent = 'Stop'; btn.className = 'btn stop';
    $('#dictState').textContent = 'Loading AI…';
    const model = await resolveModel(S.liveModel, S.lang);
    try { await ensureAI(model, false); } catch (e) { if (dict === me) { setStatus('The AI failed to load: ' + e.message, 0); stopDict(); } return; }
    if (dict !== me) return;
    me.ws = new WhisperStream(model, S.lang, {
      onFinal: (t) => insertText(t),
      onError: (e) => setStatus('Speech error: ' + e.message, 0),
    });
    me.cap = await capture(stream, (x, rms) => { level = rms; if (me.ws) me.ws.push(x, rms); });
    $('#dictState').innerHTML = '<span class="live-dot"></span>Talk now · AI on this computer';
    return;
  }
  btn.textContent = 'Stop'; btn.className = 'btn stop';
}
async function stopDict() {
  const d = dict; dict = null;
  const btn = $('#dictGo'); btn.textContent = 'Start talking'; btn.className = 'btn primary';
  $('#dictInterim').textContent = ''; $('#dictState').textContent = '';
  if (!d) return;
  if (d.rec) { const r = d.rec; setTimeout(() => { r.stop(); d.cap && d.cap.close(); d.stream && d.stream.getTracks().forEach((t) => t.stop()); }, 700); if (d.ws) d.ws.stop(); return; }
  d.cap && d.cap.close(); d.stream.getTracks().forEach((t) => t.stop());
  if (d.dg) { d.dg.finish().catch(() => {}); return; }
  if (d.ws) { btn.disabled = true; $('#dictState').textContent = 'Finishing…'; await d.ws.flush(); btn.disabled = false; $('#dictState').textContent = ''; }
}
$('#dictGo').onclick = startDict;
$('#dCopy').onclick = () => copyText(ta.value);
$('#dSave').onclick = () => ta.value.trim() ? download('speech-to-text.txt', ta.value) : toast('Nothing to save yet.');
$('#dUndo').onclick = undo;
$('#dClear').onclick = () => { if (!ta.value) return; undoStack.push(ta.value); ta.value = ''; ta.dispatchEvent(new Event('input')); toast('Cleared. Press Undo to get it back.'); };
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.code === 'Space' && $('#tab-dict').classList.contains('on')) { e.preventDefault(); startDict(); }
});

/* ---------------- living sound wave ---------------- */
let level = 0;
{
  const cv = $('#viz'), g = cv.getContext('2d');
  let w = 0, h = 0, amp = 0, t = 0;
  const size = () => { const r = window.devicePixelRatio || 1; w = cv.clientWidth; h = cv.clientHeight; cv.width = w * r; cv.height = h * r; g.setTransform(r, 0, 0, r, 0, 0); };
  const vizRO = new ResizeObserver(size); vizRO.observe(cv);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const waves = [
    { c: ['rgba(124,243,255,0)', 'rgba(124,243,255,.9)', 'rgba(124,140,255,0)'], k: 1.6, s: 1, p: 0, lw: 2.2 },
    { c: ['rgba(124,140,255,0)', 'rgba(124,140,255,.7)', 'rgba(124,243,255,0)'], k: 2.3, s: -1.3, p: 1.7, lw: 1.6 },
    { c: ['rgba(255,154,139,0)', 'rgba(255,154,139,.45)', 'rgba(255,154,139,0)'], k: 1.1, s: 0.7, p: 3.1, lw: 1.2 },
  ];
  function frame() {
    if (document.hidden || !$('#tab-live').classList.contains('on')) { requestAnimationFrame(frame); return; }
    const target = live ? Math.min(1, 0.12 + level * 9) : 0.08;
    amp += (target - amp) * 0.12; level *= 0.9; t += still ? 0 : 0.016;
    g.clearRect(0, 0, w, h);
    const mid = h * (S.pos === 'top' ? 0.68 : 0.3);
    g.globalCompositeOperation = 'lighter';
    for (const v of waves) {
      const grad = g.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, v.c[0]); grad.addColorStop(0.5, v.c[1]); grad.addColorStop(1, v.c[2]);
      g.strokeStyle = grad; g.lineWidth = v.lw; g.shadowColor = v.c[1]; g.shadowBlur = 18;
      g.beginPath();
      for (let x = 0; x <= w; x += 4) {
        const u = x / w, env = Math.sin(Math.PI * u) ** 2;
        const y = mid + Math.sin(u * Math.PI * 2 * v.k + t * 2.2 * v.s + v.p) * env * h * 0.22 * amp
          + Math.sin(u * Math.PI * 7 + t * 3.1 * v.s) * env * h * 0.03 * amp;
        x ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.stroke();
    }
    // soft glow orb in the middle
    const r = Math.min(w, h) * (0.18 + amp * 0.12);
    const og = g.createRadialGradient(w / 2, mid, 0, w / 2, mid, r);
    og.addColorStop(0, `rgba(124,243,255,${0.10 + amp * 0.18})`); og.addColorStop(1, 'rgba(124,140,255,0)');
    g.fillStyle = og; g.shadowBlur = 0; g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'source-over';
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

/* ---------------- tabs, install, offline ---------------- */
document.querySelectorAll('nav [role=tab]').forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll('nav [role=tab]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.id === 'tab-' + b.dataset.tab));
    try { localStorage.setItem('hearit.tab', b.dataset.tab); } catch {}
  };
});
try { const t = localStorage.getItem('hearit.tab'); if (t) document.querySelector(`nav [data-tab="${t}"]`)?.click(); } catch {}

let installEvt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; $('#installBtn').style.display = 'inline-block'; });
$('#installBtn').onclick = async () => {
  if (!installEvt) return;
  installEvt.prompt(); await installEvt.userChoice; installEvt = null; $('#installBtn').style.display = 'none';
};
window.addEventListener('appinstalled', () => toast('Installed! Find HearIt Captions in your apps.'));
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});

if (location.protocol === 'file:') {
  setStatus('Open this app from its website link (or a local server), not by double-clicking the file. Some parts will not work from a file.', 0);
}

bindSettings();
setTimeout(async () => { // first visit only: download the AI in the background. After that, nothing loads until you press Start.
  if (![S.engine, S.dictEngine, S.fileEngine].some((e) => e === 'auto' || e === 'whisper')) return;
  const model = await resolveModel(S.liveModel, S.lang);
  let saved = false; try { saved = localStorage.getItem('hearit.ai.' + model) === '1'; } catch {}
  if (saved || await isCached(model)) return;
  try { await ensureAI(model, true); } catch {}
}, 2500);
renderCaps();
