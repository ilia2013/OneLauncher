// Точка входа: если скачано обновление, запускаем его, иначе встроенную версию
const { app } = require('electron');
const path = require('path');
const ofs = require('original-fs');

const UPD = path.join(app.getPath('appData'), '.onelauncher', 'updates');
const bundled = require('../../package.json').version;
const newer = (a, b) => {
  const p = v => String(v).replace(/^v/, '').split('.').map(n => parseInt(n, 10) || 0);
  const x = p(a), y = p(b);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};

let target = null;
try {
  const cur = JSON.parse(ofs.readFileSync(path.join(UPD, 'current.json'), 'utf8'));
  const asar = path.join(UPD, cur.file);
  const lock = path.join(UPD, 'starting.lock');
  if (ofs.existsSync(lock) && ofs.readFileSync(lock, 'utf8') === cur.version) {
    // прошлый запуск этой версии не дошёл до окна: откатываемся на встроенную
    ofs.rmSync(path.join(UPD, 'current.json'), { force: true });
    ofs.rmSync(lock, { force: true });
  } else if (newer(cur.version, bundled) && cur.electron === process.versions.electron && ofs.existsSync(asar)) {
    ofs.writeFileSync(lock, cur.version);
    target = { asar, version: cur.version };
  }
} catch { /* обновлений нет */ }

global.__OL = { version: target ? target.version : bundled, bundled, updatesDir: UPD };
if (target) require(path.join(target.asar, 'src', 'main', 'main.js'));
else require('./main.js');
