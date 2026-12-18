// Аккаунты как в Prism Launcher: Ely.by (логин и пароль, скины видят другие игроки) и офлайн-ник.
// Пароль нигде не хранится: после входа остаётся только токен доступа Ely.by.
const crypto = require('crypto');

const AUTH = 'https://authserver.ely.by';
const NICK_RE = /^[A-Za-z0-9_]{3,16}$/;
let FILE = null, readJSON, writeJSON;

const uuid = () => crypto.randomUUID().replace(/-/g, '');
// тот же UUID, что считает игра для офлайн-ника
function offlineUuid(name) {
  const h = crypto.createHash('md5').update('OfflinePlayer:' + name, 'utf8').digest();
  h[6] = (h[6] & 0x0f) | 0x30; h[8] = (h[8] & 0x3f) | 0x80;
  return h.toString('hex');
}

function init(file, r, w, fallbackNick) {
  FILE = file; readJSON = r; writeJSON = w;
  const d = readJSON(FILE, null);
  if (!d) {
    // перенос старого ника из настроек в список аккаунтов
    const nick = (fallbackNick || '').trim();
    const accounts = nick ? [{ id: 'off-' + nick.toLowerCase(), type: 'offline', name: nick, uuid: offlineUuid(nick), added: Date.now() }] : [];
    save({ clientToken: uuid(), default: accounts[0]?.id || null, accounts });
  }
}
function load() {
  const d = readJSON(FILE, null) || {};
  return { clientToken: d.clientToken || uuid(), default: d.default ?? null, accounts: Array.isArray(d.accounts) ? d.accounts : [] };
}
function save(d) { writeJSON(FILE, d); }

const pub = (a, def) => ({ id: a.id, type: a.type, name: a.name, uuid: a.uuid, login: a.login || '', status: a.status || 'ok', default: a.id === def, added: a.added || 0 });
function list() { const d = load(); return d.accounts.map(a => pub(a, d.default)); }
function get(id) { return load().accounts.find(a => a.id === id) || null; }
function getDefault() { const d = load(); return d.accounts.find(a => a.id === d.default) || null; }

async function post(route, body) {
  let r;
  try {
    r = await fetch(AUTH + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  } catch (e) {
    throw new Error('Нет связи с Ely.by: ' + (e.cause?.code || e.message));
  }
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch {}
  return { ok: r.ok, status: r.status, data };
}

function upsert(acc, makeDefault) {
  const d = load();
  const i = d.accounts.findIndex(a => a.id === acc.id);
  if (i >= 0) d.accounts[i] = { ...d.accounts[i], ...acc }; else d.accounts.push(acc);
  if (makeDefault || !d.default || !d.accounts.some(a => a.id === d.default)) d.default = acc.id;
  save(d);
  return pub(acc, d.default);
}

// Вход в Ely.by. Если на аккаунте включена двухфакторка, сначала вернём { needTotp: true }
async function addEly(login, password, totp) {
  login = String(login || '').trim(); password = String(password || '');
  if (!login || !password) throw new Error('Введи логин (или почту) и пароль Ely.by');
  const d = load();
  const res = await post('/auth/authenticate', {
    username: login, password: totp ? `${password}:${String(totp).trim()}` : password,
    clientToken: d.clientToken, requestUser: true,
  });
  if (!res.ok) {
    const msg = res.data?.errorMessage || `Ely.by ответил ошибкой ${res.status}`;
    if (/two factor/i.test(msg)) return { needTotp: true };
    if (/invalid credentials/i.test(msg)) throw new Error(totp ? 'Неверный код подтверждения или пароль' : 'Неверный логин или пароль');
    throw new Error(msg);
  }
  const p = res.data?.selectedProfile;
  if (!p?.id) throw new Error('У этого аккаунта Ely.by нет игрового профиля');
  const acc = {
    id: 'ely-' + p.id, type: 'elyby', name: p.name, uuid: p.id, login,
    accessToken: res.data.accessToken, clientToken: res.data.clientToken || d.clientToken, status: 'ok', added: Date.now(),
  };
  if (d.clientToken !== acc.clientToken) { const dd = load(); dd.clientToken = acc.clientToken; save(dd); }
  return upsert(acc, false);
}

function addOffline(name, allowInvalid = false) {
  name = String(name || '').trim();
  if (!name) throw new Error('Введи ник');
  if (!allowInvalid && !NICK_RE.test(name)) throw new Error('Ник: от 3 до 16 символов, только латинские буквы, цифры и _');
  if (name.length > 16) throw new Error('Ник длиннее 16 символов не пустит игра');
  return upsert({ id: 'off-' + name.toLowerCase(), type: 'offline', name, uuid: offlineUuid(name), added: Date.now() }, false);
}

function setStatus(id, status) {
  const d = load(); const a = d.accounts.find(x => x.id === id);
  if (a) { a.status = status; save(d); }
}

// Проверка токена Ely.by перед игрой: если истёк, обновляем
async function refresh(id) {
  const a = get(id);
  if (!a) throw new Error('Аккаунт не найден');
  if (a.type !== 'elyby') return pub(a, load().default);
  const v = await post('/auth/validate', { accessToken: a.accessToken });
  if (v.ok) { setStatus(id, 'ok'); return pub(get(id), load().default); }
  const r = await post('/auth/refresh', { accessToken: a.accessToken, clientToken: a.clientToken, requestUser: true });
  if (!r.ok || !r.data?.accessToken) {
    setStatus(id, 'expired');
    throw new Error(`Вход в Ely.by (${a.name}) устарел. Открой Настройки → Аккаунты и войди заново`);
  }
  const d = load(); const x = d.accounts.find(y => y.id === id);
  x.accessToken = r.data.accessToken; x.status = 'ok';
  if (r.data.selectedProfile?.name) x.name = r.data.selectedProfile.name;
  save(d);
  return pub(x, d.default);
}

async function remove(id) {
  const d = load(); const a = d.accounts.find(x => x.id === id);
  if (!a) return list();
  if (a.type === 'elyby') post('/auth/invalidate', { accessToken: a.accessToken, clientToken: a.clientToken }).catch(() => {});
  d.accounts = d.accounts.filter(x => x.id !== id);
  if (d.default === id) d.default = null;
  save(d);
  return list();
}
function setDefault(id) { const d = load(); d.default = id && d.accounts.some(a => a.id === id) ? id : null; save(d); return list(); }
function move(id, dir) {
  const d = load(); const i = d.accounts.findIndex(a => a.id === id); const j = i + (dir < 0 ? -1 : 1);
  if (i < 0 || j < 0 || j >= d.accounts.length) return list();
  [d.accounts[i], d.accounts[j]] = [d.accounts[j], d.accounts[i]];
  save(d); return list();
}

// Данные для запуска игры
async function forLaunch(id) {
  let a = id ? get(id) : getDefault();
  if (!a) return null;
  if (a.type === 'elyby') { await refresh(a.id); a = get(a.id); }
  return a;
}

module.exports = { init, list, get, getDefault, addEly, addOffline, refresh, remove, setDefault, move, forLaunch, offlineUuid, NICK_RE };
