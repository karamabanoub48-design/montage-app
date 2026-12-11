import { FFmpeg } from './ff-index.js';

const BUILD = 4;

/* ---------- state ---------- */
const S = {
  file: null, ext: 'mp4', duration: 0, width: 0, height: 0, rotation: 0,
  vcodec: '', acodec: '', hasAudio: true, bitrate: 0,
  trimStart: 0, trimEnd: 0, trimMode: 'fast', speed: 1,
  rotate: 0, flipH: false, flipV: false, aspect: 'original', res: 0,
  img: null, imgName: '', pos: 'tl', imgW: 20, imgO: 100,
  audioMode: 'keep', audFile: null, audName: '', audVol: 100, vol: 100,
};

const $ = (id) => document.getElementById(id);
const el = {
  pick: $('pick'), pickBtn: $('pickBtn'), fileInput: $('fileInput'),
  imgInput: $('imgInput'), audInput: $('audInput'),
  editor: $('editor'), result: $('result'),
  fName: $('fName'), fMeta: $('fMeta'), preview: $('preview'),
  rStart: $('rStart'), rEnd: $('rEnd'), vStart: $('vStart'), vEnd: $('vEnd'), stTrim: $('stTrim'),
  optFast: $('optFast'), optExact: $('optExact'),
  rSpeed: $('rSpeed'), vSpeed: $('vSpeed'), stSpeed: $('stSpeed'),
  stFrame: $('stFrame'), stImg: $('stImg'), stAudio: $('stAudio'),
  imgOpts: $('imgOpts'), posChips: $('posChips'), rImgW: $('rImgW'), vImgW: $('vImgW'),
  rImgO: $('rImgO'), vImgO: $('vImgO'), pickImg: $('pickImg'), clearImg: $('clearImg'),
  audFileRow: $('audFileRow'), pickAud: $('pickAud'), audName: $('audName'),
  rAudVol: $('rAudVol'), vAudVol: $('vAudVol'), lblAudVol: $('lblAudVol'),
  rVol: $('rVol'), vVol: $('vVol'),
  planTxt: $('planTxt'), runbar: $('runbar'), runBtn: $('runBtn'), cancelBtn: $('cancelBtn'),
  progBar: $('progBar'), progTxt: $('progTxt'),
  resBadge: $('resBadge'), outPreview: $('outPreview'), resMeta: $('resMeta'), dlBtn: $('dlBtn'),
  againBtn: $('againBtn'), newBtn: $('newBtn'),
  errCard: $('errCard'), errTxt: $('errTxt'), engineChip: $('engineChip'),
  aKeep: $('aKeep'), aRemove: $('aRemove'), aReplace: $('aReplace'), aMix: $('aMix'),
};

/* ---------- helpers ---------- */
const fmt = (t) => {
  if (!isFinite(t) || t < 0) t = 0;
  const m = Math.floor(t / 60), s = t - m * 60;
  return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1).replace(/\.0$/, '');
};
const mb = (b) => (b / (1024 * 1024)).toFixed(1) + ' ميجا';
const iso = (t) => '\u2066' + t + '\u2069';
const arNum = (n) => String(n).replace(/[0-9]/g, (d) => '٠١٢٣٤٥٦٧٨٩'[+d]);

function fail(msg) {
  el.errCard.hidden = false;
  el.errTxt.textContent = msg;
  el.errCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
function clearErr() { el.errCard.hidden = true; el.errTxt.textContent = ''; }

function setPressed(group, active) {
  group.querySelectorAll('[aria-pressed]').forEach((b) => {
    b.setAttribute('aria-pressed', b === active ? 'true' : 'false');
  });
}

/* ---------- engine ---------- */
const CORE = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/esm/ffmpeg-core.js';
const WASM = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/esm/ffmpeg-core.wasm';
let ffmpeg = null, loading = null, logBuf = [];

function engineState(on, text) {
  el.engineChip.classList.toggle('on', !!on);
  el.engineChip.querySelector('span').textContent = text;
}

async function toBlobURL(url, mime) {
  const r = await fetch(url, { mode: 'cors' });
  if (!r.ok) throw new Error('fetch ' + r.status);
  return URL.createObjectURL(new Blob([await r.arrayBuffer()], { type: mime }));
}

function getEngine() {
  if (loading) return loading;
  loading = (async () => {
    engineState(false, 'بنحضّر محرّك المونتاج (أول مرة بس، حوالي ٣٠ ميجا)…');
    const coreURL = await toBlobURL(CORE, 'text/javascript');
    const f = new FFmpeg();
    f.on('log', ({ message }) => {
      logBuf.push(message);
      if (logBuf.length > 400) logBuf.shift();
      onLog(message);
    });
    f.on('progress', ({ progress, time }) => {
      if (S._expected && progress > 0) setProgress(Math.min(0.99, progress), time);
    });
    await f.load({ coreURL, wasmURL: WASM });
    ffmpeg = f;
    engineState(true, 'محرّك المونتاج جاهز');
    return f;
  })().catch((e) => {
    loading = null;
    engineState(false, 'محرّك المونتاج مش اتحمّل — اضغط «اختار فيديو» ونجرب تاني');
    throw e;
  });
  return loading;
}

/* ---------- progress ---------- */
let progBase = 0, progSpan = 1, progLabel = '';
function setProgress(p, time) {
  const pct = Math.max(0, Math.min(100, Math.round((progBase + p * progSpan) * 100)));
  el.progBar.style.width = pct + '%';
  el.progTxt.textContent = progLabel + ' — ' + arNum(pct) + '٪';
}
function phase(label, base, span) { progLabel = label; progBase = base; progSpan = span; setProgress(0); }

function onLog(msg) {
  const m = /time=(\d+):(\d+):(\d+\.\d+)/.exec(msg);
  if (m && S._expected > 0) {
    const t = (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]);
    setProgress(Math.min(0.99, t / S._expected));
  }
}

/* ---------- probe ---------- */
function parseProbe(lines) {
  const txt = lines.join('\n');
  const out = {};
  const d = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(txt);
  if (d) out.duration = (+d[1]) * 3600 + (+d[2]) * 60 + (+d[3]);
  const v = /Stream #\d+:\d+.*?: Video: ([a-z0-9_]+).*?(\d{2,5})x(\d{2,5})/.exec(txt);
  if (v) { out.vcodec = v[1]; out.width = +v[2]; out.height = +v[3]; }
  const a = /Stream #\d+:\d+.*?: Audio: ([a-z0-9_]+)/.exec(txt);
  if (a) out.acodec = a[1];
  const r = /rotation of (-?\d+(?:\.\d+)?) degrees/.exec(txt) || /rotate\s*:\s*(-?\d+)/.exec(txt);
  if (r) out.rotation = Math.round(+r[1]);
  return out;
}

async function loadVideo(file) {
  clearErr();
  if (file.size > 800 * 1024 * 1024) {
    fail('الفيديو حجمه ' + mb(file.size) + '، وده أكبر من اللي التليفون يقدر يعالجه في المتصفح. قسّمه لمقاطع أقصر وجرب تاني.');
    return;
  }
  S.file = file;
  S.ext = (file.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4';
  el.fName.textContent = file.name;
  el.fMeta.textContent = mb(file.size) + ' • بنقرا الفيديو…';

  const url = URL.createObjectURL(file);
  if (el.preview.src) URL.revokeObjectURL(el.preview.src);
  el.preview.src = url;
  await new Promise((res) => {
    el.preview.onloadedmetadata = res;
    setTimeout(res, 4000);
  });

  let dur = el.preview.duration, w = el.preview.videoWidth, h = el.preview.videoHeight;
  if (isFinite(dur) && dur > 0) { S.duration = dur; S.width = w; S.height = h; }

  const f = await getEngine();
  logBuf = [];
  const inName = 'in.' + S.ext;
  await f.writeFile(inName, new Uint8Array(await file.arrayBuffer()));
  S.inName = inName;
  await f.exec(['-hide_banner', '-i', inName]);
  const info = parseProbe(logBuf);
  if (info.duration) S.duration = info.duration;
  if (info.vcodec) S.vcodec = info.vcodec;
  if (info.acodec) { S.acodec = info.acodec; S.hasAudio = true; } else { S.hasAudio = false; S.acodec = ''; }
  if (info.width && info.height) { S.width = info.width; S.height = info.height; }
  S.rotation = info.rotation || 0;
  if (Math.abs(S.rotation) % 180 === 90) { const t = S.width; S.width = S.height; S.height = t; }

  S.trimStart = 0; S.trimEnd = S.duration;
  el.rStart.min = 0; el.rStart.max = S.duration; el.rStart.value = 0;
  el.rEnd.min = 0; el.rEnd.max = S.duration; el.rEnd.value = S.duration;
  el.rStart.step = 0.1; el.rEnd.step = 0.1;

  el.fMeta.textContent = [
    mb(file.size),
    fmt(S.duration),
    iso(S.width + '×' + S.height),
    (S.vcodec || '?').toUpperCase() + (S.hasAudio ? ' + ' + (S.acodec || '').toUpperCase() : ' بدون صوت'),
  ].join(' • ');

  el.pick.hidden = true;
  el.editor.hidden = false;
  el.result.hidden = true;
  el.runbar.classList.add('on');
  syncUI();
}

/* ---------- command builder ---------- */
function atempoChain(speed) {
  const parts = [];
  let v = speed;
  while (v > 2.0001) { parts.push('atempo=2'); v /= 2; }
  while (v < 0.4999) { parts.push('atempo=0.5'); v /= 0.5; }
  if (Math.abs(v - 1) > 1e-4) parts.push('atempo=' + v.toFixed(4));
  return parts;
}

function buildPlan() {
  const s = S;
  const dur = Math.max(0.1, s.trimEnd - s.trimStart);
  const vf = [];
  const rot = ((s.rotate % 360) + 360) % 360;
  if (rot === 90) vf.push('transpose=1');
  else if (rot === 270) vf.push('transpose=2');
  else if (rot === 180) vf.push('transpose=1', 'transpose=1');
  if (s.flipH) vf.push('hflip');
  if (s.flipV) vf.push('vflip');

  let W = s.width, H = s.height;
  if (rot === 90 || rot === 270) { const t = W; W = H; H = t; }

  if (s.aspect !== 'original') {
    const [aw, ah] = s.aspect.split(':').map(Number);
    const target = aw / ah;
    let cw = W, ch = Math.round(W / target);
    if (ch > H) { ch = H; cw = Math.round(H * target); }
    cw -= cw % 2; ch -= ch % 2;
    vf.push('crop=' + cw + ':' + ch + ':' + Math.floor((W - cw) / 2) + ':' + Math.floor((H - ch) / 2));
    W = cw; H = ch;
  }
  if (s.res && H > s.res) { vf.push('scale=-2:' + s.res); H = s.res; }
  if (s.speed !== 1) vf.push('setpts=PTS/' + s.speed);

  const af = [];
  if (s.speed !== 1) af.push(...atempoChain(s.speed));
  if (s.vol !== 100) af.push('volume=' + (s.vol / 100).toFixed(3));

  let audioMode = s.audioMode;
  if (!s.hasAudio && audioMode === 'keep') audioMode = 'remove';
  if (!s.hasAudio && audioMode === 'mix') audioMode = s.audFile ? 'replace' : 'remove';
  if ((audioMode === 'replace' || audioMode === 'mix') && !s.audFile) audioMode = s.hasAudio ? 'keep' : 'remove';

  const copyableV = ['h264', 'hevc', 'mpeg4', 'av1'].includes(s.vcodec);
  const copyableA = ['aac', 'mp3', 'ac3', 'eac3', 'alac'].includes(s.acodec);
  const needVF = vf.length > 0 || !!s.img;
  const copyVideo = !needVF && s.trimMode === 'fast' && copyableV;
  const encVideo = !copyVideo;

  let noAudio = false, copyAudio = false, encAudio = false;
  if (audioMode === 'remove') noAudio = true;
  else if (audioMode === 'keep') {
    if (af.length || s.trimMode === 'exact') encAudio = true;
    else if (copyableA) copyAudio = true;
    else encAudio = true;
  } else encAudio = true;

  let nextIdx = 1;
  const audIdx = (audioMode === 'replace' || audioMode === 'mix') && s.audFile ? nextIdx++ : -1;
  const imgIdx = s.img ? nextIdx++ : -1;

  const inputs = ['-ss', String(s.trimStart), '-t', String(dur), '-i', s.inName];
  if (audIdx >= 0) inputs.push('-i', s.audName);
  if (imgIdx >= 0) inputs.push('-i', s.imgName);

  const fc = [];
  let vlabel = '0:v';
  if (vf.length) { fc.push('[0:v]' + vf.join(',') + '[v1]'); vlabel = 'v1'; }
  if (s.img) {
    const lw = Math.max(8, Math.round(W * s.imgW / 100));
    let chain = '[' + imgIdx + ':v]scale=' + lw + ':-2,format=rgba';
    if (s.imgO < 100) chain += ',colorchannelmixer=aa=' + (s.imgO / 100).toFixed(2);
    fc.push(chain + '[wm]');
    const m = Math.max(6, Math.round(Math.min(W, H) * 0.035));
    const pos = { tl: m + ':' + m, tr: 'W-w-' + m + ':' + m, bl: m + ':H-h-' + m, br: 'W-w-' + m + ':H-h-' + m, c: '(W-w)/2:(H-h)/2' }[s.pos];
    fc.push('[' + vlabel + '][wm]overlay=' + pos + '[v2]');
    vlabel = 'v2';
  }

  let amap = null;
  const audVol = s.audVol !== 100 ? ['volume=' + (s.audVol / 100).toFixed(3)] : [];
  if (audioMode === 'keep' && encAudio) {
    fc.push('[0:a]' + (af.length ? af.join(',') : 'anull') + '[a]');
    amap = '[a]';
  } else if (audioMode === 'replace') {
    const chain = [...atempoChain(s.speed), ...audVol];
    fc.push('[' + audIdx + ':a]' + (chain.length ? chain.join(',') : 'anull') + '[a]');
    amap = '[a]';
  } else if (audioMode === 'mix') {
    const c0 = af.length ? af.join(',') : 'anull';
    const c1 = [...atempoChain(s.speed), ...audVol];
    fc.push('[0:a]' + c0 + '[a0];[' + audIdx + ':a]' + (c1.length ? c1.join(',') : 'anull') + '[a1];[a0][a1]amix=inputs=2:duration=first:normalize=0[a]');
    amap = '[a]';
  }

  const args = [...inputs];
  if (fc.length) args.push('-filter_complex', fc.join(';'));
  args.push('-map', vlabel === '0:v' ? '0:v:0' : '[' + vlabel + ']');
  if (amap) args.push('-map', amap);
  else if (noAudio) args.push('-an');
  else args.push('-map', '0:a:0?');

  if (copyVideo) args.push('-c:v', 'copy');
  else args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p');
  if (!noAudio) {
    if (copyAudio) args.push('-c:a', 'copy');
    else args.push('-c:a', 'aac', '-b:a', '192k');
  }

  if (s.speed !== 1) args.push('-fps_mode', 'passthrough');
  if (copyVideo || copyAudio) args.push('-avoid_negative_ts', 'make_zero');
  if (audioMode === 'replace' || audioMode === 'mix' || s.img) args.push('-shortest');
  args.push('-movflags', '+faststart', '-y', 'out.mp4');

  const reasons = [];
  if (s.trimMode === 'exact') reasons.push('القص الدقيق');
  if (s.speed !== 1) reasons.push('السرعة');
  if (rot) reasons.push('لف الفيديو');
  if (s.flipH || s.flipV) reasons.push('قلب الفيديو');
  if (s.aspect !== 'original') reasons.push('تغيير الأبعاد');
  if (s.res) reasons.push('تغيير الدقة');
  if (s.img) reasons.push('الصورة');

  return { args, copyVideo, encVideo, copyAudio, encAudio, noAudio, audioMode, dur, W, H, fc, reasons };
}

/* ---------- UI sync ---------- */
const AR = (n) => String(n).replace(/[0-9]/g, (d) => '٠١٢٣٤٥٦٧٨٩'[+d]);

function syncUI() {
  const s = S;
  const trimLen = Math.max(0, s.trimEnd - s.trimStart);
  const whole = s.trimStart <= 0.05 && s.trimEnd >= s.duration - 0.05;
  el.vStart.textContent = fmt(s.trimStart);
  el.vEnd.textContent = fmt(s.trimEnd);
  el.stTrim.textContent = whole ? 'الفيديو كله' : fmt(trimLen) + ' من ' + fmt(s.trimStart);
  el.optFast.setAttribute('aria-pressed', s.trimMode === 'fast' ? 'true' : 'false');
  el.optExact.setAttribute('aria-pressed', s.trimMode === 'exact' ? 'true' : 'false');
  el.stSpeed.textContent = s.speed === 1 ? 'عادي' : iso(AR(s.speed.toFixed(2).replace(/0$/, '')) + '×');
  el.vSpeed.textContent = iso(s.speed.toFixed(2).replace(/0$/, '') + '×');

  const fr = [];
  if (s.rotate) fr.push(AR(Math.abs(s.rotate)) + '°');
  if (s.flipH) fr.push('قلب أفقي');
  if (s.flipV) fr.push('قلب رأسي');
  if (s.aspect !== 'original') fr.push(AR(s.aspect.replace(':', ':')));
  if (s.res) fr.push(s.res + 'p');
  el.stFrame.textContent = fr.length ? fr.join(' • ') : 'زي الأصل';

  el.stImg.textContent = s.img ? s.imgName : 'مفيش';
  el.imgOpts.hidden = !s.img;
  el.vImgW.textContent = s.imgW + '%';
  el.vImgO.textContent = s.imgO + '%';

  const audioTxt = { keep: 'زي ما هو', remove: 'بدون صوت', replace: 'صوت جديد', mix: 'صوت + الأصلي' }[s.audioMode];
  el.stAudio.textContent = audioTxt + (s.vol !== 100 && s.audioMode !== 'remove' ? ' • مستوى ' + s.vol + '%' : '');
  el.audFileRow.hidden = !(s.audioMode === 'replace' || s.audioMode === 'mix');
  el.lblAudVol.textContent = s.audioMode === 'mix' ? 'مستوى الصوت المضاف' : 'مستوى الصوت الجديد';
  el.audName.textContent = s.audName ? 'الملف: ' + s.audFile.name : 'لسه مختارتش ملف صوت';
  el.vAudVol.textContent = s.audVol + '%';
  el.vVol.textContent = s.vol + '%';
  ['aKeep', 'aRemove', 'aReplace', 'aMix'].forEach((id) => {
    const map = { aKeep: 'keep', aRemove: 'remove', aReplace: 'replace', aMix: 'mix' };
    el[id].setAttribute('aria-pressed', s.audioMode === map[id] ? 'true' : 'false');
  });

  // plan
  const p = buildPlan();
  const bits = [];
  if (p.copyVideo) bits.push('جودة الفيديو: زي ما هي بالظبط — الفيديو بيتنقل من غير أي إعادة ترميز.');
  else bits.push('جودة الفيديو: هيتعمل له إعادة ترميز بجودة عالية (CRF 18) عشان ' + p.reasons.join(' و') + '.');
  if (p.noAudio) bits.push('هيتشال الصوت.');
  else if (p.copyAudio) bits.push('الصوت بيتنقل زي ما هو.');
  else bits.push('الصوت هيتعمل له ترميز AAC 192k (جودة عالية).');
  const outDur = p.dur / s.speed;
  bits.push('مدة الناتج: ' + fmt(outDur) + ' • الأبعاد: ' + iso(p.W + '×' + p.H) + '.');
  el.planTxt.textContent = bits.join(' ');
}

/* ---------- wiring ---------- */
el.pickBtn.addEventListener('click', () => el.fileInput.click());
el.fileInput.addEventListener('change', async (e) => {
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  try { await loadVideo(f); } catch (err) { fail('مقدرناش نقرا الفيديو: ' + (err && err.message ? err.message : err)); }
});

el.rStart.addEventListener('input', () => {
  S.trimStart = Math.min(+el.rStart.value, S.trimEnd - 0.3);
  el.rStart.value = S.trimStart;
  syncUI();
});
el.rEnd.addEventListener('input', () => {
  S.trimEnd = Math.max(+el.rEnd.value, S.trimStart + 0.3);
  el.rEnd.value = S.trimEnd;
  syncUI();
});
document.querySelectorAll('[data-play]').forEach((b) => b.addEventListener('click', () => {
  const t = el.preview.currentTime || 0;
  if (b.dataset.play === 'start') { S.trimStart = Math.min(t, S.trimEnd - 0.3); el.rStart.value = S.trimStart; }
  else { S.trimEnd = Math.max(t, S.trimStart + 0.3); el.rEnd.value = S.trimEnd; }
  syncUI();
}));
$('resetTrim').addEventListener('click', () => {
  S.trimStart = 0; S.trimEnd = S.duration;
  el.rStart.value = 0; el.rEnd.value = S.duration;
  syncUI();
});
el.optFast.addEventListener('click', () => { S.trimMode = 'fast'; syncUI(); });
el.optExact.addEventListener('click', () => { S.trimMode = 'exact'; syncUI(); });

el.rSpeed.addEventListener('input', () => { S.speed = +el.rSpeed.value; syncUI(); });
document.querySelectorAll('[data-speed]').forEach((b) => b.addEventListener('click', () => {
  S.speed = +b.dataset.speed; el.rSpeed.value = S.speed; syncUI();
}));

document.querySelectorAll('[data-rot]').forEach((b) => b.addEventListener('click', () => {
  S.rotate = (S.rotate + +b.dataset.rot + 360) % 360; syncUI();
}));
$('flipH').addEventListener('click', () => { S.flipH = !S.flipH; syncUI(); });
$('flipV').addEventListener('click', () => { S.flipV = !S.flipV; syncUI(); });
$('aspectChips').addEventListener('click', (e) => {
  const b = e.target.closest('[data-aspect]');
  if (!b) return;
  S.aspect = b.dataset.aspect;
  setPressed($('aspectChips'), b);
  syncUI();
});
$('resChips').addEventListener('click', (e) => {
  const b = e.target.closest('[data-res]');
  if (!b) return;
  S.res = +b.dataset.res;
  setPressed($('resChips'), b);
  syncUI();
});

el.pickImg.addEventListener('click', () => el.imgInput.click());
el.imgInput.addEventListener('change', async (e) => {
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  if (f.size > 12 * 1024 * 1024) { fail('الصورة كبيرة أوي، اختار صورة أصغر من ١٢ ميجا.'); return; }
  S.img = f; S.imgName = 'img.' + ((f.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '') || 'png');
  S.imgFile = f;
  syncUI();
});
el.clearImg.addEventListener('click', () => { S.img = null; S.imgName = ''; S.imgFile = null; syncUI(); });
el.posChips.addEventListener('click', (e) => {
  const b = e.target.closest('[data-pos]');
  if (!b) return;
  S.pos = b.dataset.pos;
  setPressed(el.posChips, b);
  syncUI();
});
el.rImgW.addEventListener('input', () => { S.imgW = +el.rImgW.value; syncUI(); });
el.rImgO.addEventListener('input', () => { S.imgO = +el.rImgO.value; syncUI(); });

['aKeep', 'aRemove', 'aReplace', 'aMix'].forEach((id) => el[id].addEventListener('click', () => {
  const map = { aKeep: 'keep', aRemove: 'remove', aReplace: 'replace', aMix: 'mix' };
  S.audioMode = map[id];
  syncUI();
}));
el.pickAud.addEventListener('click', () => el.audInput.click());
el.audInput.addEventListener('change', (e) => {
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  S.audFile = f;
  S.audName = 'aud.' + ((f.name.split('.').pop() || 'm4a').toLowerCase().replace(/[^a-z0-9]/g, '') || 'm4a');
  syncUI();
});
el.rAudVol.addEventListener('input', () => { S.audVol = +el.rAudVol.value; syncUI(); });
el.rVol.addEventListener('input', () => { S.vol = +el.rVol.value; syncUI(); });

/* ---------- run ---------- */
let running = false, cancelled = false, outURL = null;

function showResult(blob, plan, secs) {
  if (outURL) URL.revokeObjectURL(outURL);
  outURL = URL.createObjectURL(blob);
  el.outPreview.src = outURL;
  const losslessV = !plan.encVideo;
  const losslessA = !plan.encAudio && !plan.noAudio;
  if (losslessV && (losslessA || plan.noAudio)) {
    el.resBadge.className = 'badge ok';
    el.resBadge.textContent = 'جودة الفيديو زي ما هي — من غير أي إعادة ترميز';
  } else if (losslessV) {
    el.resBadge.className = 'badge ok';
    el.resBadge.textContent = 'الفيديو زي ما هو — الصوت بس اللي اتعالج';
  } else {
    el.resBadge.className = 'badge re';
    el.resBadge.textContent = 'الفيديو اتعمل له إعادة ترميز (CRF 18) عشان ' + (plan.reasons && plan.reasons.length ? plan.reasons.join(' و') : 'التعديلات');
  }
  const d = new Date();
  const stamp = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0') + '-' + String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0');
  el.dlBtn.href = outURL;
  el.dlBtn.download = 'montage-' + stamp + '.mp4';
  el.resMeta.textContent = [
    'الحجم: ' + mb(blob.size),
    'المدة: ' + fmt(plan.dur / S.speed),
    'الأبعاد: ' + iso(plan.W + '×' + plan.H),
    'الوقت اللي أخده: ' + AR(Math.round(secs)) + ' ثانية',
  ].join(' • ');
  el.result.hidden = false;
  el.result.scrollIntoView({ behavior: 'smooth', block: 'start' });
  el.progBar.style.width = '100%';
  el.progTxt.textContent = 'خلص — الفيديو جاهز تحت';
}

async function run() {
  if (running || !S.file) return;
  clearErr();
  running = true; cancelled = false;
  el.runBtn.disabled = true;
  el.cancelBtn.hidden = false;
  const t0 = performance.now();
  const plan = buildPlan();
  try {
    const f = await getEngine();
    phase('بنجهّز الملفات', 0, 0.03);
    if (S.img && S.imgFile) await f.writeFile(S.imgName, new Uint8Array(await S.imgFile.arrayBuffer()));
    if (S.audFile && (plan.audioMode === 'replace' || plan.audioMode === 'mix')) {
      await f.writeFile(S.audName, new Uint8Array(await S.audFile.arrayBuffer()));
    }
    S._expected = Math.max(0.5, plan.dur / S.speed);
    phase(plan.encVideo ? 'بنعيد ترميز الفيديو — استحمل شوية' : 'بنقص الفيديو وننقله زي ما هو', 0.03, 0.95);
    logBuf = [];
    const ret = await f.exec(plan.args);
    if (cancelled) return;
    if (ret !== 0) {
      throw new Error('ffmpeg خرج بكود ' + ret + '\n' + logBuf.slice(-10).join('\n'));
    }
    phase('بنحفظ الناتج', 0.98, 0.02);
    const data = await f.readFile('out.mp4');
    if (!data || !data.length) throw new Error('الملف الناتج فاضي');
    const blob = new Blob([data.buffer], { type: 'video/mp4' });
    showResult(blob, plan, (performance.now() - t0) / 1000);
    try { await f.deleteFile('out.mp4'); } catch (e) {}
  } catch (e) {
    if (!cancelled) {
      const msg = (e && e.message) ? e.message : String(e);
      fail('المونتاج مكملش. جرّب تعديل بسيط (زي تقصير المقطع أو تغيير الدقة) وجرب تاني.\n' + msg.slice(0, 600));
      el.progTxt.textContent = 'وقفت';
    }
  } finally {
    running = false;
    el.runBtn.disabled = false;
    el.cancelBtn.hidden = true;
  }
}

el.runBtn.addEventListener('click', run);
el.cancelBtn.addEventListener('click', () => {
  cancelled = true;
  try { if (ffmpeg) ffmpeg.terminate(); } catch (e) {}
  ffmpeg = null; loading = null;
  engineState(false, 'اتوقفنا. المحرّك هيتحمّل تاني لما تبدأ من جديد');
  el.progTxt.textContent = 'اتلغى';
  el.progBar.style.width = '0%';
  running = false;
  el.runBtn.disabled = false;
  el.cancelBtn.hidden = true;
});

el.againBtn.addEventListener('click', () => {
  el.result.hidden = true;
  el.editor.scrollIntoView({ behavior: 'smooth', block: 'start' });
});
el.newBtn.addEventListener('click', () => {
  el.result.hidden = true;
  el.editor.hidden = true;
  el.pick.hidden = false;
  el.runbar.classList.remove('on');
  el.fileInput.value = '';
  el.progBar.style.width = '0%';
  el.progTxt.textContent = 'جاهز';
  S.file = null;
  el.preview.removeAttribute('src');
  el.pick.scrollIntoView({ behavior: 'smooth', block: 'center' });
});

el.preview.addEventListener('error', () => {
  if (S.file) el.fMeta.textContent += ' • المعاينة مش شغالة على المتصفح ده، بس المونتاج شغال';
});

syncUI();

/* if a newer script is served with an older cached page, pull the page again */
try {
  const mb = +(document.querySelector('meta[name="app-build"]') || {}).content;
  if (mb && BUILD > mb && !location.search.includes('v=' + BUILD)) {
    location.replace(location.pathname + '?v=' + BUILD);
  }
} catch (e) {}
