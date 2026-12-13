// Друзья: статусы и приглашения через ntfy.sh (публичный pub/sub без регистрации).
// У каждого игрока случайный id и ключ. Код друга = id + ключ, поэтому читать статус
// и писать во входящие может только тот, кому ты дал код. Все сообщения зашифрованы AES-256-GCM.
const crypto = require('crypto');
const fs = require('fs');
const https = require('https');
const path = require('path');

const RELAY = 'https://ntfy.sh';
const PREFIX = 'olf1-';
const HEARTBEAT = 20 * 60 * 1000;      // статус «в сети» обновляется раз в 20 минут
const STALE = 50 * 60 * 1000;          // без вестей дольше — считаем, что не в сети

let file, store, onChange = () => {}, onEvent = () => {};
let stream = null, retry = 0, retryTimer = null, beatTimer = null;
let my = { st: 'online' };             // мой текущий статус
const live = {};                       // id друга -> последний расшифрованный статус

const b32 = buf => { const a = 'abcdefghijklmnopqrstuvwxyz234567'; let bits = 0, val = 0, out = ''; for (const b of buf) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += a[(val >>> (bits - 5)) & 31]; bits -= 5; } } if (bits) out += a[(val << (5 - bits)) & 31]; return out; };
const topic = (id, inbox) => PREFIX + id + (inbox ? '-in' : '');

function load(f) {
  file = f;
  try { store = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { store = {}; }
  if (!store.me) store.me = { id: b32(crypto.randomBytes(15)), key: crypto.randomBytes(32).toString('base64url') };
  store.friends ||= [];
  store.seen ||= [];
  store.chats ||= {};
  store.unread ||= {};
  save();
}
const save = () => { try { fs.writeFileSync(file, JSON.stringify(store, null, 1)); } catch {} };

function encrypt(key, obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', Buffer.from(key, 'base64url'), iv);
  const ct = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64url');
}
function encryptBuf(key, buf) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', Buffer.from(key, 'base64url'), iv);
  const ct = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]);
}
function decryptBuf(key, b) {
  try { const d = crypto.createDecipheriv('aes-256-gcm', Buffer.from(key, 'base64url'), b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]); } catch { return null; }
}
function decrypt(key, text) {
  try {
    const b = Buffer.from(String(text).trim(), 'base64url');
    const d = crypto.createDecipheriv('aes-256-gcm', Buffer.from(key, 'base64url'), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'));
  } catch { return null; }
}

// код друга: OLF1:<id>.<ключ>
const myCode = () => `OLF1:${store.me.id}.${store.me.key}`;
function parseCode(code) {
  const m = String(code || '').trim().match(/OLF1:([a-z2-7]{20,40})\.([A-Za-z0-9_-]{43})/);
  if (!m) throw new Error('Это не код друга. Он начинается с OLF1:');
  return { id: m[1], key: m[2] };
}

function post(t, body) {
  return new Promise((res, rej) => {
    const req = https.request(`${RELAY}/${t}`, { method: 'POST', timeout: 10000, headers: { 'Content-Type': 'text/plain' } }, r => { r.resume(); r.on('end', () => (r.statusCode < 300 ? res() : rej(new Error('Сервер друзей ответил ' + r.statusCode)))); });
    req.on('timeout', () => req.destroy(new Error('Сервер друзей не отвечает')));
    req.on('error', rej);
    req.end(body);
  });
}

// публикуем свой статус (зашифрован моим ключом, его знают только друзья)
let lastSent = '';
async function publish(patch, force = false) {
  if (patch) my = { ...my, ...patch };
  if (!store) return;
  const payload = { v: 1, nick: store.nick || 'Player', st: my.st, pack: my.pack || null, addr: my.addr || null, code: my.code || null, skin: my.skin || null, t: Date.now() };
  const sig = JSON.stringify({ ...payload, t: 0 });
  if (!force && sig === lastSent) return;
  lastSent = sig;
  try { await post(topic(store.me.id), encrypt(store.me.key, payload)); } catch { lastSent = ''; }
}

function snapshot() {
  if (!store) return { code: '', nick: '', connected: false, friends: [] };
  const now = Date.now();
  return {
    code: myCode(),
    nick: store.nick || 'Player',
    connected: !!(stream && stream.ok),
    friends: store.friends.map(f => {
      const s = live[f.id];
      const fresh = s && now - s.t < STALE && s.st !== 'offline';
      return { id: f.id, unread: store.unread[f.id] || 0, hasSkin: !!f.skinHash, nick: (s && s.nick) || f.nick || 'Друг', added: f.added, seen: s ? s.t : f.seen || 0, st: fresh ? s.st : 'offline', pack: fresh ? s.pack : null, addr: fresh && s.st === 'hosting' ? s.addr : null, code: fresh ? s.code : null };
    }),
  };
}
const changed = () => onChange(snapshot());

function handle(msg) {
  if (msg.event !== 'message' || !msg.message) return;
  if (msg.topic === topic(store.me.id, true)) {
    if (store.seen.includes(msg.id)) return;
    store.seen.push(msg.id); store.seen = store.seen.slice(-200); save();
    const d = decrypt(store.me.key, msg.message);
    if (!d) return;
    if (d.type === 'add' && d.code) {
      try {
        const f = parseCode(d.code);
        if (f.id !== store.me.id && !store.friends.some(x => x.id === f.id)) {
          store.friends.push({ id: f.id, key: f.key, nick: d.nick || 'Друг', added: Date.now() });
          save(); reconnect();
          if (mySkinFile) shareSkin();
          onEvent({ type: 'added-me', nick: d.nick || 'Друг' });
        }
      } catch {}
    }
    if (d.type === 'msg' && d.from && d.text) {
      const f = store.friends.find(x => x.id === d.from);
      if (f) {
        const list = (store.chats[f.id] ||= []);
        if (!list.some(m => m.t === d.t && m.text === d.text)) {
          list.push({ me: false, text: String(d.text).slice(0, 1000), t: d.t || Date.now() });
          store.chats[f.id] = list.slice(-300);
          store.unread[f.id] = (store.unread[f.id] || 0) + 1;
          save(); changed();
          if (Date.now() - (d.t || 0) < 10 * 60 * 1000) onEvent({ type: 'msg', id: f.id, nick: d.nick || f.nick, text: d.text });
        }
      }
    }
    if (d.type === 'invite') {
      const f = store.friends.find(x => x.id === d.from);
      if (f && Date.now() - (d.t || 0) < 15 * 60 * 1000) onEvent({ type: 'invite', id: f.id, nick: d.nick || f.nick, addr: d.addr, pack: d.pack, code: d.code });
    }
    return;
  }
  const f = store.friends.find(x => topic(x.id) === msg.topic);
  if (!f) return;
  const d = decrypt(f.key, msg.message);
  if (!d || (live[f.id] && live[f.id].t > d.t)) return;
  const prev = live[f.id];
  live[f.id] = d;
  if (d.skin && d.skin.hash && d.skin.hash !== f.skinHash) fetchFriendSkin(f, d.skin);
  if (d.nick && d.nick !== f.nick) { f.nick = d.nick; f.seen = d.t; save(); }
  // уведомляем, только если это свежее событие, а не история за 12 часов
  if (Date.now() - d.t < 2 * 60 * 1000 && d.st === 'hosting' && (!prev || prev.st !== 'hosting' || prev.addr !== d.addr)) onEvent({ type: 'hosting', id: f.id, nick: d.nick, addr: d.addr, pack: d.pack });
  changed();
}

// одно потоковое соединение на все темы друзей + мои входящие
function connect() {
  clearTimeout(retryTimer);
  const topics = [topic(store.me.id, true), ...store.friends.map(f => topic(f.id))].join(',');
  const req = https.get(`${RELAY}/${topics}/json?since=12h`, { headers: { Accept: 'application/x-ndjson' } }, res => {
    if (res.statusCode !== 200) { res.resume(); return fail(); }
    retry = 0; req.ok = true; changed();
    let buf = '';
    res.setEncoding('utf8');
    res.on('data', ch => {
      buf += ch;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); try { handle(JSON.parse(line)); } catch {} }
    });
    res.on('end', fail);
    res.on('error', fail);
  });
  req.on('error', fail);
  req.setTimeout(90000, () => req.destroy());   // ntfy шлёт keepalive раз в 45 с
  stream = req;
  function fail() {
    if (stream !== req) return;
    stream = null; changed();
    retryTimer = setTimeout(connect, Math.min(60000, 2000 * 2 ** retry++));
  }
}
function reconnect() { const s = stream; stream = null; if (s) s.destroy(); connect(); }

function start(f, nick, cbChange, cbEvent) {
  load(f);
  store.nick = nick;
  onChange = cbChange; onEvent = cbEvent;
  connect();
  publish({ st: 'online' }, true);
  beatTimer = setInterval(() => publish(null, true), HEARTBEAT);
  setInterval(changed, 60000);   // чтобы «был N минут назад» и устаревание обновлялись
}

async function add(code) {
  const f = parseCode(code);
  if (f.id === store.me.id) throw new Error('Это твой собственный код');
  if (store.friends.some(x => x.id === f.id)) throw new Error('Этот друг уже в списке');
  store.friends.push({ id: f.id, key: f.key, nick: 'Друг', added: Date.now() });
  save(); reconnect();
  // пишем другу во входящие свой код, и он добавит нас сам
  await post(topic(f.id, true), encrypt(f.key, { type: 'add', code: myCode(), nick: store.nick || 'Player' })).catch(() => {});
  publish(null, true);
  if (mySkinFile) shareSkin();
  return snapshot();
}
function remove(id) { store.friends = store.friends.filter(f => f.id !== id); delete live[id]; save(); reconnect(); return snapshot(); }
async function invite(id) {
  const f = store.friends.find(x => x.id === id);
  if (!f) throw new Error('Друг не найден');
  if (my.st !== 'hosting' || !my.addr) throw new Error('Сначала открой мир для друга');
  await post(topic(f.id, true), encrypt(f.key, { type: 'invite', from: store.me.id, nick: store.nick, addr: my.addr, pack: my.pack, code: my.code, t: Date.now() }));
}
function setNick(n) { if (store && n && n !== store.nick) { store.nick = n; save(); publish(null, true); } }
async function goOffline() {
  if (!store) return; clearInterval(beatTimer); await Promise.race([publish({ st: 'offline', addr: null, pack: null, code: null }, true), new Promise(r => setTimeout(r, 1500))]); }

// ===== Скины друзей =====
// Свой скин выкладываем зашифрованным файлом (вложение ntfy живёт ~3 часа, поэтому перевыкладываем)
let skinDir = null, mySkinFile = null, mySkinModel = 'classic', skinTimer = null;
function putFile(t, buf) {
  return new Promise((res, rej) => {
    const req = https.request(`${RELAY}/${t}`, { method: 'PUT', timeout: 20000, headers: { Filename: 's.bin', 'Content-Type': 'application/octet-stream' } }, r => { let b = ''; r.on('data', c => (b += c)); r.on('end', () => { try { res(JSON.parse(b)); } catch { rej(new Error('bad reply')); } }); });
    req.on('error', rej); req.on('timeout', () => req.destroy(new Error('timeout')));
    req.end(buf);
  });
}
function getBuf(url) {
  return new Promise((res, rej) => https.get(url, r => { if (r.statusCode !== 200) { r.resume(); return rej(new Error('HTTP ' + r.statusCode)); } const ch = []; r.on('data', c => ch.push(c)); r.on('end', () => res(Buffer.concat(ch))); }).on('error', rej));
}
async function shareSkin() {
  clearTimeout(skinTimer);
  if (!store || !mySkinFile || !fs.existsSync(mySkinFile)) { if (my.skin) publish({ skin: null }); return; }
  try {
    const raw = fs.readFileSync(mySkinFile);
    const hash = crypto.createHash('sha1').update(raw).update(mySkinModel).digest('hex').slice(0, 16);
    const r = await putFile(topic(store.me.id) + '-s', encryptBuf(store.me.key, raw));
    if (r.attachment?.url) publish({ skin: { url: r.attachment.url, hash, model: mySkinModel } }, true);
  } catch {}
  skinTimer = setTimeout(shareSkin, 150 * 60 * 1000);
}
function setMySkin(file, model) { mySkinFile = file; mySkinModel = model || 'classic'; if (store && store.friends.length) shareSkin(); else if (store) publish({ skin: null }); }
async function fetchFriendSkin(f, sk) {
  if (!skinDir || !/^https:\/\/ntfy\.sh\//.test(sk.url || '')) return;
  try {
    const buf = decryptBuf(f.key, await getBuf(sk.url));
    if (!buf || buf.readUInt32BE(0) !== 0x89504e47) return;
    fs.mkdirSync(skinDir, { recursive: true });
    fs.writeFileSync(path.join(skinDir, `${f.id}.png`), buf);
    f.skinHash = sk.hash; f.skinModel = sk.model === 'slim' ? 'slim' : 'classic'; save(); changed();
  } catch {}
}
// для локального сервера профилей: у кого из друзей есть скин
function friendSkins() {
  return store ? store.friends.filter(f => f.skinHash && fs.existsSync(path.join(skinDir, `${f.id}.png`))).map(f => ({ nick: (live[f.id] && live[f.id].nick) || f.nick, file: path.join(skinDir, `${f.id}.png`), model: f.skinModel })) : [];
}
function setSkinDir(d) { skinDir = d; }

// ===== Переписка =====
async function sendMsg(id, text) {
  const f = store.friends.find(x => x.id === id);
  if (!f) throw new Error('Друг не найден');
  text = String(text || '').trim().slice(0, 1000);
  if (!text) return chat(id);
  const t = Date.now();
  await post(topic(f.id, true), encrypt(f.key, { type: 'msg', from: store.me.id, nick: store.nick, text, t }));
  (store.chats[id] ||= []).push({ me: true, text, t });
  store.chats[id] = store.chats[id].slice(-300); save();
  return chat(id);
}
function chat(id) { return (store && store.chats[id]) || []; }
function readChat(id) { if (store && store.unread[id]) { store.unread[id] = 0; save(); changed(); } return chat(id); }

module.exports = { setMySkin, friendSkins, setSkinDir, sendMsg, chat, readChat, shareSkin, start, add, remove, invite, publish, setNick, snapshot, goOffline, parseCode, encrypt, decrypt };
