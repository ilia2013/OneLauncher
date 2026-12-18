// Помощник: собирает модпак по описанию своими словами (агент лаунчера, с ключом Claude умнее).
'use strict';
const AI = { plan: null, busy: false, live: null, found: 0, understood: '' };

Routes.ai = async () => {
  document.title = 'Помощник';
  $('#app').innerHTML = `<div class="pagewin" style="padding:8px 8px 0">
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
      <label>Версия:</label><span id="aiVer"></span><label>Загрузчик:</label><span id="aiLd"></span>
      <label>Модов около:</label><span id="aiN"></span><span style="flex:1"></span><span class="note" id="aiEng"></span><button class="btn" id="aiNew">Начать заново</button>
    </div>
    <div style="flex:1;min-height:0;display:flex" id="aiBody"></div>
    <div style="display:flex;gap:6px;margin-top:6px"><textarea class="le" id="aiIn" rows="2" style="flex:1;font:12px var(--font)" placeholder="Например: хочу летать на драконах и строить замки, без магии"></textarea><button class="btn def" id="aiGo" style="height:auto">Отправить</button></div>
    <div class="pc-buttons" style="padding:6px 0 8px"><span class="note">Enter — отправить, Shift+Enter — новая строка</span><span class="sp"></span><button class="btn" id="aiClose">Закрыть</button></div>
  </div>`;
  const log = el('<div class="ai-log" id="aiLog"></div>');
  const pack = el(`<div style="display:flex;flex-direction:column;gap:6px;min-width:0">
    <div class="gb" style="margin-top:8px"><div class="gb-t">Сборка</div>
      <div class="row"><label style="min-width:auto">Название:</label><input class="le" id="aiName" style="flex:1" disabled></div>
      <div class="note" id="aiInfo">Здесь появится список модов.</div>
    </div>
    <div id="aiModsBox" style="flex:1;min-height:0;display:flex"></div>
    <div style="display:flex;gap:6px;justify-content:flex-end"><button class="btn" id="aiCreate" disabled>Создать сборку</button><button class="btn def" id="aiPlay" disabled>Создать и играть</button></div>
  </div>`);
  $('#aiBody').appendChild(splitter(log, pack, { size: 380, key: 'ai' }));
  const mods = treeView({
    columns: [{ label: 'Мод', html: m => `<img class="row-ic" src="${esc(iconSrc(m.icon_url, m.title))}">${esc(m.title)}` }, { label: 'Зачем', value: m => m.reason || m.description || '' }],
    key: m => m.id, rows: [], sortable: false,
    onContext: (e, sel) => Menu.open([{ label: 'Убрать из сборки', disabled: !sel.length, click: () => { const ids = new Set(sel.map(s => s.id)); AI.plan.mods = AI.plan.mods.filter(m => !ids.has(m.id)); aiDraw(); } }], e.clientX, e.clientY),
    empty: '',
  });
  $('#aiModsBox').appendChild(mods);
  AI.mods = mods;
  const s = S.settings;
  $('#aiEng').textContent = s.claudeKey ? 'Claude · умный агент' : 'Встроенный подбор (ключ Claude — в Настройки → Сервисы)';
  const versions = [{ value: 'auto', label: 'Авто' }, { value: '1.21.1', label: '1.21.1' }, { value: '1.20.1', label: '1.20.1' }];
  try { const latest = (await call('mc:versions')).find(v => v.type === 'release'); if (latest && !versions.some(v => v.value === latest.id)) versions.push({ value: latest.id, label: latest.id }); } catch {}
  const ver = combo(versions, 'auto', null, { width: 90 }); $('#aiVer').replaceWith(ver);
  const ld = combo([{ value: 'auto', label: 'Авто' }, { value: 'fabric', label: 'Fabric' }, { value: 'neoforge', label: 'NeoForge' }, { value: 'forge', label: 'Forge' }, { value: 'quilt', label: 'Quilt' }], 'auto', null, { width: 100 }); $('#aiLd').replaceWith(ld);
  const n = spin(+localStorage.aiTarget || 35, { min: 5, max: 200, step: 5, width: 70 }, v => { localStorage.aiTarget = v; }); $('#aiN').replaceWith(n);
  AI.opts = () => ({ gameVersion: ver.value, loader: ld.value, target: n.value });
  $('#aiClose').onclick = () => call('win:close');
  $('#aiNew').onclick = () => { if (!AI.busy) aiGreet(); };
  $('#aiGo').onclick = aiSend;
  $('#aiIn').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); aiSend(); } };
  $('#aiName').oninput = e => { if (AI.plan) AI.plan.name = e.target.value; };
  $('#aiCreate').onclick = () => aiCreate(false);
  $('#aiPlay').onclick = () => aiCreate(true);
  api.on('agent:step', aiOnStep);
  aiGreet();
};
function aiMsg(who, html) {
  const box = $('#aiLog');
  const m = el(`<div class="am ${who}"><div class="who">${who === 'bot' ? 'Помощник' : 'Ты'}</div><div class="body">${html}</div></div>`);
  box.appendChild(m); box.scrollTop = box.scrollHeight;
  return $('.body', m);
}
function aiGreet() {
  $('#aiLog').innerHTML = '';
  AI.plan = null; aiDraw();
  aiMsg('bot', 'Привет! Я соберу тебе модпак. Напиши своими словами, во что хочешь играть, например: «хочу летать на драконах и строить замки, без магии». Потом можно попросить добавить или убрать что-то.');
}
function aiDraw() {
  const p = AI.plan;
  $('#aiName').disabled = !p; $('#aiName').value = p ? p.name : '';
  $('#aiCreate').disabled = $('#aiPlay').disabled = !p || !p.mods.length;
  $('#aiInfo').textContent = p ? `Minecraft ${p.gameVersion} · ${LOADER_NAME[p.loader]} · ${p.mods.length} модов${p.missing?.length ? ` · нет версии: ${p.missing.slice(0, 6).join(', ')}` : ''}` : 'Здесь появится список модов.';
  AI.mods.setRows(p ? p.mods : []);
}
function aiOnStep(st) {
  if (!AI.busy || !AI.live) return;
  if (st.kind === 'found') { AI.found++; const f = $('.found-n', AI.live); if (f) f.textContent = AI.found; return; }
  if (/^Понял так/.test(st.text || '')) AI.understood = st.text;
  $('.steps', AI.live).insertAdjacentHTML('beforeend', `<li>${esc(st.text)}</li>`);
  $('#aiLog').scrollTop = $('#aiLog').scrollHeight;
}
async function aiSend() {
  const ta = $('#aiIn'); const text = ta.value.trim();
  if (!text || AI.busy) return;
  ta.value = '';
  aiMsg('user', esc(text));
  AI.busy = true; AI.found = 0; AI.understood = '';
  $('#aiGo').disabled = true;
  AI.live = aiMsg('bot', '<div class="qprog busy" style="width:160px"><i></i></div><ul class="steps"></ul><div class="note">Найдено модов: <b class="found-n">0</b></div>');
  const before = AI.plan;
  try {
    const o = AI.opts();
    const opts = before ? { gameVersion: before.gameVersion, loader: before.loader, target: o.target } : o;
    const plan = await call('agent:plan', text, opts, before ? { name: before.name, summary: before.summary, prompt: before.prompt, gameVersion: before.gameVersion, loader: before.loader, mods: before.mods } : null);
    AI.plan = plan;
    $('.qprog', AI.live)?.remove();
    let reply;
    if (before) {
      const had = new Set(before.mods.map(m => m.slug)), now = new Set(plan.mods.map(m => m.slug));
      const added = plan.mods.filter(m => !had.has(m.slug)).map(m => m.title), removed = before.mods.filter(m => !now.has(m.slug)).map(m => m.title);
      reply = added.length || removed.length ? `${added.length ? `<b>Добавил ${added.length}:</b> ${esc(added.slice(0, 8).join(', '))}${added.length > 8 ? '…' : ''}<br>` : ''}${removed.length ? `<b>Убрал ${removed.length}:</b> ${esc(removed.join(', '))}<br>` : ''}Теперь в сборке ${plan.mods.length} модов.` : 'Не понял, что поменять. Напиши, например, «добавь мини-карту» или «убери хоррор».';
    } else reply = `<b>«${esc(plan.name)}»: ${plan.mods.length} модов.</b> ${esc(plan.summary || '')} Справа список: лишнее убери правой кнопкой, а если нужно что-то ещё, просто напиши.${(plan.notes || []).map(x => `<div class="note">${esc(x)}</div>`).join('')}`;
    aiMsg('bot', (AI.understood && !before ? `<div class="note">${esc(AI.understood)}</div>` : '') + reply);
    aiDraw();
  } catch (e) {
    $('.qprog', AI.live)?.remove();
    aiMsg('bot', `<span class="err">Не получилось: ${esc(e.message)}</span>`);
  }
  AI.busy = false; AI.live = null; $('#aiGo').disabled = false;
}
async function aiCreate(play) {
  const p = AI.plan; if (!p || !p.mods.length) return;
  $('#aiCreate').disabled = $('#aiPlay').disabled = true;
  aiMsg('bot', 'Создаю сборку и качаю моды…');
  try {
    const r = await call('agent:create', { gameVersion: p.gameVersion, loader: p.loader, name: p.name, mods: p.mods.map(m => ({ id: m.id, title: m.title, versionId: m.versionId })) }, { name: (p.name || '').trim() || 'Новая сборка' });
    aiMsg('bot', `Готово: «${esc(r.inst.name)}» в списке сборок.${r.failed.length ? ` Не удалось поставить: ${esc(r.failed.join(', '))}.` : ''}`);
    if (play && await ensureAccount(r.inst)) call('inst:launch', r.inst.id, null).catch(e => ui.error('Запуск', e.message));
    call('win:open', 'inst', `${r.inst.id}/mods`);
  } catch (e) { ui.error('Помощник', e.message); }
  $('#aiCreate').disabled = $('#aiPlay').disabled = false;
}
