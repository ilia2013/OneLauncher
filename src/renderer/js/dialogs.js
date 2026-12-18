// Диалоги-окна (QMessageBox, QInputDialog и формы): открываются модально поверх окна, ответ уходит обратно.
'use strict';
const MSG_ICONS = {
  question: '<svg viewBox="0 0 32 32" class="mi"><circle cx="16" cy="16" r="15" fill="#2a7fd4"/><circle cx="16" cy="16" r="15" fill="none" stroke="#1d5fa3"/><text x="16" y="22.5" text-anchor="middle" font-size="19" font-weight="700" fill="#fff" font-family="Segoe UI, sans-serif">?</text></svg>',
  information: '<svg viewBox="0 0 32 32" class="mi"><circle cx="16" cy="16" r="15" fill="#2a7fd4"/><circle cx="16" cy="16" r="15" fill="none" stroke="#1d5fa3"/><rect x="14.3" y="13" width="3.4" height="11" rx="1" fill="#fff"/><circle cx="16" cy="9" r="2" fill="#fff"/></svg>',
  warning: '<svg viewBox="0 0 32 32" class="mi"><path d="M16 2.5 30.5 28.5h-29z" fill="#f5c211" stroke="#c49a0c" stroke-linejoin="round"/><rect x="14.4" y="10.5" width="3.2" height="10" rx="1" fill="#1b1b1b"/><circle cx="16" cy="24.2" r="1.9" fill="#1b1b1b"/></svg>',
  critical: '<svg viewBox="0 0 32 32" class="mi"><circle cx="16" cy="16" r="15" fill="#d93a3a"/><circle cx="16" cy="16" r="15" fill="none" stroke="#a52525"/><path d="M10.5 10.5l11 11M21.5 10.5l-11 11" stroke="#fff" stroke-width="3.2" stroke-linecap="round"/></svg>',
};

Routes.dialog = async () => {
  const spec = (await call('win:spec')) || { type: 'message', text: '' };
  document.title = spec.title || 'OneLauncher';
  const app = $('#app');
  const done = v => call('win:result', v);
  const render = DIALOGS[spec.type] || DIALOGS.message;
  const root = el('<div class="dlg"></div>');
  app.appendChild(root);
  await render(root, spec, done);
  const fit = () => {
    if (spec.resizable && spec.height) return;
    const w = Math.max(spec.width || 0, Math.min(640, root.scrollWidth + 2));
    call('win:fit', w, root.offsetHeight);
  };
  requestAnimationFrame(fit);
  root.fit = fit;
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); done(spec.type === 'message' ? (spec.escape ?? null) : null); }
    if (e.key === 'Enter' && !e.target.closest('textarea') && !document.querySelector('.qmenu')) {
      const def = $('.buttons .btn.def', root);
      if (def && !def.disabled) { e.preventDefault(); def.click(); }
    }
  });
};

const buttonsRow = (list, onClick, left = '') => {
  const row = el(`<div class="buttons">${left}</div>`);
  for (const b of list) {
    const btn = el(`<button class="btn${b.def ? ' def' : ''}" type="button">${esc(b.label)}</button>`);
    btn.onclick = () => onClick(b.id, btn);
    row.appendChild(btn);
  }
  return row;
};

const DIALOGS = {
  message(root, spec, done) {
    root.innerHTML = `<div class="msg">${MSG_ICONS[spec.icon] || ''}<div class="mt">${spec.html || esc(spec.text || '')}</div></div>`;
    const btns = spec.buttons || [{ id: 'ok', label: 'OK', def: true }];
    root.appendChild(buttonsRow(btns, id => done(id)));
    setTimeout(() => $('.btn.def', root)?.focus(), 30);
  },

  prompt(root, spec, done) {
    root.innerHTML = `<div class="field"><label>${esc(spec.label || '')}</label></div>`;
    let input;
    if (spec.combo) {
      input = combo(spec.combo.map(x => ({ value: x, label: x })), spec.value || '', null, { editable: true });
      input.style.width = '100%';
      $('.field', root).appendChild(input);
      setTimeout(() => { const i = $('.combo-in', input); i.focus(); i.select(); }, 30);
    } else {
      input = el(`<input class="le" spellcheck="false" ${spec.password ? 'type="password"' : ''}>`);
      input.value = spec.value || '';
      $('.field', root).appendChild(input);
      setTimeout(() => { input.focus(); input.select(); }, 30);
    }
    root.appendChild(buttonsRow([{ id: 'ok', label: spec.ok || 'OK', def: true }, { id: 'cancel', label: 'Отмена' }], id => done(id === 'ok' ? input.value : null)));
  },

  // Форма: поля друг под другом (текст, список, флажок)
  form(root, spec, done) {
    const grid = el('<div class="grid"></div>');
    const get = {};
    for (const f of spec.fields || []) {
      if (f.type === 'check') {
        const row = el(`<label class="chk" style="grid-column:1/3"><input type="checkbox" ${f.value ? 'checked' : ''}> ${esc(f.label)}</label>`);
        grid.appendChild(row); get[f.id] = () => $('input', row).checked; continue;
      }
      if (f.type === 'note') { grid.appendChild(el(`<div class="note" style="grid-column:1/3">${f.html || esc(f.label)}</div>`)); continue; }
      grid.appendChild(el(`<label>${esc(f.label)}</label>`));
      if (f.type === 'combo') {
        const c = combo((f.options || []).map(o => (typeof o === 'object' ? o : { value: o, label: o })), f.value ?? '', null, { editable: !!f.editable });
        c.style.width = '100%'; grid.appendChild(c); get[f.id] = () => c.value;
      } else {
        const i = el(`<input class="le" spellcheck="false" ${f.type === 'password' ? 'type="password"' : ''} placeholder="${esc(f.placeholder || '')}">`);
        i.value = f.value ?? ''; grid.appendChild(i); get[f.id] = () => i.value;
      }
    }
    root.appendChild(grid);
    root.appendChild(buttonsRow([{ id: 'ok', label: spec.ok || 'OK', def: true }, { id: 'cancel', label: 'Отмена' }], id => {
      if (id !== 'ok') return done(null);
      const out = {}; for (const [k, fn] of Object.entries(get)) out[k] = fn(); done(out);
    }));
    setTimeout(() => $('input.le, .combo-in', root)?.focus(), 30);
  },

  // Вход в Ely.by (как в форке Prism Launcher с Ely.by)
  ely(root, spec, done) {
    root.style.width = '400px';
    root.innerHTML = `
      <div class="note">Войди в аккаунт Ely.by. Твой скин с ely.by увидят другие игроки на серверах с поддержкой Ely.by.</div>
      <div class="grid">
        <label>Логин или почта:</label><input class="le" id="eLogin" spellcheck="false" autocomplete="username">
        <label>Пароль:</label><input class="le" id="ePass" type="password" autocomplete="current-password">
        <label id="eTotpL" hidden>Код из приложения:</label><input class="le" id="eTotp" hidden inputmode="numeric" maxlength="8" placeholder="123456">
      </div>
      <div class="err" id="eErr"></div>`;
    const reg = '<button class="btn left" type="button" id="eReg" data-tip="Открыть страницу регистрации Ely.by в браузере.">Регистрация на Ely.by</button>';
    const row = buttonsRow([{ id: 'ok', label: 'Войти', def: true }, { id: 'cancel', label: 'Отмена' }], async (id, btn) => {
      if (id !== 'ok') return done(null);
      const err = $('#eErr', root); err.textContent = '';
      btn.disabled = true; btn.textContent = 'Вход…';
      try {
        const totp = $('#eTotp', root).hidden ? '' : $('#eTotp', root).value.trim();
        const r = await call('accounts:addEly', $('#eLogin', root).value, $('#ePass', root).value, totp);
        if (r?.needTotp) {
          $('#eTotp', root).hidden = false; $('#eTotpL', root).hidden = false;
          err.textContent = 'На аккаунте включена защита: введи код из приложения-аутентификатора.';
          $('#eTotp', root).focus(); root.fit && root.fit();
        } else return done(r);
      } catch (e) { err.textContent = e.message; root.fit && root.fit(); }
      btn.disabled = false; btn.textContent = 'Войти';
    }, reg);
    root.appendChild(row);
    $('#eReg', root).onclick = () => call('accounts:register');
    setTimeout(() => $('#eLogin', root).focus(), 30);
  },

  // Офлайн-ник (ChooseOfflineNameDialog)
  offline(root, spec, done) {
    root.style.width = '360px';
    root.innerHTML = `
      <div>Введи ник для игры без аккаунта. На серверах с проверкой лицензии с ним не пустит.</div>
      <input class="le" id="oName" placeholder="Ник" spellcheck="false" maxlength="32">
      <label class="chk"><input type="checkbox" id="oAllow"> Разрешить необычные ники</label>
      <div class="err" id="oErr"></div>`;
    root.appendChild(buttonsRow([{ id: 'ok', label: 'OK', def: true }, { id: 'cancel', label: 'Отмена' }], async id => {
      if (id !== 'ok') return done(null);
      try { done(await call('accounts:addOffline', $('#oName', root).value, $('#oAllow', root).checked)); }
      catch (e) { $('#oErr', root).textContent = e.message; root.fit && root.fit(); }
    }));
    setTimeout(() => $('#oName', root).focus(), 30);
  },

  news(root, spec, done) {
    root.style.cssText = 'height:100vh;padding:9px';
    const list = spec.news || [];
    const view = el('<div class="rs-desc-pane" style="flex:1"></div>');
    const lv = listView({ items: list.map((n, i) => ({ id: i, label: n.title })), onSelect: it => show(list[it.id]) });
    lv.style.width = '260px';
    function show(n) {
      if (!n) return;
      view.innerHTML = `<h2>${esc(n.title)}</h2><div class="note">${esc(n.date ? new Date(n.date).toLocaleDateString('ru-RU') : '')} ${esc(n.category || '')}</div><p>${esc(n.text || '')}</p>${n.link ? `<p><a href="#" id="nLink">Читать полностью…</a></p>` : ''}`;
      $('#nLink', view)?.addEventListener('click', e => { e.preventDefault(); call('open:url', n.link); });
    }
    const body = el('<div style="flex:1;min-height:0;display:flex;gap:6px"></div>');
    body.append(lv, view);
    root.append(body, buttonsRow([{ id: 'close', label: 'Закрыть', def: true }], () => done(null)));
    if (list.length) lv.select(0);
  },

  async about(root, spec, done) {
    let ver = '';
    try { ver = (await call('update:state')).current || ''; } catch {}
    root.innerHTML = `
      <div style="display:flex;gap:14px;align-items:center;padding:6px 4px">
        <img src="logo.png" style="width:64px;height:64px" alt="">
        <div><div style="font-size:18px;font-weight:700">OneLauncher</div><div>${esc(ver)}</div></div>
      </div>
      <div class="note" style="line-height:1.5">Лаунчер Minecraft от Onelove: сборки, моды, скины, игра с друзьями.<br>
      Вход через Ely.by. Внешний вид по образцу Prism Launcher (GPL-3.0), иконки Material Design Icons (SIL OFL 1.1).</div>`;
    root.appendChild(buttonsRow([{ id: 'ok', label: 'Закрыть', def: true }], () => done(null)));
  },
};
