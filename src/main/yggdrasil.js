// Свой скин без лицензии: маленький локальный сервер профилей (протокол Yggdrasil)
// и authlib-injector, который подменяет серверы Mojang на этот сервер.
// Так скин видно в любой версии игры, даже в ванильной, без модов.
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

let server = null, port = 0, keys = null;
const players = new Map();   // uuid -> { name, uuid, skin: Buffer, model }

// тот же UUID, что считает сама игра для офлайн-ника (UUID v3 от "OfflinePlayer:<ник>")
function offlineUuid(name) {
  const h = crypto.createHash('md5').update('OfflinePlayer:' + name, 'utf8').digest();
  h[6] = (h[6] & 0x0f) | 0x30; h[8] = (h[8] & 0x3f) | 0x80;
  return h.toString('hex');
}

function texturesProperty(p, sign) {
  const textures = {};
  if (p.skin) {
    const hash = crypto.createHash('sha256').update(p.skin).digest('hex');
    textures.SKIN = { url: `http://127.0.0.1:${port}/textures/${hash}`, ...(p.model === 'slim' ? { metadata: { model: 'slim' } } : {}) };
  }
  const value = Buffer.from(JSON.stringify({ timestamp: Date.now(), profileId: p.uuid, profileName: p.name, textures })).toString('base64');
  const prop = { name: 'textures', value };
  if (sign) prop.signature = crypto.sign('sha1', Buffer.from(value), keys.privateKey).toString('base64');
  return prop;
}
const profileJson = (p, sign) => ({ id: p.uuid, name: p.name, properties: [texturesProperty(p, sign)] });

function send(res, code, body, type = 'application/json') {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  res.writeHead(code, { 'Content-Type': type, 'Content-Length': buf.length });
  res.end(buf);
}
const readBody = req => new Promise(r => { let b = ''; req.on('data', c => { b += c; if (b.length > 1e5) req.destroy(); }); req.on('end', () => r(b)); });

async function handle(req, res) {
  const u = new URL(req.url, 'http://x');
  const p = u.pathname.replace(/\/+$/, '') || '/';
  try {
    if (p === '/') return send(res, 200, {
      meta: { serverName: 'OneLauncher', implementationName: 'OneLauncher', implementationVersion: '1', 'feature.non_email_login': true, 'feature.no_mojang_namespace': true, 'feature.enable_profile_key': false },
      skinDomains: ['127.0.0.1', 'localhost'],
      signaturePublickey: keys.publicKey,
    });
    if (p === '/api/profiles/minecraft' && req.method === 'POST') {
      const names = JSON.parse((await readBody(req)) || '[]').map(n => String(n).toLowerCase());
      return send(res, 200, [...players.values()].filter(x => names.includes(x.name.toLowerCase())).map(x => ({ id: x.uuid, name: x.name })));
    }
    let m = p.match(/^\/sessionserver\/session\/minecraft\/profile\/([0-9a-f-]{32,36})$/i);
    if (m) {
      const pl = players.get(m[1].replace(/-/g, '').toLowerCase());
      return pl ? send(res, 200, profileJson(pl, u.searchParams.get('unsigned') === 'false')) : (res.writeHead(204), res.end());
    }
    if (p === '/sessionserver/session/minecraft/join' && req.method === 'POST') { await readBody(req); res.writeHead(204); return res.end(); }
    if (p === '/sessionserver/session/minecraft/hasJoined') {
      const name = (u.searchParams.get('username') || '').toLowerCase();
      const pl = [...players.values()].find(x => x.name.toLowerCase() === name);
      return pl ? send(res, 200, profileJson(pl, true)) : (res.writeHead(204), res.end());
    }
    m = p.match(/^\/textures\/([0-9a-f]{64})$/);
    if (m) {
      const pl = [...players.values()].find(x => x.skin && crypto.createHash('sha256').update(x.skin).digest('hex') === m[1]);
      return pl ? send(res, 200, pl.skin, 'image/png') : send(res, 404, { error: 'Not Found' });
    }
    // сервисы Minecraft: мультиплеер и чат разрешены, ключей чата нет
    if (p === '/minecraftservices/player/attributes') return send(res, 200, { privileges: { onlineChat: { enabled: true }, multiplayerServer: { enabled: true }, multiplayerRealms: { enabled: false }, telemetry: { enabled: false }, optionalTelemetry: { enabled: false } }, profanityFilterPreferences: { profanityFilterOn: false }, banStatus: { bannedScopes: {} } });
    if (p === '/minecraftservices/privacy/blocklist') return send(res, 200, { blockedProfiles: [] });
    if (p === '/minecraftservices/publickeys') {
      const der = crypto.createPublicKey(keys.publicKey).export({ type: 'spki', format: 'der' }).toString('base64');
      return send(res, 200, { profilePropertyKeys: [{ publicKey: der }], playerCertificateKeys: [{ publicKey: der }] });
    }
    if (p.startsWith('/minecraftservices/player/certificates')) return send(res, 404, { error: 'NOT_FOUND' });
    send(res, 404, { error: 'Not Found', errorMessage: 'Not Found' });
  } catch (e) { send(res, 500, { error: 'InternalError', errorMessage: String(e.message) }); }
}

async function start() {
  if (server) return port;
  keys = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
  server = http.createServer((req, res) => { handle(req, res); });
  await new Promise((res, rej) => { server.once('error', rej); server.listen(0, '127.0.0.1', res); });
  port = server.address().port;
  return port;
}

// игрок для этого запуска; вернёт данные для входа в игру
function setPlayer(name, skinFile, model) {
  const uuid = offlineUuid(name);
  players.set(uuid, { name, uuid, skin: skinFile && fs.existsSync(skinFile) ? fs.readFileSync(skinFile) : null, model });
  return { access_token: crypto.randomBytes(16).toString('hex'), client_token: crypto.randomBytes(16).toString('hex'), uuid, name, user_properties: '{}', meta: { type: 'mojang', demo: false } };
}

// authlib-injector качаем один раз и проверяем контрольную сумму
async function ensureInjector(dir, { getJSON, download }) {
  const jar = path.join(dir, 'authlib-injector.jar');
  if (fs.existsSync(jar) && fs.statSync(jar).size > 100000) return jar;
  const info = await getJSON('https://authlib-injector.yushi.moe/artifact/latest.json');
  const tmp = jar + '.part';
  await download(info.download_url, tmp);
  const sum = crypto.createHash('sha256').update(fs.readFileSync(tmp)).digest('hex');
  if (info.checksums?.sha256 && sum !== info.checksums.sha256) { fs.rmSync(tmp, { force: true }); throw new Error('authlib-injector скачался с ошибкой'); }
  fs.renameSync(tmp, jar);
  return jar;
}

const apiRoot = () => `http://127.0.0.1:${port}`;
module.exports = { start, setPlayer, ensureInjector, offlineUuid, apiRoot };
