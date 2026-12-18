// Друзья и игра вдвоём: окно «Друзья» (список, переписка, код друга) и подсказки в главном окне.
'use strict';
const FR = { code: '', friends: [], connected: false, chatWith: null, host: {} };
const FR_ST = { online: 'В сети', playing: 'Играет', hosting: 'Открыл мир', offline: 'Не в сети' };
const ADDR_RE = /^[a-z0-9.-]+\.[a-z]{2,}(:\d{1,5})?$|^\d{1,3}(\.\d{1,3}){3}(:\d{1,5})?$/i;
const agoFine = t => { const m = Math.round((Date.now() - t) / 60000); return m < 2 ? 'только что' : m < 60 ? `${m} мин назад` : m < 1440 ? `${Math.round(m / 60)} ч назад` : new Date(t).toLocaleDateString('ru-RU'); };
function frStatus(f) {
  if (f.st === 'hosting') return `Открыл мир «${f.pack?.n || ''}» · ${f.pack?.v || ''} ${LOADER_NAME[f.pack?.l] || ''}`;
  if (f.st === 'playing') return `Играет в «${f.pack?.n || ''}» · ${f.pack?.v || ''} ${LOADER_NAME[f.pack?.l] || ''}`;
  if (f.st === 'online') return 'В сети';
  return f.seen ? `Был в сети ${agoFine(f.seen)}` : 'Ещё не заходил';
}
async function inviteText(code, name) {
  const url = await call('share:launcherUrl');
  return code
    ? `Давай играть вместе!\n1) Скачай лаунчер OneLauncher: ${url}\n2) Скопируй код ниже и открой лаунчер, он сам предложит поставить мою сборку «${name}».\n\n${code}`
    : `Давай играть в Minecraft вместе!\n1) Скачай лаунчер OneLauncher: ${url}\n2) Скопируй это сообщение и открой лаунчер, он сам добавит меня в друзья.\n\n${FR.code}`;
}

// Зайти к другу: ищем такую же сборку, если нет — ставим по его коду
async function joinFriend(f) {
  if (!f.addr) return ui.error('Друзья', 'Друг сейчас не открыл мир.');
  const p = f.pack || {};
  const insts = await call('inst:list');
  const same = insts.filter(i => i.mcVersion === p.v && i.loader === p.l);
  const exact = same.find(i => i.name === p.n) || (same.length === 1 ? same[0] : null);
  let target = exact;
  if (!target && f.code) {
    if (!(await ui.confirm('Сборка друга', `У тебя нет сборки «${p.n}». Поставить такую же, как у ${f.nick || 'друга'}, и сразу зайти?`, { yes: 'Поставить и зайти', no: 'Отмена' }))) return;
    target = await safe(() => call('share:import', f.code, { name: p.n, group: 'От друзей' }), 'Сборка друга');
    if (!target) return;
  }
  if (!target) {
    const r = await ui.form({ title: 'Зайти к другу', width: 420, fields: [{ id: 'i', label: 'Сборка:', type: 'combo', options: insts.map(i => ({ value: i.id, label: `${i.name} · ${i.mcVersion} ${LOADER_NAME[i.loader]}` })), value: insts[0]?.id }], ok: 'Зайти' });
    if (!r) return;
    target = insts.find(i => i.id === r.i);
  }
  if (target.running) return ui.error('Друзья', 'Эта сборка уже запущена. Закрой игру и попробуй снова.');
  if (!(await ensureAccount(target))) return;
  await safe(() => call('inst:launch', target.id, { join: f.addr }));
}

// Подготовить сборку для игры через интернет (e4mc и LAN без лицензии)
async function prepareHost(i) {
  if (i.loader === 'vanilla') {
    if (!(await ui.confirm('Играть с другом', `В «${i.name}» нет загрузчика модов, а для игры через интернет нужен маленький мод. Переключить сборку на Fabric? Миры останутся.`, { yes: 'Переключить на Fabric', no: 'Отмена' }))) return null;
    await call('inst:update', i.id, { loader: 'fabric', loaderVersion: null });
  }
  const r = await safe(() => call('friend:setup', i.id), 'Играть с другом');
  if (!r) return null;
  if (!r.ready) { ui.error('Играть с другом', `Для Minecraft ${i.mcVersion} на ${LOADER_NAME[i.loader]} нет мода e4mc. Выбери другую версию игры.`); return null; }
  if (r.unavailable?.length) ui.info('Играть с другом', `Не нашёл под эту версию: ${r.unavailable.join(', ')}. Друг сможет зайти, только если у него лицензия.`);
  return r;
}

Routes.friends = async () => {
  document.title = 'Друзья';
  $('#app').innerHTML = `<div class="pagewin" style="padding:8px 8px 0">
    <div style="display:flex;gap:8px">
      <div class="gb" style="flex:1;margin-top:8px"><div class="gb-t">Твой код друга <span class="note" id="frConn" style="font-weight:400"></span></div>
        <div class="row"><input class="le" id="frCode" readonly style="flex:1;font-family:Consolas,monospace"></div>
        <div class="row"><button class="btn def" id="frInv">Скопировать приглашение</button><button class="btn" id="frCopy">Только код</button></div>
      </div>
      <div class="gb" style="flex:1;margin-top:8px"><div class="gb-t">Добавить друга</div>
        <div class="row"><input class="le" id="frAdd" style="flex:1" placeholder="OLF1:…" spellcheck="false"><button class="btn" id="frAddB">Добавить</button></div>
        <div class="note">Вставь код, который прислал друг.</div>
      </div>
    </div>
    <div style="flex:1;min-height:0;display:flex;margin-top:8px" id="frBody"></div>
    <div class="pc-buttons" style="padding:6px 0 8px"><button class="btn" id="frPlay">Играть с другом…</button><span class="sp"></span><button class="btn" id="frClose">Закрыть</button></div>
  </div>`;
  const list = listView({ cls: 'fr-list', items: [], onSelect: it => openChat(it.id), onContext: (e, it) => it && Menu.open(friendMenu(FR.friends.find(f => f.id === it.id)), e.clientX, e.clientY) });
  const right = el(`<div style="display:flex;flex-direction:column;gap:6px;min-width:0">
      <div style="display:flex;align-items:center;gap:6px"><b id="chName" style="flex:1">Выбери друга слева</b><span id="chActs"></span></div>
      <div class="chat" id="chMsgs"></div>
      <div style="display:flex;gap:6px"><input class="le" id="chIn" style="flex:1" maxlength="1000" placeholder="Сообщение…" disabled><button class="btn" id="chSend" disabled>Отправить</button></div>
    </div>`);
  $('#frBody').appendChild(splitter(list, right, { size: 260, key: 'friends' }));
  FR.list = list;
  $('#frClose').onclick = () => call('win:close');
  $('#frCopy').onclick = () => call('clipboard:write', FR.code);
  $('#frInv').onclick = async () => { await call('clipboard:write', await inviteText()); ui.info('Приглашение', 'Приглашение скопировано. Вставь его другу в Telegram или Discord.'); };
  const add = async () => { const inp = $('#frAdd'); try { onFriends(await call('friends:add', inp.value.trim())); inp.value = ''; } catch (e) { ui.error('Добавить друга', e.message); } };
  $('#frAddB').onclick = add;
  $('#frAdd').onkeydown = e => { if (e.key === 'Enter') add(); };
  $('#frPlay').onclick = playWithFriend;
  const sendIt = async () => {
    const inp = $('#chIn'); const t = inp.value.trim(); if (!t || !FR.chatWith) return;
    inp.value = '';
    try { drawMsgs(await call('friends:send', FR.chatWith, t)); } catch (e) { ui.error('Сообщение', e.message); inp.value = t; }
  };
  $('#chSend').onclick = sendIt;
  $('#chIn').onkeydown = e => { if (e.key === 'Enter') sendIt(); };
  api.on('friends:update', onFriends);
  api.on('friends:event', ev => { if (ev.type === 'msg' && ev.id === FR.chatWith) call('friends:chat', ev.id).then(drawMsgs); });
  onFriends(await call('friends:get').catch(() => ({})));
};
function friendMenu(f) {
  if (!f) return [];
  return [
    { label: 'Написать', click: () => FR.list.select(f.id) },
    { label: 'Зайти в его мир', disabled: f.st !== 'hosting', click: () => joinFriend(f) },
    { label: 'Позвать в мой мир', disabled: f.st === 'offline', click: () => call('friends:invite', f.id).then(() => ui.info('Друзья', `${f.nick} получил приглашение.`)).catch(e => ui.error('Друзья', e.message)) },
    { label: 'Поставить его сборку', disabled: !f.code, click: () => call('share:import', f.code, { name: f.pack?.n, group: 'От друзей' }).then(() => ui.info('Сборка друга', 'Сборка установлена.')).catch(e => ui.error('Сборка друга', e.message)) },
    { sep: true },
    { label: 'Удалить из друзей', click: async () => { if (await ui.confirm('Удалить друга?', `Удалить ${f.nick} из друзей?`, { yes: 'Удалить', no: 'Отмена' })) onFriends(await call('friends:remove', f.id)); } },
  ];
}
function onFriends(snap) {
  Object.assign(FR, snap || {});
  if (!FR.list) return;
  $('#frCode').value = FR.code || '…';
  $('#frConn').textContent = FR.connected ? '· подключено' : '· подключение…';
  const order = { hosting: 0, playing: 1, online: 2, offline: 3 };
  const fl = [...(FR.friends || [])].sort((a, b) => (order[a.st] ?? 4) - (order[b.st] ?? 4) || (b.seen || 0) - (a.seen || 0));
  FR.list.setItems(fl.map(f => ({ id: f.id, html: `<div class="fr-row"><span class="fr-dot ${f.st}"></span><img src="${monogram(f.nick, false)}"><div style="min-width:0"><div class="fr-n">${esc(f.nick)}${f.unread ? ` (${f.unread})` : ''}</div><div class="fr-s">${esc(frStatus(f))}</div></div></div>`, dim: f.st === 'offline' })));
  if (!fl.length) FR.list.innerHTML = '<div class="qview-empty">Пока никого.\nОтправь другу приглашение.</div>';
  if (FR.chatWith) { FR.list.select(FR.chatWith); drawHead(); }
}
async function openChat(id) {
  FR.chatWith = id;
  $('#chIn').disabled = false; $('#chSend').disabled = false;
  drawHead();
  drawMsgs(await call('friends:chat', id).catch(() => []));
  $('#chIn').focus();
}
function drawHead() {
  const f = FR.friends.find(x => x.id === FR.chatWith); if (!f) return;
  $('#chName').textContent = `${f.nick} — ${frStatus(f)}`;
  const acts = $('#chActs'); acts.innerHTML = '';
  if (f.st === 'hosting') { const b = el('<button class="btn def">Зайти</button>'); b.onclick = () => joinFriend(f); acts.appendChild(b); }
  const m = el('<button class="btn has-menu">Ещё</button>'); m.onclick = () => Menu.under(m, friendMenu(f)); acts.appendChild(m);
}
function drawMsgs(list) {
  const box = $('#chMsgs'); if (!box) return;
  const f = FR.friends.find(x => x.id === FR.chatWith);
  box.innerHTML = list.length ? list.map(m => `<div class="cm${m.me ? ' me' : ''}"><span class="tm">${new Date(m.t).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span><b>${esc(m.me ? 'Я' : f?.nick || 'Друг')}:</b> ${esc(m.text)}</div>`).join('') : '<div class="note">Напиши первым: «го играть?»</div>';
  box.scrollTop = box.scrollHeight;
}

// Играть с другом: открыть свой мир или зайти по адресу
async function playWithFriend() {
  const insts = await call('inst:list');
  if (!insts.length) return ui.error('Играть с другом', 'Сначала создай сборку.');
  const r = await ui.form({
    title: 'Играть с другом', width: 480,
    fields: [
      { id: 'mode', label: 'Что делаем:', type: 'combo', options: [{ value: 'host', label: 'Я создаю мир, друг заходит ко мне' }, { value: 'join', label: 'Захожу к другу по адресу' }], value: 'host' },
      { id: 'inst', label: 'Сборка:', type: 'combo', options: insts.map(i => ({ value: i.id, label: `${i.name} · ${i.mcVersion} ${LOADER_NAME[i.loader]}` })), value: insts[0].id },
      { id: 'addr', label: 'Адрес друга:', placeholder: 'например, cool-name.eu.e4mc.link (только для «Захожу к другу»)' },
      { type: 'note', label: 'Чтобы открыть мир: зайди в него, Esc → «Открыть для сети», «Онлайн-режим: Выключен». Лаунчер сам поймает адрес и предложит скопировать приглашение.' },
    ], ok: 'Играть',
  });
  if (!r) return;
  const i = insts.find(x => x.id === r.inst);
  if (i.running) return ui.error('Играть с другом', 'Эта сборка уже запущена.');
  if (!(await ensureAccount(i))) return;
  if (r.mode === 'join') {
    const addr = r.addr.trim().replace(/^.*?:\/\//, '').replace(/\/.*$/, '');
    if (!ADDR_RE.test(addr)) return ui.error('Играть с другом', 'Вставь адрес, который прислал друг.');
    return safe(() => call('inst:launch', i.id, { join: addr }));
  }
  if (await prepareHost(i)) safe(() => call('inst:launch', i.id, null));
}

// ===== Подсказки в главном окне: друг открыл мир, позвал, прислал код =====
if (!location.hash || location.hash === '#main') {
  api.on('friends:update', s => Object.assign(FR, s || {}));
  api.on('friends:event', async ev => {
    if (ev.type === 'added-me') ui.info('Друзья', `${ev.nick} добавил тебя в друзья.`);
    if (ev.type === 'msg' && typeof setStatus === 'function') setStatus(`Сообщение от ${ev.nick}: ${String(ev.text).slice(0, 100)}`);
    if (ev.type === 'hosting' || ev.type === 'invite') {
      const what = ev.type === 'invite' ? 'зовёт тебя в свой мир' : 'открыл мир';
      const r = await ui.message({ title: 'Друзья', icon: 'information', text: `${ev.nick} ${what} «${ev.pack?.n || ''}» (${ev.pack?.v || ''} ${LOADER_NAME[ev.pack?.l] || ''}).`, buttons: [{ id: 'join', label: 'Зайти', def: true }, { id: 'no', label: 'Позже' }] });
      if (r === 'join') joinFriend(ev);
    }
  });
  api.on('launch:event', async ({ id, kind, data }) => {
    if (kind !== 'host') return;
    if (!data) { delete FR.host[id]; return; }
    FR.host[id] = data;
    const inst = (typeof instById === 'function' && instById(id)) || { name: id };
    const r = await ui.message({ title: 'Мир открыт для друга', icon: 'information', text: `Мир «${inst.name}» открыт для друга.\n\nАдрес: ${data}\n\nОтправь приглашение: друг вставит его в лаунчер или в игре «Сетевая игра» → «Прямое подключение».`, buttons: [{ id: 'inv', label: 'Скопировать приглашение', def: true }, { id: 'addr', label: 'Только адрес' }, { id: 'no', label: 'Закрыть' }] });
    if (r === 'addr') call('clipboard:write', data);
    if (r === 'inv') {
      let code = ''; try { code = (await call('share:code', id)).code; } catch {}
      const url = await call('share:launcherUrl');
      call('clipboard:write', `Заходи ко мне в Minecraft!\nАдрес: ${data}\n\nУ кого есть OneLauncher: скопируй это сообщение и открой лаунчер, он сам предложит зайти.${code ? `\nЕсли у тебя нет моей сборки «${inst.name}», сначала поставь её по коду:\n${code}` : ''}\n\nСкачать лаунчер: ${url}`);
    }
  });
  let lastClip = '';
  window.addEventListener('focus', async () => {
    try {
      const t = await call('clipboard:read');
      const seen = k => { if (k === lastClip || localStorage.clipSeen === k) return true; lastClip = k; localStorage.clipSeen = k; return false; };
      const addr = t && t.trim().match(/^[a-z0-9-]+(\.[a-z0-9-]+)*\.e4mc\.link$/i);
      if (addr && !Object.values(FR.host).includes(addr[0]) && !seen(addr[0])) {
        if (await ui.confirm('Адрес мира', `Друг прислал адрес мира ${addr[0]}. Зайти?`, { yes: 'Зайти', no: 'Не сейчас' })) joinFriend({ addr: addr[0], pack: {} });
        return;
      }
      const fc = t && t.match(/OLF1:[a-z2-7]{20,40}\.[A-Za-z0-9_-]{43}/);
      if (fc && fc[0] !== FR.code && !seen(fc[0])) {
        if (await ui.confirm('Код друга', 'В буфере обмена код друга. Добавить его в друзья?', { yes: 'Добавить', no: 'Не сейчас' })) call('friends:add', fc[0]).catch(e => ui.error('Друзья', e.message));
        return;
      }
      const m = t && t.match(/OL1:[A-Za-z0-9_-]{8,}/);
      if (m && !seen(m[0])) {
        const d = await call('share:parse', m[0]);
        if (await ui.confirm('Сборка от друга', `Друг прислал сборку «${d.name}» (${d.mcVersion}, ${d.versions.length} модов). Поставить?`, { yes: 'Поставить', no: 'Не сейчас' })) {
          setStatus(`Ставлю «${d.name}»…`);
          await safe(() => call('share:import', m[0], { name: d.name, group: 'От друзей' }));
          clearStatus(); loadInstances().then(renderView);
        }
      }
    } catch { /* в буфере не код */ }
  });
}
