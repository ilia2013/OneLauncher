// Окна как в Prism Launcher: главное окно, окно сборки, настройки и диалоги открываются отдельными окнами.
// Все окна грузят один и тот же index.html, а что показать, решает адрес после # (маршрут).
const { BrowserWindow, nativeTheme } = require('electron');
const path = require('path');

const PRELOAD = path.join(__dirname, 'preload.js');
const PAGE = path.join(__dirname, '..', 'renderer', 'index.html');
const ICON = path.join(__dirname, '..', '..', 'build', 'icon.png');

const byKey = new Map();      // ключ окна -> BrowserWindow (одно окно сборки на сборку, одни настройки)
const results = new Map();    // id окна-диалога -> { resolve, value }
let mainWin = null;

const bg = () => (nativeTheme.shouldUseDarkColors ? '#313131' : '#ffffff');

function create({ route, key, parent, modal = false, width = 800, height = 600, minWidth = 300, minHeight = 160, title = 'OneLauncher', resizable = true, show = false, bounds }) {
  if (key && byKey.has(key)) {
    const w = byKey.get(key);
    if (!w.isDestroyed()) {
      if (route) w.webContents.send('win:route', route);
      if (w.isMinimized()) w.restore();
      w.show(); w.focus();
      return w;
    }
    byKey.delete(key);
  }
  const w = new BrowserWindow({
    width, height, minWidth, minHeight, title, resizable, show, modal, parent: parent || undefined,
    ...(bounds || {}),
    useContentSize: true, backgroundColor: bg(), icon: ICON, autoHideMenuBar: true,
    minimizable: !modal, maximizable: resizable && !modal, fullscreenable: false,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, backgroundThrottling: true },
  });
  w.setMenu(null);
  w.loadFile(PAGE, { hash: route });
  if (!show) w.once('ready-to-show', () => w.show());
  if (key) { byKey.set(key, w); w.on('closed', () => { if (byKey.get(key) === w) byKey.delete(key); }); }
  w.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i'))) w.webContents.toggleDevTools();
  });
  w.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) require('electron').shell.openExternal(url); return { action: 'deny' }; });
  return w;
}

// Диалог: модальное окно поверх родителя, ждём ответ (или null, если закрыли крестиком)
function dialog(parent, spec) {
  return new Promise(resolve => {
    const w = create({
      route: 'dialog', parent, modal: true, width: spec.width || 400, height: spec.height || 160, minWidth: 260, minHeight: 100,
      title: spec.title || 'OneLauncher', resizable: !!spec.resizable,
    });
    results.set(w.id, { resolve, value: null, spec });
    w.on('closed', () => { const r = results.get(w.id); results.delete(w.id); r && r.resolve(r.value); });
  });
}
const specOf = wc => { const w = BrowserWindow.fromWebContents(wc); return w ? results.get(w.id)?.spec || null : null; };
function setResult(wc, value) {
  const w = BrowserWindow.fromWebContents(wc);
  if (!w) return;
  const r = results.get(w.id);
  if (r) r.value = value;
  w.close();
}

// Подогнать окно под содержимое (диалоги меряют себя после отрисовки)
function fit(wc, width, height) {
  const w = BrowserWindow.fromWebContents(wc);
  if (!w || w.isDestroyed()) return;
  const [cw, ch] = w.getContentSize();
  w.setContentSize(Math.max(200, Math.round(width || cw)), Math.max(80, Math.round(height || ch)));
  if (w.getParentWindow()) w.center();
}

// Сообщение во все окна (статус игры, обновления, друзья и т.д.)
function broadcast(ch, payload) {
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(ch, payload);
}
const focused = () => BrowserWindow.getFocusedWindow() || mainWin;
const setMain = w => { mainWin = w; };
const getMain = () => mainWin;
const fromSender = wc => BrowserWindow.fromWebContents(wc);

module.exports = { create, dialog, specOf, setResult, fit, broadcast, focused, setMain, getMain, fromSender, byKey };
