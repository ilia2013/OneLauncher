// Автоматическая установка Java из официальных сборок Mojang
const fs = require('fs');
const path = require('path');
const os = require('os');
const { getJSON, download, pool } = require('./net');

const ALL_URL = 'https://launchermeta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json';

function platformKey() {
  const a = os.arch();
  if (process.platform === 'win32') return a === 'arm64' ? 'windows-arm64' : a === 'ia32' ? 'windows-x86' : 'windows-x64';
  if (process.platform === 'darwin') return a === 'arm64' ? 'mac-os-arm64' : 'mac-os';
  return a === 'ia32' ? 'linux-i386' : 'linux';
}

function javaBinary(dir) {
  if (process.platform === 'win32') return path.join(dir, 'bin', 'javaw.exe');
  if (process.platform === 'darwin') return path.join(dir, 'jre.bundle', 'Contents', 'Home', 'bin', 'java');
  return path.join(dir, 'bin', 'java');
}

/**
 * Гарантирует наличие нужной Java (component вида "java-runtime-delta")
 * и возвращает путь к исполняемому файлу.
 */
async function ensureJava(root, component, onProgress = () => {}, { repair = false } = {}) {
  component = component || 'jre-legacy';
  const dir = path.join(root, 'runtime', component);
  const bin = javaBinary(dir);
  const marker = path.join(dir, '.complete');
  // repair: перепроверяем каждый файл Java по контрольной сумме (антивирус мог удалить или испортить часть файлов)
  if (repair) fs.rmSync(marker, { force: true });
  if (fs.existsSync(marker) && fs.existsSync(bin)) return bin;

  onProgress({ task: `Загрузка Java (${component})`, current: 0, total: 1 });
  const all = await getJSON(ALL_URL);
  const entries = (all[platformKey()] || {})[component];
  if (!entries || !entries.length) throw new Error(`Mojang не предоставляет ${component} для ${platformKey()}. Укажи путь к Java в настройках.`);
  const manifest = await getJSON(entries[0].manifest.url);

  const files = Object.entries(manifest.files);
  for (const [rel, f] of files) if (f.type === 'directory') fs.mkdirSync(path.join(dir, rel), { recursive: true });

  const toLoad = files.filter(([, f]) => f.type === 'file');
  await pool(toLoad, 16, async ([rel, f]) => {
    const dest = path.join(dir, rel);
    await download(f.downloads.raw.url, dest, { sha1: f.downloads.raw.sha1 });
    if (f.executable && process.platform !== 'win32') fs.chmodSync(dest, 0o755);
  }, (d, t) => onProgress({ task: `Загрузка Java (${component})`, current: d, total: t }));

  if (process.platform !== 'win32') {
    for (const [rel, f] of files) {
      if (f.type !== 'link') continue;
      const p = path.join(dir, rel);
      try { if (!fs.existsSync(p)) fs.symlinkSync(f.target, p); } catch { /* не критично */ }
    }
  }
  fs.writeFileSync(marker, new Date().toISOString());
  return bin;
}

// Версия Java по файлу release рядом с bin (без запуска самой Java)
function javaMajor(binPath) {
  try {
    let home = path.dirname(path.dirname(binPath));
    const txt = fs.readFileSync(path.join(home, 'release'), 'utf8');
    const v = (txt.match(/JAVA_VERSION="([^"]+)"/) || [])[1];
    if (!v) return null;
    const p = v.split(/[._-]/).map(n => parseInt(n, 10));
    return p[0] === 1 ? p[1] : p[0];
  } catch { return null; }
}

module.exports = { ensureJava, javaMajor };
