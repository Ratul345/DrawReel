// The app's own question box, used instead of the browser's "tauri.localhost says" popup.
'use strict';

/** Shows a question and resolves with the chosen button's value (null on Escape or outside click). */
function ask({ icon: name = 'save', title, message, buttons }) {
  return new Promise(done => {
    const back = document.createElement('div'); back.className = 'overlay';
    back.innerHTML = '<div class="dialog" tabindex="-1" role="alertdialog" aria-modal="true" aria-labelledby="dTitle" aria-describedby="dText">' +
      '<span class="badge"></span><h2 id="dTitle"></h2><p id="dText"></p><div class="choices"></div></div>';
    back.querySelector('.badge').innerHTML = icon(name);
    back.querySelector('h2').textContent = title;
    back.querySelector('p').textContent = message;
    const row = back.querySelector('.choices'), before = document.activeElement;
    const close = value => { back.remove(); removeEventListener('keydown', keys, true); before?.focus?.(); done(value); };
    for (const b of buttons) {
      const el = document.createElement('button');
      el.textContent = b.label; el.className = b.kind || '';
      el.onclick = () => close(b.value);
      row.append(el);
    }
    const keys = e => {
      // while the box is open, no shortcut may reach the editor behind it
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); close(null); }
      if (e.key === 'Tab') {
        const all = [...row.children], i = all.indexOf(document.activeElement);
        e.preventDefault(); all[i < 0 ? (e.shiftKey ? all.length - 1 : 0) : (i + (e.shiftKey ? all.length - 1 : 1)) % all.length].focus();
      }
    };
    addEventListener('keydown', keys, true);
    back.addEventListener('click', e => { if (e.target === back) close(null); });
    document.body.append(back);
    // focus the box, not a button: someone pressing Space to pause must not choose anything by accident
    back.querySelector('.dialog').focus();
  });
}
