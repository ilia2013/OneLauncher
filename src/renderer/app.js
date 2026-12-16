// ошибки интерфейса пишем в журнал лаунчера, чтобы их можно было найти и исправить
window.addEventListener('error', e => { try { api.call('log:renderer', `${e.message} @ ${e.filename?.split('/').pop()}:${e.lineno}:${e.colno}`); } catch {} });
window.addEventListener('unhandledrejection', e => { try { api.call('log:renderer', 'promise: ' + (e.reason?.stack || e.reason)); } catch {} });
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

const S = { settings: {}, instances: [], selected: null, logs: {}, host: {}, versions: null, collapsed: JSON.parse(localStorage.collapsed || '{}') };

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
  $('#accHead').src = HEAD.url || monogram(n, false);
  const qn = $('#qbNick');
  if (qn && document.activeElement !== qn) qn.value = n === 'Player' ? '' : n;
  updateQbHead();
}

// ===== Главная: сцена, панель «Играть», новости =====
const QB = (() => { try { return JSON.parse(localStorage.qb || '{}'); } catch { return {}; } })();
const saveQB = () => { localStorage.qb = JSON.stringify(QB); };
const HOME = { tab: 'play', target: localStorage.homeTarget || '', news: null, slide: 0, timer: null, busy: false };
function updateQbHead() { if ($('#accHead2')) $('#accHead2').src = HEAD.url || monogram('?', false); }
// аватар = лицо твоего скина (или стандартного), а не цветной кружок, который менялся от каждой буквы
const HEAD = { url: '' };
function refreshHead() {
  return api.call('skin:get').catch(() => null).then(sk => new Promise(res => {
    const im = new Image();
    im.onload = () => {
      const c = document.createElement('canvas'); c.width = c.height = 64;
      const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
      g.drawImage(im, 8, 8, 8, 8, 0, 0, 64, 64);
      g.drawImage(im, 40, 8, 8, 8, 0, 0, 64, 64);
      HEAD.url = c.toDataURL();
      renderAccount(); res();
    };
    im.onerror = () => res();
    im.src = sk?.dataUrl || defaultSkin();
  }));
}
const homeInst = () => S.instances.find(x => x.id === HOME.target) || null;
const quickInst = () => S.instances.find(i => i.quick && i.mcVersion === QB.version && i.loader === (QB.loader || 'vanilla'));
function setHomeTarget(t) { HOME.target = t; localStorage.homeTarget = t; renderPlaybar(); renderStageTitle(); }

async function ensureQbVersion() {
  if (QB.version) return QB.version;
  try { const vs = await getVersions(); QB.version = vs.find(v => v.type === 'release')?.id; saveQB(); } catch {}
  return QB.version;
}

function renderPlaybar() {
  const i = homeInst();
  const loader = QB.loader || 'vanilla';
  if (i) {
    setIcon($('#pickIcon'), i);
    $('#pickName').textContent = i.name;
    $('#pickSub').textContent = `${i.mcVersion} · ${LOADER_NAME[i.loader]}`;
  } else {
    $('#pickIcon').src = 'logo.png';
    $('#pickName').textContent = 'Быстрая игра';
    $('#pickSub').textContent = `Minecraft ${QB.version || 'последняя'} · ${LOADER_NAME[loader]}`;
  }
  const run = i ? i.running : quickInst()?.running;
  const b = $('#bigPlay');
  b.classList.toggle('running', !!run);
  if (HOME.busy) return;
  b.disabled = false;
  $('#bigPlayT').textContent = run ? 'В ИГРЕ' : 'ИГРАТЬ';
  $('#bigPlaySub').textContent = run ? 'нажми, чтобы закрыть' : i ? `${i.mcVersion} · ${LOADER_NAME[i.loader]}` : `Minecraft ${QB.version || ''}`;
}
const resetQbButton = () => { HOME.busy = false; renderPlaybar(); };

async function homePlay() {
  if (HOME.busy) return;
  const nick = $('#qbNick'), n = nick.value.trim();
  if (!/^[A-Za-z0-9_]{3,16}$/.test(n)) { nick.focus(); $('#pbNick').classList.add('shake'); setTimeout(() => $('#pbNick').classList.remove('shake'), 500); return toast('Ник: от 3 до 16 символов, латиница, цифры и _', true); }
  if (n !== S.settings.username) { S.settings = await api.call('settings:set', { username: n }); renderAccount(); }
  let i = homeInst();
  if (i?.running) return api.call('inst:kill', i.id);
  const q = !i && quickInst();
  if (q?.running) return api.call('inst:kill', q.id);
  HOME.busy = true;
  const b = $('#bigPlay'); b.disabled = true; $('#bigPlayT').textContent = 'ЗАПУСК…'; $('#bigPlaySub').textContent = 'подготовка файлов';
  try {
    if (!i) {
      const v = await ensureQbVersion(), l = QB.loader || 'vanilla';
      if (!v) throw new Error('Нет списка версий: проверь интернет');
      i = quickInst() || S.instances.find(x => !x.pack && x.mcVersion === v && x.loader === l);
      if (!i) {
        i = await api.call('inst:create', { name: `Minecraft ${v}${l !== 'vanilla' ? ' ' + LOADER_NAME[l] : ''}`, mcVersion: v, loader: l, group: 'Быстрая игра' });
        await api.call('inst:update', i.id, { quick: true });
      }
      await loadInstances();
    }
    S.selected = i.id;
    await launchInst(i.id);
  } catch (e) { toast(e.message, true); }
  finally { resetQbButton(); }
}

// выбор сборки: всплывающий список над кнопкой
async function openPicker() {
  $$('.pickpop').forEach(m => m.remove());
  const list = S.instances.slice().sort(byRecent);
  const m = el(`<div class="pickpop">
      <div class="pp-quick ${!homeInst() ? 'on' : ''}">
        <div class="pp-qh"><img decoding="async" src="logo.png" alt=""><div><b>Быстрая игра</b><span>Чистый Minecraft или с загрузчиком, без настройки</span></div></div>
        <div class="pp-qrow"><select id="ppVer"><option>Загрузка…</option></select><select id="ppLoader">${['vanilla', 'fabric', 'quilt', 'forge', 'neoforge'].map(l => `<option value="${l}">${LOADER_NAME[l]}</option>`).join('')}</select>
        <label class="chk"><input type="checkbox" id="ppSnap"> снапшоты</label><button class="btn primary sm" id="ppUse">Выбрать</button></div>
      </div>
      <div class="pp-label">Мои сборки</div>
      <div class="pp-list">${list.map(i => `<button class="pp-item ${HOME.target === i.id ? 'on' : ''}" data-id="${esc(i.id)}"><img decoding="async" alt=""><span><b>${esc(i.name)}</b><small>${esc(i.mcVersion)} · ${LOADER_NAME[i.loader]}${i.lastPlayed ? ' · ' + timeAgo(i.lastPlayed) : ''}</small></span>${i.running ? '<em class="dot-live"></em>' : ''}${HOME.target === i.id ? '<i class="ic ic-check"></i>' : ''}</button>`).join('') || '<div class="pp-empty">Сборок пока нет</div>'}</div>
      <button class="pp-new" id="ppNew"><i class="ic ic-plus"></i>Новая сборка</button>
    </div>`);
  document.body.appendChild(m);
  $$('.pp-item', m).forEach(b => setIcon($('img', b), S.instances.find(x => x.id === b.dataset.id)));
  const r = $('#pick').getBoundingClientRect();
  m.style.left = `${r.left}px`; m.style.bottom = `${window.innerHeight - r.top + 8}px`;
  m.style.maxHeight = `${Math.max(260, r.top - 20)}px`;
  $('#ppLoader', m).value = QB.loader || 'vanilla';
  $('#ppSnap', m).checked = !!QB.snap;
  const fill = async () => {
    try {
      const vs = await getVersions();
      const ls = vs.filter(v => v.type === 'release' || ($('#ppSnap', m).checked && v.type === 'snapshot'));
      $('#ppVer', m).innerHTML = ls.map(v => `<option value="${esc(v.id)}">${esc(v.id)}${v.type === 'snapshot' ? ' (снапшот)' : ''}</option>`).join('');
      $('#ppVer', m).value = QB.version && ls.some(v => v.id === QB.version) ? QB.version : ls[0]?.id;
    } catch { $('#ppVer', m).innerHTML = [...new Set(S.instances.map(i => i.mcVersion))].map(v => `<option>${esc(v)}</option>`).join('') || '<option value="">Нет связи</option>'; }
  };
  fill();
  $('#ppSnap', m).onchange = fill;
  $('#ppUse', m).onclick = () => { QB.version = $('#ppVer', m).value; QB.loader = $('#ppLoader', m).value; QB.snap = $('#ppSnap', m).checked; saveQB(); setHomeTarget(''); close(); };
  $('#ppNew', m).onclick = () => { close(); openCreate(); };
  m.onclick = e => { const b = e.target.closest('.pp-item'); if (b) { setHomeTarget(b.dataset.id); close(); } };
  const off = e => { if (!m.contains(e.target) && !$('#pick').contains(e.target) && !e.target.closest('.cs-pop')) close(); };
  function close() { m.classList.add('out'); setTimeout(() => m.remove(), 160); document.removeEventListener('mousedown', off); }
  setTimeout(() => document.addEventListener('mousedown', off), 0);
}

function renderStageTitle() {
  const t = $('#stageTitle'); if (!t) return;
  const i = homeInst();
  t.innerHTML = i
    ? `<img decoding="async" class="st-icon" alt=""><h1>${esc(i.name)}</h1><div class="st-meta"><span class="pill">Minecraft ${esc(i.mcVersion)}</span><span class="pill">${LOADER_NAME[i.loader]}</span>${modsCount(i) ? `<span class="pill">${modsCount(i)} модов</span>` : ''}${i.playTime ? `<span class="pill ghost">в игре ${fmtTime(i.playTime)}</span>` : ''}</div>`
    : `<div class="st-kicker">Java Edition</div><h1 class="st-big">MINECRAFT</h1><div class="st-meta"><span class="pill">${esc(QB.version || 'последняя версия')}</span><span class="pill">${LOADER_NAME[QB.loader || 'vanilla']}</span></div>`;
  if (i) setIcon($('.st-icon', t), i);
  t.classList.remove('in'); void t.offsetWidth; t.classList.add('in');
}

async function loadNews() {
  if (HOME.news) return HOME.news;
  try { HOME.news = await api.call('news:get'); } catch { HOME.news = { news: [], patches: [] }; }
  return HOME.news;
}
// фон главной: обои Deep Freeze или своя картинка игрока; одна картинка, медленное движение только на видеокарте
async function renderStage() {
  const bg = $('#stageBg');
  const t = theme(), tw = THEMES[t.base]?.wall;
  const own = await api.call('wall:get').catch(() => null);
  // у темы из обоев своя картинка, пока игрок сам не выбрал другую
  const w = (tw && t.themeWall !== false) ? { url: `walls/${tw}.jpg`, video: false } : own || { url: 'wall-deepfreeze.jpg', video: false };
  if (bg.dataset.src !== w.url) {
    bg.dataset.src = w.url;
    const show = el2 => { const old = $$('.stage-img', bg); bg.appendChild(el2); requestAnimationFrame(() => el2.classList.add('on')); setTimeout(() => old.forEach(o => o.remove()), 1200); };
    if (w.video) {
      const v = document.createElement('video');
      v.className = 'stage-img is-video'; v.muted = true; v.loop = true; v.autoplay = true; v.playsInline = true; v.src = w.url;
      v.oncanplay = () => { v.oncanplay = null; show(v); };
    } else {
      const img = new Image();
      img.className = 'stage-img'; img.alt = ''; img.decoding = 'async'; img.src = w.url;
      img.onload = () => show(img);
    }
  }
  if (SNOW.on && !$('#snow')) setFx(SNOW.kind, theme().fxAmount);
  const d = await loadNews();
  const n = d.news.find(x => /Java/.test(x.category)) || d.news[0], sn = $('#stageNews');
  if (n) {
    sn.hidden = false;
    sn.innerHTML = `<span class="sn-tag">Новости</span><b>${esc(n.title)}</b><i class="ic ic-chevr"></i>`;
    sn.onclick = () => showHomeTab('news');
  }
}
$('#stageWall').onclick = () => popMenu($('#stageWall'), [
  { icon: 'image', label: 'Своя картинка…', run: async () => { try { const w = await api.call('wall:pick'); if (w) { await saveTheme({ themeWall: false }); renderStage(); } } catch (e) { toast(e.message, true); } } },
  ...(THEMES[theme().base]?.wall ? [{ icon: 'brush', label: 'Обои темы', run: async () => { await saveTheme({ themeWall: true }); renderStage(); } }] : []),
  { icon: 'refresh', label: 'Обои Deep Freeze', run: async () => { await api.call('wall:reset'); await saveTheme({ themeWall: false }); renderStage(); } },
  { icon: 'brush', label: 'Темы по обоям…', run: () => go('theme') },
]);
function newsDate(d) { try { return new Date(d).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }); } catch { return d; } }

// вкладки главной
function moveInk() {
  const on = $('#homeTabs button.on'), ink = $('#htInk');
  if (on && ink) { ink.style.width = on.offsetWidth + 'px'; ink.style.transform = `translateX(${on.offsetLeft}px)`; }
}
async function showHomeTab(t) {
  HOME.tab = t;
  $$('#homeTabs button').forEach(b => b.classList.toggle('on', b.dataset.ht === t));
  $$('.ht-pane').forEach(p => p.classList.toggle('on', p.dataset.ht === t));
  moveInk();
  if (t === 'news') renderNewsGrid();
  if (t === 'patch') renderPatches();
  if (t === 'shots') renderShotsAll();
  if (t === 'stats') renderStats();
}
$('#homeTabs').onclick = e => { const b = e.target.closest('[data-ht]'); if (b) showHomeTab(b.dataset.ht); };

async function renderNewsGrid() {
  const box = $('#newsGrid');
  if (!box.children.length) box.innerHTML = Array.from({ length: 6 }, () => '<div class="nbig skel"></div>').join('');
  const d = await loadNews();
  box.innerHTML = d.news.map((n, k) => `<article class="nbig" style="--i:${k}"><div class="nb-img"><img src="${esc(remoteImg(n.image || n.card))}" alt="" loading="lazy"></div><div class="nb-b"><span class="nb-tag">${esc(n.category)} · ${esc(newsDate(n.date))}</span><h3>${esc(n.title)}</h3><p>${esc(n.text || '')}</p>${n.link ? `<button class="link" data-l="${esc(n.link)}">Читать на minecraft.net</button>` : ''}</div></article>`).join('') || '<div class="empty"><b>Новостей нет</b>Не удалось загрузить. Проверь интернет.</div>';
  box.onclick = e => { const l = e.target.closest('[data-l]'); if (l) api.call('open:url', l.dataset.l); };
}

let patchSel = null;
async function renderPatches() {
  const d = await loadNews();
  const list = $('#patchList');
  list.innerHTML = d.patches.map(p => `<button class="pl-item ${p.type}" data-id="${esc(p.id)}"><img src="${esc(remoteImg(p.image))}" alt="" loading="lazy"><span><b>${esc(p.version)}</b><small>${p.type === 'release' ? 'Релиз' : 'Снапшот'} · ${esc(newsDate(p.date))}</small></span></button>`).join('') || '<div class="empty">Не удалось загрузить</div>';
  list.onclick = e => { const b = e.target.closest('.pl-item'); if (b) openPatch(d.patches.find(p => p.id === b.dataset.id)); };
  const first = d.patches.find(p => p.id === patchSel) || d.patches.find(p => p.type === 'release') || d.patches[0];
  if (first) openPatch(first);
}
async function openPatch(p) {
  patchSel = p.id;
  $$('.pl-item').forEach(b => b.classList.toggle('on', b.dataset.id === p.id));
  const art = $('#patchArt');
  art.innerHTML = `<div class="pa-hero"><img decoding="async" src="${esc(remoteImg(p.image))}" alt=""><div><span class="pill">${p.type === 'release' ? 'Релиз' : 'Снапшот'}</span><h2>${esc(p.title)}</h2><span class="muted">${esc(newsDate(p.date))}</span><div class="row" style="margin-top:12px"><button class="btn primary" id="paPlay"><i class="ic ic-play"></i>Играть в ${esc(p.version)}</button></div></div></div><div class="pa-body desc-like"><div class="pd-skel"><div></div><div></div><div></div></div></div>`;
  $('#paPlay').onclick = () => { QB.version = p.version; QB.loader = 'vanilla'; QB.snap = p.type !== 'release'; saveQB(); setHomeTarget(''); showHomeTab('play'); homePlay(); };
  try {
    const body = await api.call('news:patch', p.path);
    if (patchSel !== p.id) return;
    $('.pa-body', art).innerHTML = renderDescription(body, true);
  } catch (e) { $('.pa-body', art).innerHTML = `<div class="empty">Не удалось загрузить: ${esc(e.message)}</div>`; }
  art.scrollTop = 0;
}

async function renderShotsAll() {
  const box = $('#shotsAll');
  const all = await api.call('shots:all').catch(() => []);
  const f = $('#shotsFilter');
  const names = [...new Map(all.map(s => [s.inst, s.instName])).entries()];
  const cur = f.value;
  f.innerHTML = `<option value="">Все сборки</option>` + names.map(([id, n]) => `<option value="${esc(id)}">${esc(n)}</option>`).join('');
  f.value = names.some(([id]) => id === cur) ? cur : '';
  const list = all.filter(s => !f.value || s.inst === f.value);
  $('#shotsCount').textContent = list.length ? `${list.length} скриншотов` : '';
  box.innerHTML = list.map((s, k) => `<figure class="shot" style="--i:${Math.min(k, 20)}" data-k="${k}"><img src="${esc(s.url)}" alt="" loading="lazy"><figcaption><span>${esc(s.instName)} · ${esc(agoFine(s.mtime))}</span><span class="shot-acts"><button data-a="copy" title="Скопировать картинку"><i class="ic ic-copy"></i></button><button data-a="reveal" title="Показать в папке"><i class="ic ic-folder"></i></button><button data-a="del" title="Удалить"><i class="ic ic-trash"></i></button></span></figcaption></figure>`).join('')
    || '<div class="empty big"><b>Скриншотов пока нет</b>В игре скриншот делается клавишей F2, и он сразу появится здесь.</div>';
  f.onchange = renderShotsAll;
  box.onclick = async e => {
    const fig = e.target.closest('.shot'); if (!fig) return;
    const s = list[+fig.dataset.k];
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'copy') { await safe(() => api.call('shots:copy', s.path)); toast('Скриншот скопирован, можно вставить в чат'); }
    else if (a === 'reveal') api.call('shots:reveal', s.path);
    else if (a === 'del') { if (await confirmBox('Удалить скриншот? Он попадёт в корзину.')) { await safe(() => api.call('shots:delete', s.path)); renderShotsAll(); } }
    else lightbox(list.map(x => x.url), +fig.dataset.k);
  };
}

function initHome() {
  const nick = $('#qbNick');
  nick.oninput = updateQbHead;
  nick.onkeydown = e => { if (e.key === 'Enter') homePlay(); };
  nick.onblur = async () => { const n = nick.value.trim(); if (/^[A-Za-z0-9_]{3,16}$/.test(n) && n !== S.settings.username) { S.settings = await api.call('settings:set', { username: n }); renderAccount(); } };
  $('#bigPlay').onclick = homePlay;
  $('#pick').onclick = openPicker;
  $('#accHead2').onclick = () => go('skins');
  $('#accHead2').title = 'Скин';
  ensureQbVersion().then(() => { renderPlaybar(); renderStageTitle(); });
  window.addEventListener('resize', moveInk);
}

// память: ползунок + «Авто» с понятной подписью, сколько это
let SYS = null;
function ramControl(box, value, mode) {
  const st = { v: value };
  box.innerHTML = `<div class="ram"><label class="chk ram-auto"><input type="checkbox" ${value ? '' : 'checked'}><span><b>${mode === 'inherit' ? 'Как в общих настройках' : 'Автоматически'}</b><small class="ram-auto-t">…</small></span></label>
    <div class="ram-sl"><input type="range" min="1024" step="512"><b class="ram-v"></b></div><div class="hint-text ram-h"></div></div>`;
  const auto = $('.ram-auto input', box), sl = $('input[type=range]', box);
  const fmt = mb => (mb / 1024).toFixed(mb % 1024 ? 1 : 0).replace('.', ',') + ' ГБ';
  const draw = () => {
    const on = auto.checked;
    box.querySelector('.ram-sl').classList.toggle('dis', on);
    sl.disabled = on;
    const v = on ? null : +sl.value;
    $('.ram-v', box).textContent = fmt(on ? (SYS?.autoMb || 4096) : v);
    sl.style.setProperty('--p', ((+sl.value - sl.min) / (sl.max - sl.min)) * 100 + '%');
    const inh = S.settings.ramMax || 0;
    $('.ram-auto-t', box).textContent = mode === 'inherit' && inh ? `сейчас ${fmt(inh)}` : `лаунчер выберет ${fmt(SYS?.autoMb || 4096)} из ${fmt(SYS?.totalMb || 8192)} на этом компьютере`;
    $('.ram-h', box).textContent = !on && SYS && v > SYS.totalMb * 0.75 ? 'Это больше трёх четвертей памяти компьютера: Windows начнёт тормозить. Лучше оставить запас.' : !on && v < 3072 ? 'Меньше 3 ГБ хватит только ванильной игре без модов.' : '';
  };
  (SYS ? Promise.resolve(SYS) : api.call('sys:info').then(r => (SYS = r))).then(r => {
    sl.max = Math.max(4096, Math.floor((r.totalMb - 1536) / 512) * 512);
    sl.value = value || r.autoMb; draw();
  }).catch(() => { sl.max = 16384; sl.value = value || 4096; draw(); });
  auto.onchange = draw; sl.oninput = draw;
  return { value: () => (auto.checked ? 0 : +sl.value) };
}
// размер окна игры: готовые варианты вместо двух полей
const RES = [[1280, 720], [1600, 900], [1920, 1080], [2560, 1440]];
function resControl(box, s) {
  const cur = s.fullscreen ? 'full' : RES.some(([w, h]) => w === s.width && h === s.height) ? `${s.width}x${s.height}` : 'custom';
  box.innerHTML = `<div class="res-opts">${RES.map(([w, h]) => `<button type="button" data-r="${w}x${h}" class="${cur === `${w}x${h}` ? 'on' : ''}"><b>${w}×${h}</b><small>${h === 720 ? 'HD' : h === 900 ? 'HD+' : h === 1080 ? 'Full HD' : '2K'}</small></button>`).join('')}<button type="button" data-r="full" class="${cur === 'full' ? 'on' : ''}"><b>Весь экран</b><small>F11 в игре</small></button><button type="button" data-r="custom" class="${cur === 'custom' ? 'on' : ''}"><b>Свой</b><small>${cur === 'custom' ? `${s.width}×${s.height}` : 'размер'}</small></button></div>
    <div class="row res-custom" ${cur === 'custom' ? '' : 'hidden'}><input type="number" id="rW" value="${s.width}" min="640"> <span>×</span> <input type="number" id="rH" value="${s.height}" min="480"></div>`;
  let sel = cur;
  box.onclick = e => { const b = e.target.closest('[data-r]'); if (!b) return; sel = b.dataset.r; $$('[data-r]', box).forEach(x => x.classList.toggle('on', x === b)); $('.res-custom', box).hidden = sel !== 'custom'; };
  return { value: () => {
    if (sel === 'full') return { fullscreen: true };
    if (sel === 'custom') return { fullscreen: false, width: Math.max(640, +$('#rW', box).value || 1280), height: Math.max(480, +$('#rH', box).value || 720) };
    const [w, h] = sel.split('x').map(Number); return { fullscreen: false, width: w, height: h };
  } };
}

function openSettings(focusNick = false) {
  const s = S.settings;
  const m = dialog({
    title: 'Настройки',
    body: `
      <div class="groupbox"><span class="gb-title">Профиль</span><div class="form-grid" style="margin-top:4px">
        <span>Ник:</span><input type="text" id="sNick" maxlength="16" value="${esc(s.username)}" />
      </div></div>
      <div class="groupbox"><span class="gb-title">Память для игры</span><div id="sRam"></div></div>
      <div class="groupbox"><span class="gb-title">Окно игры</span><div id="sRes"></div></div>
      <div class="groupbox"><span class="gb-title">Java</span><div class="form-grid" style="margin-top:4px">
        <span>Путь к Java:</span><input type="text" id="sJava" placeholder="Автоматически" value="${esc(s.javaPath)}" />
        <span>Аргументы JVM:</span><input type="text" id="sArgs" placeholder="оптимальные по умолчанию" value="${esc(s.jvmArgs)}" />
      </div></div>
      <div class="groupbox"><span class="gb-title">Помощник по сборкам</span><div class="form-grid" style="margin-top:4px">
        <span>Ключ Claude API:</span><input type="password" id="sClaude" value="${esc(s.claudeKey)}" placeholder="Не обязательно" />
        <span></span><span class="hint-text" style="text-align:left">С ключом сборки собирает умный агент Claude, без ключа работает встроенный подбор. <a id="clLink">Получить ключ</a></span>
      </div></div>
      <div class="groupbox"><span class="gb-title">CurseForge</span><div class="form-grid" style="margin-top:4px">
        <span>Свой ключ API:</span><input type="password" id="sCf" value="${esc(s.cfApiKey)}" placeholder="Не обязательно" />
        <span></span><span class="hint-text" style="text-align:left">Карты и модпаки CurseForge работают сразу. Свой ключ нужен, только если встроенный перестанет работать. <a id="cfLink">Получить ключ</a></span>
      </div></div>
      <div class="groupbox"><span class="gb-title">Мои настройки игры</span>
        <label class="chk"><input type="checkbox" id="sProf" ${s.applyProfile !== false ? 'checked' : ''}/> Переносить мои клавиши, звук и графику в каждую новую сборку</label>
        <div class="row"><span class="grow hint-text" id="sProfInfo">Сохрани настройки на вкладке «Настройки» любой сборки.</span><button class="btn" id="sProfClear" hidden>Забыть</button></div>
      </div>
      <div class="groupbox"><span class="gb-title">Запись моментов</span>
        <label class="chk"><input type="checkbox" id="sClips" ${s.clips ? 'checked' : ''}/> Записывать последние секунды игры, сохранять по клавише</label>
        <div class="form-grid" style="margin-top:6px">
          <span>Клавиша:</span><select id="sClipKey">${['F7', 'F8', 'F9', 'F10', 'Alt+F9', 'Alt+F10'].map(k => `<option ${k === (s.clipKey || 'F8') ? 'selected' : ''}>${k}</option>`).join('')}</select>
          <span>Длина:</span><select id="sClipLen">${[30, 60].map(n => `<option value="${n}" ${n === (s.clipLen || 60) ? 'selected' : ''}>до ${n} секунд</option>`).join('')}</select>
        </div>
        <span class="hint-text">Запись идёт только пока запущена игра и только у тебя на компьютере. Видео сохраняются в папку «Моменты».</span>
      </div>
      <div class="groupbox"><span class="gb-title">Статус в Discord</span><div class="form-grid" style="margin-top:4px">
        <span>Application ID:</span><input type="text" id="sDiscord" value="${esc(s.discordId || '')}" placeholder="Не обязательно" spellcheck="false" />
        <span></span><span class="hint-text" style="text-align:left">Друзья в Discord увидят, во что ты играешь. Как получить ID: открой <a id="dcLink">discord.com/developers</a>, нажми New Application, назови его OneLauncher, скопируй Application ID и вставь сюда. Картинку можно загрузить в Rich Presence → Art Assets с именем <b>logo</b>. <span id="dcState"></span></span>
      </div></div>
      <label class="chk"><input type="checkbox" id="sHide" ${s.closeOnLaunch ? 'checked' : ''}/> Сворачивать лаунчер при запуске игры</label>
      <label class="chk"><input type="checkbox" id="sGpu" ${s.gpuHigh !== false ? 'checked' : ''}/> Игра на мощной видеокарте (для ноутбуков с двумя видеокартами)</label>
      <div class="row"><span class="grow hint-text" id="sVer">OneLauncher</span><button class="btn" id="sUpd"><i class="ic ic-refresh"></i>Проверить обновления</button></div>`,
    footer: `<span class="grow"></span><button class="btn" data-c>Отмена</button><button class="btn ok" data-s>OK</button>`,
  });
  const ram = ramControl($('#sRam', m.root), s.ramMax || 0, 'auto');
  const res = resControl($('#sRes', m.root), s);
  api.call('update:state').then(u => { $('#sVer', m.root).textContent = `OneLauncher ${u.current} · обновляется автоматически`; });
  $('#sUpd', m.root).onclick = async () => {
    const u = await api.call('update:check');
    if (u.status === 'dev') toast('Автообновление работает только в установленной версии.');
  };
  $('#clLink', m.root).onclick = () => api.call('open:url', 'https://console.anthropic.com/settings/keys');
  $('#cfLink', m.root).onclick = () => api.call('open:url', 'https://console.curseforge.com/');
  $('#dcLink', m.root).onclick = () => api.call('open:url', 'https://discord.com/developers/applications');
  api.call('discord:status').then(d => { if (d.enabled) $('#dcState', m.root).textContent = d.connected ? 'Подключено.' : 'Discord не запущен или ID неверный.'; });
  api.call('profile:info').then(p => { if (p) { $('#sProfInfo', m.root).textContent = `Сохранены ${new Date(p.time).toLocaleDateString('ru-RU')}: ${p.keys} клавиш, звук, графика`; $('#sProfClear', m.root).hidden = false; } });
  $('#sProfClear', m.root).onclick = async () => { await api.call('profile:clear'); $('#sProfInfo', m.root).textContent = 'Настройки забыты'; $('#sProfClear', m.root).hidden = true; };
  $('[data-c]', m.root).onclick = m.close;
  $('[data-s]', m.root).onclick = async () => {
    const nick = $('#sNick', m.root).value.trim();
    if (!/^[A-Za-z0-9_]{3,16}$/.test(nick)) return toast('Ник: от 3 до 16 символов, латиница, цифры и _', true);
    S.settings = await safe(() => api.call('settings:set', {
      username: nick, ramMin: 0, ramMax: ram.value(), ...res.value(),
      javaPath: $('#sJava', m.root).value.trim(), jvmArgs: $('#sArgs', m.root).value.trim(),
      cfApiKey: $('#sCf', m.root).value.trim(), claudeKey: $('#sClaude', m.root).value.trim(), closeOnLaunch: $('#sHide', m.root).checked, gpuHigh: $('#sGpu', m.root).checked,
      applyProfile: $('#sProf', m.root).checked, clips: $('#sClips', m.root).checked, clipKey: $('#sClipKey', m.root).value, clipLen: +$('#sClipLen', m.root).value, discordId: $('#sDiscord', m.root).value.trim(),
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
  refreshTargets();
  renderSidebarRecent();
  if (NAV.page === 'library') renderInstances();
  if (NAV.page === 'home') renderHome();
  if (NAV.page === 'instance') renderInstanceHeader();
  const total = S.instances.reduce((a, i) => a + (i.playTime || 0), 0);
  $('#totalTime').textContent = `Всего в игре: ${fmtTime(total)}`;
  $('#libCount').textContent = S.instances.length || '';
}

const byRecent = (a, b) => (b.lastPlayed || b.created || 0) - (a.lastPlayed || a.created || 0);
const modsCount = i => Object.values(i.content || {}).filter(c => c.type === 'mod').length;

const packBanner = r => (r && (r.featured_gallery || (r.gallery || [])[0])) || null;
function setIcon(img, i) { imgFallback(img, i.name); img.src = iconSrc(i.icon, i.name); }

// карточка сборки (главная и «Мои сборки»)
function instCard(i) {
  const c = el(`<div class="icard ${i.running ? 'running' : ''}" title="${esc(i.name)}">
    <div class="ic-cover"><div class="ic-clip"><img decoding="async" class="ic-bg" alt=""></div><img decoding="async" class="ic-ico" alt="">${i.running ? '<span class="ic-live">В игре</span>' : ''}</div>
    <div class="ic-body"><b>${esc(i.name)}</b><span>${esc(i.mcVersion)} · ${LOADER_NAME[i.loader] || i.loader}</span><span class="muted">${i.lastPlayed ? 'Играл ' + timeAgo(i.lastPlayed) : 'Ещё не запускалась'}</span></div>
    <button class="icp-del" title="Удалить сборку"><i class="ic ic-trash"></i></button>
    <button class="icp-btn" title="${i.running ? 'Закрыть игру' : 'Играть'}"><i class="ic ic-${i.running ? 'stop' : 'play'}"></i></button>
  </div>`);
  if (i.banner) { const b = $('.ic-bg', c); b.classList.add('banner'); b.src = remoteImg(i.banner); b.onerror = () => { b.classList.remove('banner'); setIcon(b, i); }; } else setIcon($('.ic-bg', c), i);
  setIcon($('.ic-ico', c), i);
  c.onclick = () => go('instance', { id: i.id });
  $('.icp-btn', c).onclick = e => { e.stopPropagation(); i.running ? api.call('inst:kill', i.id) : launchInst(i.id); };
  $('.icp-del', c).onclick = async e => {
    e.stopPropagation();
    if (i.running) return toast('Сначала закрой игру', true);
    if (!await confirmBox(`Удалить «${i.name}» вместе с мирами и модами? Это нельзя отменить.`, 'Удалить')) return;
    c.classList.add('gone');
    await safe(() => api.call('inst:delete', i.id), 'Сборка удалена');
    loadInstances();
  };
  return c;
}

function renderSidebarRecent() {
  const box = $('#sbRecent');
  const list = S.instances.slice().sort(byRecent).slice(0, 5);
  box.innerHTML = '';
  if (!list.length) { box.innerHTML = '<div class="sb-empty">Здесь появятся твои сборки</div>'; return; }
  for (const i of list) {
    const r = el(`<button class="sb-inst ${NAV.page === 'instance' && NAV.arg?.id === i.id ? 'active' : ''}"><img decoding="async" alt=""><span>${esc(i.name)}</span>${i.running ? '<em class="dot-live"></em>' : ''}</button>`);
    setIcon($('img', r), i);
    r.onclick = () => go('instance', { id: i.id });
    box.appendChild(r);
  }
}

// Главная
function renderHome() {
  if (!homeInst() && HOME.target && S.instances.length) HOME.target = '';
  renderPlaybar(); renderStageTitle(); renderStage();
  requestAnimationFrame(moveInk);
}

// Мои сборки
// Сборки от OneLauncher: карточка в «Моих сборках», установка в один клик
let FEATURED = null;
async function renderFeatured(force) {
  const box = $('#featured'); if (!box) return;
  if (!FEATURED || force) FEATURED = await api.call('featured:list').catch(() => []);
  const upd = FEATURED.find(p => p.update);
  if (upd && !renderFeatured.told) { renderFeatured.told = true; toast(`Для «${upd.name}» вышло исправление: открой «Мои сборки» и нажми «Обновить»`); }
  box.innerHTML = FEATURED.map(p => `
    <div class="ft-card" data-f="${esc(p.id)}">
      <div class="ft-bg" style="background-image:url('${esc(p.banner)}')"></div>
      <img class="ft-ico" src="${esc(p.icon)}" alt="" decoding="async">
      <div class="ft-txt"><span class="ft-tag">Сборка от OneLauncher</span><b>${esc(p.name)}</b><span class="ft-line">${esc(p.tagline)}</span>
        <span class="ft-desc">${esc(p.desc)}</span>
        <span class="ft-meta"><span class="pill">${esc(p.mc)}</span><span class="pill">${LOADER_NAME[p.loader] || p.loader}</span><span class="pill">${p.mods} модов</span><span class="pill">${esc(p.size)}</span></span></div>
      <div class="ft-act">${p.update
        ? `<span class="ft-upd">Есть исправление ${esc(p.installedVersion || '')} → ${esc(p.version)}</span><button class="btn primary lg" data-fupd="${esc(p.id)}"><i class="ic ic-refresh"></i>Обновить</button><button class="btn" data-fplay="${esc(p.installed)}">Открыть</button>`
        : p.installed ? `<button class="btn primary lg" data-fplay="${esc(p.installed)}"><i class="ic ic-play"></i>Играть</button>` : `<button class="btn primary lg" data-finst="${esc(p.id)}"><i class="ic ic-download"></i>Установить</button>`}</div>
    </div>`).join('');
}
$('#featured')?.addEventListener('click', async e => {
  const pl = e.target.closest('[data-fplay]'); if (pl) { go('instance', { id: pl.dataset.fplay }); return; }
  const up = e.target.closest('[data-fupd]');
  if (up) {
    up.disabled = true; up.innerHTML = '<i class="ic ic-refresh"></i>Обновляю…';
    setStatus('Обновляю сборку…');
    try {
      const r = await api.call('featured:update', up.dataset.fupd);
      progress(null); setStatus('Готово'); await loadInstances(); renderFeatured(true);
      toast(`«${r.inst.name}» обновлена до ${r.version}. Миры и настройки на месте.`);
      if (r.blocked?.length) showBlocked(r.blocked, r.inst.id);
    } catch (err) { progress(null); setStatus('Ошибка'); toast(err.message, true); up.disabled = false; up.innerHTML = '<i class="ic ic-refresh"></i>Обновить'; }
    return;
  }
  const b = e.target.closest('[data-finst]'); if (!b) return;
  b.disabled = true; b.innerHTML = '<i class="ic ic-download"></i>Ставлю…';
  setStatus('Ставлю сборку «' + (FEATURED.find(x => x.id === b.dataset.finst)?.name || '') + '»…');
  try {
    const r = await api.call('featured:install', b.dataset.finst);
    progress(null); setStatus('Готово'); await loadInstances(); renderFeatured(true);
    toast(`«${r.inst.name}» установлена`);
    if (r.blocked?.length) showBlocked(r.blocked, r.inst.id);
  } catch (err) { progress(null); setStatus('Ошибка'); toast(err.message, true); b.disabled = false; b.innerHTML = '<i class="ic ic-download"></i>Установить'; }
});

function renderInstances() {
  renderFeatured();
  const q = $('#instFilter').value.trim().toLowerCase();
  const groups = [...new Set(S.instances.map(i => i.group).filter(Boolean))];
  const gsel = S.libGroup || '';
  $('#libGroups').innerHTML = ['', ...groups].map(g => `<button data-g="${esc(g)}" class="${g === gsel ? 'on' : ''}">${esc(g || 'Все')}</button>`).join('');
  const sort = $('#libSort').value;
  const list = S.instances.filter(i => (!q || i.name.toLowerCase().includes(q) || i.mcVersion.includes(q)) && (!gsel || i.group === gsel))
    .sort(sort === 'name' ? (a, b) => a.name.localeCompare(b.name) : sort === 'time' ? (a, b) => (b.playTime || 0) - (a.playTime || 0) : byRecent);
  const box = $('#instGroups');
  box.innerHTML = '';
  if (!S.instances.length) {
    box.innerHTML = `<div class="empty big"><img decoding="async" src="mascot.png" class="empty-mascot" alt=""><b>Сборок пока нет</b>Создай первую: выбери версию игры, готовый модпак или попроси помощника.<div class="row" style="justify-content:center;margin-top:14px"><button class="btn primary" id="emptyAdd"><i class="ic ic-plus"></i>Новая сборка</button><button class="btn" data-go="ai">Помощник</button></div></div>`;
    $('#emptyAdd').onclick = () => openCreate();
    return;
  }
  const grid = el('<div class="icard-grid"></div>');
  list.forEach(i => grid.appendChild(instCard(i)));
  if (!list.length) grid.innerHTML = '<div class="empty" style="grid-column:1/-1"><b>Ничего не найдено</b></div>';
  box.appendChild(grid);
}

// меню «ещё»
function popMenu(anchor, items) {
  $$('.popmenu').forEach(m => m.remove());
  const m = el(`<div class="popmenu">${items.map((it, k) => it === '-' ? '<hr>' : `<button data-k="${k}" class="${it.danger ? 'danger' : ''}"><i class="ic ic-${it.icon}"></i>${esc(it.label)}</button>`).join('')}</div>`);
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect();
  m.style.top = `${r.bottom + 6}px`; m.style.left = `${Math.max(10, Math.min(window.innerWidth - m.offsetWidth - 10, r.right - m.offsetWidth))}px`;
  m.onclick = e => { const b = e.target.closest('[data-k]'); if (!b) return; m.remove(); items[+b.dataset.k].run(); };
  setTimeout(() => document.addEventListener('mousedown', function off(e) { if (!m.contains(e.target) && !e.target.closest('.cs-pop')) { m.remove(); document.removeEventListener('mousedown', off); } }), 0);
}

// Страница сборки
const INST_TABS = [
  ['overview', 'Обзор'], ['mods', 'Моды'], ['resourcepacks', 'Ресурспаки'], ['shaderpacks', 'Шейдеры'],
  ['saves', 'Миры'], ['screenshots', 'Скриншоты'], ['server', 'Сервер'], ['console', 'Консоль'], ['settings', 'Настройки'],
];
let consoleSink = null;
const curInst = () => S.instances.find(x => x.id === NAV.arg?.id);

function renderInstancePage(id, tab = 'overview') {
  const page = $('#instPage');
  const i = S.instances.find(x => x.id === id);
  if (!i) { go('library'); return; }
  S.selected = id;
  page.innerHTML = `<div class="ip-hero" id="ipHero"></div>
    <div class="ip-tabs">${INST_TABS.map(([k, n]) => `<button data-t="${k}">${n}</button>`).join('')}</div>
    <div class="ip-body"><div class="pane" id="ipPane"></div></div>`;
  renderInstanceHeader();
  $$('.ip-tabs button', page).forEach(b => b.onclick = () => showInstTab(b.dataset.t));
  showInstTab(tab);
}

function renderInstanceHeader() {
  const hero = $('#ipHero'); const i = curInst();
  if (!hero || !i) return;
  $('#tbTitle').textContent = i.name;
  setStatus(`${i.name} · Minecraft ${i.mcVersion}, ${LOADER_NAME[i.loader]}${i.loaderVersion ? ' ' + i.loaderVersion : ''}`);
  hero.innerHTML = `<img decoding="async" class="ip-bg" alt=""><div class="ip-shade"></div>
    <div class="ip-head">
      <button class="ip-icon-btn" title="Сменить иконку"><img decoding="async" class="ip-icon" alt=""></button>
      <div class="ip-info"><h1>${esc(i.name)}</h1>
        <div class="ip-chips"><span class="pill">Minecraft ${esc(i.mcVersion)}</span><span class="pill">${LOADER_NAME[i.loader]}${i.loaderVersion ? ' ' + esc(i.loaderVersion) : ''}</span>${i.group ? `<span class="pill ghost">${esc(i.group)}</span>` : ''}</div>
        <div class="muted">${i.playTime ? 'В игре ' + fmtTime(i.playTime) : 'Ещё не запускалась'}${i.lastPlayed ? ' · последний запуск ' + fmtDate(i.lastPlayed) : ''}</div>
      </div>
      <div class="ip-actions">
        ${i.running ? '<button class="btn danger lg" data-a="kill"><i class="ic ic-stop"></i>Закрыть игру</button>' : '<button class="btn primary lg" data-a="play"><i class="ic ic-play"></i>Играть</button>'}
        <button class="btn lg" data-a="friend"><i class="ic ic-userplus"></i>С другом</button>
        <button class="btn icon" data-a="folder" title="Открыть папку"><i class="ic ic-folder"></i></button>
        <button class="btn icon" data-a="share" title="Поделиться с другом"><i class="ic ic-share"></i></button>
        <button class="btn icon" data-a="more" title="Ещё"><i class="ic ic-more"></i></button>
      </div>
    </div>`;
  setIcon($('.ip-bg', hero), i); setIcon($('.ip-icon', hero), i);
  $('.ip-icon-btn', hero).onclick = async () => { const r = await safe(() => api.call('inst:pickIcon', i.id)); if (r) loadInstances(); };
  hero.onclick = async e => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
    if (a === 'play') launchInst(i.id);
    if (a === 'kill') api.call('inst:kill', i.id);
    if (a === 'folder') api.call('inst:open', i.id);
    if (a === 'share') openShare(i);
    if (a === 'friend') openFriend(i);
    if (a === 'more') popMenu(e.target.closest('[data-a]'), [
      { icon: 'bolt', label: 'Оптимизировать', run: () => optimizeInst(i) },
      { icon: 'folder', label: 'Папка модов', run: () => api.call('inst:open', i.id, 'mods') },
      '-',
      { icon: 'edit', label: 'Переименовать', run: () => askText('Переименовать', 'Название', i.name, v => v && api.call('inst:update', i.id, { name: v })) },
      { icon: 'tag', label: 'Сменить группу', run: () => askText('Группа', 'Название группы', i.group || '', v => api.call('inst:update', i.id, { group: v }), [...new Set(S.instances.map(x => x.group).filter(Boolean))]) },
      { icon: 'copy', label: 'Сделать копию', run: async () => { await safe(() => api.call('inst:copy', i.id), 'Сборка скопирована'); loadInstances(); } },
      '-',
      { icon: 'trash', label: 'Удалить', danger: true, run: async () => { if (await confirmBox(`Удалить сборку «${i.name}» вместе с мирами и модами? Это нельзя отменить.`)) { await safe(() => api.call('inst:delete', i.id), 'Сборка удалена'); S.selected = null; go('library'); loadInstances(); } } },
    ]);
  };
}

function askText(title, label, value, onOk, suggestions = []) {
  const m = dialog({ title, body: `<label class="field"><span>${esc(label)}</span><input type="text" id="gVal" list="gl" value="${esc(value)}" /></label><datalist id="gl">${suggestions.map(g => `<option value="${esc(g)}">`).join('')}</datalist>`, footer: `<span class="grow"></span><button class="btn" data-c>Отмена</button><button class="btn primary" data-s>Сохранить</button>` });
  $('[data-c]', m.root).onclick = m.close;
  const inp = $('#gVal', m.root); inp.select();
  const ok = async () => { await onOk(inp.value.trim()); m.close(); loadInstances(); };
  $('[data-s]', m.root).onclick = ok;
  inp.onkeydown = e => { if (e.key === 'Enter') ok(); };
}

async function showInstTab(k) {
  const id = NAV.arg?.id; const i = curInst(); if (!i) return;
  NAV.arg.tab = k; consoleSink = null;
  $$('.ip-tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === k));
  const pane = $('#ipPane');
  pane.innerHTML = '';
  const tok = pane.dataset.tok = String(Math.random());
  const ctx = { pane, tok, refresh: () => showInstTab(k), alive: () => pane.dataset.tok === tok && document.body.contains(pane), dlg: { setTitle: () => renderInstanceHeader() } };
  if (k === 'overview') return paneOverview(ctx, i);
  if (k === 'server') return paneServer(ctx, i);
  if (k === 'console') return paneConsole(ctx, id);
  if (k === 'settings') { await paneVersion(ctx, i); if (ctx.alive()) paneInstSettings(ctx, curInst()); return; }
  if (k === 'screenshots') return paneShots(ctx, i);
  return paneFiles(ctx, i, k);
}

async function paneOverview({ pane, alive }, i) {
  pane.innerHTML = `${S.host[i.id] ? hostBox(i) : ''}<div class="ov-stats">
      <div class="stat"><span>Моды</span><b id="ovMods">…</b></div>
      <div class="stat"><span>Миры</span><b id="ovWorlds">…</b></div>
      <div class="stat"><span>Скриншоты</span><b id="ovShots">…</b></div>
      <div class="stat"><span>В игре</span><b>${i.playTime ? fmtTime(i.playTime) : '0 мин'}</b></div>
    </div>
    <div class="ov-grid">
      <button class="ov-act" data-o="friend"><i class="ic ic-userplus"></i><b>Играть с другом</b><span>Через интернет, без настройки роутера</span></button>
      <button class="ov-act" data-o="download"><i class="ic ic-download"></i><b>Скачать моды</b><span>Каталог Modrinth под эту версию</span></button>
      <button class="ov-act" data-o="optimize"><i class="ic ic-bolt"></i><b>Оптимизировать</b><span>Моды на FPS в один клик</span></button>
      <button class="ov-act" data-o="updates"><i class="ic ic-refresh"></i><b>Обновить моды</b><span>Свежие версии с Modrinth в один клик</span></button>
    </div>
    <div id="ovPack"></div>
    <div class="sec-h small"><h3>Последние добавленные моды</h3><button class="link" data-o="mods">Все моды</button></div>
    <div class="ov-mods" id="ovList"></div>`;
  pane.onclick = e => {
    const o = e.target.closest('[data-o]')?.dataset.o; if (!o) return;
    if (o === 'download') openDownloader(i, 'mod', () => showInstTab('overview'));
    if (o === 'friend') openFriend(i);
    if (o === 'updates') openModUpdates(i, () => showInstTab('overview'));
    if (o === 'copyhost') copyHost(i, false);
    if (o === 'invitehost') copyHost(i, true);
    if (o === 'optimize') optimizeInst(i);
    if (o === 'share') openShare(i);
    if (o === 'worlds') safe(() => api.call('inst:addLocal', i.id, 'saves')).then(r => r?.length && toast('Мир добавлен: ' + r.join(', ')));
    if (o === 'mods') showInstTab('mods');
  };
  if (i.pack?.source === 'modrinth' && i.pack.projectId) api.call('pack:check', i.id).then(u => { if (u && alive()) packUpdateBox($('#ovPack', pane), i, u); }).catch(() => {});
  const [mods, worlds, shots] = await Promise.all(['mods', 'saves', 'screenshots'].map(f => api.call('inst:files', i.id, f).catch(() => [])));
  if (!alive()) return;
  $('#ovMods').textContent = mods.filter(f => f.enabled).length; $('#ovWorlds').textContent = worlds.length; $('#ovShots').textContent = shots.length;
  const recent = mods.slice().sort((a, b) => b.mtime - a.mtime).slice(0, 8);
  $('#ovList').innerHTML = recent.length ? recent.map(f => `<div class="ov-mod"><img decoding="async" data-icon="${esc(f.icon || '')}" data-name="${esc(f.title || f.name)}" alt=""><div><b>${esc(f.title || f.name.replace(/\.(jar|disabled)/g, ''))}</b><span>${esc(f.version || '')}</span></div></div>`).join('') : '<div class="empty">Модов пока нет. Нажми «Скачать моды».</div>';
  $$('#ovList img').forEach(img => { imgFallback(img, img.dataset.name); img.src = iconSrc(img.dataset.icon, img.dataset.name); });
}

function openEditor(id, k = 'overview') { go('instance', { id, tab: k === 'version' ? 'settings' : k }); }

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
        <div class="ni-icon" title="Выбрать иконку"><img decoding="async" alt="" /></div>
        <div class="form-grid">
          <span class="u">Название:</span><input type="text" id="niName" placeholder="Название сборки" />
          <span class="u">Группа:</span><input type="text" id="niGroup" list="niGroups" placeholder="Без группы" />
          <datalist id="niGroups">${[...new Set(S.instances.map(x => x.group).filter(Boolean))].map(g => `<option value="${esc(g)}">`).join('')}</datalist>
        </div>
      </div>
      <div class="ni-main">
        <div class="sources">
          <div class="source" data-s="vanilla"><span class="sic" style="background:#5d9c3a">MC</span>Vanilla</div>
          <div class="source" data-s="import"><span class="sic" style="background:#c9a23d"><i class="ic ic-folder" style="width:13px;height:13px;background:#fff"></i></span>Импорт из файла</div>
          <div class="source" data-s="modrinth"><span class="sic" style="background:#1b1b1b"><img decoding="async" src="${MR_LOGO}" style="width:16px;height:16px"></span>Modrinth</div>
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
  const goSrc = s => {
    st.source = s; st.icon = null; ready(null);
    if (st.nameAuto) { nameIn.value = ''; nameIn.placeholder = 'Название сборки'; }
    $$('.source', R).forEach(x => x.classList.toggle('sel', x.dataset.s === s));
    page.innerHTML = ''; pages[s]();
    if (st.iconAuto) refreshIcon();
  };
  $$('.source', R).forEach(x => x.onclick = () => goSrc(x.dataset.s));

  okBtn.onclick = async () => {
    if (!st.make) return;
    okBtn.disabled = true; okBtn.textContent = 'Установка…';
    const meta = { name: nameIn.value.trim() || nameIn.placeholder, group: $('#niGroup', R).value.trim(), icon: st.icon, iconPath: st.iconPath };
    try {
      const inst = await st.make(meta);
      progress(null);
      S.selected = inst.id; m.close(); await loadInstances(); go('instance', { id: inst.id });
      toast(`Сборка «${inst.name}» готова`);
    } catch (e) {
      progress(null); toast(e.message, true);
      okBtn.disabled = false; okBtn.innerHTML = '<i class="ic ic-check"></i>OK';
    }
  };
  goSrc(startSource);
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
    <div class="hint-text">Поддерживаются модпаки Modrinth (.mrpack) и CurseForge (.zip с manifest.json) на Fabric и Quilt.<br>Миры (.zip с level.dat) добавляются на странице сборки (вкладка «Миры») или в каталоге «Карты».</div>`;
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
    title: isMr ? 'Modrinth' : 'CurseForge', logo: null,
    noKeyHtml: `<b>Для CurseForge нужен API-ключ.</b><br><br>Создай бесплатный ключ на <a href="https://console.curseforge.com/">console.curseforge.com</a> и вставь его в Настройки. Модпаки с Modrinth работают без ключа.`,
    onSelect: sel => {
      if (!sel) return ready(null);
      setName(sel.item.title); if (sel.item.icon_url) setIcon(sel.item.icon_url);
      if (!sel.versionId) return ready(null);
      const source = isMr ? { kind: 'modrinth', versionId: sel.versionId } : { kind: 'curseforge', modId: sel.item.id, fileId: +sel.versionId };
      ready(async meta => {
        const r = await api.call('pack:install', source, { ...meta, icon: meta.icon || sel.item.icon_url, banner: packBanner(sel.item.raw), projectId: sel.item.id });
        if (r.blocked?.length) showBlocked(r.blocked, r.inst?.id);
        return r.inst;
      });
    },
  });
  page.appendChild(b.el);
  b.run();
}

function showBlocked(list, instId) {
  const m = dialog({ title: 'Ещё один шаг', body: `<div class="hint-text">Автор ${list.length > 1 ? 'этих модов' : 'этого мода'} разрешил скачивать его только со своей страницы. Нажми «Скачать»: откроется страница CurseForge, файл скачается и сам ляжет в сборку.</div>
    <div class="mb-list">${list.map((b, n) => `<div class="mb-row" data-n="${n}"><div class="grow"><b>${esc(b.name)}</b><span class="muted">${esc(b.file)}</span></div>${instId && b.url ? `<button class="btn primary" data-dl="${n}"><i class="ic ic-download"></i>Скачать</button>` : b.url ? `<a data-u="${esc(b.url)}">Открыть страницу</a>` : ''}</div>`).join('')}</div>`,
    footer: `<span class="grow"></span><button class="btn" data-c>Позже</button>` });
  let left = list.length;
  $('[data-c]', m.root).onclick = m.close;
  m.root.addEventListener('click', async e => {
    const a = e.target.closest('[data-u]'); if (a) return api.call('open:url', a.dataset.u);
    const b = e.target.closest('[data-dl]'); if (!b) return;
    b.disabled = true; b.innerHTML = '<i class="ic ic-download"></i>Жду загрузку…';
    try {
      const r = await api.call('cf:manual', instId, list[+b.dataset.dl]);
      b.replaceWith(Object.assign(document.createElement('span'), { className: 'mb-ok', innerHTML: '<i class="ic ic-check"></i>Готово' }));
      toast(`${r.file} добавлен в сборку`);
      if (--left === 0) { $('[data-c]', m.root).textContent = 'Играть'; $('[data-c]', m.root).classList.add('ok'); $('[data-c]', m.root).onclick = () => { m.close(); go('instance', { id: instId }); }; }
    } catch (err) { b.disabled = false; b.innerHTML = '<i class="ic ic-download"></i>Скачать'; if (!/закрыто/.test(err.message)) toast(err.message, true); }
  });
}

// Редактор сборки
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
        ${folder === 'mods' ? `<button class="btn" data-a="updates"><i class="ic ic-refresh"></i>Обновить моды</button>` : ''}
        ${folder === 'saves' ? `<button class="btn" data-a="backup"><i class="ic ic-archive"></i>Бэкап мира</button><button class="btn" data-a="backups"><i class="ic ic-clock"></i>Все бэкапы</button><button class="btn" data-a="importmc"><i class="ic ic-download"></i>Из обычного Minecraft</button><button class="btn ${i.shared?.saves ? 'on' : ''}" data-a="sharesaves" title="Один набор миров на все сборки, где это включено"><i class="ic ic-link"></i>${i.shared?.saves ? 'Миры общие' : 'Сделать миры общими'}</button>` : ''}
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
        <td class="ico"><img decoding="async" data-icon="${esc(f.icon || '')}" data-name="${esc(nice(f))}" alt=""></td>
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
    if (a === 'updates') return openModUpdates(i, refresh);
    if (a === 'backups') return openBackups(i, refresh);
    if (a === 'importmc') return openImportSaves(i, refresh);
    if (a === 'sharesaves') {
      const on = !i.shared?.saves;
      if (on && !await confirmBox('Сделать миры общими? Они будут видны во всех сборках, где тоже включены общие миры. Мир, открытый в новой версии игры, может не открыться в старой.', 'Сделать общими')) return;
      try { i.shared = await api.call('inst:share', i.id, 'saves', on); toast(on ? 'Теперь миры общие' : 'Миры снова свои у этой сборки'); await loadInstances(); refresh(); } catch (e) { toast(e.message, true); }
      return;
    }
    const chosen = [...sel];
    if (a === 'backup') {
      if (!chosen.length) return toast('Выбери мир в списке', true);
      for (const w of chosen) { setStatus(`Бэкап «${w}»…`); try { await api.call('backup:create', i.id, w); toast(`Бэкап «${w}» готов`); } catch (er) { toast(er.message, true); } }
      setStatus('Готово'); return;
    }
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
  $('#shots', pane).innerHTML = files.filter(f => f.icon).reverse().map(f => `<img decoding="async" src="${esc(f.icon)}" title="${esc(f.name)}">`).join('') || '<div class="empty">Скриншотов пока нет. В игре они делаются на F2.</div>';
  $('#shots', pane).ondblclick = () => api.call('inst:open', i.id, 'screenshots');
}

// Обновление модов одной кнопкой
async function openModUpdates(i, onDone) {
  const m = dialog({ title: `Обновления модов · ${i.name}`, body: `<div class="upd-list"><div class="empty"><span class="spin"></span><br><br>Проверяю моды на Modrinth…</div></div>`, footer: `<span class="grow"></span><button class="btn" data-c>Закрыть</button><button class="btn primary" data-go3 disabled><i class="ic ic-download"></i>Обновить все</button>` });
  $('[data-c]', m.root).onclick = m.close;
  let list = [];
  try { list = await api.call('inst:checkUpdates', i.id); }
  catch (e) { $('.upd-list', m.root).innerHTML = `<div class="empty"><b>Не удалось проверить</b>${esc(e.message)}</div>`; return; }
  const box = $('.upd-list', m.root);
  if (!list.length) { box.innerHTML = '<div class="empty"><div class="ok-big"><i class="ic ic-check"></i></div><b>Все моды свежие</b>Обновлений под Minecraft ' + esc(i.mcVersion) + ' нет.</div>'; return; }
  box.innerHTML = `<div class="hint-text">Найдено обновлений: ${list.length}. Сними галочку с тех, что не нужно трогать.</div>` + list.map((u, k) => `<label class="upd-row" style="--i:${k}"><input type="checkbox" checked data-k="${k}"><img decoding="async" alt="" data-icon="${esc(u.icon || '')}" data-name="${esc(u.title || u.file)}"><span class="grow"><b>${esc(u.title || u.file)}</b><small>${esc(u.from)} <i class="ic ic-chevr"></i> <em>${esc(u.to)}</em></small></span></label>`).join('');
  $$('img[data-name]', box).forEach(img => { imgFallback(img, img.dataset.name); img.src = iconSrc(img.dataset.icon, img.dataset.name); });
  const go3 = $('[data-go3]', m.root); go3.disabled = false;
  go3.onclick = async () => {
    const pick = $$('input[data-k]', box).filter(c => c.checked).map(c => list[+c.dataset.k]);
    if (!pick.length) return toast('Ничего не выбрано', true);
    go3.disabled = true; go3.innerHTML = '<span class="spin"></span>Обновляю…';
    try {
      const r = await api.call('inst:applyUpdates', i.id, pick);
      progress(null); m.close();
      toast(r.failed.length ? `Обновлено ${r.done}, не получилось: ${r.failed.join(', ')}` : `Обновлено модов: ${r.done}`, !!r.failed.length);
      onDone?.();
    } catch (e) { progress(null); toast(e.message, true); go3.disabled = false; go3.innerHTML = '<i class="ic ic-download"></i>Обновить все'; }
  };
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
      provider: 'modrinth', type, title: 'Modrinth', logo: null, actionLabel: 'Скачать', bottomExtra: compat,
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
  pane.insertAdjacentHTML('beforeend', `<div class="console" id="con"></div><div class="row"><label class="chk"><input type="checkbox" id="cSteps"> Только шаги лаунчера</label><span class="grow"></span><button class="btn" id="cFile" title="Файл журнала последнего запуска: его можно отправить другу"><i class="ic ic-folder"></i>Файл журнала</button><button class="btn" id="cCopy"><i class="ic ic-copy"></i>Копировать журнал</button><button class="btn" id="cClear">Очистить</button></div>`);
  const con = $('#con', pane);
  con.innerHTML = (S.logs[id] || []).map(fmtLog).join('') || '<span class="con-empty" style="color:#777">Здесь появится журнал запуска: что делает лаунчер и что пишет игра.</span>';
  con.scrollTop = con.scrollHeight;
  $('#cClear', pane).onclick = () => { S.logs[id] = []; con.innerHTML = ''; };
  $('#cCopy', pane).onclick = async () => { const t = await api.call('logs:read', id).catch(() => '') || (S.logs[id] || []).join('\n'); await api.call('clipboard:write', t); toast('Журнал скопирован: вставь его в чат'); };
  $('#cFile', pane).onclick = () => api.call('logs:reveal', id);
  $('#cSteps', pane).onchange = e => con.classList.toggle('steps-only', e.target.checked);
  consoleSink = { id, con };
}
const fmtLog = l => `<div class="${/^\[OneLauncher/.test(l) ? (/ОШИБКА|причина|с ошибкой/.test(l) ? 'ol err' : 'ol') : /ERROR|Exception|FATAL|ОШИБКА/.test(l) ? 'err' : /WARN/.test(l) ? 'warn' : ''}">${esc(l)}</div>`;

function paneInstSettings({ pane }, i) {
  pane.insertAdjacentHTML('beforeend', `
    <div class="hint-text">Пустые поля берутся из общих настроек.</div>
    <div class="groupbox" style="margin-top:10px"><span class="gb-title">Память</span><div id="iRam"></div></div>
    <div class="groupbox" style="margin-top:10px"><span class="gb-title">Общие папки</span>
      <div class="hint-text" style="margin-bottom:10px">Общая папка видна во всех сборках, где эта галочка включена. Например, общие миры: один и тот же мир открывается из любой такой сборки.</div>
      <div class="sh-list">
        ${[['saves', 'Миры', 'Будь осторожен: мир из новой версии игры может не открыться в старой'], ['resourcepacks', 'Ресурспаки', ''], ['shaderpacks', 'Шейдеры', ''], ['mods', 'Моды', `Общие только со сборками на Minecraft ${i.mcVersion} + ${LOADER_NAME[i.loader]}: мод под другую версию не запустится`]].map(([k, n, h]) => `<label class="sh-row chk ${k === 'mods' && i.loader === 'vanilla' ? 'off' : ''}"><input type="checkbox" data-sh="${k}" ${i.shared?.[k] ? 'checked' : ''} ${k === 'mods' && i.loader === 'vanilla' ? 'disabled' : ''}><span><b>${n}</b>${h ? `<small>${esc(h)}</small>` : ''}</span></label>`).join('')}
      </div>
    </div>
    <div class="groupbox" style="margin-top:10px"><span class="gb-title">Java</span><div class="form-grid" style="margin-top:4px">
      <span>Путь к Java:</span><input type="text" id="iJava" value="${esc(i.javaPath || '')}" placeholder="как в общих настройках" />
      <span>Аргументы JVM:</span><input type="text" id="iArgs" value="${esc(i.jvmArgs || '')}" placeholder="как в общих настройках" />
    </div></div>
    <div><button class="btn ok" id="iSave"><i class="ic ic-check"></i>Применить</button></div>
    <div class="groupbox"><span class="gb-title">Настройки игры</span>
      <div class="gs-row"><div class="grow"><b>Мои настройки</b><span class="hint-text">Клавиши, звук, чувствительность мыши и графика. Сохрани один раз и переноси в любую сборку.</span></div>
        <button class="btn" id="iProfSave">Сохранить отсюда</button><button class="btn" id="iProfApply">Применить сюда</button></div>
      <div class="gs-row"><div class="grow"><b>Графика под мой компьютер</b><span class="hint-text">Лаунчер смотрит на видеокарту, память и процессор и ставит дальность прорисовки, частицы и тени так, чтобы игра шла плавно.</span></div>
        <button class="btn" id="iGfx"><i class="ic ic-bolt"></i>Подобрать</button></div>
    </div>`);
  const ram = ramControl($('#iRam', pane), i.ramMax || 0, 'inherit');
  $$('[data-sh]', pane).forEach(c => c.onchange = async () => {
    c.disabled = true;
    try { await api.call('inst:share', i.id, c.dataset.sh, c.checked); toast(c.checked ? 'Папка стала общей' : 'Папка снова своя у этой сборки'); loadInstances(); }
    catch (e) { c.checked = !c.checked; toast(e.message, true); }
    c.disabled = false;
  });
  $('#iProfSave', pane).onclick = () => safe(() => api.call('profile:save', i.id), 'Настройки сохранены: теперь их можно применить к любой сборке');
  $('#iProfApply', pane).onclick = async () => { const r = await safe(() => api.call('profile:apply', i.id)); if (r === false) toast('Сначала сохрани свои настройки в какой-нибудь сборке', true); else if (r) toast('Твои настройки перенесены в эту сборку'); };
  $('#iGfx', pane).onclick = async () => {
    if (i.running) return toast('Закрой игру: настройки применятся при следующем запуске', true);
    const r = await safe(() => api.call('gfx:auto', i.id));
    if (r) toast(`${r.name}: дальность ${r.renderDistance} чанков. Видеокарта: ${r.gpu}, память ${r.ram} ГБ`);
  };
  $('#iSave', pane).onclick = async () => {
    await safe(() => api.call('inst:update', i.id, { ramMin: null, ramMax: ram.value() || null, javaPath: $('#iJava', pane).value.trim(), jvmArgs: $('#iArgs', pane).value.trim() }), 'Сохранено');
    loadInstances();
  };
}

// Запуск
async function launchInst(id, extra) {
  const i = S.instances.find(x => x.id === id);
  if (!i || i.running) return;
  S.logs[id] = [];
  setStatus(extra?.join ? `«${i.name}»: захожу к другу на ${extra.join}…` : `Запуск «${i.name}»…`);
  try { await api.call('inst:launch', id, extra || null); }
  catch (e) { toast('Ошибка запуска: ' + e.message, true); setStatus('Ошибка запуска'); progress(null); pushLog(id, 'ОШИБКА: ' + e.message); }
}
function setStatus(t) { $('#statusText').textContent = t; }
function progress(p) {
  const box = $('#progress');
  if (!p) { box.classList.remove('on'); return; }
  box.classList.add('on');
  box.style.setProperty('--p', (p.total ? Math.min(100, (p.current / p.total) * 100) : 0) + '%');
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
    c.querySelector('.con-empty')?.remove();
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
        <div class="doc-head"><div class="mascot sm" data-state="think" id="docMascot"><img decoding="async" src="mascot.png" alt=""></div><div><b>Помощник разбирается</b><div class="hint-text" id="docSub">${esc(data.reason || 'Игра закрылась с ошибкой')} · код ${esc(String(data.code))}</div></div></div>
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
  if (kind === 'host') onHost(id, data);
  if (kind === 'gpuwarn') toast(`${name} запустилась на встроенной видеокарте (${data.now}). Открой Параметры Windows → Система → Дисплей → Графика, найди Java и выбери «Высокая производительность» (${data.strong}), потом перезапусти игру.`, true);
  if (kind === 'closed') {
    if (S.host[id]) onHost(id, null);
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
const catalogCache = {};
const targetSelects = new Set();

function targetPicker(onChange) {
  const wrap = el(`<label class="lbl"><span>В сборку</span><select></select></label>`);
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

// Навигация между страницами
const NAV = { page: 'home', arg: null, history: [] };
const PAGE_TITLES = { home: 'Главная', library: 'Мои сборки', browse: 'Каталог', top: 'Популярное', servers: 'Серверы', friends: 'Друзья', skins: 'Скины', ai: 'Помощник', theme: 'Оформление' };
const VIEW_OF = { home: 'view-home', library: 'view-library', instance: 'view-instance', browse: 'view-catalog', top: 'view-top', servers: 'view-servers', friends: 'view-friends', skins: 'view-skins', ai: 'view-ai', theme: 'view-theme' };
let currentTab = 'home';
let CAT_TAB = 'mod';

// плавная смена страниц: браузер сам делает перекрёстное затухание (View Transitions)
function go(page, arg = null, opt = {}) {
  const run = () => goNow(page, arg, opt);
  const calm = document.body.classList.contains('idle') || document.body.classList.contains('still') || matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (document.startViewTransition && !calm && booted && (NAV.page !== page || page === 'instance')) document.startViewTransition(run);
  else run();
}
let booted = false;
function moveSbInd() {
  const b = $('#tabs button.active'), ind = $('#sbInd');
  if (!ind) return;
  if (!b) { ind.style.opacity = 0; return; }
  ind.style.opacity = 1;
  ind.style.transform = `translateY(${b.offsetTop}px)`;
  ind.style.height = b.offsetHeight + 'px';
}
function goNow(page, arg = null, { back = false } = {}) {
  if (!back && NAV.page && !(NAV.page === page && JSON.stringify(NAV.arg) === JSON.stringify(arg))) NAV.history.push({ page: NAV.page, arg: NAV.arg });
  if (NAV.history.length > 30) NAV.history.shift();
  NAV.page = page; NAV.arg = arg ? { ...arg } : null; currentTab = page;
  document.body.dataset.page = page;
  consoleSink = null;
  $$('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.page === page));
  moveSbInd();
  $$('.view').forEach(v => v.classList.toggle('active', v.id === VIEW_OF[page]));
  $('#tbTitle').textContent = page === 'home' ? '' : PAGE_TITLES[page] || '';
  $('#tbBack').hidden = page !== 'instance';
  renderSidebarRecent();
  if (page === 'home') renderHome();
  if (page === 'library') renderInstances();
  if (page === 'instance') renderInstancePage(arg.id, arg.tab);
  if (page === 'browse') showCatalog(arg?.cat || CAT_TAB);
  if (page === 'top') showTop();
  if (page === 'ai') showAi();
  if (page === 'friends') renderFriends();
  if (page === 'servers') renderServers();
  if (page === 'theme') renderThemePage();
  if (page === 'skins') renderSkins(); else if (SKIN.viewer) SKIN.viewer.renderPaused = true;
}
function goBack() { const h = NAV.history.pop(); if (h) go(h.page, h.arg, { back: true }); else go('library', null, { back: true }); }

// совместимость со старыми вызовами
function switchTab(tab) {
  if (tab === 'instances') return go('library');
  if (['mod', 'modpack', 'resourcepack', 'shader', 'maps'].includes(tab)) return go('browse', { cat: tab });
  return go(tab);
}

function showCatalog(tab) {
  CAT_TAB = tab;
  $$('#catTabs button').forEach(b => b.classList.toggle('on', b.dataset.cat === tab));
  const page = $('#catalogPage'), maps = $('#mapsPage');
  if (!marqueeLoaded) loadMarquee();
  if (tab === 'maps') { page.hidden = true; maps.hidden = false; $('#marquee').hidden = true; return showMaps(); }
  page.hidden = false; maps.hidden = true; $('#marquee').hidden = false;
  [...page.children].forEach(c => c.style.display = 'none');
  if (!catalogCache[tab]) {
    let b;
    if (tab === 'modpack') {
      b = createBrowser({ provider: 'modrinth', type: 'modpack', actionLabel: 'Установить',
        onAction: async sel => {
          try {
            const r = await api.call('pack:install', { kind: 'modrinth', versionId: sel.versionId }, { name: sel.item.title, icon: sel.item.icon_url, banner: packBanner(sel.item.raw), projectId: sel.item.id });
            progress(null); if (r.blocked?.length) showBlocked(r.blocked, r.inst?.id);
            S.selected = r.inst.id; await loadInstances(); toast(`Модпак «${sel.item.title}» установлен`);
          } catch (e) { progress(null); toast(e.message, true); throw e; }
        } });
    } else {
      const compat = el(`<label class="chk"><input type="checkbox" checked> только совместимые</label>`);
      const extra = el('<span class="row"></span>');
      extra.append(targetPicker(() => b.run()), compat);
      b = createBrowser({ provider: 'modrinth', type: tab, actionLabel: 'Скачать', bottomExtra: extra,
        filter: () => { const t = targetInst(); return $('input', compat).checked && t ? { gameVersion: t.mcVersion, loader: tab === 'mod' && t.loader !== 'vanilla' ? t.loader : undefined } : {}; },
        onAction: sel => {
          const t = targetInst();
          if (!t) { toast('Сначала создай сборку', true); return Promise.reject(); }
          if (tab === 'mod' && t.loader === 'vanilla') { toast(`В «${t.name}» нет загрузчика модов. Выбери сборку с Fabric, Forge или Quilt.`, true); return Promise.reject(); }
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
  // карточки грузим сразу, не дожидаясь списка версий
  loadHero();
  loadTop(true);
  const chips = ['', '1.21.1', '1.20.1', '1.19.2', '1.18.2'];
  try { const latest = (await getVersions()).find(v => v.type === 'release'); if (latest && !chips.includes(latest.id)) chips.splice(1, 0, latest.id); } catch {}
  $('#topVers').innerHTML = chips.map(v => `<button data-v="${esc(v)}" class="${v === TOP.version ? 'on' : ''}">${v || 'Все версии'}</button>`).join('');
  $('#topVers').onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; TOP.version = b.dataset.v; $$('#topVers button').forEach(x => x.classList.toggle('on', x === b)); loadTop(true); };
  $('#topSort').onclick = e => { const b = e.target.closest('[data-s]'); if (!b) return; TOP.sort = b.dataset.s; $$('#topSort button').forEach(x => x.classList.toggle('on', x === b)); loadTop(true); };
  $('#topQ').oninput = debounce(() => loadTop(true), 400);
  $('#topMore').onclick = () => loadTop(false);
}

function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

async function loadHero() {
  const box = $('#topHero');
  box.innerHTML = '<div class="hero-skel"></div>';
  try {
    const r = await api.call('mr:search', { type: 'modpack', sort: 'follows', limit: 12, loaders: PACK_LOADERS });
    const list = r.hits.filter(packBanner).slice(0, 6);
    if (!list.length) { box.remove(); return; }
    box.innerHTML = `<div class="hero-track">${list.map((h, i) => `
      <div class="hero-slide ${i ? '' : 'on'}" style="--acc:${typeof h.color === 'number' ? '#' + h.color.toString(16).padStart(6, '0') : '#1b2631'}">
        <img decoding="async" class="hero-bg" src="${esc(remoteImg(packBanner(h)))}" alt="">
        <div class="hero-shade"></div>
        <div class="hero-body">
          <div class="hero-rank"><i class="ic ic-star"></i>Выбор игроков · #${i + 1}</div>
          <div class="hero-title"><img decoding="async" src="${esc(iconSrc(h.icon_url, h.title))}" alt=""><h1>${esc(h.title)}</h1></div>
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
      <div class="tc-head"><img decoding="async" class="tc-ic" src="${esc(iconSrc(h.icon_url, h.title))}" alt=""><div><div class="tc-t">${esc(h.title)}</div><div class="tc-a">от ${esc(h.author)}</div></div></div>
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
    const r = await api.call('pack:install', { kind: 'modrinth', versionId }, { name: h.title, icon: h.icon_url, group: 'Модпаки', banner: packBanner(h), projectId: id });
    progress(null);
    if (r.blocked?.length) showBlocked(r.blocked, r.inst?.id);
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
    if (inst) { m.close(); go('instance', { id: inst.id }); launchInst(inst.id); }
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
  const b = $('#ipPane [data-o="optimize"]');
  if (b) b.disabled = true;
  setStatus(`Оптимизация «${i.name}»…`);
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



// Друзья
const FR = { code: '', friends: [], connected: false, chatWith: null };
const agoFine = t => { const m = Math.round((Date.now() - t) / 60000); return m < 2 ? 'только что' : m < 60 ? `${m} мин назад` : m < 1440 ? `${Math.round(m / 60)} ч назад` : timeAgo(t); };
const FR_ST = { online: 'В сети', playing: 'Играет', hosting: 'Открыл мир', offline: 'Не в сети' };
function frStatus(f) {
  if (f.st === 'hosting') return `Открыл мир «${esc(f.pack?.n || '')}» · ${esc(f.pack?.v || '')} ${LOADER_NAME[f.pack?.l] || ''}`;
  if (f.st === 'playing') return `Играет в «${esc(f.pack?.n || '')}» · ${esc(f.pack?.v || '')} ${LOADER_NAME[f.pack?.l] || ''}`;
  if (f.st === 'online') return 'В сети';
  return f.seen ? `Был в сети ${agoFine(f.seen)}` : 'Ещё не заходил';
}
function onFriends(snap) {
  Object.assign(FR, snap);
  const on = FR.friends.filter(f => f.st !== 'offline').length;
  const unread = FR.friends.reduce((a, f) => a + (f.unread || 0), 0);
  $('#frCount').textContent = unread || on || '';
  $('#frCount').classList.toggle('on', on > 0 && !unread);
  $('#frCount').classList.toggle('unread', unread > 0);
  if (NAV.page === 'friends') renderFriends();
}
api.on('friends:update', onFriends);
api.on('friends:event', ev => {
  if (ev.type === 'added-me') toast(`${ev.nick} добавил тебя в друзья`);
  if (ev.type === 'msg') {
    if (NAV.page === 'friends' && FR.chatWith === ev.id) api.call('friends:chat', ev.id).then(drawMsgs);
    else {
      const b = updateBanner(`<i class="ic ic-send"></i><span><b>${esc(ev.nick)}</b>: ${esc(String(ev.text).slice(0, 120))}</span><button class="btn accent" data-r>Ответить</button><button class="btn" data-no>Позже</button>`);
      $('[data-r]', b).onclick = () => { updateBanner(null); go('friends'); setTimeout(() => openChat(ev.id), 100); };
      $('[data-no]', b).onclick = () => updateBanner(null);
    }
  }
  if (ev.type === 'hosting' || ev.type === 'invite') {
    const what = ev.type === 'invite' ? 'зовёт тебя в свой мир' : 'открыл мир';
    const b = updateBanner(`<i class="ic ic-users"></i><span><b>${esc(ev.nick)}</b> ${what} «${esc(ev.pack?.n || '')}»<br><span class="muted">${esc(ev.pack?.v || '')} ${LOADER_NAME[ev.pack?.l] || ''}</span></span><button class="btn accent" data-j>Зайти</button><button class="btn" data-no>Позже</button>`);
    $('[data-j]', b).onclick = () => { updateBanner(null); joinFriend({ ...ev, addr: ev.addr }); };
    $('[data-no]', b).onclick = () => updateBanner(null);
  }
});

async function addFriend(code) {
  try { onFriends(await api.call('friends:add', code)); toast('Друг добавлен. Он появится в списке, когда откроет лаунчер.'); return true; }
  catch (e) { toast(e.message, true); return false; }
}

// зайти к другу: ищем такую же сборку, если нет — предлагаем поставить по коду
async function joinFriend(f) {
  if (!f.addr) return toast('Друг сейчас не открыл мир', true);
  const p = f.pack || {};
  const same = S.instances.filter(i => i.mcVersion === p.v && i.loader === p.l);
  const exact = same.find(i => i.name === p.n);
  if (exact) {
    if (exact.running) return toast('Эта сборка уже запущена. Закрой игру и попробуй снова.', true);
    go('instance', { id: exact.id }); launchInst(exact.id, { join: f.addr });
    return;
  }
  if (f.code && !same.find(i => i.name === p.n)) {
    // у меня нет такой сборки: ставим её по коду друга и сразу заходим
    setStatus(`Ставлю сборку друга «${p.n}»…`);
    toast(`Ставлю сборку «${p.n}», как у ${f.nick || 'друга'}. После установки игра сама подключится.`);
    try {
      const inst = await api.call('share:import', f.code, { name: p.n, group: 'От друзей' });
      progress(null); await loadInstances();
      go('instance', { id: inst.id }); launchInst(inst.id, { join: f.addr });
    } catch (e) { progress(null); toast('Не получилось поставить сборку: ' + e.message, true); setStatus('Ошибка'); }
    return;
  }
  if (same.length === 1) { go('instance', { id: same[0].id }); launchInst(same[0].id, { join: f.addr }); return; }
  openFriend(same[0] || S.instances.find(x => x.id === S.selected) || S.instances[0], 'join', f.addr);
}

function renderFriends() {
  const box = $('#friendsPage');
  if (!box.dataset.built) {
    box.dataset.built = '1';
    box.innerHTML = `
      <div class="fr-top">
        <div class="card fr-me">
          <div class="fr-me-h"><b>Твой код друга</b><span class="fr-conn" id="frConn"></span></div>
          <div class="hint-text">Отправь его другу. Когда он добавит код, вы появитесь друг у друга в списке, сможете переписываться и видеть скины друг друга в игре.</div>
          <code class="fr-code" id="frCode"></code>
          <div class="row"><button class="btn primary" data-f="copyinv"><i class="ic ic-send"></i>Скопировать приглашение</button><button class="btn" data-f="copycode"><i class="ic ic-copy"></i>Только код</button></div>
        </div>
        <div class="card fr-add">
          <b>Добавить друга</b>
          <div class="hint-text">Вставь код, который прислал друг. Он начинается с OLF1:</div>
          <div class="row nowrap"><input type="text" id="frCodeIn" placeholder="OLF1:…" spellcheck="false"><button class="btn primary" data-f="add"><i class="ic ic-plus"></i>Добавить</button></div>
        </div>
      </div>
      <div class="fr-body"><div class="fr-lists" id="frLists"></div><div class="fr-chat card" id="frChat" hidden></div></div>`;
    $('#frCodeIn', box).onkeydown = e => { if (e.key === 'Enter') $('[data-f=add]', box).click(); };
    box.onclick = async e => {
      const b = e.target.closest('[data-f]');
      const row = e.target.closest('.fr-row');
      if (!b && row) return openChat(row.dataset.id);
      if (!b) return;
      const a = b.dataset.f, f = FR.friends.find(x => x.id === b.closest('[data-id]')?.dataset.id);
      if (a === 'copycode') { await api.call('clipboard:write', FR.code); toast('Код друга скопирован'); }
      if (a === 'copyinv') { const url = await api.call('share:launcherUrl'); await api.call('clipboard:write', `Давай играть в Minecraft вместе!\n1) Скачай лаунчер OneLauncher: ${url}\n2) Скопируй это сообщение и открой лаунчер, он сам добавит меня в друзья.\n\nМой код друга: ${FR.code}`); toast('Приглашение скопировано, отправь его другу'); }
      if (a === 'add') { const inp = $('#frCodeIn', box); if (await addFriend(inp.value)) inp.value = ''; }
      if (a === 'join' && f) joinFriend(f);
      if (a === 'pack' && f?.code) openCreate('code', f.code);
      if (a === 'chat' && f) openChat(f.id);
      if (a === 'invite' && f) { try { await api.call('friends:invite', f.id); toast(`${f.nick} получил приглашение`); } catch (er) { toast(er.message, true); } }
      if (a === 'more' && f) popMenu(b, [
        { icon: 'trash', label: 'Удалить из друзей', danger: true, run: async () => { if (await confirmBox(`Удалить ${f.nick} из друзей?`)) { if (FR.chatWith === f.id) closeChat(); onFriends(await api.call('friends:remove', f.id)); } } },
      ]);
    };
  }
  $('#frConn').className = `fr-conn ${FR.connected ? 'on' : ''}`; $('#frConn').textContent = FR.connected ? 'Подключено' : 'Подключение…';
  $('#frCode').textContent = FR.code || '…'; $('#frCode').title = FR.code;
  const online = FR.friends.filter(f => f.st !== 'offline').sort((a, b) => (b.st === 'hosting') - (a.st === 'hosting'));
  const offline = FR.friends.filter(f => f.st === 'offline').sort((a, b) => (b.seen || 0) - (a.seen || 0));
  const hosting = Object.keys(S.host).length > 0;
  const row = f => `<div class="fr-row ${f.st} ${FR.chatWith === f.id ? 'sel' : ''}" data-id="${esc(f.id)}">
      <div class="fr-ava"><img decoding="async" src="${monogram(f.nick, false)}" alt=""><i></i></div>
      <div class="grow"><b>${esc(f.nick)}${f.hasSkin ? '<em class="fr-skin" title="Ты увидишь его скин в игре"><i class="ic ic-shirt"></i></em>' : ''}</b><span>${frStatus(f)}</span></div>
      ${f.unread ? `<span class="fr-unread">${f.unread}</span>` : ''}
      ${f.st === 'hosting' ? `<button class="btn primary" data-f="join"><i class="ic ic-play"></i>Зайти</button>` : ''}
      ${hosting && f.st !== 'offline' && f.st !== 'hosting' ? `<button class="btn" data-f="invite"><i class="ic ic-send"></i>Позвать</button>` : ''}
      ${f.code && f.st !== 'offline' ? `<button class="btn icon sm-i" data-f="pack" title="Поставить его сборку"><i class="ic ic-download"></i></button>` : ''}
      <button class="btn icon sm-i ghost" data-f="more" title="Ещё"><i class="ic ic-more"></i></button>
    </div>`;
  $('#frLists').innerHTML = FR.friends.length ? `
      ${online.length ? `<div class="sec-h small"><h3>В сети · ${online.length}</h3></div><div class="fr-list">${online.map(row).join('')}</div>` : ''}
      ${offline.length ? `<div class="sec-h small"><h3>Не в сети · ${offline.length}</h3></div><div class="fr-list">${offline.map(row).join('')}</div>` : ''}`
    : `<div class="empty big"><img decoding="async" src="mascot.png" class="empty-mascot" alt=""><b>Пока никого</b>Отправь другу приглашение: он скачает лаунчер, и вы сразу окажетесь в списке друзей друг у друга.</div>`;
  if (FR.chatWith) drawChatHead();
}

// ---------- переписка ----------
async function openChat(id) {
  FR.chatWith = id;
  $('#frChat').hidden = false; $('.fr-body').classList.add('chatting');
  $$('.fr-row').forEach(r => r.classList.toggle('sel', r.dataset.id === id));
  $('#frChat').innerHTML = `<div class="ch-head"></div><div class="ch-msgs"></div><div class="ch-in"><input type="text" maxlength="1000" placeholder="Сообщение…" spellcheck="false"><button class="ai-send" title="Отправить"><i class="ic ic-send"></i></button></div>`;
  drawChatHead();
  const inp = $('#frChat .ch-in input');
  const sendIt = async () => {
    const t = inp.value.trim(); if (!t) return;
    inp.value = '';
    try { drawMsgs(await api.call('friends:send', id, t)); } catch (e) { toast(e.message, true); inp.value = t; }
  };
  inp.onkeydown = e => { if (e.key === 'Enter') sendIt(); };
  $('#frChat .ai-send').onclick = sendIt;
  drawMsgs(await api.call('friends:chat', id));
  inp.focus();
}
function closeChat() { FR.chatWith = null; $('#frChat').hidden = true; $('.fr-body').classList.remove('chatting'); }
function drawChatHead() {
  const f = FR.friends.find(x => x.id === FR.chatWith), h = $('#frChat .ch-head'); if (!f || !h) return;
  h.innerHTML = `<div class="fr-ava ${f.st}"><img decoding="async" src="${monogram(f.nick, false)}" alt=""><i></i></div><div class="grow"><b>${esc(f.nick)}</b><span class="muted">${frStatus(f)}</span></div><button class="btn icon sm-i ghost" id="chClose" title="Закрыть"><i class="ic ic-x"></i></button>`;
  $('#chClose').onclick = closeChat;
}
function drawMsgs(list) {
  const box = $('#frChat .ch-msgs'); if (!box) return;
  let lastDay = '';
  box.innerHTML = list.length ? list.map(m => {
    const d = new Date(m.t), day = d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
    const sep = day !== lastDay ? `<div class="ch-day">${esc(day)}</div>` : ''; lastDay = day;
    return `${sep}<div class="ch-m ${m.me ? 'me' : ''}"><span>${esc(m.text)}</span><small>${d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</small></div>`;
  }).join('') : '<div class="ch-empty">Напиши первым: «го играть?»</div>';
  box.scrollTop = box.scrollHeight;
}

// Игра с другом
const ADDR_RE = /^[a-z0-9.-]+\.[a-z]{2,}(:\d{1,5})?$|^\d{1,3}(\.\d{1,3}){3}(:\d{1,5})?$/i;
function hostBox(i) {
  return `<div class="host-box"><div class="hb-dot"></div><div class="grow"><b>Мир открыт для друга</b><div class="hint-text">Отправь этот адрес. Друг вставит его в лаунчер или в игре: «Сетевая игра» → «Прямое подключение».</div></div>
    <code class="hb-addr">${esc(S.host[i.id])}</code><button class="btn" data-o="copyhost"><i class="ic ic-copy"></i>Адрес</button><button class="btn primary" data-o="invitehost"><i class="ic ic-send"></i>Приглашение</button></div>`;
}
async function copyHost(i, full) {
  const addr = S.host[i.id]; if (!addr) return;
  let text = addr;
  if (full) {
    let code = '';
    try { code = (await api.call('share:code', i.id)).code; } catch {}
    const url = await api.call('share:launcherUrl');
    text = `Заходи ко мне в Minecraft!\nАдрес: ${addr}\n\nУ кого есть OneLauncher: скопируй это сообщение и открой лаунчер, он сам предложит зайти.${code ? `\nЕсли у тебя нет моей сборки «${i.name}», сначала поставь её по коду:\n${code}` : ''}${FR.code ? `\n\nДобавь меня в друзья, чтобы видеть, когда я открываю мир:\n${FR.code}` : ''}\n\nЛаунчер: ${url}`;
  }
  await api.call('clipboard:write', text);
  toast(full ? 'Приглашение скопировано, отправь его другу' : 'Адрес скопирован');
}
function onHost(id, addr) {
  if (addr) S.host[id] = addr; else delete S.host[id];
  const i = S.instances.find(x => x.id === id);
  if (addr && i) {
    const b = updateBanner(`<i class="ic ic-userplus"></i><span>Мир «${esc(i.name)}» открыт для друга<br><b>${esc(addr)}</b></span><button class="btn accent" data-inv>Приглашение</button><button class="btn" data-cp>Адрес</button>`);
    $('[data-inv]', b).onclick = () => copyHost(i, true);
    $('[data-cp]', b).onclick = () => { copyHost(i, false); updateBanner(null); };
  } else if ($('#updBanner')?.textContent.includes('открыт для друга')) updateBanner(null);
  if (NAV.page === 'instance' && NAV.arg?.id === id && NAV.arg.tab === 'overview') showInstTab('overview');
  if (NAV.page === 'friends') renderFriends();
}

async function prepareFriend(i) {
  if (i.loader === 'vanilla') {
    const ok = await confirmBox(`В «${i.name}» нет загрузчика модов, а для игры через интернет нужен маленький мод. Переключить сборку на Fabric? Миры останутся.`, 'Переключить на Fabric');
    if (!ok) return null;
    await api.call('inst:update', i.id, { loader: 'fabric', loaderVersion: null });
    await loadInstances();
  }
  const r = await api.call('friend:setup', i.id);
  progress(null);
  if (!r.ready) { toast(`Для Minecraft ${i.mcVersion} на ${LOADER_NAME[i.loader]} нет мода e4mc. Выбери другую версию игры.`, true); return null; }
  if (r.unavailable.length) toast(`Не нашёл под эту версию: ${r.unavailable.join(', ')}. Друг сможет зайти, только если у него лицензия.`, true);
  return r;
}

function openFriend(i, mode = 'host', presetAddr = '') {
  if (!i) return toast('Сначала создай сборку', true);
  const m = dialog({ title: 'Играть с другом', body: `
    <div class="seg fr-seg"><button data-m="host">Я создаю мир</button><button data-m="join">Захожу к другу</button></div>
    <div class="fr-pane" data-p="host">
      <div class="fr-steps">
        <div><em>1</em><div><b>Подготовка</b><span>Лаунчер поставит в «${esc(i.name)}» два мода: e4mc открывает мир в интернет без настройки роутера, LAN World Plug-n-Play пускает игроков без лицензии.</span></div></div>
        <div><em>2</em><div><b>Открой мир для друга</b><span>Зайди в мир, нажми Esc → «Открыть для сети». Поставь «Онлайн-режим: Выключен» и нажми «Открыть мир».</span></div></div>
        <div><em>3</em><div><b>Отправь адрес</b><span>Лаунчер сам поймает адрес вида <code>что-то.e4mc.link</code> и предложит скопировать приглашение.</span></div></div>
      </div>
      <div class="hint-text">У друга должна быть такая же сборка. Если её нет, отправь ему код через «Поделиться», приглашение тоже его содержит.</div>
    </div>
    <div class="fr-pane" data-p="join">
      <label class="field"><span>Адрес мира друга</span><input type="text" id="frAddr" placeholder="например, cool-name.eu.e4mc.link" spellcheck="false" value="${esc(presetAddr)}"></label>
      <label class="field"><span>Сборка</span><select id="frInst">${S.instances.map(x => `<option value="${esc(x.id)}" ${x.id === i.id ? 'selected' : ''}>${esc(x.name)} · ${esc(x.mcVersion)} ${LOADER_NAME[x.loader]}</option>`).join('')}</select></label>
      <div class="hint-text">Выбери ту же сборку, что у друга: та же версия Minecraft и те же моды. Игра запустится и сразу подключится.</div>
    </div>`,
    footer: `<button class="btn" data-share><i class="ic ic-share"></i>Поделиться сборкой</button><span class="grow"></span><button class="btn" data-c>Отмена</button><button class="btn primary" data-go2><i class="ic ic-play"></i><span>Подготовить и играть</span></button>` });
  const R = m.root;
  const set = k => {
    mode = k;
    $$('.fr-seg button', R).forEach(b => b.classList.toggle('on', b.dataset.m === k));
    $$('.fr-pane', R).forEach(p => p.hidden = p.dataset.p !== k);
    $('[data-go2] span', R).textContent = k === 'host' ? 'Подготовить и играть' : 'Подключиться';
    $('[data-share]', R).hidden = k !== 'host';
    if (k === 'join') setTimeout(() => $('#frAddr', R).focus(), 50);
  };
  $$('.fr-seg button', R).forEach(b => b.onclick = () => set(b.dataset.m));
  $('[data-c]', R).onclick = m.close;
  $('[data-share]', R).onclick = () => { m.close(); openShare(i); };
  $('#frAddr', R).onkeydown = e => { if (e.key === 'Enter') $('[data-go2]', R).click(); };
  $('[data-go2]', R).onclick = async e => {
    const btn = e.currentTarget;
    let target = i, extra = null;
    if (mode === 'join') {
      const addr = $('#frAddr', R).value.trim().replace(/^.*?:\/\//, '').replace(/\/.*$/, '');
      if (!ADDR_RE.test(addr)) { toast('Вставь адрес, который прислал друг', true); return; }
      target = S.instances.find(x => x.id === $('#frInst', R).value) || i;
      extra = { join: addr };
    }
    if (target.running) { toast('Эта сборка уже запущена. Закрой игру и попробуй снова.', true); return; }
    btn.disabled = true; $('span', btn).textContent = 'Готовлю…';
    try {
      if (mode === 'host') {
        const r = await prepareFriend(target);
        if (!r) { btn.disabled = false; set(mode); return; }
      }
      m.close();
      const fresh = S.instances.find(x => x.id === target.id) || target;
      go('instance', { id: fresh.id });
      launchInst(fresh.id, extra);
      if (mode === 'host') toast('Игра запускается. Зайди в мир и открой его для сети (Esc → «Открыть для сети»).');
    } catch (er) { progress(null); toast(er.message, true); btn.disabled = false; set(mode); }
  };
  set(mode);
}

// Поделиться с другом
async function inviteText(code, name) {
  const url = await api.call('share:launcherUrl');
  return code
    ? `Давай играть вместе!\n1) Скачай лаунчер OneLauncher: ${url}\n2) Скопируй код ниже и открой лаунчер — он сам предложит поставить мою сборку «${name}».\n\n${code}`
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
    <div class="share-hero"><img decoding="async" src="${esc(iconSrc(i.icon, i.name))}" alt=""><div><b>${esc(i.name)}</b><div class="hint-text">Minecraft ${esc(i.mcVersion)} · ${LOADER_NAME[i.loader]}</div></div></div>
    <div class="share-opt"><div class="so-ic"><i class="ic ic-send"></i></div><div class="grow"><b>Сообщение для друга</b><div class="hint-text">Ссылка на лаунчер и код сборки одним текстом. Вставь в Telegram, Viber или Discord: другу останется скачать лаунчер и открыть его.</div></div><button class="btn accent" data-invite disabled><i class="ic ic-copy"></i>Скопировать</button></div>
    <div class="share-opt"><div class="so-ic"><i class="ic ic-link"></i></div><div class="grow"><b>Только код сборки</b><div class="hint-text">Если у друга уже есть OneLauncher.</div><textarea class="code-box" id="shCode" rows="2" readonly>Считаю моды…</textarea></div><button class="btn" data-code disabled><i class="ic ic-copy"></i>Код</button></div>
    <div class="share-opt"><div class="so-ic"><i class="ic ic-box"></i></div><div class="grow"><b>Файл .mrpack</b><div class="hint-text">Вместе с настройками модов. Открывается в OneLauncher и других лаунчерах через импорт файла.</div></div><button class="btn" data-file><i class="ic ic-download"></i>Сохранить</button></div>
    <div class="hint-text" id="shNote"></div>`,
    footer: `<span class="grow"></span><button class="btn" data-c>Готово</button>` });
  $('[data-c]', m.root).onclick = m.close;
  let code = '';
  try {
    const r = await api.call('share:code', i.id);
    code = r.code;
    $('#shCode', m.root).value = code;
    $('[data-invite]', m.root).disabled = $('[data-code]', m.root).disabled = false;
    if (r.missing.length) $('#shNote', m.root).innerHTML = `Не с Modrinth и не попадут в код (${r.missing.length}): ${esc(r.missing.slice(0, 6).join(', '))}${r.missing.length > 6 ? '…' : ''}. Чтобы передать всё, отправь файл .mrpack.`;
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
    const addr = t && t.trim().match(/^[a-z0-9-]+(\.[a-z0-9-]+)*\.e4mc\.link$/i);
    if (addr && addr[0] !== lastClip && localStorage['clipSeen'] !== addr[0] && !Object.values(S.host).includes(addr[0])) {
      lastClip = addr[0]; localStorage['clipSeen'] = addr[0];
      const b = updateBanner(`<i class="ic ic-userplus"></i><span>Друг прислал адрес мира <b>${esc(addr[0])}</b></span><button class="btn accent" data-j>Зайти</button><button class="btn" data-no>Не сейчас</button>`);
      $('[data-j]', b).onclick = () => { updateBanner(null); openFriend(S.instances.find(x => x.id === S.selected) || S.instances[0], 'join', addr[0]); };
      $('[data-no]', b).onclick = () => updateBanner(null);
      return;
    }
    const fc = t && t.match(/OLF1:[a-z2-7]{20,40}\.[A-Za-z0-9_-]{43}/);
    if (fc && fc[0] !== FR.code && fc[0] !== lastClip && localStorage['clipSeen'] !== fc[0]) {
      lastClip = fc[0]; localStorage['clipSeen'] = fc[0];
      const b = updateBanner(`<i class="ic ic-users"></i><span>В буфере код друга. Добавить его в друзья?</span><button class="btn accent" data-add>Добавить</button><button class="btn" data-no>Не сейчас</button>`);
      $('[data-add]', b).onclick = () => { updateBanner(null); addFriend(fc[0]); };
      $('[data-no]', b).onclick = () => updateBanner(null);
      return;
    }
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
const applyIdle = () => {
  const idle = IDLE.hidden || IDLE.game || (IDLE.blur && NAV.page !== 'skins');
  document.body.classList.toggle('idle', IDLE.blur || IDLE.hidden || IDLE.game);
  try { if (SKIN.viewer) SKIN.viewer.renderPaused = idle || NAV.page !== 'skins'; } catch {}
  $$('video.stage-img').forEach(v => (idle ? v.pause() : v.play().catch(() => {})));
};
window.addEventListener('blur', () => { IDLE.blur = true; applyIdle(); });
window.addEventListener('focus', () => { IDLE.blur = false; applyIdle(); });
document.addEventListener('visibilitychange', () => { IDLE.hidden = document.hidden; applyIdle(); });
api.on('perf:game', on => { IDLE.game = !!on; applyIdle(); if (on && NAV.page !== 'skins') dropSkinViewer(); });

// ИИ-помощник: чат, который собирает и правит сборку
const AI = { loaded: false, plan: null, busy: false, live: null };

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
  const m = el(`<div class="msg ${role}">${role === 'bot' ? '<div class="mascot xs"><img decoding="async" src="mascot.png" alt=""></div>' : ''}<div class="bubble">${html}</div></div>`);
  box.appendChild(m);
  box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' });
  return $('.bubble', m);
}
function aiGreeting() {
  $('#aiMsgs').innerHTML = '';
  aiMsg('bot', `<b>Привет! Я соберу тебе модпак.</b><br>Напиши своими словами, во что хочешь играть. Например: «хочу летать на драконах и строить замки, без магии». Я разберу каждое слово, найду моды под него, а потом можно попросить что-то добавить или убрать.`);
  $('#aiExamples').innerHTML = '';
  AI.plan = null;
  renderAiPack();
}
function renderAiPack() {
  const box = $('#aiPack');
  const p = AI.plan;
  $('.ai2')?.classList.toggle('has-pack', !!p);
  if (!p) {
    box.innerHTML = `<div class="pack-empty"><div class="mascot lg" data-state="idle"><img decoding="async" src="mascot.png" alt=""></div><h2>Здесь появится сборка</h2><p>Опиши её в чате слева: я подберу моды, проверю совместимость с версией игры и покажу, зачем каждый мод.</p></div>`;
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
  if (/^Понял так/.test(st.text || '')) AI.understood = st.text;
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
  AI.busy = true; AI.found = 0; AI.understood = '';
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
      reply = `<b>«${esc(plan.name)}»: ${plan.mods.length} модов.</b> ${plan.summary ? esc(plan.summary) + ' ' : ''}Справа список: лишнее убери крестиком, а если нужно что-то ещё, просто напиши мне.` + (plan.notes || []).map(n => `<div class="ai-note">${esc(n)}</div>`).join('');
    }
    aiMsg('bot', (AI.understood && !before ? `<div class="ai-understood">${esc(AI.understood)}</div>` : '') + reply);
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
    const r = await api.call('agent:create', { gameVersion: p.gameVersion, loader: p.loader, name: p.name, mods: p.mods.map(m => ({ id: m.id, title: m.title, versionId: m.versionId })) }, { name: (p.name || '').trim() || 'Новая сборка' });
    progress(null);
    if (r.failed.length) toast(`Не удалось поставить: ${r.failed.join(', ')}`, true);
    S.selected = r.inst.id; await loadInstances();
    toast(`Сборка «${r.inst.name}» создана`);
    go('instance', { id: r.inst.id });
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
    const list = await api.call('mr:random', 40);
    const TYPE = { mod: 'Мод', modpack: 'Модпак', resourcepack: 'Ресурспак', shader: 'Шейдер', datapack: 'Датапак', plugin: 'Плагин' };
    const fmt = n => n >= 1e6 ? (n / 1e6).toFixed(1).replace('.0', '') + ' млн' : n >= 1e3 ? Math.round(n / 1e3) + ' тыс' : n;
    const html = list.map(p => `<div class="mq-card" data-id="${esc(p.id)}" data-type="${esc(p.project_type)}" data-title="${esc(p.title)}"><img decoding="async" src="${esc(iconSrc(p.icon_url, p.title))}" alt="" /><div><div class="t">${esc(p.title)}</div><div class="d">${TYPE[p.project_type] || ''} · ${fmt(p.downloads)} загрузок</div></div></div>`).join('');
    tracks[0].innerHTML = html + html;
    $$('img', tracks[0]).forEach(img => imgFallback(img, img.closest('.mq-card').dataset.title));
  } catch (e) {
    tracks[0].innerHTML = `<div style="color:var(--muted);padding:8px 12px">Не удалось загрузить: ${esc(e.message)}</div>`;
    marqueeLoaded = false;
  }
}
$('#marquee').addEventListener('click', e => {
  const c = e.target.closest('.mq-card'); if (!c) return;
  const tab = ['mod', 'modpack', 'resourcepack', 'shader'].includes(c.dataset.type) ? c.dataset.type : 'mod';
  go('browse', { cat: tab });
  catalogCache[tab].setQuery(c.dataset.title); catalogCache[tab].run();
});

// События
$$('#tabs button').forEach(b => b.onclick = () => go(b.dataset.page));
$$('#catTabs button').forEach(b => b.onclick = () => go('browse', { cat: b.dataset.cat }));
document.addEventListener('click', e => { const g = e.target.closest('[data-go]'); if (g && PAGE_TITLES[g.dataset.go]) go(g.dataset.go); });
$('#tbBack').onclick = goBack;
$('#btnAdd').onclick = () => openCreate();
$('#btnImport').onclick = () => openImport();
$('#btnSettings').onclick = () => openSettings();
$('#btnAccount').onclick = () => openSettings(true);
$('#btnInvite').onclick = () => go('friends');
$('#btnTheme').onclick = () => go('theme');
$('#btnFolder').onclick = () => api.call('open:root');
$('#instFilter').oninput = renderInstances;
$('#libSort').onchange = renderInstances;
$('#libGroups').onclick = e => { const b = e.target.closest('[data-g]'); if (b) { S.libGroup = b.dataset.g; renderInstances(); } };
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { const o = $$('.overlay').pop(); if (o) $('[data-x]', o).click(); else if (NAV.page === 'instance') goBack(); }
  if (e.altKey && e.key === 'ArrowLeft') goBack();
});

(async function init() {
  S.settings = await api.call('settings:get');
  applyTheme();
  renderAccount();
  await loadInstances();
  go('home', null, { back: true });
  setTimeout(() => { booted = true; document.body.classList.add('ready'); }, 50);
  // заранее подгружаем популярные модпаки, чтобы страница открывалась сразу
  setTimeout(() => { api.call('mr:search', { type: 'modpack', sort: 'follows', limit: 12, loaders: PACK_LOADERS }).catch(() => {}); api.call('mr:search', { type: 'modpack', query: '', sort: TOP.sort, offset: 0, limit: 24, gameVersion: undefined, loaders: PACK_LOADERS }).catch(() => {}); }, 2500);
  initHome();
  api.call('skin:steve').then(u => { STEVE = u; }).catch(() => {}).finally(() => refreshHead());
  api.call('friends:get').then(onFriends).catch(() => {});
  setTimeout(checkClipboard, 1200);
  if (S.settings.username === 'Player') setTimeout(() => $('#qbNick').focus(), 200);
})();

// волна от нажатия на кнопки
document.addEventListener('pointerdown', e => {
  const b = e.target.closest('.btn, .bigplay, .sb-nav button, .ov-act, .pick');
  if (!b || b.disabled || document.body.classList.contains('idle') || document.body.classList.contains('still') || document.body.classList.contains('calm')) return;
  const r = b.getBoundingClientRect(), d = Math.max(r.width, r.height) * 2;
  const w = document.createElement('span');
  w.className = 'ripple';
  w.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`;
  b.appendChild(w);
  setTimeout(() => w.remove(), 650);
});
window.addEventListener('resize', moveSbInd);

// ===================== 3.0 =====================

// ---------- Скины ----------
const SKIN = { viewer: null, data: null, anim: 'idle', rotate: true };
// своя фигурка по умолчанию: рисуем скин кодом (с тенями и шумом, чтобы не было плоско)
let STEVE = '';
function defaultSkin() {
  if (STEVE) return STEVE;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const shade = (hex, k) => { const n = parseInt(hex.slice(1), 16); const f = v => Math.max(0, Math.min(255, Math.round(v * k))); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; };
  const fill = (x, y, w, h, col, noise = .08) => { for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) { g.fillStyle = shade(col, 1 - noise + rnd() * noise * 2); g.fillRect(x + i, y + j, 1, 1); } };
  const SKN = '#d9a27c', HAIR = '#4a2f1e', HOOD = '#2f9e4d', HOODD = '#237a3b', JEANS = '#2e4672', SHOE = '#3a3d44';
  // голова
  fill(0, 0, 32, 16, SKN, .05);
  fill(8, 0, 8, 8, HAIR, .14); fill(24, 8, 8, 8, HAIR, .14);
  fill(0, 8, 8, 3, HAIR, .14); fill(16, 8, 8, 3, HAIR, .14); fill(8, 8, 8, 2, HAIR, .14); fill(8, 10, 1, 2, HAIR); fill(15, 10, 1, 2, HAIR);
  g.fillStyle = '#fff'; g.fillRect(9, 12, 2, 1); g.fillRect(13, 12, 2, 1);
  g.fillStyle = '#3b6fd1'; g.fillRect(10, 12, 1, 1); g.fillRect(13, 12, 1, 1);
  g.fillStyle = shade(HAIR, .8); g.fillRect(9, 11, 2, 1); g.fillRect(13, 11, 2, 1);
  g.fillStyle = shade(SKN, .82); g.fillRect(11, 13, 2, 1); g.fillStyle = '#9b5a4a'; g.fillRect(11, 14, 2, 1);
  // капюшон поверх головы (второй слой): только по краям
  fill(32 + 24, 8, 8, 8, HOODD, .1);
  // тело: толстовка
  fill(16, 16, 24, 16, HOOD, .09); fill(20, 16, 8, 4, HOODD); fill(20, 20, 8, 2, HOODD, .06);
  g.fillStyle = shade(HOOD, .7); for (let y = 22; y < 32; y++) g.fillRect(24, y, 1, 1);
  fill(21, 27, 6, 3, HOODD, .06); fill(20, 31, 8, 1, HOODD, .04);
  // руки
  fill(40, 16, 16, 16, HOOD, .09); fill(44, 29, 4, 3, SKN, .05); fill(40, 29, 4, 3, SKN, .05); fill(48, 29, 4, 3, SKN, .05); fill(52, 29, 4, 3, SKN, .05); fill(44, 27, 4, 2, HOODD); fill(48, 16, 4, 4, SKN);
  fill(32, 48, 16, 16, HOOD, .09); fill(36, 61, 4, 3, SKN, .05); fill(32, 61, 4, 3, SKN, .05); fill(40, 61, 4, 3, SKN, .05); fill(44, 61, 4, 3, SKN, .05); fill(36, 59, 4, 2, HOODD); fill(40, 48, 4, 4, SKN);
  // ноги
  fill(0, 16, 16, 16, JEANS, .12); fill(0, 29, 16, 3, SHOE, .1); fill(8, 16, 4, 4, SHOE);
  fill(16, 48, 16, 16, JEANS, .12); fill(16, 61, 16, 3, SHOE, .1); fill(24, 48, 4, 4, SHOE);
  return c.toDataURL();
}
// плоская картинка «спереди» для списка скинов
function skinFront(dataUrl) {
  return new Promise(res => {
    const im = new Image();
    im.onload = () => {
      const c = document.createElement('canvas'); c.width = 16; c.height = 32;
      const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
      const old = im.height === 32, d = (sx, sy, w, h, dx, dy) => g.drawImage(im, sx, sy, w, h, dx, dy, w, h);
      d(8, 8, 8, 8, 4, 0); d(40, 8, 8, 8, 4, 0);
      d(20, 20, 8, 12, 4, 8); d(44, 20, 4, 12, 0, 8); d(4, 20, 4, 12, 4, 20);
      if (old) { g.save(); g.scale(-1, 1); g.drawImage(im, 44, 20, 4, 12, -16, 8, 4, 12); g.drawImage(im, 4, 20, 4, 12, -12, 20, 4, 12); g.restore(); }
      else { d(36, 52, 4, 12, 12, 8); d(20, 52, 4, 12, 8, 20); d(20, 36, 8, 12, 4, 8); d(44, 36, 4, 12, 0, 8); d(52, 52, 4, 12, 12, 8); d(4, 36, 4, 12, 4, 20); d(4, 52, 4, 12, 8, 20); }
      res(c.toDataURL());
    };
    im.onerror = () => res('');
    im.src = dataUrl;
  });
}
// 3D-просмотрщик скинов тяжёлый (почти 0,5 МБ), грузим его только когда открыли страницу скинов
let svLoad = null;
function loadSkinview() {
  if (window.skinview3d) return Promise.resolve();
  return svLoad ||= new Promise(res => { const sc = document.createElement('script'); sc.src = 'vendor/skinview3d.bundle.js'; sc.onload = res; sc.onerror = () => { svLoad = null; res(); }; document.head.appendChild(sc); });
}
// освобождаем видеопамять, когда 3D-модель не нужна (идёт игра)
function dropSkinViewer() {
  if (!SKIN.viewer) return;
  try { SKIN.viewer.dispose(); } catch {}
  SKIN.viewer = null;
  const c = $('#skinCanvas'); if (c) c.replaceWith(c.cloneNode(false));
}
async function renderSkins() {
  const [data] = await Promise.all([api.call('skin:get').catch(() => null), loadSkinview()]);
  SKIN.data = data;
  const canvas = $('#skinCanvas'), stage = canvas.parentElement;
  const model = SKIN.data?.model === 'slim' ? 'slim' : 'default';
  if (!SKIN.viewer && window.skinview3d) {
    try {
      SKIN.viewer = new skinview3d.SkinViewer({ canvas, width: stage.clientWidth || 600, height: stage.clientHeight || 600, skin: SKIN.data?.dataUrl || defaultSkin(), model, pixelRatio: Math.min(2, window.devicePixelRatio || 1) });
      SKIN.viewer.fov = 45; SKIN.viewer.zoom = 0.72;
      SKIN.viewer.autoRotate = SKIN.rotate; SKIN.viewer.autoRotateSpeed = 0.5;
      SKIN.viewer.controls.enablePan = false; SKIN.viewer.controls.enableZoom = true;
      SKIN.viewer.animation = new skinview3d.IdleAnimation();
      new ResizeObserver(() => { if (SKIN.viewer && stage.clientWidth) SKIN.viewer.setSize(stage.clientWidth, stage.clientHeight); }).observe(stage);
    } catch (e) { stage.insertAdjacentHTML('beforeend', `<div class="empty">3D-просмотр недоступен: ${esc(e.message)}</div>`); }
  } else if (SKIN.viewer) {
    SKIN.viewer.renderPaused = false;
    SKIN.viewer.loadSkin(SKIN.data?.dataUrl || defaultSkin(), { model });
  }
  const anims = [['idle', 'Стоит'], ['walk', 'Идёт'], ['run', 'Бежит'], ['wave', 'Машет'], ['fly', 'Летит'], ['none', 'Замер']];
  $('#skinCtrl').innerHTML = `<div class="seg">${anims.map(([k, n]) => `<button data-an="${k}" class="${SKIN.anim === k ? 'on' : ''}">${n}</button>`).join('')}</div><button class="btn icon sm-i ${SKIN.rotate ? 'on' : ''}" id="skRot" title="Вращение"><i class="ic ic-rotate"></i></button>`;
  $('#skinCtrl').onclick = e => {
    const b = e.target.closest('[data-an]');
    if (b && SKIN.viewer) {
      SKIN.anim = b.dataset.an;
      const A = { idle: skinview3d.IdleAnimation, walk: skinview3d.WalkingAnimation, run: skinview3d.RunningAnimation, wave: skinview3d.WaveAnimation, fly: skinview3d.FlyingAnimation };
      SKIN.viewer.animation = A[SKIN.anim] ? new A[SKIN.anim]() : null;
      $$('[data-an]').forEach(x => x.classList.toggle('on', x === b));
    }
    if (e.target.closest('#skRot') && SKIN.viewer) { SKIN.rotate = !SKIN.rotate; SKIN.viewer.autoRotate = SKIN.rotate; $('#skRot').classList.toggle('on', SKIN.rotate); }
  };
  const d = SKIN.data;
  const hist = await api.call('skin:history').catch(() => []);
  $('#skinSide').innerHTML = `
    <div class="card sk-card">
      <div class="sk-h"><b>Твой скин</b><span class="pill ${d ? '' : 'ghost'}">${d ? esc(d.source || 'свой файл') : 'не выбран'}</span></div>
      <div class="sk-row"><span>Модель</span><div class="seg" id="skModel"><button data-m="classic" class="${d?.model !== 'slim' ? 'on' : ''}">Обычная</button><button data-m="slim" class="${d?.model === 'slim' ? 'on' : ''}">Тонкие руки</button></div></div>
      <label class="sk-row chk"><span>Показывать в игре</span><input type="checkbox" id="skInGame" ${d?.inGame !== false ? 'checked' : ''} ${d ? '' : 'disabled'}></label>
    </div>
    <div class="card sk-card">
      <b>Создать или найти</b>
      <div class="sk-tools">
        <button class="sk-tool" data-web="blockbench"><span class="sk-ti bb"><i class="ic ic-brush"></i></span><span><b>Редактор Blockbench</b><small>Рисуй прямо на 3D-модели. Сохрани текстуру, и скин сразу придёт сюда</small></span></button>
        <button class="sk-tool" data-web="skinmc"><span class="sk-ti ns"><i class="ic ic-edit"></i></span><span><b>Редактор SkinMC</b><small>Слои, выделение, импорт по нику. «Download PNG», и скин здесь</small></span></button>
        <button class="sk-tool" data-web="pmc"><span class="sk-ti pm"><i class="ic ic-shirt"></i></span><span><b>Редактор PMCSkin3D</b><small>Простой редактор Planet Minecraft: File → Save to file</small></span></button>
        <button class="sk-tool" data-web="gallery"><span class="sk-ti gl"><i class="ic ic-grid"></i></span><span><b>Каталог готовых скинов</b><small>Тысячи скинов Planet Minecraft: нажми Download, и он применится</small></span></button>
      </div>
      <div class="row nowrap"><button class="btn" id="skPick"><i class="ic ic-upload"></i>Свой PNG</button><input type="text" id="skNick" placeholder="или ник игрока с лицензией" spellcheck="false"><button class="btn primary" id="skNickGo">Взять</button></div>
    </div>
    ${hist.length ? `<div class="card sk-card"><div class="sk-h"><b>Мои скины</b><span class="muted">${hist.length}</span></div><div class="sk-hist">${hist.map(h => `<button class="sk-hi ${d && d.dataUrl === h.dataUrl ? 'on' : ''}" data-id="${esc(h.id)}" title="${esc(h.source || '')}"><img decoding="async" data-src="${esc(h.dataUrl)}" alt=""><i class="sk-x" data-x title="Убрать из списка">×</i></button>`).join('')}</div></div>` : ''}
    ${d ? '<button class="btn ghost" id="skClear"><i class="ic ic-trash"></i>Вернуть стандартный</button>' : ''}
    <div class="hint-text sk-note">Скин работает в любой сборке, даже в ванильной, без модов: лаунчер сам подставляет его при запуске. Пока его видишь только ты: у друзей с офлайн-ником игра твой скин не знает.</div>`;
  const side = $('#skinSide');
  $$('.sk-hi img', side).forEach(async img => { img.src = await skinFront(img.dataset.src); });
  const apply = r => { SKIN.data = r; renderSkins(); refreshHead(); };
  $$('[data-web]', side).forEach(b => b.onclick = () => { api.call('skin:web', b.dataset.web); toast('Открыл сайт. Когда скачаешь скин в PNG, он сам появится в лаунчере.'); });
  $('#skPick', side).onclick = async () => { try { apply(await api.call('skin:pick')); } catch (e) { toast(e.message, true); } };
  $('#skNickGo', side).onclick = async () => { const n = $('#skNick', side).value.trim(); const b = $('#skNickGo', side); b.disabled = true; try { apply(await api.call('skin:nick', n)); toast(`Скин ${n} загружен`); } catch (e) { toast(e.message, true); } b.disabled = false; };
  $('#skNick', side).onkeydown = e => { if (e.key === 'Enter') $('#skNickGo', side).click(); };
  $('#skModel', side).onclick = async e => { const b = e.target.closest('[data-m]'); if (b && SKIN.data) apply(await api.call('skin:meta', { model: b.dataset.m })); else if (b) toast('Сначала выбери скин', true); };
  $('#skInGame', side).onchange = async e => apply(await api.call('skin:meta', { inGame: e.target.checked }));
  const hb = $('.sk-hist', side);
  if (hb) hb.onclick = async e => { const b = e.target.closest('.sk-hi'); if (!b) return; if (e.target.closest('[data-x]')) { await api.call('skin:forget', b.dataset.id); return renderSkins(); } try { apply(await api.call('skin:use', b.dataset.id)); } catch (er) { toast(er.message, true); } };
  const clr = $('#skClear', side); if (clr) clr.onclick = async () => apply(await api.call('skin:clear'));
}
api.on('skin:imported', sk => {
  refreshHead(); toast(`Скин «${sk.source || 'из редактора'}» применён`); if (NAV.page === 'skins') renderSkins(); });
api.on('skin:webError', msg => toast(msg, true));
// перетаскивание PNG на страницу скинов
document.addEventListener('dragover', e => { if (NAV.page === 'skins') { e.preventDefault(); $('#skinsPage').classList.add('drag'); } });
document.addEventListener('dragleave', e => { if (!e.relatedTarget) $('#skinsPage')?.classList.remove('drag'); });
document.addEventListener('drop', async e => {
  if (NAV.page !== 'skins') return;
  e.preventDefault(); $('#skinsPage').classList.remove('drag');
  const f = e.dataTransfer.files[0]; if (!f) return;
  const p = window.api.filePath ? window.api.filePath(f) : f.path;
  if (!p) return toast('Не удалось прочитать файл, нажми «Выбрать PNG-файл»', true);
  try { SKIN.data = await api.call('skin:file', p); renderSkins(); } catch (er) { toast(er.message, true); }
});

// ---------- Серверы ----------
const SRV = { list: [], status: {} };
async function renderServers() {
  SRV.list = await api.call('servers:list').catch(() => []);
  drawServers();
  pingAll();
}
function pingAll() { SRV.list.forEach(sv => pingServer(sv)); }
async function pingServer(sv) {
  SRV.status[sv.id] = { loading: true };
  drawServerCard(sv);
  try { SRV.status[sv.id] = await api.call('servers:ping', sv.address); }
  catch (e) { SRV.status[sv.id] = { error: e.message }; }
  drawServerCard(sv);
}
const motdHtml = parts => parts.map(p => `<span style="${p.color ? `color:${esc(p.color)};` : ''}${p.bold ? 'font-weight:700;' : ''}">${esc(p.text)}</span>`).join('').replace(/\n/g, '<br>');
function srvInst(sv) { return S.instances.find(i => i.id === sv.inst) || homeInst() || S.instances[0] || null; }
function drawServers() {
  const box = $('#serversPage');
  box.innerHTML = `
    <div class="srv-head">
      <div><h2>Серверы</h2><div class="hint-text">Добавь сервер, и лаунчер покажет, кто онлайн и какой пинг. «Играть» запускает сборку и сразу заходит на сервер.</div></div>
      <div class="row nowrap"><button class="btn primary" id="srvOwn"><i class="ic ic-globe"></i>Свой сервер</button><button class="btn" id="srvRefresh"><i class="ic ic-refresh"></i>Обновить</button></div>
    </div>
    <div class="card srv-add"><input type="text" id="srvName" placeholder="Название (необязательно)"><input type="text" id="srvAddr" placeholder="Адрес сервера, например play.example.net" spellcheck="false"><button class="btn primary" id="srvAddBtn"><i class="ic ic-plus"></i>Добавить</button></div>
    <div class="srv-list" id="srvList">${SRV.list.length ? SRV.list.map(sv => `<div class="srv" data-id="${esc(sv.id)}"></div>`).join('') : '<div class="empty big"><b>Серверов пока нет</b>Вставь адрес сервера выше. Учти: серверы с проверкой лицензии не пустят офлайн-ник, подойдут серверы, где вход без лицензии разрешён.</div>'}</div>`;
  SRV.list.forEach(drawServerCard);
  $('#srvRefresh').onclick = pingAll;
  $('#srvOwn').onclick = e => {
    if (!S.instances.length) return toast('Сначала создай сборку', true);
    popMenu(e.currentTarget, S.instances.slice().sort(byRecent).slice(0, 10).map(i => ({ icon: 'box', label: `${i.name} · ${i.mcVersion}`, run: () => go('instance', { id: i.id, tab: 'server' }) })));
  };
  const add = async () => {
    const addr = $('#srvAddr').value.trim().replace(/^.*?:\/\//, '');
    if (!/^[a-z0-9.-]+(:\d{1,5})?$/i.test(addr)) return toast('Вставь адрес сервера', true);
    const norm = x => x.toLowerCase().replace(/:25565$/, '');
    if (SRV.list.some(x => norm(x.address) === norm(addr))) { $('#srvAddr').value = ''; return toast('Этот сервер уже есть в списке'); }
    const sv = { id: String(Date.now()), name: $('#srvName').value.trim() || addr, address: addr, inst: homeInst()?.id || null };
    SRV.list = await api.call('servers:save', [sv, ...SRV.list]);
    drawServers(); pingServer(SRV.list[0]);
  };
  $('#srvAddBtn').onclick = add;
  $('#srvAddr').onkeydown = e => { if (e.key === 'Enter') add(); };
}
function drawServerCard(sv) {
  const card = $(`.srv[data-id="${CSS.escape(sv.id)}"]`); if (!card) return;
  const st = SRV.status[sv.id] || {};
  const inst = srvInst(sv);
  const ver = (st.version || '').match(/\d+\.\d+(\.\d+)?/)?.[0];
  const mismatch = st.online && ver && inst && !String(st.version).includes(inst.mcVersion);
  const bars = st.ping == null ? 0 : st.ping < 80 ? 4 : st.ping < 150 ? 3 : st.ping < 300 ? 2 : 1;
  const fill = st.players ? Math.min(100, (st.players.online / Math.max(1, st.players.max)) * 100) : 0;
  card.className = `srv ${st.loading ? 'loading' : st.error ? 'off' : st.online ? 'on' : ''}`;
  card.innerHTML = `
    <img decoding="async" class="srv-ico" src="${esc(st.favicon || monogram(sv.name))}" alt="">
    <div class="srv-main">
      <div class="srv-t"><b>${esc(sv.name)}</b><code>${esc(sv.address)}</code></div>
      <div class="srv-motd">${st.loading ? '<span class="muted">Опрашиваю сервер…</span>' : st.error ? `<span class="code-bad">${esc(st.error)}</span>` : motdHtml(st.motd || [])}</div>
      <div class="srv-meta">
        ${st.online ? `<span class="srv-pl" title="${esc((st.players.sample || []).join(', '))}"><i class="ic ic-users"></i>${st.players.online} / ${st.players.max}<em><i style="width:${fill}%"></i></em></span><span class="muted">${esc(st.version)}</span>` : ''}
        ${mismatch ? `<span class="srv-warn">Сборка на ${esc(inst.mcVersion)}, а сервер на ${esc(ver)}</span>` : ''}
      </div>
    </div>
    <div class="srv-side">
      <span class="sig b${bars}" title="${st.ping != null ? st.ping + ' мс' : ''}"><i></i><i></i><i></i><i></i>${st.ping != null ? `<small>${st.ping} мс</small>` : ''}</span>
      <div class="row nowrap">
        <select class="srv-inst" title="Сборка для этого сервера">${S.instances.map(i => `<option value="${esc(i.id)}" ${inst?.id === i.id ? 'selected' : ''}>${esc(i.name)} · ${esc(i.mcVersion)}</option>`).join('')}</select>
        <button class="btn primary" data-s="play"><i class="ic ic-play"></i>Играть</button>
        <button class="btn icon sm-i ghost" data-s="more"><i class="ic ic-more"></i></button>
      </div>
    </div>`;
  $('.srv-inst', card).onchange = async e => { sv.inst = e.target.value; SRV.list = await api.call('servers:save', SRV.list.map(x => (x.id === sv.id ? sv : x))); drawServerCard(sv); };
  card.onclick = async e => {
    const a = e.target.closest('[data-s]')?.dataset.s; if (!a) return;
    if (a === 'play') {
      const i = S.instances.find(x => x.id === $('.srv-inst', card).value);
      if (!i) return toast('Сначала создай сборку', true);
      if (i.running) return toast('Эта сборка уже запущена', true);
      go('instance', { id: i.id }); launchInst(i.id, { join: sv.address });
    }
    if (a === 'more') popMenu(e.target.closest('[data-s]'), [
      { icon: 'refresh', label: 'Опросить снова', run: () => pingServer(sv) },
      { icon: 'copy', label: 'Скопировать адрес', run: () => { api.call('clipboard:write', sv.address); toast('Адрес скопирован'); } },
      { icon: 'edit', label: 'Переименовать', run: () => askText('Название сервера', 'Название', sv.name, async v => { if (v) { sv.name = v; SRV.list = await api.call('servers:save', SRV.list.map(x => (x.id === sv.id ? sv : x))); drawServers(); } }) },
      '-',
      { icon: 'trash', label: 'Удалить', danger: true, run: async () => { SRV.list = await api.call('servers:save', SRV.list.filter(x => x.id !== sv.id)); drawServers(); } },
    ]);
  };
}

// ---------- Статистика ----------
async function renderStats() {
  const box = $('#statsPane');
  const { sessions } = await api.call('stats:get').catch(() => ({ sessions: [] }));
  const day = 86400000, now = Date.now();
  const startOf = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const total = S.instances.reduce((a, i) => a + (i.playTime || 0), 0);
  const week = sessions.filter(s => s.end > now - 7 * day).reduce((a, s) => a + (s.end - s.start), 0);
  const longest = sessions.reduce((a, s) => Math.max(a, s.end - s.start), 0);
  // серия дней подряд
  const days = new Set(sessions.map(s => startOf(s.start)));
  let streak = 0; for (let t = startOf(now); days.has(t); t -= day) streak++;
  if (!streak && days.has(startOf(now) - day)) for (let t = startOf(now) - day; days.has(t); t -= day) streak++;
  // последние 14 дней
  const bars = Array.from({ length: 14 }, (_, k) => { const t = startOf(now) - (13 - k) * day; const ms = sessions.filter(s => startOf(s.start) === t).reduce((a, s) => a + (s.end - s.start), 0); return { t, ms }; });
  const maxBar = Math.max(1, ...bars.map(b => b.ms));
  const hours = Array(24).fill(0); sessions.forEach(s => { hours[new Date(s.start).getHours()] += s.end - s.start; });
  const maxH = Math.max(1, ...hours);
  const top = S.instances.filter(i => i.playTime).sort((a, b) => b.playTime - a.playTime).slice(0, 6);
  const wd = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
  box.innerHTML = `
    <div class="st-acts"><button class="btn primary" id="stYear"><i class="ic ic-star"></i>Мой год в Minecraft</button><button class="btn" id="stClips"><i class="ic ic-play"></i>Моменты</button></div>
    <div class="st-cards">
      <div class="st-card"><i class="ic ic-clock"></i><span>Всего в игре</span><b data-count="${total}">${fmtTime(total)}</b></div>
      <div class="st-card"><i class="ic ic-chart"></i><span>За 7 дней</span><b>${fmtTime(week)}</b></div>
      <div class="st-card"><i class="ic ic-play"></i><span>Игровых сессий</span><b class="cnt" data-n="${sessions.length}">0</b></div>
      <div class="st-card"><i class="ic ic-star"></i><span>Самая долгая</span><b>${longest ? fmtTime(longest) : '—'}</b></div>
      <div class="st-card"><i class="ic ic-flame"></i><span>Дней подряд</span><b class="cnt" data-n="${streak}">0</b></div>
    </div>
    <div class="st-grid">
      <div class="card st-box"><div class="st-bh"><b>Последние 2 недели</b><span class="muted">минут в день</span></div>
        <div class="st-bars">${bars.map((b, k) => `<div class="st-bar" style="--h:${(b.ms / maxBar) * 100}%;--i:${k}" title="${new Date(b.t).toLocaleDateString('ru-RU')}: ${fmtTime(b.ms) || '0 мин'}"><i></i><span>${wd[new Date(b.t).getDay()]}</span></div>`).join('')}</div>
      </div>
      <div class="card st-box"><div class="st-bh"><b>Когда ты играешь</b><span class="muted">по часам</span></div>
        <div class="st-hours">${hours.map((h, k) => `<i style="--a:${(h / maxH).toFixed(2)};--i:${k}" title="${k}:00 — ${fmtTime(h) || '0 мин'}"></i>`).join('')}</div>
        <div class="st-hl"><span>0:00</span><span>6:00</span><span>12:00</span><span>18:00</span><span>23:00</span></div>
      </div>
    </div>
    <div class="card st-box"><div class="st-bh"><b>Любимые сборки</b></div>
      ${top.length ? top.map((i, k) => `<div class="st-top" style="--i:${k}"><img decoding="async" data-id="${esc(i.id)}" alt=""><span class="grow"><b>${esc(i.name)}</b><em><i style="--w:${(i.playTime / top[0].playTime) * 100}%"></i></em></span><span class="muted">${fmtTime(i.playTime)}</span></div>`).join('') : '<div class="empty">Поиграй немного, и тут появится статистика.</div>'}
    </div>`;
  $$('.st-top img', box).forEach(img => setIcon(img, S.instances.find(x => x.id === img.dataset.id)));
  $('#stYear', box).onclick = () => openYear();
  $('#stClips', box).onclick = () => openClips();
  // счётчики плавно набегают
  $$('.cnt', box).forEach(b => { const n = +b.dataset.n, t0 = performance.now(); const tick = t => { const p = Math.min(1, (t - t0) / 700); b.textContent = Math.round(n * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
}

// ---------- Бэкапы миров ----------
async function openBackups(i, onDone) {
  const m = dialog({ title: `Бэкапы миров · ${i.name}`, body: `<label class="bk-auto chk"><input type="checkbox" id="bkAuto" ${i.autoBackup ? 'checked' : ''}><span><b>Бэкап перед каждым запуском</b><small>Лаунчер сохранит копию миров, которые менялись, и будет держать по 10 последних</small></span></label><div class="bk-list" id="bkList"></div>`, footer: `<span class="grow"></span><button class="btn" data-c>Закрыть</button>` });
  $('[data-c]', m.root).onclick = () => { m.close(); onDone?.(); };
  $('#bkAuto', m.root).onchange = async e => { await api.call('inst:update', i.id, { autoBackup: e.target.checked }); loadInstances(); toast(e.target.checked ? 'Автобэкап включён' : 'Автобэкап выключен'); };
  const WHY = { manual: 'вручную', auto: 'авто', prerestore: 'до восстановления' };
  const draw = list => {
    $('#bkList', m.root).innerHTML = list.length ? list.map(b => `<div class="bk" data-f="${esc(b.file)}"><i class="ic ic-archive"></i><span class="grow"><b>${esc(b.world)}</b><small>${esc(new Date(b.date).toLocaleString('ru-RU'))} · ${fmtSize(b.size)} · ${WHY[b.why] || b.why}</small></span><button class="btn sm" data-b="restore">Восстановить</button><button class="btn icon sm-i ghost" data-b="reveal" title="Показать файл"><i class="ic ic-folder"></i></button><button class="btn icon sm-i ghost" data-b="del" title="Удалить"><i class="ic ic-trash"></i></button></div>`).join('')
      : '<div class="empty">Бэкапов пока нет. Выбери мир во вкладке «Миры» и нажми «Бэкап мира».</div>';
  };
  draw(await api.call('backup:list', i.id));
  $('#bkList', m.root).onclick = async e => {
    const b = e.target.closest('[data-b]'); if (!b) return;
    const f = b.closest('[data-f]').dataset.f;
    if (b.dataset.b === 'reveal') api.call('backup:reveal', i.id, f);
    if (b.dataset.b === 'del') { if (await confirmBox('Удалить этот бэкап?')) draw(await api.call('backup:delete', i.id, f)); }
    if (b.dataset.b === 'restore') {
      if (!await confirmBox('Восстановить мир из этой копии? Текущий мир тоже сохранится в бэкап, так что ничего не потеряется.', 'Восстановить')) return;
      try { const w = await api.call('backup:restore', i.id, f); toast(`Мир «${w}» восстановлен`); draw(await api.call('backup:list', i.id)); } catch (er) { toast(er.message, true); }
    }
  };
}
async function openImportSaves(i, onDone) {
  const list = await api.call('saves:official').catch(() => []);
  const m = dialog({ title: 'Миры из обычного Minecraft', body: list.length ? `<div class="hint-text">Это миры из папки .minecraft (официальный лаунчер и TLauncher). Выбери, какие скопировать в «${esc(i.name)}». Оригиналы останутся на месте.</div><div class="imp-list">${list.map((w, k) => `<label class="imp" style="--i:${k}"><input type="checkbox" data-k="${k}"><img decoding="async" src="${esc(w.icon || monogram(w.name))}" alt=""><span class="grow"><b>${esc(w.name)}</b><small>${esc(new Date(w.mtime).toLocaleDateString('ru-RU'))}</small></span></label>`).join('')}</div>` : '<div class="empty"><b>Миров не нашёл</b>В папке .minecraft нет сохранений.</div>', footer: `<span class="grow"></span><button class="btn" data-c>Отмена</button>${list.length ? '<button class="btn primary" data-i>Скопировать</button>' : ''}` });
  $('[data-c]', m.root).onclick = m.close;
  const go4 = $('[data-i]', m.root);
  if (go4) go4.onclick = async () => {
    const pick = $$('input[data-k]', m.root).filter(c => c.checked).map(c => list[+c.dataset.k]);
    if (!pick.length) return toast('Ничего не выбрано', true);
    go4.disabled = true; go4.innerHTML = '<span class="spin"></span>Копирую…';
    const done = [];
    for (const w of pick) { try { done.push(await api.call('saves:import', i.id, w.path)); } catch (e) { toast(e.message, true); } }
    m.close(); toast(`Скопировано миров: ${done.length}`); onDone?.();
  };
}

// ---------- Быстрый поиск (Ctrl+K) ----------
function paletteItems() {
  const P = [];
  const page = (label, icon, fn, hint = 'Раздел') => P.push({ label, icon, run: fn, hint });
  page('Главная', 'home', () => go('home')); page('Мои сборки', 'grid', () => go('library')); page('Каталог модов', 'compass', () => go('browse', { cat: 'mod' }));
  page('Каталог модпаков', 'box', () => go('browse', { cat: 'modpack' })); page('Шейдеры', 'sun', () => go('browse', { cat: 'shader' })); page('Ресурспаки', 'brush', () => go('browse', { cat: 'resourcepack' }));
  page('Карты', 'map', () => go('browse', { cat: 'maps' })); page('Популярные модпаки', 'flame', () => go('top')); page('Серверы', 'globe', () => go('servers'));
  page('Друзья', 'users', () => go('friends')); page('Скины', 'shirt', () => go('skins')); page('Помощник', 'spark', () => go('ai'));
  page('Новости Minecraft', 'globe', () => { go('home'); showHomeTab('news'); }); page('Обновления игры', 'refresh', () => { go('home'); showHomeTab('patch'); });
  page('Скриншоты', 'image', () => { go('home'); showHomeTab('shots'); }); page('Статистика', 'chart', () => { go('home'); showHomeTab('stats'); });
  for (const i of S.instances.slice().sort(byRecent)) {
    P.push({ label: `Играть: ${i.name}`, icon: 'play', run: () => launchInst(i.id), hint: `${i.mcVersion} · ${LOADER_NAME[i.loader]}`, inst: i });
    P.push({ label: `Открыть: ${i.name}`, icon: 'edit', run: () => go('instance', { id: i.id }), hint: 'Сборка', inst: i });
  }
  for (const sv of SRV.list) P.push({ label: `Зайти на сервер: ${sv.name}`, icon: 'globe', run: () => { const i = srvInst(sv); if (i) { go('instance', { id: i.id }); launchInst(i.id, { join: sv.address }); } }, hint: sv.address });
  P.push({ label: 'Новая сборка', icon: 'plus', run: () => openCreate(), hint: 'Действие' }, { label: 'Настройки', icon: 'gear', run: () => openSettings(), hint: 'Действие' }, { label: 'Папка лаунчера', icon: 'folder', run: () => api.call('open:root'), hint: 'Действие' });
  return P;
}
function fuzzy(q, s) {
  q = q.toLowerCase().trim(); s = s.toLowerCase();
  if (!q) return 1;
  const at = s.indexOf(q); if (at >= 0) return 100 - at;
  // каждое слово запроса — начало какого-то слова: «игр кос» найдёт «Играть: Cozy…»
  const ws = s.split(/[\s:·.,-]+/);
  return q.split(/\s+/).every(w => ws.some(x => x.startsWith(w))) ? 50 : 0;
}
function openPalette() {
  if ($('.palette')) return;
  const all = paletteItems();
  const o = el(`<div class="pal-over"><div class="palette"><div class="pal-in"><i class="ic ic-search"></i><input type="text" placeholder="Сборка, раздел, сервер или действие…" spellcheck="false"><kbd>Esc</kbd></div><div class="pal-list"></div></div></div>`);
  document.body.appendChild(o);
  const inp = $('input', o), listEl = $('.pal-list', o);
  let shown = [], sel = 0;
  const draw = () => {
    const q = inp.value.trim();
    shown = all.map(x => ({ x, s: fuzzy(q, x.label + ' ' + (x.hint || '')) })).filter(r => r.s > 0).sort((a, b) => b.s - a.s).slice(0, 9).map(r => r.x);
    sel = Math.min(sel, Math.max(0, shown.length - 1));
    listEl.innerHTML = shown.map((x, k) => `<button class="pal-it ${k === sel ? 'on' : ''}" data-k="${k}">${x.inst ? '<img decoding="async" alt="">' : `<i class="ic ic-${x.icon}"></i>`}<span>${esc(x.label)}</span><small>${esc(x.hint || '')}</small></button>`).join('') || '<div class="pal-empty">Ничего не нашёл</div>';
    $$('.pal-it img', listEl).forEach((img, n) => { const it = shown[+img.closest('[data-k]').dataset.k]; setIcon(img, it.inst); });
  };
  const close = () => { o.classList.add('out'); setTimeout(() => o.remove(), 150); };
  const exec = k => { const it = shown[k]; if (!it) return; close(); setTimeout(() => it.run(), 60); };
  inp.oninput = () => { sel = 0; draw(); };
  inp.onkeydown = e => {
    if (e.key === 'ArrowDown') { sel = (sel + 1) % Math.max(1, shown.length); draw(); e.preventDefault(); }
    if (e.key === 'ArrowUp') { sel = (sel - 1 + shown.length) % Math.max(1, shown.length); draw(); e.preventDefault(); }
    if (e.key === 'Enter') exec(sel);
    if (e.key === 'Escape') close();
  };
  listEl.onclick = e => { const b = e.target.closest('[data-k]'); if (b) exec(+b.dataset.k); };
  o.onmousedown = e => { if (e.target === o) close(); };
  draw(); inp.focus();
}
document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K' || e.code === 'KeyK')) { e.preventDefault(); openPalette(); } });
$('#btnSearch').onclick = openPalette;

// ---------- Выпадающие списки ----------
// системный список Windows выглядит чужеродно: открываем свой, а значение пишем в тот же <select>
function openSelectPop(sel) {
  closeSelectPop();
  const opts = [...sel.querySelectorAll('option, optgroup')];
  const items = opts.map(o => o.tagName === 'OPTGROUP' ? { group: o.label } : { value: o.value, text: o.textContent, disabled: o.disabled, sel: o.selected && o.value === sel.value }).filter(x => x.group || x.text !== undefined);
  const count = items.filter(x => !x.group).length;
  const pop = el(`<div class="cs-pop" role="listbox">${count > 10 ? '<div class="cs-search"><i class="ic ic-search"></i><input type="text" placeholder="Найти…" spellcheck="false"></div>' : ''}<div class="cs-list"></div></div>`);
  document.body.appendChild(pop);
  const list = $('.cs-list', pop), inp = $('.cs-search input', pop);
  let shown = [], cur = 0;
  const draw = () => {
    const q = (inp?.value || '').trim().toLowerCase();
    shown = []; let html = '', pendingGroup = null;
    for (const it of items) {
      if (it.group) { pendingGroup = it.group; continue; }
      if (q && !it.text.toLowerCase().includes(q)) continue;
      if (pendingGroup) { html += `<div class="cs-g">${esc(pendingGroup)}</div>`; pendingGroup = null; }
      shown.push(it);
      html += `<button type="button" class="cs-it ${it.value === sel.value ? 'on' : ''}" data-k="${shown.length - 1}" ${it.disabled ? 'disabled' : ''}><span>${esc(it.text)}</span>${it.value === sel.value ? '<i class="ic ic-check"></i>' : ''}</button>`;
    }
    list.innerHTML = html || '<div class="cs-empty">Ничего не найдено</div>';
    cur = Math.max(0, shown.findIndex(x => x.value === sel.value));
    mark();
  };
  const mark = () => { $$('.cs-it', list).forEach(b => b.classList.toggle('hl', +b.dataset.k === cur)); $(`.cs-it[data-k="${cur}"]`, list)?.scrollIntoView({ block: 'nearest' }); };
  const choose = k => {
    const it = shown[k]; if (!it || it.disabled) return;
    if (sel.value !== it.value) { sel.value = it.value; sel.dispatchEvent(new Event('input', { bubbles: true })); sel.dispatchEvent(new Event('change', { bubbles: true })); }
    closeSelectPop(); sel.focus();
  };
  draw();
  // позиция: под списком, а если места мало — над ним
  const r = sel.getBoundingClientRect();
  const w = Math.max(r.width, 200);
  pop.style.minWidth = w + 'px';
  pop.style.left = Math.min(r.left, window.innerWidth - pop.offsetWidth - 8) + 'px';
  const below = window.innerHeight - r.bottom - 12, above = r.top - 12;
  if (below >= 220 || below >= above) { pop.style.top = r.bottom + 6 + 'px'; pop.style.maxHeight = Math.min(380, below) + 'px'; }
  else { pop.style.bottom = window.innerHeight - r.top + 6 + 'px'; pop.style.maxHeight = Math.min(380, above) + 'px'; pop.classList.add('up'); }
  $('.cs-it.on', list)?.scrollIntoView({ block: 'center' });
  list.onclick = e => { const b = e.target.closest('.cs-it'); if (b) choose(+b.dataset.k); };
  list.onmousemove = e => { const b = e.target.closest('.cs-it'); if (b && +b.dataset.k !== cur) { cur = +b.dataset.k; mark(); } };
  const key = e => {
    if (e.key === 'ArrowDown') { cur = Math.min(shown.length - 1, cur + 1); mark(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { cur = Math.max(0, cur - 1); mark(); e.preventDefault(); }
    else if (e.key === 'Enter') { choose(cur); e.preventDefault(); }
    else if (e.key === 'Escape' || e.key === 'Tab') { closeSelectPop(); e.preventDefault(); e.stopPropagation(); sel.focus(); }
  };
  if (inp) { inp.oninput = draw; inp.onkeydown = key; setTimeout(() => inp.focus(), 0); }
  else { pop.tabIndex = -1; pop.onkeydown = key; setTimeout(() => pop.focus(), 0); }
  window.__csClose = e => { if (!pop.contains(e.target) && e.target !== sel) closeSelectPop(); };
  setTimeout(() => document.addEventListener('mousedown', window.__csClose, true), 0);
  window.__csScroll = e => { if (!pop.contains(e.target)) closeSelectPop(); };
  document.addEventListener('scroll', window.__csScroll, true);
  sel.classList.add('cs-open');
}
function closeSelectPop() {
  const p = $('.cs-pop'); if (!p) return;
  p.remove();
  $$('select.cs-open').forEach(s => s.classList.remove('cs-open'));
  document.removeEventListener('mousedown', window.__csClose, true);
  document.removeEventListener('scroll', window.__csScroll, true);
}
document.addEventListener('mousedown', e => {
  const sel = e.target.closest('select');
  if (!sel || sel.disabled || sel.multiple || e.button !== 0) return;
  e.preventDefault();
  if (sel.classList.contains('cs-open')) return closeSelectPop();
  sel.focus(); openSelectPop(sel);
}, true);
document.addEventListener('keydown', e => {
  const sel = e.target;
  if (sel.tagName !== 'SELECT' || sel.disabled || $('.cs-pop')) return;
  if (e.key === 'Enter' || e.key === ' ' || (e.altKey && e.key === 'ArrowDown')) { e.preventDefault(); openSelectPop(sel); }
}, true);

// ===================== 4.0 =====================

// ---------- Оформление ----------
const THEMES = {
  graphite: { name: 'Графит', acc: '#2ea84a', fx: 'none', c: ['#101113', '#16171a', '#1a1b1f', '#202126', '#292a30', '#33343b'] },
  midnight: { name: 'Полночь', acc: '#3b82f6', fx: 'stars', c: ['#0b0f1a', '#0f1424', '#131a2c', '#182036', '#1f2842', '#28324f'] },
  oled: { name: 'Чёрная', acc: '#e5e7eb', fx: 'none', c: ['#000000', '#050506', '#0c0c0e', '#121215', '#1a1a1e', '#232328'] },
  forest: { name: 'Лес', acc: '#22c55e', fx: 'leaves', c: ['#0b120e', '#0f1712', '#131d17', '#18251d', '#1f2e25', '#28392e'] },
  sunset: { name: 'Закат', acc: '#f97316', fx: 'embers', c: ['#14100e', '#191412', '#1f1916', '#261f1b', '#2f2722', '#39302a'] },
  violet: { name: 'Фиалка', acc: '#a855f7', fx: 'stars', c: ['#110e18', '#15111e', '#1b1626', '#211b2e', '#29223a', '#322a46'] },
  ocean: { name: 'Океан', acc: '#06b6d4', fx: 'rain', c: ['#07141a', '#0a1a21', '#0e212a', '#132a34', '#193540', '#21414e'] },
  nether: { name: 'Незер', acc: '#f97316', fx: 'embers', c: ['#160a0a', '#1c0d0d', '#231111', '#2c1616', '#381c1c', '#452424'] },
  end: { name: 'Энд', acc: '#c084fc', fx: 'stars', c: ['#0d0a14', '#120e1b', '#171223', '#1d172c', '#251d38', '#2e2545'] },
  coffee: { name: 'Кофе', acc: '#d97706', fx: 'none', c: ['#13100d', '#191511', '#1f1a15', '#27211b', '#302821', '#3a3129'] },
  slate: { name: 'Сланец', acc: '#0ea5e9', fx: 'none', c: ['#0f1215', '#14181c', '#191e23', '#1f252b', '#272e35', '#313941'] },
  mint: { name: 'Мята', acc: '#10b981', fx: 'leaves', c: ['#0a1412', '#0e1a17', '#12211d', '#172924', '#1e332d', '#263e37'] },
  wine: { name: 'Вино', acc: '#f472b6', fx: 'petals', c: ['#140a10', '#1a0e15', '#21121b', '#291722', '#331d2b', '#3e2435'] },
  ice: { name: 'Лёд', acc: '#7dd3fc', fx: 'snow', c: ['#0c1218', '#10171f', '#141d27', '#1a2430', '#212d3b', '#2a3747'] },
  olive: { name: 'Олива', acc: '#84cc16', fx: 'leaves', c: ['#11120b', '#16170f', '#1c1d13', '#232418', '#2b2c1e', '#353626'] },
  steel: { name: 'Сталь', acc: '#94a3b8', fx: 'rain', c: ['#121314', '#17181a', '#1c1e20', '#232527', '#2c2e31', '#36393c'] },
  amber: { name: 'Янтарь', acc: '#eab308', fx: 'embers', c: ['#15110a', '#1b160d', '#221b11', '#2a2215', '#342a1b', '#3f3322'] },
  cosmos: { name: 'Космос', acc: '#818cf8', fx: 'stars', c: ['#08081a', '#0c0c22', '#10102b', '#151535', '#1b1b42', '#232350'] },
  light: { name: 'Светлая', acc: '#2563eb', fx: 'none', light: true, c: ['#eef0f3', '#e4e7ec', '#ffffff', '#f3f4f6', '#e8eaee', '#dcdfe5'] },
  paper: { name: 'Бумага', acc: '#b45309', fx: 'petals', light: true, c: ['#f3efe7', '#e9e3d7', '#fffdf8', '#f6f2ea', '#ece6da', '#e0d8c9'] },
};
// Темы по официальным обоям Minecraft: картинка на главной и цвета лаунчера под неё
const WALL_THEMES = {
  w_trails: { name: 'Тропы и истории', wall: 'trails', acc: '#f472b6', fx: 'petals', c: ['#140e15', '#1a121b', '#211722', '#2a1d2b', '#352537', '#412e44'] },
  w_bees: { name: 'Пчёлы', wall: 'bees', acc: '#facc15', fx: 'petals', c: ['#11120a', '#16170d', '#1c1d11', '#232516', '#2c2e1c', '#363923'] },
  w_caves: { name: 'Пещеры и скалы', wall: 'caves', acc: '#a855f7', fx: 'stars', c: ['#0c0b14', '#100f1a', '#151321', '#1b1929', '#231f34', '#2c2740'] },
  w_nether: { name: 'Незер', wall: 'nether', acc: '#f97316', fx: 'embers', c: ['#150909', '#1b0c0c', '#221010', '#2b1515', '#361b1b', '#422222'] },
  w_spring: { name: 'Весна', wall: 'spring', acc: '#f59e0b', fx: 'leaves', c: ['#10120c', '#151810', '#1b1f15', '#22271a', '#2b3121', '#353c29'] },
  w_garden: { name: 'Бледный сад', wall: 'garden', acc: '#f97316', fx: 'snow', c: ['#0f1011', '#141516', '#191b1c', '#202223', '#292b2d', '#333638'] },
  w_tiny: { name: 'Малыши', wall: 'tiny', acc: '#fbbf24', fx: 'petals', c: ['#12100f', '#181514', '#1f1b19', '#27221f', '#312a27', '#3c3430'] },
  w_trials: { name: 'Испытания', wall: 'trials', acc: '#ea7a3c', fx: 'none', c: ['#0c1213', '#101819', '#141e20', '#1a2628', '#213032', '#293b3e'] },
  w_wild: { name: 'Дикие земли', wall: 'wild', acc: '#f59e0b', fx: 'leaves', c: ['#140d09', '#1a110c', '#211610', '#2a1c14', '#35241a', '#412d21'] },
  w_axolotl: { name: 'Аксолотль', wall: 'axolotl', light: true, acc: '#db2777', fx: 'none', c: ['#efe7f6', '#e4d9f1', '#fcf9ff', '#f4eefb', '#e9dff5', '#dbcdec'] },
  w_babybee: { name: 'Пчёлка', wall: 'babybee', light: true, acc: '#ca8a04', fx: 'none', c: ['#f1f4e2', '#e6ecd0', '#fdfef5', '#f5f8e7', '#eaf0d5', '#dce4c0'] },
};
Object.assign(THEMES, WALL_THEMES);
// Готовые стили: тема, акцент, шрифт и форма сразу
const PRESETS = [
  { name: 'Классика', base: 'graphite', accent: '#2ea84a', font: 'inter', radius: 1, glow: true },
  { name: 'Незер', fx: 'embers', base: 'nether', accent: '#f97316', font: 'bahn', radius: 0.8, glow: true },
  { name: 'Энд', fx: 'stars', base: 'end', accent: '#c084fc', font: 'inter', radius: 1.2, glow: true },
  { name: 'Океан', fx: 'rain', base: 'ocean', accent: '#06b6d4', font: 'inter', radius: 1.3, glow: true },
  { name: 'Зима', base: 'ice', accent: '#7dd3fc', font: 'segoe', radius: 1.1, glow: true, fx: 'snow' },
  { name: 'Неон', base: 'oled', accent: '#22d3ee', font: 'bahn', radius: 0.6, glow: true },
  { name: 'Сакура', base: 'wine', accent: '#f472b6', font: 'segoe', radius: 1.5, glow: true, fx: 'petals' },
  { name: 'Минимал', base: 'oled', accent: '#e5e7eb', font: 'segoe', radius: 0.4, glow: false },
  { name: 'Терминал', base: 'oled', accent: '#22c55e', font: 'mono', radius: 0.2, glow: false },
  { name: 'Золото', base: 'amber', accent: '#eab308', font: 'bahn', radius: 0.9, glow: true, fx: 'embers' },
  { name: 'Космос', fx: 'stars', base: 'cosmos', accent: '#818cf8', font: 'inter', radius: 1.2, glow: true },
  { name: 'День', base: 'light', accent: '#2563eb', font: 'segoe', radius: 1, glow: false },
];
const ACCENTS = ['#2ea84a', '#22c55e', '#10b981', '#14b8a6', '#06b6d4', '#0ea5e9', '#3b82f6', '#6366f1', '#8b5cf6', '#a855f7', '#d946ef', '#ec4899', '#f43f5e', '#ef4444', '#f97316', '#f59e0b', '#eab308', '#84cc16'];
const FONTS = { inter: ['Inter', 'Inter, "Segoe UI", sans-serif'], segoe: ['Segoe UI', '"Segoe UI", system-ui, sans-serif'], bahn: ['Bahnschrift', 'Bahnschrift, "Segoe UI", sans-serif'], mono: ['Моноширинный', '"Cascadia Code", Consolas, monospace'] };
const THEME_DEFAULT = { base: 'graphite', accent: '#2ea84a', radius: 1, zoom: 1, font: 'inter', motion: 'full', sidebar: 'full', dim: 35, fx: 'none', glow: true, ambient: true, autoAccent: true, fxAmount: 1 };
const EFFECTS = [['none', 'Нет'], ['snow', 'Снег'], ['embers', 'Искры'], ['stars', 'Звёзды'], ['petals', 'Лепестки'], ['leaves', 'Листья'], ['rain', 'Дождь']];
const theme = () => {
  const t = { ...THEME_DEFAULT, ...(S.settings.theme || {}) };
  if (t.snow && (!S.settings.theme || !('fx' in S.settings.theme))) t.fx = 'snow'; // старые настройки
  return t;
};
const hexRgb = h => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const mix = (h, k) => '#' + hexRgb(h).map(v => Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k)).toString(16).padStart(2, '0')).join('');
// Своя тема из одного цвета: строим 6 оттенков от тёмного к светлому
function customBase(hex) {
  const [R, G, B] = hexRgb(hex);
  const L = (R * 299 + G * 587 + B * 114) / 255000;
  const k = 0.11 / Math.max(L, 0.02); // приводим к тёмному уровню, сохраняя оттенок
  const at = m => '#' + [R, G, B].map(v => Math.max(0, Math.min(255, Math.round(v * k * m + 6 * m)))).map(v => v.toString(16).padStart(2, '0')).join('');
  return { c: [at(0.85), at(1.05), at(1.25), at(1.5), at(1.85), at(2.25)] };
}
function applyTheme(t = theme()) {
  const r = document.documentElement.style;
  const base = t.base === 'custom' ? customBase(t.baseColor || '#1a1b2e') : THEMES[t.base] || THEMES.graphite;
  ['--bg', '--side', '--s1', '--s2', '--s3', '--s4'].forEach((v, k) => r.setProperty(v, base.c[k]));
  document.body.classList.toggle('light', !!base.light);
  document.body.classList.toggle('wall-light', !!(base.wall && base.light && t.themeWall !== false));
  ['--text', '--text-2', '--muted', '--dim', '--line', '--line-2'].forEach((v, k) => base.light ? r.setProperty(v, ['#16181d', '#3b3f48', '#646a76', '#8a909b', 'rgba(0, 0, 0, .08)', 'rgba(0, 0, 0, .13)'][k]) : r.removeProperty(v));
  const [R, G, B] = hexRgb(t.accent);
  r.setProperty('--accent', t.accent); r.setProperty('--accent-h', mix(t.accent, 0.14));
  r.setProperty('--accent-rgb', `${R}, ${G}, ${B}`);
  r.setProperty('--accent-soft', `rgba(${R}, ${G}, ${B}, .14)`); r.setProperty('--accent-line', `rgba(${R}, ${G}, ${B}, .45)`);
  // на светлом акценте белый текст не читается
  r.setProperty('--accent-ink', (R * 299 + G * 587 + B * 114) / 1000 > 175 ? '#111' : '#fff');
  r.setProperty('--rk', t.radius);
  document.body.classList.toggle('ambient', !!t.ambient);
  r.setProperty('--stage-dim', (t.dim / 100).toFixed(2));
  document.documentElement.style.fontFamily = (FONTS[t.font] || FONTS.inter)[1];
  document.body.classList.toggle('calm', t.motion === 'calm');
  document.body.classList.toggle('still', t.motion === 'off');
  document.body.classList.toggle('sb-compact', t.sidebar === 'compact');
  document.body.classList.toggle('no-glow', !t.glow);
  api.call('ui:zoom', t.zoom).catch(() => {});
  setFx(t.fx, t.fxAmount);
  requestAnimationFrame(() => { moveSbInd(); moveInk(); });
}
async function saveTheme(patch) {
  // плавный переход цветов только в момент смены темы, чтобы не нагружать интерфейс постоянно
  if (('base' in patch || 'accent' in patch || 'baseColor' in patch) && theme().motion !== 'off') {
    document.documentElement.classList.add('theming');
    clearTimeout(saveTheme.tr); saveTheme.tr = setTimeout(() => document.documentElement.classList.remove('theming'), 450);
  }
  const t = { ...theme(), ...patch };
  S.settings.theme = t; applyTheme(t);
  clearTimeout(saveTheme.t);
  saveTheme.t = setTimeout(() => api.call('settings:set', { theme: t }).then(r => { S.settings = r; }), 300);
}

function renderThemePage() {
  const t = theme(), box = $('#themePage');
  const seg = (key, opts) => `<div class="seg" data-key="${key}">${opts.map(([v, n]) => `<button data-v="${v}" class="${String(t[key]) === String(v) ? 'on' : ''}">${n}</button>`).join('')}</div>`;
  box.innerHTML = `
    <div class="th-head"><div><h2>Оформление</h2><div class="hint-text">Всё меняется сразу, без перезапуска.</div></div><button class="btn" id="thReset"><i class="ic ic-refresh"></i>Как было</button></div>
    <div class="th-grid">
      <section class="card th-card th-wide"><b>Готовые стили</b><span class="hint-text">Один клик: фон, цвет, шрифт и форма вместе.</span>
        <div class="th-presets">${PRESETS.map((p, n) => { const b = THEMES[p.base]; return `<button class="th-preset" data-preset="${n}" style="--b0:${b.c[0]};--b1:${b.c[2]};--b2:${b.c[4]};--a:${p.accent};--pr:${Math.round(10 * p.radius)}px;font-family:${FONTS[p.font][1].replace(/"/g, '&quot;')}"><span class="tp-win"><i class="tp-side"></i><i class="tp-card"></i><i class="tp-btn"></i></span><b style="color:${b.light ? '#16181d' : '#f1f2f4'}">${p.name}</b></button>`; }).join('')}</div>
      </section>
      <section class="card th-card th-wide"><b>Темы по обоям Minecraft</b><span class="hint-text">Картинка на главной и цвета лаунчера подобраны под неё.</span>
        <div class="th-walls">${Object.entries(WALL_THEMES).map(([k, v]) => `<button class="th-wall ${t.base === k ? 'on' : ''}" data-base="${k}" style="--a:${v.acc};--b0:${v.c[0]}"><img src="walls/${v.wall}-t.jpg" alt="" decoding="async"><span class="tw-bar"><i></i><b>${v.name}</b></span></button>`).join('')}</div>
      </section>
      <section class="card th-card th-wide"><b>Тема</b>
        <div class="th-bases">${Object.entries(THEMES).filter(([k]) => !WALL_THEMES[k]).map(([k, v]) => `<button class="th-base ${t.base === k ? 'on' : ''} ${v.light ? 'is-light' : ''}" data-base="${k}" style="--b0:${v.c[0]};--b1:${v.c[2]};--b2:${v.c[4]};--b3:${v.c[5]};--a:${v.acc}"><span class="tb-win"><i class="tb-side"></i><i class="tb-l1"></i><i class="tb-l2"></i><i class="tb-card"></i><i class="tb-card c2"></i><i class="tb-btn"></i></span><b>${v.name}</b></button>`).join('')}
          ${(() => { const c = customBase(t.baseColor || '#1a1b2e').c; return `<label class="th-base th-own ${t.base === 'custom' ? 'on' : ''}" title="Свой цвет фона" style="--b0:${c[0]};--b1:${c[2]};--b2:${c[4]};--b3:${c[5]};--a:${t.accent}"><span class="tb-win"><i class="tb-side"></i><i class="tb-l1"></i><i class="tb-l2"></i><i class="tb-card"></i><i class="tb-card c2"></i><i class="tb-btn"></i><i class="tb-pick"><i class="ic ic-brush"></i></i></span><b>Свой цвет</b><input type="color" id="thBase" value="${t.baseColor || '#1a1b2e'}"></label>`; })()}</div>
        <div class="th-opts"><label class="chk"><input type="checkbox" id="thAuto" ${t.autoAccent ? 'checked' : ''}> Брать цвет акцента из темы</label><label class="chk"><input type="checkbox" id="thAmb" ${t.ambient ? 'checked' : ''}> Мягкое цветное свечение фона</label></div>
      </section>
      <section class="card th-card"><b>Цвет акцента</b>
        <div class="th-acc">${ACCENTS.map(a => `<button data-acc="${a}" class="${t.accent === a ? 'on' : ''}" style="--c:${a}"></button>`).join('')}<label class="th-custom" title="Свой цвет" style="--c:${t.accent}"><input type="color" id="thColor" value="${t.accent}"><i class="ic ic-brush"></i></label></div>
        <label class="chk"><input type="checkbox" id="thGlow" ${t.glow ? 'checked' : ''}> Свечение у кнопок</label>
      </section>
      <section class="card th-card"><b>Шрифт</b>
        <div class="th-fonts">${Object.entries(FONTS).map(([k, [n, f]]) => `<button data-font="${k}" class="${t.font === k ? 'on' : ''}" style="font-family:${f.replace(/"/g, '&quot;')}"><b>Аа</b><small>${n}</small></button>`).join('')}</div>
      </section>
      <section class="card th-card"><b>Скругление углов</b>
        <div class="th-row"><input type="range" id="thRadius" min="0" max="1.6" step="0.1" value="${t.radius}"><span class="th-val" id="thRadiusV"></span></div>
        <div class="th-radius-demo"><i></i><i></i><i></i></div>
      </section>
      <section class="card th-card"><b>Размер интерфейса</b>
        <div class="th-row"><input type="range" id="thZoom" min="0.8" max="1.3" step="0.05" value="${t.zoom}"><span class="th-val" id="thZoomV"></span></div>
        <div class="hint-text">Удобно на больших мониторах или маленьком ноутбуке.</div>
      </section>
      <section class="card th-card"><b>Анимации</b>${seg('motion', [['full', 'Все'], ['calm', 'Спокойные'], ['off', 'Выключены']])}<div class="hint-text">«Выключены» экономят ресурсы на слабом ПК.</div></section>
      <section class="card th-card"><b>Боковое меню</b>${seg('sidebar', [['full', 'С подписями'], ['compact', 'Только иконки']])}</section>
      <section class="card th-card th-wide"><b>Фон главной</b>
        <div class="th-bg">
          <button data-bg="default"><i class="ic ic-image"></i><span>Обои Deep Freeze</span></button>
          <button data-bg="image"><i class="ic ic-upload"></i><span>Своя картинка или GIF</span></button>
          <button data-bg="video"><i class="ic ic-play"></i><span>Своё видео (живые обои)</span></button>
        </div>
        <div class="th-row"><span class="th-lbl">Затемнение</span><input type="range" id="thDim" min="0" max="80" step="5" value="${t.dim}"><span class="th-val" id="thDimV"></span></div>
        <div class="th-row"><span class="th-lbl">Эффект</span>${seg('fx', EFFECTS)}</div>
        <div class="th-row"><span class="th-lbl">Сколько</span><input type="range" id="thFxN" min="0.3" max="2" step="0.1" value="${t.fxAmount}"><span class="th-val" id="thFxV"></span></div>
      </section>
    </div>`;
  const vals = () => { $('#thRadiusV').textContent = Math.round(theme().radius * 100) + '%'; $('#thZoomV').textContent = Math.round(theme().zoom * 100) + '%'; $('#thDimV').textContent = theme().dim + '%'; $('#thFxV').textContent = Math.round(theme().fxAmount * 100) + '%'; };
  vals();
  box.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.base) {
      const th = THEMES[b.dataset.base], cur = theme();
      const patch = { base: b.dataset.base };
      if (th.wall) { patch.themeWall = true; patch.dim = Math.min(cur.dim, 25); }
      if (cur.autoAccent && th.acc) patch.accent = th.acc;
      // эффект темы, если игрок не выбирал свой
      if (!cur.fxManual) patch.fx = th.fx || 'none';
      saveTheme(patch); $('#stageBg').dataset.src = ''; renderThemePage(); return;
    }
    if (b.dataset.preset) { const { name, ...p } = PRESETS[+b.dataset.preset]; await saveTheme({ fx: 'none', fxManual: false, autoAccent: false, ...p }); renderThemePage(); toast(`Стиль «${name}»`); return; }
    if (b.dataset.acc) { saveTheme({ accent: b.dataset.acc, autoAccent: false }); const a = $('#thAuto'); if (a) a.checked = false; $$('[data-acc]', box).forEach(x => x.classList.toggle('on', x === b)); }
    if (b.dataset.font) { saveTheme({ font: b.dataset.font }); $$('[data-font]', box).forEach(x => x.classList.toggle('on', x === b)); }
    const segEl = b.closest('.seg[data-key]');
    if (segEl && b.dataset.v) { saveTheme({ [segEl.dataset.key]: b.dataset.v, ...(segEl.dataset.key === 'fx' ? { fxManual: true } : {}) }); $$('button', segEl).forEach(x => x.classList.toggle('on', x === b)); }
    if (b.dataset.bg) {
      try {
        if (b.dataset.bg === 'default') { await api.call('wall:reset'); saveTheme({ themeWall: false }); }
        else if (!await api.call('wall:pick', b.dataset.bg)) return;
        saveTheme({ themeWall: false });
        $('#stageBg').dataset.src = ''; toast('Фон главной обновлён');
      } catch (er) { toast(er.message, true); }
    }
    if (b.id === 'thReset') { await api.call('wall:reset').catch(() => {}); $('#stageBg').dataset.src = ''; S.settings.theme = { ...THEME_DEFAULT }; await api.call('settings:set', { theme: S.settings.theme }); applyTheme(); renderThemePage(); }
  };
  $('#thColor').oninput = e => { $$('[data-acc]', box).forEach(x => x.classList.remove('on')); e.target.parentElement.style.setProperty('--c', e.target.value); saveTheme({ accent: e.target.value, autoAccent: false }); $('#thAuto').checked = false; };
  $('#thAuto').onchange = e => { const th = THEMES[theme().base]; saveTheme({ autoAccent: e.target.checked, ...(e.target.checked && th?.acc ? { accent: th.acc } : {}) }); if (e.target.checked) renderThemePage(); };
  $('#thAmb').onchange = e => saveTheme({ ambient: e.target.checked });
  $('#thFxN').oninput = e => { saveTheme({ fxAmount: +e.target.value }); vals(); };
  $('#thGlow').onchange = e => saveTheme({ glow: e.target.checked });
  $('#thBase').oninput = e => {
    const own = e.target.closest('.th-own'), c = customBase(e.target.value).c;
    ['--b0', '--b1', '--b2', '--b3'].forEach((v, k) => own.style.setProperty(v, c[[0, 1, 3, 5][k]]));
    $$('.th-base', box).forEach(x => x.classList.toggle('on', x === own));
    saveTheme({ base: 'custom', baseColor: e.target.value });
  };
  $('#thRadius').oninput = e => { saveTheme({ radius: +e.target.value }); vals(); };
  $('#thZoom').onchange = e => { saveTheme({ zoom: +e.target.value }); vals(); };
  $('#thZoom').oninput = () => { $('#thZoomV').textContent = Math.round(+$('#thZoom').value * 100) + '%'; };
  $('#thDim').oninput = e => { saveTheme({ dim: +e.target.value }); vals(); };
}

// Эффекты на главной: лёгкий canvas, рисуется только когда главная на экране и окно активно
const SNOW = { on: false, raf: 0, flakes: [], kind: 'none' };
function setSnow(on) { setFx(on ? 'snow' : 'none'); }
function setFx(kind = 'none', amount = 1) {
  SNOW.on = kind !== 'none'; SNOW.kind = kind;
  let cv = $('#snow');
  if (!SNOW.on) { if (cv) cv.remove(); cancelAnimationFrame(SNOW.raf); return; }
  if (!cv) { cv = document.createElement('canvas'); cv.id = 'snow'; $('#stage')?.appendChild(cv); }
  if (!cv.isConnected) return;
  const g = cv.getContext('2d');
  const size = () => { cv.width = cv.clientWidth; cv.height = cv.clientHeight; };
  size(); if (!cv._ro) { cv._ro = new ResizeObserver(() => { cv.width = cv.clientWidth; cv.height = cv.clientHeight; }); cv._ro.observe(cv); }
  const base = { snow: 90, embers: 80, stars: 140, petals: 45, leaves: 40, rain: 140 }[kind] || 60;
  const n = Math.round(base * amount);
  const acc = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#2ea84a';
  const R = Math.random;
  const mk = (fresh) => {
    const f = { x: R(), y: fresh ? R() : -0.03, r: 0.6 + R() * 2.2, s: 0.15 + R() * 0.5, w: R() * 6.28, a: R() * 6.28, sp: (R() - 0.5) * 0.06, life: R() };
    if (kind === 'embers') { f.y = fresh ? R() : 1.03; f.s = 0.3 + R() * 0.7; f.r = 1.2 + R() * 2; f.c = R() < 0.5 ? acc : ['#ffb347', '#ff7a3d', '#ffd27a'][(R() * 3) | 0]; }
    if (kind === 'stars') { f.y = R(); f.r = 0.6 + R() * 1.6; f.s = 0; f.tw = 0.5 + R() * 2; f.c = R() < 0.25 ? acc : '#ffffff'; }
    if (kind === 'petals') { f.r = 3 + R() * 3; f.s = 0.25 + R() * 0.35; f.c = ['#f9a8d4', '#fbcfe8', '#f472b6', '#fda4af'][(R() * 4) | 0]; }
    if (kind === 'leaves') { f.r = 3.5 + R() * 3; f.s = 0.25 + R() * 0.35; f.c = ['#4ade80', '#a3e635', '#facc15', '#fb923c'][(R() * 4) | 0]; }
    if (kind === 'rain') { f.r = 8 + R() * 12; f.s = 2.2 + R() * 1.8; f.c = 'rgba(180, 210, 255, .55)'; }
    return f;
  };
  SNOW.flakes = Array.from({ length: n }, () => mk(true));
  let last = performance.now(), t = 0;
  const tick = now => {
    SNOW.raf = requestAnimationFrame(tick);
    if (NAV.page !== 'home' || document.body.classList.contains('idle') || document.body.classList.contains('still')) { last = now; return; }
    const dt = Math.min(50, now - last) / 16.7; last = now; t += dt;
    const W = cv.width, H = cv.height;
    g.clearRect(0, 0, W, H);
    for (const f of SNOW.flakes) {
      if (kind === 'stars') {
        g.globalAlpha = 0.25 + 0.6 * (0.5 + 0.5 * Math.sin(t * 0.03 * f.tw + f.a));
        g.fillStyle = f.c; g.beginPath(); g.arc(f.x * W, f.y * H, f.r, 0, 6.283); g.fill();
        continue;
      }
      if (kind === 'embers') {
        f.y -= f.s * dt / H * 2.2; f.w += 0.03 * dt; f.x += Math.sin(f.w) * 0.0006 * dt; f.life += 0.004 * dt;
        if (f.y < -0.03) Object.assign(f, mk(false));
        g.globalAlpha = Math.max(0, 0.9 - f.y * 0.2) * (0.5 + 0.5 * Math.sin(f.life * 9));
        g.fillStyle = f.c; g.shadowColor = f.c; g.shadowBlur = 6;
        g.beginPath(); g.arc(f.x * W, f.y * H, f.r, 0, 6.283); g.fill(); g.shadowBlur = 0;
        continue;
      }
      if (kind === 'rain') {
        f.y += f.s * dt / H * 6; f.x -= 0.0006 * dt;
        if (f.y > 1.05) { f.y = -0.05; f.x = R() * 1.1; }
        g.globalAlpha = 0.5; g.strokeStyle = f.c; g.lineWidth = 1;
        g.beginPath(); g.moveTo(f.x * W, f.y * H); g.lineTo(f.x * W - f.r * 0.25, f.y * H + f.r); g.stroke();
        continue;
      }
      f.y += f.s * dt / H * 2.2; f.w += 0.02 * dt; f.x += Math.sin(f.w) * (kind === 'snow' ? 0.0004 : 0.0012) * dt;
      if (f.y > 1.03) Object.assign(f, mk(false), { y: -0.03 });
      if (kind === 'snow') {
        g.globalAlpha = 0.35 + f.r / 4; g.fillStyle = '#fff';
        g.beginPath(); g.arc(f.x * W, f.y * H, f.r, 0, 6.283); g.fill();
      } else {
        // лепесток или лист: вытянутый эллипс, который крутится
        f.a += f.sp * dt;
        g.globalAlpha = 0.85; g.fillStyle = f.c;
        g.save(); g.translate(f.x * W, f.y * H); g.rotate(f.a); g.scale(1, 0.35 + 0.65 * Math.abs(Math.sin(f.a * 1.7)));
        g.beginPath(); g.ellipse(0, 0, f.r, f.r * (kind === 'leaves' ? 0.45 : 0.62), 0, 0, 6.283); g.fill(); g.restore();
      }
    }
    g.globalAlpha = 1;
  };
  cancelAnimationFrame(SNOW.raf); SNOW.raf = requestAnimationFrame(tick);
}


// ---------- Свой сервер ----------
const SRV2 = { state: { status: 'stopped' } };
async function paneServer({ pane, alive }, i) {
  SRV2.state = await api.call('server:state').catch(() => ({ status: 'stopped' }));
  const set = await api.call('server:settings', i.id).catch(() => ({}));
  const worlds = (await api.call('inst:files', i.id, 'saves').catch(() => [])).map(w => w.name);
  if (!alive()) return;
  const mine = SRV2.state.id === i.id;
  pane.innerHTML = `
    <div class="sv-card card" id="svCard"></div>
    <div class="sv-grid">
      <div class="card sv-set">
        <b>Настройки сервера</b>
        <div class="form-grid">
          <span>Мир:</span><select id="svWorld"><option value="__keep">${set.hasWorld ? 'Мир сервера (как был)' : 'Новый мир'}</option>${worlds.map(w => `<option value="${esc(w)}">Копия: ${esc(w)}</option>`).join('')}</select>
          <span>Игроков:</span><select id="svMax">${[2, 4, 6, 10, 20, 50].map(n => `<option ${n === (set.maxPlayers || 10) ? 'selected' : ''}>${n}</option>`).join('')}</select>
          <span>Сложность:</span><select id="svDiff">${[['peaceful', 'Мирная'], ['easy', 'Лёгкая'], ['normal', 'Обычная'], ['hard', 'Сложная']].map(([v, n]) => `<option value="${v}" ${v === (set.difficulty || 'normal') ? 'selected' : ''}>${n}</option>`).join('')}</select>
          <span>Память:</span><select id="svRam">${[2048, 3072, 4096, 6144, 8192].map(m => `<option value="${m}" ${m === 3072 ? 'selected' : ''}>${m / 1024} ГБ</option>`).join('')}</select>
        </div>
        <label class="chk"><input type="checkbox" id="svPvp" ${set.pvp !== false ? 'checked' : ''}> Игроки могут бить друг друга (PvP)</label>
        <div class="hint-text">Моды «только для игрока» (Sodium, Iris, миникарты) на сервер не попадут, они ему не нужны. Сервер работает, пока открыт лаунчер и включён компьютер.</div>
        <button class="btn" id="svFolder"><i class="ic ic-folder"></i>Папка сервера</button>
      </div>
      <div class="card sv-con">
        <div class="sv-con-h"><b>Консоль</b><span class="muted" id="svPlayers"></span></div>
        <div class="console" id="svLog"></div>
        <div class="sv-cmd"><input type="text" id="svCmd" placeholder="Команда сервера, например: op ${esc(S.settings.username || 'Player')}" spellcheck="false"><button class="btn" id="svSend">Отправить</button></div>
      </div>
    </div>`;
  const logBox = $('#svLog', pane);
  (mine ? await api.call('server:log', i.id) : []).forEach(l => logBox.insertAdjacentHTML('beforeend', fmtLog(l)));
  logBox.scrollTop = logBox.scrollHeight;
  SRV2.paneFor = i.id;
  drawOwnServer(i);
  $('#svFolder', pane).onclick = () => api.call('server:open', i.id);
  const sendCmd = () => { const v = $('#svCmd', pane).value.trim(); if (v) { api.call('server:cmd', v); $('#svCmd', pane).value = ''; } };
  $('#svSend', pane).onclick = sendCmd;
  $('#svCmd', pane).onkeydown = e => { if (e.key === 'Enter') sendCmd(); };
}
function drawOwnServer(i) {
  const box = $('#svCard'); if (!box) return;
  const st = SRV2.state, mine = st.id === i.id, other = st.running && !mine;
  const s = mine ? st.status : 'stopped';
  const label = { stopped: 'Сервер выключен', preparing: 'Готовлю сервер…', starting: 'Сервер запускается…', running: 'Сервер работает', stopping: 'Сервер останавливается…' }[s] || s;
  box.className = `sv-card card ${s}`;
  box.innerHTML = `
    <div class="sv-ico"><i class="ic ic-globe"></i></div>
    <div class="grow"><b>${label}</b>
      <div class="hint-text">${other ? 'Сейчас работает сервер другой сборки. Останови его, чтобы запустить этот.' : s === 'running' ? (st.addr ? 'Друзья заходят по адресу справа. Он уже виден твоим друзьям в лаунчере.' : 'Адрес в интернете появится через несколько секунд. По локальной сети можно зайти уже сейчас.') : 'Один клик, и друзья смогут зайти к тебе даже когда ты сам не играешь.'}</div>
      ${mine && st.players?.length ? `<div class="sv-pl">${st.players.map(p => `<span class="pill">${esc(p)}</span>`).join('')}</div>` : ''}
    </div>
    ${mine && st.addr ? `<code class="hb-addr">${esc(st.addr)}</code><button class="btn" id="svCopy"><i class="ic ic-copy"></i>Адрес</button>` : ''}
    ${mine && st.running ? `<button class="btn danger" id="svStop" ${s === 'stopping' ? 'disabled' : ''}><i class="ic ic-stop"></i>Остановить</button>` : `<button class="btn primary lg" id="svStart" ${other || s === 'preparing' ? 'disabled' : ''}><i class="ic ic-play"></i>Запустить сервер</button>`}`;
  const start = $('#svStart', box);
  if (start) start.onclick = async () => {
    if (!localStorage.eulaOk) {
      if (!await confirmBox('Чтобы запустить сервер Minecraft, нужно согласиться с лицензионным соглашением Mojang (EULA): aka.ms/MinecraftEULA. Согласен?', 'Согласен')) return;
      localStorage.eulaOk = '1';
    }
    start.disabled = true;
    try {
      SRV2.state = await api.call('server:start', i.id, { world: $('#svWorld').value, maxPlayers: +$('#svMax').value, difficulty: $('#svDiff').value, pvp: $('#svPvp').checked, ram: +$('#svRam').value });
      drawOwnServer(i);
    } catch (e) { toast(e.message, true); SRV2.state = await api.call('server:state'); drawOwnServer(i); }
  };
  const stop = $('#svStop', box); if (stop) stop.onclick = async () => { SRV2.state = await api.call('server:stop'); drawOwnServer(i); };
  const cp = $('#svCopy', box); if (cp) cp.onclick = async () => { await api.call('clipboard:write', st.addr); toast('Адрес сервера скопирован'); };
  const pl = $('#svPlayers'); if (pl) pl.textContent = mine && st.players?.length ? `онлайн: ${st.players.length}` : '';
}
api.on('server:event', ({ id, kind, data }) => {
  if (kind === 'log') { const b = $('#svLog'); if (b && SRV2.paneFor === id) { const stick = b.scrollTop + b.clientHeight >= b.scrollHeight - 30; b.insertAdjacentHTML('beforeend', fmtLog(data)); if (b.children.length > 1500) b.firstChild.remove(); if (stick) b.scrollTop = b.scrollHeight; } }
  if (kind === 'status') setStatus(data);
  if (kind === 'state') {
    const was = SRV2.state;
    SRV2.state = data;
    if (data.addr && data.addr !== was.addr) toast(`Сервер доступен по адресу ${data.addr}`);
    const i = S.instances.find(x => x.id === (data.id || SRV2.paneFor));
    if (i && NAV.page === 'instance' && NAV.arg?.id === i.id && NAV.arg.tab === 'server') drawOwnServer(i);
  }
});


// ---------- Обновление модпака ----------
function packUpdateBox(box, i, u) {
  box.innerHTML = `<div class="pu-box card"><i class="ic ic-refresh"></i><div class="grow"><b>Вышла новая версия модпака: ${esc(u.version)}</b><span class="hint-text">Сейчас ${esc(i.pack?.version || 'старая версия')}. Миры, настройки и моды, которые ты поставил сам, останутся.</span></div>
    ${u.changelog ? '<button class="btn" data-cl>Что нового</button>' : ''}<button class="btn primary" data-up>Обновить</button></div>`;
  const cl = $('[data-cl]', box);
  if (cl) cl.onclick = () => dialog({ title: `${i.name} ${u.version}`, body: `<div class="pu-log">${esc(u.changelog)}</div>`, wide: true });
  $('[data-up]', box).onclick = async e => {
    if (i.running) return toast('Сначала закрой игру', true);
    e.currentTarget.disabled = true;
    setStatus(`Обновляю «${i.name}»…`);
    try {
      const r = await api.call('pack:update', i.id, u.versionId);
      toast(`Модпак обновлён до ${r.version}.${r.kept ? ` Твои моды (${r.kept}) остались.` : ''} Старые моды сохранены рядом со сборкой.`);
      box.innerHTML = '';
      setStatus('Готово'); progress(null); loadInstances();
    } catch (err) { toast('Не получилось обновить: ' + err.message, true); setStatus('Ошибка обновления'); progress(null); e.currentTarget.disabled = false; }
  };
}

// ---------- Импорт из других лаунчеров ----------
async function openImport() {
  setStatus('Ищу сборки других лаунчеров…');
  let list = [];
  try { list = await api.call('import:scan'); } catch (e) { return toast(e.message, true); } finally { setStatus('Готово'); }
  const title = 'Перенести сборки из других лаунчеров';
  if (!list.length) return dialog({ title, body: '<div class="empty-mini">Не нашёл сборок обычного Minecraft, TLauncher или Prism на этом компьютере.</div>' });
  const m = dialog({ title, wide: true, body: '' });
  m.body.innerHTML = `<div class="hint-text" style="margin-bottom:10px">Сборка переносится целиком: моды, ресурспаки, шейдеры, конфиги и настройки. Оригинал не трогается.</div>
    <label class="chk" style="margin-bottom:10px"><input type="checkbox" id="imWorlds" checked> Перенести и миры</label>
    <div class="im-list">${list.map((x, n) => `<div class="im-row"><div class="grow"><b>${esc(x.name)}</b><span class="muted">${esc(x.source)} · ${esc(x.mcVersion)} · ${LOADER_NAME[x.loader] || x.loader}${x.mods ? ` · модов: ${x.mods}` : ''}${x.worlds ? ` · миров: ${x.worlds}` : ''}${x.shared ? ' · общая папка .minecraft' : ''}</span></div>
      <button class="btn ${x.done ? '' : 'primary'}" data-im="${n}" ${x.done ? 'disabled' : ''}>${x.done ? 'Уже перенесена' : 'Перенести'}</button></div>`).join('')}</div>`;
  m.body.onclick = async e => {
    const b = e.target.closest('[data-im]'); if (!b) return;
    b.disabled = true; b.textContent = 'Переношу…';
    try { const inst = await api.call('import:run', list[+b.dataset.im], { worlds: $('#imWorlds', m.root).checked }); b.textContent = 'Готово'; toast(`«${inst.name}» перенесена`); loadInstances(); }
    catch (err) { b.disabled = false; b.textContent = 'Перенести'; toast(err.message, true); }
  };
}

// ---------- Запись моментов ----------
const CLIP = { on: false, len: 60, recs: [], stream: null, timer: null };
async function clipsStart() {
  if (CLIP.stream) return;
  try {
    const src = await api.call('clips:source');
    if (!src) return;
    CLIP.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: src, maxFrameRate: 60, maxWidth: 1920, maxHeight: 1080 } } });
  } catch { CLIP.stream = null; return; }
  const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t));
  // два рекордера по очереди со сдвигом: всегда есть запись длиной от половины до полной длины
  const mk = () => {
    const r = { chunks: [], t: Date.now(), rec: new MediaRecorder(CLIP.stream, { mimeType: mime, videoBitsPerSecond: 8e6 }) };
    r.rec.ondataavailable = e => e.data.size && r.chunks.push(e.data);
    r.rec.start(1000);
    return r;
  };
  const half = CLIP.len * 500;
  CLIP.recs = [mk()];
  setTimeout(() => { if (CLIP.stream) CLIP.recs.push(mk()); }, half);
  CLIP.timer = setInterval(() => {
    // перезапускаем самый старый, чтобы файл не рос бесконечно
    const old = CLIP.recs.find(r => Date.now() - r.t >= CLIP.len * 1000);
    if (!old) return;
    try { old.rec.stop(); } catch {}
    CLIP.recs = CLIP.recs.filter(r => r !== old);
    CLIP.recs.push(mk());
  }, 1000);
}
function clipsStop() {
  clearInterval(CLIP.timer); CLIP.timer = null;
  CLIP.recs.forEach(r => { try { r.rec.stop(); } catch {} }); CLIP.recs = [];
  CLIP.stream?.getTracks().forEach(t => t.stop()); CLIP.stream = null;
}
async function clipsSave() {
  if (!CLIP.recs.length) return;
  const r = CLIP.recs.slice().sort((a, b) => a.t - b.t)[0];
  const done = new Promise(res => { r.rec.onstop = res; });
  r.rec.stop();
  CLIP.recs = CLIP.recs.filter(x => x !== r);
  if (CLIP.stream) { const mime = r.rec.mimeType; const n = { chunks: [], t: Date.now(), rec: new MediaRecorder(CLIP.stream, { mimeType: mime, videoBitsPerSecond: 8e6 }) }; n.rec.ondataavailable = e => e.data.size && n.chunks.push(e.data); n.rec.start(1000); CLIP.recs.push(n); }
  await done;
  const blob = new Blob(r.chunks, { type: 'video/webm' });
  const f = await api.call('clips:write', await blob.arrayBuffer(), 'webm');
  toast(`Момент сохранён (${Math.round((Date.now() - r.t) / 1000)} с)`);
  return f;
}
api.on('clips:state', st => { CLIP.on = st.on; CLIP.len = st.len || 60; st.on ? clipsStart() : clipsStop(); });
api.on('clips:save', () => clipsSave().catch(e => toast('Не удалось сохранить момент: ' + e.message, true)));

async function openClips() {
  const list = await api.call('clips:list').catch(() => []);
  const m = dialog({ title: 'Моменты', wide: list.length > 0, body: list.length ? `<div class="clip-grid">${list.map((c, n) => `<div class="clip"><video src="${esc(c.url)}" preload="metadata" muted></video><div class="clip-b"><span>${esc(c.name.replace(/\.\w+$/, ''))}</span><button class="btn sm" data-rv="${n}" title="Показать в папке"><i class="ic ic-folder"></i></button><button class="btn sm" data-dl="${n}" title="Удалить"><i class="ic ic-trash"></i></button></div></div>`).join('')}</div>`
    : `<div class="empty-mini">Здесь будут твои моменты. Включи «Запись моментов» в настройках и нажми ${esc(S.settings.clipKey || 'F8')} в игре, когда случится что-то крутое.</div>`,
    footer: `<button class="btn" data-open><i class="ic ic-folder"></i>Открыть папку</button><span class="grow"></span>` });
  $('[data-open]', m.root).onclick = () => api.call('clips:reveal', null);
  m.body.onclick = async e => {
    const v = e.target.closest('video'); if (v) { v.controls = true; v.muted = false; v.paused ? v.play() : v.pause(); return; }
    const rv = e.target.closest('[data-rv]'); if (rv) return api.call('clips:reveal', list[+rv.dataset.rv].path);
    const dl = e.target.closest('[data-dl]'); if (dl && await confirmBox('Удалить этот момент?')) { await api.call('clips:delete', list[+dl.dataset.dl].path); dl.closest('.clip').remove(); }
  };
}

// ---------- «Мой год в Minecraft» ----------
async function openYear() {
  const st = await api.call('stats:get').catch(() => null);
  const year = new Date().getFullYear();
  const sess = (st?.sessions || []).filter(x => new Date(x.start).getFullYear() === year);
  const total = sess.reduce((a, x) => a + (x.end - x.start), 0) || S.instances.reduce((a, i) => a + (i.playTime || 0), 0);
  const per = {};
  sess.forEach(x => { per[x.name] = (per[x.name] || 0) + (x.end - x.start); });
  const top = Object.entries(per).sort((a, b) => b[1] - a[1]).slice(0, 3);
  if (!top.length) S.instances.slice().sort((a, b) => (b.playTime || 0) - (a.playTime || 0)).slice(0, 3).forEach(i => i.playTime && top.push([i.name, i.playTime]));
  const days = new Set(sess.map(x => new Date(x.start).toDateString())).size;
  const byMonth = Array(12).fill(0); sess.forEach(x => { byMonth[new Date(x.start).getMonth()] += x.end - x.start; });
  const bestM = byMonth.indexOf(Math.max(...byMonth));
  const longest = sess.reduce((a, x) => Math.max(a, x.end - x.start), 0);
  const mods = S.instances.reduce((a, i) => a + modsCount(i), 0);
  const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];

  const W = 1080, H = 1350, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const css = getComputedStyle(document.body);
  const acc = css.getPropertyValue('--accent').trim() || '#2ea84a', bg = css.getPropertyValue('--bg').trim() || '#101113';
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  const gr = g.createRadialGradient(W * 0.85, 0, 50, W * 0.85, 0, 900); gr.addColorStop(0, acc + '66'); gr.addColorStop(1, 'transparent'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
  const gr2 = g.createRadialGradient(0, H, 50, 0, H, 800); gr2.addColorStop(0, acc + '33'); gr2.addColorStop(1, 'transparent'); g.fillStyle = gr2; g.fillRect(0, 0, W, H);
  const font = (w, sz) => `${w} ${sz}px Inter, "Segoe UI", sans-serif`;
  g.fillStyle = 'rgba(255,255,255,.6)'; g.font = font(600, 34); g.fillText('OneLauncher', 80, 120);
  g.fillStyle = '#fff'; g.font = font(800, 92); g.fillText('Мой год', 80, 250); g.fillText(`в Minecraft ${year}`, 80, 350);
  if (HEAD.url) { try { const im = new Image(); im.src = HEAD.url; await im.decode(); g.imageSmoothingEnabled = false; g.save(); g.beginPath(); g.roundRect(W - 230, 170, 150, 150, 28); g.clip(); g.drawImage(im, W - 230, 170, 150, 150); g.restore(); g.imageSmoothingEnabled = true; } catch {} }
  g.fillStyle = 'rgba(255,255,255,.7)'; g.font = font(500, 36); g.fillText(S.settings.username || 'Player', 80, 420);
  const hours = Math.round(total / 3600000);
  g.fillStyle = acc; g.font = font(800, 220); g.fillText(String(hours), 74, 660);
  const hw = g.measureText(String(hours)).width;
  g.fillStyle = '#fff'; g.font = font(700, 54); g.fillText(hours % 10 === 1 && hours % 100 !== 11 ? 'час' : hours % 10 >= 2 && hours % 10 <= 4 && (hours % 100 < 10 || hours % 100 >= 20) ? 'часа' : 'часов', 100 + hw, 590);
  g.fillStyle = 'rgba(255,255,255,.6)'; g.font = font(500, 34); g.fillText('в игре', 100 + hw, 640);
  const cards = [[days ? `${days}` : '—', 'дней в игре'], [longest ? fmtTime(longest) : '—', 'самая долгая игра'], [byMonth[bestM] ? MONTHS[bestM] : '—', 'самый игровой месяц'], [String(mods), 'модов во всех сборках']];
  cards.forEach(([v, l], n) => {
    const x = 80 + (n % 2) * 470, y = 720 + Math.floor(n / 2) * 170;
    g.fillStyle = 'rgba(255,255,255,.06)'; g.beginPath(); g.roundRect(x, y, 450, 150, 26); g.fill();
    g.fillStyle = '#fff'; g.font = font(750, 52); g.fillText(v, x + 32, y + 78);
    g.fillStyle = 'rgba(255,255,255,.55)'; g.font = font(500, 28); g.fillText(l, x + 32, y + 120);
  });
  g.fillStyle = '#fff'; g.font = font(700, 40); g.fillText('Любимые сборки', 80, 1110);
  top.forEach(([n, t], k) => {
    g.fillStyle = k ? 'rgba(255,255,255,.75)' : acc; g.font = font(650, 36);
    const name = n.length > 30 ? n.slice(0, 29) + '…' : n;
    g.fillText(`${k + 1}. ${name}`, 80, 1170 + k * 54);
    g.fillStyle = 'rgba(255,255,255,.5)'; g.font = font(500, 30); const tw = g.measureText(fmtTime(t)).width; g.fillText(fmtTime(t), W - 80 - tw, 1170 + k * 54);
  });
  if (!top.length) { g.fillStyle = 'rgba(255,255,255,.5)'; g.font = font(500, 32); g.fillText('Ещё впереди', 80, 1170); }

  const url = c.toDataURL('image/png');
  const m = dialog({ title: `Мой год в Minecraft ${year}`, body: `<img decoding="async" class="year-img" src="${url}" alt="">`, footer: `<span class="grow"></span><button class="btn" data-copy><i class="ic ic-copy"></i>Копировать</button><button class="btn ok" data-save><i class="ic ic-download"></i>Сохранить</button>` });
  $('[data-copy]', m.root).onclick = async () => { await api.call('clipboard:image', url).then(() => toast('Картинка скопирована: вставь её другу в чат')).catch(e => toast(e.message, true)); };
  $('[data-save]', m.root).onclick = async () => { const f = await api.call('file:saveImage', url, `Мой год в Minecraft ${year}.png`).catch(e => toast(e.message, true)); if (f) toast('Сохранено'); };
}
