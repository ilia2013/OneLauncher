// Поиск и загрузка модов, наборов ресурсов, шейдеров и модпаков (ResourceDownloadDialog / ResourcePage в Prism).
'use strict';
const CF_CLASS = { mod: 6, modpack: 4471, resourcepack: 12, shader: 6552, world: 17 };
const MR_SORT = [{ value: 'relevance', label: 'По релевантности' }, { value: 'downloads', label: 'По загрузкам' }, { value: 'follows', label: 'По подписчикам' }, { value: 'newest', label: 'Новые' }, { value: 'updated', label: 'Недавно обновлённые' }];
const CF_SORT = [{ value: 2, label: 'По популярности' }, { value: 6, label: 'По загрузкам' }, { value: 3, label: 'Недавно обновлённые' }, { value: 1, label: 'Рекомендуемые' }, { value: 4, label: 'По названию' }];
const fmtNum = n => n >= 1e6 ? (n / 1e6).toFixed(1) + ' млн' : n >= 1e3 ? Math.round(n / 1e3) + ' тыс.' : String(n || 0);

// Очень простой Markdown → HTML для описаний с Modrinth
function miniMarkdown(md) {
  let h = esc(md || '');
  h = h.replace(/^###### (.*)$/gm, '<h4>$1</h4>').replace(/^#{3,5} (.*)$/gm, '<h3>$1</h3>').replace(/^## (.*)$/gm, '<h2>$1</h2>').replace(/^# (.*)$/gm, '<h1>$1</h1>');
  h = h.replace(/!\[([^\]]*)\]\((https:[^)\s]+)[^)]*\)/g, (_, a, u) => `<img alt="${a}" src="${esc(remoteImg(u.replace(/&amp;/g, '&')))}">`);
  h = h.replace(/\[([^\]]+)\]\((https?:[^)\s]+)[^)]*\)/g, '<a href="$2" data-ext>$1</a>');
  h = h.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>').replace(/`([^`]+)`/g, '<code>$1</code>');
  h = h.replace(/^\s*[-*] (.*)$/gm, '<li>$1</li>').replace(/(<li>.*<\/li>\n?)+/g, m => `<ul>${m}</ul>`);
  h = h.replace(/&lt;(\/?)(br|p|b|i|strong|em|center|h[1-6]|ul|ol|li|img[^&]*?)&gt;/gi, (m, sl, tag) => /^img/i.test(tag) ? '' : `<${sl}${tag}>`);
  return h.replace(/\n{2,}/g, '<br><br>').replace(/\n/g, ' ');
}
// HTML с CurseForge: оставляем только безопасное
function cleanHtml(html) {
  const t = document.createElement('template');
  t.innerHTML = String(html || '');
  t.content.querySelectorAll('script,style,iframe,object,embed,form,link,meta').forEach(n => n.remove());
  t.content.querySelectorAll('*').forEach(n => {
    for (const a of [...n.attributes]) if (/^on/i.test(a.name) || (a.name === 'style')) n.removeAttribute(a.name);
    if (n.tagName === 'IMG' && /^https:/.test(n.getAttribute('src') || '')) n.setAttribute('src', remoteImg(n.getAttribute('src')));
    if (n.tagName === 'A') n.setAttribute('data-ext', '');
  });
  return t.innerHTML;
}

function resourcePicker({ provider, kind, inst = null, single = false, onSelect, onPick, installed = new Set() }) {
  const root = el(`<div class="respick">
    <div class="rs-top"><input class="le" placeholder="Поиск" spellcheck="false"><span class="sortc"></span></div>
    <div class="rs-body"></div>
    <div class="rs-bottom"><label>Выбранная версия:</label><span class="verc"></span><span class="sp"></span>${single ? '' : '<button class="btn" data-pick>Выбрать для загрузки</button>'}</div>
  </div>`);
  const search = $('.le', root);
  const list = el('<div class="qview rs-list" tabindex="0"></div>');
  const desc = el('<div class="rs-desc-pane"></div>');
  $('.rs-body', root).appendChild(splitter(list, desc, { size: 380, key: 'rs-' + kind }));
  const sortC = combo(provider === 'modrinth' ? MR_SORT : CF_SORT, provider === 'modrinth' ? 'relevance' : 2, () => load(true), { width: 190 });
  $('.sortc', root).replaceWith(sortC);
  const verC = combo([], null, () => syncPick(), { width: 360 });
  $('.verc', root).replaceWith(verC);
  let items = [], cur = null, offset = 0, more = true, loading = false, versions = [], reqId = 0;
  const picked = new Map(); // id -> { item, versionId/file }
  const loader = inst && inst.loader !== 'vanilla' ? inst.loader : null;
  const gameVersion = inst ? inst.mcVersion : '';

  async function load(reset) {
    if (reset) { offset = 0; more = true; items = []; list.innerHTML = ''; list.scrollTop = 0; }
    if (loading || !more) return;
    loading = true;
    const my = ++reqId;
    list.insertAdjacentHTML('beforeend', '<div class="rs-item rs-loading"><span class="note">Загружаю…</span></div>');
    try {
      let got;
      if (provider === 'modrinth') {
        const r = await call('mr:search', { query: search.value.trim(), type: kind, loader: kind === 'mod' ? loader : undefined, loaders: kind === 'modpack' ? ['fabric', 'quilt', 'forge', 'neoforge'] : undefined, gameVersion: kind === 'modpack' ? '' : gameVersion, sort: sortC.value, offset, limit: 30 });
        got = (r.hits || []).map(h => ({ id: h.project_id, slug: h.slug, title: h.title, desc: h.description, icon: h.icon_url, author: h.author, downloads: h.downloads, type: h.project_type }));
        more = got.length === 30;
      } else {
        const r = await call('cf:search', { classId: CF_CLASS[kind], query: search.value.trim(), gameVersion: kind === 'modpack' ? '' : gameVersion, sort: +sortC.value });
        got = r.map(h => ({ id: h.id, title: h.title, desc: h.description, icon: h.icon_url, author: h.author, downloads: h.downloads, url: h.url }));
        more = false;
      }
      if (my !== reqId) return;
      offset += got.length;
      items.push(...got);
    } catch (e) {
      if (my !== reqId) return;
      more = false;
      list.insertAdjacentHTML('beforeend', `<div class="rs-item"><span class="err">${esc(e.message === 'NO_KEY' ? 'Нужен ключ CurseForge (Настройки → Сервисы)' : e.message)}</span></div>`);
    } finally { if (my === reqId) loading = false; }
    $$('.rs-loading', list).forEach(x => x.remove());
    render();
    if (!cur && items[0]) selectItem(items[0].id);
  }
  function render() {
    const html = items.map(it => `<div class="rs-item${it.id === cur?.id ? ' sel' : ''}${picked.has(it.id) ? ' picked' : ''}${installed.has(String(it.id)) ? ' installed' : ''}" data-id="${esc(it.id)}">
      <img src="${esc(it.icon ? remoteImg(it.icon) : monogram(it.title))}" alt="" loading="lazy">
      <div class="rs-t"><div class="rs-name">${esc(it.title)}${it.author ? ` <small>автор ${esc(it.author)}</small>` : ''}</div><div class="rs-desc">${esc(it.desc || '')}</div><div class="note" style="font-size:11px">${fmtNum(it.downloads)} загрузок${installed.has(String(it.id)) ? ' · уже установлено' : ''}</div></div></div>`).join('');
    list.innerHTML = html || '<div class="qview-empty">Ничего не найдено</div>';
  }
  async function selectItem(id) {
    cur = items.find(x => String(x.id) === String(id)) || null;
    $$('.rs-item', list).forEach(x => x.classList.toggle('sel', x.dataset.id === String(id)));
    onSelect && onSelect(cur);
    if (!cur) return;
    desc.innerHTML = `<h2>${esc(cur.title)}</h2><div class="note">${esc(cur.desc || '')}</div><div class="note" style="margin-top:6px">Загружаю описание…</div>`;
    verC.setOptions([{ value: null, label: 'Загружаю версии…' }], null);
    const my = cur.id;
    try {
      if (provider === 'modrinth') {
        const [p, vs] = await Promise.all([call('mr:project', cur.id), call('mr:versions', cur.id, kind === 'mod' && loader ? { loader, gameVersion } : kind === 'modpack' ? {} : { gameVersion })]);
        if (cur?.id !== my) return;
        desc.innerHTML = `<h2>${esc(p.title)}</h2>${p.gallery?.[0]?.url ? `<img src="${esc(remoteImg(p.gallery[0].url))}" style="width:100%;border-radius:3px">` : ''}<div>${miniMarkdown(p.body)}</div><p><a href="https://modrinth.com/${esc(p.project_type)}/${esc(p.slug)}" data-ext>Открыть на Modrinth</a></p>`;
        versions = vs.map(v => ({ value: v.id, label: `${v.name || v.version_number}${v.version_type !== 'release' ? ` (${v.version_type === 'beta' ? 'бета' : 'альфа'})` : ''} · ${v.game_versions.slice(-2).join(', ')}`, raw: v }));
      } else {
        const [d, fs] = await Promise.all([call('cf:desc', cur.id).catch(() => ''), call('cf:files', cur.id, { gameVersion: kind === 'modpack' ? '' : gameVersion, loader: kind === 'mod' ? loader || '' : '' })]);
        if (cur?.id !== my) return;
        desc.innerHTML = `<h2>${esc(cur.title)}</h2><div>${cleanHtml(d)}</div>${cur.url ? `<p><a href="${esc(cur.url)}" data-ext>Открыть на CurseForge</a></p>` : ''}`;
        versions = fs.map(f => ({ value: f.id, label: `${f.name}${f.releaseType === 2 ? ' (бета)' : f.releaseType === 3 ? ' (альфа)' : ''}${f.downloadUrl ? '' : ' · только с сайта'}`, raw: f }));
      }
    } catch (e) { if (cur?.id === my) desc.innerHTML += `<div class="err">${esc(e.message)}</div>`; versions = []; }
    if (cur?.id !== my) return;
    const p = picked.get(cur.id);
    verC.setOptions(versions.length ? versions : [{ value: null, label: inst ? `Нет версий для ${inst.mcVersion}${loader ? ' / ' + LOADER_NAME[loader] : ''}` : 'Нет версий' }], p ? p.version : versions[0]?.value ?? null);
    syncPick();
  }
  function syncPick() {
    const b = $('[data-pick]', root); if (!b) return;
    b.disabled = !cur || !versions.length;
    b.textContent = cur && picked.has(cur.id) ? (picked.get(cur.id).version === verC.value ? 'Убрать из загрузки' : 'Выбрать эту версию') : 'Выбрать для загрузки';
  }
  $('[data-pick]', root)?.addEventListener('click', () => {
    if (!cur) return;
    const p = picked.get(cur.id);
    if (p && p.version === verC.value) picked.delete(cur.id);
    else picked.set(cur.id, { item: cur, version: verC.value, label: versions.find(v => v.value === verC.value)?.label || '', raw: versions.find(v => v.value === verC.value)?.raw });
    render(); syncPick(); onPick && onPick(picked);
  });
  list.addEventListener('mousedown', e => { const r = e.target.closest('.rs-item[data-id]'); if (r) selectItem(r.dataset.id); });
  list.addEventListener('dblclick', e => { if (e.target.closest('.rs-item[data-id]')) $('[data-pick]', root)?.click(); });
  list.addEventListener('scroll', () => { if (list.scrollTop + list.clientHeight > list.scrollHeight - 200) load(false); });
  desc.addEventListener('click', e => { const a = e.target.closest('a[href]'); if (a) { e.preventDefault(); if (/^https:/.test(a.href)) call('open:url', a.href); } });
  search.addEventListener('input', debounce(() => load(true), 350));
  root.current = () => cur;
  root.versionId = () => verC.value;
  root.file = () => versions.find(v => v.value === verC.value)?.raw || null;
  root.picked = picked;
  root.reload = () => load(true);
  setTimeout(() => load(true), 0);
  return root;
}

// ===== Окно загрузки для сборки =====
const DL_KIND = { mods: 'mod', resourcepacks: 'resourcepack', shaderpacks: 'shader', saves: 'world' };
const DL_TITLE = { mods: 'моды', resourcepacks: 'наборы ресурсов', shaderpacks: 'шейдеры', saves: 'карты' };
Routes.download = async (instId, folder = 'mods') => {
  const inst = (await call('inst:list')).find(i => i.id === instId);
  if (!inst) return;
  const kind = DL_KIND[folder] || 'mod';
  document.title = `Скачать ${DL_TITLE[folder]}: ${inst.name}`;
  const installed = new Set(Object.keys(inst.content || {}).map(k => k.replace(/^cf:/, '')));
  $('#app').innerHTML = `<div class="pagewin"><div class="pc"><div id="dlList"></div><div class="pc-main"><div class="pc-header" id="dlHead"></div><div class="pc-stack" id="dlStack"></div></div></div>
    <div class="pc-buttons"><span id="dlInfo" class="note"></span><span class="sp"></span><button class="btn def" id="dlOk" disabled>Проверить и подтвердить</button><button class="btn" id="dlCancel">Отмена</button></div></div>`;
  const pickers = {};
  const total = () => Object.values(pickers).reduce((a, p) => a + p.picked.size, 0);
  const syncOk = () => { const n = total(); $('#dlOk').disabled = !n; $('#dlInfo').textContent = n ? `Выбрано: ${n}` : ''; };
  const pages = [{ id: 'modrinth', label: 'Modrinth', icon: 'centralmods' }, { id: 'curseforge', label: 'CurseForge', icon: 'centralmods' }].filter(p => kind !== 'world' || p.id === 'curseforge');
  const show = id => {
    $('#dlHead').textContent = `${pages.find(p => p.id === id).label}: ${DL_TITLE[folder]} для Minecraft ${inst.mcVersion}${inst.loader !== 'vanilla' && kind === 'mod' ? ' / ' + LOADER_NAME[inst.loader] : ''}`;
    $$('#dlStack > .page').forEach(p => { p.hidden = p.dataset.p !== id; });
    if (!pickers[id]) {
      const page = el(`<div class="page" data-p="${id}"></div>`);
      $('#dlStack').appendChild(page);
      pickers[id] = resourcePicker({ provider: id, kind, inst, installed, onPick: syncOk });
      page.appendChild(pickers[id]);
    }
  };
  const lv = listView({ cls: 'pages', items: pages, onSelect: it => show(it.id) });
  $('#dlList').replaceWith(lv);
  lv.select(pages[0].id);
  $('#dlCancel').onclick = () => call('win:close');
  $('#dlOk').onclick = async () => {
    const all = Object.entries(pickers).flatMap(([prov, p]) => [...p.picked.values()].map(x => ({ ...x, prov })));
    const ok = await ui.confirm('Подтверди загрузку', `Будут скачаны (${all.length}):\n\n${all.map(x => `• ${x.item.title} — ${x.label} (${x.prov === 'modrinth' ? 'Modrinth' : 'CurseForge'})`).join('\n')}\n\nОбязательные зависимости скачаются сами.`, { yes: 'OK', no: 'Отмена', icon: 'question' });
    if (!ok) return;
    $('#dlOk').disabled = true; $('#dlCancel').disabled = true;
    const blocked = [], failed = [];
    let n = 0;
    for (const x of all) {
      $('#dlInfo').textContent = `Скачиваю ${++n} из ${all.length}: ${x.item.title}…`;
      try {
        if (kind === 'world') { if (!x.raw?.downloadUrl) throw new Error('эту карту можно скачать только с сайта CurseForge'); await call('cf:installMap', instId, { id: x.item.id, title: x.item.title, files: [x.raw] }); }
        else if (x.prov === 'modrinth') await call('mr:install', instId, x.item.id, kind, x.version);
        else { const r = await call('cf:install', instId, x.item.id, CF_CLASS[kind], x.version); blocked.push(...(r.blocked || [])); }
      } catch (e) { failed.push(`${x.item.title}: ${e.message}`); }
    }
    for (const b of blocked) {
      if (!b.url) { failed.push(`${b.name}: нет ссылки для загрузки`); continue; }
      const r = await ui.message({ title: 'Скачать вручную', icon: 'warning', text: `Автор «${b.name}» запретил скачивание из лаунчеров. Открою страницу файла, нажми там «Download», файл сам попадёт в сборку.`, buttons: [{ id: 'go', label: 'Открыть страницу', def: true }, { id: 'skip', label: 'Пропустить' }] });
      if (r === 'go') { try { await call('cf:manual', instId, b); } catch (e) { failed.push(`${b.name}: ${e.message}`); } }
    }
    if (failed.length) await ui.error('Не всё скачалось', failed.join('\n'));
    call('win:close');
  };
};
