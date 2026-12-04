// The menu bar: File, Edit, View, AI, Help. Most items press the button that already does the job.
'use strict';

const inEditor = () => $('#home').hidden && !exporting;
const hasStory = () => inEditor() && !!project;
const press = id => () => $(id).click();
const ready = id => () => hasStory() && !$(id).disabled;
const showTab = name => () => $(`nav button[data-tab="${name}"]`).click();
const copyText = text => navigator.clipboard.writeText(text).then(() => toast(tr('কপি হয়েছে')), () => toast(tr('কপি করা গেল না')));
const fail = e => toast(String(e.message || e), 7000);
const note = (title, message, name = 'ai') => ask({ icon: name, title, message, buttons: [{ label: tr('ঠিক আছে'), value: true, kind: 'cta' }] });
const zoomBy = d => setZoom(Number($('#zoom').value) + d);

async function checkNow() {
  const r = checkProject();
  const list = [...r.errors.map(e => tr('ভুল: ') + e), ...r.warnings.map(w => tr('সতর্কতা: ') + w)];
  await note(r.errors.length ? tr('কিছু ভুল আছে') : tr('কোনো ভুল নেই'), list.join('\n') || tr('প্রজেক্ট ঠিক আছে।'), 'eye');
}
let leaving = false;
async function leaveApp() {
  // pressing the close button again must not stack a second question
  if (leaving) return;
  leaving = true;
  try { if (await safeToLeave()) await invoke('quit'); } finally { leaving = false; }
}

const SHORTCUTS = [tr('Ctrl+N  নতুন প্রজেক্ট'), tr('Ctrl+O  ফোল্ডার খুলুন'), tr('Ctrl+S  সেভ'), 'Ctrl+E  Export', tr('Ctrl+Z / Ctrl+Y  আনডু / রিডু'),
  tr('Space  চালু / বন্ধ'), tr('← →  এক ফ্রেম (Shift: এক সেকেন্ড)'), tr('S  লাইন ভাগ'), tr('Ctrl+D  কপি'), tr('Delete  মুছুন'),
  tr('Ctrl+= / Ctrl+- / Ctrl+0  টাইমলাইন জুম')].join('\n');

// null is a divider. `on` says whether the item can be used now, `check` whether it is ticked.
const MENUS = [
  ['File', [
    { label: tr('নতুন প্রজেক্ট…'), key: 'Ctrl+N', run: () => { showHome(); $('#homeNew').click(); } },
    { label: tr('ফোল্ডার খুলুন…'), key: 'Ctrl+O', run: press('#open') },
    { label: tr('হোম ও সাম্প্রতিক প্রজেক্ট'), run: showHome },
    null,
    { label: tr('সেভ'), key: 'Ctrl+S', run: () => save().catch(fail), on: hasStory },
    { label: tr('ভয়েস ফাইল যোগ করুন…'), run: press('#addVoice'), on: () => inEditor() && !!(project || blank) },
    null,
    { label: tr('থাম্বনেইল সেভ'), run: press('#thumbSave'), on: hasStory },
    { label: 'MP4 Export…', key: 'Ctrl+E', run: press('#export'), on: hasStory },
    { label: tr('প্রজেক্ট ফোল্ডার দেখান'), run: () => invoke('reveal', { path: projectDir + '\\project.json' }).catch(fail), on: () => !!(project || blank) },
    null,
    { label: tr('বন্ধ করুন'), key: 'Alt+F4', run: () => leaveApp().catch(fail), on: () => !exporting },
  ]],
  ['Edit', [
    { label: tr('আনডু'), key: 'Ctrl+Z', run: press('#undo'), on: ready('#undo') },
    { label: tr('রিডু'), key: 'Ctrl+Y', run: press('#redo'), on: ready('#redo') },
    null,
    { label: tr('প্লেহেডে ভাগ'), key: 'S', run: press('#split'), on: ready('#split') },
    { label: tr('লাইন কপি'), key: 'Ctrl+D', run: press('#duplicate'), on: ready('#duplicate') },
    { label: tr('লাইন মুছুন'), key: 'Delete', run: press('#remove'), on: ready('#remove') },
    null,
    { label: tr('চুম্বক (snapping)'), run: press('#snap'), on: hasStory, check: () => snapping },
  ]],
  ['View', [
    { label: tr('চালু / বন্ধ'), key: 'Space', run: press('#play'), on: hasStory },
    null,
    { label: tr('টাইমলাইন বড়'), key: 'Ctrl+=', run: () => zoomBy(0.5), on: hasStory },
    { label: tr('টাইমলাইন ছোট'), key: 'Ctrl+-', run: () => zoomBy(-0.5), on: hasStory },
    { label: tr('পুরো টাইমলাইন'), key: 'Ctrl+0', run: () => setZoom(1), on: hasStory },
    null,
    { label: tr('Reels-এর ঢাকা জায়গা'), run: press('#zoneBtn'), on: () => hasStory() && !$('#zoneBtn').hidden, check: () => !$('#zone').hidden },
    null,
    { label: tr('দৃশ্য'), run: showTab('scenes'), on: hasStory },
    { label: tr('অডিও'), run: showTab('audio'), on: hasStory },
    { label: tr('সাবটাইটেল'), run: showTab('caption'), on: hasStory },
    { label: tr('থাম্বনেইল'), run: showTab('thumb'), on: hasStory },
    null,
    { label: 'English', run: () => setLang('en').catch(fail), on: () => !exporting, check: () => LANG === 'en' },
    { label: 'বাংলা', run: () => setLang('bn').catch(fail), on: () => !exporting, check: () => LANG === 'bn' },
  ]],
  ['MCP', [
    { label: tr('MCP যুক্ত করুন…'), run: () => showAi().catch(fail) },
    { label: tr('AI-এর জন্য নির্দেশ কপি'), run: () => aiTexts().then(t => copyText(t.prompt)).catch(fail) },
    null,
    { label: tr('প্রজেক্টের ভুল খুঁজুন'), run: () => checkNow().catch(fail), on: hasStory },
  ]],
  ['Help', [
    { label: tr('কিবোর্ড শর্টকাট'), run: () => note(tr('কিবোর্ড শর্টকাট'), SHORTCUTS, 'text') },
    { label: tr('DrawReel সম্পর্কে'), run: () => note('DrawReel', tr('কোডে বানানো গল্পের ভিডিও এডিটর।\nখোলা কোড (MIT)। অন্যের প্রজেক্ট খুললে তার কোড চলে, তাই শুধু বিশ্বস্ত প্রজেক্ট খুলুন।'), 'logo') },
  ]],
];

/** The page is drawn again in the other language; the open project comes back. */
async function setLang(lang) {
  if (lang === LANG || !await safeToLeave()) return;
  localStorage.setItem('lang', lang);
  if ((project || blank) && $('#home').hidden) sessionStorage.setItem('reopen', projectDir);
  await invoke('set_dirty', { dirty: false });
  location.reload();
}

let openMenu = null;
const bar = $('#menubar');
function closeMenu() {
  if (!openMenu) return;
  openMenu.list.remove(); openMenu.button.setAttribute('aria-expanded', false); openMenu = null;
}
function showMenu(button, items) {
  closeMenu();
  const list = document.createElement('div'); list.className = 'menu'; list.setAttribute('role', 'menu');
  for (const item of items) {
    if (!item) { list.append(document.createElement('hr')); continue; }
    const el = document.createElement('button'), checked = item.check?.();
    el.setAttribute('role', item.check ? 'menuitemcheckbox' : 'menuitem');
    if (item.check) el.setAttribute('aria-checked', !!checked);
    for (const text of [checked ? '✓' : '', item.label, item.key || '']) {
      const part = document.createElement('span'); part.textContent = text; el.append(part);
    }
    el.disabled = item.on ? !item.on() : false;
    el.onclick = () => { closeMenu(); item.run(); };
    list.append(el);
  }
  list.style.left = button.offsetLeft + 'px';
  bar.append(list);
  button.setAttribute('aria-expanded', true);
  openMenu = { button, list };
}
for (const [name, items] of MENUS) {
  const button = document.createElement('button');
  button.textContent = name; button.className = 'top'; button.setAttribute('aria-haspopup', 'menu'); button.setAttribute('aria-expanded', false);
  // a click on a name that hovering has just opened keeps it open instead of closing it again
  button.onclick = () => {
    if (openMenu?.button !== button) showMenu(button, items);
    else if (openMenu.hovered) openMenu.hovered = false;
    else closeMenu();
  };
  // once one menu is open, pointing at the next name opens it, as desktop apps do
  button.onpointerenter = () => { if (openMenu && openMenu.button !== button) { showMenu(button, items); openMenu.hovered = true; } };
  bar.append(button);
}
document.addEventListener('pointerdown', e => { if (openMenu && !bar.contains(e.target)) closeMenu(); }, true);
addEventListener('blur', closeMenu);

// arrows move inside an open menu, and no editor shortcut gets through while it is open
addEventListener('keydown', e => {
  if (!openMenu) return;
  e.stopPropagation();
  const items = [...openMenu.list.querySelectorAll('button:enabled')], i = items.indexOf(document.activeElement);
  const tops = [...bar.querySelectorAll('.top')], at = tops.indexOf(openMenu.button);
  if (e.key === 'Escape') closeMenu();
  else if (e.key === 'ArrowDown') items[(i + 1) % items.length]?.focus();
  else if (e.key === 'ArrowUp') items.at(i <= 0 ? -1 : i - 1)?.focus();
  else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    const n = (at + (e.key === 'ArrowRight' ? 1 : tops.length - 1)) % tops.length;
    showMenu(tops[n], MENUS[n][1]);
  } else return;
  e.preventDefault();
}, true);

// shortcuts the editor did not have yet
const EXTRA = {
  KeyN: ['File', 0], KeyO: ['File', 1], KeyE: ['File', 8],
  Equal: ['View', 2], Minus: ['View', 3], Digit0: ['View', 4],
};
document.addEventListener('keydown', e => {
  const found = e.ctrlKey && !e.altKey && EXTRA[e.code];
  if (!found) return;
  e.preventDefault();
  if (e.repeat || exporting || document.querySelector('.overlay:not([hidden])')) return;
  const item = MENUS.find(m => m[0] === found[0])[1][found[1]];
  if (!item.on || item.on()) item.run();
});
