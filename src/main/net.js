// Сетевые утилиты: JSON-запросы и скачивание файлов с проверкой sha1
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

const UA = 'Onelove/OneLauncher/1.0.0 (desktop launcher)';

const sleep = ms => new Promise(r => setTimeout(r, ms));
// Запрос с таймаутом: зависшее соединение больше не держит запуск вечно
async function getJSON(url, headers = {}) {
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(25000) });
    } catch (e) {
      // обрыв или таймаут: пробуем ещё два раза
      if (attempt < 2) { await sleep(800 * (attempt + 1)); continue; }
      throw new Error(e.name === 'TimeoutError' ? `Сервер не отвечает: ${new URL(url).host}` : `Нет связи с ${new URL(url).host}: ${e.cause?.code || e.message}`);
    }
    // Modrinth ограничивает число запросов: при 429 ждём и пробуем снова
    if (res.status === 429 && attempt < 5) { await sleep((+res.headers.get('retry-after') || 2) * 1000 + attempt * 500); continue; }
    if (res.status >= 500 && attempt < 2) { await sleep(1000 * (attempt + 1)); continue; }
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
    return res.json();
  }
}

function sha1File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha1');
    fs.createReadStream(file).on('error', reject).on('data', d => h.update(d)).on('end', () => resolve(h.digest('hex')));
  });
}

async function download(url, dest, { sha1, headers = {}, retries = 3 } = {}) {
  if (sha1 && fs.existsSync(dest)) {
    try { if ((await sha1File(dest)) === sha1) return dest; } catch { /* перекачаем */ }
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  let lastErr;
  for (let i = 0; i < retries; i++) {
    try {
      // если 30 секунд не пришло ни байта — соединение зависло, обрываем и качаем заново
      const ac = new AbortController();
      let idle = setTimeout(() => ac.abort(), 30000);
      const poke = () => { clearTimeout(idle); idle = setTimeout(() => ac.abort(), 30000); };
      try {
        const res = await fetch(url, { headers: { 'User-Agent': UA, ...headers }, redirect: 'follow', signal: ac.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
        const tmp = dest + '.part';
        const src = Readable.fromWeb(res.body);
        src.on('data', poke);
        await pipeline(src, fs.createWriteStream(tmp));
        clearTimeout(idle);
        if (sha1 && (await sha1File(tmp)) !== sha1) throw new Error('Неверная контрольная сумма: ' + path.basename(dest));
        fs.renameSync(tmp, dest);
        return dest;
      } finally { clearTimeout(idle); }
    } catch (e) {
      lastErr = e.name === 'AbortError' ? new Error('Загрузка зависла: ' + path.basename(dest)) : e;
      if (/HTTP 404/.test(e.message)) break; // такого файла нет, повторять бессмысленно
      await sleep(700 * (i + 1));
    }
  }
  throw lastErr;
}

// Выполняет задачи параллельно с ограничением
async function pool(items, limit, worker, onEach) {
  let i = 0, done = 0;
  const run = async () => {
    while (i < items.length) {
      const idx = i++;
      await worker(items[idx], idx);
      done++;
      onEach && onEach(done, items.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
}

// Защита от путей вида ../../ в архивах и манифестах
function safeJoin(base, rel) {
  const target = path.resolve(base, rel);
  if (target !== path.resolve(base) && !target.startsWith(path.resolve(base) + path.sep)) {
    throw new Error('Небезопасный путь в архиве: ' + rel);
  }
  return target;
}

module.exports = { UA, getJSON, download, pool, safeJoin, sha1File };

async function postJSON(url, body, headers = {}) {
  const res = await fetch(url, { method: 'POST', headers: { 'User-Agent': UA, 'Content-Type': 'application/json', Accept: 'application/json', ...headers }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
  return res.json();
}
module.exports.postJSON = postJSON;
