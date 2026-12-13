// Скины, серверы, бэкапы миров, статистика
const fs = require('fs');
const path = require('path');
const net = require('net');
const dns = require('dns').promises;
const { execFile } = require('child_process');

let ROOT, readJSON, writeJSON;
const P = {};
function init(root, rj, wj) {
  ROOT = root; readJSON = rj; writeJSON = wj;
  P.skin = path.join(root, 'skin', 'skin.png');
  P.skinMeta = path.join(root, 'skin', 'skin.json');
  P.servers = path.join(root, 'servers.json');
  P.sessions = path.join(root, 'sessions.json');
  P.backups = path.join(root, 'backups');
}

// ===== Скины =====
function skinGet() {
  if (!fs.existsSync(P.skin)) return null;
  const meta = readJSON(P.skinMeta, {});
  return { dataUrl: 'data:image/png;base64,' + fs.readFileSync(P.skin).toString('base64'), model: meta.model || 'classic', source: meta.source || '', inGame: meta.inGame !== false };
}
function checkPng(buf) {
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) throw new Error('Это не PNG-картинка');
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  if (!(w === 64 && (h === 64 || h === 32)) && !(w === 128 && h === 128)) throw new Error(`Скин должен быть 64×64 (у файла ${w}×${h})`);
}
function skinSave(buf, meta) {
  checkPng(buf);
  fs.mkdirSync(path.dirname(P.skin), { recursive: true });
  fs.writeFileSync(P.skin, buf);
  // история: последние 16 разных скинов
  try {
    const hd = path.join(path.dirname(P.skin), 'history');
    fs.mkdirSync(hd, { recursive: true });
    const id = require('crypto').createHash('sha1').update(buf).digest('hex').slice(0, 16);
    fs.writeFileSync(path.join(hd, `${id}.png`), buf);
    writeJSON(path.join(hd, `${id}.json`), { model: meta.model || 'classic', source: meta.source || '' });
    const old = fs.readdirSync(hd).filter(f => f.endsWith('.png')).map(f => ({ f, t: fs.statSync(path.join(hd, f)).mtimeMs })).sort((x, y) => y.t - x.t).slice(16);
    old.forEach(o => { fs.rmSync(path.join(hd, o.f), { force: true }); fs.rmSync(path.join(hd, o.f.replace('.png', '.json')), { force: true }); });
  } catch {}
  writeJSON(P.skinMeta, { ...readJSON(P.skinMeta, {}), ...meta });
  return skinGet();
}
function skinFromFile(file) { return skinSave(fs.readFileSync(file), { source: path.basename(file), model: guessSlim(fs.readFileSync(file)) ? 'slim' : 'classic' }); }
// тонкие руки: у слим-скинов пиксель (54,20) прозрачный — проверять это без декодера сложно, поэтому оставляем выбор игроку
const guessSlim = () => false;
async function skinFromNick(nick, getJSON, fetchBuf) {
  if (!/^[A-Za-z0-9_]{3,16}$/.test(nick)) throw new Error('Ник: от 3 до 16 символов, латиница, цифры и _');
  let prof;
  try { prof = await getJSON(`https://api.mojang.com/users/profiles/minecraft/${nick}`); } catch { throw new Error(`Игрока ${nick} с лицензией не нашёл`); }
  const s = await getJSON(`https://sessionserver.mojang.com/session/minecraft/profile/${prof.id}`);
  const tex = JSON.parse(Buffer.from(s.properties.find(p => p.name === 'textures').value, 'base64').toString());
  const sk = tex.textures?.SKIN;
  if (!sk) throw new Error('У этого игрока стандартный скин');
  const buf = await fetchBuf(sk.url.replace('http://', 'https://'));
  return skinSave(buf, { source: prof.name, model: sk.metadata?.model === 'slim' ? 'slim' : 'classic' });
}
function skinSetMeta(meta) { writeJSON(P.skinMeta, { ...readJSON(P.skinMeta, {}), ...meta }); return skinGet(); }
function skinClear() { fs.rmSync(P.skin, { force: true }); fs.rmSync(P.skinMeta, { force: true }); return null; }
function skinHistory() {
  const hd = path.join(path.dirname(P.skin), 'history');
  if (!fs.existsSync(hd)) return [];
  return fs.readdirSync(hd).filter(f => f.endsWith('.png')).map(f => ({ id: f.slice(0, -4), t: fs.statSync(path.join(hd, f)).mtimeMs, ...readJSON(path.join(hd, f.replace('.png', '.json')), {}), dataUrl: 'data:image/png;base64,' + fs.readFileSync(path.join(hd, f)).toString('base64') })).sort((a, b) => b.t - a.t);
}
function skinUse(id) {
  const hd = path.join(path.dirname(P.skin), 'history');
  if (!/^[a-f0-9]{16}$/.test(id) || !fs.existsSync(path.join(hd, `${id}.png`))) throw new Error('Скин не найден');
  const meta = readJSON(path.join(hd, `${id}.json`), {});
  return skinSave(fs.readFileSync(path.join(hd, `${id}.png`)), { model: meta.model || 'classic', source: meta.source || '' });
}
function skinForget(id) { const hd = path.join(path.dirname(P.skin), 'history'); if (/^[a-f0-9]{16}$/.test(id)) { fs.rmSync(path.join(hd, `${id}.png`), { force: true }); fs.rmSync(path.join(hd, `${id}.json`), { force: true }); } return skinHistory(); }
// кладём скин туда, где его найдёт CustomSkinLoader (LocalSkin)
function skinApply(gameDir, username) {
  const s = skinGet();
  if (!s || !s.inGame) return false;
  const dir = path.join(gameDir, 'CustomSkinLoader', 'LocalSkin', 'skins');
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(P.skin, path.join(dir, `${username}.png`));
  return true;
}

// ===== Серверы =====
// один адрес — одна запись (раньше можно было добавить сервер несколько раз)
const dedupe = list => { const seen = new Set(); return (list || []).filter(x => { const k = String(x.address || '').toLowerCase().replace(/:25565$/, ''); if (seen.has(k)) return false; seen.add(k); return true; }); };
const serversList = () => dedupe(readJSON(P.servers, []));
const serversSave = list => { writeJSON(P.servers, dedupe(list).slice(0, 100)); return serversList(); };

const varint = n => { const b = []; do { let x = n & 0x7f; n >>>= 7; if (n) x |= 0x80; b.push(x); } while (n); return Buffer.from(b); };
const packet = (id, ...parts) => { const body = Buffer.concat([varint(id), ...parts]); return Buffer.concat([varint(body.length), body]); };
const mcString = s => { const b = Buffer.from(s, 'utf8'); return Buffer.concat([varint(b.length), b]); };
function readVarint(buf, off) { let n = 0, shift = 0, b; do { if (off >= buf.length) return null; b = buf[off++]; n |= (b & 0x7f) << shift; shift += 7; } while (b & 0x80); return [n, off]; }

// Server List Ping: тот же запрос, что делает сама игра в списке серверов
async function ping(address) {
  let [host, port] = String(address).trim().split(':');
  port = +port || 25565;
  if (!port || port === 25565) { try { const srv = await dns.resolveSrv(`_minecraft._tcp.${host}`); if (srv[0]) { host = srv[0].name; port = srv[0].port; } } catch {} }
  return new Promise((resolve, reject) => {
    const sock = net.createConnection({ host, port, timeout: 6000 });
    let buf = Buffer.alloc(0), t0 = 0, status = null, done = false;
    const finish = (err, val) => { if (done) return; done = true; sock.destroy(); err ? reject(err) : resolve(val); };
    sock.on('connect', () => {
      const p = Buffer.alloc(2); p.writeUInt16BE(port);
      sock.write(packet(0, varint(767), mcString(host), p, varint(1)));
      sock.write(packet(0));
    });
    sock.on('data', d => {
      buf = Buffer.concat([buf, d]);
      while (true) {
        const L = readVarint(buf, 0); if (!L) return;
        const [len, off] = L;
        if (buf.length < off + len) return;
        const body = buf.subarray(off, off + len); buf = buf.subarray(off + len);
        const [pid, o2] = readVarint(body, 0);
        if (pid === 0 && !status) {
          const [slen, o3] = readVarint(body, o2);
          try { status = JSON.parse(body.subarray(o3, o3 + slen).toString('utf8')); } catch { return finish(new Error('Сервер ответил непонятно')); }
          t0 = Date.now();
          const pl = Buffer.alloc(8); pl.writeBigInt64BE(BigInt(t0));
          sock.write(packet(1, pl));
        } else if (pid === 1 && status) finish(null, { ...shape(status), ping: Date.now() - t0 });
      }
    });
    sock.on('timeout', () => (status ? finish(null, { ...shape(status), ping: null }) : finish(new Error('Сервер не отвечает'))));
    sock.on('error', e => finish(new Error(e.code === 'ENOTFOUND' ? 'Такого адреса нет' : e.code === 'ECONNREFUSED' ? 'Сервер выключен' : 'Нет связи с сервером')));
    sock.on('close', () => { if (status) finish(null, { ...shape(status), ping: null }); else finish(new Error('Сервер закрыл соединение')); });
  });
}
const COLORS = { 0: '#000', 1: '#00a', 2: '#0a0', 3: '#0aa', 4: '#a00', 5: '#a0a', 6: '#fa0', 7: '#aaa', 8: '#555', 9: '#55f', a: '#5f5', b: '#5ff', c: '#f55', d: '#f5f', e: '#ff5', f: '#fff' };
const NAMED = { black: '0', dark_blue: '1', dark_green: '2', dark_aqua: '3', dark_red: '4', dark_purple: '5', gold: '6', gray: '7', dark_gray: '8', blue: '9', green: 'a', aqua: 'b', red: 'c', light_purple: 'd', yellow: 'e', white: 'f' };
// описание сервера -> массив кусков {text, color, bold}
function motdParts(d, inherit = {}) {
  if (d == null) return [];
  if (typeof d === 'string') {
    const out = []; let cur = { ...inherit, text: '' };
    for (let i = 0; i < d.length; i++) {
      if (d[i] === '§' && i + 1 < d.length) {
        const c = d[++i].toLowerCase();
        if (cur.text) out.push(cur);
        cur = COLORS[c] ? { text: '', color: COLORS[c] } : c === 'l' ? { ...cur, text: '', bold: true } : c === 'r' ? { text: '' } : { ...cur, text: '' };
      } else cur.text += d[i];
    }
    if (cur.text) out.push(cur);
    return out;
  }
  const me = { ...inherit };
  if (d.color) me.color = d.color.startsWith('#') ? d.color : COLORS[NAMED[d.color]] || me.color;
  if (d.bold) me.bold = true;
  return [...motdParts(d.text || '', me), ...(d.extra || []).flatMap(x => motdParts(x, me))];
}
function shape(s) {
  return {
    online: true,
    version: s.version?.name || '', protocol: s.version?.protocol,
    players: { online: s.players?.online ?? 0, max: s.players?.max ?? 0, sample: (s.players?.sample || []).map(p => String(p.name).replace(/§./g, '')).slice(0, 12) },
    motd: motdParts(s.description).slice(0, 60),
    favicon: /^data:image\/png;base64,/.test(s.favicon || '') ? s.favicon : null,
  };
}

// ===== Бэкапы миров =====
const stamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
const run = (cmd, args, cwd) => new Promise((res, rej) => execFile(cmd, args, { cwd, windowsHide: true, maxBuffer: 1 << 20 }, e => (e ? rej(e) : res())));
async function zipDir(parent, name, out) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  // в Windows 10+ есть tar, он умеет zip и не подвешивает интерфейс
  if (process.platform === 'win32') { try { await run('tar', ['-a', '-c', '-f', out, name], parent); return; } catch {} }
  const AdmZip = require('adm-zip');
  const z = new AdmZip(); z.addLocalFolder(path.join(parent, name), name); await z.writeZipPromise(out);
}
async function unzip(file, dest) {
  fs.mkdirSync(dest, { recursive: true });
  if (process.platform === 'win32') { try { await run('tar', ['-x', '-f', file], dest); return; } catch {} }
  const AdmZip = require('adm-zip');
  new AdmZip(file).extractAllTo(dest, true);
}
const bdir = id => path.join(P.backups, id);
async function backupCreate(id, savesDir, world, why = 'manual') {
  if (!fs.existsSync(path.join(savesDir, world, 'level.dat'))) throw new Error('Это не мир Minecraft');
  const out = path.join(bdir(id), `${world.replace(/[^\p{L}\p{N} _.-]/gu, '_')}__${stamp()}__${why}.zip`);
  await zipDir(savesDir, world, out);
  // оставляем по 10 последних копий каждого мира
  const same = backupList(id).filter(b => b.world === world);
  same.slice(10).forEach(b => fs.rmSync(b.path, { force: true }));
  return out;
}
function backupList(id) {
  const d = bdir(id);
  if (!fs.existsSync(d)) return [];
  return fs.readdirSync(d).filter(f => f.endsWith('.zip')).map(f => {
    const m = f.match(/^(.*)__(\d{4}-\d\d-\d\d-\d\d-\d\d-\d\d)(?:__(\w+))?\.zip$/);
    const st = fs.statSync(path.join(d, f));
    return { file: f, path: path.join(d, f), world: m ? m[1] : f, date: st.mtimeMs, size: st.size, why: m?.[3] || 'manual' };
  }).sort((a, b) => b.date - a.date);
}
async function backupRestore(id, savesDir, file) {
  const b = backupList(id).find(x => x.file === file);
  if (!b) throw new Error('Бэкап не найден');
  const tmp = path.join(savesDir, `.restore-${Date.now()}`);
  await unzip(b.path, tmp);
  const inner = fs.readdirSync(tmp).find(n => fs.existsSync(path.join(tmp, n, 'level.dat')));
  if (!inner) { fs.rmSync(tmp, { recursive: true, force: true }); throw new Error('В архиве нет мира'); }
  const target = path.join(savesDir, inner);
  if (fs.existsSync(target)) { await backupCreate(id, savesDir, inner, 'prerestore'); fs.rmSync(target, { recursive: true, force: true }); }
  fs.renameSync(path.join(tmp, inner), target);
  fs.rmSync(tmp, { recursive: true, force: true });
  return inner;
}
// перед запуском: бэкапим миры, которые менялись после прошлой копии
async function autoBackup(id, savesDir) {
  if (!fs.existsSync(savesDir)) return 0;
  const list = backupList(id);
  let n = 0;
  for (const w of fs.readdirSync(savesDir, { withFileTypes: true })) {
    if (!w.isDirectory() || w.name.startsWith('.')) continue;
    const lvl = path.join(savesDir, w.name, 'level.dat');
    if (!fs.existsSync(lvl)) continue;
    const last = list.find(b => b.world === w.name.replace(/[^\p{L}\p{N} _.-]/gu, '_'));
    if (last && fs.statSync(lvl).mtimeMs <= last.date) continue;
    try { await backupCreate(id, savesDir, w.name, 'auto'); n++; } catch {}
  }
  return n;
}
// миры из обычного лаунчера и TLauncher (оба используют .minecraft)
function officialSaves() {
  const base = process.platform === 'win32' ? path.join(process.env.APPDATA || '', '.minecraft') : process.platform === 'darwin' ? path.join(process.env.HOME || '', 'Library/Application Support/minecraft') : path.join(process.env.HOME || '', '.minecraft');
  const dir = path.join(base, 'saves');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).filter(d => d.isDirectory() && fs.existsSync(path.join(dir, d.name, 'level.dat'))).map(d => {
    const st = fs.statSync(path.join(dir, d.name, 'level.dat'));
    const icon = path.join(dir, d.name, 'icon.png');
    return { name: d.name, path: path.join(dir, d.name), mtime: st.mtimeMs, icon: fs.existsSync(icon) ? 'data:image/png;base64,' + fs.readFileSync(icon).toString('base64') : null };
  }).sort((a, b) => b.mtime - a.mtime);
}
function importSave(savesDir, src) {
  const off = officialSaves().find(s => s.path === src);
  if (!off) throw new Error('Мир не найден');
  let name = off.name, k = 2;
  while (fs.existsSync(path.join(savesDir, name))) name = `${off.name} (${k++})`;
  fs.cpSync(off.path, path.join(savesDir, name), { recursive: true });
  return name;
}

// ===== Статистика =====
function sessionAdd(s) {
  if (s.end - s.start < 30 * 1000) return;
  const list = readJSON(P.sessions, []);
  list.push(s);
  writeJSON(P.sessions, list.slice(-3000));
}
const sessions = () => readJSON(P.sessions, []);

module.exports = { skinPath: () => P.skin, init, skinHistory, skinUse, skinForget, skinGet, skinFromFile, skinFromNick, skinSetMeta, skinClear, skinApply, serversList, serversSave, ping, backupCreate, backupList, backupRestore, autoBackup, officialSaves, importSave, sessionAdd, sessions, motdParts };
