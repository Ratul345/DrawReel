// Pure picture and sound logic (ported from the story's build.py), no UI here.
'use strict';
const SR = 44100;
// The picture size follows the project's "format": tall for Reels/Shorts, wide for YouTube.
const FORMATS = { '9:16': [1080, 1920], '16:9': [1920, 1080] };
let W = 1080, H = 1920;
function setFormat(format = '9:16') {
  if (!FORMATS[format]) throw new Error(`project.json: "format" must be "9:16" or "16:9", not "${format}"`);
  [W, H] = FORMATS[format];
}

// ---------- defaults ----------
/** Lets a hand- or AI-written project.json leave out everything but the phrases. */
function fillDefaults(p) {
  if (!Array.isArray(p.phrases) || !p.phrases.length) throw new Error('project.json: "phrases" must be a non-empty list');
  p.format ??= '9:16';
  if (!FORMATS[p.format]) setFormat(p.format);   // throws
  const wide = p.format === '16:9';
  const base = {
    title: '', name: 'video', fps: 30, tail: 1.6, scenes: 'scenes.js', voice: '', font: '',
    audio: { voice: 100, music: 100, duck: true },
    caption: { show: true, y: wide ? 960 : 345, size: wide ? 56 : 66, highlight: '#FFD43B', bg: 86 },
    label: { show: true, y: wide ? 90 : 200, size: wide ? 40 : 44 },
    thumb: { title: '', y: wide ? 420 : 560, size: 100 },
    edits: {},
  };
  for (const [key, value] of Object.entries(base)) {
    if (value && typeof value === 'object') p[key] = { ...value, ...p[key] };
    else if (p[key] === undefined) p[key] = value;
  }
  let t = 0;
  p.phrases.forEach((ph, i) => {
    if (typeof ph.text !== 'string' || !ph.text.trim()) throw new Error(`project.json: phrase ${i + 1} has no "text"`);
    ph.label ??= '';
    if (!Number.isFinite(ph.start)) ph.start = Math.round(t * 100) / 100;
    if (!Number.isFinite(ph.end)) ph.end = Math.round((ph.start + [...ph.text].length * 0.083 + 0.2) * 100) / 100;
    t = ph.end + 0.45;
  });
  return p;
}

// ---------- timing ----------
function chunks(text) {
  const out = []; let cur = [];
  const len = w => [...w].length;
  for (const w of text.replace(/"/g, '').split(/\s+/).filter(Boolean)) {
    cur.push(w);
    if (cur.length >= 3 || cur.reduce((a, b) => a + len(b), 0) > 13 || '।?!,'.includes(w.slice(-1))) { out.push(cur); cur = []; }
  }
  if (cur.length) { if (out.length && cur.length === 1) out[out.length - 1].push(...cur); else out.push(cur); }
  return out;
}

function timeline(project) {
  const P = project.phrases, caps = [], starts = [];
  const end = P[P.length - 1].end + Number(project.tail);
  P.forEach((ph, i) => {
    const cs = chunks(ph.text), len = c => c.reduce((a, w) => a + [...w].length, 0);
    const total = cs.reduce((a, c) => a + len(c), 0);
    let t = ph.start;
    for (const c of cs) {
      const d = (ph.end - ph.start) * len(c) / total;
      let hi = 0; c.forEach((w, q) => { if ([...w].length > [...c[hi]].length) hi = q; });
      caps.push({ s: t, e: t + d + 0.12, w: c, hi }); t += d;
    }
    starts.push(i === 0 ? 0 : Math.max(0, ph.start - 0.15));
  });
  const cuts = P.map((ph, i) => ({ t: starts[i], d: (i + 1 < P.length ? starts[i + 1] : end) - starts[i], sc: ph.scene, lb: ph.label }));
  return { cuts, caps, end };
}

// ---------- picture ----------
/** Runs the story's scenes.js against our canvas and returns its helpers and shot table.
 *  Every `function name(...)` in it becomes a "part" the user can fix by hand: each call is wrapped
 *  so it can be told apart (rabbit#0/rhead#0/ell#2) and moved, resized, turned or hidden. */
function loadScenes(code, ctx) {
  const parts = { edits: null, stack: [], count: new Map(), onEntry: null, showHidden: false };
  const wrap = (name, fn) => function (...args) {
    if (!parts.edits) return fn(...args);
    const parent = parts.stack.at(-1), base = parent ? `${parent}/${name}` : name;
    const n = parts.count.get(base) || 0; parts.count.set(base, n + 1);
    const key = `${base}#${n}`, e = parts.edits[key];
    const first = Array.isArray(args[0]) ? args[0] : args;
    const anchor = typeof first[0] === 'number' && typeof first[1] === 'number' ? [first[0], first[1]] : [0, 0];
    parts.onEntry?.(key, ctx.getTransform(), anchor);
    if (e?.hide && !parts.showHidden) return;
    parts.stack.push(key);
    if (e) {
      const x = anchor[0] + e.px, y = anchor[1] + e.py;
      ctx.save(); ctx.translate(e.x + x, e.y + y); ctx.rotate(e.r * Math.PI / 180); ctx.scale(e.s, e.s); ctx.translate(-x, -y);
    }
    try { return fn(...args); }
    finally { if (e) ctx.restore(); parts.stack.pop(); }
  };
  const names = [...new Set([...code.matchAll(/^[ \t]{0,1}function\s+([A-Za-z_$][\w$]*)\s*\(/gm)].map(m => m[1]))]
    .filter(n => n !== 'F');
  // several functions may share one line, as in compact story files
  for (const m of code.matchAll(/[;}]\s*function\s+([A-Za-z_$][\w$]*)\s*\(/g))
    if (m[1] !== 'F' && !names.includes(m[1]) && new RegExp(`^function[^\\n]*[;}]\\s*function\\s+${m[1]}\\b`, 'm').test(code)) names.push(m[1]);
  const rewrap = names.map(n => `if (typeof ${n} === 'function') ${n} = __wrap('${n}', ${n});`).join('\n');
  const art = new Function('c', 'W', 'H', '__wrap', code + '\n;' + rewrap + '\n;return {S, F, fillR};')(ctx, W, H, wrap);
  art.parts = parts;
  art.begin = edits => { parts.edits = edits || {}; parts.stack = []; parts.count = new Map(); };
  art.end = () => { parts.edits = null; };
  return art;
}

function pill(ctx, art, words, hi, y, size, bg, color) {
  ctx.font = art.F(size);
  const sp = ctx.measureText(' ').width, ws = words.map(w => ctx.measureText(w).width);
  const tw = ws.reduce((a, b) => a + b, 0) + sp * (ws.length - 1), k = Math.min(1, (W - 140) / tw);
  ctx.save(); ctx.translate(W / 2, y); ctx.scale(k, k);
  art.fillR(-tw / 2 - 34, -size * 0.9, tw + 68, size * 1.8, 26, bg);
  let x = -tw / 2;
  words.forEach((w, i) => {
    ctx.font = art.F(size); ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillStyle = i === hi ? color : '#FFFFFF'; ctx.fillText(w, x, 0); x += ws[i] + sp;
  });
  ctx.restore();
}

function renderFrame(ctx, art, project, tl, time, thumbMode = false) {
  const { cuts, caps, end } = tl;
  let i = cuts.length - 1; while (i > 0 && time < cuts[i].t) i--;
  const k = cuts[i], p = time - k.t;
  const m = Math.max(0, Math.min(1, p / Math.max(0.01, k.d))), z = 1.02 + (i % 2 ? 0.07 * (1 - m) : 0.07 * m);
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.clearRect(0, 0, W, H);
  const px = W / 2, py = H * 1250 / 1920;
  ctx.save(); ctx.translate(px, py); ctx.scale(z, z); ctx.translate(-px, -py);
  art.begin(project.edits?.[k.sc]);
  try { if (art.S[k.sc]) art.S[k.sc](time, p); } finally { art.end(); }
  ctx.restore(); ctx.globalAlpha = 1;
  const g = ctx.createRadialGradient(W / 2, H / 2, 600, W / 2, H / 2, 1250);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.34)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  if (thumbMode) {
    const t = project.thumb;
    String(t.title).split('\n').filter(s => s.trim()).forEach((lineText, n) =>
      pill(ctx, art, lineText.trim().split(/\s+/), n === 0 ? -1 : 0, Number(t.y) + n * t.size * 2, Number(t.size), 'rgba(14,18,36,.9)', project.caption.highlight));
    return;
  }
  const L = project.label, C = project.caption;
  if (L.show && k.lb) pill(ctx, art, k.lb.split(' '), -1, Number(L.y), Number(L.size), 'rgba(107,74,50,.92)', C.highlight);
  const cp = C.show && caps.find(q => time >= q.s && time < q.e);
  if (cp) pill(ctx, art, cp.w, cp.hi, Number(C.y), Number(C.size), `rgba(14,18,36,${C.bg / 100})`, C.highlight);
  if (time > end - 0.5) { ctx.fillStyle = `rgba(0,0,0,${Math.min(1, (time - (end - 0.5)) / 0.5)})`; ctx.fillRect(0, 0, W, H); }
}

// ---------- sound ----------
/** The channel's own soft piano and strings in A minor, synthesised from sine waves. */
function makeMusic(end) {
  const n = Math.floor(end * SR), m = new Float32Array(n), beat = 60 / 66, bar = 4 * beat;
  const hz = k => 440 * 2 ** ((k - 69) / 12), clip = x => x < 0 ? 0 : x > 1 ? 1 : x;
  // The same few notes repeat all through the song, so each one is synthesised once and then reused.
  // That, and a sine table, is what lets a weak PC open a story in a moment.
  const SIZE = 4096, SINE = Float32Array.from({ length: SIZE }, (_, i) => Math.sin(2 * Math.PI * i / SIZE));
  const sine = turns => SINE[(turns * SIZE) & (SIZE - 1)];
  const made = new Map();
  function add(at, key, amp, build) {
    const a = Math.floor(at * SR); if (a >= n) return;
    let wave = made.get(key); if (!wave) made.set(key, wave = build());
    const len = Math.min(wave.length, n - a);
    for (let i = 0; i < len; i++) m[a + i] += amp * wave[i];
  }
  function note(at, k, amp, dur, decay) {
    add(at, `n${k} ${dur} ${decay}`, amp, () => {
      const out = new Float32Array(Math.floor(dur * SR)), f = hz(k);
      for (const [h, g] of [[1, 1], [2, 0.35], [3, 0.12], [4, 0.05]]) {
        const fall = Math.exp(-decay * h ** 0.7 / SR), turn = f * h / SR;
        let level = g;
        for (let i = 0; i < out.length; i++) { out[i] += level * sine(i * turn); level *= fall; }
      }
      for (let i = 0; i < out.length; i++) out[i] *= clip(i / SR / 0.008) * clip((dur - i / SR) / 0.1);
      return out;
    });
  }
  function bow(at, k, amp, dur) {
    add(at, `b${k} ${dur}`, amp, () => {
      const out = new Float32Array(Math.floor(dur * SR)), f = hz(k);
      const gains = [1, 2, 3, 4, 5, 6].map(h => 1 / h ** 1.6);
      for (let i = 0; i < out.length; i++) {
        const u = i / SR, ph = f * u + 0.9 * clip((u - 0.25) / 0.6) * sine(5.2 * u) * (f / 440) / (2 * Math.PI);
        let w = 0; for (let h = 0; h < 6; h++) w += sine((h + 1) * ph) * gains[h];
        out[i] = w * clip(u / 0.45) * clip((dur - u) / 0.6);
      }
      return out;
    });
  }
  const chords = [[45, 52, 57, 60], [41, 48, 53, 57], [48, 55, 60, 64], [43, 50, 55, 59]];
  const tune = [[76, 0, 74, 72], [72, 0, 69, 0], [67, 72, 76, 0], [74, 0, 71, 0], [81, 0, 79, 76], [77, 76, 72, 0], [79, 0, 76, 72], [74, 0, 0, 71]];
  const violin = [[76, 74], [72, 69], [72, 76], [74, 71]];
  for (let b = 0; b <= Math.floor(end / bar); b++) {
    const ch = chords[b % 4], t0 = b * bar;
    [0, 1, 2, 3, 2, 1, 2, 1].forEach((idx, i) => note(t0 + i * beat / 2, ch[idx] + (i % 4 === 3 ? 12 : 0), 0.09, 2.2, 1.9));
    for (const k of ch.slice(1)) note(t0, k, 0.012, bar + 0.4, 0.15);
    if (b >= 2) tune[b % 8].forEach((k, i) => { if (k) note(t0 + i * beat, k, 0.11, 2.6, 1.4); });
    for (const k of ch.slice(1)) bow(t0, k, 0.022, bar + 0.5);
    bow(t0, ch[0], 0.040, bar + 0.5);
    if (b >= 1) violin[b % 4].forEach((k, i) => bow(t0 + i * 2 * beat, k, 0.045, 2 * beat + 0.35));
  }
  const dry = m.slice();
  for (const [d, g] of [[0.11, 0.22], [0.23, 0.17], [0.37, 0.12], [0.55, 0.08]]) {
    const k = Math.floor(d * SR); for (let i = k; i < n; i++) m[i] += g * dry[i - k];
  }
  for (let i = 0; i < n; i++) m[i] *= clip(i / SR / 0.3) * clip((end - i / SR) / 2.5);
  return m;
}

/** Scale so that the loud-enough parts average `target` RMS. */
function normalise(x, target) {
  const win = 4410; let sum = 0, count = 0;
  for (let a = 0; a < x.length; a += win) {
    let s = 0; const b = Math.min(x.length, a + win);
    for (let i = a; i < b; i++) s += x[i] * x[i];
    if (Math.sqrt(s / (b - a)) > 0.01) { sum += s; count += b - a; }
  }
  const k = count ? target / Math.sqrt(sum / count) : 1;
  return x.map(v => v * k);
}

/** voice and music must already be normalised. Preview and export both use this result. */
function mix(voice, music, end, opts) {
  const n = Math.floor(end * SR), out = new Float32Array(n);
  const vg = opts.voice / 100, mg = opts.music / 100;
  const attack = Math.exp(-1 / (0.06 * SR)), release = Math.exp(-1 / (0.6 * SR));
  let env = 0;
  for (let i = 0; i < n; i++) {
    const v = i < voice.length ? voice[i] : 0, a = Math.abs(v);
    env = a > env ? a + (env - a) * attack : a + (env - a) * release;
    const duck = opts.duck && env > 0.08 ? (0.08 / env) ** (1 - 1 / 1.8) : 1;
    // soft limit only the peaks, so raising the music never turns the voice down
    const s = v * vg + (i < music.length ? music[i] : 0) * mg * duck, mag = Math.abs(s);
    out[i] = mag > 0.8 ? Math.sign(s) * (0.8 + 0.19 * Math.tanh((mag - 0.8) / 0.19)) : s;
  }
  return out;
}

function wav(samples) {
  const buf = new ArrayBuffer(44 + samples.length * 2), v = new DataView(buf);
  const str = (o, s) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, SR, true); v.setUint32(28, SR * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 32767, true);
  return new Uint8Array(buf);
}
