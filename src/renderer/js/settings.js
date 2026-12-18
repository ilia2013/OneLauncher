// Окно настроек как в Prism: слева страницы (Общие, Оформление, Minecraft, Java, Аккаунты, Сервисы).
'use strict';
const SW = { pages: {}, list: null };
const SET_PAGES = [
  { id: 'general', label: 'Общие', icon: 'settings', render: setGeneral },
  { id: 'appearance', label: 'Оформление', icon: 'appearance', render: setAppearance },
  { id: 'minecraft', label: 'Minecraft', icon: 'minecraft', render: setMinecraft },
  { id: 'java', label: 'Java', icon: 'java', render: setJava },
  { id: 'accounts', label: 'Аккаунты', icon: 'accounts', render: setAccounts },
  { id: 'services', label: 'Сервисы', icon: 'worlds', render: setServices },
];
const setS = async patch => { S.settings = await call('settings:set', patch); return S.settings; };

Routes.settings = async (page = 'general') => {
  document.title = 'Настройки';
  $('#app').innerHTML = `<div class="pagewin"><div class="pc"><div id="sList"></div><div class="pc-main"><div class="pc-header" id="sHead"></div><div class="pc-stack" id="sStack"></div></div></div>
    <div class="pc-buttons"><button class="btn" id="sHelp">Помощь</button><span class="sp"></span><button class="btn def" id="sClose">Закрыть</button></div></div>`;
  const lv = listView({ cls: 'pages', items: SET_PAGES.map(p => ({ id: p.id, label: p.label, icon: p.icon })), onSelect: it => setShow(it.id) });
  $('#sList').replaceWith(lv);
  SW.list = lv;
  $('#sClose').onclick = () => call('win:close');
  $('#sHelp').onclick = () => call('win:open', 'ai');
  lv.select(SET_PAGES.some(p => p.id === page) ? page : 'general');
};
Routes.settings.reroute = page => SW.list?.select(page);
function setShow(id) {
  const p = SET_PAGES.find(x => x.id === id);
  $('#sHead').textContent = p.label;
  $$('#sStack > .page').forEach(x => { x.hidden = x.dataset.p !== id; });
  if (!SW.pages[id]) { const page = el(`<div class="page scroll" data-p="${id}"></div>`); $('#sStack').appendChild(page); SW.pages[id] = page; p.render(page); }
}
const chk = (id, label, on) => `<label class="chk"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}> ${esc(label)}</label>`;
const bindChk = (page, id, key, after) => { $('#' + id, page).onchange = async e => { await setS({ [key]: e.target.checked }); after && after(e.target.checked); }; };

// ===== Общие =====
function setGeneral(page) {
  const s = S.settings;
  page.innerHTML = `
    <div class="gb"><div class="gb-t">Интерфейс</div>
      <div class="row"><label>Сортировка сборок</label>
        <label class="chk"><input type="radio" name="sort" value="name" ${s.instSort === 'name' ? 'checked' : ''}> По названию</label>
        <label class="chk"><input type="radio" name="sort" value="recent" ${s.instSort === 'recent' ? 'checked' : ''}> По последнему запуску</label>
        <label class="chk"><input type="radio" name="sort" value="time" ${s.instSort === 'time' ? 'checked' : ''}> По времени в игре</label></div>
      <div class="row">${chk('gDbl', 'Открывать окно изменения по двойному клику (а не запускать игру)', s.editOnDoubleClick)}</div>
      <div class="row">${chk('gStatus', 'Показывать строку состояния', s.statusBar !== false)}</div>
      <div class="row">${chk('gLock', 'Закрепить панели инструментов', s.lockToolbars)}</div>
    </div>
    <div class="gb"><div class="gb-t">Окно консоли</div>
      <div class="row">${chk('gCon', 'Показывать окно консоли при запуске игры', s.showConsole)}</div>
      <div class="row">${chk('gConErr', 'Показывать окно консоли, если игра вылетела', s.showConsoleError !== false)}</div>
      <div class="row">${chk('gConClose', 'Прятать окно консоли, когда игра закрылась', s.autoCloseConsole)}</div>
    </div>
    <div class="gb"><div class="gb-t">Время в игре</div>
      <div class="row">${chk('gTime', 'Показывать время, сыгранное в сборках', s.showGameTime !== false)}</div>
      <div class="row">${chk('gTotal', 'Показывать общее время игры', s.showGlobalTime !== false)}</div>
    </div>
    <div class="gb"><div class="gb-t">Запуск игры</div>
      <div class="row">${chk('gHide', 'Сворачивать лаунчер, когда игра запущена', s.closeOnLaunch)}</div>
      <div class="row">${chk('gProf', 'Переносить клавиши, звук и графику в новые сборки', s.applyProfile !== false)}</div>
    </div>
    <div class="gb"><div class="gb-t">Папки</div>
      <div class="row"><button class="btn" data-o="root">Данные лаунчера</button><button class="btn" data-o="instances">Сборки</button><button class="btn" data-o="logs">Журналы</button><button class="btn" data-o="java">Java</button></div>
    </div>
    <div class="gb"><div class="gb-t">Обновления</div>
      <div class="row"><button class="btn" id="gUpd">Проверить обновления</button><span class="note" id="gUpdT"></span></div>
    </div>`;
  $$('input[name=sort]', page).forEach(r => r.onchange = () => setS({ instSort: r.value }));
  bindChk(page, 'gDbl', 'editOnDoubleClick'); bindChk(page, 'gStatus', 'statusBar'); bindChk(page, 'gLock', 'lockToolbars');
  bindChk(page, 'gCon', 'showConsole'); bindChk(page, 'gConErr', 'showConsoleError'); bindChk(page, 'gConClose', 'autoCloseConsole');
  bindChk(page, 'gTime', 'showGameTime'); bindChk(page, 'gTotal', 'showGlobalTime'); bindChk(page, 'gHide', 'closeOnLaunch'); bindChk(page, 'gProf', 'applyProfile');
  $$('[data-o]', page).forEach(b => b.onclick = () => call('open:sub', b.dataset.o));
  call('update:state').then(st => { $('#gUpdT', page).textContent = `Установлена версия ${st.current}`; }).catch(() => {});
  $('#gUpd', page).onclick = async () => {
    $('#gUpdT', page).textContent = 'Проверяю…';
    try { const st = await call('update:check'); $('#gUpdT', page).textContent = st.status === 'latest' ? `Последняя версия (${st.version})` : st.status === 'ready' ? `Готова версия ${st.version}, нажми «Обновить» в главном окне` : st.status === 'downloading' ? `Скачиваю версию ${st.version}…` : st.status === 'error' ? 'Ошибка: ' + st.error : ''; }
    catch (e) { $('#gUpdT', page).textContent = e.message; }
  };
}

// ===== Оформление: темы, иконки, фон =====
function setAppearance(page) {
  const s = S.settings;
  const cat = { on: false, wall: 'trails', opacity: 100, fit: 'fit', ...(s.cat || {}) };
  page.innerHTML = `
    <div class="gb"><div class="gb-t">Темы</div>
      <div class="row"><label>Тема:</label><span id="aTheme"></span></div>
      <div class="row"><label>Иконки:</label><span id="aIcons"></span></div>
      <div class="note">Темы «по обоям» сами ставят подходящий фон.</div>
    </div>
    <div class="gb"><div class="gb-t">Фон в списке сборок</div>
      <div class="row">${chk('aCat', 'Показывать фон (кнопка «Мяу» в главном окне)', cat.on)}</div>
      <div class="wall-pick" id="aWalls" style="margin:6px 0"></div>
      <div class="row"><button class="btn" id="aCustom">Своя картинка…</button><label style="min-width:auto;margin-left:12px">Масштаб:</label><span id="aFit"></span></div>
      <div class="row"><label style="min-width:auto">Непрозрачный</label><input type="range" id="aOp" min="0" max="100" style="flex:1"><label style="min-width:auto">Прозрачный</label></div>
    </div>
    <div class="gb"><div class="gb-t">Консоль</div>
      <div class="row"><label>Шрифт консоли:</label><span id="aFont"></span><span id="aSize"></span></div>
    </div>
    <div class="gb"><div class="gb-t">Предпросмотр</div>
      <div class="theme-prev"><div class="cat-prev" id="aPrev"></div><div style="flex:1;display:flex;flex-direction:column;gap:6px">
        <div class="icons-row">${['new', 'viewfolder', 'settings', 'help', 'checkupdate', 'launch', 'instance-settings', 'loadermods', 'worlds', 'screenshots'].map(i => `<button class="btn">${ico(i)}</button>`).join('')}</div>
        <div class="logview" style="height:70px"><div class="l-ol">[OneLauncher] Запуск сборки…</div><div>[Render thread/INFO]: Setting user: Steve</div><div class="l-warn">[main/WARN]: Пример предупреждения</div><div class="l-err">[main/ERROR]: Пример ошибки</div></div>
      </div></div>
    </div>`;
  const themeOpts = Object.entries(THEMES).map(([id, t]) => ({ value: id, label: t.name + (t.wall ? ' (обои)' : '') }));
  const tc = combo(themeOpts, s.uiTheme || 'dark', async v => {
    const patch = { uiTheme: v };
    if (THEMES[v]?.wall) patch.cat = { ...cat, on: true, wall: THEMES[v].wall };
    Object.assign(cat, patch.cat || {});
    await setS(patch); drawWalls(); preview();
  }, { width: 260 });
  $('#aTheme', page).replaceWith(tc);
  const ic = combo([{ value: 'auto', label: 'Под тему' }, { value: 'flat_white', label: 'Material (белые)' }, { value: 'flat', label: 'Material (чёрные)' }], s.iconTheme || 'auto', v => setS({ iconTheme: v }), { width: 260 });
  $('#aIcons', page).replaceWith(ic);
  const fc = combo([{ value: 'fit', label: 'Вписать' }, { value: 'fill', label: 'Заполнить' }, { value: 'stretch', label: 'Растянуть' }], cat.fit, v => saveCat({ fit: v }), { width: 140 });
  $('#aFit', page).replaceWith(fc);
  const fonts = ['Consolas', 'Cascadia Mono', 'Courier New', 'Lucida Console', 'Segoe UI'];
  const fo = combo(fonts, s.consoleFont || 'Consolas', v => setS({ consoleFont: v }), { width: 200 });
  $('#aFont', page).replaceWith(fo);
  const sz = spin(s.consoleSize || 10, { min: 6, max: 24, width: 70 }, v => setS({ consoleSize: v }));
  $('#aSize', page).replaceWith(sz);
  const op = $('#aOp', page); op.value = 100 - (cat.opacity ?? 100);
  op.oninput = debounce(() => saveCat({ opacity: 100 - +op.value }), 120);
  $('#aCat', page).onchange = e => saveCat({ on: e.target.checked });
  $('#aCustom', page).onclick = async () => { const ok = await safe(() => call('wall:pick', 'image')); const w = ok && await call('wall:get'); if (w?.url) saveCat({ on: true, wall: 'custom', custom: w.url }); };
  async function saveCat(p) { Object.assign(cat, p); await setS({ cat: { ...cat } }); $('#aCat', page).checked = cat.on; drawWalls(); preview(); }
  function drawWalls() {
    $('#aWalls', page).innerHTML = Object.entries(WALLS).map(([k, n]) => `<button class="${cat.wall === k ? 'on' : ''}" data-w="${k}" data-tip="${esc(n)}" style="background-image:url('walls/${k}-t.jpg')"></button>`).join('')
      + (cat.custom ? `<button class="${cat.wall === 'custom' ? 'on' : ''}" data-w="custom" data-tip="Своя картинка" style="background-image:url('${esc(cat.custom)}')"></button>` : '');
    $$('#aWalls button', page).forEach(b => b.onclick = () => saveCat({ on: true, wall: b.dataset.w }));
  }
  function preview() {
    const src = cat.wall === 'custom' ? cat.custom : `walls/${cat.wall}-t.jpg`;
    $('#aPrev', page).style.backgroundImage = cat.on && src ? `url("${src}")` : 'none';
    $('#aPrev', page).style.opacity = cat.on ? (cat.opacity ?? 100) / 100 : 1;
  }
  drawWalls(); preview();
}

// ===== Minecraft =====
function setMinecraft(page) {
  const s = S.settings;
  page.innerHTML = `
    <div class="gb"><div class="gb-t">Окно игры</div>
      <div class="row">${chk('mFull', 'Запускать Minecraft на весь экран', s.fullscreen)}</div>
      <div class="row"><label>Размер окна:</label><span id="mW"></span>×<span id="mH"></span><span>пикселей</span></div>
    </div>
    <div class="gb"><div class="gb-t">Производительность</div>
      <div class="row">${chk('mGpu', 'Игра на мощной видеокарте (для ноутбуков с двумя видеокартами)', s.gpuHigh !== false)}</div>
      <div class="note">Лаунчер просит Windows запускать Java на дискретной видеокарте NVIDIA или AMD вместо встроенной.</div>
    </div>
`;
  bindChk(page, 'mFull', 'fullscreen'); bindChk(page, 'mGpu', 'gpuHigh');
  const w = spin(s.width || 1280, { min: 320, max: 7680, width: 80 }, v => setS({ width: v }));
  const h = spin(s.height || 720, { min: 240, max: 4320, width: 80 }, v => setS({ height: v }));
  $('#mW', page).replaceWith(w); $('#mH', page).replaceWith(h);
}

// ===== Java =====
function setJava(page) {
  const s = S.settings;
  page.innerHTML = `
    <div class="gb"><div class="gb-t">Установка Java</div>
      <div class="row"><label>Путь к Java:</label><input class="le" id="jPath" style="flex:1" spellcheck="false" placeholder="Автоматически: лаунчер сам скачает нужную версию"><button class="btn" id="jClear">Авто</button></div>
      <div class="note">Оставь пустым: для каждой версии Minecraft лаунчер скачает подходящую Java (8, 17 или 21+).</div>
    </div>
    <div class="gb"><div class="gb-t">Память</div>
      <div class="row"><label>Минимум (-Xms):</label><span id="jMin"></span></div>
      <div class="row"><label>Максимум (-Xmx):</label><span id="jMax"></span><button class="btn" id="jAuto">Подобрать сам</button></div>
      <div class="note" id="jNote"></div>
    </div>
    <div class="gb"><div class="gb-t">Аргументы Java</div>
      <textarea class="le" id="jArgs" rows="4" style="width:100%" spellcheck="false" placeholder="Пусто: лаунчер подберёт быстрые настройки сборщика мусора сам"></textarea>
    </div>`;
  const jp = $('#jPath', page); jp.value = s.javaPath || '';
  jp.onchange = () => setS({ javaPath: jp.value.trim() });
  $('#jClear', page).onclick = () => { jp.value = ''; setS({ javaPath: '' }); };
  const ja = $('#jArgs', page); ja.value = s.jvmArgs || '';
  ja.oninput = debounce(() => setS({ jvmArgs: ja.value.trim() }), 400);
  call('sys:info').then(sys => {
    const total = sys?.totalMb || 8192;
    const mn = spin(s.ramMin || 512, { min: 256, max: total, step: 128, suffix: ' МиБ', width: 120 }, v => setS({ ramMin: v }));
    const mx = spin(s.ramMax || sys.autoMb || 4096, { min: 512, max: total, step: 128, suffix: ' МиБ', width: 120 }, v => setS({ ramMax: v }));
    $('#jMin', page).replaceWith(mn); $('#jMax', page).replaceWith(mx);
    $('#jNote', page).textContent = `В компьютере ${Math.round(total / 1024)} ГБ. ${s.ramMax ? '' : `Сейчас лаунчер сам даёт игре ${sys.autoMb} МиБ.`}`;
    $('#jAuto', page).onclick = async () => { await setS({ ramMax: 0, ramMin: 0 }); mx.value = sys.autoMb; mn.value = 512; $('#jNote', page).textContent = `Лаунчер сам даёт игре ${sys.autoMb} МиБ.`; };
  });
}

// ===== Аккаунты (AccountListPage + Ely.by) =====
function setAccounts(page) {
  page.classList.remove('scroll');
  let accs = [];
  const tree = treeView({
    columns: [
      { label: 'Ник', html: r => `<img class="row-ic" data-head="${esc(r.id)}" src="${monogram(r.name)}">${esc(r.name)}${r.default ? ' <b>(по умолчанию)</b>' : ''}` },
      { label: 'Тип', value: r => r.type === 'elyby' ? 'Ely.by' : 'Офлайн', width: 90 },
      { label: 'Состояние', value: r => r.type === 'offline' ? 'готов' : r.status === 'expired' ? 'нужно войти заново' : 'вошёл', width: 150 },
    ],
    key: r => r.id, multi: false, sortable: false,
    onSelect: sel => sync(sel[0]),
    onActivate: r => call('accounts:setDefault', r.id).then(load),
    empty: 'Аккаунтов нет. Добавь Ely.by или офлайн-аккаунт.',
  });
  const bar = wideBar([
    { label: 'Добавить Ely.by', click: addEly },
    { label: 'Добавить офлайн', click: addOffline },
    { id: 'refresh', label: 'Обновить', click: refresh },
    { id: 'remove', label: 'Удалить', click: remove },
    { id: 'def', label: 'По умолчанию', click: () => act('accounts:setDefault') },
    { id: 'nodef', label: 'Без умолчания', click: () => call('accounts:setDefault', null).then(load) },
    { id: 'up', label: 'Вверх', click: () => act('accounts:move', -1) },
    { id: 'down', label: 'Вниз', click: () => act('accounts:move', 1) },
    '-',
    { label: 'Управление скинами', click: () => call('win:open', 'skins') },
    { label: 'Регистрация на Ely.by', click: () => call('accounts:register') },
  ]);
  const note = el('<div class="note" style="margin-top:6px">Ely.by: бесплатный аккаунт со своим скином, который видят другие игроки на серверах с Ely.by. Офлайн: просто ник для одиночной игры и серверов без проверки лицензии.</div>');
  const main = el('<div class="rp-main"></div>'); main.append(tree, note);
  const wrap = el('<div class="respage"></div>'); wrap.append(main, bar);
  page.appendChild(wrap);
  function sync(a) {
    ['refresh', 'remove', 'def', 'up', 'down'].forEach(k => bar.enable(k, !!a));
    bar.enable('refresh', a?.type === 'elyby');
  }
  async function load() {
    accs = await call('accounts:list').catch(() => []);
    tree.setRows(accs); sync(tree.selected()[0]);
    for (const a of accs) Heads.forAccount(a).then(src => { const img = $(`img[data-head="${CSS.escape(a.id)}"]`, tree); if (img && src) { img.src = src; img.style.imageRendering = 'pixelated'; } });
  }
  async function act(ch, arg) { const a = tree.selected()[0]; if (!a) return; await safe(() => call(ch, a.id, arg)); await load(); tree.select([a.id]); }
  async function addEly() { const r = await call('win:dialog', { type: 'ely', title: 'Вход в Ely.by', width: 420 }); if (r) { Heads.clear(); await load(); tree.select([r.id]); } }
  async function addOffline() { const r = await call('win:dialog', { type: 'offline', title: 'Офлайн-ник', width: 380 }); if (r) { await load(); tree.select([r.id]); } }
  async function refresh() {
    const a = tree.selected()[0]; if (!a) return;
    try { await call('accounts:refresh', a.id); ui.info('Ely.by', `Аккаунт ${a.name} в порядке.`); }
    catch (e) {
      if (await ui.confirm('Ely.by', `${e.message}\n\nВойти заново сейчас?`, { yes: 'Войти', no: 'Отмена', icon: 'warning' })) addEly();
    }
    load();
  }
  async function remove() {
    const a = tree.selected()[0]; if (!a) return;
    if (!(await ui.confirm('Удалить аккаунт?', `Удалить аккаунт «${a.name}» из лаунчера?${a.type === 'elyby' ? ' Сам аккаунт на ely.by останется.' : ''}`, { yes: 'Удалить', no: 'Отмена', icon: 'warning' }))) return;
    await safe(() => call('accounts:remove', a.id)); load();
  }
  api.on('accounts:changed', () => load());
  load();
}

// ===== Сервисы: ключи CurseForge и Claude =====
function setServices(page) {
  const s = S.settings;
  page.innerHTML = `
    <div class="gb"><div class="gb-t">CurseForge</div>
      <div class="row"><label>Свой ключ API:</label><input class="le" id="vCf" type="password" style="flex:1" spellcheck="false" placeholder="Пусто: встроенный ключ OneLauncher"></div>
      <div class="note">Нужен для поиска модов и модпаков на CurseForge. Встроенного ключа обычно хватает.</div>
    </div>
    <div class="gb"><div class="gb-t">Помощник (Claude)</div>
      <div class="row"><label>Ключ Claude API:</label><input class="le" id="vAi" type="password" style="flex:1" spellcheck="false" placeholder="sk-ant-…"></div>
      <div class="row"><label>Модель:</label><span id="vModel"></span></div>
      <div class="row">${chk('vFix', 'Исправлять вылеты автоматически', s.autoFix)}</div>
      <div class="note">Без ключа помощник работает по встроенным правилам. С ключом он собирает сборки по описанию и разбирает редкие вылеты. Ключ хранится только на этом компьютере.</div>
    </div>
    <div class="gb"><div class="gb-t">Discord</div>
      <div class="row"><label>Application ID:</label><input class="le" id="vDisc" style="flex:1" spellcheck="false" placeholder="Не обязательно"></div>
      <div class="note" id="vDiscT">Если указать ID приложения Discord, в профиле будет видно, во что ты играешь.</div>
    </div>`;
  const dc = $('#vDisc', page); dc.value = s.discordId || ''; dc.onchange = async () => { await setS({ discordId: dc.value.trim() }); const d = await call('discord:status').catch(() => null); if (d?.enabled) $('#vDiscT', page).textContent = d.connected ? 'Подключено к Discord.' : 'Discord не запущен или ID неверный.'; };
  const cf = $('#vCf', page); cf.value = s.cfApiKey || ''; cf.onchange = () => setS({ cfApiKey: cf.value.trim() });
  const ai = $('#vAi', page); ai.value = s.claudeKey || ''; ai.onchange = () => setS({ claudeKey: ai.value.trim() });
  const models = [{ value: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (быстро)' }, { value: 'claude-opus-5-5', label: 'Claude Opus 5.5 (умнее)' }, { value: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (дешевле)' }];
  const mc = combo(models, s.aiModel || 'claude-sonnet-5-5', v => setS({ aiModel: v }), { width: 260 });
  $('#vModel', page).replaceWith(mc);
  bindChk(page, 'vFix', 'autoFix');
}
