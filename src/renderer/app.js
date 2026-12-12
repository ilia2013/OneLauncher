// OneLauncher: renderer
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const el = html => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const fmtTime = ms => { const m = Math.floor((ms || 0) / 60000); return m < 60 ? `${m} мин` : `${Math.floor(m / 60)} ч ${m % 60} мин`; };
const fmtDate = t => t ? new Date(t).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
const fmtSize = b => b > 1048576 ? (b / 1048576).toFixed(1) + ' МБ' : Math.max(1, Math.round(b / 1024)) + ' КБ';
const LOADER_NAME = { vanilla: 'Vanilla', fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge' };
const MR_LOGO = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="none" stroke="#1bd96a" stroke-width="2.4"/><circle cx="12" cy="12" r="5.5" fill="none" stroke="#1bd96a" stroke-width="2.4"/></svg>');

const S = { settings: {}, instances: [], selected: null, logs: {}, versions: null, collapsed: JSON.parse(localStorage.collapsed || '{}') };

function toast(msg, err = false) {
  const t = el(`<div class="toast ${err ? 'err' : ''}">${esc(msg)}</div>`);
  $('#toasts').appendChild(t);
  setTimeout(() => t.remove(), err ? 8000 : 3500);
}
async function safe(fn, okMsg) {
  try { const r = await fn(); if (okMsg) toast(okMsg); return r; }
  catch (e) { toast(e.message, true); throw e; }
}
const imgFallback = (img, name) => { img.onerror = () => { img.onerror = null; img.src = monogram(name); }; };

function dialog({ title, body, footer = '', wide = false, onClose }) {
  const o = el(`<div class="overlay"><div class="dlg ${wide ? 'wide' : ''}"><div class="dlg-title"><span>${esc(title)}</span><button data-x title="Закрыть"><i class="ic ic-x"></i></button></div><div class="dlg-body"></div>${footer ? `<div class="dlg-foot">${footer}</div>` : ''}</div></div>`);
  const b = $('.dlg-body', o);
  if (typeof body === 'string') b.innerHTML = body; else if (body) b.appendChild(body);
  const close = () => { o.remove(); onClose && onClose(); };
  $('[data-x]', o).onclick = close;
  $('#modalRoot').appendChild(o);
  return { root: o, body: b, close, setTitle: t => { $('.dlg-title span', o).textContent = t; } };
}
function confirmBox(text, okText = 'Удалить') {
  return new Promise(res => {
    const m = dialog({ title: 'Подтверждение', body: `<div style="line-height:1.5">${esc(text)}</div>`, footer: `<span class="grow"></span><button class="btn" data-n>Отмена</button><button class="btn ok" data-y>${esc(okText)}</button>`, onClose: () => res(false) });
    $('[data-n]', m.root).onclick = () => m.close();
    $('[data-y]', m.root).onclick = () => { m.root.remove(); res(true); };
  });
}

// Аккаунт и настройки
function renderAccount() {
  const n = S.settings.username || 'Player';
  $('#accName').textContent = n;
  $('#accHead').src = monogram(n, false);
  const qn = $('#qbNick');
  if (qn && document.activeElement !== qn) qn.value = n === 'Player' ? '' : n;
  updateQbHead();
}

// Быстрая игра
const QB = (() => { try { return JSON.parse(localStorage.qb || '{}'); } catch { return {}; } })();
const saveQB = () => { localStorage.qb = JSON.stringify(QB); };
function updateQbHead() { const n = ($('#qbNick')?.value || '').trim() || '?'; if ($('#qbHead')) $('#qbHead').src = monogram(n, false); }

async function fillQbVersions() {
  const sel = $('#qbVersion');
  try {
    const vs = await getVersions();
    const list = vs.filter(v => v.type === 'release' || ($('#qbSnap').checked && v.type === 'snapshot'));
    sel.innerHTML = list.map(v => `<option value="${esc(v.id)}">${esc(v.id)}${v.type === 'snapshot' ? ' (снапшот)' : ''}</option>`).join('');
    const latest = vs.find(v => v.type === 'release');
    sel.value = QB.version && list.some(v => v.id === QB.version) ? QB.version : (latest ? latest.id : list[0]?.id);
    if (latest && !QB.version) sel.options[sel.selectedIndex].textContent += ' (последняя)';
  } catch {
    // офлайн: берём версии из уже созданных сборок
    const own = [...new Set(S.instances.map(i => i.mcVersion))];
    sel.innerHTML = own.length ? own.map(v => `<option>${esc(v)}</option>`).join('') : '<option value="">Нет связи с Mojang</option>';
    if (QB.version && own.includes(QB.version)) sel.value = QB.version;
  }
}

function initQuickbar() {
  const nick = $('#qbNick'), loader = $('#qbLoader'), btn = $('#qbPlay');
  loader.value = QB.loader || 'vanilla';
  $('#qbSnap').checked = !!QB.snap;
  nick.oninput = updateQbHead;
  nick.onkeydown = e => { if (e.key === 'Enter') btn.click(); };
  $('#qbVersion').onchange = () => { QB.version = $('#qbVersion').value; saveQB(); };
  loader.onchange = () => { QB.loader = loader.value; saveQB(); };
  $('#qbSnap').onchange = () => { QB.snap = $('#qbSnap').checked; saveQB(); fillQbVersions(); };
  fillQbVersions();

  btn.onclick = async () => {
    const n = nick.value.trim();
    if (!/^[A-Za-z0-9_]{3,16}$/.test(n)) { nick.focus(); return toast('Ник: от 3 до 16 символов, латиница, цифры и _', true); }
    const v = $('#qbVersion').value, l = loader.value;
    if (!v) return toast('Выбери версию', true);
    QB.version = v; QB.loader = l; saveQB();
    btn.disabled = true; btn.innerHTML = '<i class="ic ic-refresh"></i>Подготовка…';
    try {
      if (n !== S.settings.username) { S.settings = await api.call('settings:set', { username: n }); renderAccount(); }
      let inst = S.instances.find(i => i.quick && i.mcVersion === v && i.loader === l)
        || S.instances.find(i => !i.pack && i.mcVersion === v && i.loader === l);
      if (!inst) {
        inst = await api.call('inst:create', { name: `Minecraft ${v}${l !== 'vanilla' ? ' ' + LOADER_NAME[l] : ''}`, mcVersion: v, loader: l, group: 'Быстрая игра' });
        await api.call('inst:update', inst.id, { quick: true });
      }
      S.selected = inst.id; await loadInstances();
      await launchInst(inst.id);
    } catch (e) { toast(e.message, true); }
    finally { resetQbButton(); }
  };
}
function resetQbButton() {
  const btn = $('#qbPlay');
  const anyRunning = S.instances.some(i => i.running);
  btn.disabled = false;
  btn.innerHTML = `<i class="ic ic-play"></i>${anyRunning ? 'ИГРА ЗАПУЩЕНА' : 'ИГРАТЬ'}`;
}

function openSettings(focusNick = false) {
  const s = S.settings;
  const m = dialog({
    title: 'Настройки',
    body: `
      <div class="groupbox"><span class="gb-title">Профиль</span><div class="form-grid" style="margin-top:4px">
        <span>Ник:</span><input type="text" id="sNick" maxlength="16" value="${esc(s.username)}" />
      </div></div>
      <div class="groupbox"><span class="gb-title">Память и окно игры</span><div class="form-grid" style="margin-top:4px">
        <span>Мин. память (МБ):</span><input type="number" id="sMin" min="512" step="256" value="${s.ramMin || ''}" placeholder="авто" />
        <span>Макс. память (МБ):</span><input type="number" id="sMax" min="1024" step="256" value="${s.ramMax || ''}" placeholder="авто" />
        <span>Размер окна:</span><div class="row"><input type="number" id="sW" value="${s.width}" class="grow" /> × <input type="number" id="sH" value="${s.height}" class="grow" /></div>
      </div></div>
      <div class="groupbox"><span class="gb-title">Java</span><div class="form-grid" style="margin-top:4px">
        <span>Путь к Java:</span><input type="text" id="sJava" placeholder="Автоматически" value="${esc(s.javaPath)}" />
        <span>Аргументы JVM:</span><input type="text" id="sArgs" placeholder="оптимальные по умолчанию" value="${esc(s.jvmArgs)}" />
      </div></div>
      <div class="groupbox"><span class="gb-title">ИИ-сборщик</span><div class="form-grid" style="margin-top:4px">
        <span>Ключ Claude API:</span><input type="password" id="sClaude" value="${esc(s.claudeKey)}" placeholder="Не обязательно" />
        <span></span><span class="hint-text" style="text-align:left">С ключом сборки собирает умный агент Claude, без ключа работает встроенный подбор. <a id="clLink">Получить ключ</a></span>
      </div></div>
      <div class="groupbox"><span class="gb-title">CurseForge</span><div class="form-grid" style="margin-top:4px">
        <span>Свой ключ API:</span><input type="password" id="sCf" value="${esc(s.cfApiKey)}" placeholder="Не обязательно" />
        <span></span><span class="hint-text" style="text-align:left">Карты и модпаки CurseForge работают сразу. Свой ключ нужен, только если встроенный перестанет работать. <a id="cfLink">Получить ключ</a></span>
      </div></div>
      <label class="chk"><input type="checkbox" id="sHide" ${s.closeOnLaunch ? 'checked' : ''}/> Сворачивать лаунчер при запуске игры</label>
      <div class="row"><span class="grow hint-text" id="sVer">OneLauncher</span><button class="btn" id="sUpd"><i class="ic ic-refresh"></i>Проверить обновления</button></div>`,
    footer: `<span class="grow"></span><button class="btn" data-c>Отмена</button><button class="btn ok" data-s>OK</button>`,
  });
  api.call('update:state').then(u => { $('#sVer', m.root).textContent = `OneLauncher ${u.current} · обновляется автоматически`; });
  $('#sUpd', m.root).onclick = async () => {
    const u = await api.call('update:check');
    if (u.status === 'dev') toast('Автообновление работает только в установленной версии.');
  };
  $('#clLink', m.root).onclick = () => api.call('open:url', 'https://console.anthropic.com/settings/keys');
  $('#cfLink', m.root).onclick = () => api.call('open:url', 'https://console.curseforge.com/');
  $('[data-c]', m.root).onclick = m.close;
  $('[data-s]', m.root).onclick = async () => {
    const nick = $('#sNick', m.root).value.trim();
    if (!/^[A-Za-z0-9_]{3,16}$/.test(nick)) return toast('Ник: от 3 до 16 символов, латиница, цифры и _', true);
    S.settings = await safe(() => api.call('settings:set', {
      username: nick, ramMin: +$('#sMin', m.root).value || 0, ramMax: +$('#sMax', m.root).value || 0,
      width: +$('#sW', m.root).value, height: +$('#sH', m.root).value,
      javaPath: $('#sJava', m.root).value.trim(), jvmArgs: $('#sArgs', m.root).value.trim(),
      cfApiKey: $('#sCf', m.root).value.trim(), claudeKey: $('#sClaude', m.root).value.trim(), closeOnLaunch: $('#sHide', m.root).checked,
    }), 'Настройки сохранены');
    renderAccount(); m.close(); renderAiEngine();
    if (currentTab === 'maps') showMaps(true);
  };
  if (focusNick) setTimeout(() => $('#sNick', m.root).select(), 50);
}

// Сборки
async function loadInstances() {
  S.instances = await api.call('inst:list');
  if (S.selected && !S.instances.find(i => i.id === S.selected)) S.selected = null;
  if (!S.selected && S.instances[0]) S.selected = S.instances[0].id;
  renderInstances(); renderSide(); refreshTargets();
  const total = S.instances.reduce((a, i) => a + (i.playTime || 0), 0);
  $('#totalTime').textContent = `Всего наиграно: ${fmtTime(total)}`;
}

function renderInstances() {
  const q = $('#instFilter').value.trim().toLowerCase();
  const list = S.instances.filter(i => !q || i.name.toLowerCase().includes(q) || i.mcVersion.includes(q));
  const box = $('#instGroups');
  box.innerHTML = '';
  if (!S.instances.length) {
    box.innerHTML = `<div class="empty"><b>Сборок пока нет</b>Создай первую сборку или просто выбери версию внизу и нажми «Играть».</div>`;
    return;
  }
  const groups = {};
  for (const i of list) (groups[i.group || 'Без группы'] ||= []).push(i);
  const order = Object.keys(groups).sort((a, b) => a === 'Без группы' ? 1 : b === 'Без группы' ? -1 : a.localeCompare(b));
  for (const g of order) {
    const grp = el(`<div class="group ${S.collapsed[g] ? 'collapsed' : ''}"><div class="group-h"><span class="arrow">▼</span>${esc(g)}</div><div class="inst-grid"></div></div>`);
    $('.group-h', grp).onclick = () => { S.collapsed[g] = !S.collapsed[g]; localStorage.collapsed = JSON.stringify(S.collapsed); grp.classList.toggle('collapsed'); };
    for (const i of groups[g]) {
      const c = el(`<div class="inst ${i.id === S.selected ? 'sel' : ''}" title="${esc(i.name)} · ${esc(i.mcVersion)} ${LOADER_NAME[i.loader]}">${i.running ? '<span class="run"><i class="ic ic-play"></i></span>' : ''}<img alt="" /><div class="nm">${esc(i.name)}</div></div>`);
      const img = $('img', c); imgFallback(img, i.name); img.src = iconSrc(i.icon, i.name);
      c.onclick = () => { S.selected = i.id; $$('.inst.sel').forEach(x => x.classList.remove('sel')); c.classList.add('sel'); renderSide(); };
      c.ondblclick = () => launchInst(i.id);
      $('.inst-grid', grp).appendChild(c);
    }
    box.appendChild(grp);
  }
}

function renderSide() {
  const side = $('#instSide');
  const i = S.instances.find(x => x.id === S.selected);
  if (!i) { side.innerHTML = `<div class="empty">Сборка не выбрана</div>`; setStatus('Сборка не выбрана'); return; }
  setStatus(`${i.name} · Minecraft ${i.mcVersion}, ${LOADER_NAME[i.loader]}${i.loaderVersion ? ' ' + i.loaderVersion : ''}`);
  side.innerHTML = `
    <div class="side-title">${esc(i.name)}</div>
    <img class="side-icon" data-a="icon" title="Сменить иконку" alt="" />
    <div class="side-sub">${esc(i.mcVersion)} · ${LOADER_NAME[i.loader] || i.loader}</div>
    ${i.running
      ? `<button class="side-btn kill" data-a="kill"><i class="ic ic-stop"></i>Закрыть игру</button>`
      : `<button class="side-btn primary" data-a="play"><i class="ic ic-play"></i>Играть</button>`}
    <button class="side-btn" data-a="edit"><i class="ic ic-edit"></i>Изменить…</button>
    <button class="side-btn opt" data-a="optimize"><i class="ic ic-bolt"></i>Оптимизировать</button>
    <button class="side-btn" data-a="mods"><i class="ic ic-puzzle"></i>Моды</button>
    <button class="side-btn" data-a="modsfolder"><i class="ic ic-folder"></i>Папка модов</button>
    <button class="side-btn" data-a="worlds"><i class="ic ic-map"></i>Миры</button>
    <button class="side-btn" data-a="console"><i class="ic ic-term"></i>Консоль</button>
    <div class="side-sep"></div>
    <button class="side-btn" data-a="group"><i class="ic ic-tag"></i>Сменить группу…</button>
    <button class="side-btn" data-a="rename"><i class="ic ic-edit"></i>Переименовать</button>
    <button class="side-btn" data-a="folder"><i class="ic ic-folder"></i>Папка</button>
    <button class="side-btn share" data-a="share"><i class="ic ic-share"></i>Поделиться с другом</button>
    <button class="side-btn" data-a="copy"><i class="ic ic-copy"></i>Копировать</button>
    <button class="side-btn danger" data-a="delete"><i class="ic ic-trash"></i>Удалить</button>
    <div class="side-meta">Наиграно: ${fmtTime(i.playTime)}<br/>Последний запуск: ${i.lastPlayed ? fmtDate(i.lastPlayed) : 'никогда'}</div>`;
  const img = $('.side-icon', side); imgFallback(img, i.name); img.src = iconSrc(i.icon, i.name);
  side.onclick = async e => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (!a) return;
    if (a === 'play') launchInst(i.id);
    if (a === 'kill') api.call('inst:kill', i.id);
    if (a === 'edit') openEditor(i.id, 'version');
    if (a === 'mods') openEditor(i.id, 'mods');
    if (a === 'worlds') openEditor(i.id, 'saves');
    if (a === 'console') openEditor(i.id, 'console');
    if (a === 'folder') api.call('inst:open', i.id);
    if (a === 'icon') { const r = await safe(() => api.call('inst:pickIcon', i.id)); if (r) loadInstances(); }
    if (a === 'group' || a === 'rename') {
      const isGroup = a === 'group';
      const groups = [...new Set(S.instances.map(x => x.group).filter(Boolean))];
      const m = dialog({ title: isGroup ? 'Сменить группу' : 'Переименовать', body: `<div class="form-grid"><span>${isGroup ? 'Группа' : 'Название'}:</span><input type="text" id="gVal" list="gl" value="${esc(isGroup ? i.group || '' : i.name)}" /></div><datalist id="gl">${isGroup ? groups.map(g => `<option value="${esc(g)}">`).join('') : ''}</datalist>`, footer: `<span class="grow"></span><button class="btn" data-c>Отмена</button><button class="btn ok" data-s>OK</button>` });
      $('[data-c]', m.root).onclick = m.close;
      $('#gVal', m.root).select();
      $('[data-s]', m.root).onclick = async () => { const v = $('#gVal', m.root).value.trim(); if (!isGroup && !v) return; await api.call('inst:update', i.id, isGroup ? { group: v } : { name: v }); m.close(); loadInstances(); };
    }
    if (a === 'share') openShare(i);
    if (a === 'modsfolder') api.call('inst:open', i.id, 'mods');
    if (a === 'optimize') optimizeInst(i);
    if (a === 'copy') { await safe(() => api.call('inst:copy', i.id), 'Сборка скопирована'); loadInstances(); }
    if (a === 'delete' && await confirmBox(`Удалить сборку «${i.name}» вместе с мирами и модами? Это нельзя отменить.`)) {
      await safe(() => api.call('inst:delete', i.id), 'Сборка удалена'); S.selected = null; loadInstances();
    }
  };
}

async function getVersions() {
  if (!S.versions) S.versions = await api.call('mc:versions');
  return S.versions;
}

// Новая сборка
function openCreate(startSource = 'vanilla', startCode = '') {
  const st = { source: null, icon: null, iconPath: null, iconAuto: true, nameAuto: true, make: null };
  const m = dialog({
    title: 'Новая сборка', wide: true,
    body: `
      <div class="ni-head">
        <div class="ni-icon" title="Выбрать иконку"><img alt="" /></div>
        <div class="form-grid">
          <span class="u">Название:</span><input type="text" id="niName" />
          <span class="u">Группа:</span><input type="text" id="niGroup" list="niGroups" placeholder="Без группы" />
          <datalist id="niGroups">${[...new Set(S.instances.map(x => x.group).filter(Boolean))].map(g => `<option value="${esc(g)}">`).join('')}</datalist>
        </div>
      </div>
      <div class="ni-main">
        <div class="sources">
          <div class="source" data-s="vanilla"><span class="sic" style="background:#5d9c3a">MC</span>Vanilla</div>
          <div class="source" data-s="import"><span class="sic" style="background:#c9a23d"><i class="ic ic-folder" style="width:13px;height:13px;background:#fff"></i></span>Импорт из файла</div>
          <div class="source" data-s="modrinth"><span class="sic" style="background:#1b1b1b"><img src="${MR_LOGO}" style="width:16px;height:16px"></span>Modrinth</div>
          <div class="source" data-s="curseforge"><span class="sic" style="background:#f16436">CF</span>CurseForge</div>
          <div class="source" data-s="code"><span class="sic" style="background:#7c5cff"><i class="ic ic-link" style="width:13px;height:13px;background:#fff"></i></span>Код от друга</div>
        </div>
        <div class="ni-page"></div>
      </div>`,
    footer: `<button class="btn" data-help><i class="ic ic-help"></i>Помощь</button><span class="grow"></span><button class="btn" data-c><i class="ic ic-x"></i>Отмена</button><button class="btn ok" data-ok disabled><i class="ic ic-check"></i>OK</button>`,
  });
  const R = m.root, page = $('.ni-page', R), okBtn = $('[data-ok]', R), nameIn = $('#niName', R);
  const iconImg = $('.ni-icon img', R);
  const setIcon = (url, auto = true) => { if (!auto || st.iconAuto) { iconImg.src = url; if (!auto) st.iconAuto = false; } };
  const setName = (n, auto = true) => { if (st.nameAuto || !auto) nameIn.value = n; nameIn.placeholder = n; refreshIcon(); };
  const refreshIcon = () => { if (st.iconAuto && !st.icon) iconImg.src = monogram(nameIn.value || nameIn.placeholder || '?', false); };
  nameIn.oninput = () => { st.nameAuto = !nameIn.value; refreshIcon(); };
  $('.ni-icon', R).onclick = async () => { const r = await api.call('dialog:pick', 'image'); if (r) { st.iconPath = r.path; st.icon = null; setIcon(r.url, false); } };
  $('[data-c]', R).onclick = m.close;
  $('[data-help]', R).onclick = () => toast('Vanilla: чистая игра или с загрузчиком модов. Импорт: модпак из файла .mrpack или .zip. Modrinth и CurseForge: готовые модпаки.');
  const ready = (fn) => { st.make = fn; okBtn.disabled = !fn; };

  const pages = {
    vanilla: () => pageVanilla(page, { setName, ready }),
    import: () => pageImport(page, { setName, ready }),
    modrinth: () => pagePackBrowser(page, 'modrinth', { setName, setIcon: u => { st.icon = u; setIcon(u); }, ready }),
    curseforge: () => pagePackBrowser(page, 'curseforge', { setName, setIcon: u => { st.icon = u; setIcon(u); }, ready }),
    code: () => pageCode(page, { setName, ready, initial: startCode }),
  };
  const go = s => {
    st.source = s; st.icon = null; ready(null);
    if (st.nameAuto) { nameIn.value = ''; nameIn.placeholder = ''; }
    $$('.source', R).forEach(x => x.classList.toggle('sel', x.dataset.s === s));
    page.innerHTML = ''; pages[s]();
    if (st.iconAuto) refreshIcon();
  };
  $$('.source', R).forEach(x => x.onclick = () => go(x.dataset.s));

  okBtn.onclick = async () => {
    if (!st.make) return;
    okBtn.disabled = true; okBtn.textContent = 'Установка…';
    const meta = { name: nameIn.value.trim() || nameIn.placeholder, group: $('#niGroup', R).value.trim(), icon: st.icon, iconPath: st.iconPath };
    try {
      const inst = await st.make(meta);
      progress(null);
      S.selected = inst.id; m.close(); await loadInstances(); switchTab('instances');
      toast(`Сборка «${inst.name}» готова`);
    } catch (e) {
      progress(null); toast(e.message, true);
      okBtn.disabled = false; okBtn.innerHTML = '<i class="ic ic-check"></i>OK';
    }
  };
  go(startSource);
}

async function pageVanilla(page, { setName, ready }) {
  const st = { version: null, loader: 'vanilla', types: { release: true, snapshot: false, old_beta: false, old_alpha: false } };
  page.innerHTML = `
    <div class="page-title">Vanilla</div>
    <div class="vanilla">
      <div class="table-wrap"><table class="qt"><thead><tr><th>Версия</th><th>Дата выхода</th><th>Тип</th></tr></thead><tbody id="vBody"><tr><td colspan="3">Загрузка…</td></tr></tbody></table></div>
      <div class="filters">
        <input type="text" class="search" id="vQ" placeholder="Поиск…" />
        <div class="hint-text">Фильтр</div>
        <label class="chk"><input type="checkbox" data-t="release" checked> Релизы</label>
        <label class="chk"><input type="checkbox" data-t="snapshot"> Снапшоты</label>
        <label class="chk"><input type="checkbox" data-t="old_beta"> Бета</label>
        <label class="chk"><input type="checkbox" data-t="old_alpha"> Альфа</label>
        <button class="btn" id="vRefresh" style="margin-top:auto"><i class="ic ic-refresh"></i>Обновить</button>
      </div>
    </div>
    <div class="page-title" style="font-size:13px">Загрузчик модов</div>
    <div class="loader-box">
      <div class="table-wrap"><table class="qt"><thead><tr><th>Версия загрузчика</th><th>Статус</th></tr></thead><tbody id="lBody"><tr><td colspan="2"><small>Загрузчик не выбран</small></td></tr></tbody></table></div>
      <div class="filters">
        <label class="chk"><input type="radio" name="ld" value="vanilla" checked> Нет</label>
        <label class="chk"><input type="radio" name="ld" value="fabric"> Fabric</label>
        <label class="chk"><input type="radio" name="ld" value="quilt"> Quilt</label>
        <label class="chk"><input type="radio" name="ld" value="forge"> Forge</label>
        <label class="chk"><input type="radio" name="ld" value="neoforge"> NeoForge</label>
      </div>
    </div>`;
  let versions = [];
  const vBody = $('#vBody', page), lBody = $('#lBody', page);
  const update = () => {
    const lv = $('#lBody tr.sel', page)?.dataset.v || null;
    if (!st.version || (st.loader !== 'vanilla' && !lv)) return ready(null);
    setName(st.loader === 'vanilla' ? st.version : `${st.version} ${LOADER_NAME[st.loader]}`);
    ready(meta => api.call('inst:create', { name: meta.name, group: meta.group, iconPath: meta.iconPath, mcVersion: st.version, loader: st.loader, loaderVersion: st.loader === 'vanilla' ? null : lv }));
  };
  const typeName = { release: 'релиз', snapshot: 'снапшот', old_beta: 'бета', old_alpha: 'альфа' };
  const draw = () => {
    const q = $('#vQ', page).value.trim();
    const list = versions.filter(v => st.types[v.type] && (!q || v.id.includes(q)));
    vBody.innerHTML = list.map(v => `<tr data-v="${esc(v.id)}" class="${v.id === st.version ? 'sel' : ''}"><td>${esc(v.id)}</td><td>${new Date(v.date).toLocaleDateString('ru-RU')}</td><td>${typeName[v.type] || v.type}</td></tr>`).join('') || '<tr><td colspan="3"><small>Ничего не найдено</small></td></tr>';
    if (!st.version && list[0]) pick(list[0].id);
  };
  const loadLoaders = async () => {
    if (st.loader === 'vanilla') { lBody.innerHTML = '<tr><td colspan="2"><small>Загрузчик не выбран</small></td></tr>'; return update(); }
    if (!st.version) return;
    lBody.innerHTML = '<tr><td colspan="2"><small>Загрузка…</small></td></tr>'; update();
    try {
      const lv = await api.call('mc:loaderVersions', st.loader, st.version);
      const rec = lv.find(x => x.stable);
      lBody.innerHTML = lv.map(v => `<tr data-v="${esc(v.version)}" class="${v === rec ? 'sel' : ''}"><td>${esc(v.version)}</td><td>${v === rec ? 'рекомендуется' : v.stable ? '' : 'бета'}</td></tr>`).join('') || `<tr><td colspan="2"><small>${LOADER_NAME[st.loader]} не поддерживает ${esc(st.version)}</small></td></tr>`;
    } catch (e) { lBody.innerHTML = `<tr><td colspan="2"><small>Ошибка: ${esc(e.message)}</small></td></tr>`; }
    update();
  };
  const pick = id => { st.version = id; $$('tr', vBody).forEach(r => r.classList.toggle('sel', r.dataset.v === id)); loadLoaders(); update(); };
  vBody.onclick = e => { const r = e.target.closest('tr[data-v]'); if (r) pick(r.dataset.v); };
  lBody.onclick = e => { const r = e.target.closest('tr[data-v]'); if (!r) return; $$('tr', lBody).forEach(x => x.classList.toggle('sel', x === r)); update(); };
  $('#vQ', page).oninput = draw;
  $$('[data-t]', page).forEach(c => c.onchange = () => { st.types[c.dataset.t] = c.checked; draw(); });
  $$('[name=ld]', page).forEach(r => r.onchange = () => { st.loader = r.value; loadLoaders(); });
  const load = async () => {
    try { versions = await getVersions(); draw(); }
    catch (e) { vBody.innerHTML = `<tr><td colspan="3"><small>Нет связи с серверами Mojang: ${esc(e.message)}</small></td></tr>`; }
  };
  $('#vRefresh', page).onclick = () => { S.versions = null; load(); };
  load();
}

function pageCode(page, { setName, ready, initial }) {
  page.innerHTML = `
    <div class="page-title">Код от друга</div>
    <textarea id="codeIn" class="code-box" rows="4" placeholder="Вставь сюда код сборки, который начинается с OL1:"></textarea>
    <div id="codeInfo" class="code-info hint-text">Друг нажимает «Поделиться с другом» у своей сборки и присылает тебе код. Вставь его сюда, и лаунчер соберёт такую же сборку.</div>`;
  const box = $('#codeIn', page), info = $('#codeInfo', page);
  const check = async () => {
    const v = box.value.trim();
    if (!v) return ready(null);
    try {
      const d = await api.call('share:parse', v);
      info.innerHTML = `<div class="code-ok"><i class="ic ic-check"></i><div><b>${esc(d.name)}</b><br>Minecraft ${esc(d.mcVersion)} · ${LOADER_NAME[d.loader] || d.loader} · ${d.versions.length} модов и паков</div></div>`;
      setName(d.name);
      ready(meta => api.call('share:import', v, meta));
    } catch (e) { info.innerHTML = `<span class="code-bad">${esc(e.message)}</span>`; ready(null); }
  };
  box.oninput = check;
  if (initial) { box.value = initial; check(); }
}

function pageImport(page, { setName, ready }) {
  page.innerHTML = `
    <div class="page-title">Импорт из файла</div>
    <div class="form-grid"><span>Файл:</span><div class="row"><input type="text" id="impPath" class="grow" placeholder="путь к .mrpack или .zip" /><button class="btn" id="impBrowse">Обзор…</button></div></div>
    <div class="hint-text">Поддерживаются модпаки Modrinth (.mrpack) и CurseForge (.zip с manifest.json) на Fabric и Quilt.<br>Миры (.zip с level.dat) добавляются через «Изменить → Миры» или вкладку «Карты».</div>`;
  const upd = () => {
    const p = $('#impPath', page).value.trim();
    if (!p) return ready(null);
    setName(p.split(/[\\/]/).pop().replace(/\.(mrpack|zip)$/i, ''));
    ready(async meta => (await api.call('pack:install', { kind: 'file', path: p }, meta)).inst);
  };
  $('#impPath', page).oninput = upd;
  $('#impBrowse', page).onclick = async () => { const r = await api.call('dialog:pick', 'pack'); if (r) { $('#impPath', page).value = r.path; upd(); } };
}

function pagePackBrowser(page, provider, { setName, setIcon, ready }) {
  const isMr = provider === 'modrinth';
  const b = createBrowser({
    provider, type: 'modpack', classId: 4471,
    title: isMr ? 'Modrinth' : 'CurseForge', logo: isMr ? MR_LOGO : null,
    noKeyHtml: `<b>Для CurseForge нужен API-ключ.</b><br><br>Создай бесплатный ключ на <a href="https://console.curseforge.com/">console.curseforge.com</a> и вставь его в Настройки. Модпаки с Modrinth работают без ключа.`,
    onSelect: sel => {
      if (!sel) return ready(null);
      setName(sel.item.title); if (sel.item.icon_url) setIcon(sel.item.icon_url);
      if (!sel.versionId) return ready(null);
      const source = isMr ? { kind: 'modrinth', versionId: sel.versionId } : { kind: 'curseforge', modId: sel.item.id, fileId: +sel.versionId };
      ready(async meta => {
        const r = await api.call('pack:install', source, { ...meta, icon: meta.icon || sel.item.icon_url });
        if (r.blocked?.length) showBlocked(r.blocked);
        return r.inst;
      });
    },
  });
  page.appendChild(b.el);
  b.run();
}

function showBlocked(list) {
  const m = dialog({ title: 'Нужно скачать вручную', body: `<div class="hint-text">Авторы этих модов запретили скачивание через сторонние лаунчеры. Скачай их на сайте и положи в папку mods сборки:</div><div class="desc" style="max-height:300px">${list.map(b => `• ${esc(b.name)} — ${b.url ? `<a data-u="${esc(b.url)}">${esc(b.file)}</a>` : esc(b.file)}`).join('<br>')}</div>`, footer: `<span class="grow"></span><button class="btn ok" data-c>OK</button>` });
  $('[data-c]', m.root).onclick = m.close;
  m.root.addEventListener('click', e => { const a = e.target.closest('[data-u]'); if (a) api.call('open:url', a.dataset.u); });
}

// Редактор сборки
const EDITOR_PAGES = [
  ['version', 'Версия', 'box'], ['mods', 'Моды', 'puzzle'], ['resourcepacks', 'Ресурспаки', 'brush'],
  ['shaderpacks', 'Шейдеры', 'sun'], ['saves', 'Миры', 'map'], ['screenshots', 'Скриншоты', 'image'],
  ['console', 'Консоль', 'term'], ['settings', 'Настройки', 'gear'],
];
let consoleSink = null;

function openEditor(id, pageKey = 'version') {
  const inst = () => S.instances.find(x => x.id === id);
  const m = dialog({
    title: `${inst().name}`, wide: true,
    body: `<div class="editor"><nav>${EDITOR_PAGES.map(([k, n, ic]) => `<div class="source" data-p="${k}"><i class="ic ic-${ic}"></i>${n}</div>`).join('')}</nav><div class="pane"></div></div>`,
    footer: `<span class="grow"></span><button class="btn" data-c>Закрыть</button>`,
    onClose: () => { consoleSink = null; },
  });
  $('[data-c]', m.root).onclick = m.close;
  const pane = $('.pane', m.root);
  const show = async k => {
    pageKey = k; consoleSink = null;
    $$('.editor nav .source', m.root).forEach(b => b.classList.toggle('sel', b.dataset.p === k));
    pane.innerHTML = `<div class="pane-title">${EDITOR_PAGES.find(p => p[0] === k)[1]}</div>`;
    const tok = pane.dataset.tok = String(Math.random());
    const ctx = { pane, tok, refresh: () => show(pageKey), alive: () => pane.dataset.tok === tok && document.body.contains(pane), dlg: m };
    if (k === 'version') return paneVersion(ctx, inst());
    if (k === 'console') return paneConsole(ctx, id);
    if (k === 'settings') return paneInstSettings(ctx, inst());
    if (k === 'screenshots') return paneShots(ctx, inst());
    return paneFiles(ctx, inst(), k);
  };
  $$('.editor nav .source', m.root).forEach(b => b.onclick = () => show(b.dataset.p));
  show(pageKey);
}

async function paneVersion({ pane, alive, dlg }, i) {
  pane.insertAdjacentHTML('beforeend', `
    <div class="table-wrap" style="flex:none"><table class="qt"><thead><tr><th>Компонент</th><th>Версия</th></tr></thead><tbody>
      <tr><td>Minecraft</td><td>${esc(i.mcVersion)}</td></tr>
      ${i.loader !== 'vanilla' ? `<tr><td>${LOADER_NAME[i.loader]} Loader</td><td>${esc(i.loaderVersion || 'последняя')}</td></tr>` : ''}
    </tbody></table></div>
    <div class="groupbox" style="margin-top:12px"><span class="gb-title">Изменить</span><div class="form-grid" style="margin-top:4px">
      <span>Название:</span><input type="text" id="eName" value="${esc(i.name)}" />
      <span>Minecraft:</span><select id="eMc"><option>${esc(i.mcVersion)}</option></select>
      <span>Загрузчик:</span><select id="eL">${Object.entries(LOADER_NAME).map(([k, v]) => `<option value="${k}" ${k === i.loader ? 'selected' : ''}>${v}</option>`).join('')}</select>
      <span>Версия загрузчика:</span><select id="eLV"></select>
    </div></div>
    <div class="hint-text">После смены версии Minecraft проверь моды: старые версии модов могут не запуститься.</div>
    <div><button class="btn ok" id="eSave"><i class="ic ic-check"></i>Применить</button></div>`);
  const mcSel = $('#eMc', pane), lSel = $('#eL', pane), lvSel = $('#eLV', pane);
  const fillLV = async () => {
    if (lSel.value === 'vanilla') { lvSel.innerHTML = '<option value="">Нет</option>'; lvSel.disabled = true; return; }
    lvSel.disabled = false; lvSel.innerHTML = '<option>Загрузка…</option>';
    try {
      const lv = await api.call('mc:loaderVersions', lSel.value, mcSel.value);
      lvSel.innerHTML = lv.map(v => `<option value="${esc(v.version)}">${esc(v.version)}${v.stable ? '' : ' (бета)'}</option>`).join('') || '<option value="">нет версий</option>';
      if (lSel.value === i.loader && i.loaderVersion && lv.some(v => v.version === i.loaderVersion)) lvSel.value = i.loaderVersion;
      else { const r = lv.find(v => v.stable); if (r) lvSel.value = r.version; }
    } catch (e) { lvSel.innerHTML = `<option value="">${esc(e.message)}</option>`; }
  };
  try {
    const vs = await getVersions();
    if (!alive()) return;
    mcSel.innerHTML = vs.filter(v => v.type === 'release' || v.id === i.mcVersion).map(v => `<option ${v.id === i.mcVersion ? 'selected' : ''}>${esc(v.id)}</option>`).join('');
  } catch { /* офлайн */ }
  if (!alive()) return;
  mcSel.onchange = fillLV; lSel.onchange = fillLV; fillLV();
  $('#eSave', pane).onclick = async () => {
    if (lSel.value !== 'vanilla' && !lvSel.value) return toast('Нет версии загрузчика для этого Minecraft', true);
    const name = $('#eName', pane).value.trim() || i.name;
    await safe(() => api.call('inst:update', i.id, { name, mcVersion: mcSel.value, loader: lSel.value, loaderVersion: lSel.value === 'vanilla' ? null : lvSel.value }), 'Сохранено');
    await loadInstances(); dlg.setTitle(name);
  };
}

const FILE_PAGES = {
  mods: { find: 'Скачать моды', type: 'mod', add: 'Добавить файл', toggle: true },
  resourcepacks: { find: 'Скачать ресурспаки', type: 'resourcepack', add: 'Добавить файл', toggle: true },
  shaderpacks: { find: 'Скачать шейдеры', type: 'shader', add: 'Добавить файл', toggle: true },
  saves: { find: 'Скачать карты', type: 'maps', add: 'Импорт .zip', toggle: false },
};

async function paneFiles({ pane, alive, refresh }, i, folder) {
  const cfg = FILE_PAGES[folder];
  pane.insertAdjacentHTML('beforeend', `
    <input class="search" id="fQ" placeholder="Фильтр…" />
    <div class="files">
      <div class="table-wrap"><table class="qt"><thead><tr>${cfg.toggle ? '<th></th>' : ''}<th></th><th>Название</th><th>Версия</th><th>Изменён</th></tr></thead><tbody id="fBody"><tr><td colspan="5"><small>Загрузка…</small></td></tr></tbody></table></div>
      <div class="actions">
        <button class="btn accent" data-a="find"><i class="ic ic-download"></i>${cfg.find}</button>
        <button class="btn" data-a="add"><i class="ic ic-plus"></i>${cfg.add}</button>
        ${cfg.toggle ? `<button class="btn" data-a="on"><i class="ic ic-check"></i>Включить</button><button class="btn" data-a="off"><i class="ic ic-x"></i>Выключить</button>` : ''}
        <button class="btn danger" data-a="del"><i class="ic ic-trash"></i>Удалить</button>
        <div style="height:8px"></div>
        <button class="btn" data-a="open"><i class="ic ic-folder"></i>Открыть папку</button>
        <button class="btn" data-a="reload"><i class="ic ic-refresh"></i>Обновить список</button>
      </div>
    </div>`);
  const files = await api.call('inst:files', i.id, folder);
  if (!alive()) return;
  const sel = new Set();
  const body = $('#fBody', pane);
  const nice = f => f.title || f.name.replace(/\.disabled$/, '').replace(/\.(jar|zip)$/, '');
  const draw = () => {
    const q = $('#fQ', pane).value.toLowerCase();
    const list = files.filter(f => (nice(f) + f.name).toLowerCase().includes(q));
    body.innerHTML = list.length ? list.map(f => `
      <tr data-n="${esc(f.name)}" class="${f.enabled ? '' : 'off'} ${sel.has(f.name) ? 'sel' : ''}" title="${esc(f.name)}">
        ${cfg.toggle ? `<td class="chkc"><input type="checkbox" data-tog ${f.enabled ? 'checked' : ''}></td>` : ''}
        <td class="ico"><img data-icon="${esc(f.icon || '')}" data-name="${esc(nice(f))}" alt=""></td>
        <td class="nm">${esc(nice(f))}<br><small>${esc(f.name)}</small></td>
        <td>${esc(f.version || (f.dir ? '' : fmtSize(f.size)))}</td>
        <td><small>${fmtDate(f.mtime)}</small></td>
      </tr>`).join('') : `<tr><td colspan="5"><div class="empty" style="padding:30px">Здесь пусто. Нажми «${cfg.find}».</div></td></tr>`;
    $$('img[data-name]', body).forEach(img => { imgFallback(img, img.dataset.name); img.src = iconSrc(img.dataset.icon, img.dataset.name); });
  };
  draw();
  $('#fQ', pane).oninput = draw;
  body.onclick = async e => {
    const tr = e.target.closest('tr[data-n]'); if (!tr) return;
    const name = tr.dataset.n;
    if (e.target.matches('[data-tog]')) { await safe(() => api.call('inst:toggleFile', i.id, folder, name)); return refresh(); }
    if (!e.ctrlKey && !e.metaKey) sel.clear();
    sel.has(name) ? sel.delete(name) : sel.add(name);
    $$('tr[data-n]', body).forEach(r => r.classList.toggle('sel', sel.has(r.dataset.n)));
  };
  $('.actions', pane).onclick = async e => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
    const chosen = [...sel];
    if (a === 'find') return openDownloader(i, cfg.type, refresh);
    if (a === 'add') { const r = await safe(() => api.call('inst:addLocal', i.id, folder)); if (r?.length) { toast('Добавлено: ' + r.join(', ')); refresh(); } }
    if (a === 'open') api.call('inst:open', i.id, folder);
    if (a === 'reload') refresh();
    if (!chosen.length && ['on', 'off', 'del'].includes(a)) return toast('Выдели строки в таблице (с Ctrl можно несколько)', true);
    if (a === 'on' || a === 'off') {
      for (const n of chosen) if ((a === 'on') === n.endsWith('.disabled')) await api.call('inst:toggleFile', i.id, folder, n);
      refresh();
    }
    if (a === 'del' && await confirmBox(`Удалить ${chosen.length === 1 ? chosen[0] : chosen.length + ' файла(ов)'}?`)) {
      for (const n of chosen) await api.call('inst:removeFile', i.id, folder, n);
      refresh();
    }
  };
}

async function paneShots({ pane, alive }, i) {
  pane.insertAdjacentHTML('beforeend', `<div class="row"><span class="grow hint-text">Двойной клик открывает папку</span><button class="btn" id="sOpen"><i class="ic ic-folder"></i>Открыть папку</button></div><div class="table-wrap"><div class="shots" id="shots"></div></div>`);
  $('#sOpen', pane).onclick = () => api.call('inst:open', i.id, 'screenshots');
  const files = await api.call('inst:files', i.id, 'screenshots');
  if (!alive()) return;
  $('#shots', pane).innerHTML = files.filter(f => f.icon).reverse().map(f => `<img src="${esc(f.icon)}" title="${esc(f.name)}">`).join('') || '<div class="empty">Скриншотов пока нет. В игре они делаются на F2.</div>';
  $('#shots', pane).ondblclick = () => api.call('inst:open', i.id, 'screenshots');
}

// Окно загрузки модов поверх редактора
function openDownloader(i, type, onDone) {
  if (type === 'mod' && i.loader === 'vanilla') return toast('Это ванильная сборка. Для модов смени загрузчик на Fabric или Quilt во вкладке «Версия».', true);
  const titles = { mod: 'Скачать моды', resourcepack: 'Скачать ресурспаки', shader: 'Скачать шейдеры', maps: 'Скачать карты' };
  const m = dialog({ title: `${titles[type]} · ${i.name}`, wide: true, footer: `<span class="grow"></span><button class="btn" data-c>Закрыть</button>`, onClose: onDone });
  $('[data-c]', m.root).onclick = m.close;
  const compat = el(`<label class="chk"><input type="checkbox" checked> только для ${esc(i.mcVersion)}${type === 'mod' ? ' ' + LOADER_NAME[i.loader] : ''}</label>`);
  const b = type === 'maps'
    ? createBrowser({ provider: 'curseforge', classId: 17, title: 'Карты · CurseForge', actionLabel: 'Скачать', filter: () => ({ gameVersion: $('input', compat).checked ? i.mcVersion : '' }), bottomExtra: compat, noKeyHtml: noKeyHtml(), onAction: sel => installMap(i, sel) })
    : createBrowser({
      provider: 'modrinth', type, title: 'Modrinth', logo: MR_LOGO, actionLabel: 'Скачать', bottomExtra: compat,
      filter: () => $('input', compat).checked ? { gameVersion: i.mcVersion, loader: type === 'mod' ? i.loader : undefined } : {},
      onAction: sel => installProject(i, sel),
    });
  $('input', compat).onchange = () => b.run();
  m.body.appendChild(b.el);
  b.run();
}

async function installProject(i, sel) {
  try {
    const added = await api.call('mr:install', i.id, sel.item.id, sel.item.project_type, sel.versionId);
    toast(`Установлено в «${i.name}»: ${added.join(', ')}`);
  } catch (e) { toast(e.message, true); throw e; }
}
async function installMap(i, sel) {
  try {
    const file = sel.version?.file;
    const w = await api.call('cf:installMap', i.id, { ...sel.item, files: file ? [file] : sel.item.files });
    toast(`Мир «${w.join(', ')}» добавлен в «${i.name}»`);
  } catch (e) { toast(e.message, true); throw e; }
}

function paneConsole({ pane }, id) {
  pane.insertAdjacentHTML('beforeend', `<div class="console" id="con"></div><div class="row"><span class="grow"></span><button class="btn" id="cCopy"><i class="ic ic-copy"></i>Копировать</button><button class="btn" id="cClear">Очистить</button></div>`);
  const con = $('#con', pane);
  con.innerHTML = (S.logs[id] || []).map(fmtLog).join('') || '<span style="color:#777">Здесь появится вывод игры после запуска.</span>';
  con.scrollTop = con.scrollHeight;
  $('#cClear', pane).onclick = () => { S.logs[id] = []; con.innerHTML = ''; };
  $('#cCopy', pane).onclick = () => { navigator.clipboard.writeText((S.logs[id] || []).join('\n')); toast('Лог скопирован'); };
  consoleSink = { id, con };
}
const fmtLog = l => `<div class="${/ERROR|Exception|FATAL|ОШИБКА/.test(l) ? 'err' : /WARN/.test(l) ? 'warn' : ''}">${esc(l)}</div>`;

function paneInstSettings({ pane }, i) {
  pane.insertAdjacentHTML('beforeend', `
    <div class="hint-text">Пустые поля берутся из общих настроек.</div>
    <div class="groupbox" style="margin-top:10px"><span class="gb-title">Память</span><div class="form-grid" style="margin-top:4px">
      <span>Мин. память (МБ):</span><input type="number" id="iMin" value="${i.ramMin || ''}" placeholder="${S.settings.ramMin || 'авто'}" />
      <span>Макс. память (МБ):</span><input type="number" id="iMax" value="${i.ramMax || ''}" placeholder="${S.settings.ramMax || 'авто'}" />
    </div></div>
    <div class="groupbox" style="margin-top:10px"><span class="gb-title">Java</span><div class="form-grid" style="margin-top:4px">
      <span>Путь к Java:</span><input type="text" id="iJava" value="${esc(i.javaPath || '')}" placeholder="как в общих настройках" />
      <span>Аргументы JVM:</span><input type="text" id="iArgs" value="${esc(i.jvmArgs || '')}" placeholder="как в общих настройках" />
    </div></div>
    <div><button class="btn ok" id="iSave"><i class="ic ic-check"></i>Применить</button></div>`);
  $('#iSave', pane).onclick = async () => {
    await safe(() => api.call('inst:update', i.id, { ramMin: +$('#iMin', pane).value || null, ramMax: +$('#iMax', pane).value || null, javaPath: $('#iJava', pane).value.trim(), jvmArgs: $('#iArgs', pane).value.trim() }), 'Сохранено');
    loadInstances();
  };
}

// Запуск
async function launchInst(id) {
  const i = S.instances.find(x => x.id === id);
  if (!i || i.running) return;
  S.logs[id] = [];
  setStatus(`Запуск «${i.name}»…`);
  try { await api.call('inst:launch', id); }
  catch (e) { toast('Ошибка запуска: ' + e.message, true); setStatus('Ошибка запуска'); progress(null); pushLog(id, 'ОШИБКА: ' + e.message); }
}
function setStatus(t) { $('#statusText').textContent = t; }
function progress(p) {
  const box = $('#progress');
  if (!p) { box.classList.remove('on'); return; }
  box.classList.add('on');
  $('.bar', box).style.width = (p.total ? Math.min(100, (p.current / p.total) * 100) : 0) + '%';
  $('span', box).textContent = `${p.task}  ${p.current}/${p.total}`;
}
// лог копится и выводится раз в кадр, чтобы болтливые модпаки не тормозили окно
const logQueue = new Map();
let logFlushQueued = false;
function pushLog(id, line) {
  const lines = String(line).split(/\r?\n/).filter(l => l.trim());
  if (!lines.length) return;
  const arr = (S.logs[id] ||= []);
  arr.push(...lines);
  if (arr.length > 4000) arr.splice(0, arr.length - 4000);
  if (consoleSink?.id !== id) return;
  (logQueue.get(id) || logQueue.set(id, []).get(id)).push(...lines);
  if (!logFlushQueued) { logFlushQueued = true; requestAnimationFrame(flushLogs); }
}
function flushLogs() {
  logFlushQueued = false;
  const sink = consoleSink;
  if (sink && document.body.contains(sink.con)) {
    const lines = logQueue.get(sink.id) || [];
    const c = sink.con, atBottom = c.scrollTop + c.clientHeight >= c.scrollHeight - 30;
    c.insertAdjacentHTML('beforeend', lines.slice(-1500).map(fmtLog).join(''));
    while (c.childElementCount > 4000) c.firstElementChild.remove();
    if (atBottom) c.scrollTop = c.scrollHeight;
  }
  logQueue.clear();
}

// Доктор: при вылете показывает консоль и помощника, который объясняет и чинит
async function openDoctor(name, id, data) {
  const m = dialog({
    title: `${name}: игра вылетела`, wide: true,
    body: `<div class="doc">
      <div class="doc-ai">
        <div class="doc-head"><div class="mascot sm" data-state="think" id="docMascot"><img src="mascot.png" alt=""></div><div><b>Помощник разбирается</b><div class="hint-text" id="docSub">${esc(data.reason || 'Игра закрылась с ошибкой')} · код ${esc(String(data.code))}</div></div></div>
        <div class="doc-list" id="docList"><div class="typing"><i></i><i></i><i></i></div><div class="hint-text">Читаю отчёт о краше и лог игры…</div></div>
        <div class="doc-foot">
          <label class="chk"><input type="checkbox" id="docAuto" ${S.settings.autoFix ? 'checked' : ''}> Исправлять сам при вылетах</label>
          <div class="row"><button class="btn accent grow" id="docFix" disabled><i class="ic ic-bolt"></i>Исправить</button><button class="btn ok grow" id="docRun"><i class="ic ic-play"></i>Запустить снова</button></div>
        </div>
      </div>
      <div class="doc-con"><div class="doc-con-h"><span>Консоль</span><span class="grow"></span><button class="btn ghost" id="docErr">К ошибке</button><button class="btn ghost" id="docCopy"><i class="ic ic-copy"></i>Копировать</button>${data.crash?.file ? '<button class="btn ghost" id="docRep"><i class="ic ic-folder"></i>Отчёт</button>' : ''}</div><div class="console" id="docCon"></div></div>
    </div>` });
  m.body.style.padding = '0';
  const con = $('#docCon', m.root);
  const lines = (S.logs[id] || []).slice(-1500);
  con.innerHTML = lines.map(fmtLog).join('') || '<span style="color:#777">Лог пуст</span>';
  const firstErr = () => con.querySelector('.err');
  const toErr = () => { const e = firstErr(); if (e) { e.scrollIntoView({ block: 'center' }); e.classList.add('flash'); } else con.scrollTop = con.scrollHeight; };
  setTimeout(toErr, 50);
  $('#docErr', m.root).onclick = toErr;
  $('#docCopy', m.root).onclick = () => { api.call('clipboard:write', lines.join('\n')); toast('Лог скопирован'); };
  if ($('#docRep', m.root)) $('#docRep', m.root).onclick = () => api.call('open:file', data.crash.file);
  $('#docRun', m.root).onclick = () => { m.close(); launchInst(id); };
  $('#docAuto', m.root).onchange = async e => { S.settings = await api.call('settings:set', { autoFix: e.target.checked }); };

  const list = $('#docList', m.root), fixBtn = $('#docFix', m.root), mascot = $('#docMascot', m.root);
  let res;
  try { res = await api.call('doctor:diagnose', id, lines.join('\n')); }
  catch (e) { list.innerHTML = `<div class="code-bad">Не получилось разобрать: ${esc(e.message)}</div>`; mascot.dataset.state = 'idle'; return; }
  mascot.dataset.state = 'idle';
  $('.doc-head b', m.root).textContent = res.problems.some(p => p.actions.length) ? 'Нашёл, в чём дело' : 'Вот что удалось понять';
  const describe = a => ({ install: `поставить ${a.id}`, update: `обновить ${a.id}`, disable: `выключить ${a.id}`, 'disable-file': `выключить ${a.file}`, ram: `память ${a.mb} МБ`, 'java-auto': 'Java автоматически' })[a.type] || a.type;
  list.innerHTML = res.problems.map((p, i) => `
    <label class="doc-p ${p.actions.length ? '' : 'info'}" style="animation-delay:${i * 60}ms">
      ${p.actions.length ? `<input type="checkbox" data-i="${i}" checked>` : '<i class="ic ic-help"></i>'}
      <div><b>${esc(p.title)}</b>${p.ai ? ' <em class="ai-tag">Claude</em>' : ''}<div class="hint-text">${esc(p.detail)}</div>
      ${p.actions.length ? `<div class="doc-acts">${p.actions.map(a => `<span>${esc(describe(a))}</span>`).join('')}</div>` : ''}
      ${p.link ? `<a class="doc-link" data-u="${esc(p.link)}">Скачать драйвер</a>` : ''}</div>
    </label>`).join('') + (res.engine === 'rules' && !S.settings.claudeKey ? '<div class="hint-text doc-tip">С ключом Claude в настройках помощник разбирает и редкие ошибки.</div>' : '');
  list.querySelectorAll('[data-u]').forEach(a => a.onclick = e => { e.preventDefault(); api.call('open:url', a.dataset.u); });
  const chosen = () => [...list.querySelectorAll('input[data-i]:checked')].flatMap(c => res.problems[+c.dataset.i].actions);
  const sync = () => { fixBtn.disabled = !chosen().length; };
  list.onchange = sync; sync();

  const apply = async () => {
    const actions = chosen(); if (!actions.length) return;
    fixBtn.disabled = true; fixBtn.innerHTML = '<span class="spin"></span>Исправляю…'; mascot.dataset.state = 'think';
    try {
      const r = await api.call('doctor:fix', id, actions);
      mascot.dataset.state = r.done.length ? 'happy' : 'idle';
      list.insertAdjacentHTML('beforeend', `<div class="doc-done"><b>${r.done.length ? 'Готово:' : 'Ничего не изменилось'}</b>${r.done.map(t => `<div><i class="ic ic-check"></i>${esc(t)}</div>`).join('')}${r.failed.map(t => `<div class="code-bad">✕ ${esc(t)}</div>`).join('')}${r.undo.length ? '<button class="link" id="docUndo">Отменить изменения</button>' : ''}</div>`);
      list.scrollTop = list.scrollHeight;
      fixBtn.innerHTML = '<i class="ic ic-check"></i>Исправлено';
      $('#docRun', m.root).classList.add('pulse-btn');
      const u = $('#docUndo', m.root);
      if (u) u.onclick = async () => { await api.call('doctor:fix', id, r.undo); u.replaceWith(Object.assign(document.createElement('span'), { className: 'hint-text', textContent: 'Изменения отменены' })); };
      loadInstances();
    } catch (e) { toast(e.message, true); fixBtn.disabled = false; fixBtn.innerHTML = '<i class="ic ic-bolt"></i>Исправить'; mascot.dataset.state = 'idle'; }
  };
  fixBtn.onclick = apply;
  if (S.settings.autoFix && chosen().length) apply();
}

function showCrash(name, id, data) {
  const c = data.crash || {};
  const rows = [
    c.description && ['Что делала игра', c.description],
    c.cause && ['Причина', c.cause],
    !c.cause && c.error && ['Ошибка', c.error],
    c.frame && ['Где упала Java', c.frame],
    c.mods && ['Подозрительные моды', c.mods],
  ].filter(Boolean);
  const m = dialog({
    title: `${name}: игра вылетела`,
    body: `<div class="crash-head"><div class="crash-badge"><i class="ic ic-x"></i></div><div><b>${esc(data.reason || 'Игра закрылась с ошибкой')}</b><div class="hint-text">Код выхода ${esc(String(data.code))}</div></div></div>
      ${rows.length ? `<div class="crash-rows">${rows.map(([k, v]) => `<div><span>${esc(k)}</span><code>${esc(v)}</code></div>`).join('')}</div>` : '<div class="hint-text">Отчёт о краше не найден. Подробности в консоли сборки.</div>'}
      ${c.mods ? '<div class="hint-text">Попробуй выключить или обновить эти моды во вкладке «Моды».</div>' : ''}`,
    footer: `${c.file ? '<button class="btn" data-f><i class="ic ic-folder"></i>Открыть отчёт</button>' : ''}<button class="btn" data-con><i class="ic ic-term"></i>Консоль</button><span class="grow"></span>${c.mods ? '<button class="btn" data-mods><i class="ic ic-puzzle"></i>Моды</button>' : ''}<button class="btn ok" data-c>OK</button>`,
  });
  $('[data-c]', m.root).onclick = m.close;
  $('[data-con]', m.root).onclick = () => { m.close(); openEditor(id, 'console'); };
  if ($('[data-f]', m.root)) $('[data-f]', m.root).onclick = () => api.call('open:file', c.file);
  if ($('[data-mods]', m.root)) $('[data-mods]', m.root).onclick = () => { m.close(); openEditor(id, 'mods'); };
}
api.on('launch:event', ({ id, kind, data }) => {
  const name = S.instances.find(x => x.id === id)?.name || id;
  if (kind === 'status') setStatus(`${name}: ${data}`);
  if (kind === 'progress') progress(data);
  if (kind === 'log') pushLog(id, data);
  if (kind === 'started') { progress(null); setStatus(`${name}: игра запущена`); loadInstances().then(resetQbButton); }
  if (kind === 'closed') {
    const code = data && typeof data === 'object' ? data.code : data;
    setStatus(`${name}: игра закрыта`);
    if (code) openDoctor(name, id, typeof data === 'object' ? data : { code });
    loadInstances().then(resetQbButton);
  }
});
api.on('pack:progress', p => progress(p));

/* ---------- Автообновление ---------- */
function updateBanner(html) {
  let b = $('#updBanner');
  if (!html) { b && b.remove(); return; }
  if (!b) { b = el('<div id="updBanner" class="upd-banner"></div>'); document.body.appendChild(b); }
  b.innerHTML = html;
  return b;
}
api.on('update:progress', p => {
  const mb = n => (n / 1048576).toFixed(1);
  const pct = p.total ? Math.round(p.got / p.total * 100) : 0;
  updateBanner(`<i class="ic ic-download"></i><span>Скачиваю обновление… ${mb(p.got)}${p.total ? ' из ' + mb(p.total) : ''} МБ</span><div class="upd-bar"><div style="width:${pct}%"></div></div>`);
});
api.on('update:state', st => {
  if (st.status === 'checking') setStatus('Проверяю обновления…');
  if (st.status === 'latest') { setStatus(`Установлена последняя версия ${st.version}`); toast(`У тебя последняя версия (${st.version})`); }
  if (st.status === 'dev') toast('Обновления работают только в установленной версии.');
  if (st.status === 'error') { updateBanner(null); toast('Не удалось проверить обновления: ' + st.error, true); }
  if (st.status === 'ready') {
    const b = updateBanner(`<i class="ic ic-check"></i><span>Версия ${esc(st.version)} готова</span><button class="btn accent" data-upd>Перезапустить</button><button class="btn" data-later>Позже</button>`);
    $('[data-upd]', b).onclick = async () => {
      const ok = await api.call('update:install');
      if (!ok) toast('Сначала закрой игру, потом перезапусти лаунчер.', true);
    };
    $('[data-later]', b).onclick = () => { updateBanner(null); toast('Обновление применится при следующем запуске.'); };
  }
});

// Вкладки каталога
let currentTab = 'instances';
const catalogCache = {};
const targetSelects = new Set();

function targetPicker(onChange) {
  const wrap = el(`<label class="lbl"><span>Ставить в:</span><select></select></label>`);
  const sel = $('select', wrap);
  targetSelects.add(sel);
  fillTarget(sel);
  sel.onchange = () => { S.target = sel.value; targetSelects.forEach(s => s !== sel && (s.value = sel.value)); onChange && onChange(); };
  return wrap;
}
function fillTarget(sel) {
  const cur = S.target && S.instances.some(i => i.id === S.target) ? S.target : S.selected;
  sel.innerHTML = S.instances.length ? S.instances.map(i => `<option value="${esc(i.id)}" ${i.id === cur ? 'selected' : ''}>${esc(i.name)} (${esc(i.mcVersion)} ${LOADER_NAME[i.loader]})</option>`).join('') : '<option value="">нет сборок</option>';
  S.target = sel.value || null;
}
function refreshTargets() { targetSelects.forEach(fillTarget); }
const targetInst = () => S.instances.find(i => i.id === S.target);

function switchTab(tab) {
  currentTab = tab;
  $$('#tabs .tool').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  $$('.view').forEach(v => v.classList.remove('active'));
  if (tab === 'instances') return $('#view-instances').classList.add('active');
  if (tab === 'maps') { $('#view-maps').classList.add('active'); return showMaps(); }
  if (tab === 'top') { $('#view-top').classList.add('active'); return showTop(); }
  if (tab === 'ai') { $('#view-ai').classList.add('active'); return showAi(); }
  $('#view-catalog').classList.add('active');
  if (!marqueeLoaded) loadMarquee();
  const page = $('#catalogPage');
  [...page.children].forEach(c => c.style.display = 'none');
  if (!catalogCache[tab]) {
    const names = { mod: 'Моды', modpack: 'Модпаки', resourcepack: 'Ресурспаки', shader: 'Шейдеры' };
    let b;
    if (tab === 'modpack') {
      b = createBrowser({ provider: 'modrinth', type: 'modpack', title: names[tab], logo: MR_LOGO, actionLabel: 'Установить',
        onAction: async sel => {
          try {
            const r = await api.call('pack:install', { kind: 'modrinth', versionId: sel.versionId }, { name: sel.item.title, icon: sel.item.icon_url });
            progress(null); if (r.blocked?.length) showBlocked(r.blocked);
            S.selected = r.inst.id; await loadInstances(); toast(`Модпак «${sel.item.title}» установлен`);
          } catch (e) { progress(null); toast(e.message, true); throw e; }
        } });
    } else {
      const compat = el(`<label class="chk"><input type="checkbox" checked> только совместимые</label>`);
      const extra = el('<span style="display:flex;gap:10px;align-items:center"></span>');
      extra.append(targetPicker(() => b.run()), compat);
      b = createBrowser({ provider: 'modrinth', type: tab, title: names[tab], logo: MR_LOGO, actionLabel: 'Скачать', bottomExtra: extra,
        filter: () => { const t = targetInst(); return $('input', compat).checked && t ? { gameVersion: t.mcVersion, loader: tab === 'mod' && t.loader !== 'vanilla' ? t.loader : undefined } : {}; },
        onAction: sel => {
          const t = targetInst();
          if (!t) { toast('Сначала создай сборку', true); return Promise.reject(); }
          if (tab === 'mod' && t.loader === 'vanilla') { toast(`В «${t.name}» нет загрузчика модов. Выбери сборку на Fabric или Quilt.`, true); return Promise.reject(); }
          return installProject(t, sel);
        } });
      $('input', compat).onchange = () => b.run();
    }
    catalogCache[tab] = b; page.appendChild(b.el); b.run();
  }
  catalogCache[tab].el.style.display = '';
}

let mapsBrowser = null;
function noKeyHtml() {
  return `<b>Для карт нужен ключ CurseForge API.</b><br><br>
    1. Открой <a href="https://console.curseforge.com/">console.curseforge.com</a> и создай ключ.<br>
    2. Вставь его в <b>Настройки → CurseForge → Ключ API</b>.<br><br>
    А пока можно поставить любую скачанную карту кнопкой «Импорт .zip» внизу: лаунчер сам найдёт мир в архиве.`;
}
function showMaps(force) {
  const page = $('#mapsPage');
  if (mapsBrowser && !force) return;
  page.innerHTML = '';
  const extra = el('<span style="display:flex;gap:10px;align-items:center"></span>');
  const imp = el(`<button class="btn"><i class="ic ic-upload"></i>Импорт .zip</button>`);
  extra.append(targetPicker(() => mapsBrowser.run()), imp);
  imp.onclick = async () => {
    const t = targetInst(); if (!t) return toast('Сначала создай сборку', true);
    const r = await safe(() => api.call('inst:addLocal', t.id, 'saves'));
    if (r?.length) toast(`Мир «${r.join(', ')}» добавлен в «${t.name}»`);
  };
  mapsBrowser = createBrowser({
    provider: 'curseforge', classId: 17, title: 'Карты', actionLabel: 'Скачать', bottomExtra: extra, noKeyHtml: noKeyHtml(),
    onAction: sel => { const t = targetInst(); if (!t) { toast('Сначала создай сборку', true); return Promise.reject(); } return installMap(t, sel); },
  });
  mapsBrowser.el.style.padding = '0';
  page.appendChild(mapsBrowser.el);
  mapsBrowser.el.addEventListener('click', e => { const a = e.target.closest('a'); if (a && a.closest('.desc')) { e.preventDefault(); } });
  mapsBrowser.run();
}

// Топ модпаков
const TOP = { sort: 'downloads', version: '', offset: 0, total: 0, items: [], loaded: false, req: 0, hero: 0, heroTimer: null };
const PACK_LOADERS = ['fabric', 'quilt', 'forge', 'neoforge'];

async function showTop() {
  if (TOP.loaded) return;
  TOP.loaded = true;
  // версии для фильтра: «все», последняя и самые популярные для модов
  const chips = ['', '1.21.1', '1.20.1', '1.19.2', '1.18.2'];
  try { const latest = (await getVersions()).find(v => v.type === 'release'); if (latest && !chips.includes(latest.id)) chips.splice(1, 0, latest.id); } catch {}
  $('#topVers').innerHTML = chips.map(v => `<button data-v="${esc(v)}" class="${v === TOP.version ? 'on' : ''}">${v || 'Все версии'}</button>`).join('');
  $('#topVers').onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; TOP.version = b.dataset.v; $$('#topVers button').forEach(x => x.classList.toggle('on', x === b)); loadTop(true); };
  $('#topSort').onclick = e => { const b = e.target.closest('[data-s]'); if (!b) return; TOP.sort = b.dataset.s; $$('#topSort button').forEach(x => x.classList.toggle('on', x === b)); loadTop(true); };
  $('#topQ').oninput = debounce(() => loadTop(true), 400);
  $('#topMore').onclick = () => loadTop(false);
  loadHero();
  loadTop(true);
}

function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
const packBanner = h => h.featured_gallery || (h.gallery || [])[0] || null;

async function loadHero() {
  const box = $('#topHero');
  box.innerHTML = '<div class="hero-skel"></div>';
  try {
    const r = await api.call('mr:search', { type: 'modpack', sort: 'follows', limit: 12, loaders: PACK_LOADERS });
    const list = r.hits.filter(packBanner).slice(0, 6);
    if (!list.length) { box.remove(); return; }
    box.innerHTML = `<div class="hero-track">${list.map((h, i) => `
      <div class="hero-slide ${i ? '' : 'on'}" style="--acc:${typeof h.color === 'number' ? '#' + h.color.toString(16).padStart(6, '0') : '#1b2631'}">
        <img class="hero-bg" src="${esc(remoteImg(packBanner(h)))}" alt="">
        <div class="hero-shade"></div>
        <div class="hero-body">
          <div class="hero-rank"><i class="ic ic-star"></i>Выбор игроков · #${i + 1}</div>
          <div class="hero-title"><img src="${esc(iconSrc(h.icon_url, h.title))}" alt=""><h1>${esc(h.title)}</h1></div>
          <p>${esc(h.description)}</p>
          <div class="hero-meta"><span><i class="ic ic-download"></i>${fmtNumTop(h.downloads)}</span><span><i class="ic ic-heart"></i>${fmtNumTop(h.follows)}</span><span>${esc((h.versions || []).slice(-1)[0] || '')}</span>${(h.display_categories || []).filter(c => LOADER_TAGS[c]).map(c => `<em class="lt ${c}">${LOADER_TAGS[c]}</em>`).join('')}</div>
          <div class="hero-btns"><button class="btn accent big-btn" data-inst="${i}"><i class="ic ic-download"></i>Установить</button><button class="btn glass" data-more="${i}">Подробнее</button></div>
        </div>
      </div>`).join('')}</div>
      <button class="hero-nav l"><i class="ic ic-chevl"></i></button><button class="hero-nav r"><i class="ic ic-chevr"></i></button>
      <div class="hero-dots">${list.map((_, i) => `<button data-d="${i}" class="${i ? '' : 'on'}"></button>`).join('')}</div>`;
    const go = i => {
      TOP.hero = (i + list.length) % list.length;
      $$('.hero-slide', box).forEach((s, k) => s.classList.toggle('on', k === TOP.hero));
      $$('.hero-dots button', box).forEach((s, k) => s.classList.toggle('on', k === TOP.hero));
    };
    const auto = () => { clearInterval(TOP.heroTimer); TOP.heroTimer = setInterval(() => { if ($('#view-top').classList.contains('active') && !box.matches(':hover')) go(TOP.hero + 1); }, 7000); };
    box.onclick = e => {
      const t = e.target.closest('button'); if (!t) return;
      if (t.dataset.d) go(+t.dataset.d);
      else if (t.classList.contains('l')) go(TOP.hero - 1);
      else if (t.classList.contains('r')) go(TOP.hero + 1);
      else if (t.dataset.inst) installTopPack(list[+t.dataset.inst], t);
      else if (t.dataset.more) openPackDetails(list[+t.dataset.more]);
      auto();
    };
    auto();
  } catch { box.innerHTML = ''; }
}
const fmtNumTop = n => n >= 1e6 ? (n / 1e6).toFixed(1).replace('.0', '') + ' млн' : n >= 1e3 ? Math.round(n / 1e3) + ' тыс' : String(n ?? 0);

async function loadTop(reset) {
  const req = ++TOP.req, grid = $('#topGrid');
  if (reset) { TOP.offset = 0; TOP.items = []; grid.innerHTML = Array.from({ length: 8 }, () => '<div class="tcard skel"><div class="tc-ban"></div><div class="tc-b"><div></div><div></div></div></div>').join(''); }
  $('#topMore').disabled = true;
  try {
    const r = await api.call('mr:search', { type: 'modpack', query: $('#topQ').value.trim(), sort: TOP.sort, offset: TOP.offset, limit: 24, gameVersion: TOP.version || undefined, loaders: PACK_LOADERS });
    if (req !== TOP.req) return;
    if (reset) grid.innerHTML = '';
    r.hits.forEach((h, k) => grid.appendChild(topCard(h, TOP.offset + k + 1)));
    TOP.items.push(...r.hits); TOP.offset += r.hits.length; TOP.total = r.total_hits;
    if (!TOP.items.length) grid.innerHTML = '<div class="empty" style="grid-column:1/-1"><b>Ничего не найдено</b>Попробуй другую версию или запрос.</div>';
    $('#topMore').style.display = TOP.offset < TOP.total ? '' : 'none';
  } catch (e) {
    if (req !== TOP.req) return;
    grid.innerHTML = `<div class="empty" style="grid-column:1/-1"><b>Нет связи с Modrinth</b>${esc(e.message)}</div>`;
  }
  $('#topMore').disabled = false;
}

function topCard(h, rank) {
  const ban = packBanner(h);
  const acc = typeof h.color === 'number' ? '#' + h.color.toString(16).padStart(6, '0') : '#24323f';
  const c = el(`<div class="tcard" style="--acc:${acc}">
    <div class="tc-ban">${ban ? `<img src="${esc(remoteImg(ban))}" loading="lazy" decoding="async" alt="">` : ''}<span class="tc-rank ${rank <= 3 ? 'gold' : ''}">#${rank}</span></div>
    <div class="tc-b">
      <div class="tc-head"><img class="tc-ic" src="${esc(iconSrc(h.icon_url, h.title))}" alt=""><div><div class="tc-t">${esc(h.title)}</div><div class="tc-a">от ${esc(h.author)}</div></div></div>
      <div class="tc-d">${esc(h.description)}</div>
      <div class="tc-m"><span><i class="ic ic-download"></i>${fmtNumTop(h.downloads)}</span><span><i class="ic ic-heart"></i>${fmtNumTop(h.follows)}</span><span class="tc-v">${esc((h.versions || []).slice(-1)[0] || '')}</span>${(h.display_categories || []).filter(x => LOADER_TAGS[x]).map(x => `<em class="lt ${x}">${LOADER_TAGS[x]}</em>`).join('')}</div>
      <div class="tc-btns"><button class="btn accent" data-i><i class="ic ic-download"></i>Установить</button><button class="btn" data-m>Подробнее</button></div>
    </div></div>`);
  const ic = $('.tc-ic', c); ic.onerror = () => { ic.onerror = null; ic.src = monogram(h.title); };
  $('[data-i]', c).onclick = e => { e.stopPropagation(); installTopPack(h, e.currentTarget); };
  $('[data-m]', c).onclick = e => { e.stopPropagation(); openPackDetails(h); };
  c.onclick = () => openPackDetails(h);
  return c;
}

// ставим модпак: последняя версия на Fabric/Quilt (и под выбранную версию игры, если она выбрана)
async function installTopPack(h, btn, versionId) {
  const id = h.project_id || h.id;
  const old = btn.innerHTML;
  btn.disabled = true; btn.innerHTML = '<i class="ic ic-refresh"></i>Установка…';
  try {
    if (!versionId) {
      const vs = await api.call('mr:versions', id, {});
      const ok = vs.filter(v => v.loaders.some(l => PACK_LOADERS.includes(l)));
      const pick = (TOP.version && ok.find(v => v.game_versions.includes(TOP.version))) || ok.find(v => v.version_type === 'release') || ok[0];
      if (!pick) throw new Error('У этого модпака нет версии на Fabric или Quilt.');
      versionId = pick.id;
    }
    const r = await api.call('pack:install', { kind: 'modrinth', versionId }, { name: h.title, icon: h.icon_url, group: 'Модпаки' });
    progress(null);
    if (r.blocked?.length) showBlocked(r.blocked);
    S.selected = r.inst.id; await loadInstances();
    btn.innerHTML = '<i class="ic ic-check"></i>Установлено';
    toast(`«${h.title}» установлен. Он уже в «Сборках», можно играть.`);
    setTimeout(() => { btn.innerHTML = old; btn.disabled = false; }, 2500);
    return r.inst;
  } catch (e) { progress(null); toast(e.message, true); btn.innerHTML = old; btn.disabled = false; }
}

function openPackDetails(h) {
  const m = dialog({ title: h.title, wide: true, body: '<div class="pd-host desc"></div>',
    footer: `<label class="lbl"><span>Версия:</span><select data-v disabled><option>Загрузка…</option></select></label><span class="grow"></span><button class="btn" data-c>Закрыть</button><button class="btn accent" data-pi disabled><i class="ic ic-download"></i>Установить</button><button class="btn ok" data-pp disabled><i class="ic ic-play"></i>Установить и играть</button>` });
  const host = $('.pd-host', m.root), sel = $('[data-v]', m.root);
  m.body.style.padding = '0';
  $('[data-c]', m.root).onclick = m.close;
  renderProjectDetails(host, { ...h, id: h.project_id || h.id }, { provider: 'modrinth' }).then(vs => {
    sel.innerHTML = vs.length ? vs.map(v => `<option value="${esc(v.id)}">${esc(v.label)}</option>`).join('') : '<option value="">Нет версий</option>';
    const good = vs.find(v => /fabric|quilt/.test(v.label));
    if (good) sel.value = good.id;
    const none = !vs.length; sel.disabled = none; $('[data-pi]', m.root).disabled = none; $('[data-pp]', m.root).disabled = none;
  }).catch(e => { host.innerHTML = `<div class="empty"><b>Ошибка</b>${esc(e.message)}</div>`; });
  $('[data-pi]', m.root).onclick = e => installTopPack(h, e.currentTarget, sel.value);
  $('[data-pp]', m.root).onclick = async e => {
    const inst = await installTopPack(h, e.currentTarget, sel.value);
    if (inst) { m.close(); switchTab('instances'); launchInst(inst.id); }
  };
}

// Оптимизация
async function optimizeInst(i) {
  if (i.running) return toast('Сначала закрой игру', true);
  if (i.loader === 'vanilla') {
    const ok = await confirmBox(`«${i.name}» без загрузчика модов. Переключить её на Fabric и поставить моды оптимизации? Миры останутся.`, 'Переключить и оптимизировать');
    if (!ok) return;
    await api.call('inst:update', i.id, { loader: 'fabric', loaderVersion: null });
    await loadInstances();
  }
  const b = $('#instSide [data-a="optimize"]');
  if (b) { b.disabled = true; b.innerHTML = '<span class="spin"></span>Оптимизирую…'; }
  try {
    const r = await api.call('inst:optimize', i.id);
    const m = dialog({ title: 'Оптимизация готова', body: `
      <div class="share-hero"><div class="so-ic big"><i class="ic ic-bolt"></i></div><div><b>${r.added.length ? `Поставлено модов: ${r.added.length}` : 'Всё уже оптимизировано'}</b><div class="hint-text">Плюс оптимальные настройки Java и память по объёму ОЗУ включены сами.</div></div></div>
      ${r.added.length ? `<div class="opt-list">${r.added.map(t => `<div><i class="ic ic-check"></i>${esc(t)}</div>`).join('')}</div>` : ''}
      ${r.skipped.length ? `<div class="hint-text">Уже были: ${esc(r.skipped.join(', '))}</div>` : ''}
      ${r.unavailable.length ? `<div class="hint-text">Нет версии под ${esc(i.mcVersion)}: ${esc(r.unavailable.join(', '))}</div>` : ''}
      <div class="hint-text">Ещё больше FPS: в игре «Настройки → Графика» поставь дальность прорисовки 8–12 чанков.</div>`,
      footer: `<span class="grow"></span><button class="btn ok" data-c>Отлично</button>` });
    $('[data-c]', m.root).onclick = m.close;
  } catch (e) { progress(null); toast(e.message, true); }
  loadInstances();
}

// Поделиться с другом
async function inviteText(code, name) {
  const url = await api.call('share:launcherUrl');
  return code
    ? `Го играть вместе! 🎮\n1) Скачай лаунчер OneLauncher: ${url}\n2) Скопируй код ниже и открой лаунчер — он сам предложит поставить мою сборку «${name}».\n\n${code}`
    : `Скачай OneLauncher — удобный лаунчер Minecraft с модами и модпаками: ${url}`;
}
function openInvite() {
  const m = dialog({ title: 'Пригласить друга', body: `<div class="share-hero"><div class="so-ic big"><i class="ic ic-userplus"></i></div><div><b>Отправь другу ссылку на лаунчер</b><div class="hint-text">Он скачает установщик, поставит в один клик, и вы сможете играть вместе. Чтобы отправить готовую сборку, выбери её и нажми «Поделиться с другом».</div></div></div>`,
    footer: `<span class="grow"></span><button class="btn" data-c>Закрыть</button><button class="btn accent" data-copy><i class="ic ic-copy"></i>Скопировать приглашение</button>` });
  $('[data-c]', m.root).onclick = m.close;
  $('[data-copy]', m.root).onclick = async () => { await api.call('clipboard:write', await inviteText()); toast('Приглашение скопировано, вставь его в Telegram или Discord'); };
}
async function openShare(i) {
  const m = dialog({ title: `Поделиться «${i.name}»`, body: `
    <div class="share-hero"><img src="${esc(iconSrc(i.icon, i.name))}" alt=""><div><b>${esc(i.name)}</b><div class="hint-text">Minecraft ${esc(i.mcVersion)} · ${LOADER_NAME[i.loader]}</div></div></div>
    <div class="share-opt"><div class="so-ic"><i class="ic ic-send"></i></div><div class="grow"><b>Сообщение для друга</b><div class="hint-text">Ссылка на лаунчер и код сборки одним текстом. Вставь в Telegram, Viber или Discord: другу останется скачать лаунчер и открыть его.</div></div><button class="btn accent" data-invite disabled><i class="ic ic-copy"></i>Скопировать</button></div>
    <div class="share-opt"><div class="so-ic"><i class="ic ic-link"></i></div><div class="grow"><b>Только код сборки</b><div class="hint-text">Если у друга уже есть OneLauncher.</div><textarea class="code-box" id="shCode" rows="2" readonly>Считаю моды…</textarea></div><button class="btn" data-code disabled><i class="ic ic-copy"></i>Код</button></div>
    <div class="share-opt"><div class="so-ic"><i class="ic ic-box"></i></div><div class="grow"><b>Файл .mrpack</b><div class="hint-text">Вместе с настройками модов. Открывается в OneLauncher, Prism и других лаунчерах через «Импорт из файла».</div></div><button class="btn" data-file><i class="ic ic-download"></i>Сохранить</button></div>
    <div class="hint-text" id="shNote"></div>`,
    footer: `<span class="grow"></span><button class="btn" data-c>Готово</button>` });
  $('[data-c]', m.root).onclick = m.close;
  let code = '';
  try {
    const r = await api.call('share:code', i.id);
    code = r.code;
    $('#shCode', m.root).value = code;
    $('[data-invite]', m.root).disabled = $('[data-code]', m.root).disabled = false;
    if (r.missing.length) $('#shNote', m.root).innerHTML = `⚠ Не с Modrinth и не попадут в код (${r.missing.length}): ${esc(r.missing.slice(0, 6).join(', '))}${r.missing.length > 6 ? '…' : ''}. Чтобы передать всё, отправь файл .mrpack.`;
  } catch (e) { $('#shCode', m.root).value = 'Не получилось: ' + e.message; }
  $('[data-invite]', m.root).onclick = async () => { await api.call('clipboard:write', await inviteText(code, i.name)); toast('Сообщение скопировано, вставь его другу в чат'); };
  $('[data-code]', m.root).onclick = async () => { await api.call('clipboard:write', code); toast('Код скопирован'); };
  $('[data-file]', m.root).onclick = async e => {
    const b = e.currentTarget; b.disabled = true;
    try { const r = await api.call('share:mrpack', i.id); if (r) toast(`Файл сохранён: ${r.linked} модов ссылками, ${r.bundled} файлов внутри`); }
    catch (er) { toast(er.message, true); }
    b.disabled = false;
  };
}

// если друг скопировал код сборки, при открытии лаунчера предлагаем поставить
let lastClip = '';
async function checkClipboard() {
  try {
    const t = await api.call('clipboard:read');
    const m = t && t.match(/OL1:[A-Za-z0-9_-]{8,}/);
    if (!m || m[0] === lastClip || localStorage['clipSeen'] === m[0]) return;
    lastClip = m[0]; localStorage['clipSeen'] = m[0];
    const d = await api.call('share:parse', m[0]);
    const b = updateBanner(`<i class="ic ic-link"></i><span>Друг прислал сборку <b>${esc(d.name)}</b> · ${esc(d.mcVersion)} · ${d.versions.length} модов</span><button class="btn accent" data-imp>Поставить</button><button class="btn" data-no>Не сейчас</button>`);
    $('[data-imp]', b).onclick = () => { updateBanner(null); openCreate('code', m[0]); };
    $('[data-no]', b).onclick = () => updateBanner(null);
  } catch { /* в буфере не код */ }
}
window.addEventListener('focus', checkClipboard);

// экономия ресурсов: декоративные анимации стоят, когда окно не видно, не в фокусе или идёт игра
const IDLE = { blur: false, hidden: false, game: false };
const applyIdle = () => document.body.classList.toggle('idle', IDLE.blur || IDLE.hidden || IDLE.game);
window.addEventListener('blur', () => { IDLE.blur = true; applyIdle(); });
window.addEventListener('focus', () => { IDLE.blur = false; applyIdle(); });
document.addEventListener('visibilitychange', () => { IDLE.hidden = document.hidden; applyIdle(); });
api.on('perf:game', on => { IDLE.game = !!on; applyIdle(); });

// ИИ-помощник: чат, который собирает и правит сборку
const AI = { loaded: false, plan: null, busy: false, live: null };
const AI_EXAMPLES = ['Уютное выживание с фермой и красивыми биомами', 'Техника и автоматизация на Create', 'Магия, данжи и боссы', 'Хоррор, чтобы было страшно играть с другом', 'Лёгкая сборка для слабого ноутбука', 'RPG с прокачкой и новыми мобами'];
const AI_REFINE = ['Добавь больше магии', 'Убери хоррор', 'Добавь мини-карту', 'Сделай легче для слабого ПК'];

function renderAiEngine() {
  const e = $('#aiEngine'); if (!e) return;
  e.innerHTML = S.settings.claudeKey
    ? '<span class="eng on"><span class="led"></span>Claude · умный агент</span>'
    : '<span class="eng"><span class="led"></span>Встроенный подбор</span><button class="link" id="aiKey">подключить Claude</button>';
  const k = $('#aiKey'); if (k) k.onclick = () => openSettings();
}
const mascotState = st => { const a = $('#aiAvatar'); if (a) a.dataset.state = st; const b = $('#aiPack .mascot'); if (b) b.dataset.state = st; };

function aiMsg(role, html) {
  const box = $('#aiMsgs');
  const m = el(`<div class="msg ${role}">${role === 'bot' ? '<div class="mascot xs"><img src="mascot.png" alt=""></div>' : ''}<div class="bubble">${html}</div></div>`);
  box.appendChild(m);
  box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' });
  return $('.bubble', m);
}
function aiGreeting() {
  $('#aiMsgs').innerHTML = '';
  aiMsg('bot', `<b>Привет! Я соберу тебе модпак.</b><br>Напиши, во что хочешь играть: жанр, настроение, с друзьями или один, мощный ли компьютер. Потом можно попросить что-то добавить или убрать.`);
  $('#aiExamples').innerHTML = AI_EXAMPLES.map(t => `<button>${esc(t)}</button>`).join('');
  AI.plan = null;
  renderAiPack();
}
function renderAiPack() {
  const box = $('#aiPack');
  const p = AI.plan;
  if (!p) {
    box.innerHTML = `<div class="pack-empty"><div class="mascot lg" data-state="idle"><img src="mascot.png" alt=""></div><h2>Здесь появится сборка</h2><p>Опиши её в чате слева: я подберу моды, проверю совместимость с версией игры и покажу, зачем каждый мод.</p></div>`;
    return;
  }
  box.innerHTML = `
    <div class="pack-head">
      <div class="grow"><div class="ai-sub">Minecraft ${esc(p.gameVersion)} · ${LOADER_NAME[p.loader]}</div><input class="ai-name-in" id="aiName" value="${esc(p.name)}" spellcheck="false" />${p.summary ? `<div class="hint-text">${esc(p.summary)}</div>` : ''}</div>
      <div class="pack-count"><b id="aiCount">${p.mods.length}</b><span>модов</span></div>
    </div>
    <div class="ai-mods" id="aiMods"></div>
    ${p.missing && p.missing.length ? `<div class="hint-text ai-miss">Нет версии под ${esc(p.gameVersion)}: ${esc(p.missing.slice(0, 8).join(', '))}${p.missing.length > 8 ? '…' : ''}</div>` : ''}
    <div class="pack-actions"><button class="btn accent" id="aiCreate"><i class="ic ic-plus"></i>Создать сборку</button><button class="btn ok" id="aiPlay"><i class="ic ic-play"></i>Создать и играть</button></div>`;
  p.mods.forEach((m, k) => addAiMod(m, k));
  $('#aiName').oninput = e => { p.name = e.target.value; };
  $('#aiCreate').onclick = () => createAiPack(false);
  $('#aiPlay').onclick = () => createAiPack(true);
}
function addAiMod(m, k = 0, live = false) {
  const grid = $('#aiMods'); if (!grid) return;
  const c = el(`<div class="ai-mod ${live ? 'pop' : ''}" style="animation-delay:${live ? 0 : Math.min(k, 20) * 25}ms"><img src="${esc(iconSrc(m.icon_url, m.title))}" alt="" loading="lazy"><div><b>${esc(m.title)}</b><span>${esc(m.reason || m.description || '')}</span></div><button title="Убрать" class="ai-x"><i class="ic ic-x"></i></button></div>`);
  imgFallback($('img', c), m.title);
  $('.ai-x', c).onclick = () => {
    if (AI.plan) AI.plan.mods = AI.plan.mods.filter(x => x.id !== m.id);
    c.classList.add('out'); setTimeout(() => c.remove(), 200);
    const n = $('#aiCount'); if (n && AI.plan) n.textContent = AI.plan.mods.length;
  };
  grid.appendChild(c);
}
async function showAi() {
  renderAiEngine();
  if (AI.loaded) return;
  AI.loaded = true;
  aiGreeting();
  $('#aiExamples').onclick = e => { const b = e.target.closest('button'); if (b) { $('#aiPrompt').value = b.textContent; sendAi(); } };
  const sel = $('#aiVersion');
  const list = ['1.21.1', '1.20.1'];
  try { const latest = (await getVersions()).find(v => v.type === 'release'); if (latest && !list.includes(latest.id)) list.push(latest.id); } catch {}
  sel.innerHTML = '<option value="auto">Авто</option>' + list.map((v, k) => `<option value="${esc(v)}">${esc(v)}${k === 0 ? ' (больше всего модов)' : ''}</option>`).join('');
  const ta = $('#aiPrompt');
  const fit = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 140) + 'px'; };
  ta.oninput = fit;
  ta.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendAi(); } };
  $('#aiGo').onclick = sendAi;
  const tgt = $('#aiTarget');
  tgt.value = localStorage.aiTarget || 35;
  const paint = () => { $('#aiTargetV').textContent = tgt.value; tgt.style.setProperty('--p', ((tgt.value - tgt.min) / (tgt.max - tgt.min) * 100) + '%'); };
  paint();
  tgt.oninput = paint;
  tgt.onchange = () => {
    localStorage.aiTarget = tgt.value;
    const p = AI.plan, n = +tgt.value;
    if (!p || AI.busy) return;
    if (n < p.mods.length) {
      // лишнее убираем с конца: там менее важные моды, основа остаётся
      const cut = p.mods.length - n;
      p.mods = p.mods.slice(0, n);
      renderAiPack();
      aiMsg('bot', `Убрал ${cut} менее важных модов, теперь в сборке ${n}.`);
    } else if (n > p.mods.length + 2) {
      $('#aiPrompt').value = `Добери ещё модов до ${n}`;
      sendAi();
    }
  };
  $('#aiNew').onclick = () => { if (!AI.busy) aiGreeting(); };
}
api.on('agent:step', st => {
  if (!AI.busy || !AI.live) return;
  if (st.kind === 'found') { AI.found = (AI.found || 0) + 1; const f = AI.live.querySelector('.found-n'); if (f) f.textContent = AI.found; return; }
  const list = AI.live.querySelector('.steps');
  list.querySelector('.st.cur')?.classList.replace('cur', 'done');
  const icon = { think: 'spark', search: 'search', say: 'send' }[st.kind] || 'spark';
  list.insertAdjacentHTML('beforeend', `<div class="st cur"><i class="ic ic-${icon}"></i><span>${esc(st.text)}</span></div>`);
  $('#aiMsgs').scrollTop = $('#aiMsgs').scrollHeight;
});
async function sendAi() {
  const ta = $('#aiPrompt');
  const text = ta.value.trim();
  if (!text || AI.busy) return;
  ta.value = ''; ta.style.height = 'auto';
  aiMsg('user', esc(text));
  AI.busy = true; AI.found = 0;
  $('#aiGo').disabled = true; mascotState('think');
  AI.live = aiMsg('bot', `<div class="typing"><i></i><i></i><i></i></div><div class="steps"></div><div class="hint-text">Найдено модов: <b class="found-n">0</b></div>`);
  const before = AI.plan;
  try {
    const target = +$('#aiTarget').value;
    const opts = before ? { gameVersion: before.gameVersion, loader: before.loader, target } : { gameVersion: $('#aiVersion').value, loader: $('#aiLoader').value, target };
    const plan = await api.call('agent:plan', text, opts, before ? { name: before.name, summary: before.summary, prompt: before.prompt, gameVersion: before.gameVersion, loader: before.loader, mods: before.mods } : null);
    AI.plan = plan;
    AI.live.querySelector('.typing')?.remove();
    AI.live.querySelector('.st.cur')?.classList.replace('cur', 'done');
    AI.live.closest('.msg').classList.add('folded');
    let reply;
    if (before) {
      const had = new Set(before.mods.map(m => m.slug)), now = new Set(plan.mods.map(m => m.slug));
      const added = plan.mods.filter(m => !had.has(m.slug)).map(m => m.title);
      const removed = before.mods.filter(m => !now.has(m.slug)).map(m => m.title);
      reply = (added.length || removed.length)
        ? `${added.length ? `<b>Добавил ${added.length}:</b> ${esc(added.slice(0, 8).join(', '))}${added.length > 8 ? '…' : ''}<br>` : ''}${removed.length ? `<b>Убрал ${removed.length}:</b> ${esc(removed.join(', '))}<br>` : ''}Теперь в сборке ${plan.mods.length} модов.`
        : 'Не понял, что поменять. Напиши, например, «добавь мини-карту» или «убери хоррор».';
    } else {
      reply = `<b>Готово! «${esc(plan.name)}»: ${plan.mods.length} модов.</b> ${plan.summary ? esc(plan.summary) + ' ' : ''}Справа список: лишнее убери крестиком, а если нужно что-то ещё, просто напиши мне.` + (plan.notes || []).map(n => `<div class="ai-note">⚠ ${esc(n)}</div>`).join('');
    }
    aiMsg('bot', reply + `<div class="quick">${AI_REFINE.map(t => `<button>${esc(t)}</button>`).join('')}</div>`);
    $('#aiExamples').innerHTML = '';
    renderAiPack();
    mascotState('happy'); setTimeout(() => mascotState('idle'), 1600);
  } catch (e) {
    AI.live.querySelector('.typing')?.remove();
    aiMsg('bot', `<span class="code-bad">Не получилось: ${esc(e.message)}</span>`);
    mascotState('idle');
  }
  AI.busy = false; AI.live = null; $('#aiGo').disabled = false;
}
$('#aiMsgs')?.addEventListener('click', e => { const b = e.target.closest('.quick button'); if (b) { $('#aiPrompt').value = b.textContent; sendAi(); } });
async function createAiPack(play) {
  const p = AI.plan;
  if (!p || !p.mods.length) return toast('Список модов пуст', true);
  $('#aiCreate').disabled = $('#aiPlay').disabled = true;
  mascotState('think');
  try {
    const r = await api.call('agent:create', { gameVersion: p.gameVersion, loader: p.loader, name: p.name, mods: p.mods.map(m => ({ id: m.id, title: m.title, versionId: m.versionId })) }, { name: (p.name || '').trim() || 'ИИ-сборка' });
    progress(null);
    if (r.failed.length) toast(`Не удалось поставить: ${r.failed.join(', ')}`, true);
    S.selected = r.inst.id; await loadInstances();
    toast(`Сборка «${r.inst.name}» создана`);
    switchTab('instances');
    if (play) launchInst(r.inst.id);
  } catch (e) { progress(null); toast(e.message, true); }
  mascotState('idle');
  const c = $('#aiCreate'), pl = $('#aiPlay'); if (c) c.disabled = false; if (pl) pl.disabled = false;
}

/* ---------- Бегущая строка ---------- */
let marqueeLoaded = false;
async function loadMarquee() {
  marqueeLoaded = true;
  const tracks = $$('.marquee-track');
  tracks.forEach(t => t.innerHTML = Array.from({ length: 10 }, () => '<div class="mq-skel"></div>').join(''));
  try {
    const list = await api.call('mr:random', 70);
    const half = Math.ceil(list.length / 2);
    const TYPE = { mod: 'Мод', modpack: 'Модпак', resourcepack: 'Ресурспак', shader: 'Шейдер', datapack: 'Датапак', plugin: 'Плагин' };
    const fmt = n => n >= 1e6 ? (n / 1e6).toFixed(1) + ' млн' : n >= 1e3 ? Math.round(n / 1e3) + ' тыс' : n;
    [list.slice(0, half), list.slice(half)].forEach((part, idx) => {
      const html = part.map(p => `<div class="mq-card" data-id="${esc(p.id)}" data-type="${esc(p.project_type)}" data-title="${esc(p.title)}"><img src="${esc(iconSrc(p.icon_url, p.title))}" alt="" /><div><div class="t">${esc(p.title)}</div><div class="d">${TYPE[p.project_type] || ''} · ↓ ${fmt(p.downloads)}</div></div></div>`).join('');
      tracks[idx].innerHTML = html + html;
      $$('img', tracks[idx]).forEach(img => imgFallback(img, img.closest('.mq-card').dataset.title));
    });
  } catch (e) {
    tracks[0].innerHTML = `<div style="color:var(--muted);padding:8px 12px">Не удалось загрузить: ${esc(e.message)}</div>`;
    tracks[1].innerHTML = '';
    marqueeLoaded = false;
  }
}
$('#marquee').addEventListener('click', e => {
  const c = e.target.closest('.mq-card'); if (!c) return;
  const tab = ['mod', 'modpack', 'resourcepack', 'shader'].includes(c.dataset.type) ? c.dataset.type : 'mod';
  switchTab(tab);
  catalogCache[tab].setQuery(c.dataset.title); catalogCache[tab].run();
});
$('#marqueeRefresh').onclick = loadMarquee;

// События
$$('#tabs .tool').forEach(b => b.onclick = () => switchTab(b.dataset.tab));
$('#btnAdd').onclick = () => openCreate();
$('#btnSettings').onclick = () => openSettings();
$('#btnInvite').onclick = () => { const i = S.instances.find(x => x.id === S.selected); i ? openShare(i) : openInvite(); };
$('#btnFolder').onclick = () => api.call('open:root');
$('#instFilter').oninput = renderInstances;
document.addEventListener('keydown', e => { if (e.key === 'Escape') { const o = $$('.overlay').pop(); o && $('[data-x]', o).click(); } });

(async function init() {
  $('#instGroups').classList.add('first');
  setTimeout(() => $('#instGroups').classList.remove('first'), 1500);
  S.settings = await api.call('settings:get');
  renderAccount();
  await loadInstances();
  initQuickbar();
  setTimeout(checkClipboard, 1200);
  if (S.settings.username === 'Player') setTimeout(() => $('#qbNick').focus(), 200);
})();
