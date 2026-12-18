// Окно «Новая сборка» как NewInstanceDialog в Prism: сверху название, группа и иконка, слева источники.
'use strict';
const NI = { name: '', nameTouched: false, group: '', iconPath: null, page: null, pages: {}, task: null };

// Выбор версии Minecraft и загрузчика (CustomPage в Prism). Используется и в окне «Версия».
function versionPicker({ mc = null, loader = 'vanilla', loaderVersion = null, showMc = true, showLoader = true, onChange } = {}) {
  const st = { mc, loader, loaderVersion, versions: null };
  const root = el('<div style="display:flex;flex-direction:column;gap:8px;flex:1;min-height:0"></div>');
  const fire = () => onChange && onChange({ ...st });
  // версии Minecraft
  const mcBox = el(`<div class="vsel"><div class="vfilter"><b>Фильтр</b>
      <label class="chk"><input type="checkbox" data-t="release" checked> Релизы</label>
      <label class="chk"><input type="checkbox" data-t="snapshot"> Снапшоты</label>
      <label class="chk"><input type="checkbox" data-t="old_beta"> Беты</label>
      <label class="chk"><input type="checkbox" data-t="old_alpha"> Альфы</label>
      <span class="sp"></span><button class="btn" data-r>Обновить</button></div></div>`);
  const mcTree = treeView({
    columns: [{ label: 'Версия', key: 'id' }, { label: 'Выпущена', value: r => r.date ? new Date(r.date).toLocaleDateString('ru-RU') : '', sortKey: r => r.date, width: 110 }, { label: 'Тип', value: r => ({ release: 'Релиз', snapshot: 'Снапшот', old_beta: 'Бета', old_alpha: 'Альфа' })[r.type] || r.type, width: 90 }],
    key: r => r.id, multi: false, sortable: false,
    onSelect: s => { if (s[0] && s[0].id !== st.mc) { st.mc = s[0].id; st.loaderVersion = null; fire(); loadLoader(); } },
  });
  mcBox.prepend(mcTree);
  const types = () => new Set($$('.vfilter input:checked', mcBox).map(x => x.dataset.t));
  const showVersions = () => {
    const t = types();
    const rows = (st.versions || []).filter(v => t.has(v.type) || v.id === st.mc);
    mcTree.setRows(rows);
    if (st.mc) { mcTree.select([st.mc]); requestAnimationFrame(() => $('tr.sel', mcTree)?.scrollIntoView({ block: 'center' })); }
  };
  async function loadVersions() {
    mcTree.setRows([]);
    try { st.versions = await call('mc:versions'); } catch (e) { st.versions = []; ui.error('Версии Minecraft', e.message); }
    if (!st.mc) st.mc = st.versions.find(v => v.type === 'release')?.id || null;
    showVersions(); fire(); loadLoader();
  }
  $$('.vfilter input', mcBox).forEach(x => x.onchange = showVersions);
  $('[data-r]', mcBox).onclick = loadVersions;
  // загрузчик модов
  const ldBox = el(`<div class="vsel" style="flex:0.8"><div class="vfilter"><b>Загрузчик модов</b>
      ${[['vanilla', 'Нет'], ['neoforge', 'NeoForge'], ['forge', 'Forge'], ['fabric', 'Fabric'], ['quilt', 'Quilt']].map(([k, n]) => `<label class="chk"><input type="radio" name="ld" value="${k}" ${k === st.loader ? 'checked' : ''}> ${n}</label>`).join('')}
      <span class="sp"></span><button class="btn" data-r>Обновить</button></div></div>`);
  const ldTree = treeView({
    columns: [{ label: 'Версия', key: 'version' }, { label: '', value: r => r.stable ? '' : 'тестовая', width: 90 }],
    key: r => r.version, multi: false, sortable: false, empty: '',
    onSelect: s => { if (s[0]) { st.loaderVersion = s[0].version; fire(); } },
  });
  ldBox.prepend(ldTree);
  async function loadLoader() {
    if (!showLoader) return;
    const empty = $('.qview-empty', ldTree);
    if (st.loader === 'vanilla' || !st.mc) { ldTree.setRows([]); empty.hidden = false; empty.textContent = st.loader === 'vanilla' ? 'Загрузчик не выбран' : ''; return; }
    ldTree.setRows([]); empty.hidden = false; empty.textContent = 'Загружаю версии…';
    const want = st.mc + st.loader;
    let list = [];
    try { list = await call('mc:loaderVersions', st.loader, st.mc); } catch {}
    if (want !== st.mc + st.loader) return;
    ldTree.setRows(list);
    empty.hidden = !!list.length; empty.textContent = `${LOADER_NAME[st.loader]} нет для Minecraft ${st.mc}`;
    const pick = list.find(v => v.version === st.loaderVersion) || list.find(v => v.stable) || list[0];
    if (pick) { st.loaderVersion = pick.version; ldTree.select([pick.version]); }
    else st.loaderVersion = null;
    fire();
  }
  $$('input[name=ld]', ldBox).forEach(x => x.onchange = () => { st.loader = x.value; st.loaderVersion = null; fire(); loadLoader(); });
  $('[data-r]', ldBox).onclick = loadLoader;
  if (showMc) root.appendChild(mcBox);
  if (showMc && showLoader) root.appendChild(el('<div class="hline"></div>'));
  if (showLoader) root.appendChild(ldBox);
  if (showMc) loadVersions(); else loadLoader();
  root.state = st;
  return root;
}

// Диалог смены версии из окна сборки
DIALOGS.version = (root, spec, done) => {
  root.style.cssText = 'height:100vh;padding:9px';
  const picker = versionPicker({ mc: spec.mcVersion, loader: spec.mode === 'loader' ? (spec.loader === 'vanilla' ? 'fabric' : spec.loader) : spec.loader, loaderVersion: spec.loaderVersion, showMc: spec.mode === 'mc', showLoader: spec.mode !== 'mc' });
  root.appendChild(picker);
  root.appendChild(buttonsRow([{ id: 'ok', label: 'OK', def: true }, { id: 'cancel', label: 'Отмена' }], id => {
    if (id !== 'ok') return done(null);
    const st = picker.state;
    if (spec.mode === 'mc' && !st.mc) return;
    done({ mcVersion: st.mc, loader: st.loader, loaderVersion: st.loaderVersion });
  }));
};

const NI_PAGES = [
  { id: 'custom', label: 'Своя', icon: 'minecraft', render: niCustom },
  { id: 'import', label: 'Импорт', icon: 'viewfolder', render: niImport },
  { id: 'onelauncher', label: 'Сборки OneLauncher', icon: 'star', render: niFeatured },
  { id: 'modrinth', label: 'Modrinth', icon: 'centralmods', render: p => niPacks(p, 'modrinth') },
  { id: 'curseforge', label: 'CurseForge', icon: 'centralmods', render: p => niPacks(p, 'curseforge') },
];

Routes.new = async (start = 'custom') => {
  document.title = 'Новая сборка';
  const insts = await call('inst:list').catch(() => []);
  const groups = [...new Set(insts.map(i => i.group).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ru'));
  $('#app').innerHTML = `
    <div class="newinst">
      <div class="ni-top">
        <button class="ni-icon" id="niIcon" data-tip="Выбрать иконку"><img id="niIconImg" alt=""></button>
        <label>Название:</label><input class="le" id="niName" spellcheck="false">
        <label>Группа:</label><span id="niGroup"></span>
      </div>
      <div class="hline"></div>
      <div class="ni-body"><div id="niList"></div><div class="ni-page" id="niStack"></div></div>
      <div class="dlg" style="padding:0"><div class="buttons" style="padding:0"><button class="btn left" id="niHelp">Помощь</button><span id="niProg" style="flex:1"></span><button class="btn def" id="niOk">OK</button><button class="btn" id="niCancel">Отмена</button></div></div>
    </div>`;
  const g = combo(groups, '', v => { NI.group = v; }, { editable: true, placeholder: '' });
  g.style.width = '100%';
  $('#niGroup').replaceWith(g);
  const nameIn = $('#niName');
  nameIn.oninput = () => { NI.name = nameIn.value; NI.nameTouched = true; };
  $('#niIcon').onclick = async () => { const p = await call('dialog:pick', 'image').catch(() => null); if (p) { NI.iconPath = p.path; $('#niIconImg').src = p.url; } };
  $('#niCancel').onclick = () => call('win:close');
  $('#niHelp').onclick = () => call('win:open', 'ai');
  $('#niOk').onclick = () => NI.task && NI.task();
  const lv = listView({ cls: 'pages', items: NI_PAGES.map(p => ({ id: p.id, label: p.label, icon: p.icon })), onSelect: it => niShow(it.id) });
  $('#niList').replaceWith(lv);
  NI.list = lv;
  setNiIcon(null);
  lv.select(NI_PAGES.some(p => p.id === start) ? start : 'custom');
};
function setNiIcon(src, name) { $('#niIconImg').src = src || monogram(name || NI.name || '?'); }
function setNiName(n) { if (!NI.nameTouched) { NI.name = n; $('#niName').value = n; if (!NI.iconPath && !NI.iconUrl) setNiIcon(null, n); } }
function niShow(id) {
  NI.page = id;
  const stack = $('#niStack');
  $$('.page', stack).forEach(x => { x.hidden = true; });
  const p = NI_PAGES.find(x => x.id === id);
  $('#niOk').disabled = false;
  if (!NI.pages[id]) { const page = el('<div class="page"></div>'); page.appendChild(el(`<div class="pc-header">${esc(p.label)}</div>`)); stack.appendChild(page); NI.pages[id] = page; p.render(page); }
  else { NI.pages[id].hidden = false; NI.pages[id].activate && NI.pages[id].activate(); }
}
function niProgress(text, pct) {
  const box = $('#niProg');
  if (text == null) { box.innerHTML = ''; return; }
  box.innerHTML = `<div style="display:flex;align-items:center;gap:6px;padding-right:6px"><span class="note" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:260px">${esc(text)}</span><span class="qprog${pct == null ? ' busy' : ''}" style="flex:1"><i style="width:${pct ?? 30}%"></i></span></div>`;
}
api.on('pack:progress', p => { if (document.body.dataset.win === 'new') niProgress(p.task || 'Установка…', p.total ? Math.round((p.current ?? p.done ?? 0) / p.total * 100) : null); });
async function niDone(inst, blocked) {
  niProgress(null);
  if (blocked?.length) {
    await ui.message({ title: 'Нужно скачать вручную', icon: 'warning', text: `Авторы этих модов запретили скачивание из лаунчеров:\n\n${blocked.map(b => '• ' + (b.name || b.file)).join('\n')}\n\nОткрой «Моды» в окне сборки, там будут кнопки для загрузки со страниц модов.`, buttons: [{ id: 'ok', label: 'OK', def: true }] });
    call('win:open', 'inst', `${inst.id}/mods`);
  }
  call('win:close');
}
const busy = on => { $('#niOk').disabled = on; $('#niCancel').disabled = on; };

// ===== Своя сборка (ваниль + загрузчик) =====
function niCustom(page) {
  const picker = versionPicker({ onChange: st => setNiName(st.mc ? `${st.mc}${st.loader !== 'vanilla' ? ' ' + LOADER_NAME[st.loader] : ''}` : '') });
  page.appendChild(picker);
  const task = async () => {
    const st = picker.state;
    if (!st.mc) return ui.error('Новая сборка', 'Выбери версию Minecraft.');
    if (st.loader !== 'vanilla' && !st.loaderVersion) return ui.error('Новая сборка', `Для Minecraft ${st.mc} нет ${LOADER_NAME[st.loader]}.`);
    busy(true);
    const r = await safe(() => call('inst:create', { name: (NI.name || st.mc).trim(), mcVersion: st.mc, loader: st.loader, loaderVersion: st.loaderVersion, iconPath: NI.iconPath, group: NI.group }));
    busy(false);
    if (r) niDone(r);
  };
  page.activate = () => { NI.task = task; };
  page.activate();
}

// ===== Импорт (файл zip/mrpack, ссылка или код друга) =====
function niImport(page) {
  page.insertAdjacentHTML('beforeend', `
    <div class="gb"><div class="gb-t">Файл или ссылка</div>
      <div class="row"><label style="min-width:auto">Файл:</label><input class="le" id="imPath" style="flex:1" spellcheck="false" placeholder="C:\\...\\pack.mrpack или .zip"><button class="btn" id="imBrowse">Обзор</button></div>
      <div class="note">Поддерживаются модпаки Modrinth (.mrpack), CurseForge (.zip), архивы сборок OneLauncher и Prism Launcher.</div>
    </div>
    <div class="gb"><div class="gb-t">Код от друга</div>
      <div class="row"><input class="le" id="imCode" style="flex:1" spellcheck="false" placeholder="Вставь код сборки, который прислал друг"><button class="btn" id="imPaste">Вставить</button></div>
    </div>
    <div class="gb"><div class="gb-t">Из других лаунчеров</div>
      <div class="row"><button class="btn" id="imScan">Найти сборки обычного Minecraft, TLauncher и Prism…</button></div>
    </div>`);
  $('#imBrowse', page).onclick = async () => { const p = await call('dialog:pick', 'pack').catch(() => null); if (p) { $('#imPath', page).value = p.path; setNiName(p.path.split(/[\\/]/).pop().replace(/\.(zip|mrpack)$/i, '')); } };
  $('#imPaste', page).onclick = async () => { $('#imCode', page).value = (await call('clipboard:read')).trim(); };
  $('#imScan', page).onclick = async () => {
    const list = await safe(() => call('import:scan'));
    if (!list) return;
    if (!list.length) return ui.info('Импорт', 'Сборок в других лаунчерах не найдено.');
    const r = await ui.form({ title: 'Перенести сборку', width: 460, fields: [{ id: 'i', label: 'Сборка:', type: 'combo', options: list.map((x, k) => ({ value: String(k), label: `${x.name} (${x.source || x.from || ''})` })), value: '0' }, { id: 'w', label: 'Перенести миры', type: 'check', value: true }], ok: 'Перенести' });
    if (!r) return;
    busy(true); niProgress('Переношу сборку…');
    const res = await safe(() => call('import:run', list[+r.i], { worlds: r.w }));
    busy(false);
    if (res) niDone(res.inst || res);
  };
  const task = async () => {
    const code = $('#imCode', page).value.trim();
    const p = $('#imPath', page).value.trim();
    busy(true);
    try {
      let r;
      if (code) { niProgress('Получаю сборку по коду…'); r = await call('share:import', code, { name: NI.nameTouched ? NI.name : undefined, group: NI.group }); }
      else if (/^https?:\/\//.test(p)) { busy(false); return ui.error('Импорт', 'Скачай файл модпака и укажи путь к нему (.mrpack или .zip). Модпаки с Modrinth и CurseForge можно найти на соседних страницах слева.'); }
      else if (p) { niProgress('Распаковываю…'); r = await call('pack:install', { kind: 'file', path: p }, { name: NI.nameTouched ? NI.name : undefined, group: NI.group, iconPath: NI.iconPath }); }
      else { busy(false); return ui.error('Импорт', 'Укажи файл, ссылку или код.'); }
      busy(false);
      niDone(r.inst || r, r.blocked);
    } catch (e) { busy(false); niProgress(null); ui.error('Импорт', e.message); }
  };
  page.activate = () => { NI.task = task; };
  page.activate();
}

// ===== Сборки OneLauncher (готовые сборки в один клик) =====
function niFeatured(page) {
  const lv = listView({ items: [], iconSize: 48, onSelect: it => show(it), cls: 'rs-list' });
  const desc = el('<div class="rs-desc-pane"></div>');
  page.appendChild(splitter(lv, desc, { size: 260, key: 'ni-feat' }));
  let list = [], cur = null;
  function show(it) {
    cur = list.find(f => f.id === it?.id);
    if (!cur) return;
    setNiName(cur.name);
    desc.innerHTML = `${cur.banner ? `<img src="${esc(remoteImg(cur.banner))}" style="width:100%;max-height:180px;object-fit:cover;border-radius:3px">` : ''}<h2>${esc(cur.name)} ${esc(cur.version || '')}</h2><p>${esc(cur.tagline || '')}</p><p>${esc(cur.desc || '')}</p><p class="note">Minecraft ${esc(cur.mc)} · ${esc(LOADER_NAME[cur.loader] || cur.loader)} · ${esc(String(cur.mods || ''))} модов${cur.size ? ' · ' + esc(cur.size) : ''}${cur.installed ? '<br><b>Уже установлена</b>' + (cur.update ? ' (есть обновление)' : '') : ''}</p>`;
  }
  call('featured:list').then(l => {
    list = l || [];
    lv.setItems(list.map(f => ({ id: f.id, html: `<b>${esc(f.name)}</b> <small class="note">${esc(f.version || '')}</small><br><span class="note">${esc(f.tagline || '')}</span>`, icon: f.icon ? remoteImg(f.icon) : monogram(f.name) })));
    if (list[0]) lv.select(list[0].id);
  }).catch(e => { desc.textContent = 'Не удалось загрузить список: ' + e.message; });
  const task = async () => {
    if (!cur) return;
    busy(true);
    try {
      if (cur.installed && cur.update) { niProgress('Обновляю сборку…'); await call('featured:update', cur.id); busy(false); niProgress(null); call('win:close'); return; }
      if (cur.installed) { busy(false); call('win:open', 'inst', `${cur.installed}/version`); call('win:close'); return; }
      niProgress(`Устанавливаю «${cur.name}»…`);
      const r = await call('featured:install', cur.id);
      busy(false);
      niDone(r.inst || r, r.blocked);
    } catch (e) { busy(false); niProgress(null); ui.error(cur.name, e.message); }
  };
  page.activate = () => { NI.task = task; };
  page.activate();
}

// ===== Модпаки Modrinth и CurseForge =====
function niPacks(page, provider) {
  const pick = resourcePicker({
    provider, kind: 'modpack', single: true,
    onSelect: sel => { if (sel) { setNiName(sel.title); NI.iconUrl = sel.icon; setNiIcon(sel.icon ? remoteImg(sel.icon) : null, sel.title); } },
  });
  page.appendChild(pick);
  const task = async () => {
    const sel = pick.current();
    if (!sel) return ui.error('Модпак', 'Выбери модпак в списке.');
    busy(true); niProgress(`Устанавливаю «${sel.title}»…`);
    try {
      let r;
      if (provider === 'modrinth') {
        const ver = pick.versionId();
        if (!ver) throw new Error('Нет версии модпака для установки.');
        r = await call('pack:install', { kind: 'modrinth', projectId: sel.id, versionId: ver }, { name: NI.nameTouched ? NI.name : sel.title, group: NI.group, icon: sel.icon, iconPath: NI.iconPath, projectId: sel.id });
      } else {
        const f = pick.file();
        if (!f) throw new Error('Нет файла модпака для установки.');
        r = await call('pack:install', { kind: 'curseforge', modId: sel.id, fileId: f.id }, { name: NI.nameTouched ? NI.name : sel.title, group: NI.group, icon: sel.icon, iconPath: NI.iconPath });
      }
      busy(false);
      niDone(r.inst || r, r.blocked);
    } catch (e) { busy(false); niProgress(null); ui.error('Модпак', e.message); }
  };
  page.activate = () => { NI.task = task; };
  page.activate();
}
