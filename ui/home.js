// The start screen: new project, open a folder, recent projects, or let an AI make one.
'use strict';

const home = $('#home');
let listed = '', parentDir = '';

/** Asks about unsaved changes before they would be lost. False means "stay where you are". */
async function safeToLeave() {
  if (!dirty) return true;
  const choice = await ask({
    title: tr('বদলগুলো সেভ করবেন?'), message: tr('চলে যাওয়ার আগে সেভ না করলে বদলগুলো হারিয়ে যাবে।'),
    buttons: [{ label: tr('বাতিল'), value: null }, { label: tr('সেভ করব না'), value: 'skip', kind: 'danger' }, { label: tr('সেভ করুন'), value: 'save', kind: 'cta' }],
  });
  if (!choice) return false;
  if (choice === 'save') await save();
  return true;
}

/** Opens a project folder and shows the editor; a broken one leaves the current project as it was. */
async function openProject(dir) {
  if (dir === projectDir && project) return hideHome();
  if (!await safeToLeave()) return;
  const before = projectDir;
  try {
    hideHome();
    await open(dir);
    if (project) saveCover().catch(() => {});
  } catch (e) {
    // the app's file commands must keep pointing at the project that is still on screen
    if (before) await invoke('open_project', { dir: before }).catch(() => {});
    showHome();
    toast(tr('প্রজেক্ট খোলা গেল না: ') + (e.message || e), 8000);
  }
}

/** A small picture of the story for the recent list. */
async function saveCover() {
  const cv = document.createElement('canvas'), g = document.createElement('canvas');
  g.width = W; g.height = H; cv.width = 270; cv.height = 420;
  const own = loadScenes(sceneCode, g.getContext('2d'));
  renderFrame(g.getContext('2d'), own, project, tl, Math.min(1, tl.end / 2));
  // a tall story fills the card, a wide one sits across its middle
  const c2 = cv.getContext('2d'), k = W > H ? 270 / W : Math.max(270 / W, 420 / H);
  c2.fillStyle = '#000'; c2.fillRect(0, 0, 270, 420);
  c2.drawImage(g, (270 - W * k) / 2, (420 - H * k) / 2, W * k, H * k);
  const blob = await new Promise(done => cv.toBlob(done, 'image/jpeg', 0.8));
  await invoke('save_image', new Uint8Array(await blob.arrayBuffer()), { headers: { 'x-name': 'cover.jpg' } });
}

async function listRecent() {
  const list = await invoke('recent_projects');
  const key = JSON.stringify(list);
  if (key === listed) return;
  listed = key;
  const box = $('#recent'); box.textContent = '';
  $('#noRecent').hidden = list.length > 0;
  for (const item of list) {
    const card = document.createElement('div'); card.className = 'card';
    card.innerHTML = '<button class="pick"><span class="cover"></span><b></b><small></small></button>' +
      '<button class="ib forget" aria-label="' + tr('তালিকা থেকে সরান') + '" title="' + tr('তালিকা থেকে সরান (ফাইল মুছবে না)') + '"></button>';
    const [open_, forget] = card.children, [cover, name, path] = open_.children;
    if (item.cover) cover.style.backgroundImage = `url(${item.cover})`; else cover.innerHTML = icon('logo');
    name.textContent = item.title; path.textContent = open_.title = item.dir;
    forget.innerHTML = icon('close');
    open_.onclick = () => openProject(item.dir);
    forget.onclick = async () => { await invoke('forget_project', { dir: item.dir }); listRecent(); };
    box.append(card);
  }
}

function showHome() {
  stop();
  home.hidden = false;
  $('#homeBack').hidden = !(project || blank);
  listed = '';
  listRecent().catch(e => toast(String(e)));
}
function hideHome() { home.hidden = true; $('#newBox').hidden = true; }
// projects an AI creates while this screen is open appear by themselves
setInterval(() => { if (!home.hidden) listRecent().catch(() => {}); }, 2000);

$('#brand').onclick = showHome;
$('#homeBack').onclick = () => { hideHome(); draw(); };
$('#homeOpen').onclick = async () => {
  try { const dir = await invoke('pick_folder'); if (dir) await openProject(dir); } catch (e) { toast(String(e)); }
};
$('#blankAi').onclick = () => showAi().catch(e => toast(String(e)));
$('#homeAi').onclick = () => showAi().catch(e => toast(String(e)));

$('#homeNew').onclick = async () => {
  try {
    parentDir ||= await invoke('projects_folder');
    $('#newWhere').textContent = parentDir;
    $('#newForm').reset();
    $('#newBox').hidden = false;
    $('#newName').focus();
  } catch (e) { toast(String(e)); }
};
$('#newPlace').onclick = async () => {
  const dir = await invoke('pick_folder');
  if (dir) $('#newWhere').textContent = parentDir = dir;
};
$('#newCancel').onclick = () => $('#newBox').hidden = true;
$('#newForm').onsubmit = async e => {
  e.preventDefault();
  try {
    if (!await safeToLeave()) return;
    const dir = await invoke('create_project', { parent: parentDir, name: $('#newName').value, format: $('#newForm').elements.format.value });
    dirty = false;
    await openProject(dir);
    toast(tr('নতুন প্রজেক্ট তৈরি হয়েছে'), 5000);
  } catch (err) { toast(String(err), 6000); }
};
$('#newBox').addEventListener('keydown', e => { if (e.code === 'Escape') $('#newBox').hidden = true; });
