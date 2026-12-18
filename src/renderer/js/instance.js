// Окно сборки («Окно консоли» в Prism): слева список страниц, справа страница, снизу «Запустить / Закрыть игру / Закрыть».
'use strict';
const IW = { id: null, inst: null, page: null, pages: {}, log: [], logView: null, running: false, crash: null };

const INST_PAGES = [
  { id: 'log', label: 'Журнал Minecraft', icon: 'log', render: pageLog },
  { id: 'version', label: 'Версия', icon: 'minecraft', render: pageVersion },
  { id: 'modpack', label: 'Модпак', icon: 'centralmods', render: pageModpack, when: i => !!i.pack },
  { id: 'mods', label: 'Моды', icon: 'loadermods', render: p => pageResources(p, 'mods'), when: i => i.loader && i.loader !== 'vanilla' },
  { id: 'resourcepacks', label: 'Наборы ресурсов', icon: 'resourcepacks', render: p => pageResources(p, 'resourcepacks') },
  { id: 'shaderpacks', label: 'Наборы шейдеров', icon: 'shaderpacks', render: p => pageResources(p, 'shaderpacks') },
  { id: 'notes', label: 'Заметки', icon: 'notes', render: pageNotes },
  { id: 'worlds', label: 'Миры', icon: 'worlds', render: pageWorlds },
  { id: 'servers', label: 'Серверы', icon: 'server', render: pageServers },
  { id: 'screenshots', label: 'Скриншоты', icon: 'screenshots', render: pageScreenshots },
  { id: 'settings', label: 'Настройки', icon: 'instance-settings', render: pageInstSettings },
  { id: 'otherlogs', label: 'Другие журналы', icon: 'log', render: pageOtherLogs },
];

async function reloadInst() {
  const list = await call('inst:list');
  IW.inst = list.find(i => i.id === IW.id) || IW.inst;
  IW.running = !!IW.inst?.running;
  return IW.inst;
}

Routes.inst = async (id, page = 'version') => {
  IW.id = id;
  await reloadInst();
  if (!IW.inst) { $('#app').innerHTML = '<div class="dlg">Сборка не найдена.</div>'; return; }
  const app = $('#app');
  app.innerHTML = `
    <div class="pagewin">
      <div class="pc"><div id="pcList"></div><div class="pc-main"><div class="pc-header" id="pcHead"></div><div class="pc-stack" id="pcStack"></div></div></div>
      <div class="pc-buttons">
        <button class="btn" id="bHelp">Помощь</button><span class="sp"></span>
        <span class="splitbtn"><button class="btn" id="bLaunch">Запустить</button><button class="btn arrow" id="bLaunchM"></button></span>
        <button class="btn" id="bKill">Закрыть игру</button>
        <button class="btn" id="bClose">Закрыть</button>
      </div>
    </div>`;
  const pages = INST_PAGES.filter(p => !p.when || p.when(IW.inst));
  const lv = listView({ cls: 'pages', items: pages.map(p => ({ id: p.id, label: p.label, icon: p.icon })), onSelect: it => showPage(it.id) });
  $('#pcList').replaceWith(lv);
  IW.list = lv;
  $('#bClose').onclick = () => call('win:close');
  $('#bHelp').onclick = () => call('win:open', 'ai');
  $('#bLaunch').onclick = () => instLaunch();
  $('#bLaunchM').onclick = async e => {
    const accs = await call('accounts:list');
    Menu.under(e.currentTarget, [
      ...accs.map(a => ({ label: `Запустить как ${a.name}${a.type === 'elyby' ? ' (Ely.by)' : ''}`, checked: a.default, radio: true, click: async () => { await call('accounts:setDefault', a.id); instLaunch(); } })),
      ...(accs.length ? [{ sep: true }] : []),
      { label: 'Безопасный режим', click: () => instLaunch({ safe: true }) },
    ]);
  };
  $('#bKill').onclick = () => call('inst:kill', IW.id);
  updateInstButtons();
  api.on('launch:event', onInstEvent);
  api.on('instances:changed', () => reloadInst().then(() => IW.inst && updateInstButtons()));
  showPage(pages.some(p => p.id === page) ? page : 'version');
  // журнал прошлого запуска
  try { const t = await call('logs:read', id); if (t) { IW.log = t.split('\n'); IW.logView?.reload(); } } catch {}
};
Routes.inst.reroute = (id, page) => { if (id === IW.id && page) IW.list.select(page); };

function updateInstButtons() {
  $('#bLaunch').disabled = IW.running; $('#bLaunchM').disabled = IW.running;
  $('#bKill').disabled = !IW.running;
  document.title = `Окно консоли для ${IW.inst.name}`;
  call('win:title', document.title);
}
async function instLaunch(extra) {
  if (!(await ensureAccount(IW.inst))) return;
  IW.crash = null; IW.logView?.crash(null);
  IW.log = []; IW.logView?.reload();
  if (IW.page !== 'log') IW.list.select('log');
  try { await call('inst:launch', IW.id, extra || null); } catch (e) { ui.error('Не удалось запустить игру', e.message); }
}
function onInstEvent({ id, kind, data }) {
  if (id !== IW.id) return;
  if (kind === 'log') { const lines = String(data).split('\n'); IW.log.push(...lines); if (IW.log.length > 60000) IW.log.splice(0, IW.log.length - 50000); IW.logView?.append(lines); }
  if (kind === 'status') IW.logView?.status(data);
  if (kind === 'started') { IW.running = true; updateInstButtons(); IW.logView?.status(''); }
  if (kind === 'closed') {
    IW.running = false; updateInstButtons(); IW.logView?.status('');
    const code = data && typeof data === 'object' ? data.code : data;
    if (code) { IW.crash = typeof data === 'object' ? data : { code }; IW.logView?.crash(IW.crash); }
    reloadInst();
  }
}

function showPage(id) {
  const p = INST_PAGES.find(x => x.id === id); if (!p) return;
  IW.page = id;
  $('#pcHead').innerHTML = `${esc(p.label)}`;
  const stack = $('#pcStack');
  $$('.page', stack).forEach(x => { x.hidden = true; });
  if (!IW.pages[id]) {
    const page = el(`<div class="page" data-p="${id}"></div>`);
    stack.appendChild(page);
    IW.pages[id] = page;
    p.render(page);
  } else { IW.pages[id].hidden = false; IW.pages[id].onShow && IW.pages[id].onShow(); }
  if (IW.list.current()?.id !== id) IW.list.select(id);
}

// ===== Журнал Minecraft =====
function logClass(l) {
  if (/^\[OneLauncher/.test(l)) return 'l-ol';
  if (/\/FATAL\]|\bFATAL\b/.test(l)) return 'l-fatal';
  if (/\/ERROR\]|\bERROR\b|Exception|^\s+at |^Caused by/.test(l)) return 'l-err';
  if (/\/WARN\]|\bWARN\b/.test(l)) return 'l-warn';
  if (/\/DEBUG\]|\/TRACE\]/.test(l)) return 'l-debug';
  return '';
}
function pageLog(page) {
  page.innerHTML = `
    <div class="logpage">
      <div class="infoframe" id="crashBox" hidden style="flex-direction:column"></div>
      <div class="log-bar">
        <label class="chk"><input type="checkbox" id="lTrack" checked> Обновлять</label>
        <label class="chk"><input type="checkbox" id="lWrap" checked> Переносить строки</label>
        <label class="chk"><input type="checkbox" id="lColor" checked> Раскрашивать</label>
        <span id="lStatus" class="note" style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:center"></span>
        <button class="btn" id="lCopy">Копировать</button>
        <button class="btn" id="lFile">Файл журнала</button>
        <button class="btn" id="lClear">Очистить</button>
      </div>
      <div class="logview" id="lView" tabindex="0"></div>
      <div class="log-bar"><label class="chk"><input type="checkbox" id="lSteps"> Только шаги лаунчера</label><input class="le" id="lFind" spellcheck="false" placeholder="Поиск"><button class="btn" id="lFindB">Найти</button><span class="tb-sep" style="height:23px;margin:0"></span><button class="btn" id="lBottom">Вниз</button></div>
    </div>`;
  const view = $('#lView', page);
  let color = true, steps = false;
  const line = l => (color ? `<div class="${logClass(l)}">${esc(l) || ' '}</div>` : `<div>${esc(l) || ' '}</div>`);
  const filt = ls => steps ? ls.filter(l => /^\[OneLauncher/.test(l)) : ls;
  const atBottom = () => view.scrollHeight - view.scrollTop - view.clientHeight < 30;
  const scroll = () => { if ($('#lTrack', page).checked) view.scrollTop = view.scrollHeight; };
  IW.logView = {
    reload() { view.innerHTML = filt(IW.log.slice(-20000)).map(line).join(''); scroll(); },
    append(lines) {
      const keep = atBottom() || $('#lTrack', page).checked;
      view.insertAdjacentHTML('beforeend', filt(lines).map(line).join(''));
      while (view.childElementCount > 25000) view.firstElementChild.remove();
      if (keep) scroll();
    },
    status(t) { $('#lStatus', page).textContent = t || (IW.running ? 'Игра запущена' : ''); },
    crash(c) { renderCrash($('#crashBox', page), c); },
  };
  IW.logView.reload();
  if (IW.crash) IW.logView.crash(IW.crash);
  $('#lCopy', page).onclick = () => call('clipboard:write', IW.log.join('\n'));
  $('#lFile', page).onclick = () => call('logs:reveal', IW.id);
  $('#lClear', page).onclick = () => { IW.log = []; view.innerHTML = ''; };
  $('#lBottom', page).onclick = () => { view.scrollTop = view.scrollHeight; };
  $('#lWrap', page).onchange = e => view.classList.toggle('nowrap', !e.target.checked);
  $('#lColor', page).onchange = e => { color = e.target.checked; IW.logView.reload(); };
  $('#lSteps', page).onchange = e => { steps = e.target.checked; IW.logView.reload(); };
  let lastFind = -1;
  const find = () => {
    const q = $('#lFind', page).value.trim().toLowerCase(); if (!q) return;
    const rows = [...view.children];
    $$('mark', view).forEach(m => m.replaceWith(m.textContent));
    for (let k = 1; k <= rows.length; k++) {
      const i = (lastFind + k) % rows.length;
      if (rows[i].textContent.toLowerCase().includes(q)) {
        lastFind = i; $('#lTrack', page).checked = false;
        const t = rows[i].textContent, at = t.toLowerCase().indexOf(q);
        rows[i].innerHTML = esc(t.slice(0, at)) + `<mark>${esc(t.slice(at, at + q.length))}</mark>` + esc(t.slice(at + q.length));
        rows[i].scrollIntoView({ block: 'center' }); return;
      }
    }
  };
  $('#lFindB', page).onclick = find;
  $('#lFind', page).onkeydown = e => { if (e.key === 'Enter') find(); };
  IW.logView.status('');
}

// Вылет: причина и помощник по исправлению
async function renderCrash(box, c) {
  if (!c) { box.hidden = true; box.innerHTML = ''; return; }
  box.hidden = false;
  box.innerHTML = `<div style="display:flex;align-items:center;gap:8px">${MSG_ICONS.critical.replace('class="mi"', 'width="24" height="24"')}
    <div style="flex:1"><b>Игра вылетела (код ${esc(String(c.code))})</b><div class="note">${esc(c.reason || 'Причину покажет разбор ниже.')}</div></div>
    ${c.crash?.file ? '<button class="btn" id="cRep">Отчёт о краше</button>' : ''}<button class="btn def" id="cDoc">Разобрать вылет</button><button class="btn" id="cRun">Запустить снова</button></div>
    <div id="cList" style="margin-top:6px"></div>`;
  $('#cRep', box) && ($('#cRep', box).onclick = () => call('open:file', c.crash.file));
  $('#cRun', box).onclick = () => instLaunch();
  $('#cDoc', box).onclick = async () => {
    const list = $('#cList', box);
    list.innerHTML = '<div class="qprog busy"><i></i></div><div class="note" style="margin-top:3px">Читаю отчёт о краше и журнал…</div>';
    let res;
    try { res = await call('doctor:diagnose', IW.id, IW.log.slice(-1500).join('\n')); }
    catch (e) { list.innerHTML = `<div class="err">Не получилось разобрать: ${esc(e.message)}</div>`; return; }
    const describe = a => ({ install: `поставить ${a.id}`, update: `обновить ${a.id}`, disable: `выключить ${a.id}`, 'disable-file': `выключить ${a.file}`, ram: `память ${a.mb} МБ`, 'java-auto': 'Java автоматически' })[a.type] || a.type;
    list.innerHTML = res.problems.map((p, i) => `<label class="chk" style="align-items:flex-start;margin:4px 0">${p.actions.length ? `<input type="checkbox" data-i="${i}" checked style="margin-top:2px">` : ''}<span><b>${esc(p.title)}</b><br><span class="note">${esc(p.detail)}</span>${p.actions.length ? `<br><span class="note">Сделаю: ${esc(p.actions.map(describe).join(', '))}</span>` : ''}</span></label>`).join('')
      + '<div style="display:flex;gap:6px;margin-top:6px"><button class="btn def" id="cFix">Исправить</button></div>';
    const chosen = () => $$('input[data-i]:checked', list).flatMap(x => res.problems[+x.dataset.i].actions);
    $('#cFix', list).disabled = !chosen().length;
    list.onchange = () => { $('#cFix', list).disabled = !chosen().length; };
    $('#cFix', list).onclick = async () => {
      try {
        const r = await call('doctor:fix', IW.id, chosen());
        list.insertAdjacentHTML('beforeend', `<div style="margin-top:6px"><b>${r.done.length ? 'Готово:' : 'Ничего не изменилось'}</b> ${esc(r.done.join(', '))}${r.failed.length ? `<div class="err">${esc(r.failed.join(', '))}</div>` : ''}</div>`);
        $('#cFix', list).disabled = true;
      } catch (e) { ui.error('Исправление', e.message); }
    };
  };
}

// ===== Версия (компоненты сборки) =====
function pageVersion(page) {
  const rows = () => {
    const i = IW.inst;
    const r = [{ id: 'mc', name: 'Minecraft', version: i.mcVersion, icon: 'minecraft' }];
    if (i.loader && i.loader !== 'vanilla') r.push({ id: 'loader', name: LOADER_NAME[i.loader] || i.loader, version: i.loaderVersion || 'последняя', icon: 'loadermods' });
    if (i.pack) r.push({ id: 'pack', name: `Модпак: ${i.pack.name || i.name}`, version: i.pack.version || '', icon: 'centralmods' });
    return r;
  };
  const tree = treeView({
    columns: [{ label: 'Название', html: r => `${ico(r.icon)} ${esc(r.name)}` }, { label: 'Версия', key: 'version', width: 220 }],
    rows: rows(), multi: false, sortable: false, alternate: true,
    onSelect: s => { bar.enable('change', !!s[0] && s[0].id !== 'pack'); bar.enable('remove', s[0]?.id === 'loader'); },
    onActivate: r => r.id !== 'pack' && changeVersion(r.id),
  });
  const filter = el('<input class="le" placeholder="Поиск" spellcheck="false">');
  const bar = wideBar([
    { id: 'change', label: 'Сменить версию', click: () => { const s = tree.selected()[0]; changeVersion(s ? s.id : 'mc'); } },
    { id: 'remove', label: 'Удалить', click: removeLoader },
    '-',
    { id: 'loader', label: 'Установить загрузчик', click: () => changeVersion('loader') },
    '-',
    { label: 'Открыть .minecraft', click: () => call('inst:open', IW.id, '') },
    { label: 'Обновить', click: async () => { await reloadInst(); tree.setRows(rows()); } },
  ]);
  bar.enable('remove', false);
  page.appendChild(el('<div class="respage"><div class="rp-main"></div></div>'));
  $('.rp-main', page).append(tree, filter);
  $('.respage', page).appendChild(bar);
  filter.oninput = () => tree.setRows(rows().filter(r => (r.name + r.version).toLowerCase().includes(filter.value.toLowerCase())));

  async function changeVersion(which) {
    const i = IW.inst;
    if (IW.running) return ui.error('Версия', 'Сначала закрой игру.');
    const r = await call('win:dialog', { type: 'version', title: which === 'mc' ? 'Выбор версии Minecraft' : 'Выбор загрузчика модов', mode: which, mcVersion: i.mcVersion, loader: i.loader, loaderVersion: i.loaderVersion, width: 620, height: 480, resizable: true });
    if (!r) return;
    const patch = which === 'mc' ? { mcVersion: r.mcVersion, ...(i.loader !== 'vanilla' ? { loaderVersion: null } : {}) } : { loader: r.loader, loaderVersion: r.loaderVersion || null };
    if (which === 'mc' && i.loader !== 'vanilla' && r.mcVersion !== i.mcVersion && !(await ui.confirm('Сменить версию', `Сменить Minecraft ${i.mcVersion} на ${r.mcVersion}? Моды могут перестать работать: им нужна своя версия под каждую версию игры.`, { yes: 'Сменить', no: 'Отмена', icon: 'warning' }))) return;
    await safe(() => call('inst:update', IW.id, patch));
    await reloadInst(); tree.setRows(rows());
  }
  async function removeLoader() {
    if (!(await ui.confirm('Удалить загрузчик', `Убрать ${LOADER_NAME[IW.inst.loader]} из сборки? Моды перестанут загружаться.`, { yes: 'Удалить', no: 'Отмена', icon: 'warning' }))) return;
    await safe(() => call('inst:update', IW.id, { loader: 'vanilla', loaderVersion: null }));
    await reloadInst(); tree.setRows(rows());
  }
}

// ===== Моды / ресурспаки / шейдеры =====
const RES_KIND = {
  mods: { what: 'моды', dl: 'Скачать моды', type: 'mod' },
  resourcepacks: { what: 'наборы ресурсов', dl: 'Скачать наборы', type: 'resourcepack' },
  shaderpacks: { what: 'шейдеры', dl: 'Скачать шейдеры', type: 'shader' },
};
function pageResources(page, folder) {
  const K = RES_KIND[folder];
  let all = [];
  const tree = treeView({
    columns: [
      { label: 'Название', html: r => `${r.icon ? `<img class="row-ic" src="${esc(iconSrc(r.icon, r.title || r.name))}" onerror="this.style.visibility='hidden'">` : ''}${esc(r.title || r.name.replace(/\.disabled$/, ''))}`, sortKey: r => (r.title || r.name).toLowerCase() },
      { label: 'Версия', value: r => r.version || '', width: 110 },
      { label: 'Изменён', value: r => fmtDate(r.mtime), sortKey: r => r.mtime, width: 118 },
      { label: 'Размер', value: r => r.dir ? '' : fmtSize(r.size), sortKey: r => r.size, width: 70 },
    ],
    key: r => r.name, rows: [], check: { get: r => r.enabled, set: (r, v) => toggle([r], v) },
    onSelect: sel => { info.set(sel.length === 1 ? { name: sel[0].title || sel[0].name, icon: sel[0].icon, desc: `${sel[0].name}${sel[0].version ? ' · ' + sel[0].version : ''}${sel[0].fromModrinth ? ' · с Modrinth' : ''}` } : null); syncBar(sel); },
    onActivate: r => toggle([r], !r.enabled),
    onContext: (e, sel) => Menu.open([
      { label: 'Включить', disabled: !sel.length, click: () => toggle(sel, true) },
      { label: 'Выключить', disabled: !sel.length, click: () => toggle(sel, false) },
      { label: 'Удалить', disabled: !sel.length, click: () => remove(sel) },
      { sep: true },
      { label: 'Показать в папке', click: () => call('inst:open', IW.id, folder) },
    ], e.clientX, e.clientY),
    empty: `Здесь пока нет ничего. Нажми «${K.dl}» или перетащи файлы сюда.`,
  });
  const info = infoFrame();
  const counts = el('<span>0 установлено, 0 включено</span>');
  const filter = el('<input class="le" placeholder="Поиск" spellcheck="false">');
  const blockedBox = el('<div class="infoframe" hidden style="flex-direction:column;gap:4px"></div>');
  const bar = wideBar([
    { id: 'dl', label: K.dl, click: () => call('win:open', 'download', `${IW.id}/${folder}`) },
    folder === 'mods' ? { id: 'upd', label: 'Проверить обновления', click: checkUpdates } : null,
    { id: 'add', label: 'Добавить файл', click: async () => { const r = await safe(() => call('inst:addLocal', IW.id, folder)); if (r?.length) load(); } },
    '-',
    { id: 'rm', label: 'Удалить', click: () => remove(tree.selected()) },
    { id: 'on', label: 'Включить', click: () => toggle(tree.selected(), true) },
    { id: 'off', label: 'Выключить', click: () => toggle(tree.selected(), false) },
    '-',
    { id: 'folder', label: 'Открыть папку', click: () => call('inst:open', IW.id, folder) },
    folder === 'mods' ? { id: 'cfg', label: 'Открыть настройки', click: () => call('inst:open', IW.id, 'config') } : null,
  ]);
  const syncBar = sel => { ['rm', 'on', 'off'].forEach(k => bar.enable(k, sel.length > 0)); };
  syncBar([]);
  const main = el('<div class="rp-main"></div>');
  main.append(blockedBox, counts, tree, info, filter);
  const wrap = el('<div class="respage"></div>'); wrap.append(main, bar);
  page.appendChild(wrap);

  async function load() {
    try { all = await call('inst:files', IW.id, folder); } catch { all = []; }
    if (folder === 'mods') { all = all.filter(f => /\.(jar|zip)(\.disabled)?$/i.test(f.name)); showBlocked(); }
    apply();
  }
  // моды из сборки, которые надо скачать со страницы CurseForge (автор запретил лаунчеры)
  async function showBlocked() {
    await reloadInst();
    const have = new Set(all.map(f => f.name.replace(/\.disabled$/, '')));
    const need = (IW.inst.blocked || []).filter(b => !have.has(b.file));
    blockedBox.hidden = !need.length;
    if (!need.length) return;
    blockedBox.innerHTML = `<b>Скачай вручную (${need.length}):</b><span class="note">Авторы этих модов запретили скачивание из лаунчеров. Нажми «Скачать», на открывшейся странице нажми Download, и файл сам попадёт в сборку.</span>` + need.map((b, k) => `<div style="display:flex;align-items:center;gap:6px"><span style="flex:1">${esc(b.name)} <span class="note">${esc(b.file)}</span></span><button class="btn" data-k="${k}">Скачать</button></div>`).join('');
    $$('[data-k]', blockedBox).forEach(btn => btn.onclick = async () => {
      btn.disabled = true; btn.textContent = 'Жду загрузку…';
      try { await call('cf:manual', IW.id, need[+btn.dataset.k]); load(); }
      catch (e) { btn.disabled = false; btn.textContent = 'Скачать'; if (!/закрыто/.test(e.message)) ui.error('Загрузка', e.message); }
    });
  }
  function apply() {
    const q = filter.value.trim().toLowerCase();
    tree.setRows(q ? all.filter(r => (r.title + ' ' + r.name).toLowerCase().includes(q)) : all);
    counts.textContent = `${all.length} установлено, ${all.filter(f => f.enabled).length} включено`;
  }
  async function toggle(list, on) {
    for (const r of list) if (r.enabled !== on) { try { await call('inst:toggleFile', IW.id, folder, r.name); } catch (e) { ui.error('Ошибка', e.message); break; } }
    load();
  }
  async function remove(list) {
    if (!list.length) return;
    if (!(await ui.confirm('Удалить?', list.length === 1 ? `Удалить «${list[0].title || list[0].name}»?` : `Удалить выбранные файлы (${list.length})?`, { yes: 'Удалить', no: 'Отмена', icon: 'warning' }))) return;
    for (const r of list) await call('inst:removeFile', IW.id, folder, r.name).catch(() => {});
    load();
  }
  async function checkUpdates() {
    bar.enable('upd', false);
    try {
      const ups = await call('inst:checkUpdates', IW.id);
      if (!ups?.length) { ui.info('Обновления модов', 'Все моды с Modrinth уже последних версий.'); return; }
      const ok = await ui.confirm('Обновления модов', `Можно обновить (${ups.length}):\n\n${ups.slice(0, 25).map(u => `• ${u.title || u.file}: ${u.from || ''} → ${u.to || u.version || ''}`).join('\n')}${ups.length > 25 ? '\n…' : ''}\n\nОбновить?`, { yes: 'Обновить', no: 'Отмена', icon: 'information' });
      if (ok) { await call('inst:applyUpdates', IW.id, ups); load(); }
    } catch (e) { ui.error('Обновления модов', e.message); }
    finally { bar.enable('upd', true); }
  }
  filter.oninput = apply;
  page.addEventListener('dragover', e => e.preventDefault());
  page.addEventListener('drop', async e => {
    e.preventDefault();
    const files = [...e.dataTransfer.files].map(f => api.filePath(f)).filter(Boolean);
    if (!files.length) return;
    await safe(() => call('inst:importFiles', IW.id, folder, files));
    load();
  });
  page.onShow = load;
  load();
}

// ===== Модпак (ManagedPackPage): откуда сборка и обновления =====
function pageModpack(page) {
  page.classList.add('scroll');
  const draw = async () => {
    await reloadInst();
    const p = IW.inst.pack || {};
    const src = p.featured ? 'Сборки OneLauncher' : { modrinth: 'Modrinth', curseforge: 'CurseForge', file: 'файл', code: 'код друга' }[p.source] || p.source || 'неизвестно';
    page.innerHTML = `<div class="gb"><div class="gb-t">Модпак</div>
        <div class="row"><label>Название:</label><span>${esc(p.name || IW.inst.name)}</span></div>
        <div class="row"><label>Источник:</label><span>${esc(src)}</span></div>
        <div class="row"><label>Версия:</label><span>${esc(p.version || 'не указана')}</span></div>
      </div>
      <div class="gb"><div class="gb-t">Обновление</div>
        <div class="row"><button class="btn" id="mpCheck">Проверить обновления</button><span class="note" id="mpNote"></span></div>
        <div id="mpUpd"></div>
        <div class="note">Перед обновлением лаунчер делает копию миров. Свои моды и настройки остаются.</div>
      </div>`;
    $('#mpCheck', page).onclick = check;
  };
  async function check() {
    const note = $('#mpNote', page), box = $('#mpUpd', page);
    note.textContent = 'Проверяю…'; box.innerHTML = '';
    const p = IW.inst.pack || {};
    try {
      if (p.featured) {
        const f = (await call('featured:list')).find(x => x.id === p.featured);
        if (!f || !f.update) { note.textContent = 'Установлена последняя версия.'; return; }
        note.textContent = `Есть версия ${f.version}.`;
        box.innerHTML = `<div class="row"><span>${esc(f.tagline || '')}</span><button class="btn def" id="mpGo">Обновить до ${esc(f.version)}</button></div>`;
        $('#mpGo', box).onclick = async () => { if (IW.running) return ui.error('Модпак', 'Сначала закрой игру.'); note.textContent = 'Обновляю…'; if (await safe(() => call('featured:update', f.id))) { note.textContent = `Обновлено до ${f.version}.`; draw(); } };
        return;
      }
      if (p.source !== 'modrinth') { note.textContent = 'Для этого модпака обновления не проверяются.'; return; }
      const u = await call('pack:check', IW.id);
      if (!u) { note.textContent = 'Установлена последняя версия.'; return; }
      note.textContent = `Есть версия ${u.version}.`;
      box.innerHTML = `<div class="logview" style="height:120px;font:12px var(--font);white-space:pre-wrap">${esc(u.changelog || 'Без списка изменений.')}</div><div class="row"><button class="btn def" id="mpGo">Обновить до ${esc(u.version)}</button></div>`;
      $('#mpGo', box).onclick = async () => { if (IW.running) return ui.error('Модпак', 'Сначала закрой игру.'); note.textContent = 'Обновляю…'; if (await safe(() => call('pack:update', IW.id, u.versionId))) { note.textContent = `Обновлено до ${u.version}.`; draw(); } };
    } catch (e) { note.textContent = 'Ошибка: ' + e.message; }
  }
  page.onShow = draw;
  draw();
}

// ===== Заметки =====
function pageNotes(page) {
  page.innerHTML = '<textarea class="le" style="flex:1;font:12px var(--font)" spellcheck="false" placeholder="Заметки к сборке: что установлено, на каком сервере играешь, пароли от сундуков…"></textarea>';
  const t = $('textarea', page);
  t.value = IW.inst.notes || '';
  t.oninput = debounce(() => call('inst:update', IW.id, { notes: t.value }), 500);
}

// ===== Миры =====
function pageWorlds(page) {
  let all = [];
  const tree = treeView({
    columns: [
      { label: 'Название', html: r => `${r.icon ? `<img class="row-ic24" src="${esc(r.icon)}">` : ico('worlds')} ${esc(r.name)}` },
      { label: 'Последняя игра', value: r => fmtDate(r.mtime), sortKey: r => r.mtime, width: 150 },
      { label: 'Размер', value: r => r.size ? fmtSize(r.size) : '', width: 90, sortKey: r => r.size },
    ],
    key: r => r.name, multi: false,
    onSelect: s => ['del', 'copy', 'reveal', 'backup'].forEach(k => bar.enable(k, !!s[0])),
    onActivate: r => call('inst:open', IW.id, 'saves/' + r.name),
    empty: 'Миров пока нет. Зайди в игру и создай мир или нажми «Добавить».',
  });
  const bar = wideBar([
    { label: 'Добавить', click: async () => { const r = await safe(() => call('inst:addLocal', IW.id, 'saves')); if (r?.length) load(); } },
    { label: 'Скачать карту…', click: () => call('win:open', 'download', `${IW.id}/saves`) },
    { label: 'Из обычного Minecraft…', click: importOfficial },
    '-',
    { id: 'del', label: 'Удалить', click: del },
    { id: 'backup', label: 'Резервные копии…', click: backups },
    '-',
    { id: 'reveal', label: 'Открыть мир в папке', click: () => { const s = tree.selected()[0]; if (s) call('inst:open', IW.id, 'saves/' + s.name); } },
    { label: 'Открыть папку миров', click: () => call('inst:open', IW.id, 'saves') },
    { label: 'Обновить', click: () => load() },
  ]);
  ['del', 'copy', 'reveal', 'backup'].forEach(k => bar.enable(k, false));
  const wrap = el('<div class="respage"><div class="rp-main"></div></div>');
  $('.rp-main', wrap).appendChild(tree); wrap.appendChild(bar); page.appendChild(wrap);
  async function load() { try { all = (await call('inst:files', IW.id, 'saves')).filter(f => f.dir); } catch { all = []; } tree.setRows(all); }
  async function del() {
    const s = tree.selected()[0]; if (!s) return;
    if (!(await ui.confirm('Удалить мир?', `Мир «${s.name}» будет перемещён в корзину.`, { yes: 'Удалить', no: 'Отмена', icon: 'warning' }))) return;
    await safe(() => call('inst:deleteFile', IW.id, 'saves/' + s.name)); load();
  }
  async function importOfficial() {
    const list = await safe(() => call('saves:official'));
    if (!list) return;
    if (!list.length) return ui.info('Миры', 'В обычном Minecraft (.minecraft/saves) миров не найдено.');
    const r = await ui.form({ title: 'Перенести мир', fields: [{ id: 'w', label: 'Мир:', type: 'combo', options: list.map((w, i) => ({ value: String(i), label: w.name })), value: '0' }], ok: 'Перенести' });
    if (!r) return;
    await safe(() => call('saves:import', IW.id, list[+r.w].path)); load();
  }
  async function backups() {
    const list = await safe(() => call('backup:list', IW.id));
    if (!list) return;
    const r = await call('win:dialog', { type: 'message', title: 'Резервные копии', icon: 'information', text: list.length ? `Копии миров:\n\n${list.slice(0, 12).map(b => `• ${b.name || b.file} (${fmtDate(b.time || b.mtime)})`).join('\n')}` : 'Копий пока нет. Лаунчер делает их сам после игры, или создай сейчас.', buttons: [{ id: 'make', label: 'Создать копию сейчас', def: true }, ...(list.length ? [{ id: 'restore', label: 'Восстановить последнюю' }, { id: 'open', label: 'Открыть папку' }] : []), { id: 'close', label: 'Закрыть' }] });
    if (r === 'make') { await safe(() => call('backup:create', IW.id, tree.selected()[0]?.name)); ui.info('Резервные копии', 'Копия создана.'); }
    if (r === 'restore' && list[0] && await ui.confirm('Восстановить', 'Заменить текущие миры последней копией?', { yes: 'Восстановить', no: 'Отмена', icon: 'warning' })) { await safe(() => call('backup:restore', IW.id, list[0].file)); load(); }
    if (r === 'open' && list[0]) call('backup:reveal', IW.id, list[0].file);
  }
  page.onShow = load;
  load();
}

// ===== Серверы и свой сервер =====
function pageServers(page) {
  let list = [];
  const tree = treeView({
    columns: [
      { label: 'Название', key: 'name' },
      { label: 'Адрес', key: 'address', width: 200 },
      { label: 'Пинг', value: r => r.ping == null ? '…' : r.ping < 0 ? 'нет ответа' : `${r.ping} мс${r.players ? ` · ${r.players}` : ''}`, width: 140, sortKey: r => r.ping ?? 99999 },
    ],
    key: r => r.id, multi: false,
    onSelect: s => ['rm', 'join', 'edit'].forEach(k => bar.enable(k, !!s[0])),
    onActivate: join,
    empty: 'Серверов нет. Нажми «Добавить».',
  });
  const bar = wideBar([
    { label: 'Добавить', click: () => edit() },
    { id: 'edit', label: 'Изменить', click: () => edit(tree.selected()[0]) },
    { id: 'rm', label: 'Удалить', click: remove },
    '-',
    { id: 'join', label: 'Зайти', click: () => join(tree.selected()[0]) },
    { label: 'Обновить', click: load },
    '-',
    { label: 'Свой сервер…', click: ownServer },
  ]);
  ['rm', 'join', 'edit'].forEach(k => bar.enable(k, false));
  const wrap = el('<div class="respage"><div class="rp-main"></div></div>');
  $('.rp-main', wrap).appendChild(tree); wrap.appendChild(bar); page.appendChild(wrap);
  async function load() {
    try { list = (await call('servers:list')).filter(s => !s.inst || s.inst === IW.id); } catch { list = []; }
    tree.setRows(list);
    for (const sv of list) call('servers:ping', sv.address).then(p => { sv.ping = p?.ms ?? p?.ping ?? (p ? 0 : -1); sv.players = p?.players ? `${p.players.online}/${p.players.max}` : ''; tree.refresh(); }).catch(() => { sv.ping = -1; tree.refresh(); });
  }
  async function edit(sv) {
    const r = await ui.form({ title: sv ? 'Изменить сервер' : 'Добавить сервер', width: 380, fields: [{ id: 'name', label: 'Название:', value: sv?.name || '' }, { id: 'address', label: 'Адрес:', value: sv?.address || '', placeholder: 'mc.example.com' }], ok: 'Сохранить' });
    if (!r || !r.address.trim()) return;
    const all = await call('servers:list');
    const item = { id: sv?.id || String(Date.now()), name: r.name.trim() || r.address.trim(), address: r.address.trim(), inst: IW.id };
    await call('servers:save', sv ? all.map(x => (x.id === sv.id ? item : x)) : [item, ...all]);
    load();
  }
  async function remove() {
    const sv = tree.selected()[0]; if (!sv) return;
    if (!(await ui.confirm('Удалить сервер?', `Удалить «${sv.name}» из списка?`, { yes: 'Удалить', no: 'Отмена' }))) return;
    const all = await call('servers:list'); await call('servers:save', all.filter(x => x.id !== sv.id)); load();
  }
  function join(sv) { if (sv) instLaunch({ join: sv.address }); }
  async function ownServer() {
    const st = await call('server:state').catch(() => null);
    const running = st && st.running;
    const r = await call('win:dialog', { type: 'message', title: 'Свой сервер', icon: 'information',
      text: running ? `Сервер запущен${st.address ? `.\nАдрес для друзей: ${st.address}` : ''}.` : 'Лаунчер может запустить сервер этой сборки в один клик: друзья заходят по адресу, моды у всех одинаковые.',
      buttons: running ? [{ id: 'copy', label: 'Скопировать адрес', def: true }, { id: 'stop', label: 'Остановить' }, { id: 'close', label: 'Закрыть' }] : [{ id: 'start', label: 'Запустить сервер', def: true }, { id: 'close', label: 'Закрыть' }] });
    if (r === 'start') { const res = await safe(() => call('server:start', IW.id, {})); if (res) ui.info('Свой сервер', `Сервер запускается.${res.address ? `\nАдрес для друзей: ${res.address}` : ''}`); }
    if (r === 'stop') await safe(() => call('server:stop'));
    if (r === 'copy' && st.address) call('clipboard:write', st.address);
  }
  page.onShow = load;
  load();
}

// ===== Скриншоты =====
function pageScreenshots(page) {
  let all = [], sel = null;
  const wrap = el('<div class="respage"><div class="rp-main"><div class="qview shots" tabindex="0"></div></div></div>');
  const grid = $('.shots', wrap);
  const bar = wideBar([
    { id: 'open', label: 'Открыть', click: () => sel && call('shots:reveal', sel.path) },
    { id: 'copy', label: 'Копировать картинку', click: () => sel && call('shots:copy', sel.path) },
    { id: 'del', label: 'Удалить', click: del },
    '-',
    { label: 'Открыть папку', click: () => call('inst:open', IW.id, 'screenshots') },
    { label: 'Обновить', click: load },
  ]);
  wrap.appendChild(bar); page.appendChild(wrap);
  const sync = () => ['open', 'copy', 'del'].forEach(k => bar.enable(k, !!sel));
  async function load() {
    try { all = (await call('shots:all')).filter(s => s.inst === IW.id); } catch { all = []; }
    sel = null; sync();
    grid.innerHTML = all.length ? all.map((s, i) => `<div class="shot" data-i="${i}"><img src="${esc(s.url || s.src || ('file:///' + String(s.path).replace(/\\/g, '/')))}" loading="lazy"><span>${esc(s.name || String(s.path).split(/[\\/]/).pop())}</span></div>`).join('') : '<div class="qview-empty">Скриншотов нет. В игре жми F2.</div>';
  }
  grid.addEventListener('mousedown', e => { const s = e.target.closest('.shot'); $$('.shot', grid).forEach(x => x.classList.toggle('sel', x === s)); sel = s ? all[+s.dataset.i] : null; sync(); });
  grid.addEventListener('dblclick', () => sel && call('shots:reveal', sel.path));
  async function del() {
    if (!sel || !(await ui.confirm('Удалить скриншот?', 'Скриншот будет перемещён в корзину.', { yes: 'Удалить', no: 'Отмена' }))) return;
    await safe(() => call('shots:delete', sel.path)); load();
  }
  page.onShow = load;
  load();
}

// ===== Настройки сборки =====
function pageInstSettings(page) {
  const i = IW.inst;
  const save = patch => call('inst:update', IW.id, patch).then(r => { IW.inst = { ...IW.inst, ...r }; });
  const w = i.window || {};
  const general = el(`<div>
    <button class="btn" id="sGlobal" style="margin:2px 0 6px">Открыть общие настройки</button>
    <div class="gb checkable${w.override ? '' : ' off'}" id="gWin"><div class="gb-t"><input type="checkbox" id="wOv" ${w.override ? 'checked' : ''}> Окно игры</div>
      <div class="row"><label class="chk"><input type="checkbox" id="wFull" ${w.fullscreen ? 'checked' : ''}> Запускать Minecraft на весь экран</label></div>
      <div class="row"><label>Размер окна:</label><span id="wW"></span>×<span id="wH"></span><span>пикселей</span></div>
    </div>
    <div class="gb"><div class="gb-t">Аккаунт</div>
      <div class="row"><label>Играть под аккаунтом:</label><span id="accSel"></span></div>
      <div class="note">Можно выбрать отдельный аккаунт для этой сборки, например Ely.by для сервера и офлайн-ник для одиночной игры.</div>
    </div>
    <div class="gb"><div class="gb-t">Время в игре</div>
      <div class="row"><label>Сыграно:</label><span>${esc(prettyDuration(i.playTime || 0))}</span></div>
      <div class="row"><label>Последний запуск:</label><span>${esc(i.lastPlayed ? fmtDate(i.lastPlayed) : 'ещё не запускалась')}</span></div>
    </div>
  </div>`);
  const java = el(`<div>
    <div class="gb checkable${i.javaPath ? '' : ' off'}"><div class="gb-t"><input type="checkbox" id="jOv" ${i.javaPath ? 'checked' : ''}> Java</div>
      <div class="row"><label>Путь к Java:</label><input class="le" id="jPath" style="flex:1" spellcheck="false" placeholder="Автоматически (лаунчер скачает нужную)"></div>
    </div>
    <div class="gb checkable${i.ramMax ? '' : ' off'}"><div class="gb-t"><input type="checkbox" id="mOv" ${i.ramMax ? 'checked' : ''}> Память</div>
      <div class="row"><label>Минимум (-Xms):</label><span id="mMin"></span></div>
      <div class="row"><label>Максимум (-Xmx):</label><span id="mMax"></span></div>
      <div class="note" id="mNote"></div>
    </div>
    <div class="gb checkable${i.jvmArgs ? '' : ' off'}"><div class="gb-t"><input type="checkbox" id="aOv" ${i.jvmArgs ? 'checked' : ''}> Аргументы Java</div>
      <textarea class="le" id="jArgs" rows="4" style="width:100%" spellcheck="false"></textarea>
    </div>
  </div>`);
  const extra = el(`<div>
    <div class="gb"><div class="gb-t">Оптимизация</div>
      <div class="row"><button class="btn" id="xOpt">Оптимизировать сборку…</button><span class="note">Поставит проверенные моды на FPS для этой версии.</span></div>
      <div class="row"><button class="btn" id="xGfx">Подобрать графику</button><span class="note">Настроит дальность прорисовки и графику под твой компьютер.</span></div>
    </div>
    <div class="gb"><div class="gb-t">Общие настройки игры</div>
      <div class="row"><button class="btn" id="xProf">Сохранить настройки этой сборки как общие</button></div>
      <div class="note">Клавиши, звук и графика переносятся в новые сборки.</div>
    </div>
  </div>`);
  const t = tabs([{ label: 'Общие', content: general }, { label: 'Java', content: java }, { label: 'Дополнительно', content: extra }]);
  page.appendChild(t);
  $('#sGlobal', general).onclick = () => call('win:open', 'settings', 'minecraft');
  const ww = spin(+w.width || S.settings.width || 1280, { min: 320, max: 7680, width: 80 }, v => saveWin({ width: v }));
  const wh = spin(+w.height || S.settings.height || 720, { min: 240, max: 4320, width: 80 }, v => saveWin({ height: v }));
  $('#wW', general).replaceWith(ww); $('#wH', general).replaceWith(wh);
  const saveWin = p => save({ window: { ...(IW.inst.window || {}), override: $('#wOv', general).checked, fullscreen: $('#wFull', general).checked, width: ww.value, height: wh.value, ...p } });
  $('#wOv', general).onchange = e => { $('#gWin', general).classList.toggle('off', !e.target.checked); saveWin({}); };
  $('#wFull', general).onchange = () => saveWin({});
  call('accounts:list').then(accs => {
    const c = combo([{ value: '', label: 'Аккаунт по умолчанию' }, ...accs.map(a => ({ value: a.id, label: `${a.name}${a.type === 'elyby' ? ' (Ely.by)' : ' (офлайн)'}` }))], i.account || '', v => save({ account: v || null }), { width: 260 });
    $('#accSel', general).replaceWith(c);
  });
  // Java и память
  const jp = $('#jPath', java); jp.value = i.javaPath || '';
  jp.onchange = () => save({ javaPath: $('#jOv', java).checked ? jp.value.trim() : '' });
  $('#jOv', java).onchange = e => { e.target.closest('.gb').classList.toggle('off', !e.target.checked); save({ javaPath: e.target.checked ? jp.value.trim() : '' }); };
  call('sys:info').then(sys => {
    const total = sys?.totalMb || 8192;
    const mmin = spin(i.ramMin || 512, { min: 256, max: total, step: 128, suffix: ' МиБ', width: 120 }, () => saveMem());
    const mmax = spin(i.ramMax || Math.min(4096, total), { min: 512, max: total, step: 128, suffix: ' МиБ', width: 120 }, () => saveMem());
    $('#mMin', java).replaceWith(mmin); $('#mMax', java).replaceWith(mmax);
    $('#mNote', java).textContent = `В компьютере ${Math.round(total / 1024)} ГБ памяти. Для модпаков обычно хватает 4–6 ГБ.`;
    const saveMem = () => save($('#mOv', java).checked ? { ramMin: mmin.value, ramMax: mmax.value } : { ramMin: 0, ramMax: 0 });
    $('#mOv', java).onchange = e => { e.target.closest('.gb').classList.toggle('off', !e.target.checked); saveMem(); };
  });
  const ja = $('#jArgs', java); ja.value = i.jvmArgs || '';
  ja.oninput = debounce(() => save({ jvmArgs: $('#aOv', java).checked ? ja.value.trim() : '' }), 400);
  $('#aOv', java).onchange = e => { e.target.closest('.gb').classList.toggle('off', !e.target.checked); save({ jvmArgs: e.target.checked ? ja.value.trim() : '' }); };
  $('#xOpt', extra).onclick = async () => { const r = await safe(() => call('inst:optimize', IW.id)); if (r) ui.info('Оптимизация', r.added?.length ? `Поставлено: ${r.added.join(', ')}` : 'Всё нужное уже стоит.'); };
  $('#xGfx', extra).onclick = async () => { const r = await safe(() => call('gfx:auto', IW.id)); if (r) ui.info('Графика', r.summary || 'Готово.'); };
  $('#xProf', extra).onclick = async () => { if (await safe(() => call('profile:save', IW.id))) ui.info('Общие настройки', 'Сохранено. Новые сборки получат эти клавиши и настройки.'); };
}

// ===== Другие журналы =====
function pageOtherLogs(page) {
  page.innerHTML = `<div class="logpage"><div class="log-bar"><span id="oSel"></span><button class="btn" id="oDel">Удалить</button><button class="btn" id="oCopy">Копировать</button><button class="btn" id="oOpen">Открыть папку</button><button class="btn" id="oRef">Обновить</button></div><div class="logview" id="oView"></div></div>`;
  let files = [], cur = '';
  const view = $('#oView', page);
  const c = combo([], '', v => { cur = v; show(); }, { width: 300 });
  $('#oSel', page).replaceWith(c);
  async function load() {
    const logs = await call('inst:files', IW.id, 'logs').catch(() => []);
    const crashes = await call('inst:files', IW.id, 'crash-reports').catch(() => []);
    files = [...logs.filter(f => !f.dir).map(f => ({ value: 'logs/' + f.name, label: f.name, mtime: f.mtime })), ...crashes.filter(f => !f.dir).map(f => ({ value: 'crash-reports/' + f.name, label: 'краш: ' + f.name, mtime: f.mtime }))].sort((a, b) => b.mtime - a.mtime);
    if (!files.some(f => f.value === cur)) cur = files[0]?.value || '';
    c.setOptions(files, cur); show();
  }
  async function show() {
    if (!cur) { view.textContent = 'Журналов пока нет.'; return; }
    try { const t = await call('inst:readText', IW.id, cur); view.innerHTML = t.split('\n').slice(-20000).map(l => `<div class="${logClass(l)}">${esc(l) || ' '}</div>`).join(''); view.scrollTop = view.scrollHeight; }
    catch (e) { view.textContent = e.message; }
  }
  $('#oDel', page).onclick = async () => { if (cur && await ui.confirm('Удалить журнал?', cur, { yes: 'Удалить', no: 'Отмена' })) { await safe(() => call('inst:deleteFile', IW.id, cur)); load(); } };
  $('#oCopy', page).onclick = () => call('clipboard:write', view.innerText);
  $('#oOpen', page).onclick = () => call('inst:open', IW.id, 'logs');
  $('#oRef', page).onclick = load;
  page.onShow = load;
  load();
}
