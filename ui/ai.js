// What AI agents drive: hidden-window jobs from drawreel-cli.exe, live reload of their edits, and the "connect AI" panel.
'use strict';

// ---------- jobs ----------
const canvasOf = (w, h) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; return cv; };
const jpegOf = (cv, quality = 0.9) => new Promise((ok, bad) =>
  cv.toBlob(async b => b ? ok(new Uint8Array(await b.arrayBuffer())) : bad(new Error('could not encode the image')), 'image/jpeg', quality));
const saveImage = (name, bytes) => invoke('save_image', bytes, { headers: { 'x-name': name } });
const inRange = t => Math.max(0, Math.min(tl.end - 0.001, Number(t)));

function checkProject() {
  if (!project) return { ok: false, errors: ['the project is empty: add phrases to project.json and shots to S in scenes.js'], warnings: [] };
  const errors = [], warnings = [], names = Object.keys(art.S);
  const g = canvasOf(W, H).getContext('2d'), own = loadScenes(sceneCode, g);
  project.phrases.forEach((ph, i) => {
    const line = `phrase ${i + 1}`;
    if (!names.includes(ph.scene)) errors.push(`${line}: scene "${ph.scene}" is not in S (${names.join(', ')})`);
    if (!(ph.end > ph.start)) errors.push(`${line}: end must be after start`);
    if (i && ph.start < project.phrases[i - 1].end - 0.001) warnings.push(`${line}: starts before the previous line ends`);
  });
  tl.cuts.forEach((cut, i) => {
    if (!own.S[cut.sc]) return;
    for (const p of [0, cut.d / 2, Math.max(0, cut.d - 0.05)]) {
      try { renderFrame(g, own, project, tl, inRange(cut.t + p)); }
      catch (e) { errors.push(`scene "${cut.sc}" (phrase ${i + 1}): ${e.message}`); break; }
    }
    if (cut.d > 6) warnings.push(`phrase ${i + 1}: the same shot stays ${cut.d.toFixed(1)} s (aim for 3 to 5)`);
  });
  if (H > W && project.caption.y > H * 0.65) warnings.push('captions are in the bottom 35%, where Reels buttons cover them');
  if (!project.voice) warnings.push('no voice file: the video will have music only');
  return { ok: !errors.length, format: project.format, duration: Math.round(tl.end * 100) / 100, phrases: project.phrases.length, scenes: names, errors, warnings };
}

async function sheet() {
  const wide = W > H, cols = wide ? 3 : 4, cw = wide ? 480 : 270, ch = wide ? 270 : 480, rows = Math.ceil(tl.cuts.length / cols);
  const out = canvasOf(cols * cw, rows * ch), g = out.getContext('2d');
  for (let i = 0; i < tl.cuts.length; i++) {
    const cut = tl.cuts[i], at = inRange(cut.t + Math.min(cut.d * 0.7, 2));
    renderFrame(ctx, art, project, tl, at);
    const x = (i % cols) * cw, y = Math.floor(i / cols) * ch;
    g.drawImage(canvas, x, y, cw, ch);
    g.fillStyle = '#000c'; g.fillRect(x, y + ch - 26, cw, 26);
    g.fillStyle = '#fff'; g.font = '16px Segoe UI'; g.fillText(`${i + 1}. ${cut.sc}  ${at.toFixed(1)}s`, x + 8, y + ch - 8);
    g.strokeStyle = '#000'; g.lineWidth = 2; g.strokeRect(x, y, cw, ch);
  }
  return { files: [await saveImage('sheet.jpg', await jpegOf(out, 0.85))] };
}

async function runJob(job) {
  if (job.action === 'check') {
    try { await open(job.dir); } catch (e) { return { ok: false, errors: [String(e.message || e)], warnings: [] }; }
    return checkProject();
  }
  await open(job.dir);
  if (!project) throw new Error('the project is empty: add phrases to project.json and shots to S in scenes.js');
  if (job.action === 'sheet') return sheet();
  if (job.action === 'frame') {
    const files = [];
    for (const raw of job.at) {
      const at = inRange(raw);
      renderFrame(ctx, art, project, tl, at);
      let cv = canvas;
      if (job.small) { cv = canvasOf(W / 2, H / 2); cv.getContext('2d').drawImage(canvas, 0, 0, W / 2, H / 2); }
      files.push(await saveImage(`frame_${at.toFixed(2)}.jpg`, await jpegOf(cv)));
    }
    return { files, duration: tl.end };
  }
  if (job.action === 'thumbnail') {
    if (typeof job.title === 'string') project.thumb.title = job.title;
    renderFrame(ctx, art, project, tl, inRange(job.at[0]), true);
    return { files: [await saveImage('thumbnail.jpg', await jpegOf(canvas, 0.93))] };
  }
  if (job.action === 'export') {
    exporting = true;
    try { return { video: await renderVideo(), duration: tl.end }; }
    catch (e) { await invoke('export_cancel').catch(() => {}); throw e; }
  }
  throw new Error('unknown job: ' + job.action);
}

// ---------- live reload ----------
let reloading = false;
async function watch() {
  if (!(project || blank) || exporting || reloading || dragging || document.querySelector('.overlay:not([hidden]) .dialog')) return;
  const stamp = await invoke('project_stamp').catch(() => null);
  if (!stamp || stamp === diskStamp) return;
  reloading = true; diskStamp = stamp;
  try {
    const take = !dirty || await ask({
      icon: 'ai', title: tr('ফাইল বাইরে থেকে বদলেছে'),
      message: tr('কোনো AI বা অন্য অ্যাপ ফাইল বদলেছে। নতুনটা দেখলে আপনার সেভ না করা বদল হারিয়ে যাবে।'),
      buttons: [{ label: tr('আমারটা রাখুন'), value: false }, { label: tr('নতুনটা দেখুন'), value: true, kind: 'cta' }],
    });
    if (take) {
      const at = project ? now() : 0;
      await open(projectDir);
      if (project) seek(at);
      toast(tr('নতুন বদল দেখানো হচ্ছে'));
    }
  } catch (e) {
    toast(tr('বদলানো ফাইল খোলা গেল না: ') + (e.message || e), 8000);
  }
  reloading = false;
}

// ---------- connect an AI ----------
/** Everything that is copied to an AI, for the project on screen. */
async function aiTexts() {
  const { cli } = await invoke('ai_info');
  const json = JSON.stringify({ mcpServers: { 'drawreel': { command: cli, args: ['mcp'] } } }, null, 2);
  const open = projectDir && $('#home').hidden;
  // English works for every assistant; it is told which language the person reads
  const prompt = `Make or edit a video with DrawReel.\nRead the guide first: & "${cli}" guide\n` +
    (open ? `Project folder: ${projectDir}\n` : `Create a new project: & "${cli}" new "<folder>" "<title>" (then show it with the open command)\n`) +
    (blank && blankVoice && open ? `A voice file is already added: ${blankVoice} (keep "voice" in project.json and take the times from the speech command)\n` : '') +
    (LANG === 'bn' ? 'Talk to me in Bengali.\n' : '') + 'What I want: ';
  const clients = [
    ['Claude Code', tr('টার্মিনালে এই কমান্ডটা একবার চালান।'), `claude mcp add --scope user drawreel -- "${cli}" mcp`],
    ['Codex', tr('টার্মিনালে এই কমান্ডটা একবার চালান।'), `codex mcp add drawreel -- "${cli}" mcp`],
    ['Claude Desktop', tr('Settings > Developer > Edit Config খুলে বসান, তারপর অ্যাপটা আবার চালু করুন।'), json],
    [tr('অন্য অ্যাপ'), tr('Cursor বা MCP চলে এমন অ্যাপের MCP সেটিংয়ে বসান।'), json],
  ];
  return { prompt, clients };
}
let aiClient = 0;
async function showAi() {
  const { prompt, clients } = await aiTexts();
  const show = n => {
    aiClient = n;
    [...$('#aiClients').children].forEach((b, i) => b.setAttribute('aria-selected', i === n));
    $('#aiHow').textContent = clients[n][1]; $('#aiConfig').textContent = clients[n][2];
    $('#copyConfig').onclick = () => copyText(clients[n][2]);
  };
  $('#aiClients').replaceChildren(...clients.map(([name], n) => {
    const b = document.createElement('button'); b.textContent = name; b.setAttribute('role', 'tab'); b.onclick = () => show(n); return b;
  }));
  show(aiClient);
  $('#copyPrompt').onclick = () => copyText(prompt);
  $('#aiPanel').hidden = false;
}
$('#ai').onclick = $('#aiTab').onclick = () => showAi().catch(e => toast(String(e)));
$('#aiClose').onclick = () => $('#aiPanel').hidden = true;

// ---------- start ----------
(async () => {
  paintIcons();
  const job = await invoke('job');
  if (job) {
    let result;
    try { result = await runJob(job); } catch (e) { result = { error: String(e.message || e) }; }
    await invoke('job_done', { result: JSON.stringify(result) });
    return;
  }
  setInterval(watch, 1500);
  const dir = sessionStorage.getItem('reopen') || await invoke('default_project');
  sessionStorage.removeItem('reopen');
  if (dir) await open(dir); else showHome();
})().catch(e => toast(String(e.message || e), 10000));
