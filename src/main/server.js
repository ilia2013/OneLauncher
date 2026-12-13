// Свой сервер в один клик: сервер для сборки на компьютере игрока.
// Fabric (и ванильные сборки) запускаются через серверный лаунчер Fabric, Forge и NeoForge — через их установщик.
// e4mc даёт серверу адрес в интернете без настройки роутера.
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');

let D;               // зависимости из main.js
let cur = null;      // { id, proc, status, addr, players:Set, log:[] }
const init = deps => { D = deps; };

const sdir = id => path.join(D.instDir(id), 'server');
const run = (cmd, args, cwd) => new Promise((res, rej) => execFile(cmd, args, { cwd, windowsHide: true, maxBuffer: 1 << 24 }, (e, out, err) => (e ? rej(new Error((err || e.message).toString().slice(-400))) : res(out))));
const ev = (kind, data) => D.send('server:event', { id: cur?.id, kind, data });
function log(line) { if (!cur) return; cur.log.push(line); if (cur.log.length > 2000) cur.log.splice(0, 500); ev('log', line); }

function props(dir) {
  const f = path.join(dir, 'server.properties');
  const m = {};
  if (fs.existsSync(f)) for (const l of fs.readFileSync(f, 'utf8').split(/\r?\n/)) { const i = l.indexOf('='); if (i > 0 && !l.startsWith('#')) m[l.slice(0, i)] = l.slice(i + 1); }
  return m;
}
function writeProps(dir, patch) {
  const m = { ...props(dir), ...patch };
  fs.writeFileSync(path.join(dir, 'server.properties'), '#OneLauncher\n' + Object.entries(m).map(([k, v]) => `${k}=${v}`).join('\n') + '\n');
}

// какие моды нельзя ставить на сервер: только для клиента (по Modrinth или по описанию внутри jar)
async function serverMods(inst, clientMods) {
  const files = fs.existsSync(clientMods) ? fs.readdirSync(clientMods).filter(f => f.endsWith('.jar')) : [];
  const byHash = {};
  for (const f of files) { try { byHash[await D.sha1File(path.join(clientMods, f))] = f; } catch {} }
  let vers = {}, projects = [];
  try {
    vers = await D.postJSON('https://api.modrinth.com/v2/version_files', { hashes: Object.keys(byHash), algorithm: 'sha1' });
    const ids = [...new Set(Object.values(vers).map(v => v.project_id))];
    if (ids.length) projects = await D.getJSON(`https://api.modrinth.com/v2/projects?ids=${encodeURIComponent(JSON.stringify(ids))}`);
  } catch {}
  const keep = [], skip = [];
  for (const [h, f] of Object.entries(byHash)) {
    const v = vers[h], p = v && projects.find(x => x.id === v.project_id);
    let client = p ? p.server_side === 'unsupported' : false;
    if (!p) { try { const AdmZip = require('adm-zip'); const z = new AdmZip(path.join(clientMods, f)); const fm = z.getEntry('fabric.mod.json'); if (fm && JSON.parse(z.readAsText(fm)).environment === 'client') client = true; } catch {} }
    (client ? skip : keep).push(f);
  }
  return { keep, skip };
}

async function prepare(id, opts = {}) {
  const inst = D.loadInst(id);
  const dir = sdir(id);
  fs.mkdirSync(dir, { recursive: true });
  const loader = inst.loader === 'vanilla' || inst.loader === 'quilt' ? 'fabric' : inst.loader;
  const status = t => ev('status', t);
  // 1) ядро сервера
  let launch;
  if (loader === 'fabric') {
    const jar = path.join(dir, 'fabric-server-launch.jar');
    if (!fs.existsSync(jar)) {
      status('Скачиваю сервер Fabric…');
      const lv = inst.loader === 'fabric' && inst.loaderVersion ? inst.loaderVersion : ((await D.loaderVersions('fabric', inst.mcVersion)).find(v => v.stable) || {}).version;
      if (!lv) throw new Error(`Fabric не поддерживает Minecraft ${inst.mcVersion}`);
      const inst2 = (await D.getJSON('https://meta.fabricmc.net/v2/versions/installer')).find(x => x.stable) || {};
      await D.download(`https://meta.fabricmc.net/v2/versions/loader/${inst.mcVersion}/${lv}/${inst2.version}/server/jar`, jar);
    }
    launch = ['-jar', 'fabric-server-launch.jar', 'nogui'];
  } else {
    const argsFile = () => {
      const lib = path.join(dir, 'libraries');
      if (!fs.existsSync(lib)) return null;
      const want = process.platform === 'win32' ? 'win_args.txt' : 'unix_args.txt';
      const stack = [lib];
      while (stack.length) { const d = stack.pop(); for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) stack.push(p); else if (e.name === want) return p; } }
      return null;
    };
    if (!argsFile() && !fs.readdirSync(dir).some(f => /^(forge|neoforge)-.*\.jar$/.test(f) && !/installer/.test(f))) {
      status(`Устанавливаю сервер ${loader === 'forge' ? 'Forge' : 'NeoForge'}… это может занять пару минут`);
      const installer = path.join(dir, 'installer.jar');
      await D.download(D.installerUrl(loader, inst.mcVersion, inst.loaderVersion), installer);
      await run(opts.java, ['-jar', 'installer.jar', '--installServer'], dir);
      fs.rmSync(installer, { force: true });
    }
    const af = argsFile();
    if (af) launch = [`@${path.relative(dir, af)}`, 'nogui'];
    else launch = ['-jar', fs.readdirSync(dir).find(f => /^(forge|neoforge)-.*\.jar$/.test(f) && !/installer/.test(f)), 'nogui'];
  }
  // 2) моды: серверные из сборки + e4mc для адреса в интернете
  status('Готовлю моды для сервера…');
  const smods = path.join(dir, 'mods');
  fs.rmSync(smods, { recursive: true, force: true });
  fs.mkdirSync(smods, { recursive: true });
  const { keep, skip } = inst.loader === 'vanilla' ? { keep: [], skip: [] } : await serverMods(inst, path.join(D.gameDir(id), 'mods'));
  for (const f of keep) fs.copyFileSync(path.join(D.gameDir(id), 'mods', f), path.join(smods, f));
  if (!keep.some(f => /e4mc/i.test(f))) {
    try { await D.content.installProject({ ...inst, loader: loader === 'fabric' ? 'fabric' : inst.loader, content: {} }, dir, 'e4mc', 'mod'); }
    catch { log('[OneLauncher] e4mc не нашёлся под эту версию: друзья смогут зайти только по локальной сети'); }
  }
  // конфиги модов тоже нужны серверу
  const cfg = path.join(D.gameDir(id), 'config');
  if (fs.existsSync(cfg) && !fs.existsSync(path.join(dir, 'config'))) fs.cpSync(cfg, path.join(dir, 'config'), { recursive: true });
  // 3) мир: новый или копия мира из сборки
  if (opts.world && opts.world !== '__keep') {
    const src = path.join(D.gameDir(id), 'saves', opts.world);
    if (fs.existsSync(path.join(src, 'level.dat'))) { fs.rmSync(path.join(dir, 'world'), { recursive: true, force: true }); fs.cpSync(src, path.join(dir, 'world'), { recursive: true }); }
  }
  // 4) настройки: без проверки лицензии, иначе друзья с офлайн-ником не зайдут
  fs.writeFileSync(path.join(dir, 'eula.txt'), 'eula=true\n');
  writeProps(dir, { 'online-mode': 'false', 'enforce-secure-profile': 'false', motd: `OneLauncher · ${inst.name}`.replace(/[^\x20-\x7eЀ-ӿ]/g, ''), 'level-name': 'world', 'max-players': String(opts.maxPlayers || 10), difficulty: opts.difficulty || 'normal', pvp: String(opts.pvp !== false), 'server-port': String(opts.port || 25565) });
  return { launch, skipped: skip };
}

async function start(id, opts = {}) {
  if (cur && cur.proc) throw new Error('Сервер уже запущен. Останови его, чтобы запустить другой');
  const inst = D.loadInst(id);
  cur = { id, proc: null, status: 'preparing', addr: null, players: new Set(), log: [] };
  try {
    const vjson = await D.vanillaJson(inst.mcVersion);
    const java = await D.ensureJava(vjson.javaVersion?.component);
    const { launch, skipped } = await prepare(id, { ...opts, java });
    if (skipped.length) log(`[OneLauncher] Не переносил на сервер моды только для игрока: ${skipped.join(', ')}`);
    const ram = Math.max(1024, Math.min(+opts.ram || 3072, 16384));
    ev('status', 'Запускаю сервер…');
    const proc = spawn(java, [`-Xmx${ram}M`, `-Xms${Math.min(ram, 1024)}M`, '-XX:+UseG1GC', '-Dfile.encoding=UTF-8', ...launch], { cwd: sdir(id), windowsHide: true });
    cur.proc = proc; cur.status = 'starting'; ev('state', state());
    let buf = '';
    const onData = d => {
      buf += d.toString('utf8');
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1);
        log(line);
        if (/Done \(\d/.test(line)) { cur.status = 'running'; ev('state', state()); }
        const m = line.match(/Domain assigned: ([a-z0-9.-]+\.[a-z]{2,})|hosted on domain \[?([a-z0-9.-]+\.[a-z]{2,})/i);
        if (m) { cur.addr = m[1] || m[2]; ev('state', state()); D.onAddress?.(id, cur.addr); }
        const j = line.match(/: (\w{3,16}) joined the game/), l = line.match(/: (\w{3,16}) left the game/);
        if (j) { cur.players.add(j[1]); ev('state', state()); }
        if (l) { cur.players.delete(l[1]); ev('state', state()); }
      }
    };
    proc.stdout.on('data', onData); proc.stderr.on('data', onData);
    proc.on('close', code => {
      log(`[OneLauncher] Сервер остановлен (код ${code})`);
      const was = cur; cur = { ...was, proc: null, status: 'stopped', players: new Set(), addr: null };
      ev('state', state()); D.onAddress?.(id, null);
    });
  } catch (e) { cur.status = 'stopped'; ev('state', state()); throw e; }
  return state();
}
function command(text) { if (cur?.proc) { cur.proc.stdin.write(String(text).replace(/\n/g, ' ') + '\n'); log('> ' + text); } }
function stop() {
  if (!cur?.proc) return state();
  cur.status = 'stopping'; ev('state', state());
  command('stop');
  const p = cur.proc;
  setTimeout(() => { try { if (!p.killed && p.exitCode === null) p.kill(); } catch {} }, 25000);
  return state();
}
function state() { return cur ? { id: cur.id, status: cur.status, addr: cur.addr, players: [...cur.players], running: !!cur.proc } : { status: 'stopped' }; }
function logOf(id) { return cur && cur.id === id ? cur.log : []; }
function settings(id) { const dir = sdir(id); const p = props(dir); return { exists: fs.existsSync(path.join(dir, 'server.properties')), maxPlayers: +p['max-players'] || 10, difficulty: p.difficulty || 'normal', pvp: p.pvp !== 'false', hasWorld: fs.existsSync(path.join(dir, 'world', 'level.dat')) }; }
function killAll() { try { cur?.proc?.kill(); } catch {} }

module.exports = { init, start, stop, command, state, logOf, settings, killAll, dir: sdir };
