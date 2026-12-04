// Hand fixes on the picture: click a drawing in the preview, then move, resize, turn or hide it.
// Fixes live in project.edits[scene][partKey]; the story's drawing code is never rewritten.
'use strict';

let sel = null, probe = null, grab = null, outlineDue = false;

const PART_NAMES = { rabbit: tr('খরগোশ'), rabbitLie: tr('শোয়া খরগোশ'), rhead: tr('মাথা'), eye: tr('চোখ'), tortoise: tr('কচ্ছপ'), tree: tr('গাছ'),
  flag: tr('পতাকা'), basket: tr('ঝুড়ি'), house: tr('বাসা'), heart: tr('হার্ট'), bubble: tr('কথার বাক্স'), frog: tr('ব্যাঙ'), bird: tr('পাখি'),
  squirrel: tr('কাঠবিড়ালি'), leaf: tr('পাতা'), carrot: tr('গাজর'), txt: tr('লেখা'), world: tr('পিছনের দৃশ্য'), lantern: tr('লণ্ঠন'),
  ell: tr('আকার'), circ: tr('গোল'), circle: tr('গোল'), line: tr('দাগ'), fillR: tr('চৌকো') };
const partName = key => key.split('/').map(s => {
  const [name, n] = s.split('#');
  return (PART_NAMES[name] || name) + (Number(n) ? ` ${Number(n) + 1}` : '');
}).join(' › ');
/** The whole thing a click means: the character, not the one shape inside it. */
const wholeOf = key => key.split('/').slice(0, key.startsWith('world#') ? 2 : 1).join('/');
const sceneAt = t => tl.cuts[cutAt(t)].sc;
const editsOf = scene => project.edits[scene] || {};

/** Draws the frame on a hidden canvas, letting `paint` decide what happens to every shape. */
function probeFrame(paint, onEntry) {
  if (!probe || probe.code !== sceneCode || probe.cv.width !== W) {
    const cv = document.createElement('canvas'), small = document.createElement('canvas');
    cv.width = W; cv.height = H; small.width = W / 4; small.height = H / 4;
    const g = cv.getContext('2d');
    probe = { code: sceneCode, cv, g, art: loadScenes(sceneCode, g), small: small.getContext('2d', { willReadFrequently: true }) };
  }
  const { g, art: own } = probe;
  const kinds = ['fill', 'stroke', 'fillRect', 'fillText'];
  for (const kind of kinds) {
    const real = CanvasRenderingContext2D.prototype[kind].bind(g);
    g[kind] = (...args) => paint(kind, args, own.parts.stack.at(-1), real, g);
  }
  own.parts.onEntry = onEntry; own.parts.showHidden = !!onEntry;
  try { renderFrame(g, own, project, tl, Math.min(now(), tl.end - 0.001)); }
  finally { for (const kind of kinds) delete g[kind]; own.parts.onEntry = null; own.parts.showHidden = false; }
}

/** The key of the top-most drawn shape under a point given in video pixels. */
function partAt(x, y) {
  let found = null;
  probeFrame((kind, args, key, real, g) => {
    if (!key || key.split('/').every(s => s.startsWith('world#')) || g.globalAlpha < 0.15) return;
    let hit;
    if (kind === 'fill') hit = g.isPointInPath(x, y);
    else if (kind === 'stroke') hit = g.isPointInStroke(x, y);
    else {
      const p = g.getTransform().inverse().transformPoint({ x, y });
      let [left, top, w, h] = args;
      if (kind === 'fillText') {
        const m = g.measureText(args[0]);
        left = args[1] - m.actualBoundingBoxLeft; top = args[2] - m.actualBoundingBoxAscent;
        w = m.actualBoundingBoxLeft + m.actualBoundingBoxRight; h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
      }
      hit = p.x >= left && p.x <= left + w && p.y >= top && p.y <= top + h;
    }
    if (hit) found = key;
  });
  return found;
}

/** Where one part is on screen, and the transform its position is measured in. */
function measure(key) {
  let matrix = null, anchor = [0, 0];
  probeFrame(
    (kind, args, at, real) => { if (at === key || at?.startsWith(key + '/')) real(...args); },
    (at, m, a) => { if (at === key) { matrix = m; anchor = a; } });
  if (!matrix) return null;
  const { small, cv } = probe, w = W / 4, h = H / 4;
  small.clearRect(0, 0, w, h); small.drawImage(cv, 0, 0, w, h);
  const data = small.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] > 12) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const box = x1 < 0 ? null : { x: x0 * 4, y: y0 * 4, w: (x1 - x0 + 1) * 4, h: (y1 - y0 + 1) * 4 };
  return { box, matrix, anchor };
}

// ---------- selection ----------
function selectPart(key) {
  const found = measure(key);
  if (!found) return clearPart();
  sel = { key, scene: sceneAt(now()), ...found };
  // the line under the playhead becomes the chosen one, so leaving the part shows this shot's settings
  openItem = cutAt(now());
  $$('.item').forEach((el, n) => el.classList.toggle('open', n === openItem));
  $$('.block, .cap').forEach(el => el.classList.toggle('sel', Number(el.dataset.n) === openItem));
  showOutline(); fillProps();
}
function clearPart() {
  if (!sel) return;
  sel = null; grab = null; $('#pick').hidden = true; fillProps();
}
function showOutline() {
  const el = $('#pick'), box = sel?.box;
  el.hidden = !box;
  if (!box) return;
  el.style.left = box.x / W * 100 + '%'; el.style.top = box.y / H * 100 + '%';
  el.style.width = box.w / W * 100 + '%'; el.style.height = box.h / H * 100 + '%';
}
/** Called after every redraw: the outline follows the part, and goes away when the shot does. */
function followPart() {
  if (!sel || outlineDue) return;
  if (source || tab === 'thumb' || sceneAt(now()) !== sel.scene) return clearPart();
  outlineDue = true;
  requestAnimationFrame(() => {
    outlineDue = false;
    if (!sel) return;
    const found = measure(sel.key);
    if (!found) return clearPart();
    Object.assign(sel, found); showOutline();
  });
}

// ---------- changing ----------
/** The stored fix of the selected part; the first one also fixes the point it grows and turns around. */
function fix() {
  const scene = project.edits[sel.scene] ||= {};
  if (!scene[sel.key]) {
    const box = sel.box || { x: W / 2, y: H / 2, w: 0, h: 0 };
    const centre = sel.matrix.inverse().transformPoint({ x: box.x + box.w / 2, y: box.y + box.h / 2 });
    scene[sel.key] = { x: 0, y: 0, s: 1, r: 0, px: centre.x - sel.anchor[0], py: centre.y - sel.anchor[1] };
  }
  return scene[sel.key];
}
const tidy = v => Math.round(v * 100) / 100;
/** Moves by a distance on screen, whatever the part's own direction or size is. */
function moveBy(dx, dy, from = fix()) {
  const m = sel.matrix.inverse(), e = fix();
  e.x = tidy(from.x + m.a * dx + m.c * dy); e.y = tidy(from.y + m.b * dx + m.d * dy);
  changed(); draw();
}
const mirrored = () => sel.matrix.a * sel.matrix.d - sel.matrix.b * sel.matrix.c < 0 ? -1 : 1;
function resize(s) { fix().s = tidy(Math.max(0.1, Math.min(4, s))); changed(); draw(); }
function resetPart(scene, key) {
  delete project.edits[scene]?.[key];
  if (project.edits[scene] && !Object.keys(project.edits[scene]).length) delete project.edits[scene];
  changed(); commit(); draw(); fillProps();
}
function hidePart() {
  fix().hide = true; changed(); commit();
  clearPart(); draw();
  toast(tr('লুকানো হলো (Ctrl+Z = ফেরত)'));
}

// ---------- the panel on the right ----------
function partProps(box) {
  const e = editsOf(sel.scene)[sel.key] || { s: 1, r: 0 };
  box.innerHTML = '<div class="edit"><b class="crumb"></b>' +
    '<p class="hint">' + tr('ছবির উপর টেনে সরান। হাত, চোখের মতো ছোট অংশ ধরতে তার উপর দুইবার ক্লিক করুন।') + '</p>' +
    '<label>' + tr('সাইজ') + ' <output></output><input type="range" min="10" max="300"></label>' +
    '<label>' + tr('ঘোরানো') + ' <output></output><input type="range" min="-180" max="180"></label>' +
    '<button class="wide" data-do="whole">' + tr('পুরো জিনিসটা বাছুন') + '</button>' +
    '<button class="wide" data-do="hide">' + tr('লুকান') + '</button>' +
    '<button class="wide" data-do="reset">' + tr('আগের মতো করুন') + '</button>' +
    '<button class="wide" data-do="done">' + tr('লাইনের সেটিংয়ে ফিরুন') + '</button>' +
    '<p class="hint">' + tr('এই দৃশ্যের ছবি যেখানে যেখানে আছে, সব জায়গায় বদলাবে।') + '</p></div>';
  box.querySelector('.crumb').textContent = partName(sel.key);
  const [size, turn] = box.querySelectorAll('input'), [sizeOut, turnOut] = box.querySelectorAll('output');
  size.value = Math.round(e.s * 100); turn.value = Math.round(e.r * mirrored());
  const paint = () => {
    for (const [el, out, unit] of [[size, sizeOut, '%'], [turn, turnOut, '°']]) {
      out.value = el.value + unit;
      el.style.setProperty('--p', (el.value - el.min) / (el.max - el.min) * 100 + '%');
    }
  };
  paint();
  size.oninput = () => { paint(); resize(size.value / 100); };
  turn.oninput = () => { paint(); fix().r = Number(turn.value) * mirrored(); changed(); draw(); };
  const whole = box.querySelector('[data-do=whole]');
  whole.hidden = wholeOf(sel.key) === sel.key;
  whole.onclick = () => selectPart(wholeOf(sel.key));
  box.querySelector('[data-do=hide]').onclick = hidePart;
  box.querySelector('[data-do=reset]').onclick = () => resetPart(sel.scene, sel.key);
  box.querySelector('[data-do=done]').onclick = clearPart;
}
/** Hidden parts cannot be clicked, so the shot's own panel lists them with a way back. */
function hiddenList(box, scene) {
  for (const [key, e] of Object.entries(editsOf(scene))) {
    if (!e.hide) continue;
    const b = document.createElement('button'); b.className = 'wide';
    b.textContent = tr`লুকানো "${partName(key)}" ফেরান`;
    b.onclick = () => { delete e.hide; changed(); commit(); draw(); fillProps(); };
    box.append(b);
  }
}

// ---------- mouse and keys ----------
const videoPoint = e => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * W, (e.clientY - r.top) / r.height * H]; };
canvas.addEventListener('pointerdown', e => {
  if (!project || exporting || tab === 'thumb' || e.button) return;
  stop(); commit(); draw();
  const [x, y] = videoPoint(e), hit = partAt(x, y);
  if (!hit) return clearPart();
  selectPart(sel && (hit === sel.key || hit.startsWith(sel.key + '/')) ? sel.key : wholeOf(hit));
  if (!sel) return;
  canvas.setPointerCapture(e.pointerId);
  grab = { x, y, moved: false, from: { ...(editsOf(sel.scene)[sel.key] || { x: 0, y: 0 }) } };
});
canvas.addEventListener('pointermove', e => {
  if (!grab || !sel) return;
  const [x, y] = videoPoint(e);
  if (!grab.moved && Math.hypot(x - grab.x, y - grab.y) < 8) return;
  grab.moved = true;
  moveBy(x - grab.x, y - grab.y, grab.from);
});
const drop = () => { if (grab?.moved) { commit(); fillProps(); } grab = null; };
canvas.addEventListener('pointerup', drop);
canvas.addEventListener('pointercancel', drop);
canvas.addEventListener('dblclick', e => {
  if (!project || exporting || tab === 'thumb') return;
  const hit = partAt(...videoPoint(e));
  if (hit) selectPart(hit);
});
canvas.addEventListener('wheel', e => {
  if (!sel) return;
  e.preventDefault();
  resize((editsOf(sel.scene)[sel.key]?.s || 1) * (e.deltaY < 0 ? 1.05 : 1 / 1.05));
  fillProps();
}, { passive: false });
/** Returns true when the key belonged to the selected part. */
function partKey(e) {
  if (!sel || e.ctrlKey) return false;
  const step = e.shiftKey ? 20 : 4;
  const arrows = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
  if (arrows[e.code]) moveBy(...arrows[e.code]);
  else if (e.code === 'Delete') hidePart();
  else if (e.code === 'Escape') clearPart();
  else return false;
  e.preventDefault();
  return true;
}
