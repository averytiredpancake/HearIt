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
  dictEngine: 'auto', cmds: true, capMode: 'words', speed: 'instant', v: 7,
  trTo: 'off', trShowOrig: true, capFont: 'geist', capOutline: false, words: '',
  alerts: false, alertSet: ['doorbell', 'alarm', 'phone', 'baby', 'glass'], alertName: '', alertNotify: false,
  fileSpk: true, readAlong: true, pipW: 0, pipH: 0,
  capFg: '#ffffff', capBg: '#000000', capBgA: 85, pipBg: 'auto', pipColor: '#000000', overlay: false,
};
let S = { ...DEF };
try {
  const saved = JSON.parse(localStorage.getItem('hearit.settings') || '{}');
  if (!saved.v) for (const k of ['seg', 'sounds']) delete saved[k];
  if ((saved.v || 0) < 4) for (const k of ['engine', 'dictEngine', 'fileEngine', 'showInterim', 'liveModel', 'fileModel', 'seg', 'gpu']) delete saved[k];
  if ((saved.v || 0) < 5) for (const k of ['engine', 'dictEngine', 'localSR']) delete saved[k];
  if ((saved.v || 0) < 6) for (const k of ['theme', 'size', 'lines', 'capFont', 'speed']) delete saved[k]; // new YouTube-style default
  if ((saved.v || 0) < 7) { if (saved.theme === 'yt') delete saved.theme; if (saved.capFont === 'roboto') delete saved.capFont; if (saved.size === 30 && saved.lines === 2) { delete saved.size; delete saved.lines; } } // undo YouTube look
  Object.assign(S, saved, { v: 7 });
} catch {}
function save() { try { localStorage.setItem('hearit.settings', JSON.stringify(S)); } catch {} }

const LABELS = {
  capBgA: (v) => v + '%',
  delay: (v) => v == 0 ? 'none' : v + ' s', upd: (v) => v + ' s', size: (v) => v + ' px', lines: (v) => v,
  seg: (v) => v + ' s', clearAfter: (v) => v == 0 ? 'never' : v + ' s',
};
const THEMES = {
  wb: ['#ffffff', 'rgba(0,0,0,.85)'], yb: ['#ffe14d', 'rgba(0,0,0,.9)'],
  bw: ['#111111', 'rgba(255,255,255,.95)'], clear: ['#ffffff', 'rgba(0,0,0,.35)'], movie: ['#ffffff', 'rgba(0,0,0,0)'], yt: ['#ffffff', 'rgba(8,8,8,.75)'], custom: ['#ffffff', 'rgba(0,0,0,.85)'],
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
    el.addEventListener(el.tagName === 'TEXTAREA' || el.type === 'range' || el.type === 'color' ? 'input' : 'change', () => {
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
  const spSegs = document.querySelectorAll('.speedSeg button');
  const markSp = () => spSegs.forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.v === S.speed)));
  spSegs.forEach((b) => { b.onclick = () => { S.speed = b.dataset.v; save(); markSp(); if (live || dict) toast('New speed starts next time you press Start.'); }; });
  markSp();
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
  if (key === 'trTo' || key === 'lang') { showTrHint(); $('#trOrigBox').hidden = S.trTo === 'off'; if (S.trTo !== 'off' && S.trTo !== S.lang) getTranslator(S.lang, S.trTo).catch(() => {}); }
  if (['capFont', 'capOutline', 'capFg', 'capBg', 'capBgA', 'pipBg', 'pipColor'].includes(key)) applyCaptionStyle();
  if (['size', 'lines', 'theme', 'capFont', 'capFg'].includes(key)) { ovLast = ''; sendOverlay(); }
  if (key === 'alerts') { $('#alertBoxSet').hidden = !S.alerts; if (S.alerts) getClassifier().catch(() => {}); }
  if (key === 'alertNotify' && S.alertNotify && 'Notification' in window) Notification.requestPermission();
  if (key === 'readAlong') $('#transcript').classList.toggle('ra', S.readAlong);
  if (key === 'fileTs') $('#transcript').classList.toggle('nots', !S.fileTs);
}
function applyCaptionStyle() {
  let [fg, bg] = THEMES[S.theme] || THEMES.wb;
  if (S.theme === 'custom') { fg = S.capFg; bg = hexA(S.capBg, S.capBgA); }
  loadFont(document, S.capFont); if (pipWin) loadFont(pipWin.document, S.capFont);
  const cc = $('#customColors'); if (cc) cc.hidden = S.theme !== 'custom';
  const pc = $('#pipColorBox'); if (pc) pc.hidden = S.pipBg !== 'custom';
  for (const root of [document.documentElement, pipWin && pipWin.document.documentElement].filter(Boolean)) {
    root.style.setProperty('--cap-size', S.size + 'px');
    root.style.setProperty('--cap-lines', S.lines);
    root.style.setProperty('--cap-fg', fg);
    root.style.setProperty('--cap-bg', bg);
    root.style.setProperty('--cap-font', FONTS[S.capFont] || FONTS.geist);
    root.style.setProperty('--cap-shadow', S.capOutline || S.theme === 'movie' ? OUTLINE : 'none');
  }
  if (pipWin) {
    const pb = S.pipBg === 'black' ? '#000' : S.pipBg === 'custom' ? S.pipColor : S.theme === 'movie' || S.theme === 'yt' ? '#000' : bg.replace(/[\d.]+\)$/, '1)');
    pipWin.document.documentElement.style.background = pb; pipWin.document.body.style.background = pb;
  }
  for (const box of [$('#caps'), pipCaps].filter(Boolean)) { box.classList.toggle('movie', S.theme === 'movie'); box.classList.toggle('yt', S.theme === 'yt'); }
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
// AI glitch guard: "guide, guide, guide, guide" -> "guide". Also drops output that is mostly one repeated word.
function dropLoops(t) {
  t = t.replace(/\b([\p{L}\p{N}']+)(?:[\s,.!?-]+\1\b){2,}[,.!?]?/giu, '$1');
  t = t.replace(/\b((?:[\p{L}\p{N}']+\s+){1,3}[\p{L}\p{N}']+)(?:[\s,.!?-]+\1\b){2,}/giu, '$1');
  const w = (t.toLowerCase().match(/[\p{L}\p{N}']+/gu) || []);
  if (w.length >= 6 && new Set(w).size / w.length < 0.3) return '';
  return t;
}
const FOREIGN = /foreign language|speaking in [a-z]+|\[foreign\]|\(foreign\)|non-english/i;

function clean(text, { live = false, sounds = S.sounds } = {}) {
  if (S.skipUnclear && FOREIGN.test(text || '')) return '';
  let t = (text || '').replace(/\[\s*BLANK_AUDIO\s*\]|\[\s*silence\s*\]/gi, ' ');
  if (!sounds) t = t.replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*/g, ' ');
  t = t.replace(/\s+/g, ' ').trim();
  if (live && FAKE.test(t)) return '';
  t = dropLoops(t);
  if (!t) return '';
  for (const [re, to] of getFixes()) t = t.replace(re, to);
  t = applyWordList(t);
  if (S.mask) t = t.replace(SWEARS, (w) => w[0] + '*'.repeat(w.length - 1));
  return t;
}

/* ---------------- words to listen for ---------------- */
let wordListCache = null, wordListSrc = null;
function wordList() {
  if (wordListSrc === S.words) return wordListCache;
  wordListSrc = S.words;
  wordListCache = S.words.split(/[\n,]+/).map((w) => w.trim()).filter((w) => w && w.length < 40).slice(0, 60);
  return wordListCache;
}
function lev(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}
// Snaps near-misses to your words: "jinwu" -> "Jinwoo", "gyat" -> "gyatt". Keeps punctuation.
function applyWordList(t) {
  const list = wordList(); if (!list.length || !t) return t;
  const singles = list.filter((w) => !/[\s-]/.test(w)).map((w) => [w, w.toLowerCase()]);
  for (const w of list.filter((x) => /[\s-]/.test(x))) {
    t = t.replace(new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[\s-]+/g, '[\\s-]+'), 'gi'), w);
  }
  return t.replace(/[\p{L}\p{N}']+/gu, (tok) => {
    const lo = tok.toLowerCase();
    if (lo.length < 3) return tok;
    let best = null, bestD = 99;
    for (const [w, wl] of singles) {
      if (wl === lo) return w;
      if (wl[0] !== lo[0] || wl.length < 4) continue;
      const max = wl.length >= 5 ? 2 : 1;
      const d = lev(lo, wl, max);
      if (d <= max && d < bestD) { best = w; bestD = d; }
    }
    return best || tok;
  });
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
let lagShown = 0;
function showLag(me, model, s) {
  if (live !== me || performance.now() - lagShown < 600) return; lagShown = performance.now();
  const tot = s + S.delay;
  $('#liveState').innerHTML = `<span class="live-dot"></span>Listening · ${aiName(model)} · <b style="color:${tot < 1 ? 'var(--good)' : tot < 1.6 ? 'var(--a1)' : 'var(--warm)'}">${tot.toFixed(1)} s behind</b>`;
}
const aiName = (m) => /moonshine/i.test(m) ? 'Moonshine AI (fast)' : 'Whisper AI';
let gpuCache;
async function gpuInfo() {
  if (gpuCache !== undefined) return gpuCache;
  try { const a = navigator.gpu && await navigator.gpu.requestAdapter(); gpuCache = a ? { f16: a.features.has('shader-f16') } : null; }
  catch { gpuCache = null; }
  return gpuCache;
}
async function resolveModel(m, lang, kind = 'live') {
  if (kind === 'live' && whisperTask() === 'translate') return (S.gpu && await gpuInfo()) ? 'onnx-community/whisper-small' : 'onnx-community/whisper-base';
  if (m !== 'auto') return m;
  const g = S.gpu ? await gpuInfo() : null;
  const en = !lang || lang === 'en' || lang === 'auto' && S.lang === 'en';
  if (kind === 'live' && en && S.speed === 'instant') return 'onnx-community/moonshine-tiny-ONNX';
  if (kind === 'live' && en && S.speed !== 'accurate') return g ? 'onnx-community/moonshine-base-ONNX' : 'onnx-community/moonshine-tiny-ONNX';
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
function transcribe(audio, model, { timestamps = false, language = 'en', task = 'transcribe' } = {}) {
  const copy = audio.slice();
  return ask({ type: 'transcribe', audio: copy, model, gpu: S.gpu, timestamps, language, task }, [copy.buffer]);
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
  let stopped = false, cur = null, local = false, netFails = 0, noPhrases = false;
  const make = () => {
    const r = new SpeechRec();
    r.continuous = true; r.interimResults = true; r.lang = tag; r.maxAlternatives = 1;
    if (local && 'processLocally' in r) r.processLocally = true;
    if (!noPhrases && wordList().length && 'phrases' in r && window.SpeechRecognitionPhrase) {
      try { r.phrases = wordList().map((w) => new SpeechRecognitionPhrase(w, 5)); } catch {}
    }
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
      if (e.error === 'phrases-not-supported') { noPhrases = true; return; }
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
  const out = new Set(wordList().slice(0, 20));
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
      if (S.speed === 'fast') s = Math.max(s, hyp.length - 2); // fastest: only the newest 2 words wait for a second listen
      if (S.speed === 'instant') s = Math.max(s, hyp.length - 1); // instant: only the very newest word waits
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
    this.msh = /moonshine/i.test(model);
    this.timer = setInterval(() => this.tick(), 50);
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
    if (len < SR16 * (S.speed === 'instant' ? 0.25 : S.speed === 'fast' ? 0.35 : 0.6)) return;
    const endUtt = (len - this.lastSpeech) / SR16 >= (S.speed === 'instant' ? 0.5 : 0.8);
    var gap = S.speed === 'instant' ? 40 : S.speed === 'fast' ? 150 : S.speed === 'balanced' ? 250 : S.capMode === 'words' ? 300 : 550;
    if (!endUtt && performance.now() - this.lastRun < gap) return;
    this.lastRun = performance.now();
    const cut = endUtt ? Math.min(len, this.lastSpeech + SR16 * 0.3) : len;
    this.busy = true;
    const t0 = performance.now();
    try {
      const r = await transcribe(seg.get(cut), this.model, this.msh ? {} : { language: this.lang, timestamps: true, task: whisperTask() });
      if (this.stopped) return;
      if (endUtt) { // speaker paused: finish this bit and start fresh
        this.rel.update(this.wordsOf(r), true);
        seg.drop(cut); this.lastSpeech -= cut; if (this.lastSpeech <= 0) this.lastSpeech = -1;
        return;
      }
      const before = this.rel.shown;
      this.rel.update(this.wordsOf(r), false);
      if (this.rel.shown > before && this.h.onLag) {
        // newest shown word was heard roughly one word (~0.35 s) before the end of this audio
        const lag = (performance.now() - t0) / 1000 + (this.rel.prev.length - this.rel.shown) * 0.35 + gap / 2000;
        this.lag = this.lag == null ? lag : this.lag * 0.8 + lag * 0.2; this.h.onLag(this.lag);
      }
      if (this.msh) { // Moonshine has no timestamps: keep each piece short by finishing it at a quiet spot
        const maxLen = S.speed === 'instant' ? 3.5 : S.speed === 'fast' ? 5 : 7;
        if (cut / SR16 > maxLen) {
          const c = quietIdx(seg.data, (maxLen - 2) * SR16, cut - SR16 * 0.4);
          const r2 = await transcribe(seg.get(c), this.model, {});
          if (this.stopped) return;
          const w2 = this.wordsOf(r2);
          if (w2.length >= this.rel.shown) this.rel.update(w2, true); else this.rel.consume(w2.length);
          seg.drop(c); this.lastSpeech = Math.max(-1, this.lastSpeech - c);
        }
        return;
      }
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
      try { const r = await transcribe(this.seg.get(Math.min(this.seg.len, this.lastSpeech + SR16 * 0.3)), this.model, this.msh ? {} : { language: this.lang }); this.rel.update(this.wordsOf(r), true); } catch {}
    } else this.rel.update(this.rel.prev, true);
  }
  stop() { this.stopped = true; clearInterval(this.timer); }
}

/* ---------------- LIVE CAPTIONS ---------------- */
let live = null;
let capLines = [], capInterim = '', lastShown = 0;
const historyItems = [];
let pipWin = null, pipCaps = null;

/* ---------- clear overlay (Windows helper) ---------- */
const OV = 'http://localhost:47811';
let ovLast = '', ovTimer = null, ovOk = false;
function sendOverlay() {
  if (!S.overlay) return;
  clearTimeout(ovTimer);
  ovTimer = setTimeout(() => {
    let text = capLines.map((c) => c.t).join(' ') + (capInterim ? ' ' + capInterim : '');
    if (text.length > 320) text = '…' + text.slice(-320).replace(/^\S*\s/, '');
    const fg = S.theme === 'custom' ? S.capFg : (THEMES[S.theme] || THEMES.wb)[0];
    const p = JSON.stringify({ text, size: S.size, lines: S.lines, font: S.capFont, fg: fg === '#111111' ? '#ffffff' : fg, bg: S.theme === 'yt' ? '#BF080808' : '#00000000' });
    if (p === ovLast) return; ovLast = p;
    fetch(OV + '/caption', { method: 'POST', mode: 'no-cors', body: p }).catch(() => {});
  }, 40);
}
async function pingOverlay() {
  const st = $('#ovState'); if (!st) return;
  if (!S.overlay) return;
  try { const r = await fetch(OV + '/ping', { cache: 'no-store' }); ovOk = r.ok; } catch { ovOk = false; }
  st.textContent = ovOk ? 'Clear captions are on ✓ (close them from the tray icon)' : 'Double-click "HearIt Overlay" in your Downloads. Click Allow if Chrome asks.';
  st.style.color = ovOk ? 'var(--good)' : 'var(--mute)';
  if (ovOk) { ovLast = ''; sendOverlay(); }
}
setInterval(pingOverlay, 4000);

let capsPaused = false;
function renderCaps(animateLast = false) {
  sendOverlay();
  if (capsPaused) return;
  for (const box of [$('#caps'), pipCaps].filter(Boolean)) {
    if (!capLines.length && !capInterim) { box.replaceChildren(); continue; }
    const wrap = document.createElement('div'), line = document.createElement('span'); line.className = 'line'; wrap.append(line);
    capLines.forEach((c, i) => {
      const s = document.createElement('span'); s.textContent = c.t + ' ';
      if (animateLast && i === capLines.length - 1) s.className = 'pop';
      line.append(s);
    });
    const lastO = capLines.length && capLines[capLines.length - 1].o;
    if (lastO && S.trShowOrig) { const o = document.createElement('span'); o.className = 'orig'; o.textContent = lastO; wrap.append(o); }
    box.classList.toggle('has-orig', !!(lastO && S.trShowOrig));
    if (capInterim) { const s = document.createElement('span'); s.className = 'interim'; s.textContent = capInterim; line.append(s); }
    box.replaceChildren(wrap);
  }
  $('#idle').style.opacity = live || capLines.length ? '0' : '1';
}
function emit(kind, text) {
  if (kind === 'final' && text) {
    checkNameAlert(text);
    if (trActive()) { trFeed(text); return; }
  }
  showPiece(kind, text);
}
function showPiece(kind, text, orig) {
  const run = () => {
    if (kind === 'final') { capLines.push({ t: text, o: orig }); if (capLines.length > 12) capLines.shift(); capInterim = ''; addHistory(text, orig); }
    else capInterim = text;
    if (text) lastShown = Date.now();
    renderCaps(kind === 'final');
  };
  if (S.delay > 0) setTimeout(run, S.delay * 1000); else run();
}
function addHistory(text, orig) {
  const h = $('#history');
  if (!historyItems.length) h.textContent = '';
  const time = new Date();
  const prev = historyItems[historyItems.length - 1];
  const para = !!prev && time - prev.time > 2500; // long pause: new paragraph (often a new speaker)
  historyItems.push({ time, text, orig, para });
  h.append(document.createTextNode((para ? '\n\n' : '') + text + ' '));
  h.scrollTop = h.scrollHeight;
}

/* ---------------- translation ---------------- */
let trObj = null, trKey = '', trWarned = false, trBuf = '', trTimer = null, trChain = Promise.resolve();
const hasTranslator = () => 'Translator' in self;
function whisperTask() { // Whisper can translate into English by itself when Chrome's translator isn't there
  return S.trTo === 'en' && S.lang !== 'en' && !hasTranslator() ? 'translate' : 'transcribe';
}
const trActive = () => S.trTo !== 'off' && S.trTo !== S.lang && !(whisperTask() === 'translate' && live && live.ws);
async function getTranslator(src, dst) {
  const key = src + '>' + dst;
  if (trKey === key && trObj) return trObj;
  if (!hasTranslator()) return null;
  trKey = key; trObj = null;
  const av = await Translator.availability({ sourceLanguage: src, targetLanguage: dst });
  if (av === 'unavailable') return null;
  trObj = await Translator.create({
    sourceLanguage: src, targetLanguage: dst,
    monitor(m) { m.addEventListener('downloadprogress', (e) => { if (e.loaded < 1) setStatus(`Getting the ${dst.toUpperCase()} translator ready… ${Math.round(e.loaded * 100)}% (first time only)`, e.loaded); else hideStatus(800); }); },
  });
  return trObj;
}
async function translateText(text, src = S.lang, dst = S.trTo) {
  const t = await getTranslator(src, dst);
  if (!t) {
    if (!trWarned) { trWarned = true; setStatus(hasTranslator() ? 'Chrome can\'t translate between those two languages yet.' : 'Translation needs Chrome 138 or newer on a computer. Update Chrome to turn it on.', 0); }
    return null;
  }
  return t.translate(text);
}
function trFeed(t) {
  trBuf += (trBuf ? ' ' : '') + t;
  clearTimeout(trTimer);
  if (/[.!?…]["')\]]*$/.test(t) || splitW(trBuf).length > 16) trFlush(); else trTimer = setTimeout(trFlush, 1200);
}
function trFlush() {
  const src = trBuf.trim(); trBuf = ''; clearTimeout(trTimer);
  if (!src) return;
  trChain = trChain.then(async () => {
    let out = null; try { out = await translateText(src); } catch {}
    showPiece('final', out || src, out ? src : undefined);
  });
}
function showTrHint() {
  const el = $('#trHint');
  if (S.trTo === 'off') { el.hidden = true; return; }
  el.hidden = false;
  el.textContent = hasTranslator() ? `Set "Language" (More settings) to the language being spoken. Translation runs on this computer.`
    : (S.trTo === 'en' ? 'Your Chrome has no built-in translator, so the Whisper AI will translate into English itself.' : 'Translation into this language needs Chrome 138 or newer on a computer.');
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
  live = { histStart: historyItems.length, stream, engine, seg: new Buf(), lastSpeech: -1, floor: 0.01, busy: false, ready: false, retries: 0 };
  stream.getTracks().forEach((t) => t.addEventListener('ended', () => live && live.stream === stream && stopLive()));
  live.cap = await capture(stream, (x, rms) => {
    level = rms;
    if (!live) return;
    feedAlerts(x);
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
    if (S.speed === 'instant') { $('#liveState').innerHTML = '<span class="live-dot"></span>Listening · Instant (Chrome speech)'; return; }
    ensureAI(model, true).then(() => {
      if (live !== me) return;
      const old = me.rec; me.rec = null;
      me.ws = new WhisperStream(model, S.lang, {
        onFinal: (t) => { if (live === me && t) emit('final', t); },
        onLag: (s) => showLag(me, model, s),
        onError: (e) => setStatus('Caption error: ' + e.message, 0),
      });
      setTimeout(() => { try { old.stop(); } catch {} me.rel.update(me.rel.prev, true); }, 1200); // small overlap, no gap
      $('#liveState').innerHTML = '<span class="live-dot"></span>Listening · ' + aiName(model);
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
    onLag: (s) => showLag(me, model, s),
    onError: (e) => setStatus('Caption error: ' + e.message, 0),
  });
  $('#liveState').innerHTML = '<span class="live-dot"></span>Listening · ' + aiName(model);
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
  trFlush();
  setTimeout(() => trChain.then(() => saveLiveSession(l.histStart)), S.delay * 1000 + 300);
}

async function popOut() {
  if (pipWin) { pipWin.close(); return; }
  if (!('documentPictureInPicture' in window)) {
    toast('Pop-out needs Chrome or Edge on a computer. Try Full screen instead.', 5000); return;
  }
  try {
    pipWin = await documentPictureInPicture.requestWindow({ width: S.pipW || 760, height: S.pipH || Math.round(S.size * 1.32 * S.lines + 50) });
  } catch (e) { toast('Could not pop out: ' + e.message); return; }
  const d = pipWin.document;
  const link = d.createElement('link'); link.rel = 'stylesheet';
  link.href = 'https://fonts.googleapis.com/css2?family=Geist:wght@600&display=swap';
  const st = d.createElement('style');
  st.textContent = `html,body{margin:0;height:100%;overflow:hidden}
  .caps{box-sizing:border-box;height:100%;color:var(--cap-fg);font:600 var(--cap-size)/1.32 var(--cap-font);letter-spacing:-.01em;text-shadow:var(--cap-shadow);
  padding:.3em .6em;display:flex;flex-direction:column;justify-content:flex-end;overflow:hidden}
  .interim{opacity:.55}.ph{animation:capIn .6s cubic-bezier(.22,1,.36,1)}
  .caps.yt .line{background:var(--cap-bg);-webkit-box-decoration-break:clone;box-decoration-break:clone;padding:.06em .35em;font-weight:500}
  .caps.yt{line-height:1.5}.pop{animation:pop .12s ease-out}@keyframes pop{from{opacity:0}to{opacity:1}}
  @keyframes capIn{from{opacity:0;filter:blur(8px);transform:translateY(6px)}to{opacity:1;filter:none;transform:none}}
  .caps:empty::before{content:"Listening…";opacity:.45}
  .orig{display:block;font-size:.55em;opacity:.65;font-weight:500}`;
  d.head.append(link, st);
  pipCaps = d.createElement('div'); pipCaps.className = 'caps'; d.body.append(pipCaps);
  pipControls(d);
  pipWin.addEventListener('resize', () => { if (!pipWin) return; S.pipW = pipWin.innerWidth; S.pipH = pipWin.innerHeight; save(); });
  applyCaptionStyle(); renderCaps();
  $('#popBtn').textContent = 'Close pop-out';
  pipWin.addEventListener('pagehide', () => { pipWin = null; pipCaps = null; pipAlert = null; capsPaused = false; $('#popBtn').textContent = 'Pop out captions'; });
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
  const l = { start, end, text };
  fileLines.push(l);
  box.append(renderFileLine(l)); box.scrollTop = box.scrollHeight;
}
$('#fileGo').onclick = async () => {
  if (!fileObj || fileRun) return;
  if (S.fileEngine === 'deepgram' && needKey()) return;
  if (S.fileEngine === 'whisper' && live && live.engine === 'whisper') { toast('Stop live captions first. Both use the same speech model.'); return; }
  fileLines = []; fileSessionId = null; raIdx = -1; $('#transcript').innerHTML = '<span class="hint">Working…</span>';
  const run = (fileRun = { stop: false });
  $('#fileGo').disabled = true; $('#fileStop').hidden = false;
  try {
    setStatus('Reading the audio file…', 0.02);
    if (S.fileEngine === 'browser' && SpeechRec) { await fileViaChrome(fileObj, run); await finishFile(run, null); return; }
    const audio = await decodeFile(fileObj);
    if (S.fileEngine === 'deepgram') { await fileViaDeepgram(audio, run); await finishFile(run, audio); return; }
    const parts = splitAudio(audio);
    const fmodel = await resolveModel(S.fileModel, S.fileLang, 'file');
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
      await finishFile(run, audio);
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
  setTimeout(() => { if (fileLines.length && fileSessionId == null) finishFile({ stop: true }, null); }, 500);
  if (fileRun.dg) fileRun.dg.close(); else if (fileRun.stopAudio) fileRun.stopAudio(); else resetWorker();
  setStatus('Stopped. What was done so far is kept below.', 0); hideStatus(3000);
};
const fileText = () => sessToTxt({ kind: S.fileTs ? 'file' : 'x', lines: fileLines.map((l) => ({ a: l.start, t: l.text, s: l.spk, tr: l.tr })) });
const baseName = () => (fileObj ? fileObj.name.replace(/\.[^.]+$/, '') : 'transcript');
$('#fCopy').onclick = () => fileLines.length ? copyText(fileText()) : toast('No transcript yet.');
$('#fTxt').onclick = () => fileLines.length ? download(baseName() + '.txt', fileText()) : toast('No transcript yet.');
$('#fSrt').onclick = () => fileLines.length ? download(baseName() + '.srt', toSrt(fileNorm())) : toast('No transcript yet.');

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
let dictSessionId = null, dictStartVal = '';
async function startDict() {
  if (dict) return stopDict();
  dictStartVal = ta.value;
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
    me.cap = await capture(stream, (x, rms) => { level = rms; feedAlerts(x); if (me.ws) me.ws.push(x, rms); });
    if (S.dictEngine === 'auto') {
      const model = await resolveModel(S.liveModel, S.lang);
      ensureAI(model, true).then(() => {
        if (dict !== me || !me.rec) return;
        const old = me.rec; me.rec = null;
        me.ws = new WhisperStream(model, S.lang, { onFinal: (t) => insertText(t), onError: (e) => setStatus('Speech error: ' + e.message, 0) });
        setTimeout(() => { try { old.stop(); } catch {} me.rel.update(me.rel.prev, true); }, 1200);
        $('#dictState').innerHTML = '<span class="live-dot"></span>Talk now · ' + aiName(model);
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
function saveDict() {
  setTimeout(async () => {
    if (!ta.value.trim() || ta.value === dictStartVal) return;
    const o = { kind: 'dictation', title: 'Speech to text · ' + nice(Date.now()), text: ta.value };
    if (dictSessionId != null) o.id = dictSessionId;
    dictSessionId = await saveSession(o);
  }, 1500);
}
async function stopDict() {
  if (dict) saveDict();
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

/* ================= SOUND ALERTS ================= */
const YAMNET = 'https://storage.googleapis.com/mediapipe-models/audio_classifier/yamnet/float32/1/yamnet.tflite';
const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-audio@1.3.0';
const ALERTS = {
  doorbell: { title: 'Doorbell or knock', re: /doorbell|ding-dong|knock/i },
  alarm: { title: 'Alarm or siren', re: /alarm|siren|smoke detector|buzzer/i },
  phone: { title: 'Phone ringing', re: /telephone|ringtone/i },
  baby: { title: 'Baby crying', re: /baby cry|infant cry/i },
  dog: { title: 'Dog barking', re: /^dog$|^bark$|bow-wow|^howl$|^yip$/i },
  glass: { title: 'Glass breaking', re: /^glass$|shatter|^breaking$/i },
  shout: { title: 'Someone shouting', re: /^shout$|^yell$|screaming/i },
};
let clf = null, clfP = null, alertN = 0;
const alertBuf = new Float32Array(SR16), alertLast = {};
function getClassifier() {
  if (clfP) return clfP;
  clfP = (async () => {
    const mp = await import(MP + '/audio_bundle.mjs');
    const fs = await mp.FilesetResolver.forAudioTasks(MP + '/wasm');
    clf = await mp.AudioClassifier.createFromOptions(fs, { baseOptions: { modelAssetPath: YAMNET }, maxResults: 8, scoreThreshold: 0.12 });
    return clf;
  })();
  clfP.catch(() => { clfP = null; });
  return clfP;
}
function feedAlerts(x) {
  if (!S.alerts || !x || !x.length) return;
  if (!clf) { getClassifier().catch(() => {}); return; }
  let i = 0;
  while (i < x.length) {
    const n = Math.min(x.length - i, SR16 - alertN);
    alertBuf.set(x.subarray(i, i + n), alertN); alertN += n; i += n;
    if (alertN === SR16) { alertN = 0; classifyNow(alertBuf.slice()); }
  }
}
function classifyNow(a) {
  if (rmsOf(a, 0, a.length) < 0.004) return; // silence
  let res; try { res = clf.classify(a, SR16); } catch { return; }
  const best = {};
  for (const r of res || []) {
    for (const c of (r.classifications && r.classifications[0] && r.classifications[0].categories) || []) {
      const name = c.categoryName || c.displayName || '';
      for (const [k, g] of Object.entries(ALERTS)) if (S.alertSet.includes(k) && g.re.test(name) && c.score > (best[k] || 0)) best[k] = c.score;
    }
  }
  for (const [k, sc] of Object.entries(best)) if (sc >= 0.3) fireAlert(k, ALERTS[k].title, `Heard just now · ${Math.round(sc * 100)}% sure`);
}
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function checkNameAlert(t) {
  if (!S.alerts || !S.alertName.trim()) return;
  for (const n of S.alertName.split(',').map((s) => s.trim()).filter(Boolean)) {
    if (new RegExp(`(^|[^\\p{L}])${escRe(n)}([^\\p{L}]|$)`, 'iu').test(t)) { fireAlert('name', `Someone said "${n}"`, `"${t}"`); return; }
  }
}
let titleFlash = null;
function fireAlert(k, title, sub) {
  const now = Date.now();
  if (alertLast[k] && now - alertLast[k] < 8000) return;
  alertLast[k] = now;
  $('#alertTitle').textContent = title; $('#alertSub').textContent = sub;
  const b = $('#alertBox'); b.hidden = false; b.style.animation = 'none'; void b.offsetHeight; b.style.animation = '';
  clearTimeout(fireAlert.t); fireAlert.t = setTimeout(() => { b.hidden = true; if (pipAlert) pipAlert.hidden = true; }, 12000);
  if (pipAlert) { pipAlert.textContent = title; pipAlert.hidden = false; }
  if (S.alertNotify && 'Notification' in window && Notification.permission === 'granted' && (document.hidden || !document.hasFocus())) {
    try { new Notification(title, { body: sub, icon: 'icon-192.png', tag: 'hearit-' + k }); } catch {}
  }
  clearInterval(titleFlash); let n = 0; const base = 'HearIt Captions';
  titleFlash = setInterval(() => { document.title = n++ % 2 ? base : '🔔 ' + title; if (n > 12) { clearInterval(titleFlash); document.title = base; } }, 700);
  addHistoryNote('[' + title + ']');
}
function addHistoryNote(t) {
  const h = $('#history'); if (!historyItems.length) h.textContent = '';
  historyItems.push({ time: new Date(), text: t, note: true });
  h.append(document.createTextNode('\n' + t + '\n')); h.scrollTop = h.scrollHeight;
}

/* ================= LIBRARY (saved on this computer) ================= */
const DB = {
  p: null,
  open() {
    if (this.p) return this.p;
    this.p = new Promise((res, rej) => {
      const r = indexedDB.open('hearit', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('sessions', { keyPath: 'id', autoIncrement: true });
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    return this.p;
  },
  async run(mode, fn) {
    const db = await this.open();
    return new Promise((res, rej) => {
      const t = db.transaction('sessions', mode); const req = fn(t.objectStore('sessions'));
      t.oncomplete = () => res(req && req.result); t.onerror = () => rej(t.error);
    });
  },
  all() { return this.run('readonly', (s) => s.getAll()); },
  put(o) { return this.run('readwrite', (s) => s.put(o)); },
  del(id) { return this.run('readwrite', (s) => s.delete(id)); },
};
const sessText = (x) => x.text != null ? x.text : (x.lines || []).map((l) => l.t).join(' ');
async function saveSession(o) {
  try {
    o.created = o.created || Date.now(); o.text = o.text != null ? o.text : sessText(o);
    const id = await DB.put(o); o.id = id;
    if ($('#tab-lib').classList.contains('on')) renderLib();
    return id;
  } catch { return null; }
}
const nice = (ms) => new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
function saveLiveSession(start) {
  const items = historyItems.slice(start).filter((h) => !h.note);
  if (!items.length) return;
  const t0 = items[0].time.getTime();
  const lines = items.map((h, i) => {
    const a = (h.time.getTime() - t0) / 1000, nx = items[i + 1];
    return { a, b: nx ? Math.max(a + 0.4, (nx.time.getTime() - t0) / 1000) : a + 2.5, t: h.text, o: h.orig, p: h.para };
  });
  saveSession({ kind: 'live', title: 'Live captions · ' + nice(t0), lines, created: t0 });
}
let libKind = 'all', libSel = null, libDelArm = 0;
async function renderLib() {
  let items = [];
  try { items = (await DB.all()).sort((a, b) => b.created - a.created); } catch {}
  const q = $('#libSearch').value.trim().toLowerCase();
  const list = $('#libList'); list.replaceChildren();
  const shown = items.filter((x) => (libKind === 'all' || x.kind === libKind) && (!q || (x.title + ' ' + x.text).toLowerCase().includes(q)));
  if (!shown.length) {
    const d = document.createElement('div'); d.className = 'empty glass';
    d.textContent = items.length ? 'Nothing matches that search.' : 'Nothing saved yet. Your live captions, files and speech-to-text will show up here automatically.';
    list.append(d); return;
  }
  for (const x of shown) {
    const b = document.createElement('button'); b.className = 'libitem glass' + (libSel && libSel.id === x.id ? ' on' : '');
    const t = document.createElement('b'); t.textContent = x.title;
    const m = document.createElement('div'); m.className = 'meta';
    const tag = document.createElement('span'); tag.className = 'tag'; tag.textContent = { live: 'Live', file: 'File', dictation: 'Speech' }[x.kind] || x.kind;
    m.append(tag, `${nice(x.created)} · ${splitW(x.text).length} words`);
    const p = document.createElement('p');
    const i = q ? x.text.toLowerCase().indexOf(q) : -1;
    if (i >= 0) {
      const s = Math.max(0, i - 60), mk = document.createElement('mark'); mk.textContent = x.text.slice(i, i + q.length);
      p.append((s ? '…' : '') + x.text.slice(s, i), mk, x.text.slice(i + q.length, i + q.length + 140));
    } else p.textContent = x.text.slice(0, 220);
    b.append(t, m, p);
    b.onclick = () => { libSel = x; openLib(x); renderLib(); };
    list.append(b);
  }
}
const normLines = (x) => (x.lines || []).filter((l) => l.a != null);
function openLib(x) {
  $('#libEmpty').hidden = true; $('#libOpen').hidden = false;
  $('#libTitle').value = x.title;
  $('#libMeta').textContent = `${{ live: 'Live captions', file: 'Audio file', dictation: 'Speech to text' }[x.kind]} · ${nice(x.created)} · ${splitW(x.text).length} words`;
  const box = $('#libText'); box.replaceChildren();
  if (x.lines && x.lines.length) {
    let lastS = null;
    x.lines.forEach((l) => {
      const row = document.createElement('div');
      if (l.p) row.style.marginTop = '12px';
      if (l.a != null && x.kind === 'file') { const tm = document.createElement('span'); tm.className = 'lt'; tm.textContent = clock(l.a); row.append(tm); }
      if (l.s && l.s !== lastS) { const sp = document.createElement('span'); sp.className = 'sp'; sp.textContent = l.s + ':'; row.append(sp); }
      lastS = l.s || lastS;
      row.append(l.t);
      if (l.tr) { const tr = document.createElement('div'); tr.style.color = 'var(--a1)'; tr.textContent = l.tr; row.append(tr); }
      box.append(row);
    });
  } else box.textContent = x.text;
  const timed = normLines(x).length > 0;
  $('#libSrt').hidden = $('#libVtt').hidden = !timed;
  $('#libDel').textContent = 'Delete'; libDelArm = 0;
}
const libName = (x) => (x.title || 'transcript').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').trim().slice(0, 60) || 'transcript';
function sessToTxt(x) {
  if (!x.lines || !x.lines.length) return x.text;
  let lastS = null;
  return x.lines.map((l) => {
    const sp = l.s && l.s !== lastS ? `${l.s}: ` : ''; lastS = l.s || lastS;
    return (l.p ? '\n' : '') + (x.kind === 'file' && l.a != null ? `[${clock(l.a)}] ` : '') + sp + l.t + (l.tr ? `\n    ${l.tr}` : '');
  }).join('\n');
}
const vttTime = (s) => srtTime(s).replace(',', '.');
const toSrt = (lines) => lines.map((l, i) => `${i + 1}\n${srtTime(l.a)} --> ${srtTime(l.b)}\n${l.s ? l.s + ': ' : ''}${l.t}\n`).join('\n');
const toVtt = (lines) => 'WEBVTT\n\n' + lines.map((l) => `${vttTime(l.a)} --> ${vttTime(l.b)}\n${l.s ? `<v ${l.s}>` : ''}${l.t}\n`).join('\n');

/* ================= SUMMARIES ================= */
function openModal(title, sub, out, { copy = true } = {}) {
  $('#modalTitle').textContent = title; $('#modalSub').textContent = sub || '';
  const o = $('#modalOut'); if (typeof out === 'string') o.textContent = out; else { o.replaceChildren(); if (out) o.append(out); }
  $('#modalCopy').hidden = !copy; $('#modal').hidden = false; $('#modalClose').focus();
}
function closeModal() { $('#modal').hidden = true; }
const STOP = new Set('the a an and or but of to in on for with is are was were be been being it its this that these those i me you he she we they him her them my your our their at as by from so not no have has had do does did just like yeah um uh oh okay ok really very can could would should will there here what when where who how all some any if then than also get got going go know think right well need want gonna wanna today thing things make see come say said lot something stuff way one'.split(' '));
const FILLER = /\b(um+|uh+|erm|hmm+|you know|i mean|kind of|sort of|like,|basically|literally|actually|okay so|so yeah|yeah)\b[,]?\s*/gi;
function tidySentence(s) {
  s = s.replace(FILLER, '').replace(/^((so|and|but|also|okay|ok|then|because|well|now|anyway)\b[,]?\s*)+/i, '').replace(/\b(\w+)( \1\b)+/gi, '$1').replace(/\s+([,.!?])/g, '$1').replace(/\s+/g, ' ').replace(/^[,;:\s-]+/, '').trim();
  if (!s) return s;
  s = s[0].toUpperCase() + s.slice(1);
  if (!/[.!?…]$/.test(s)) s += '.';
  return s;
}
function splitSentences(text) {
  const raw = text.replace(/\s+/g, ' ').match(/[^.!?…]+[.!?…]+["')\]]*|[^.!?…]+$/g) || [text];
  const out = [];
  for (let s of raw) {
    let w = s.trim().split(' ');
    while (w.length > 32) { // no punctuation (live captions): break long runs at natural joints
      let cut = -1;
      for (let i = 9; i < Math.min(w.length - 3, 30); i++) if (/[,;:]$/.test(w[i]) || /^(and|but|so|also|okay|because|then|which|when|if)$/i.test(w[i + 1] || '')) { cut = i + 1; break; }
      if (cut < 0) cut = 22;
      out.push(w.slice(0, cut).join(' ')); w = w.slice(cut);
    }
    out.push(w.join(' '));
  }
  return out.map((s) => s.trim()).filter(Boolean);
}
function quickSummary(text) {
  const tokens = (s) => (s.toLowerCase().match(/[\p{L}\p{N}']+/gu) || []).filter((w) => w.length > 2 && !STOP.has(w));
  const sents = splitSentences(text.replace(FILLER, '')).map((s) => ({ s, t: tokens(s) })).filter((x) => x.t.length >= 3);
  if (!sents.length) return 'Not enough clear speech to summarize.';
  const n = sents.length;
  // topics: most repeated words and two-word phrases
  const freq = {}, bi = {};
  for (const x of sents) { x.t.forEach((w, i) => { freq[w] = (freq[w] || 0) + 1; if (i) { const b = x.t[i - 1] + ' ' + w; bi[b] = (bi[b] || 0) + 1; } }); }
  const topBi = [];
  for (const [b] of Object.entries(bi).filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1])) {
    const [x, y] = b.split(' '), hit = topBi.findIndex((t) => t.endsWith(' ' + x) || t.startsWith(y + ' '));
    if (hit >= 0) { const t = topBi[hit]; topBi[hit] = t.endsWith(' ' + x) ? t + ' ' + y : x + ' ' + t; continue; } // science fair + fair project = science fair project
    if (topBi.length < 3) topBi.push(b);
  }
  const used = new Set(topBi.join(' ').split(' '));
  const topW = Object.entries(freq).filter(([w, c]) => c >= 2 && !used.has(w)).sort((a, b) => b[1] - a[1]).slice(0, 6 - topBi.length).map(([w]) => w);
  const topics = [...topBi, ...topW];
  // TextRank: sentences that share ideas with many others matter most
  const sets = sents.map((x) => new Set(x.t));
  const W = sents.map(() => new Float32Array(n));
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    let c = 0; for (const w of sets[i]) if (sets[j].has(w)) c++;
    if (!c) continue;
    const v = c / (Math.log(sets[i].size + 1) + Math.log(sets[j].size + 1));
    W[i][j] = W[j][i] = v;
  }
  const outW = W.map((r) => r.reduce((a, b) => a + b, 0) || 1);
  let r = new Float32Array(n).fill(1 / n);
  for (let it = 0; it < 30; it++) {
    const nr = new Float32Array(n).fill(0.15 / n);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (W[j][i]) nr[i] += 0.85 * r[j] * W[j][i] / outW[j];
    r = nr;
  }
  const scored = sents.map((x, i) => {
    const len = x.s.split(' ').length;
    const lenF = len < 6 ? 0.5 : len > 40 ? 0.7 : 1;
    const topicF = 1 + 0.15 * x.t.filter((w) => topics.some((t) => t.includes(w))).length;
    return { i, s: x.s, set: sets[i], sc: r[i] * lenF * topicF * (i < n * 0.1 ? 1.15 : 1) };
  }).sort((a, b) => b.sc - a.sc);
  const k = Math.min(7, Math.max(4, Math.round(Math.sqrt(n) * 1.1)));
  const pick = [];
  for (const x of scored) {
    if (pick.length >= k) break;
    if (pick.some((p) => { let c = 0; for (const w of x.set) if (p.set.has(w)) c++; return c / Math.min(x.set.size, p.set.size) > 0.6; })) continue; // skip repeats
    pick.push(x);
  }
  const points = pick.sort((a, b) => a.i - b.i).map((x) => '• ' + tidySentence(x.s));
  const words = text.split(/\s+/).filter(Boolean).length;
  return (topics.length ? 'Topics: ' + topics.join(', ') + '\n\n' : '') + 'Key points:\n' + points.join('\n') + `\n\n(${words} words, about ${Math.max(1, Math.round(words / 150))} min of talking)`;
}
// Free online AI (Pollinations classic API): no sign-up, one request per ~30 s per person.
async function onlineSummary(text) {
  const max = 14000;
  let body = text.length > max ? text.slice(0, max * 0.6) + ' … ' + text.slice(-max * 0.4) : text;
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 60000);
  try {
    const res = await fetch('https://text.pollinations.ai/', {
      method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'openai', private: true,
        messages: [
          { role: 'system', content: 'You summarize transcripts of spoken audio for a captions app. Use simple, plain words anyone can understand. First write a short paragraph (2 to 5 sentences) that covers everything that was talked about, in your own words. Then, only if there are specific details like names, dates, numbers, or things someone needs to do, add up to 5 short bullet points starting with "• ". Never add anything that was not said. The transcript may have small speech-recognition mistakes; fix obvious ones silently. No headings, no markdown symbols other than the bullets.' },
          { role: 'user', content: 'Transcript:\n' + body },
        ],
      }),
    });
    if (res.status === 402 || res.status === 429) { const w = res.headers.get('Retry-After'); throw Object.assign(new Error('busy'), { wait: Number(w) || 30 }); }
    if (!res.ok) throw new Error('http ' + res.status);
    const out = (await res.text()).trim();
    if (!out || out.startsWith('{')) throw new Error('bad');
    return out.replace(/\*\*/g, '').replace(/^\s*[-*]\s+/gm, '• ');
  } finally { clearTimeout(tm); }
}
async function aiSummary(text) {
  if (!('Summarizer' in self)) return null;
  const av = await Summarizer.availability();
  if (av === 'unavailable') return null;
  const sm = await Summarizer.create({
    type: 'key-points', format: 'plain-text', length: 'medium',
    sharedContext: 'This is a transcript of spoken audio captured by a live captions app. It may have small mistakes.',
    monitor(m) { m.addEventListener('downloadprogress', (e) => { $('#modalSub').textContent = `Downloading Chrome's built-in AI… ${Math.round(e.loaded * 100)}% (first time only)`; }); },
  });
  try {
    if (text.length <= 9000) return await sm.summarize(text);
    const parts = [];
    for (let i = 0; i < text.length && parts.length < 8; i += 9000) parts.push(await sm.summarize(text.slice(i, i + 9000)));
    return parts.length > 1 ? await sm.summarize(parts.join('\n')) : parts[0];
  } finally { try { sm.destroy(); } catch {} }
}
async function summarize(text, title) {
  text = (text || '').trim();
  if (splitW(text).length < 25) { toast('Not enough words to summarize yet.'); return; }
  openModal(title || 'Summary', 'Summarizing…', '');
  try {
    const o = await onlineSummary(text);
    $('#modalSub').textContent = 'Summary by a free online AI (Pollinations). The text was sent to it to make this.';
    $('#modalOut').textContent = o; return;
  } catch (e) {
    if (e.wait) { $('#modalSub').textContent = `The free AI is busy. Try again in about ${e.wait} seconds.`; $('#modalOut').textContent = ''; return; }
  }
  let out = null;
  try { out = await aiSummary(text); } catch {}
  if (out) { $('#modalSub').textContent = "Key points by Chrome's built-in AI, made on this computer."; $('#modalOut').textContent = out.replace(/^\s*[-*]\s+/gm, '• '); }
  else { $('#modalSub').textContent = "Couldn't reach the online AI, so this was made on your computer from the most important parts."; $('#modalOut').textContent = quickSummary(text); }
}
async function translateBlock(text, title) {
  if (S.trTo === 'off') { openModal('Pick a language first', '', 'Choose a language in Live captions → Settings → "Translate captions to", then press Translate again.', { copy: false }); return; }
  openModal(title || 'Translation', 'Translating…', '');
  try {
    const parts = text.match(/[^.!?\n]+[.!?]*\s*|\n+/g) || [text];
    let out = '';
    for (let i = 0; i < parts.length; i += 6) {
      const chunk = parts.slice(i, i + 6).join('');
      const t = await translateText(chunk); if (t == null) throw new Error('none');
      out += t + ' '; $('#modalOut').textContent = out;
    }
    $('#modalSub').textContent = `Translated to ${$('#trTo').selectedOptions[0].textContent}, on this computer.`;
  } catch {
    $('#modalSub').textContent = '';
    $('#modalOut').textContent = hasTranslator() ? "Chrome can't translate between those languages yet. Check \"Language\" in More settings matches what was spoken." : 'Translation needs Chrome 138 or newer on a computer. Update Chrome to use it.';
  }
}

/* ================= FILES: read-along, speakers, exports ================= */
let fileSessionId = null;
function renderFileLine(l) {
  const ln = document.createElement('div'); ln.className = 'ln';
  const tm = document.createElement('time'); tm.textContent = clock(l.start);
  const body = document.createElement('span');
  l.words = [];
  for (const w of splitW(l.text)) { const s = document.createElement('span'); s.className = 'w'; s.textContent = w; body.append(s, ' '); l.words.push(s); }
  l.weights = l.words.map((s) => s.textContent.length + 1);
  ln.append(tm, body);
  ln.onclick = () => { const p = $('#player'); p.currentTime = l.start + 0.01; p.play().catch(() => {}); };
  l.el = ln; l.body = body;
  return ln;
}
let raIdx = -1, raWord = -1;
function raUpdate() {
  const p = $('#player'), t = p.currentTime;
  let idx = -1;
  for (let i = 0; i < fileLines.length; i++) { if (t >= fileLines[i].start && t < fileLines[i].end) { idx = i; break; } if (fileLines[i].start > t) break; }
  if (idx !== raIdx) {
    fileLines.forEach((l, i) => { if (!l.el) return; l.el.classList.toggle('past', l.end <= t); l.el.classList.toggle('now', i === idx); if (i !== idx) l.words.forEach((w) => w.classList.remove('cur', 'done')); });
    raIdx = idx; raWord = -1;
    if (idx >= 0 && S.readAlong && !p.paused) {
      const box = $('#transcript'), el = fileLines[idx].el;
      const top = el.offsetTop - box.offsetTop - box.clientHeight * 0.35;
      box.scrollTo({ top, behavior: 'smooth' });
    }
  }
  if (idx >= 0) {
    const l = fileLines[idx], tot = l.weights.reduce((a, b) => a + b, 0);
    const f = Math.min(0.999, (t - l.start) / Math.max(0.2, l.end - l.start)) * tot;
    let acc = 0, wi = 0; for (; wi < l.weights.length; wi++) { acc += l.weights[wi]; if (acc > f) break; }
    if (wi !== raWord) { l.words.forEach((w, j) => { w.classList.toggle('done', j < wi); w.classList.toggle('cur', j === wi); }); raWord = wi; }
  }
}
function raLoop() { raUpdate(); const p = $('#player'); if (!p.paused && !p.ended) requestAnimationFrame(raLoop); }
function labelSpeakers(segs) {
  const order = new Map();
  for (const l of fileLines) {
    let best = null, bestO = 0;
    for (const g of segs) { const o = Math.min(l.end, g.end) - Math.max(l.start, g.start); if (o > bestO) { bestO = o; best = g.speaker; } }
    if (best != null && !order.has(best)) order.set(best, 'Speaker ' + (order.size + 1));
    l.spk = best != null ? order.get(best) : null;
  }
  if (order.size < 2) { fileLines.forEach((l) => { l.spk = null; }); return 0; }
  let last = null;
  for (const l of fileLines) {
    if (l.spk && l.spk !== last && l.body) { const s = document.createElement('span'); s.className = 'spk'; s.textContent = l.spk; l.body.prepend(s); }
    last = l.spk || last;
  }
  return order.size;
}
async function finishFile(run, audio) {
  if (!fileLines.length) return;
  if (S.fileSpk && !run.stop && fileLines.length > 1) {
    try {
      setStatus('Finding who is talking…', 0.99);
      audio = audio || await decodeFile(fileObj);
      const copy = audio.slice();
      const r = await ask({ type: 'diarize', audio: copy }, [copy.buffer]);
      const n = labelSpeakers(r.segments || []);
      setStatus(n ? `Done · ${fileLines.length} lines · ${n} speakers` : `Done · ${fileLines.length} lines`, 1); hideStatus(3000);
    } catch { hideStatus(); }
  }
  fileSessionId = await saveSession({ kind: 'file', title: fileObj ? fileObj.name : 'Audio file', lines: fileLines.map((l) => ({ a: l.start, b: l.end, t: l.text, s: l.spk || undefined, tr: l.tr })) });
}
const fileNorm = () => fileLines.map((l) => ({ a: l.start, b: l.end, t: l.text, s: l.spk }));

/* ================= POP-OUT controls + caption styles ================= */
let pipAlert = null;
const FONTS = {
  geist: '"Geist",system-ui,sans-serif', atkinson: '"Atkinson Hyperlegible",system-ui,sans-serif', lexend: '"Lexend",system-ui,sans-serif', serif: '"Literata",Georgia,serif',
  inter: '"Inter",system-ui,sans-serif', poppins: '"Poppins",system-ui,sans-serif', nunito: '"Nunito",system-ui,sans-serif', montserrat: '"Montserrat",system-ui,sans-serif',
  fredoka: '"Fredoka",system-ui,sans-serif', comic: '"Comic Neue","Comic Sans MS",cursive', merriweather: '"Merriweather",Georgia,serif', oswald: '"Oswald",Impact,sans-serif',
  bangers: '"Bangers",Impact,cursive', roboto: '"Roboto","YouTube Sans",Arial,sans-serif', mono: '"Space Mono",ui-monospace,monospace', arial: 'Arial,Helvetica,sans-serif', verdana: 'Verdana,Geneva,sans-serif',
};
const GFONT = { roboto: 'Roboto:wght@500', inter: 'Inter:wght@600', poppins: 'Poppins:wght@600', nunito: 'Nunito:wght@700', montserrat: 'Montserrat:wght@600', fredoka: 'Fredoka:wght@600',
  comic: 'Comic+Neue:wght@700', merriweather: 'Merriweather:wght@700', oswald: 'Oswald:wght@500', bangers: 'Bangers', mono: 'Space+Mono:wght@700',
  atkinson: 'Atkinson+Hyperlegible:wght@700', lexend: 'Lexend:wght@600', serif: 'Literata:opsz,wght@7..72,600', geist: 'Geist:wght@600' };
function loadFont(doc, key) {
  if (!GFONT[key] || doc.getElementById('gf-' + key)) return;
  const l = doc.createElement('link'); l.id = 'gf-' + key; l.rel = 'stylesheet';
  l.href = `https://fonts.googleapis.com/css2?family=${GFONT[key]}&display=swap`; doc.head.append(l);
}
const hexA = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a / 100})`; };
const OUTLINE = '0 0 2px #000,0 0 2px #000,0 0 4px #000,1px 1px 2px #000,-1px -1px 2px #000,0 2px 10px rgba(0,0,0,.85)';
const PRESETS = {
  classic: { theme: 'wb', size: 34, lines: 3, capFont: 'geist', capOutline: false },
  movie: { theme: 'movie', size: 40, lines: 2, capFont: 'geist', capOutline: true },
  bold: { theme: 'yb', size: 56, lines: 2, capFont: 'atkinson', capOutline: false },
  minimal: { theme: 'clear', size: 26, lines: 2, capFont: 'lexend', capOutline: false },
};
function applyPreset(name) {
  Object.assign(S, PRESETS[name]); save();
  for (const k of Object.keys(PRESETS[name])) {
    const el = document.getElementById(k); if (!el) continue;
    if (el.type === 'checkbox') el.checked = !!S[k]; else { el.value = S[k]; el.dispatchEvent(new Event('input')); }
  }
  applyCaptionStyle();
  if (!capLines.length) { capLines = [{ t: 'This is how your captions will look.' }]; renderCaps(true); lastShown = Date.now(); }
  toast(`Style: ${name === 'bold' ? 'Big & bold' : name === 'youtube' ? 'YouTube' : name[0].toUpperCase() + name.slice(1)}`);
}
function pipControls(d) {
  const st = d.createElement('style');
  st.textContent = `.bar{position:fixed;top:6px;right:6px;display:flex;gap:4px;opacity:0;transition:opacity .2s;z-index:2}
  body:hover .bar{opacity:1}.bar button{font:600 13px system-ui;color:#fff;background:rgba(20,26,44,.85);border:1px solid rgba(255,255,255,.2);border-radius:9px;padding:6px 9px;cursor:pointer}
  .pa{position:fixed;top:6px;left:6px;font:600 14px system-ui;color:#2a0a0a;background:#ff9a8b;border-radius:9px;padding:6px 10px;z-index:2}`;
  const bar = d.createElement('div'); bar.className = 'bar';
  const mk = (txt, title, fn) => { const b = d.createElement('button'); b.textContent = txt; b.title = title; b.onclick = fn; bar.append(b); return b; };
  mk('A−', 'Smaller text', () => setSize(S.size - 4));
  mk('A+', 'Bigger text', () => setSize(S.size + 4));
  const pb = mk('Pause', 'Pause captions on screen', () => { capsPaused = !capsPaused; pb.textContent = capsPaused ? 'Resume' : 'Pause'; if (!capsPaused) renderCaps(); });
  pipAlert = d.createElement('div'); pipAlert.className = 'pa'; pipAlert.hidden = true;
  d.head.append(st); d.body.append(bar, pipAlert);
}
function setSize(v) {
  S.size = Math.max(16, Math.min(96, v)); save();
  const el = $('#size'); el.value = Math.min(72, S.size); el.dispatchEvent(new Event('input'));
  applyCaptionStyle();
}

/* ================= KEYBOARD SHORTCUTS ================= */
const KEYS = [
  ['Space or L', 'Start / stop live captions'], ['P', 'Pop out captions'], ['F', 'Full screen captions'], ['C', 'Clear captions on screen'],
  ['T', 'Translation on / off'], ['A', 'Sound alerts on / off'], ['D', 'Start / stop speech to text'], ['Ctrl + Space', 'Speech to text (while on that tab)'],
  ['1 2 3 4', 'Switch tabs'], ['?', 'Show these shortcuts'], ['Esc', 'Close pop-ups and alerts'],
];
function showHelp() {
  const g = document.createElement('div'); g.className = 'keys';
  for (const [k, d] of KEYS) { const kb = document.createElement('div'); for (const part of k.split(' or ')) { const e = document.createElement('kbd'); e.textContent = part; kb.append(e, ' '); } const dd = document.createElement('div'); dd.textContent = d; g.append(kb, dd); }
  openModal('Keyboard shortcuts', 'They work anywhere in the app, except while you are typing in a box.', g, { copy: false });
}
const tabTo = (k) => document.querySelector(`nav [data-tab="${k}"]`).click();
function setOpt(key, val) { S[key] = val; save(); const el = document.getElementById(key); if (el) { if (el.type === 'checkbox') el.checked = !!val; else el.value = val; } onSettingChanged(key); }
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { closeModal(); $('#alertBox').hidden = true; return; }
  const tg = e.target, typing = /^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName) || tg.isContentEditable;
  if (typing || e.ctrlKey || e.metaKey || e.altKey || !$('#modal').hidden) return;
  const k = e.key.toLowerCase();
  if ((k === ' ' || k === 'enter') && tg.tagName === 'BUTTON') return;
  const act = {
    ' ': () => { tabTo('live'); startLive(); }, l: () => { tabTo('live'); startLive(); },
    p: () => popOut(), f: () => $('#fsBtn').click(),
    c: () => { capLines = []; capInterim = ''; renderCaps(); },
    t: () => { if (S.trTo === 'off') setOpt('trTo', S.trLast || 'en'); else { S.trLast = S.trTo; setOpt('trTo', 'off'); } toast(S.trTo === 'off' ? 'Translation off' : 'Translating to ' + $('#trTo').selectedOptions[0].textContent); },
    a: () => { setOpt('alerts', !S.alerts); toast(S.alerts ? 'Sound alerts on' : 'Sound alerts off'); },
    d: () => { tabTo('dict'); startDict(); },
    1: () => tabTo('live'), 2: () => tabTo('file'), 3: () => tabTo('dict'), 4: () => tabTo('lib'), '?': showHelp,
  }[k];
  if (act) { e.preventDefault(); act(); }
});

/* ================= wiring ================= */
function initExtras() {
  pingOverlay();
  $('#ovGet').addEventListener('click', () => { S.overlay = true; save(); setTimeout(pingOverlay, 1500); });
  // alerts chips
  const chips = document.querySelectorAll('#alertChips button');
  const mark = () => chips.forEach((b) => b.setAttribute('aria-pressed', String(S.alertSet.includes(b.dataset.a))));
  chips.forEach((b) => { b.onclick = () => { const a = b.dataset.a; S.alertSet = S.alertSet.includes(a) ? S.alertSet.filter((x) => x !== a) : [...S.alertSet, a]; save(); mark(); }; });
  mark();
  $('#alertBoxSet').hidden = !S.alerts;
  $('#alertOk').onclick = () => { $('#alertBox').hidden = true; if (pipAlert) pipAlert.hidden = true; };
  if (S.alerts) setTimeout(() => getClassifier().catch(() => {}), 3000);
  // translation
  $('#trOrigBox').hidden = S.trTo === 'off'; showTrHint();
  // presets
  document.querySelectorAll('#presets button').forEach((b) => { b.onclick = () => applyPreset(b.dataset.p); });
  // summaries / translate buttons
  $('#histSum').onclick = () => summarize(historyItems.filter((h) => !h.note).map((h) => h.text).join(' '), 'Summary of live captions');
  $('#fSum').onclick = () => fileLines.length ? summarize(fileLines.map((l) => l.text).join(' '), 'Summary of ' + (fileObj ? fileObj.name : 'file')) : toast('No transcript yet.');
  $('#dSum').onclick = () => summarize(ta.value, 'Summary');
  $('#dTr').onclick = () => ta.value.trim() ? translateBlock(ta.value, 'Translation') : toast('Nothing to translate yet.');
  $('#fTr').onclick = async () => {
    if (!fileLines.length) return toast('No transcript yet.');
    if (S.trTo === 'off') return translateBlock('', '');
    $('#fTr').disabled = true;
    try {
      for (const [i, l] of fileLines.entries()) {
        setStatus(`Translating… ${Math.round(i / fileLines.length * 100)}%`, i / fileLines.length);
        const t = await translateText(l.text, S.fileLang === 'auto' ? S.lang : S.fileLang); if (t == null) throw new Error('x');
        l.tr = t; if (l.el) { const d = document.createElement('span'); d.className = 'tr'; d.textContent = t; l.el.querySelector('span').append(d); }
      }
      setStatus('Translated', 1); hideStatus(1500);
      if (fileSessionId != null) saveSession({ id: fileSessionId, kind: 'file', title: fileObj.name, lines: fileLines.map((l) => ({ a: l.start, b: l.end, t: l.text, s: l.spk || undefined, tr: l.tr })) });
    } catch { hideStatus(); translateBlock('x', ''); }
    $('#fTr').disabled = false;
  };
  $('#fVtt').onclick = () => fileLines.length ? download(baseName() + '.vtt', toVtt(fileNorm())) : toast('No transcript yet.');
  // modal
  $('#modalClose').onclick = closeModal;
  $('#modal').onclick = (e) => { if (e.target.id === 'modal') closeModal(); };
  $('#modalCopy').onclick = () => copyText($('#modalOut').textContent);
  $('#helpBtn').onclick = showHelp;
  // library
  $('#libSearch').addEventListener('input', renderLib);
  document.querySelectorAll('#libFilter button').forEach((b) => { b.onclick = () => { libKind = b.dataset.k; document.querySelectorAll('#libFilter button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); renderLib(); }; });
  $('#libTitle').addEventListener('change', () => { if (!libSel) return; libSel.title = $('#libTitle').value.trim() || libSel.title; DB.put(libSel).then(renderLib); });
  $('#libCopy').onclick = () => libSel && copyText(sessToTxt(libSel));
  $('#libTxt').onclick = () => libSel && download(libName(libSel) + '.txt', sessToTxt(libSel));
  $('#libSrt').onclick = () => libSel && download(libName(libSel) + '.srt', toSrt(normLines(libSel)));
  $('#libVtt').onclick = () => libSel && download(libName(libSel) + '.vtt', toVtt(normLines(libSel)));
  $('#libSum').onclick = () => libSel && summarize(libSel.text, 'Summary of ' + libSel.title);
  $('#libTr').onclick = () => libSel && translateBlock(libSel.text, 'Translation of ' + libSel.title);
  $('#libDel').onclick = async () => {
    if (!libSel) return;
    if (Date.now() - libDelArm > 3000) { libDelArm = Date.now(); $('#libDel').textContent = 'Press again to delete'; return; }
    await DB.del(libSel.id); libSel = null; $('#libOpen').hidden = true; $('#libEmpty').hidden = false; renderLib(); toast('Deleted');
  };
  document.querySelector('nav [data-tab="lib"]').addEventListener('click', renderLib);
  // read-along
  const p = $('#player');
  p.addEventListener('play', () => requestAnimationFrame(raLoop));
  p.addEventListener('seeked', raUpdate);
  $('#transcript').classList.toggle('ra', S.readAlong);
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
initExtras();
setTimeout(async () => { // first visit only: download the AI in the background. After that, nothing loads until you press Start.
  if (![S.engine, S.dictEngine, S.fileEngine].some((e) => e === 'auto' || e === 'whisper')) return;
  const model = await resolveModel(S.liveModel, S.lang);
  let saved = false; try { saved = localStorage.getItem('hearit.ai.' + model) === '1'; } catch {}
  if (saved || await isCached(model)) return;
  try { await ensureAI(model, true); } catch {}
}, 2500);
renderCaps();
