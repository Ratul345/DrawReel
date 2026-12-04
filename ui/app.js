// UI: loading, controls, playback, timeline, export.
'use strict';
const invoke = window.__TAURI__.core.invoke;
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const canvas = $('#c'), ctx = canvas.getContext('2d');
const audioCtx = new AudioContext({ sampleRate: SR });

let project = null, art = null, tl = null, blank = false;
let voice = new Float32Array(0), music = new Float32Array(0), buffer = null;
let projectDir = '', sceneCode = '', diskStamp = '', thumbs = {}, openItem = -1, shown = -1, time = 0, source = null, startedAt = 0, tab = 'scenes', dirty = false, exporting = false, cancelled = false, lastOutput = '';

function toast(msg, ms = 4000) {
  const el = $('#toast'); el.textContent = tr(String(msg)); el.hidden = false;
  clearTimeout(toast.id); toast.id = setTimeout(() => el.hidden = true, ms);
}
const readFile = async rel => new Uint8Array(await invoke('read_file', { rel }));

// ---------- loading ----------
/** Gives the preview the shape of the current format. */
function fitCanvas() {
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  $('#frame').style.setProperty('--ar', W / H);
  // the covered strip at the bottom is a Reels thing
  const wide = W > H;
  $('#zoneBtn').hidden = wide;
  if (wide) { $('#zone').hidden = true; $('#zoneBtn').setAttribute('aria-pressed', false); }
}
async function open(dir) {
  stop(); commit(); sel = null; $('#pick').hidden = true;
  const before = dir === projectDir ? saved.now : null;
  const raw = JSON.parse(await invoke('open_project', { dir }));
  if (Array.isArray(raw.phrases) && !raw.phrases.length) return openBlank(dir, raw);
  setEmpty(false);
  const next = fillDefaults(raw);
  projectDir = dir; diskStamp = await invoke('project_stamp');
  if (next.font) {
    const font = new FontFace('FreeSans', (await readFile(next.font)).buffer, { weight: '700' });
    document.fonts.add(await font.load());
  }
  const code = new TextDecoder().decode(await readFile(next.scenes));
  const decoded = next.voice ? await audioCtx.decodeAudioData((await readFile(next.voice)).buffer) : null;
  // scenes.js is given W and H, so the size is set first; a broken story leaves the old one as it was
  const was = project?.format;
  let nextArt;
  setFormat(next.format);
  try { nextArt = loadScenes(code, ctx); } catch (e) { setFormat(was); throw e; }
  fitCanvas();
  project = next; art = nextArt; sceneCode = code;
  voice = decoded ? normalise(decoded.getChannelData(0), 0.16) : new Float32Array(0);
  voiceOf = next.voice; showVoice();
  tl = timeline(project);
  buffer = null; music = new Float32Array(0);
  time = 0; startHistory(before);
  $('#title').textContent = project.title;
  openItem = 0; makeThumbs(code);
  fillControls(); fillList(); drawTimeline(); draw();
  // the picture is shown first; the sound is built right after it
  $('#clock').textContent = tr('অডিও তৈরি হচ্ছে…');
  await new Promise(done => setTimeout(done, 60));
  rebuildMusic(); remix(); draw();
}

function rebuildMusic() { music = normalise(makeMusic(tl.end), 0.08); music.end = tl.end; }

function remix() {
  const data = mix(voice, music, tl.end, project.audio);
  buffer = audioCtx.createBuffer(1, data.length, SR);
  buffer.copyToChannel(data, 0);
  drawWaves();
  if (source) { const t = now(); stop(); time = t; play(); }
}

/** A project with nothing in it yet: say so, and wait for the content to arrive. */
async function openBlank(dir, raw) {
  clearTimeout(retime.id);
  project = null; tl = null; buffer = null; blank = true; dirty = false;
  invoke('set_dirty', { dirty });
  projectDir = dir; diskStamp = await invoke('project_stamp');
  past = []; future = []; saved.now = saved.disk = '';
  $('#title').textContent = raw.title || dir.split(/[\\/]/).pop();
  $('#unsaved').hidden = true; $('#undo').disabled = $('#redo').disabled = true;
  $('#blankDir').textContent = dir;
  voice = new Float32Array(0); voiceOf = ''; blankVoice = raw.voice || ''; thumbs = {}; openItem = -1; shown = -1; time = 0;
  setFormat(raw.format); fitCanvas();
  setEmpty(true);
}

/** The same editor with nothing in it: only "add a voice", "let an AI make it" and "open another" work. */
function setEmpty(on) {
  blank = on;
  document.body.classList.toggle('empty', on);
  $('#export').disabled = $('#save').disabled = on;
  if (!on) return;
  $('#list').textContent = $('#pics').textContent = '';
  $('#pick').hidden = true;
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  $('#clock').textContent = '0:00.0 / 0:00.0';
  $('#props').innerHTML = '<div class="skeleton">' + '<i></i>'.repeat(6) + '<p>' + tr('কিছু বাছলে তার সেটিং এখানে আসবে।') + '</p></div>';
  showVoice();
}

// ---------- the voice file ----------
let voiceOf = '', blankVoice = '';
const fileName = rel => rel.split('/').pop();
function showVoice() {
  const rel = project?.voice || '';
  $('#voiceName').textContent = rel ? fileName(rel) : tr('ভয়েস নেই');
  $('#replaceVoice').textContent = rel ? tr('বদলান') : tr('যোগ করুন');
  $('#addTitle').textContent = blankVoice ? tr('ভয়েস যোগ হয়েছে') : tr('ভয়েস ফাইল যোগ করুন');
  $('#addNote').textContent = blankVoice ? fileName(blankVoice) + tr(' (বদলাতে ক্লিক করুন)') : tr('mp3 বা wav টেনে আনুন, অথবা ক্লিক করুন');
}
async function loadVoice() {
  const rel = project.voice;
  const decoded = rel ? await audioCtx.decodeAudioData((await readFile(rel)).buffer) : null;
  if (!project || project.voice !== rel) return;
  voice = decoded ? normalise(decoded.getChannelData(0), 0.16) : new Float32Array(0);
  voiceOf = rel; showVoice(); remix(); draw();
}
/** Copies the chosen sound into the project's voices/ folder and uses it. It does not write lines or pictures. */
async function addVoice(file) {
  if (!file || !(project || blank) || exporting) return;
  const ext = file.name.split('.').pop().toLowerCase();
  if (!['mp3', 'wav', 'm4a', 'ogg'].includes(ext)) return toast(tr('mp3, wav, m4a বা ogg ফাইল দিন'));
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const { duration } = await audioCtx.decodeAudioData(bytes.slice().buffer);
    const rel = await invoke('add_voice', bytes, { headers: { 'x-ext': ext } });
    if (blank) {
      const raw = JSON.parse(await invoke('open_project', { dir: projectDir }));
      raw.voice = rel;
      await invoke('save_project', { json: JSON.stringify(raw, null, 1) });
      diskStamp = await invoke('project_stamp');
      blankVoice = rel; showVoice();
      return toast(tr('ভয়েস যোগ হয়েছে। এবার AI দিয়ে গল্প আর ছবি বানান।'), 6000);
    }
    commit(); project.voice = rel;
    await loadVoice(); changed(); commit();
    toast(duration > tl.end + 0.5 ? tr('ভয়েস বদলেছে। এটা ভিডিওর চেয়ে লম্বা, লাইনের সময় মিলিয়ে নিন।') : tr('ভয়েস বদলেছে (Ctrl+Z = আগেরটা)'), 6000);
  } catch (e) { toast(tr('ভয়েস যোগ করা গেল না: ') + (e.message || e), 7000); }
}
$('#addVoice').onclick = $('#replaceVoice').onclick = () => $('#voiceFile').click();
$('#voiceFile').onchange = e => { addVoice(e.target.files[0]); e.target.value = ''; };
const hasFile = e => e.dataTransfer?.types.includes('Files');
document.addEventListener('dragover', e => { if (hasFile(e)) { e.preventDefault(); document.body.classList.add('dropping'); } });
document.addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
document.addEventListener('drop', e => {
  if (!hasFile(e)) return;
  e.preventDefault(); document.body.classList.remove('dropping');
  if ($('#home').hidden) addVoice(e.dataTransfer.files[0]);
});
for (const b of $$('[data-empty]')) b.onclick = () => {
  $$('[data-empty]').forEach(x => x.classList.toggle('on', x === b));
  $('#emptyAdd').hidden = b.dataset.empty !== 'add';
  $('#emptyScenes').hidden = b.dataset.empty !== 'scenes';
};
$('#blankOpen').onclick = () => $('#open').click();

/** A small still of every scene

/** A small still of every scene, drawn on its own canvas so the preview is untouched. */
function makeThumbs(code) {
  // `project` is already the story being opened, so its hand fixes show in the little pictures too
  const big = document.createElement('canvas'), small = document.createElement('canvas');
  big.width = W; big.height = H; small.width = 108; small.height = 100;
  const g = big.getContext('2d'), own = loadScenes(code, g);
  thumbs = {};
  for (const name of Object.keys(own.S)) {
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.clearRect(0, 0, W, H);
    own.begin(project?.edits[name]);
    try { own.S[name](2, 1.5); } catch (e) { console.warn(name, e); }
    own.end();
    // a tall frame keeps its lower middle band, a wide one its middle columns
    const sw = Math.min(W, H * 1.08), sh = sw / 1.08;
    small.getContext('2d').drawImage(big, (W - sw) / 2, W > H ? 0 : 700, sw, sh, 0, 0, 108, 100);
    thumbs[name] = small.toDataURL('image/jpeg', 0.8);
  }
}

// ---------- controls ----------
const get = path => path.split('.').reduce((o, k) => o[k], project);
function set(path, value) {
  const keys = path.split('.'), last = keys.pop();
  keys.reduce((o, k) => o[k], project)[last] = value;
}
function warnLow() { $('#safe').hidden = W > H || project.caption.y <= H * 0.65; }
function fillControls() {
  for (const [path, max] of [['caption.y', H - 120], ['label.y', 600], ['thumb.y', H - 320]]) $(`[data-bind="${path}"]`).max = max;
  for (const el of $$('[data-bind]')) {
    if (el.type === 'checkbox') el.checked = get(el.dataset.bind); else el.value = get(el.dataset.bind);
    showValue(el);
  }
  warnLow();
}
function showValue(el) {
  const out = el.parentElement.querySelector('output'); if (out) out.value = el.value;
  if (el.type === 'range') el.style.setProperty('--p', (el.value - el.min) / (el.max - el.min) * 100 + '%');
  if (el.type === 'color') $$('#swatches button').forEach(b => b.classList.toggle('on', b.dataset.c.toLowerCase() === el.value.toLowerCase()));
}
for (const color of ['#FFD43B', '#FF8A5B', '#7BE495', '#6FD3FF', '#FF8FC7']) {
  const b = document.createElement('button'); b.dataset.c = color; b.style.background = color; b.setAttribute('aria-label', tr('রঙ ') + color);
  b.onclick = () => { const el = $('[data-bind="caption.highlight"]'); el.value = color; el.dispatchEvent(new Event('input')); };
  $('#swatches').append(b);
}
for (const el of $$('[data-bind]')) {
  el.addEventListener('input', () => {
    if (!project) return;
    const path = el.dataset.bind;
    if (el.type === 'number' && !(Number(el.value) >= Number(el.min))) return;
    set(path, el.type === 'checkbox' ? el.checked : el.type === 'range' || el.type === 'number' ? Number(el.value) : el.value);
    showValue(el); changed();
    warnLow();
    if (path === 'tail') retime(); else draw();
  });
  el.addEventListener('change', () => { if (project && el.dataset.bind.startsWith('audio.')) remix(); });
}

function retime(redrawList = false) {
  tl = timeline(project);
  time = Math.min(time, tl.end);
  drawTimeline(); if (redrawList) fillList(); draw();
  clearTimeout(retime.id);
  retime.id = setTimeout(() => { if (music.end !== tl.end) rebuildMusic(); remix(); }, 350);
}

function fillList() {
  const list = $('#list'); list.textContent = ''; shown = -1;
  project.phrases.forEach((ph, i) => {
    const item = document.createElement('div'); item.className = 'item' + (i === openItem ? ' open' : '');
    const row = document.createElement('button');
    row.innerHTML = '<img alt=""><span class="line"></span><span class="at"></span>';
    const [img, line, at] = row.children;
    img.src = thumbs[ph.scene] || ''; line.textContent = ph.text; at.textContent = stamp(ph.start);
    row.onclick = () => { select(i); seek(ph.start + Math.min(0.4, (ph.end - ph.start) / 2)); };
    item.append(row);
    list.append(item);
  });
  fillPics();
  fillProps();
  draw();
}

/** Every picture the story has; a click puts it on the chosen line. */
function fillPics() {
  const box = $('#pics'); box.textContent = '';
  for (const name of Object.keys(art.S)) {
    const b = document.createElement('button'); b.title = name; b.dataset.name = name;
    b.innerHTML = '<img alt=""><span></span>';
    b.children[0].src = thumbs[name] || ''; b.children[1].textContent = name;
    b.onclick = () => {
      const ph = project.phrases[openItem];
      if (!ph) return toast(tr('আগে একটা লাইন বাছুন'));
      ph.scene = name; changed(); retime(true); seek(ph.start + Math.min(0.4, (ph.end - ph.start) / 2));
    };
    box.append(b);
  }
}
function markPic() {
  const used = project.phrases[openItem]?.scene;
  $$('#pics button').forEach(b => b.classList.toggle('on', b.dataset.name === used));
}
for (const b of $$('[data-sub]')) b.onclick = () => {
  $$('[data-sub]').forEach(x => x.classList.toggle('on', x === b));
  const pics = b.dataset.sub === 'pics';
  $('#pics').hidden = !pics; $('#list').hidden = $('#tailField').hidden = pics;
};

function select(i) {
  sel = null; $('#pick').hidden = true;
  $$('.item')[i]?.scrollIntoView({ block: 'nearest' });
  openItem = i;
  $$('.item').forEach((el, n) => el.classList.toggle('open', n === i));
  $$('.block, .cap').forEach(el => el.classList.toggle('sel', Number(el.dataset.n) === i));
  fillProps();
}

function fillProps() {
  const box = $('#props'), ph = project.phrases[openItem], item = $$('.item')[openItem];
  box.textContent = '';
  $('#inspector h2').textContent = sel ? tr('বাছাই করা ছবির অংশ') : tr('বিস্তারিত');
  markPic();
  if (sel) return partProps(box);
  if (!ph || !item) { box.innerHTML = '<p class="hint">' + tr('টাইমলাইন বা তালিকা থেকে একটা লাইন বাছুন।') + '</p>'; return; }
  box.append(editor(ph, openItem, item.querySelector('img'), item.querySelector('.line')));
  hiddenList(box.firstChild, ph.scene);
}

function editor(ph, i, img, line) {
  const box = document.createElement('div'); box.className = 'edit';
  box.innerHTML = '<label>' + tr('লেখা') + '<textarea rows="3"></textarea></label>' +
    '<label>' + tr('উপরের শিরোনাম') + '<input type="text"></label>' +
    '<div class="pair"><label>' + tr('শুরু (সে.)') + '<input type="number" step="0.05" min="0"></label><label>' + tr('শেষ (সে.)') + '<input type="number" step="0.05" min="0"></label></div>' +
    '<span>' + tr('দৃশ্যের ছবি') + '</span><div class="picker"></div>';
  const text = box.querySelector('textarea'), picker = box.querySelector('.picker'), label = box.querySelector('input[type=text]');
  const [start, end] = box.querySelectorAll('input[type=number]');
  text.value = ph.text; label.value = ph.label; start.value = ph.start; end.value = ph.end;
  for (const name of Object.keys(art.S)) {
    const b = document.createElement('button'); b.title = name; b.className = name === ph.scene ? 'on' : '';
    b.innerHTML = `<img alt="${name}" src="${thumbs[name] || ''}">`; b.setAttribute('aria-label', name);
    b.onclick = () => {
      ph.scene = name; img.src = thumbs[name]; changed(); markPic();
      [...picker.children].forEach(x => x.classList.toggle('on', x === b));
      retime();
    };
    picker.append(b);
  }
  text.oninput = () => { if (text.value.trim()) { ph.text = line.textContent = text.value; changed(); retime(); } };
  label.oninput = () => { ph.label = label.value; changed(); retime(); };
  const times = () => { setTimes(i, Number(start.value), Number(end.value)); retime(true); };
  start.onchange = times; end.onchange = times;
  return box;
}

/** Keeps every line at least 0.2 s long and never overlapping its neighbours. */
function setTimes(i, s, e) {
  const P = project.phrases, ph = P[i];
  const lo = i ? P[i - 1].start + 0.2 : 0, hi = i + 1 < P.length ? P[i + 1].end - 0.2 : 600;
  s = Math.min(Math.max(s || 0, lo), hi - 0.2); e = Math.min(Math.max(e || 0, s + 0.2), hi);
  ph.start = Math.round(s * 100) / 100; ph.end = Math.round(e * 100) / 100;
  if (i && P[i - 1].end > ph.start) P[i - 1].end = ph.start;
  if (i + 1 < P.length && P[i + 1].start < ph.end) P[i + 1].start = ph.end;
  changed();
}

for (const b of $$('nav button[data-tab]')) b.onclick = () => {
  tab = b.dataset.tab;
  $$('nav button[data-tab]').forEach(x => x.classList.toggle('on', x === b));
  $$('.tab').forEach(x => x.hidden = x.id !== 'tab-' + tab);
  draw();
};

// ---------- picture and playback ----------
const stamp = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const now = () => source ? Math.min(tl.end, audioCtx.currentTime - startedAt) : time;

function draw() {
  if (!project || exporting) return;
  const t = now();
  try { renderFrame(ctx, art, project, tl, Math.min(t, tl.end - 0.001), tab === 'thumb'); }
  catch (e) { toast(tr('দৃশ্য আঁকতে সমস্যা: ') + e.message); stop(); }
  $('#clock').textContent = `${stamp(t)} / ${stamp(tl.end)}`;
  $('#head').style.left = (t / tl.end * 100) + '%';
  if (source) follow(t);
  followPart();
  let i = tl.cuts.length - 1; while (i > 0 && t < tl.cuts[i].t) i--;
  if (i !== shown) {
    shown = i;
    $$('.item').forEach((el, n) => el.classList.toggle('on', n === i));
    $$('.block').forEach((el, n) => el.classList.toggle('on', n === i));
  }
}

function play() {
  if (!buffer || exporting) return;
  audioCtx.resume();
  if (time >= tl.end - 0.05) time = 0;
  source = audioCtx.createBufferSource(); source.buffer = buffer; source.connect(audioCtx.destination);
  source.start(0, time); startedAt = audioCtx.currentTime - time;
  $('#play').innerHTML = icon('pause');
  const own = source;
  (function loop() {
    if (source !== own) return;
    if (now() >= tl.end) { stop(); time = tl.end; draw(); return; }
    draw(); requestAnimationFrame(loop);
  })();
}
function stop() {
  if (source) { time = now(); source.stop(); source = null; }
  $('#play').innerHTML = icon('play');
}
function seek(t) {
  const playing = !!source; stop();
  time = Math.max(0, Math.min(tl.end, t)); draw();
  if (playing) play();
}
$('#play').onclick = () => source ? stop() : play();
document.addEventListener('keydown', e => {
  if (!project || !$('#home').hidden) return;
  if (e.ctrlKey && e.code === 'KeyS') { e.preventDefault(); save().catch(err => toast(String(err))); return; }
  if (e.ctrlKey && (e.code === 'KeyZ' || e.code === 'KeyY')) {
    e.preventDefault(); travel(e.code === 'KeyY' || e.shiftKey ? 1 : -1); return;
  }
  if (e.target.matches('textarea,input,select,button')) return;
  if (partKey(e)) return;
  if (e.ctrlKey && e.code === 'KeyD') { e.preventDefault(); if (!e.repeat) duplicateLine(); return; }
  if (e.code === 'KeyS' && !e.ctrlKey && !e.repeat) splitLine();
  if (e.code === 'Delete' && !e.repeat) removeLine();
  if (e.code === 'Space') { e.preventDefault(); source ? stop() : play(); }
  if (e.code === 'ArrowRight') seek(now() + (e.shiftKey ? 1 : 1 / project.fps));
  if (e.code === 'ArrowLeft') seek(now() - (e.shiftKey ? 1 : 1 / project.fps));
});

// a mouse click must not leave focus on a button, or Space would press it again
document.addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); });
const step = frames => { if (project) seek(now() + frames / project.fps); };
$('#prevFrame').onclick = () => step(-1);
$('#nextFrame').onclick = () => step(1);
$('#prevScene').onclick = () => { if (project) seek([...tl.cuts].reverse().find(c => c.t < now() - 0.3)?.t ?? 0); };
$('#nextScene').onclick = () => { if (project) seek(tl.cuts.find(c => c.t > now() + 0.01)?.t ?? tl.end); };
$('#zoneBtn').onclick = () => {
  const on = $('#zone').hidden; $('#zone').hidden = !on; $('#zoneBtn').setAttribute('aria-pressed', on);
};

// ---------- timeline: click to seek, drag an edge to move a cut ----------
const pct = t => (t / tl.end * 100) + '%';
function span(cls, from, length) {
  const el = document.createElement('div'); el.className = cls;
  el.style.left = pct(from); if (length !== undefined) el.style.width = pct(length);
  return el;
}
function drawTimeline() {
  const box = $('#blocks'), caps = $('#capTrack'), ruler = $('#ruler');
  box.textContent = ''; caps.textContent = ''; ruler.textContent = ''; shown = -1;
  const perSecond = $('#timeline').clientWidth / tl.end, every = [1, 2, 5, 10, 30].find(s => s * perSecond >= 56) || 60;
  for (let sec = 0; sec < tl.end - every / 3; sec += every) {
    const mark = document.createElement('span'); mark.style.left = pct(sec); mark.textContent = stamp(sec).slice(0, -2); ruler.append(mark);
  }
  tl.cuts.forEach((c, i) => {
    const b = span('block', c.t, c.d);
    b.style.backgroundImage = `url(${thumbs[c.sc] || ''})`; b.title = tr`${c.lb}: ${c.d.toFixed(2)} সেকেন্ড`;
    b.dataset.n = i; b.classList.toggle('sel', i === openItem);
    box.append(b);
    if (i) { const h = span('handle', c.t); h.dataset.i = i; box.append(h); }
  });
  project.phrases.forEach((ph, i) => {
    const el = span('cap' + (i === openItem ? ' sel' : ''), ph.start, ph.end - ph.start);
    el.dataset.n = i; el.textContent = el.title = ph.text; caps.append(el);
  });
  drawWaves();
}

/** Loudness shape of the voice and the music, scaled by their sliders. */
function drawWaves() {
  if (!project) return;
  for (const [id, data, gain, color, zoom] of [['#voiceWave', voice, project.audio.voice, '--voice', 1.4], ['#musicWave', music, project.audio.music, '--music', 2.6]]) {
    const cv = $(id), w = cv.width = cv.clientWidth, h = cv.height = cv.clientHeight, g = cv.getContext('2d');
    g.fillStyle = getComputedStyle(cv).getPropertyValue(color);
    const total = tl.end * SR;
    for (let x = 0; x < w; x += 2) {
      const a = Math.floor(x / w * total), b = Math.min(data.length, Math.floor((x + 2) / w * total));
      let peak = 0; for (let i = a; i < b; i += 8) peak = Math.max(peak, Math.abs(data[i]));
      const tall = Math.max(1, Math.min(h - 2, peak * gain / 100 * (h - 2) * zoom));
      g.fillRect(x, (h - tall) / 2, 1, tall);
    }
  }
}
addEventListener('resize', drawWaves);
// ---------- timeline: drag a picture onto another to swap, drag a line to move or trim it, drag a cut ----------
let dragging = null, snapping = true, speech = [], speechOf = null;
const timeAt = e => { const r = $('#timeline').getBoundingClientRect(); return (e.clientX - r.left) / r.width * tl.end; };
const cutAt = t => { let i = tl.cuts.length - 1; while (i > 0 && t < tl.cuts[i].t) i--; return i; };

/** Moments where talking starts or stops, found in the voice samples. */
function speechEdges() {
  if (speechOf === voice) return speech;
  speechOf = voice; speech = [];
  const win = SR / 50; let from = -1, last = -1;
  for (let a = 0; a < voice.length + SR; a += win) {
    let sum = 0; for (let i = a; i < Math.min(voice.length, a + win); i++) sum += voice[i] * voice[i];
    const t = a / SR, loud = Math.sqrt(sum / win) > 0.02;
    if (loud) { if (from < 0) from = t; last = t + win / SR; }
    else if (from >= 0 && t - last > 0.2) { speech.push(from, last); from = -1; }
  }
  return speech;
}

/** The shift that puts one of `times` on a nearby edge (within 8 px), and draws the guide there. */
function snap(times, skip, e) {
  const guide = $('#snapLine'); guide.hidden = true;
  if (!snapping || e.altKey) return 0;
  const targets = [0, now(), ...speechEdges()];
  project.phrases.forEach((ph, i) => { if (i !== skip) targets.push(ph.start, ph.end); });
  let best = 8 * dragging.perPx, shift = 0, at = null;
  for (const t of times) for (const target of targets)
    if (Math.abs(target - t) < best) { best = Math.abs(target - t); shift = target - t; at = target; }
  if (at !== null) { guide.style.left = pct(at); guide.hidden = false; }
  return shift;
}

$('#timeline').addEventListener('pointerdown', e => {
  if (!project || exporting || e.button) return;
  commit();
  $('#timeline').setPointerCapture(e.pointerId);
  const el = e.target, n = el.dataset.n === undefined ? -1 : Number(el.dataset.n);
  const start = { x: e.clientX, perPx: tl.end / $('#timeline').getBoundingClientRect().width };
  if (el.classList.contains('handle')) { stop(); dragging = { ...start, mode: 'cut', i: Number(el.dataset.i) }; return; }
  if (n < 0) { dragging = { ...start, mode: 'seek', seek: true }; seek(timeAt(e)); return; }
  select(n);
  const ph = project.phrases[n], box = el.getBoundingClientRect(), edge = Math.min(7, box.width / 3);
  const mode = el.classList.contains('block') ? 'swap'
    : e.clientX - box.left < edge ? 'left' : box.right - e.clientX < edge ? 'right' : 'move';
  dragging = { ...start, mode, i: n, from: ph.start, to: ph.end, moved: false, over: n };
});

$('#timeline').addEventListener('pointermove', e => {
  if (!dragging) {
    const el = e.target;
    if (el.classList.contains('cap')) {
      const box = el.getBoundingClientRect(), edge = Math.min(7, box.width / 3);
      el.style.cursor = e.clientX - box.left < edge || box.right - e.clientX < edge ? 'ew-resize' : 'grab';
    }
    return;
  }
  const d = dragging, P = project.phrases;
  if (d.mode === 'seek') return seek(timeAt(e));
  if (d.mode === 'cut') {
    const ph = P[d.i], length = ph.end - ph.start;
    let s = timeAt(e) + 0.15; s += snap([s], d.i, e);
    setTimes(d.i, s, d.i === P.length - 1 ? s + length : ph.end);
    return retime();
  }
  if (!d.moved && Math.abs(e.clientX - d.x) < 4) return;
  if (!d.moved) { d.moved = true; stop(); }
  if (d.mode === 'swap') {
    d.over = cutAt(timeAt(e));
    $$('.block').forEach((el, n) => el.classList.toggle('drop', n === d.over && n !== d.i));
    document.body.style.cursor = 'grabbing';
    return;
  }
  const by = (e.clientX - d.x) * d.perPx;
  if (d.mode === 'move') {
    // a moved line stays between its neighbours and never squeezes them
    const length = d.to - d.from, lo = d.i ? P[d.i - 1].end : 0, hi = (d.i + 1 < P.length ? P[d.i + 1].start : 600) - length;
    let s = d.from + by; s += snap([s, s + length], d.i, e);
    s = Math.round(Math.max(lo, Math.min(hi, s)) * 100) / 100;
    if (hi >= lo) { P[d.i].start = s; P[d.i].end = Math.round((s + length) * 100) / 100; changed(); }
  } else if (d.mode === 'left') {
    let s = d.from + by; s += snap([s], d.i, e);
    setTimes(d.i, Math.min(s, d.to - 0.2), d.to);
  } else {
    let t = d.to + by; t += snap([t], d.i, e);
    setTimes(d.i, d.from, Math.max(t, d.from + 0.2));
  }
  retime();
});

function release(e) {
  const d = dragging; if (!d) return;
  dragging = null; $('#snapLine').hidden = true; document.body.style.cursor = '';
  $$('.block').forEach(el => el.classList.remove('drop'));
  if (d.mode === 'seek') return;
  if (d.mode !== 'cut' && !d.moved) { if (e.type === 'pointerup') seek(timeAt(e)); return; }
  if (d.mode === 'swap') {
    if (e.type !== 'pointerup' || d.over === d.i) return;
    const a = project.phrases[d.i], b = project.phrases[d.over];
    [a.scene, b.scene] = [b.scene, a.scene]; [a.label, b.label] = [b.label, a.label];
    openItem = d.over; changed(); retime(true); select(d.over); toast(tr('দৃশ্য অদলবদল হলো, লেখা আর ভয়েস আগের জায়গায়'));
  } else fillList();
  commit();
}
$('#timeline').addEventListener('pointerup', release);
$('#timeline').addEventListener('pointercancel', release);
$('#snap').onclick = () => { snapping = !snapping; $('#snap').setAttribute('aria-pressed', snapping); };

function setZoom(z) {
  const scroll = $('#scroll'), input = $('#zoom');
  z = Math.max(1, Math.min(8, z)); input.value = z; showValue(input);
  $('#timeline').style.width = z * 100 + '%';
  if (!project) return;
  drawTimeline(); draw();
  scroll.scrollLeft = now() / tl.end * $('#timeline').clientWidth - scroll.clientWidth / 2;
}
function follow(t) {
  const scroll = $('#scroll'), x = t / tl.end * $('#timeline').clientWidth;
  if (x < scroll.scrollLeft || x > scroll.scrollLeft + scroll.clientWidth - 30) scroll.scrollLeft = x - 30;
}
$('#zoom').oninput = e => setZoom(Number(e.target.value));
$('#zoomIn').onclick = () => setZoom(Number($('#zoom').value) + 0.5);
$('#zoomOut').onclick = () => setZoom(Number($('#zoom').value) - 0.5);
$('#scroll').addEventListener('wheel', e => {
  e.preventDefault();
  if (e.ctrlKey) setZoom(Number($('#zoom').value) + (e.deltaY < 0 ? 0.5 : -0.5));
  else $('#scroll').scrollLeft += e.deltaY + e.deltaX;
}, { passive: false });
showValue($('#zoom'));

// ---------- undo and redo: whole-project snapshots, quick edits grouped into one step ----------
const saved = { disk: '', now: '' };
let past = [], future = [], pending = 0;
function showState() {
  dirty = !!project && JSON.stringify(project) !== saved.disk;
  $('#unsaved').hidden = !dirty;
  invoke('set_dirty', { dirty });
  $('#undo').disabled = !past.length && !(project && JSON.stringify(project) !== saved.now);
  $('#redo').disabled = !future.length;
}
function changed() {
  clearTimeout(pending); pending = setTimeout(commit, 500);
  queueMicrotask(showState);
}
function commit() {
  clearTimeout(pending);
  if (!project) return;
  if (dragging && !dragging.seek) { pending = setTimeout(commit, 500); return; }
  const next = JSON.stringify(project);
  if (next !== saved.now) { past.push(saved.now); if (past.length > 100) past.shift(); future = []; saved.now = next; }
  showState();
}
/** `before` is the project that was open when an outside edit reloaded it, so that edit can be undone too. */
function startHistory(before) {
  saved.disk = saved.now = JSON.stringify(project);
  if (!before) past = [];
  else if (before !== saved.now) past.push(before);
  future = []; showState();
}
function travel(step) {
  if (!project || exporting || dragging) return;
  commit();
  const from = step < 0 ? past : future, to = step < 0 ? future : past;
  if (!from.length) return;
  to.push(saved.now); saved.now = from.pop();
  const audio = JSON.stringify(project.audio);
  project = JSON.parse(saved.now);
  openItem = Math.min(openItem, project.phrases.length - 1);
  $('#title').textContent = project.title;
  fillControls();
  retime(true);
  if (project.voice !== voiceOf) loadVoice().catch(e => toast(String(e.message || e)));
  else if (audio !== JSON.stringify(project.audio)) remix();
  showVoice();
  showState();
}
$('#undo').onclick = () => travel(-1);
$('#redo').onclick = () => travel(1);

// ---------- split, copy, delete: the voice is never cut or moved, so the other lines keep their times ----------
const round = t => Math.round(t * 100) / 100;
/** Runs one line operation as its own undo step. */
function operate(change) {
  if (!project || exporting || dragging) return;
  commit();
  const index = change(project.phrases);
  if (index === undefined) return;
  openItem = index; retime(true); select(index); changed(); commit();
}
const splitLine = () => operate(P => {
  const t = round(now());
  const i = P.findIndex(ph => t >= ph.start + 0.2 && t <= ph.end - 0.2);
  if (i < 0) return void toast(tr('প্লেহেড একটা লাইনের মাঝখানে রাখুন'));
  const ph = P[i], words = ph.text.trim().split(/\s+/);
  if (words.length < 2) return void toast(tr('এই লাইনে একটাই শব্দ, ভাগ করা যাবে না'));
  const at = Math.max(1, Math.min(words.length - 1, Math.round(words.length * (t - ph.start) / (ph.end - ph.start))));
  P.splice(i + 1, 0, { ...ph, text: words.slice(at).join(' '), start: t });
  ph.text = words.slice(0, at).join(' '); ph.end = t;
  return i + 1;
});
const duplicateLine = () => operate(P => {
  const ph = P[openItem];
  if (!ph) return void toast(tr('আগে একটা লাইন বাছুন'));
  const copy = { ...ph };
  if (openItem === P.length - 1) {
    copy.start = ph.end; copy.end = round(ph.end * 2 - ph.start);
  } else {
    if (ph.end - ph.start < 0.4) return void toast(tr('লাইনটা খুব ছোট, কপি করার জায়গা নেই'));
    ph.end = copy.start = round((ph.start + ph.end) / 2);
    toast(tr('কপিটা একই সময়ের দ্বিতীয় অর্ধেকে বসল, ভয়েস সরেনি'));
  }
  P.splice(openItem + 1, 0, copy);
  return openItem + 1;
});
const removeLine = () => operate(P => {
  if (!P[openItem]) return void toast(tr('আগে একটা লাইন বাছুন'));
  if (P.length === 1) return void toast(tr('শেষ লাইনটা মোছা যাবে না'));
  P.splice(openItem, 1);
  toast(tr('লাইন মোছা হলো, ভয়েস আগের মতো আছে (Ctrl+Z = ফেরত)'));
  return Math.min(openItem, P.length - 1);
});
$('#split').onclick = splitLine;
$('#duplicate').onclick = duplicateLine;
$('#remove').onclick = removeLine;

// ---------- files ----------
async function save() {
  if (!project) return;
  await invoke('save_project', { json: JSON.stringify(project, null, 1) });
  diskStamp = await invoke('project_stamp');
  commit(); saved.disk = saved.now; showState(); toast(tr('সেভ হয়েছে'));
}
$('#save').onclick = () => save().catch(e => toast(String(e)));
$('#open').onclick = async () => {
  try { const dir = await invoke('pick_folder'); if (dir) await openProject(dir); } catch (e) { toast(String(e)); }
};

const jpeg = quality => new Promise((ok, bad) => canvas.toBlob(async b => b ? ok(new Uint8Array(await b.arrayBuffer())) : bad(new Error(tr('ছবি বানানো গেল না'))), 'image/jpeg', quality));

$('#thumbSave').onclick = async () => {
  try {
    stop(); draw();
    const path = await invoke('save_thumb', await jpeg(0.93));
    toast(tr('থাম্বনেইল সেভ হয়েছে: ') + path, 7000);
  } catch (e) { toast(String(e)); }
};

// ---------- export ----------
async function renderVideo(report = () => {}) {
  report(tr('অডিও তৈরি হচ্ছে…'), 0);
  await new Promise(r => setTimeout(r, 30));
  if (music.end !== tl.end) rebuildMusic();
  await invoke('export_audio', wav(mix(voice, music, tl.end, project.audio)));
  const fps = project.fps, n = Math.round(tl.end * fps);
  await invoke('export_begin', { fps });
  for (let i = 0; i < n; i++) {
    if (cancelled) throw new Error(tr('বাতিল করা হয়েছে'));
    renderFrame(ctx, art, project, tl, i / fps);
    await invoke('export_frame', await jpeg(0.92));
    if (i % 10 === 0) report(tr`ভিডিও তৈরি হচ্ছে… ${Math.round(i / n * 100)}%`, i / n);
  }
  report(tr('অডিও জোড়া হচ্ছে…'), 1);
  return invoke('export_end', { name: project.name });
}

async function exportVideo() {
  if (!project || exporting) return;
  stop(); exporting = true; cancelled = false;
  clearTimeout(retime.id);
  const text = $('#busyText'), bar = $('#bar');
  $('#busy').hidden = false; $('#show').hidden = true; $('#cancel').textContent = tr('বাতিল');
  const began = performance.now();
  try {
    await save();
    lastOutput = await renderVideo((message, done) => { text.textContent = message; bar.value = done; });
    text.textContent = tr`তৈরি! (${Math.round((performance.now() - began) / 1000)} সেকেন্ড) ${lastOutput}`;
    $('#show').hidden = false;
  } catch (e) {
    await invoke('export_cancel').catch(() => {});
    text.textContent = String(e.message || e);
  }
  exporting = false; $('#cancel').textContent = tr('বন্ধ করুন');
  remix(); draw();
}
$('#export').onclick = exportVideo;
$('#cancel').onclick = () => { if (exporting) cancelled = true; else $('#busy').hidden = true; };
$('#show').onclick = () => invoke('reveal', { path: lastOutput }).catch(e => toast(String(e)));
