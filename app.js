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
  src: 'system', engine: 'whisper', liveModel: 'onnx-community/whisper-base.en',
  delay: 0, upd: 1, size: 34, lines: 3, lang: 'en', theme: 'wb', pos: 'bottom',
  seg: 8, clearAfter: 8, sounds: true, mask: false, gpu: true, fixes: '',
  fileModel: 'onnx-community/whisper-small.en', fileLang: 'auto', fileTs: true,
  dictEngine: 'browser', cmds: true,
};
let S = { ...DEF };
try { Object.assign(S, JSON.parse(localStorage.getItem('hearit.settings') || '{}')); } catch {}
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
    const show = () => { if (out && LABELS[key]) out.textContent = LABELS[key](S[key]); };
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
  $('#resetSet').onclick = () => { S = { ...DEF }; save(); location.reload(); };
  applyCaptionStyle();
}
function onSettingChanged(key) {
  if (['size', 'lines', 'theme', 'pos'].includes(key)) applyCaptionStyle();
  if (key === 'upd' && live && live.timer) { clearInterval(live.timer); live.timer = setInterval(tick, S.upd * 1000); }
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

function clean(text, { live = false, sounds = S.sounds } = {}) {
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
        if (t > 1e6) setStatus(`Downloading the speech model… ${mb(l)} of ${mb(t)} (only happens the first time)`, l / t);
        else setStatus('Getting the speech model ready…', 0.05);
      }
    } else if (m.type === 'ready') {
      dl.clear(); device = m.device;
      setStatus(`Speech model ready · using your ${m.device === 'webgpu' ? 'graphics card' : 'processor'}`, 1);
      hideStatus(1800);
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
  const id = ++reqId;
  return new Promise((res, rej) => { pending.set(id, { res, rej }); worker.postMessage({ ...msg, id }, transfer); });
}
function resetWorker() {
  worker.terminate();
  for (const p of pending.values()) p.rej(new Error('stopped'));
  pending.clear(); dl.clear(); makeWorker();
}
function loadModel(model) {
  setStatus('Getting the speech model ready…', 0.02);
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
  const ctx = new AudioContext();
  await ctx.audioWorklet.addModule(TAP_URL);
  const src = ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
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
function startBrowserRec(lang, { onFinal, onInterim, onError }) {
  const r = new SpeechRec();
  r.continuous = true; r.interimResults = true; r.lang = LANG_TAG[lang] || 'en-US';
  let keep = true;
  r.onresult = (e) => {
    let fin = '', int = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const res = e.results[i];
      if (res.isFinal) fin += res[0].transcript; else int += res[0].transcript;
    }
    if (fin.trim()) onFinal(fin.trim());
    onInterim(int.trim());
  };
  r.onerror = (e) => {
    if (e.error === 'no-speech' || e.error === 'aborted') return;
    keep = false; onError(e.error);
  };
  r.onend = () => { if (keep) setTimeout(() => { try { r.start(); } catch {} }, 150); };
  r.start();
  return { stop() { keep = false; try { r.stop(); } catch {} } };
}
function recErrorText(code) {
  if (code === 'not-allowed' || code === 'service-not-allowed') return 'Microphone permission was blocked. Click the lock icon in the address bar and allow the microphone.';
  if (code === 'network') return 'Chrome built-in captions need the internet. Switch the engine to Whisper to work offline.';
  if (code === 'audio-capture') return 'No microphone was found.';
  return 'Speech recognition stopped: ' + code;
}

/* ---------------- LIVE CAPTIONS ---------------- */
let live = null;
let capLines = [], capInterim = '', lastShown = 0;
const historyItems = [];
let pipWin = null, pipCaps = null;

function renderCaps() {
  for (const box of [$('#caps'), pipCaps].filter(Boolean)) {
    const span = document.createElement('span'); span.className = 'interim'; span.textContent = capInterim;
    const body = document.createElement('span'); body.textContent = capLines.join(' ') + (capInterim ? ' ' : '');
    box.replaceChildren(...(capLines.length || capInterim ? [body, span] : []));
  }
  $('#idle').style.display = live || capLines.length ? 'none' : '';
}
function emit(kind, text) {
  const run = () => {
    if (kind === 'final') { capLines.push(text); if (capLines.length > 12) capLines.shift(); capInterim = ''; addHistory(text); }
    else capInterim = text;
    if (text) lastShown = Date.now();
    renderCaps();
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
  if (S.engine === 'browser' && S.src !== 'mic') {
    toast('Chrome built-in can only hear the microphone, so Whisper will caption computer sound.', 5000);
  }
  const useBrowser = S.engine === 'browser' && S.src === 'mic' && SpeechRec;
  if (S.engine === 'browser' && !SpeechRec) toast('This browser has no built-in captions. Using Whisper.');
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
  live = { stream, seg: new Buf(), lastSpeech: -1, floor: 0.01, busy: false, ready: false, useBrowser };
  stream.getTracks().forEach((t) => t.addEventListener('ended', () => live && live.stream === stream && stopLive()));
  live.cap = await capture(stream, (x, rms) => {
    $('#meter').style.width = Math.min(100, rms * 500) + '%';
    if (!live || live.useBrowser || !live.ready) return;
    live.seg.push(x);
    live.floor = rms < live.floor ? rms : live.floor + (rms - live.floor) * 0.002;
    if (rms > Math.max(0.006, live.floor * 3)) live.lastSpeech = live.seg.len;
  });
  btn.disabled = false; btn.textContent = 'Stop captions'; btn.className = 'btn stop';
  capLines = []; capInterim = ''; renderCaps();

  if (useBrowser) {
    $('#liveState').innerHTML = '<span class="live-dot"></span>Listening (Chrome built-in)';
    live.rec = startBrowserRec(S.lang, {
      onFinal: (t) => { t = clean(t); if (t) emit('final', t); },
      onInterim: (t) => emit('interim', clean(t)),
      onError: (c) => { setStatus(recErrorText(c), 0); stopLive(); },
    });
    return;
  }
  $('#liveState').textContent = 'Loading speech model…';
  try { await loadModel(S.liveModel); }
  catch (e) { if (live) { setStatus('Model failed to load: ' + e.message, 0); stopLive(); } return; }
  if (!live) return;
  live.ready = true;
  $('#liveState').innerHTML = '<span class="live-dot"></span>Listening';
  live.timer = setInterval(tick, S.upd * 1000);
}

async function tick() {
  if (!live || !live.ready || live.busy) return;
  const seg = live.seg, len = seg.len;
  if (len < SR16 * 0.4) return;
  if (live.lastSpeech < 0) { if (len > SR16 * 1.5) seg.drop(len - SR16 * 0.3); return; }
  const silence = (len - live.lastSpeech) / SR16;
  let final = false, cut = len;
  if (silence >= 0.7) { final = true; cut = Math.min(len, live.lastSpeech + SR16 * 0.3); }
  else if (len >= S.seg * SR16) { final = true; cut = quietIdx(seg.data, len - SR16 * 2.5, len - SR16 * 0.2); }
  if (cut < SR16 * 0.3) cut = len;
  const audio = seg.get(cut);
  live.busy = true;
  const me = live;
  try {
    const r = await transcribe(audio, S.liveModel, { language: S.lang });
    if (live !== me) return;
    const t = clean(r.text, { live: true });
    if (final) {
      seg.drop(cut);
      live.lastSpeech = live.lastSpeech - cut;
      if (live.lastSpeech < 0) live.lastSpeech = -1;
      if (t) emit('final', t); else emit('interim', '');
    } else if (t) emit('interim', t);
  } catch (e) {
    if (e.message !== 'stopped') setStatus('Caption error: ' + e.message, 0);
  } finally { me.busy = false; }
}

function stopLive() {
  if (!live) return;
  const l = live; live = null;
  clearInterval(l.timer);
  if (l.rec) l.rec.stop();
  if (l.cap) l.cap.close();
  l.stream.getTracks().forEach((t) => t.stop());
  const btn = $('#liveStart'); btn.textContent = 'Start captions'; btn.className = 'btn primary'; btn.disabled = false;
  $('#liveState').textContent = ''; $('#meter').style.width = '0';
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
  link.href = 'https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:wght@700&display=swap';
  const st = d.createElement('style');
  st.textContent = `html,body{margin:0;height:100%;background:var(--cap-bg);overflow:hidden}
  .caps{box-sizing:border-box;height:100%;color:var(--cap-fg);font:700 var(--cap-size)/1.3 "Atkinson Hyperlegible",system-ui,sans-serif;
  padding:.3em .6em;display:flex;flex-direction:column;justify-content:flex-end;overflow:hidden}
  .caps>span:first-child{display:block}.interim{opacity:.6}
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
  if (live && !live.useBrowser) { toast('Stop live captions first. Both use the same speech model.'); return; }
  fileLines = []; $('#transcript').innerHTML = '<span class="hint">Working…</span>';
  const run = (fileRun = { stop: false });
  $('#fileGo').disabled = true; $('#fileStop').hidden = false;
  try {
    setStatus('Reading the audio file…', 0.02);
    const audio = await decodeFile(fileObj);
    const parts = splitAudio(audio);
    await loadModel(S.fileModel);
    const t0 = performance.now();
    for (let i = 0; i < parts.length; i++) {
      if (run.stop) break;
      const [s, e] = parts[i];
      const eta = i ? Math.round(((performance.now() - t0) / i) * (parts.length - i) / 1000) : null;
      setStatus(`Listening… part ${i + 1} of ${parts.length}${eta != null ? ` · about ${clock(eta)} left` : ''}`, i / parts.length);
      const piece = audio.subarray(s, e);
      if (rmsOf(piece, 0, piece.length) < 0.002) continue;
      const r = await transcribe(piece, S.fileModel, { timestamps: true, language: S.fileLang });
      const off = s / SR16;
      if (r.chunks && r.chunks.length) {
        for (const c of r.chunks) {
          const t = clean(c.text, { live: true }); if (!t) continue;
          const a = (c.timestamp && c.timestamp[0] != null ? c.timestamp[0] : 0) + off;
          const b = (c.timestamp && c.timestamp[1] != null ? c.timestamp[1] : (e - s) / SR16) + off;
          addFileLine(a, Math.max(a + 0.5, b), t);
        }
      } else {
        const t = clean(r.text, { live: true }); if (t) addFileLine(off, e / SR16, t);
      }
    }
    if (!run.stop) {
      setStatus(`Done · ${fileLines.length} lines`, 1); hideStatus(2500);
      if (!fileLines.length) $('#transcript').innerHTML = '<span class="hint">No speech was heard in this file.</span>';
    }
  } catch (e) {
    if (e.message !== 'stopped') setStatus('Could not transcribe: ' + (e.name === 'EncodingError' ? 'this file type could not be read. Try an MP3 or WAV.' : e.message), 0);
  } finally {
    fileRun = null; $('#fileGo').disabled = false; $('#fileStop').hidden = true;
  }
};
$('#fileStop').onclick = () => {
  if (!fileRun) return;
  fileRun.stop = true; resetWorker();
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
  if (S.dictEngine === 'browser' && SpeechRec) {
    dict = { rec: startBrowserRec(S.lang, {
      onFinal: (t) => insertText(t),
      onInterim: (t) => { $('#dictInterim').textContent = t; },
      onError: (c) => { setStatus(recErrorText(c), 0); stopDict(); },
    }) };
    $('#dictState').innerHTML = '<span class="live-dot"></span>Listening… talk now';
  } else {
    if (S.dictEngine === 'browser') toast('No built-in speech here. Using Whisper.');
    if (live && !live.useBrowser) { toast('Stop live captions first.'); return; }
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch { setStatus('Microphone permission was blocked. Click the lock icon in the address bar and allow it.', 0); return; }
    const buf = new Buf();
    dict = { stream, buf, whisper: true };
    loadModel(S.liveModel).catch(() => {});
    dict.cap = await capture(stream, (x) => buf.push(x));
    $('#dictState').innerHTML = '<span class="live-dot"></span>Recording… press Stop when done';
  }
  btn.textContent = 'Stop'; btn.className = 'btn stop';
}
async function stopDict() {
  const d = dict; dict = null;
  const btn = $('#dictGo'); btn.textContent = 'Start talking'; btn.className = 'btn primary';
  $('#dictInterim').textContent = ''; $('#dictState').textContent = '';
  if (!d) return;
  if (d.rec) { d.rec.stop(); return; }
  d.cap.close(); d.stream.getTracks().forEach((t) => t.stop());
  const audio = d.buf.get();
  if (audio.length < SR16 * 0.3) return;
  btn.disabled = true; $('#dictState').textContent = 'Turning speech into text…';
  try {
    for (const [s, e] of splitAudio(audio)) {
      const r = await transcribe(audio.subarray(s, e), S.liveModel, { language: S.lang });
      insertText(clean(r.text, { live: true, sounds: false }));
    }
  } catch (e) { if (e.message !== 'stopped') setStatus('Could not transcribe: ' + e.message, 0); }
  btn.disabled = false; $('#dictState').textContent = '';
}
$('#dictGo').onclick = startDict;
$('#dCopy').onclick = () => copyText(ta.value);
$('#dSave').onclick = () => ta.value.trim() ? download('speech-to-text.txt', ta.value) : toast('Nothing to save yet.');
$('#dUndo').onclick = undo;
$('#dClear').onclick = () => { if (!ta.value) return; undoStack.push(ta.value); ta.value = ''; ta.dispatchEvent(new Event('input')); toast('Cleared. Press Undo to get it back.'); };
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.code === 'Space' && $('#tab-dict').classList.contains('on')) { e.preventDefault(); startDict(); }
});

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

makeWorker();
bindSettings();
renderCaps();
