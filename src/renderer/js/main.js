// Главное окно как в Prism Launcher: панель сверху, сетка сборок, панель сборки справа, новости и строка состояния.
'use strict';
const MW = { sel: null, featured: [], news: [], update: null, running: new Set(), progress: null, status: '' };

Routes.main = async () => {
  document.title = 'OneLauncher';
  const app = $('#app');
  app.innerHTML = `
    <div class="toolbar top" id="mainTb">
      <span class="grip"></span>
      <button class="tb" id="tbAdd" data-tip="Создать новую сборку.">${ico('new', 'i24')}<span>Новая сборка…</span></button>
      <div class="tb-sep"></div>
      <button class="tb" id="tbFolders" data-tip="Открыть одну из общих папок лаунчера.">${ico('viewfolder', 'i24')}<span>Папки</span><i class="tb-mi"></i></button>
      <button class="tb" id="tbSettings" data-tip="Изменить настройки.">${ico('settings', 'i24')}<span>Настройки…</span></button>
      <button class="tb" id="tbHelp" data-tip="Помощь по OneLauncher и Minecraft.">${ico('help', 'i24')}<span>Помощь</span><i class="tb-mi"></i></button>
      <button class="tb" id="tbUpdate" hidden data-tip="Установить новую версию OneLauncher.">${ico('checkupdate', 'i24')}<span>Обновить…</span></button>
      <button class="tb" id="tbFriends" data-tip="Друзья, приглашения и игра вместе.">${ico('friends', 'i24')}<span>Друзья</span></button>
      <button class="tb" id="tbAi" data-tip="Помощник: соберёт сборку по описанию и разберёт вылеты.">${ico('ai', 'i24')}<span>Помощник</span></button>
      <div class="tb-sep"></div>
      <button class="tb" id="tbCat" data-tip="Фон в списке сборок.">${ico('cat', 'i24')}<span>Мяу</span></button>
      <div class="tb-spacer"></div>
      <button class="tb acc-btn" id="tbAcc">${ico('accounts', 'i24')}<span>Аккаунты</span><i class="tb-mi"></i></button>
    </div>
    <div class="mw-body">
      <div class="iv-wrap"><img class="cat" id="cat" alt="" hidden><div class="instview" id="iv" tabindex="0"><div class="iv-content" id="ivc"></div></div></div>
      <div class="toolbar vertical inst-tb disabled" id="instTb">
        <span class="grip"></span>
        <div class="inst-info">
          <button class="inst-icon" id="tbIcon" data-tip="Сменить иконку выбранной сборки."><img id="tbIconImg" alt=""></button>
          <div class="inst-name" id="tbName">Сборка не выбрана</div>
        </div>
        <div class="tb-sep"></div>
        <button class="tb" id="tbLaunch" data-tip="Запустить выбранную сборку.">${ico('launch')}<span>Запустить</span><i class="tb-mi"></i></button>
        <button class="tb" id="tbKill" data-tip="Принудительно закрыть запущенную игру.">${ico('status-bad')}<span>Закрыть игру</span></button>
        <div class="tb-sep"></div>
        <button class="tb" id="tbEdit" data-tip="Настройки сборки, моды и версии.">${ico('instance-settings')}<span>Изменить…</span></button>
        <button class="tb" id="tbGroup" data-tip="Сменить группу выбранной сборки.">${ico('tag')}<span>Сменить группу…</span></button>
        <button class="tb" id="tbFolder" data-tip="Открыть папку выбранной сборки.">${ico('viewfolder')}<span>Папка</span><i class="tb-mi"></i></button>
        <button class="tb" id="tbExport" data-tip="Экспортировать сборку в другие форматы.">${ico('export')}<span>Экспорт…</span><i class="tb-mi"></i></button>
        <button class="tb" id="tbCopy" data-tip="Скопировать выбранную сборку.">${ico('copy')}<span>Копировать…</span></button>
        <button class="tb" id="tbDelete" data-tip="Удалить выбранную сборку.">${ico('delete')}<span>Удалить</span></button>
        <button class="tb" id="tbShortcut" data-tip="Создать ярлык на рабочем столе, который сразу запускает эту сборку.">${ico('shortcut')}<span>Создать ярлык</span></button>
      </div>
    </div>
    <div class="toolbar bottom news-tb" id="newsTb">
      <span class="grip"></span>
      <button class="tb news-btn" id="newsBtn" disabled>${ico('news')}<span id="newsT">Загружаю новости…</span></button>
      <button class="tb" id="moreNews" data-tip="Открыть все новости Minecraft.">Больше новостей…</button>
    </div>
    <div class="statusbar" id="stBar"><span class="st-l" id="stL">Сборка не выбрана</span><span id="stProg" hidden><span class="qprog" style="width:160px;display:inline-block;vertical-align:middle"><i></i><span></span></span></span><span class="st-c" id="stC"></span><span class="grip-size"></span></div>`;
  wireMain();
  applyMainSettings();
  document.addEventListener('settings', () => { applyMainSettings(); renderView(); });
  await Promise.all([loadInstances(), loadAccounts()]);
  renderView();
  loadNews();
  loadFeatured();
  call('update:state').then(onUpdateState).catch(() => {});
  api.on('update:state', onUpdateState);
  api.on('update:progress', p => setStatus(`Скачиваю обновление OneLauncher… ${p.total ? Math.round(p.got / p.total * 100) + '%' : ''}`));
  api.on('accounts:changed', list => { S.accounts = list; renderAccounts(); });
  api.on('launch:event', onLaunchEvent);
  api.on('pack:progress', p => showProgress(p));
  api.on('instances:changed', () => loadInstances().then(renderView));
  window.addEventListener('focus', () => loadInstances().then(renderView));
  $('#iv').focus();
};

function applyMainSettings() {
  const s = S.settings;
  document.body.classList.toggle('locked', !!s.lockToolbars);
  $('#stBar').hidden = s.statusBar === false;
  $('#tbCat').classList.toggle('checked', !!s.cat?.on);
  renderCat();
  renderTotalTime();
}

// ===== Данные =====
async function loadInstances() {
  try { S.instances = await call('inst:list'); } catch { S.instances = []; }
  MW.running = new Set(S.instances.filter(i => i.running).map(i => i.id));
  if (MW.sel && !S.instances.some(i => i.id === MW.sel)) MW.sel = null;
}
async function loadAccounts() {
  try { S.accounts = await call('accounts:list'); } catch { S.accounts = []; }
  renderAccounts();
}
async function loadFeatured() {
  try { MW.featured = await call('featured:list'); } catch { MW.featured = []; }
  renderView();
}
const instById = id => S.instances.find(i => i.id === id);
const selInst = () => instById(MW.sel);

// ===== Вид сборок (InstanceView) =====
function groups() {
  const sort = S.settings.instSort || 'name';
  const cmp = sort === 'recent' ? (a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0) || a.name.localeCompare(b.name, 'ru')
    : sort === 'time' ? (a, b) => (b.playTime || 0) - (a.playTime || 0) || a.name.localeCompare(b.name, 'ru')
      : (a, b) => a.name.localeCompare(b.name, 'ru', { numeric: true });
  const map = new Map();
  for (const i of S.instances) { const g = i.group || ''; if (!map.has(g)) map.set(g, []); map.get(g).push(i); }
  return [...map.entries()].sort((a, b) => (a[0] === '' ? -1 : b[0] === '' ? 1 : a[0].localeCompare(b[0], 'ru'))).map(([g, list]) => [g, list.sort(cmp)]);
}
const arrowSvg = collapsed => collapsed
  ? '<svg width="14" height="14" viewBox="0 0 14 14"><polyline points="4,1 10,7 4,13" fill="none" stroke="currentColor" stroke-width="2"/></svg>'
  : '<svg width="14" height="14" viewBox="0 0 14 14"><polyline points="1,4 7,10 13,4" fill="none" stroke="currentColor" stroke-width="2"/></svg>';

function renderView() {
  const c = $('#ivc'); if (!c) return;
  const collapsed = new Set(S.settings.collapsed || []);
  if (!S.instances.length) {
    c.innerHTML = '<div class="iv-welcome">Добро пожаловать!\nНажми «Новая сборка», чтобы начать.</div>';
    updateInstTb(); return;
  }
  const upd = new Set(MW.featured.filter(f => f.update && f.installed).map(f => f.installed));
  c.innerHTML = groups().map(([g, list]) => `
    <div class="iv-group${collapsed.has(g) ? ' collapsed' : ''}" data-g="${esc(g)}">
      <div class="iv-head"><span class="arrow">${arrowSvg(collapsed.has(g))}</span><span class="t">${esc(g || 'Без группы')}</span><span class="line"></span></div>
      <div class="iv-items">${list.map(i => `
        <div class="iv-item${i.id === MW.sel ? ' sel' : ''}" data-id="${esc(i.id)}" draggable="true">
          <img class="iv-ic" src="${esc(iconSrc(i.icon, i.name))}" alt="" draggable="false">
          ${MW.running.has(i.id) ? `<i class="ico badge" style="--src:url(icons/status-running.svg)"></i>` : i.broken ? `<i class="ico badge" style="--src:url(icons/status-bad.svg)"></i>` : upd.has(i.id) ? `<i class="ico badge" style="--src:url(icons/status-yellow.svg)" data-tip="Есть обновление сборки"></i>` : ''}
          <div class="iv-t">${esc(i.name)}</div>
        </div>`).join('')}</div>
    </div>`).join('');
  $$('.iv-ic', c).forEach(img => img.addEventListener('error', () => { const i = instById(img.closest('.iv-item').dataset.id); img.src = monogram(i?.name || '?'); }, { once: true }));
  updateInstTb();
}

function select(id) {
  MW.sel = id || null;
  $$('.iv-item').forEach(x => x.classList.toggle('sel', x.dataset.id === MW.sel));
  updateInstTb();
}

function instDescription(i) {
  if (!i) return 'Сборка не выбрана';
  const loader = i.loader && i.loader !== 'vanilla' ? ` (${LOADER_NAME[i.loader] || i.loader}${i.loaderVersion ? ' ' + i.loaderVersion : ''})` : '';
  let s = `Minecraft ${i.mcVersion}${loader}`;
  if (S.settings.showGameTime !== false && i.playTime) s += `, сыграно ${prettyDuration(i.playTime)}`;
  if (MW.running.has(i.id)) s += ', запущена';
  return s;
}
function renderTotalTime() {
  const c = $('#stC'); if (!c) return;
  c.hidden = S.settings.showGlobalTime === false;
  const total = S.instances.reduce((a, i) => a + (i.playTime || 0), 0);
  c.textContent = `Общее время игры: ${prettyDuration(total)}`;
}
function updateInstTb() {
  const i = selInst();
  const tb = $('#instTb'); if (!tb) return;
  tb.classList.toggle('disabled', !i);
  const img = $('#tbIconImg');
  img.src = i ? iconSrc(i.icon, i.name) : monogram('?');
  img.style.opacity = i ? '' : '.35';
  $('#tbName').textContent = i ? i.name : 'Сборка не выбрана';
  const run = i && MW.running.has(i.id);
  $('#tbLaunch').classList.toggle('disabled', !i || run);
  $('#tbKill').classList.toggle('disabled', !run);
  if (!MW.status) $('#stL').textContent = instDescription(i);
  renderTotalTime();
}

// ===== Действия со сборкой =====
async function launchInst(id, extra) {
  const i = instById(id); if (!i) return;
  if (MW.running.has(id)) return;
  if (!(await ensureAccount(i))) return;
  setStatus(`${i.name}: запуск…`);
  try { await call('inst:launch', id, extra || null); }
  catch (e) { clearStatus(); ui.error('Не удалось запустить игру', e.message); }
}
const editInst = (id, page = 'version') => call('win:open', 'inst', `${id}/${page}`);

async function changeGroup(i) {
  const names = [...new Set(S.instances.map(x => x.group).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ru'));
  const g = await ui.prompt('Группа', 'Введи название группы (пусто — без группы):', i.group || '', { combo: names, title: 'Сменить группу' });
  if (g === null || g === undefined) return;
  await safe(() => call('inst:update', i.id, { group: String(g).trim() }));
  await loadInstances(); renderView();
}
async function renameInst(i) {
  const n = await ui.prompt('Переименовать сборку', 'Новое название:', i.name);
  if (!n || !String(n).trim() || n === i.name) return;
  await safe(() => call('inst:update', i.id, { name: String(n).trim() }));
  await loadInstances(); renderView();
}
async function changeIcon(i) {
  const r = await safe(() => call('inst:pickIcon', i.id));
  if (r) { await loadInstances(); renderView(); }
}
async function copyInst(i) {
  const names = [...new Set(S.instances.map(x => x.group).filter(Boolean))];
  const r = await ui.form({
    title: 'Копировать сборку', width: 420,
    fields: [
      { id: 'name', label: 'Название:', type: 'text', value: i.name + ' (копия)' },
      { id: 'group', label: 'Группа:', type: 'combo', editable: true, options: names, value: i.group || '' },
      { id: 'saves', label: 'Копировать миры', type: 'check', value: true },
      { id: 'time', label: 'Копировать время игры', type: 'check', value: false },
    ], ok: 'Копировать',
  });
  if (!r) return;
  setStatus(`Копирую «${i.name}»…`);
  const c = await safe(() => call('inst:copy', i.id, { name: r.name, group: r.group, noSaves: !r.saves, keepTime: r.time }));
  clearStatus();
  if (c) { await loadInstances(); MW.sel = c.id; renderView(); }
}
async function deleteInst(i) {
  if (MW.running.has(i.id)) return ui.error('Удаление сборки', 'Сначала закрой игру.');
  const ok = await ui.confirm('Удалить сборку?', `Сборка «${i.name}» будет перемещена в корзину вместе с мирами и модами.\nУдалить?`, { yes: 'Удалить', no: 'Отмена', icon: 'warning' });
  if (!ok) return;
  if (await safe(() => call('inst:trash', i.id))) { MW.sel = null; await loadInstances(); renderView(); }
}
async function shortcutInst(i) {
  const f = await safe(() => call('inst:shortcut', i.id));
  if (f) ui.info('Ярлык создан', `На рабочем столе появился ярлык «${i.name}». Двойной клик по нему сразу запускает игру.`);
}
function folderMenu(i) {
  return [
    { label: 'Папка сборки', click: () => call('inst:open', i.id, '') },
    { label: '.minecraft', click: () => call('inst:open', i.id, '') },
    { label: 'Моды', click: () => call('inst:open', i.id, 'mods') },
    { label: 'Настройки модов', click: () => call('inst:open', i.id, 'config') },
    { label: 'Скриншоты', click: () => call('inst:open', i.id, 'screenshots') },
  ];
}
function exportMenu(i) {
  return [
    { label: 'OneLauncher (zip)', click: () => safe(() => call('inst:exportZip', i.id)) },
    { label: 'Modrinth (mrpack)', click: () => safe(() => call('share:mrpack', i.id)) },
    { label: 'Код для друга…', click: () => shareCode(i) },
  ];
}
async function shareCode(i) {
  const r = await safe(() => call('share:code', i.id));
  if (!r) return;
  const code = r.code || r;
  await call('clipboard:write', String(code));
  ui.info('Код сборки', `Код скопирован в буфер обмена:\n\n${code}\n\nДруг вставит его в «Новая сборка → Импорт».`);
}
function launchMenu(i) {
  return [
    { label: 'Запустить', icon: 'launch', click: () => launchInst(i.id) },
    { sep: true },
    ...S.accounts.map(a => ({ label: `Запустить как ${a.name}${a.type === 'elyby' ? ' (Ely.by)' : ''}`, checked: a.default, radio: true, click: async () => { await call('accounts:setDefault', a.id); launchInst(i.id); } })),
    ...(S.accounts.length ? [] : [{ label: 'Нет аккаунтов', disabled: true }]),
    { sep: true },
    { label: 'Безопасный режим (без модулей скинов)', click: () => launchInst(i.id, { safe: true }) },
  ];
}
function instMenu(i) {
  const run = MW.running.has(i.id);
  const f = MW.featured.find(x => x.installed === i.id && x.update);
  return [
    { label: 'Запустить', icon: 'launch', disabled: run, click: () => launchInst(i.id) },
    { label: 'Закрыть игру', icon: 'status-bad', disabled: !run, click: () => call('inst:kill', i.id) },
    { sep: true },
    ...(f ? [{ label: `Обновить сборку до ${f.version}`, icon: 'checkupdate', click: () => updateFeatured(f) }, { sep: true }] : []),
    { label: 'Переименовать', icon: 'rename', click: () => renameInst(i) },
    { label: 'Сменить иконку', click: () => changeIcon(i) },
    { label: 'Изменить…', icon: 'instance-settings', click: () => editInst(i.id) },
    { label: 'Сменить группу…', icon: 'tag', click: () => changeGroup(i) },
    { label: 'Папка', icon: 'viewfolder', sub: folderMenu(i) },
    { label: 'Экспорт…', icon: 'export', sub: exportMenu(i) },
    { label: 'Копировать…', icon: 'copy', click: () => copyInst(i) },
    { label: 'Удалить', icon: 'delete', click: () => deleteInst(i) },
    { label: 'Создать ярлык', icon: 'shortcut', click: () => shortcutInst(i) },
  ];
}
async function updateFeatured(f) {
  setStatus(`Обновляю «${f.name}» до ${f.version}…`);
  const r = await safe(() => call('featured:update', f.id), 'Обновление сборки');
  clearStatus(); showProgress(null);
  if (r) { await loadInstances(); await loadFeatured(); ui.info('Сборка обновлена', `«${f.name}» обновлена до версии ${f.version}. Миры и настройки на месте.`); }
}

// ===== Аккаунты в панели =====
async function renderAccounts() {
  const b = $('#tbAcc'); if (!b) return;
  const def = S.accounts.find(a => a.default);
  const head = def ? await Heads.forAccount(def) : null;
  b.innerHTML = `${head ? `<img src="${head}" alt="">` : ico('accounts', 'i24')}<span>${esc(def ? def.name : 'Аккаунты')}</span><i class="tb-mi"></i>`;
}
async function accountsMenu() {
  const items = [];
  if (!S.accounts.length) items.push({ label: 'Аккаунты не добавлены!', disabled: true });
  for (const a of S.accounts) {
    const head = await Heads.forAccount(a);
    items.push({ label: `${a.name}${a.type === 'elyby' ? '' : ' (офлайн)'}${a.status === 'expired' ? ' — войти заново' : ''}`, icon: a.default ? undefined : head || 'accounts', checked: a.default, click: () => call('accounts:setDefault', a.id) });
  }
  items.push({ sep: true });
  items.push({ label: 'Без аккаунта по умолчанию', checked: !S.accounts.some(a => a.default), click: () => call('accounts:setDefault', null) });
  items.push({ sep: true });
  items.push({ label: 'Управление скинами…', icon: 'skin', click: () => call('win:open', 'skins') });
  items.push({ label: 'Управление аккаунтами…', icon: 'accounts', click: () => call('win:open', 'settings', 'accounts') });
  return items;
}

// ===== Фон («кот» в Prism) =====
function renderCat() {
  const c = $('#cat'); if (!c) return;
  const cat = S.settings.cat || {};
  if (!cat.on) { c.hidden = true; return; }
  const src = cat.wall === 'custom' && cat.custom ? cat.custom : `walls/${cat.wall || 'trails'}.jpg`;
  if (c.getAttribute('src') !== src) c.src = src;
  c.style.opacity = (cat.opacity ?? 100) / 100;
  c.dataset.fit = cat.fit || 'fit';
  c.hidden = false;
}

// ===== Новости =====
async function loadNews() {
  try {
    const d = await call('news:get');
    MW.news = d.news || [];
    const n = MW.news[0];
    $('#newsT').textContent = n ? n.title : 'Новостей нет.';
    $('#newsBtn').disabled = !n;
  } catch { $('#newsT').textContent = 'Новостей нет.'; }
}
function openNews(first = true) {
  const n = MW.news[0];
  if (first && n?.link) return call('open:url', n.link);
  call('win:dialog', { type: 'news', title: 'Новости', width: 760, height: 520, resizable: true, news: MW.news.slice(0, 20) });
}

// ===== Статус, прогресс и события игры =====
function setStatus(t) { MW.status = t; $('#stL').textContent = t; }
function clearStatus() { MW.status = ''; $('#stL').textContent = instDescription(selInst()); }
function showProgress(p) {
  const w = $('#stProg'); if (!w) return;
  if (!p) { w.hidden = true; return; }
  w.hidden = false;
  const bar = $('.qprog', w);
  const pct = p.total ? Math.min(100, Math.round((p.current ?? p.done ?? 0) / p.total * 100)) : null;
  bar.classList.toggle('busy', pct == null);
  $('i', bar).style.width = (pct ?? 30) + '%';
  $('span', bar).textContent = pct == null ? '' : pct + '%';
  if (p.task || p.label) setStatus(p.task || p.label);
}
function onLaunchEvent({ id, kind, data }) {
  const name = instById(id)?.name || id;
  if (kind === 'status') setStatus(`${name}: ${data}`);
  if (kind === 'progress') showProgress(data);
  if (kind === 'started') { showProgress(null); MW.running.add(id); setStatus(`${name}: игра запущена`); renderView(); setTimeout(clearStatus, 4000); }
  if (kind === 'gpuwarn') ui.message({ title: 'Игра на встроенной видеокарте', icon: 'warning', text: `${name} запустилась на встроенной видеокарте (${data.now}).\n\nОткрой Параметры Windows → Система → Дисплей → Графика, найди Java и выбери «Высокая производительность» (${data.strong}), потом перезапусти игру.`, buttons: [{ id: 'ok', label: 'OK', def: true }] });
  if (kind === 'closed') {
    MW.running.delete(id); showProgress(null);
    const code = data && typeof data === 'object' ? data.code : data;
    setStatus(code ? `${name}: игра закрылась с ошибкой (код ${code})` : `${name}: игра закрыта`);
    loadInstances().then(renderView);
    setTimeout(clearStatus, 6000);
  }
}
function onUpdateState(st) {
  MW.update = st;
  const b = $('#tbUpdate'); if (!b) return;
  b.hidden = st?.status !== 'ready';
  if (st?.status === 'ready') b.dataset.tip = `Установить OneLauncher ${st.version}`;
  if (st?.status === 'latest' && st.manual) ui.info('Обновления', `У тебя последняя версия OneLauncher (${st.version}).`);
  if (st?.status === 'error') setStatus('Не удалось проверить обновления: ' + st.error);
}
async function installUpdate() {
  const st = MW.update;
  const ok = await ui.confirm('Обновление OneLauncher', `Готова версия ${st?.version || ''}.${st?.notes ? '\n\n' + st.notes : ''}\n\nПерезапустить лаунчер и обновиться?`, { yes: 'Обновить', no: 'Позже', icon: 'information' });
  if (!ok) return;
  const r = await call('update:install');
  if (!r) ui.error('Обновление', 'Сначала закрой игру, потом перезапусти лаунчер.');
}

// ===== Импорт перетаскиванием (zip, mrpack) =====
async function importFile(p) {
  const name = p.split(/[\\/]/).pop();
  const ok = await ui.confirm('Импорт', `Установить сборку из файла «${name}»?`, { yes: 'Установить', no: 'Отмена' });
  if (!ok) return;
  setStatus(`Устанавливаю «${name}»…`);
  const r = await safe(() => call('pack:install', { kind: 'file', path: p }, {}), 'Импорт сборки');
  showProgress(null); clearStatus();
  if (r?.inst) { await loadInstances(); MW.sel = r.inst.id; renderView(); if (r.blocked?.length) editInst(r.inst.id, 'mods'); }
}

// ===== Обработчики =====
function wireMain() {
  const iv = $('#iv');
  $('#tbAdd').onclick = () => call('win:open', 'new');
  $('#tbSettings').onclick = () => call('win:open', 'settings');
  $('#tbFriends').onclick = () => call('win:open', 'friends');
  $('#tbAi').onclick = () => call('win:open', 'ai');
  $('#tbUpdate').onclick = installUpdate;
  $('#tbCat').onclick = async () => { const cat = { ...(S.settings.cat || {}), on: !S.settings.cat?.on }; S.settings = await call('settings:set', { cat }); applyMainSettings(); };
  $('#tbFolders').onclick = e => Menu.under(e.currentTarget, [
    { label: 'Данные лаунчера', click: () => call('open:sub', 'root') },
    { label: 'Журналы лаунчера', click: () => call('open:sub', 'logs') },
    { sep: true },
    { label: 'Сборки', click: () => call('open:sub', 'instances') },
    { label: 'Скачанная Java', click: () => call('open:sub', 'java') },
  ]);
  $('#tbHelp').onclick = e => Menu.under(e.currentTarget, [
    { label: 'Журнал запуска выбранной сборки', icon: 'log', disabled: !selInst(), click: () => editInst(MW.sel, 'log') },
    { label: 'Помощник по вылетам…', icon: 'ai', click: () => call('win:open', 'ai') },
    { sep: true },
    { label: 'Больше новостей…', icon: 'news', click: () => openNews(false) },
    { label: 'Проверить обновления…', icon: 'checkupdate', click: () => call('update:check').then(st => { if (st?.status === 'latest') ui.info('Обновления', `У тебя последняя версия OneLauncher (${st.version}).`); }).catch(e => ui.error('Обновления', e.message)) },
    { label: 'Об OneLauncher', icon: 'about', click: () => call('win:dialog', { type: 'about', title: 'Об OneLauncher', width: 460 }) },
  ]);
  $('#tbAcc').onclick = async e => { const b = e.currentTarget; Menu.under(b, await accountsMenu(), { right: true }); };
  $('#newsBtn').onclick = () => openNews(true);
  $('#moreNews').onclick = () => openNews(false);

  const act = (fn) => () => { const i = selInst(); if (i && !$('#instTb').classList.contains('disabled')) fn(i); };
  $('#tbLaunch').onclick = e => {
    const i = selInst(); if (!i || e.currentTarget.classList.contains('disabled')) return;
    const r = e.currentTarget.getBoundingClientRect();
    if (e.clientX > r.right - 16) Menu.under(e.currentTarget, launchMenu(i)); else launchInst(i.id);
  };
  $('#tbKill').onclick = act(i => call('inst:kill', i.id));
  $('#tbEdit').onclick = act(i => editInst(i.id));
  $('#tbGroup').onclick = act(changeGroup);
  $('#tbFolder').onclick = e => { const i = selInst(); if (i) Menu.under(e.currentTarget, folderMenu(i)); };
  $('#tbExport').onclick = e => { const i = selInst(); if (i) Menu.under(e.currentTarget, exportMenu(i)); };
  $('#tbCopy').onclick = act(copyInst);
  $('#tbDelete').onclick = act(deleteInst);
  $('#tbShortcut').onclick = act(shortcutInst);
  $('#tbIcon').onclick = act(changeIcon);
  // имя сборки меняется двойным кликом (EditableLabel)
  $('#tbName').ondblclick = () => {
    const i = selInst(); if (!i) return;
    const box = $('#tbName');
    box.innerHTML = `<input class="le" value="${esc(i.name)}">`;
    const inp = $('input', box); inp.focus(); inp.select();
    const done = async ok => {
      const v = inp.value.trim(); box.textContent = i.name;
      if (ok && v && v !== i.name) { await safe(() => call('inst:update', i.id, { name: v })); await loadInstances(); renderView(); }
    };
    inp.onkeydown = e => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); };
    inp.onblur = () => done(true);
  };

  iv.addEventListener('mousedown', e => {
    const it = e.target.closest('.iv-item');
    const head = e.target.closest('.iv-head');
    if (head && e.button === 0) {
      const g = head.parentElement.dataset.g;
      const set = new Set(S.settings.collapsed || []);
      set.has(g) ? set.delete(g) : set.add(g);
      call('settings:set', { collapsed: [...set] }).then(s => { S.settings = s; });
      head.parentElement.classList.toggle('collapsed');
      $('.arrow', head).innerHTML = arrowSvg(set.has(g));
      return;
    }
    select(it ? it.dataset.id : null);
  });
  iv.addEventListener('dblclick', e => {
    const it = e.target.closest('.iv-item'); if (!it) return;
    S.settings.editOnDoubleClick ? editInst(it.dataset.id) : launchInst(it.dataset.id);
  });
  iv.addEventListener('contextmenu', e => {
    e.preventDefault();
    const it = e.target.closest('.iv-item');
    if (it) { select(it.dataset.id); Menu.open(instMenu(selInst()), e.clientX, e.clientY); return; }
    const g = e.target.closest('.iv-group')?.dataset.g;
    const items = [{ label: 'Новая сборка…', icon: 'new', click: () => call('win:open', 'new') }];
    if (g) items.push({ sep: true }, { label: 'Переименовать группу', click: () => renameGroup(g) }, { label: 'Удалить группу', click: () => deleteGroup(g) });
    Menu.open(items, e.clientX, e.clientY);
  });
  iv.addEventListener('keydown', e => {
    const i = selInst();
    if (e.key === 'Enter' && i) launchInst(i.id);
    if (e.key === 'Delete' && i) deleteInst(i);
    if (e.key === 'F2' && i) renameInst(i);
    if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      const items = $$('.iv-group:not(.collapsed) .iv-item');
      let k = items.findIndex(x => x.dataset.id === MW.sel);
      const perRow = Math.max(1, Math.floor(($('#ivc').clientWidth - 10) / 105));
      k = k < 0 ? 0 : k + ({ ArrowRight: 1, ArrowLeft: -1, ArrowDown: perRow, ArrowUp: -perRow }[e.key]);
      k = Math.max(0, Math.min(items.length - 1, k));
      if (items[k]) { select(items[k].dataset.id); items[k].scrollIntoView({ block: 'nearest' }); }
    }
  });
  // перетаскивание сборки в другую группу и файлов для импорта
  let dragId = null;
  iv.addEventListener('dragstart', e => { const it = e.target.closest('.iv-item'); if (it) { dragId = it.dataset.id; e.dataTransfer.effectAllowed = 'move'; } });
  iv.addEventListener('dragend', () => { dragId = null; $$('.drop-target').forEach(x => x.classList.remove('drop-target')); });
  iv.addEventListener('dragover', e => {
    e.preventDefault();
    $$('.drop-target').forEach(x => x.classList.remove('drop-target'));
    const g = e.target.closest('.iv-group'); if (g && dragId) g.classList.add('drop-target');
  });
  iv.addEventListener('drop', async e => {
    e.preventDefault();
    $$('.drop-target').forEach(x => x.classList.remove('drop-target'));
    if (dragId) {
      const g = e.target.closest('.iv-group')?.dataset.g ?? '';
      const i = instById(dragId); dragId = null;
      if (i && (i.group || '') !== g) { await call('inst:update', i.id, { group: g }); await loadInstances(); renderView(); }
      return;
    }
    const f = [...e.dataTransfer.files][0];
    if (f && /\.(zip|mrpack)$/i.test(f.name)) importFile(api.filePath(f));
  });
}
async function renameGroup(g) {
  const n = await ui.prompt('Переименовать группу', 'Новое название группы:', g);
  if (n == null || n === g) return;
  for (const i of S.instances.filter(x => (x.group || '') === g)) await call('inst:update', i.id, { group: String(n).trim() });
  await loadInstances(); renderView();
}
async function deleteGroup(g) {
  if (!g) return;
  if (!(await ui.confirm('Удалить группу?', `Группа «${g}» будет удалена, сборки останутся без группы.`, { yes: 'Удалить', no: 'Отмена' }))) return;
  for (const i of S.instances.filter(x => x.group === g)) await call('inst:update', i.id, { group: '' });
  await loadInstances(); renderView();
}
