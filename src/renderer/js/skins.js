// Управление скинами (SkinManageDialog в Prism): слева мои скины, справа 3D-просмотр и настройки.
'use strict';
const SK = { viewer: null, data: null, acc: null };
function loadSkinview() {
  if (window.skinview3d) return Promise.resolve();
  return new Promise(res => { const sc = document.createElement('script'); sc.src = 'vendor/skinview3d.bundle.js'; sc.onload = res; sc.onerror = res; document.head.appendChild(sc); });
}
// плоская картинка «спереди» для списка
function skinFront(dataUrl) {
  return new Promise(res => {
    const im = new Image();
    im.onload = () => {
      const c = document.createElement('canvas'); c.width = 16; c.height = 32;
      const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
      const old = im.height === 32, d = (sx, sy, w, h, dx, dy) => g.drawImage(im, sx, sy, w, h, dx, dy, w, h);
      d(8, 8, 8, 8, 4, 0); d(40, 8, 8, 8, 4, 0); d(20, 20, 8, 12, 4, 8); d(44, 20, 4, 12, 0, 8); d(4, 20, 4, 12, 4, 20);
      if (old) { g.save(); g.scale(-1, 1); g.drawImage(im, 44, 20, 4, 12, -16, 8, 4, 12); g.drawImage(im, 4, 20, 4, 12, -12, 20, 4, 12); g.restore(); }
      else { d(36, 52, 4, 12, 12, 8); d(20, 52, 4, 12, 8, 20); }
      res(c.toDataURL());
    };
    im.onerror = () => res('');
    im.src = dataUrl;
  });
}

Routes.skins = async () => {
  document.title = 'Управление скинами';
  const accs = await call('accounts:list').catch(() => []);
  SK.acc = accs.find(a => a.default) || null;
  $('#app').innerHTML = `<div class="pagewin" style="padding:8px">
    <div class="note" id="skAcc" style="margin-bottom:6px"></div>
    <div style="flex:1;min-height:0;display:flex;gap:8px">
      <div id="skList" style="width:200px;display:flex"></div>
      <div class="skin-prev" id="skPrev"><canvas id="skCanvas"></canvas></div>
      <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:6px">
        <div class="gb" style="margin-top:8px"><div class="gb-t">Скин</div>
          <div class="row"><label style="min-width:80px">Модель:</label><label class="chk"><input type="radio" name="skm" value="classic"> Обычная</label><label class="chk"><input type="radio" name="skm" value="slim"> Тонкие руки</label></div>
          <div class="row"><label class="chk"><input type="checkbox" id="skIn"> Показывать в игре</label></div>
        </div>
        <div class="gb"><div class="gb-t">Добавить</div>
          <div class="row"><button class="btn" id="skFile">Файл PNG…</button><button class="btn" id="skDefault">Стандартный</button></div>
          <div class="row"><input class="le" id="skNick" style="flex:1" placeholder="Ник игрока" spellcheck="false"><button class="btn" id="skNickB">Взять по нику</button></div>
          <div class="row"><button class="btn" data-web="blockbench">Редактор Blockbench</button><button class="btn" data-web="skinmc">SkinMC</button><button class="btn" data-web="gallery">Каталог скинов</button></div>
          <div class="note">Скачай скин в PNG на сайте, и он сам появится здесь.</div>
        </div>
        <div class="gb" id="skEly" hidden><div class="gb-t">Ely.by</div>
          <div class="note">Скин аккаунта Ely.by меняется на сайте ely.by: там его видят все игроки на серверах с Ely.by.</div>
          <div class="row"><button class="btn def" id="skElyB">Сменить скин на ely.by</button></div>
        </div>
      </div>
    </div>
    <div class="pc-buttons" style="padding:8px 0 0"><button class="btn" id="skDel">Удалить из списка</button><span class="sp"></span><button class="btn def" id="skClose">Закрыть</button></div>
  </div>`;
  $('#skAcc').textContent = SK.acc ? (SK.acc.type === 'elyby' ? `Аккаунт ${SK.acc.name} (Ely.by): в игре будет скин с ely.by. Скины ниже — для офлайн-аккаунтов.` : `Аккаунт ${SK.acc.name} (офлайн): скин подставляет лаунчер, его видят друзья из списка друзей.`) : 'Аккаунт не выбран.';
  $('#skEly').hidden = SK.acc?.type !== 'elyby';
  const list = listView({ items: [], iconSize: 32, onSelect: async it => { if (it?.id && it.id !== 'cur') skApply(await call('skin:use', it.id)); } });
  list.style.flex = '1';
  $('#skList').appendChild(list);
  SK.list = list;
  $('#skClose').onclick = () => call('win:close');
  $('#skElyB').onclick = () => call('accounts:elySkin');
  $('#skFile').onclick = async () => skApply(await safe(() => call('skin:pick')));
  $('#skDefault').onclick = async () => skApply(await safe(() => call('skin:clear')));
  $('#skNickB').onclick = async () => { const n = $('#skNick').value.trim(); if (n) skApply(await safe(() => call('skin:nick', n))); };
  $('#skNick').onkeydown = e => { if (e.key === 'Enter') $('#skNickB').click(); };
  $$('[data-web]').forEach(b => b.onclick = () => call('skin:web', b.dataset.web));
  $$('input[name=skm]').forEach(r => r.onchange = async () => skApply(await call('skin:meta', { model: r.value })));
  $('#skIn').onchange = async e => skApply(await call('skin:meta', { inGame: e.target.checked }));
  $('#skDel').onclick = async () => { const it = list.current(); if (it && it.id !== 'cur') { await call('skin:forget', it.id); skRender(); } };
  api.on('skin:imported', () => skRender());
  api.on('skin:webError', msg => ui.error('Скин', msg));
  document.addEventListener('dragover', e => e.preventDefault());
  document.addEventListener('drop', async e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) skApply(await safe(() => call('skin:file', api.filePath(f)))); });
  await loadSkinview();
  skRender();
};
function skApply(d) { if (d === undefined) return; Heads.clear(); skRender(); }
async function skRender() {
  SK.data = await call('skin:get').catch(() => null);
  const d = SK.data;
  $$('input[name=skm]').forEach(r => { r.checked = r.value === (d?.model === 'slim' ? 'slim' : 'classic'); r.disabled = !d; });
  $('#skIn').checked = d?.inGame !== false; $('#skIn').disabled = !d;
  const hist = await call('skin:history').catch(() => []);
  const items = await Promise.all(hist.map(async h => ({ id: h.id, label: h.source || 'Свой файл', icon: await skinFront(h.dataUrl) })));
  SK.list.setItems(items);
  const cur = hist.find(h => d && h.dataUrl === d.dataUrl);
  if (cur) SK.list.select(cur.id);
  $$('.ql-img', SK.list).forEach(i => { i.style.imageRendering = 'pixelated'; i.style.width = '16px'; i.style.height = '32px'; });
  const canvas = $('#skCanvas'), stage = $('#skPrev');
  const model = d?.model === 'slim' ? 'slim' : 'default';
  if (!window.skinview3d) return;
  if (!SK.viewer) {
    try {
      SK.viewer = new skinview3d.SkinViewer({ canvas, width: stage.clientWidth, height: stage.clientHeight, skin: d?.dataUrl || undefined, model, pixelRatio: Math.min(2, devicePixelRatio || 1) });
      SK.viewer.fov = 45; SK.viewer.zoom = 0.8; SK.viewer.autoRotate = true; SK.viewer.autoRotateSpeed = 0.5;
      SK.viewer.controls.enablePan = false;
      SK.viewer.animation = new skinview3d.IdleAnimation();
      new ResizeObserver(() => SK.viewer && SK.viewer.setSize(stage.clientWidth, stage.clientHeight)).observe(stage);
    } catch (e) { stage.textContent = '3D-просмотр недоступен: ' + e.message; }
  } else if (d?.dataUrl) SK.viewer.loadSkin(d.dataUrl, { model });
  else SK.viewer.resetSkin?.();
}
