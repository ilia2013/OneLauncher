const { app, BrowserWindow, ipcMain, dialog, shell, Menu, protocol, net, clipboard, nativeImage, nativeTheme } = require('electron');
const crypto = require('crypto');

// olimg:// отдаёт картинки с Modrinth/CurseForge через кэш на диске
protocol.registerSchemesAsPrivileged([{ scheme: 'olimg', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
const fs = require('fs');
const path = require('path');
const { getJSON, download, pool } = require('./net');
const { ensureJava, javaMajor } = require('./java');
const content = require('./content');
// тяжёлые модули грузим только когда они нужны: лаунчер стартует быстрее
const lazy = name => { let m; return new Proxy({}, { get: (_, k) => (m ||= require(name))[k] }); };
const agent = lazy('./agent');
const share = lazy('./share');
const doctor = lazy('./doctor');
const friends = require('./friends');
const extras = require('./extras');
const ygg = require('./yggdrasil');
const srv = require('./server');
const four = require('./four');
const discord = require('./discord');
const gpu = require('./gpu');
const windows = require('./windows');
const accounts = require('./accounts');
const lastStart = new Map(); // id -> время последнего запуска, чтобы найти свежий отчёт о краше

// Пути и настройки
const ROOT = path.join(app.getPath('appData'), '.onelauncher');
const DATA = path.join(ROOT, 'data');           // общие assets/libraries/versions/runtime
const INSTANCES = path.join(ROOT, 'instances');
const TMP = path.join(ROOT, 'tmp');
const SETTINGS_FILE = path.join(ROOT, 'settings.json');
[ROOT, DATA, INSTANCES, TMP].forEach(d => fs.mkdirSync(d, { recursive: true }));

const DEFAULTS = { username: 'Player', ramMin: 0, ramMax: 0, javaPath: '', jvmArgs: '', cfApiKey: '', width: 1280, height: 720, fullscreen: false, closeOnLaunch: false, accent: '#1bd96a', claudeKey: '', aiModel: 'claude-sonnet-5-5', autoFix: false, discordId: '', applyProfile: true, gpuHigh: true, clips: false, uiTheme: 'dark', iconTheme: 'auto', cat: { on: false, wall: 'trails', opacity: 100, fit: 'fit' }, instSort: 'recent', statusBar: true, lockToolbars: false, showConsole: false, showConsoleError: true, autoCloseConsole: false, editOnDoubleClick: false, showGameTime: true, showGlobalTime: true, collapsed: [], consoleFont: 'Consolas', consoleSize: 10, clipKey: 'F8', clipLen: 60 };
const readJSON = (f, def) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return def; } };
const writeJSON = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v, null, 2)); };
extras.init(ROOT, readJSON, writeJSON);
content.initMetaCache(path.join(ROOT, 'cache', 'jarmeta.json'));
// ключ CurseForge по умолчанию (свой ключ из настроек важнее)
const BUILTIN_CF_KEY = '$2a$10$BenzcYd03klQgCrYJE3jnOLAByKLORUoeyKS/jAVHNfEQmsk/R7A6';
const getSettings = () => ({ ...DEFAULTS, ...readJSON(SETTINGS_FILE, {}) });
const cfKey = () => getSettings().cfApiKey || BUILTIN_CF_KEY;
accounts.init(path.join(ROOT, 'accounts.json'), readJSON, writeJSON, getSettings().username);
// светлая или тёмная рамка окон Windows под тему лаунчера
const LIGHT_THEMES = new Set(['bright', 'light', 'paper', 'w_axolotl', 'w_babybee']);
const applyNativeTheme = () => { nativeTheme.themeSource = LIGHT_THEMES.has(getSettings().uiTheme) ? 'light' : 'dark'; };
applyNativeTheme();

let win;
const running = new Map(); // id -> child process
const send = (ch, payload) => windows.broadcast(ch, payload);
const focusWin = () => windows.focused() || win;

// Сборки
const instDir = id => path.join(INSTANCES, id);
const gameDir = id => path.join(instDir(id), 'minecraft');
const instFile = id => path.join(instDir(id), 'instance.json');
const loadInst = id => readJSON(instFile(id), null);
// любое изменение сборки видят все окна (главное окно, окно сборки)
let instChangedT = null;
const instChanged = () => { clearTimeout(instChangedT); instChangedT = setTimeout(() => send('instances:changed', null), 250); };
const saveInst = inst => { writeJSON(instFile(inst.id), inst); instChanged(); };

function listInstances() {
  return fs.readdirSync(INSTANCES)
    .map(id => loadInst(id)).filter(Boolean)
    .map(i => ({ ...i, running: running.has(i.id) }))
    .sort((a, b) => (b.lastPlayed || b.created || 0) - (a.lastPlayed || a.created || 0));
}

function makeId(name) {
  const base = (name || 'instance').toLowerCase().replace(/[^a-z0-9а-яёіїє_-]+/gi, '-').replace(/^-|-$/g, '') || 'instance';
  let id = base, n = 2;
  while (fs.existsSync(instDir(id))) id = `${base}-${n++}`;
  return id;
}

function copyIcon(id, src) {
  const dest = path.join(instDir(id), 'icon' + path.extname(src));
  fs.mkdirSync(instDir(id), { recursive: true });
  fs.copyFileSync(src, dest);
  return 'file://' + dest.replace(/\\/g, '/') + '?' + Date.now();
}

function createInstance({ name, mcVersion, loader = 'vanilla', loaderVersion = null, icon = null, iconPath = null, group = '' }) {
  const id = makeId(name);
  for (const d of ['mods', 'resourcepacks', 'shaderpacks', 'saves', 'screenshots']) fs.mkdirSync(path.join(gameDir(id), d), { recursive: true });
  if (iconPath) icon = copyIcon(id, iconPath);
  const inst = { id, name: name || `Minecraft ${mcVersion}`, mcVersion, loader, loaderVersion, icon, group, created: Date.now(), playTime: 0, content: {} };
  saveInst(inst);
  if (getSettings().applyProfile) { try { four.profileApply(id, { force: false }); } catch {} }
  return inst;
}

function zipIcon(file, entry) {
  try { const AdmZip = require('adm-zip'); const e = new AdmZip(file).getEntry(entry); if (e && e.header.size < 600000) return { icon: 'data:image/png;base64,' + e.getData().toString('base64') }; } catch {}
  return null;
}
function dirIcon(file) { return fs.existsSync(file) ? { icon: 'file://' + file.replace(/\\/g, '/') } : null; }

// Версии и загрузчики
let manifestCache;
async function mcManifest() {
  if (manifestCache) return manifestCache;
  const cacheFile = path.join(DATA, 'cache', 'version_manifest_v2.json');
  try {
    manifestCache = await getJSON('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
    writeJSON(cacheFile, manifestCache);
  } catch (e) {
    manifestCache = readJSON(cacheFile, null);
    if (!manifestCache) throw e;
  }
  return manifestCache;
}

async function vanillaJson(mcVersion) {
  const cacheFile = path.join(DATA, 'cache', 'json', `${mcVersion}.json`);
  const cached = readJSON(cacheFile, null);
  if (cached) return cached;
  const m = await mcManifest();
  const v = m.versions.find(x => x.id === mcVersion);
  if (!v) throw new Error('Версия не найдена: ' + mcVersion);
  const json = await getJSON(v.url);
  writeJSON(cacheFile, json);
  return json;
}

const LOADER_META = {
  fabric: { list: mc => `https://meta.fabricmc.net/v2/versions/loader/${mc}`, profile: (mc, l) => `https://meta.fabricmc.net/v2/versions/loader/${mc}/${l}/profile/json` },
  quilt: { list: mc => `https://meta.quiltmc.org/v3/versions/loader/${mc}`, profile: (mc, l) => `https://meta.quiltmc.org/v3/versions/loader/${mc}/${l}/profile/json` },
};

// Forge и NeoForge: списки версий и установщики с их maven
let forgeMeta = null;
async function forgeVersions(mc) {
  forgeMeta ||= await getJSON('https://files.minecraftforge.net/net/minecraftforge/forge/maven-metadata.json');
  const promos = (await getJSON('https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json').catch(() => ({ promos: {} }))).promos;
  const rec = promos[`${mc}-recommended`], latest = promos[`${mc}-latest`];
  return (forgeMeta[mc] || []).slice().reverse().map(full => {
    const v = full.slice(mc.length + 1);
    return { version: v, stable: v === rec || (!rec && v === latest) };
  });
}
async function neoforgeVersions(mc) {
  const [, minor, patch = '0'] = mc.split('.');
  if (!minor || +minor < 20 || mc === '1.20.1') return [];
  const prefix = `${minor}.${patch}.`;
  const r = await getJSON('https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge');
  const list = (r.versions || []).filter(v => v.startsWith(prefix)).reverse();
  const stable = list.find(v => !/beta|alpha/.test(v));
  return list.map(v => ({ version: v, stable: v === stable }));
}
function installerUrl(loader, mc, v) {
  if (loader === 'forge') return `https://maven.minecraftforge.net/net/minecraftforge/forge/${mc}-${v}/forge-${mc}-${v}-installer.jar`;
  return `https://maven.neoforged.net/releases/net/neoforged/neoforge/${v}/neoforge-${v}-installer.jar`;
}

async function loaderVersions(loader, mc) {
  if (loader === 'forge') return forgeVersions(mc);
  if (loader === 'neoforge') return neoforgeVersions(mc);
  const meta = LOADER_META[loader];
  if (!meta) return [];
  const list = await getJSON(meta.list(mc));
  return list.map(x => ({ version: x.loader.version, stable: x.loader.stable !== false && !/beta|pre/i.test(x.loader.version) }));
}

// Возвращает id кастомной версии (для MCLC version.custom) или null для ванили
async function ensureLoader(inst) {
  if (inst.loader === 'vanilla') return null;
  if (inst.loader === 'forge' || inst.loader === 'neoforge') {
    if (!inst.loaderVersion) {
      const vs = await loaderVersions(inst.loader, inst.mcVersion);
      if (!vs.length) throw new Error(`${inst.loader === 'forge' ? 'Forge' : 'NeoForge'} не поддерживает Minecraft ${inst.mcVersion}`);
      inst.loaderVersion = (vs.find(v => v.stable) || vs[0]).version;
      saveInst(inst);
    }
    const file = path.join(DATA, 'installers', `${inst.loader}-${inst.mcVersion}-${inst.loaderVersion}-installer.jar`);
    if (!fs.existsSync(file)) await download(installerUrl(inst.loader, inst.mcVersion, inst.loaderVersion), file);
    return { forge: file };
  }
  const meta = LOADER_META[inst.loader];
  if (!meta) throw new Error('Загрузчик не поддерживается: ' + inst.loader);
  if (!inst.loaderVersion) {
    const vs = await loaderVersions(inst.loader, inst.mcVersion);
    if (!vs.length) throw new Error(`${inst.loader} не поддерживает Minecraft ${inst.mcVersion}`);
    inst.loaderVersion = (vs.find(v => v.stable) || vs[0]).version;
    saveInst(inst);
  }
  // профиль уже скачан: запуск без сети и без ожидания
  const known = `${inst.loader}-loader-${inst.loaderVersion}-${inst.mcVersion}`;
  if (fs.existsSync(path.join(DATA, 'versions', known, `${known}.json`))) return { custom: known };
  const profile = await getJSON(meta.profile(inst.mcVersion, inst.loaderVersion));
  const file = path.join(DATA, 'versions', profile.id, `${profile.id}.json`);
  if (!fs.existsSync(file)) writeJSON(file, profile);
  return { custom: profile.id };
}

// Запуск
async function launch(id, extra = {}) {
  if (running.has(id)) throw new Error('Сборка уже запущена');
  const inst = loadInst(id);
  const s = getSettings();
  if (s.showConsole && !extra.safe) { try { openWin('inst', `${id}/log`); } catch {} }
  // Журнал запуска: всё, что видно в консоли, пишется ещё и в файл logs/<сборка>.log — его можно отправить другу
  const LOGS = path.join(ROOT, 'logs');
  fs.mkdirSync(LOGS, { recursive: true });
  const logFile = path.join(LOGS, `${id}.log`);
  if (!extra.safe) { try { if (fs.existsSync(logFile)) fs.renameSync(logFile, path.join(LOGS, `${id}.prev.log`)); } catch {} }
  const logOut = fs.createWriteStream(logFile, { flags: 'a' });
  const t0 = Date.now();
  // логи игры отправляем в окно пачками раз в 250 мс: моды пишут тысячи строк, и по одной они забивали лаунчер
  let logBuf = [], logTimer = null;
  const flushLog = () => { logTimer = null; if (logBuf.length) { const d = logBuf.join('\n'); logBuf = []; send('launch:event', { id, kind: 'log', data: d }); } };
  const ev = (kind, data) => {
    if (kind === 'log') {
      const t = String(data);
      try { logOut.write(t.replace(/\n?$/, '\n')); } catch {}
      logBuf.push(t);
      if (!logTimer) logTimer = setTimeout(flushLog, 250);
      return;
    }
    flushLog();
    send('launch:event', { id, kind, data });
  };
  const step = text => { const line = `[OneLauncher +${((Date.now() - t0) / 1000).toFixed(1)}с] ${text}`; ev('log', line); };
  const stepStatus = text => { ev('status', text); step(text); };
  try {
    return await launchInner(id, extra, inst, s, ev, step, stepStatus, logOut, t0, logFile);
  } catch (e) {
    step(`ОШИБКА: ${e.message}`);
    step(`Журнал сохранён: ${logFile}`);
    logOut.end();
    throw e;
  }
}

async function launchInner(id, extra, inst, s, ev, step, stepStatus, logOut, t0, logFile) {
  const os = require('os');
  if (!extra.safe) {
    step(`OneLauncher ${APP_VERSION} · ${os.type()} ${os.release()} ${os.arch()} · ОЗУ ${Math.round(os.totalmem() / 1073741824)} ГБ (свободно ${Math.round(os.freemem() / 1073741824)} ГБ) · процессор ${os.cpus()[0]?.model || '?'} × ${os.cpus().length}`);
    const gl = await gpu.list(app);
    step(`Видеокарта: ${gl.length ? gl.map(g => g.name).join(' + ') : (await gpuName()) || 'не определена'}`);
    step(`Сборка «${inst.name}»: Minecraft ${inst.mcVersion}, ${({ vanilla: 'без модов', fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge' })[inst.loader] || inst.loader}${inst.loaderVersion ? ' ' + inst.loaderVersion : ''}`);
    try { const md = path.join(gameDir(id), 'mods'); if (inst.loader !== 'vanilla' && fs.existsSync(md)) { const all = fs.readdirSync(md); step(`Модов: ${all.filter(f => f.endsWith('.jar')).length} включено, ${all.filter(f => f.endsWith('.disabled')).length} выключено`); } } catch {}
    if (extra.join) step(`Сразу подключаюсь к ${extra.join}`);
  } else step('Безопасный режим: стандартная Java без своих флагов и без скинов, проверка файлов Java');
  if (inst.pack?.featured && !extra.safe) {
    const fp = (featuredCache?.list || readJSON(path.join(__dirname, 'featured.json'), [])).find(x => x.id === inst.pack.featured);
    if (fp && fp.version === inst.pack.version && applyFeaturedExtras(id, fp)) step(`Сборка ${fp.version}: включены настройки графики и шейдер этой версии`);
  }
  stepStatus('Подготовка: описание версии игры…');

  const vjson = await vanillaJson(inst.mcVersion);
  const needJava = vjson.javaVersion?.majorVersion || 8;
  let javaPath = extra.safe ? '' : (inst.javaPath || s.javaPath || '').trim();
  // своя Java из настроек: проверяем, что она есть и подходит этой версии Minecraft
  if (javaPath) {
    const m = fs.existsSync(javaPath) ? javaMajor(javaPath) : null;
    const bad = !fs.existsSync(javaPath) ? 'не найдена' : m && (m < needJava || (needJava === 8 && m >= 17 && inst.loader === 'forge')) ? `версии ${m}, а нужна ${needJava}` : null;
    if (bad) { ev('log', `[OneLauncher] Java из настроек (${javaPath}) ${bad}. Беру подходящую Java автоматически\n`); javaPath = ''; }
  }
  if (!javaPath) {
    stepStatus(`Проверяю Java ${needJava}${extra.safe ? ' (сверяю все файлы)' : ''}…`);
    javaPath = await ensureJava(DATA, vjson.javaVersion?.component, p => ev('progress', p), { repair: !!extra.safe });
    step(`Java: встроенная ${vjson.javaVersion?.component || 'jre-legacy'}, версия ${javaMajor(javaPath) || needJava} · ${javaPath}`);
  } else step(`Java из настроек: ${javaPath} (версия ${javaMajor(javaPath) || 'неизвестна'})`);
  // ноутбук с двумя видеокартами: просим Windows запускать игру на мощной
  const gpus = await gpu.list(app);
  const strong = gpus.find(gpu.isDiscrete);
  if (process.platform === 'win32' && strong && gpus.length > 1) {
    if (s.gpuHigh === false) step('Видеокарта для игры: выбирает Windows (в настройках лаунчера выключено «Игра на мощной видеокарте»)');
    else step(await gpu.preferHigh(javaPath) ? `Видеокарта для игры: ${strong.name} (Windows → «Высокая производительность» для Java)` : 'Не получилось назначить игре мощную видеокарту, сделай это в Параметрах Windows → Дисплей → Графика');
  }
  stepStatus('Проверяю загрузчик модов…');
  const loaderInfo = (await ensureLoader(inst)) || {};
  const custom = loaderInfo.custom;
  // аккаунт: свой у сборки или по умолчанию (Ely.by или офлайн-ник)
  stepStatus('Проверяю аккаунт…');
  const acc = await accounts.forLaunch(inst.account && accounts.get(inst.account) ? inst.account : null);
  const nick = (acc?.name || s.username || 'Player').trim();
  const { Client, Authenticator } = require('minecraft-launcher-core');
  let authorization = Authenticator.getAuth(nick);
  const agentArgs = [];
  const skin = extras.skinGet();
  const fSkins = friends.friendSkins();
  if (acc?.type === 'elyby') {
    // Ely.by: игра входит под этим аккаунтом, скин берётся с ely.by и его видят все на серверах с Ely.by
    step(`Аккаунт: ${acc.name} (Ely.by)`);
    authorization = { access_token: acc.accessToken, client_token: acc.clientToken, uuid: acc.uuid, name: acc.name, user_properties: '{}', meta: { type: 'mojang', demo: false } };
    try {
      const jar = await ygg.ensureInjector(path.join(ROOT, 'tools'), require('./net'));
      agentArgs.push(`-javaagent:${jar}=ely.by`);
    } catch (e) { ev('log', `[OneLauncher] Модуль Ely.by не скачался: ${e.message}\n`); }
  } else if (!extra.safe && ((skin && skin.inGame) || fSkins.length)) {
    step(`Аккаунт: ${nick} (офлайн)`);
    try {
      stepStatus('Подключаю скины…');
      const jar = await ygg.ensureInjector(path.join(ROOT, 'tools'), require('./net'));
      await ygg.start();
      for (const f of fSkins) if (f.nick && f.nick.toLowerCase() !== nick.toLowerCase()) ygg.setPlayer(f.nick, f.file, f.model);
      authorization = ygg.setPlayer(nick, skin && skin.inGame ? extras.skinPath() : null, skin?.model);
      agentArgs.push(`-javaagent:${jar}=${ygg.apiRoot()}`, '-Dauthlibinjector.noShowServerName', '-Dauthlibinjector.disableHttpd');
    } catch (e) { ev('log', `[OneLauncher] Скин не подключился: ${e.message}\n`); }
  } else step(`Аккаунт: ${nick} (офлайн)`);

  const ramMax = inst.ramMax || s.ramMax || autoRam();
  // размер окна игры: свой у сборки (как «Переопределить» в Prism) или общий
  const wnd = inst.window && inst.window.override ? { fullscreen: !!inst.window.fullscreen, width: +inst.window.width || s.width, height: +inst.window.height || s.height } : { fullscreen: !!s.fullscreen, width: s.width, height: s.height };
  const client = new Client();
  const javaVer = vjson.javaVersion?.majorVersion || 8;
  const opts = {
    authorization,
    root: DATA,
    javaPath,
    version: { number: inst.mcVersion, type: vjson.type || 'release', ...(custom ? { custom } : {}) },
    ...(loaderInfo.forge ? { forge: loaderInfo.forge } : {}),
    // одинаковые -Xms и -Xmx: Java не растягивает память во время игры, меньше подлагиваний
    // стартовая память небольшая: Java не забирает сразу всё, игра стартует быстрее и не падает на слабых ПК
    memory: { max: `${ramMax}M`, min: `${extra.safe ? 512 : inst.ramMin || s.ramMin || Math.min(ramMax, 2048)}M` },
    window: wnd.fullscreen ? { fullscreen: true } : { width: wnd.width, height: wnd.height },
    customArgs: extra.safe ? ['-Dfile.encoding=UTF-8'] : [...agentArgs, ...(inst.jvmArgs || s.jvmArgs || smartJvm(javaVer, ramMax)).split(/\s+/).filter(Boolean)],
    // cwd = папка сборки: многие моды (FancyMenu и др.) пишут файлы по относительным путям
    overrides: { gameDirectory: gameDir(id), cwd: gameDir(id), maxSockets: 32, detached: false },
  };
  // сразу зайти к другу на сервер
  if (extra.join) {
    const [host, port] = String(extra.join).trim().split(':');
    if (hasQuickPlay(inst.mcVersion)) opts.quickPlay = { type: 'multiplayer', identifier: port ? `${host}:${port}` : host };
    else opts.customLaunchArgs = ['--server', host, '--port', port || '25565'];
  }

  step(`Память: до ${ramMax} МБ (старт ${opts.memory.min}) · окно ${wnd.fullscreen ? 'на весь экран' : `${wnd.width}×${wnd.height}`}`);
  step(`Настройки Java: ${opts.customArgs.filter(a => !a.startsWith('-javaagent')).join(' ') || 'стандартные'}`);
  step(agentArgs.length ? 'Скины: подключены (свой и друзей)' : 'Скины: выключены');
  let lastTask = '', windowShown = false, gameReady = false;
  client.on('progress', p => {
    ev('progress', { task: translateTask(p.type), current: p.task, total: p.total });
    if (p.type !== lastTask) { lastTask = p.type; step(`Проверяю файлы: ${translateTask(p.type)} (${p.total})`); }
  });
  client.on('debug', d => { const t = String(d); if (/Launching with arguments|Using Java|Attempting to download|Failed|Error|error/i.test(t) || t.length < 200) ev('log', t); });
  const tail = [];
  let gpuSeen = false;
  client.on('data', d => {
    const line = String(d);
    ev('log', line);
    if (!gpuSeen) {
      const r = gpu.rendererFromLog(line);
      if (r) {
        gpuSeen = true;
        step(`Игра работает на видеокарте: ${r}`);
        if (gpu.isIntegratedName(r) && gpus.some(gpu.isDiscrete)) { step('Это встроенная видеокарта, а в ноутбуке есть мощная: FPS будет низким'); ev('gpuwarn', { now: r, strong: gpus.find(gpu.isDiscrete).name }); }
      }
    }
    tail.push(line); if (tail.length > 400) tail.shift();
    if (!windowShown && /Backend library|LWJGL version|Setting user|OpenAL initialized|Created: \d+x\d+/.test(line)) { windowShown = true; step(`Игра загружается, окно открылось через ${((Date.now() - t0) / 1000).toFixed(1)} с от нажатия «Играть»`); }
    if (/Sound engine started|Loaded \d+ recipes|Reloading ResourceManager/.test(line) && !gameReady) { gameReady = true; step(`Игра готова через ${((Date.now() - t0) / 1000).toFixed(1)} с`); }
    // e4mc пишет в лог публичный адрес открытого мира
    const m = line.match(/Domain assigned: ([a-z0-9.-]+\.[a-z]{2,})|hosted on domain \[([a-z0-9.-]+\.[a-z]{2,})\]/i);
    if (m) { ev('host', m[1] || m[2]); hostForFriends(inst, id, m[1] || m[2]); }
    if (/no longer publicly hosted/i.test(line)) { ev('host', null); friends.publish({ st: 'playing', addr: null, code: null }); }
  });

  stepStatus(loaderInfo.forge ? `Загрузка файлов и установка ${inst.loader === 'forge' ? 'Forge' : 'NeoForge'} (первый запуск — пара минут)…` : 'Проверяю файлы игры…');
  const started = Date.now();
  lastStart.set(id, started);
  const proc = await client.launch(opts);
  if (!proc) throw new Error('Не удалось запустить игру, подробности в консоли.');
  running.set(id, proc);
  step(`Java запущена (процесс ${proc.pid}), жду окно игры…`);
  ev('status', 'Игра загружается…');
  // игре чуть больше приоритета процессора, чем фоновым программам
  ev('started', null);
  discord.setActivity({ details: inst.name, state: `Minecraft ${inst.mcVersion}${inst.loader !== 'vanilla' ? ' · ' + ({ fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge' })[inst.loader] : ''}`, start: started });
  clipsOn(true);
  const packInfo = { n: inst.name, v: inst.mcVersion, l: inst.loader };
  friends.publish({ st: 'playing', pack: packInfo, addr: null, code: null });
  send('perf:game', true);

  if (s.closeOnLaunch) win?.minimize();

  proc.on('close', code => {
    running.delete(id);
    if (!running.size) friends.publish({ st: 'online', pack: null, addr: null, code: null });
    const cur = loadInst(id);
    if (cur) { cur.playTime = (cur.playTime || 0) + (Date.now() - started); cur.lastPlayed = Date.now(); saveInst(cur); }
    try { extras.sessionAdd({ id, name: cur?.name || inst.name, start: started, end: Date.now() }); } catch {}
    // копия миров после игры, в фоне: запуск не ждёт архивации
    if (cur?.autoBackup) setTimeout(() => extras.autoBackup(id, path.join(gameDir(id), 'saves')).catch(() => {}), 3000);
    let info = null;
    if (code) { try { info = analyzeCrash(gameDir(id), started); } catch {} }
    const mins = Math.round((Date.now() - started) / 60000);
    const why = code ? explainExit(tail.join('\n'), code) : null;
    step(code ? `Игра закрылась с ошибкой, код ${code}${EXIT_CODES[code] ? ` (${EXIT_CODES[code]})` : ''}` : `Игра закрыта нормально${mins ? `, сыграно ${mins} мин` : ''}`);
    if (why) step(`Похоже, причина: ${why}`);
    if (info?.file) step(`Отчёт о краше: ${info.file}`);
    if (code) step(`Журнал сохранён: ${logFile}. Его можно отправить другу или мне`);
    setTimeout(() => { try { logOut.end(); } catch {} }, 200);
    // Java упала сразу при старте (флаги, память, агент скинов): один раз пробуем безопасный запуск
    if (code && !extra.safe && !info?.file && Date.now() - started < 45000 && !extra.noRetry) {
      ev('log', '[OneLauncher] Игра не запустилась, пробую ещё раз в безопасном режиме: проверяю файлы Java, стандартные настройки, без скинов\n');
      ev('status', 'Пробую запустить в безопасном режиме…');
      launch(id, { ...extra, safe: true }).catch(e => ev('closed', { code, reason: e.message, crash: null }));
      send('perf:game', running.size > 0);
      return;
    }
    ev('closed', { code, reason: why || EXIT_CODES[code] || null, crash: info });
    // окно консоли как в Prism: показать при краше, спрятать после нормального выхода
    try {
      const cs = getSettings();
      if (code && cs.showConsoleError) openWin('inst', `${id}/log`);
      else if (!code && cs.autoCloseConsole) windows.byKey.get('inst:' + id)?.close();
    } catch {}
    send('perf:game', running.size > 0);
    if (!running.size) { discord.setActivity(null); clipsOn(false); }
    if (s.closeOnLaunch) win?.restore();
  });
}

// Понятное объяснение частых ошибок по последним строкам вывода игры
function explainExit(text, code) {
  const R = [
    [/Could not reserve enough space|Could not allocate|insufficient memory for the Java Runtime|Native memory allocation .* failed|paging file is too small/i, 'компьютеру не хватило памяти для Java. Уменьши память в настройках сборки (например, до 3 ГБ) и закрой браузер'],
    [/java\.lang\.OutOfMemoryError/i, 'игре не хватило выделенной памяти. Увеличь память в настройках сборки'],
    [/UnsupportedClassVersionError|has been compiled by a more recent version of the Java Runtime/i, 'неподходящая версия Java. Очисти «Путь к Java» в настройках, лаунчер возьмёт правильную сам'],
    [/Unrecognized VM option|Error: Could not create the Java Virtual Machine|Error occurred during initialization of VM/i, 'Java не приняла настройки запуска. Очисти «Аргументы JVM» в настройках'],
    [/WGL: The driver does not appear to support OpenGL|Pixel format not accelerated|GLFW error 65542|GLFW error 65543|OpenGL 3\.2|Couldn't set pixel format/i, 'видеодрайвер не поддерживает OpenGL. Обнови драйвер видеокарты с сайта NVIDIA, AMD или Intel'],
    [/Incompatible mods? found|Mod resolution failed|requires .* which is missing|Missing or unsupported mandatory dependencies/i, 'моды несовместимы или не хватает нужного мода. Подробности в журнале выше'],
    [/Mixin apply .* failed|MixinApplyError|InvalidInjectionException/i, 'один из модов сломался при загрузке (ошибка Mixin). Обычно помогает обновить моды'],
    [/authlib-injector|javaagent/i, 'не запустился модуль скинов. Выключи «Показывать в игре» на странице скинов'],
    [/Access is denied|AccessDeniedException|being used by another process/i, 'файл занят или заблокирован, часто антивирусом. Добавь папку .onelauncher в исключения антивируса'],
  ];
  for (const [re, t] of R) if (re.test(text)) return t;
  if (code === 3221225477 || code === -1073741819) return 'Java упала внутри драйвера или из-за антивируса. Обнови драйвер видеокарты, отключи оверлеи (Discord, MSI Afterburner)';
  return null;
}

function translateTask(t) {
  return ({ assets: 'Ресурсы', 'assets-copy': 'Копирование ресурсов', natives: 'Нативные библиотеки', classes: 'Библиотеки', 'classes-custom': 'Библиотеки загрузчика', 'classes-maven-custom': 'Библиотеки загрузчика' })[t] || t;
}

// Память по умолчанию: от объёма ОЗУ компьютера
function autoRam() {
  const gb = require('os').totalmem() / 1073741824;
  return gb >= 31 ? 8192 : gb >= 15 ? 6144 : gb >= 7 ? 4096 : 2048;
}
// Флаги Java против фризов. Java 21+: поколенческий ZGC, паузы сборщика меньше миллисекунды.
// Старые версии: настроенный G1 с короткими паузами.
const FAST_JVM = '-XX:+UnlockExperimentalVMOptions -XX:+UseG1GC -XX:G1NewSizePercent=30 -XX:G1MaxNewSizePercent=40 -XX:G1ReservePercent=20 -XX:MaxGCPauseMillis=40 -XX:G1HeapRegionSize=16M -XX:G1MixedGCCountTarget=4 -XX:InitiatingHeapOccupancyPercent=15 -XX:+ParallelRefProcEnabled -XX:+DisableExplicitGC -XX:+PerfDisableSharedMem -Dfile.encoding=UTF-8';
function smartJvm(major, ram) {
  // Java 25+: компактные заголовки объектов, памяти на 10–20% меньше
  const compact = major >= 25 ? ' -XX:+UseCompactObjectHeaders' : '';
  const bigPc = require('os').totalmem() >= 15 * 1073741824;
  if (major >= 21 && ram >= 4096 && bigPc) return `-XX:+UseZGC${major < 23 ? ' -XX:+ZGenerational' : ''} -XX:+DisableExplicitGC -XX:+PerfDisableSharedMem -XX:+UseStringDeduplication${compact} -Dfile.encoding=UTF-8`;
  return FAST_JVM + compact;
}
let gpuCache = null;
async function gpuName() {
  if (gpuCache !== null) return gpuCache;
  try { const g = await app.getGPUInfo('basic'); const d = (g.gpuDevice || []).find(x => x.active) || (g.gpuDevice || [])[0]; gpuCache = d?.deviceString || g.auxAttributes?.glRenderer || ''; } catch { gpuCache = ''; }
  return gpuCache;
}

const EXIT_CODES = {
  3221225477: 'Java аварийно завершилась (ошибка доступа к памяти, 0xC0000005)',
  3221226505: 'Java аварийно завершилась (0xC0000409)',
  '-1073741819': 'Java аварийно завершилась (ошибка доступа к памяти, 0xC0000005)',
  1: 'Игра завершилась с ошибкой',
  '-805306369': 'Игра зависла и была закрыта',
};

// Разбираем отчёт о краше, чтобы показать понятную причину
function analyzeCrash(gdir, since) {
  const out = {};
  const newest = (dir, re) => {
    try {
      return fs.readdirSync(dir).filter(f => re.test(f)).map(f => ({ f: path.join(dir, f), t: fs.statSync(path.join(dir, f)).mtimeMs }))
        .filter(x => x.t >= since - 5000).sort((a, b) => b.t - a.t)[0]?.f || null;
    } catch { return null; }
  };
  const report = newest(path.join(gdir, 'crash-reports'), /\.txt$/);
  if (report) {
    const t = fs.readFileSync(report, 'utf8');
    out.file = report;
    out.description = (t.match(/^Description: (.*)$/m) || [])[1];
    const lines = t.split(/\r?\n/);
    const di = lines.findIndex(l => l.startsWith('Description:'));
    if (di >= 0) out.error = (lines.slice(di + 1).find(l => l.trim()) || '').trim();
    const causes = lines.filter(l => l.startsWith('Caused by:'));
    if (causes.length) out.cause = causes[causes.length - 1].replace('Caused by: ', '').trim();
    out.mods = (t.match(/Suspected Mods?: (.*)$/m) || [])[1];
  }
  const hs = newest(gdir, /^hs_err_pid\d+\.log$/);
  if (hs) {
    const t = fs.readFileSync(hs, 'utf8');
    out.file = out.file || hs;
    out.frame = (t.match(/^# Problematic frame:\r?\n# (.*)$/m) || [])[1];
  }
  return Object.keys(out).length ? out : null;
}
// IPC
const h = (ch, fn) => ipcMain.handle(ch, async (_e, ...a) => {
  try { return { ok: true, data: await fn(...a) }; }
  catch (err) { return { ok: false, error: err.message || String(err) }; }
});
// обработчик, после которого друзья получают обновлённый скин
const hs = (ch, fn) => h(ch, async (...a) => { const r = await fn(...a); skinChanged(); return r; });

h('settings:get', () => getSettings());

// ===== Окна (как в Prism: отдельные окна сборки, настроек и диалоги) =====
const WIN_SIZES = {
  inst: { width: 820, height: 560, minWidth: 600, minHeight: 400 },
  settings: { width: 800, height: 600, minWidth: 600, minHeight: 420 },
  new: { width: 820, height: 640, minWidth: 640, minHeight: 480 },
  download: { width: 1000, height: 640, minWidth: 720, minHeight: 480 },
  friends: { width: 760, height: 520, minWidth: 560, minHeight: 380 },
  ai: { width: 760, height: 600, minWidth: 560, minHeight: 420 },
  skins: { width: 720, height: 520, minWidth: 560, minHeight: 400 },
  log: { width: 760, height: 520, minWidth: 480, minHeight: 300 },
};
const WIN_TITLES = { settings: 'Настройки', new: 'Новая сборка', friends: 'Друзья', ai: 'Помощник', skins: 'Управление скинами', log: 'Журнал лаунчера' };
function openWin(kind, arg = '', opts = {}) {
  const size = WIN_SIZES[kind] || { width: 700, height: 500 };
  const modalKinds = new Set(['new', 'download', 'skins']);
  const parent = opts.parent || (modalKinds.has(kind) ? focusWin() : null);
  const inst = (kind === 'inst' || kind === 'download') ? loadInst(String(arg).split('/')[0]) : null;
  const title = kind === 'inst' ? `Окно консоли для ${inst?.name || arg}` : kind === 'download' ? `Скачать: ${inst?.name || ''}` : WIN_TITLES[kind] || 'OneLauncher';
  const key = kind === 'inst' ? 'inst:' + String(arg).split('/')[0] : modalKinds.has(kind) ? null : kind;
  return windows.create({ route: arg ? `${kind}/${arg}` : kind, key, parent, modal: modalKinds.has(kind), title, ...size });
}
ipcMain.handle('win:open', (e, kind, arg) => { try { openWin(String(kind), arg ? String(arg) : '', { parent: ['download', 'skins'].includes(kind) ? windows.fromSender(e.sender) : null }); return { ok: true, data: true }; } catch (err) { return { ok: false, error: err.message }; } });
ipcMain.handle('win:dialog', async (e, spec) => ({ ok: true, data: await windows.dialog(windows.fromSender(e.sender), spec || {}) }));
ipcMain.handle('win:spec', e => ({ ok: true, data: windows.specOf(e.sender) }));
ipcMain.handle('win:result', (e, v) => { windows.setResult(e.sender, v); return { ok: true, data: true }; });
ipcMain.handle('win:fit', (e, w, hh) => { windows.fit(e.sender, w, hh); return { ok: true, data: true }; });
ipcMain.handle('win:close', e => { windows.fromSender(e.sender)?.close(); return { ok: true, data: true }; });
ipcMain.handle('win:title', (e, t) => { windows.fromSender(e.sender)?.setTitle(String(t)); return { ok: true, data: true }; });

// ===== Аккаунты (Ely.by и офлайн) =====
// ник по умолчанию нужен друзьям и старым частям лаунчера
function syncNick() {
  const a = accounts.getDefault();
  const s = getSettings();
  if (a && s.username !== a.name) { writeJSON(SETTINGS_FILE, { ...s, username: a.name }); friends.setNick(a.name); }
  send('accounts:changed', accounts.list());
  return accounts.list();
}
h('accounts:list', () => accounts.list());
h('accounts:addEly', async (login, password, totp) => { const r = await accounts.addEly(login, password, totp); if (!r.needTotp) syncNick(); return r; });
h('accounts:addOffline', (name, allow) => { const r = accounts.addOffline(name, allow); syncNick(); return r; });
h('accounts:refresh', async id => { const r = await accounts.refresh(id); syncNick(); return r; });
h('accounts:remove', async id => { await accounts.remove(id); return syncNick(); });
h('accounts:setDefault', id => { accounts.setDefault(id); return syncNick(); });
h('accounts:move', (id, dir) => { accounts.move(id, dir); return syncNick(); });
h('accounts:register', () => { shell.openExternal('https://account.ely.by/register'); return true; });
h('accounts:elySkin', () => { shell.openExternal('https://ely.by/skins'); return true; });
h('settings:set', patch => {
  const s = { ...getSettings(), ...patch }; writeJSON(SETTINGS_FILE, s);
  if ('uiTheme' in patch) applyNativeTheme();
  send('settings:changed', s);
  if (patch.username) friends.setNick(patch.username.trim());
  if ('discordId' in patch) discord.configure(s.discordId);
  if ('clips' in patch || 'clipKey' in patch) clipsOn(running.size > 0);
  return s;
});

h('mc:versions', async () => (await mcManifest()).versions.map(v => ({ id: v.id, type: v.type, date: v.releaseTime })));
h('mc:loaderVersions', (loader, mc) => loaderVersions(loader, mc));

h('inst:list', () => listInstances());
h('inst:create', opts => createInstance(opts));
h('inst:update', (id, patch) => { const i = { ...loadInst(id), ...patch, id }; saveInst(i); return i; });
// ===== Общие папки: одни миры, ресурспаки и шейдеры на несколько сборок =====
// В сборке вместо папки ставится ссылка (junction) на общую папку. Моды общие только у сборок
// с той же версией игры и загрузчиком: мод под другую версию всё равно не запустится.
const SHARED = path.join(ROOT, 'shared');
const SHAREABLE = ['saves', 'resourcepacks', 'shaderpacks', 'mods'];
const sharedTarget = (inst, folder) => folder === 'mods' ? path.join(SHARED, 'mods', `${inst.loader}-${inst.mcVersion}`) : path.join(SHARED, folder);
const isLink = p => { try { return fs.lstatSync(p).isSymbolicLink(); } catch { return false; } };
function unlinkShared(id) { for (const f of SHAREABLE) { const p = path.join(gameDir(id), f); if (isLink(p)) fs.unlinkSync(p); } }
h('inst:share', (id, folder, on) => {
  if (!SHAREABLE.includes(folder)) throw new Error('Эту папку нельзя сделать общей');
  if (running.has(id)) throw new Error('Закрой игру перед изменением');
  const inst = loadInst(id);
  if (folder === 'mods' && inst.loader === 'vanilla') throw new Error('В сборке без загрузчика модов нет модов');
  const local = path.join(gameDir(id), folder), target = sharedTarget(inst, folder);
  fs.mkdirSync(target, { recursive: true });
  if (on && !isLink(local)) {
    // переносим то, что уже есть, в общую папку; совпадающие имена не перезаписываем
    if (fs.existsSync(local)) {
      for (const f of fs.readdirSync(local)) {
        let dst = path.join(target, f);
        if (fs.existsSync(dst)) { const ext = path.extname(f); dst = path.join(target, `${path.basename(f, ext)} (${inst.name})${ext}`); }
        if (!fs.existsSync(dst)) fs.cpSync(path.join(local, f), dst, { recursive: true });
      }
      fs.rmSync(local, { recursive: true, force: true });
    }
    fs.symlinkSync(target, local, 'junction');
  } else if (!on && isLink(local)) {
    fs.unlinkSync(local);
    fs.cpSync(target, local, { recursive: true });
  }
  inst.shared = { ...(inst.shared || {}), [folder]: !!on };
  saveInst(inst);
  return inst.shared;
});
h('inst:delete', id => { if (running.has(id)) throw new Error('Сначала закрой игру'); unlinkShared(id); fs.rmSync(instDir(id), { recursive: true, force: true }); return true; });
h('inst:copy', (id, opts = {}) => {
  const src = loadInst(id);
  const copy = createInstance({ ...src, name: (opts.name || src.name + ' (копия)').trim(), group: opts.group ?? src.group });
  fs.cpSync(gameDir(id), gameDir(copy.id), { recursive: true });
  const full = { ...src, id: copy.id, name: copy.name, group: copy.group, created: Date.now(), playTime: opts.keepTime ? src.playTime : 0, lastPlayed: null };
  if (opts.noSaves) fs.rmSync(path.join(gameDir(copy.id), 'saves'), { recursive: true, force: true });
  saveInst(full); return full;
});
// Ярлык сборки на рабочем столе (как «Создать ярлык» в Prism): двойной клик сразу запускает игру
h('inst:shortcut', id => {
  const inst = loadInst(id);
  if (process.platform !== 'win32') throw new Error('Ярлыки пока работают только в Windows');
  const file = path.join(app.getPath('desktop'), `${inst.name.replace(/[<>:"/\\|?*]/g, '_')}.lnk`);
  const args = app.isPackaged ? `--launch "${id}"` : `"${app.getAppPath()}" --launch "${id}"`;
  if (!shell.writeShortcutLink(file, 'create', { target: process.execPath, args, description: `Запустить ${inst.name} в OneLauncher`, icon: process.execPath, iconIndex: 0 })) throw new Error('Не получилось создать ярлык');
  return file;
});
// Экспорт сборки целиком в zip (как «Prism Launcher (zip)»)
h('inst:exportZip', async id => {
  const inst = loadInst(id);
  const r = await dialog.showSaveDialog(focusWin(), { defaultPath: `${inst.name.replace(/[<>:"/\\|?*]/g, '_')}.zip`, filters: [{ name: 'Архив сборки', extensions: ['zip'] }] });
  if (r.canceled) return null;
  const AdmZip = require('adm-zip');
  const z = new AdmZip();
  z.addFile('instance.json', Buffer.from(JSON.stringify({ ...inst, running: undefined }, null, 2)));
  z.addLocalFolder(gameDir(id), 'minecraft', f => !/(^|[\\/])(logs|crash-reports)([\\/]|$)|\.part$/.test(f));
  await new Promise((res, rej) => z.writeZip(r.filePath, e => (e ? rej(e) : res())));
  shell.showItemInFolder(r.filePath);
  return r.filePath;
});
// Удаление в корзину Windows (можно вернуть), как в Prism
h('inst:trash', async id => {
  if (running.has(id)) throw new Error('Сначала закрой игру');
  unlinkShared(id);
  try { await shell.trashItem(instDir(id)); } catch { fs.rmSync(instDir(id), { recursive: true, force: true }); }
  instChanged();
  return true;
});
h('inst:open', (id, sub = '') => { const p = path.join(gameDir(id), sub); fs.mkdirSync(p, { recursive: true }); return shell.openPath(p); });
h('inst:launch', (id, extra) => launch(id, extra || {}));
h('logs:reveal', id => { const f = path.join(ROOT, 'logs', `${id}.log`); return fs.existsSync(f) ? shell.showItemInFolder(f) : shell.openPath(path.join(ROOT, 'logs')); });
h('logs:read', id => { const f = path.join(ROOT, 'logs', `${id}.log`); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').slice(-400000) : ''; });

// друзья видят открытый мир, а код сборки помогает им поставить такую же
async function hostForFriends(inst, id, addr) {
  let code = null;
  try { const r = await share.makeCode(await withLoaderVersion(loadInst(id)), gameDir(id)); if (r.code.length <= 2400) code = r.code; } catch {}
  friends.publish({ st: 'hosting', pack: { n: inst.name, v: inst.mcVersion, l: inst.loader }, addr, code });
}
// ===== Новости Minecraft (тот же источник, что у официального лаунчера) =====
const MOJ = 'https://launchercontent.mojang.com';
let newsCache = null;
h('news:get', async () => {
  if (newsCache && Date.now() - newsCache.t < 30 * 60 * 1000) return newsCache.data;
  const { getJSON } = require('./net');
  const [n, p] = await Promise.all([getJSON(`${MOJ}/v2/news.json`).catch(() => ({ entries: [] })), getJSON(`${MOJ}/v2/javaPatchNotes.json`).catch(() => ({ entries: [] }))]);
  const img = o => (o && o.url ? MOJ + o.url : null);
  const news = (n.entries || [])
    .filter(x => /Java/.test(x.category) || (x.newsType || []).includes('Java'))
    .concat((n.entries || []).filter(x => x.category === 'Minecraft for Windows').slice(0, 6))
    .map(x => ({ id: x.id, title: x.title.trim(), text: x.text, date: x.date, tag: x.tag, category: x.category, image: img(x.newsPageImage) || img(x.playPageImage), card: img(x.playPageImage) || img(x.newsPageImage), link: x.readMoreLink }))
    .filter((x, i, arr) => arr.findIndex(y => y.title.toLowerCase() === x.title.toLowerCase()) === i)
    .sort((a, b) => (/Java/.test(b.category) - /Java/.test(a.category)) || String(b.date).localeCompare(String(a.date))).slice(0, 24);
  const patches = (p.entries || []).slice(0, 60).map(x => ({ id: x.id, title: x.title, version: x.version, type: x.type, date: x.date, image: img(x.image), path: x.contentPath, short: x.shortText }));
  const data = { news, patches };
  if (news.length || patches.length) newsCache = { t: Date.now(), data };
  return data;
});
h('news:patch', async rel => {
  if (!/^javaPatchNotes\/[\w.-]+\.json$/.test(rel)) throw new Error('Неверная ссылка');
  return (await require('./net').getJSON(`${MOJ}/v2/${rel}`)).body || '';
});

// ===== Обновление модов одной кнопкой =====
h('inst:checkUpdates', async id => {
  const inst = loadInst(id);
  if (inst.loader === 'vanilla') return [];
  const { sha1File, postJSON } = require('./net');
  const dir = path.join(gameDir(id), 'mods');
  if (!fs.existsSync(dir)) return [];
  const files = fs.readdirSync(dir).filter(f => /\.jar$/.test(f));
  const byHash = {};
  for (const f of files) { try { byHash[await sha1File(path.join(dir, f))] = f; } catch {} }
  const hashes = Object.keys(byHash);
  if (!hashes.length) return [];
  const loaders = inst.loader === 'quilt' ? ['quilt', 'fabric'] : [inst.loader];
  const [cur, next] = await Promise.all([
    postJSON('https://api.modrinth.com/v2/version_files', { hashes, algorithm: 'sha1' }),
    postJSON('https://api.modrinth.com/v2/version_files/update', { hashes, algorithm: 'sha1', loaders, game_versions: [inst.mcVersion] }),
  ]);
  const out = [];
  const projIds = new Set();
  for (const h of hashes) {
    const a = cur[h], b = next[h];
    if (!a || !b || a.id === b.id || new Date(b.date_published) <= new Date(a.date_published)) continue;
    const file = b.files.find(f => f.primary) || b.files[0];
    out.push({ file: byHash[h], projectId: b.project_id, from: a.version_number, to: b.version_number, versionId: b.id, url: file.url, filename: file.filename, sha1: file.hashes?.sha1 });
    projIds.add(b.project_id);
  }
  if (projIds.size) {
    const ps = await require('./net').getJSON(`https://api.modrinth.com/v2/projects?ids=${encodeURIComponent(JSON.stringify([...projIds]))}`).catch(() => []);
    for (const u of out) { const p = ps.find(x => x.id === u.projectId); if (p) { u.title = p.title; u.icon = p.icon_url; } }
  }
  return out.sort((a, b) => (a.title || a.file).localeCompare(b.title || b.file));
});
h('inst:applyUpdates', async (id, list) => {
  if (running.has(id)) throw new Error('Закрой игру перед обновлением модов');
  const inst = loadInst(id);
  const { download, safeJoin } = require('./net');
  const dir = path.join(gameDir(id), 'mods');
  let done = 0; const failed = [];
  for (const u of list) {
    send('pack:progress', { task: `Обновляю ${u.title || u.file}`, current: done, total: list.length });
    try {
      await download(u.url, safeJoin(dir, u.filename), { sha1: u.sha1 });
      if (u.filename !== u.file) fs.rmSync(safeJoin(dir, u.file), { force: true });
      const c = inst.content?.[u.projectId];
      if (c) Object.assign(c, { file: u.filename, version: u.to, versionId: u.versionId });
      done++;
    } catch { failed.push(u.title || u.file); }
  }
  saveInst(inst);
  send('pack:progress', null);
  return { done, failed };
});

// ===== Скриншоты из всех сборок =====
h('shots:all', () => {
  const out = [];
  for (const id of fs.existsSync(INSTANCES) ? fs.readdirSync(INSTANCES) : []) {
    let inst; try { inst = loadInst(id); } catch { continue; }
    const dir = path.join(gameDir(id), 'screenshots');
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      if (!/\.(png|jpe?g)$/i.test(f)) continue;
      const full = path.join(dir, f);
      try { const st = fs.statSync(full); out.push({ inst: id, instName: inst.name, name: f, path: full, url: require('url').pathToFileURL(full).href, mtime: st.mtimeMs, size: st.size }); } catch {}
    }
  }
  return out.sort((a, b) => b.mtime - a.mtime).slice(0, 300);
});
const insideInstances = f => path.resolve(f).startsWith(path.resolve(INSTANCES) + path.sep);
h('shots:copy', f => { if (!insideInstances(f)) throw new Error('Нет доступа'); clipboard.writeImage(nativeImage.createFromPath(f)); return true; });
h('shots:reveal', f => { if (insideInstances(f)) shell.showItemInFolder(f); });
h('shots:delete', async f => { if (!insideInstances(f)) throw new Error('Нет доступа'); await shell.trashItem(f); return true; });

// ===== Фон главной =====
const WALL_EXT = ['jpg', 'png', 'webp', 'gif', 'mp4', 'webm'];
const wallFile = () => WALL_EXT.map(e => path.join(ROOT, `wallpaper.${e}`)).find(f => fs.existsSync(f));
h('wall:get', () => { const f = wallFile(); return f ? { url: require('url').pathToFileURL(f).href + '?t=' + fs.statSync(f).mtimeMs, video: /\.(mp4|webm)$/.test(f) } : null; });
h('wall:pick', async kind => {
  const video = kind === 'video';
  const r = await dialog.showOpenDialog(focusWin(), { title: video ? 'Видео для фона' : 'Картинка для фона', filters: [video ? { name: 'Видео', extensions: ['mp4', 'webm'] } : { name: 'Картинки', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif'] }], properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return null;
  const ext = path.extname(r.filePaths[0]).slice(1).toLowerCase().replace('jpeg', 'jpg');
  if (!WALL_EXT.includes(ext)) throw new Error('Такой формат не подходит');
  if (fs.statSync(r.filePaths[0]).size > (video ? 300e6 : 30e6)) throw new Error(video ? 'Видео больше 300 МБ' : 'Картинка больше 30 МБ');
  const old = wallFile(); if (old) fs.rmSync(old, { force: true });
  fs.copyFileSync(r.filePaths[0], path.join(ROOT, `wallpaper.${ext}`));
  return true;
});
h('wall:reset', () => { const f = wallFile(); if (f) fs.rmSync(f, { force: true }); return true; });
h('ui:zoom', z => { const f = Math.min(1.5, Math.max(0.75, +z || 1)); if (win) win.webContents.setZoomFactor(f); return f; });

// ===== Скины =====
h('skin:get', () => extras.skinGet());
hs('skin:pick', async () => {
  const r = await dialog.showOpenDialog(focusWin(), { title: 'Выбери скин', filters: [{ name: 'Скин Minecraft', extensions: ['png'] }], properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return extras.skinGet();
  return extras.skinFromFile(r.filePaths[0]);
});
hs('skin:nick', async nick => {
  const { getJSON, download } = require('./net');
  const fetchBuf = async url => { const tmp = path.join(app.getPath('temp'), `ol-skin-${Date.now()}.png`); await download(url, tmp); const b = fs.readFileSync(tmp); fs.rmSync(tmp, { force: true }); return b; };
  return extras.skinFromNick(String(nick).trim(), getJSON, fetchBuf);
});
hs('skin:meta', meta => extras.skinSetMeta({ model: meta.model === 'slim' ? 'slim' : meta.model === 'classic' ? 'classic' : undefined, inGame: typeof meta.inGame === 'boolean' ? meta.inGame : undefined }));
hs('skin:clear', () => extras.skinClear());
h('skin:history', () => extras.skinHistory());
// скин поменялся: друзья получат новый
function skinChanged() { try { const sk = extras.skinGet(); friends.setMySkin(sk && sk.inGame ? extras.skinPath() : null, sk?.model); } catch {} }
// стандартный Стив: берём текстуру с серверов Mojang, как официальный лаунчер, и храним у себя
const STEVE_URL = 'https://textures.minecraft.net/texture/31f477eb1a7beee631c2ca64d06f8f68fa93a3386d04452ab27f43acdf1b60cb';
h('skin:steve', async () => {
  const f = path.join(ROOT, 'cache', 'steve.png');
  if (!fs.existsSync(f)) { fs.mkdirSync(path.dirname(f), { recursive: true }); await require('./net').download(STEVE_URL, f); }
  return 'data:image/png;base64,' + fs.readFileSync(f).toString('base64');
});
hs('skin:use', id => extras.skinUse(String(id)));
h('skin:forget', id => extras.skinForget(String(id)));
// редакторы и каталоги скинов из интернета: открываем в окне лаунчера, а скачанный PNG сразу становится скином
const SKIN_SITES = {
  blockbench: { url: 'https://web.blockbench.net/', title: 'Редактор скинов · Blockbench' },
  pmc: { url: 'https://www.planetminecraft.com/pmcskin3d/', title: 'Редактор скинов · PMCSkin3D' },
  gallery: { url: 'https://www.planetminecraft.com/skins/', title: 'Каталог скинов · Planet Minecraft' },
  skinmc: { url: 'https://skinmc.net/skin-editor?kind=skin', title: 'Редактор скинов · SkinMC' },
};
let skinWin = null, skinSessionReady = false;
h('skin:web', key => {
  const site = SKIN_SITES[key]; if (!site) throw new Error('Неизвестный сайт');
  const { session } = require('electron');
  const ses = session.fromPartition('persist:skinweb');
  if (!skinSessionReady) {
    skinSessionReady = true;
    ses.on('will-download', (_e, item) => {
      const name = item.getFilename() || '';
      if (!/\.png$/i.test(name) && item.getMimeType() !== 'image/png') { item.cancel(); send('skin:webError', 'Скачай скин в формате PNG'); return; }
      const tmp = path.join(app.getPath('temp'), `ol-web-skin-${Date.now()}.png`);
      item.setSavePath(tmp);
      item.once('done', (_e2, state) => {
        if (state !== 'completed') return;
        try { const sk = extras.skinFromFile(tmp); sk.source = name; skinChanged(); send('skin:imported', sk); if (skinWin && !skinWin.isDestroyed()) skinWin.setTitle('Скин сохранён в OneLauncher: ' + name); }
        catch (e) { send('skin:webError', e.message); }
        fs.rmSync(tmp, { force: true });
      });
    });
  }
  if (skinWin && !skinWin.isDestroyed()) { skinWin.loadURL(site.url); skinWin.setTitle(site.title); skinWin.focus(); return true; }
  skinWin = new BrowserWindow({ parent: win, width: 1280, height: 840, title: site.title, backgroundColor: '#101113', autoHideMenuBar: true, icon: path.join(__dirname, '..', 'renderer', 'logo.png'),
    webPreferences: { partition: 'persist:skinweb', sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false } });
  skinWin.setMenuBarVisibility(false);
  skinWin.on('page-title-updated', e => e.preventDefault());
  // всплывающие окна (реклама) не открываем; ссылки того же сайта открываем здесь же
  skinWin.webContents.setWindowOpenHandler(({ url }) => { try { const u = new URL(url); if (Object.values(SKIN_SITES).some(s2 => new URL(s2.url).host === u.host)) skinWin.loadURL(url); } catch {} return { action: 'deny' }; });
  // Blockbench сохраняет через системное окно «Сохранить как»; отключаем его, чтобы файл пришёл в лаунчер
  skinWin.webContents.on('dom-ready', () => skinWin.webContents.executeJavaScript('try{window.showSaveFilePicker=undefined;delete window.showSaveFilePicker}catch(e){}').catch(() => {}));
  skinWin.loadURL(site.url);
  return true;
});
hs('skin:file', f => { if (!/\.png$/i.test(String(f))) throw new Error('Нужен PNG-файл'); return extras.skinFromFile(String(f)); });

// ===== Серверы =====
h('servers:list', () => extras.serversList());
h('servers:save', list => extras.serversSave(Array.isArray(list) ? list.map(x => ({ id: String(x.id), name: String(x.name || '').slice(0, 60), address: String(x.address || '').slice(0, 120), inst: x.inst || null })) : []));
h('servers:ping', address => extras.ping(address));

// ===== Бэкапы миров =====
const savesOf = id => path.join(gameDir(id), 'saves');
h('backup:list', id => extras.backupList(id));
h('backup:create', async (id, world) => { await extras.backupCreate(id, savesOf(id), world, 'manual'); return extras.backupList(id); });
h('backup:restore', async (id, file) => { if (running.has(id)) throw new Error('Закрой игру перед восстановлением'); return extras.backupRestore(id, savesOf(id), file); });
h('backup:delete', (id, file) => { const b = extras.backupList(id).find(x => x.file === file); if (b) fs.rmSync(b.path, { force: true }); return extras.backupList(id); });
h('backup:reveal', (id, file) => { const b = extras.backupList(id).find(x => x.file === file); if (b) shell.showItemInFolder(b.path); });
h('saves:official', () => extras.officialSaves());
h('saves:import', (id, src) => extras.importSave(savesOf(id), src));

// ===== Статистика =====
h('sys:info', () => ({ totalMb: Math.round(require('os').totalmem() / 1048576), autoMb: autoRam() }));
h('stats:get', () => ({ sessions: extras.sessions() }));

// ===== Свой сервер =====
srv.init({
  instDir, gameDir, loadInst, send, content, loaderVersions, installerUrl, vanillaJson,
  getJSON: require('./net').getJSON, postJSON: require('./net').postJSON, download: require('./net').download, sha1File: require('./net').sha1File,
  ensureJava: comp => ensureJava(DATA, comp, () => {}),
  // адрес сервера видят друзья в лаунчере
  onAddress: async (id, addr) => {
    if (!addr) return friends.publish({ st: running.size ? 'playing' : 'online', addr: null, code: null });
    const inst = loadInst(id);
    let code = null;
    try { const r = await share.makeCode(await withLoaderVersion(inst), gameDir(id)); if (r.code.length <= 2400) code = r.code; } catch {}
    friends.publish({ st: 'hosting', pack: { n: inst.name + ' (сервер)', v: inst.mcVersion, l: inst.loader }, addr, code });
  },
});
h('server:start', (id, opts) => srv.start(id, opts || {}));
h('server:stop', () => srv.stop());
h('server:cmd', t => srv.command(t));
h('server:state', () => srv.state());
h('server:log', id => srv.logOf(id));
h('server:settings', id => srv.settings(id));
h('server:open', id => { const d = srv.dir(id); fs.mkdirSync(d, { recursive: true }); return shell.openPath(d); });

// ===== 4.0 =====
four.init({ ROOT, TMP, appData: app.getPath('appData'), gameDir, instDir, content, getJSON, listInstances, createInstance, saveInst });
h('mods:check', id => four.checkMods(loadInst(id)));
h('mods:fix', async (id, issues) => { const inst = loadInst(id); const r = await four.fixMods(inst, issues); saveInst(inst); return r; });
h('profile:info', () => four.profileInfo());
h('profile:save', id => four.profileSave(id));
h('profile:apply', id => four.profileApply(id, { force: true }));
h('profile:clear', () => four.profileClear());
h('gfx:auto', async id => four.autoGraphics(id, await gpuName()));
h('import:scan', () => four.importScan());
h('import:run', (item, opts) => four.importOne(item, opts || {}));
h('pack:check', id => four.packCheck(loadInst(id)));
h('pack:update', async (id, versionId) => {
  if (running.has(id)) throw new Error('Сначала закрой игру');
  try { await extras.autoBackup(id, path.join(gameDir(id), 'saves')); } catch {}
  return four.packUpdate(loadInst(id), versionId, p => send('pack:progress', p));
});
h('discord:status', () => discord.status());

// ===== Запись моментов: последние 30–60 секунд игры по горячей клавише =====
const CLIPS = path.join(ROOT, 'clips');
let clipKeyOn = null;
function clipsOn(on) {
  const { globalShortcut } = require('electron');
  const s = getSettings();
  if (clipKeyOn) { try { globalShortcut.unregister(clipKeyOn); } catch {} clipKeyOn = null; }
  send('clips:state', { on: !!(on && s.clips), len: s.clipLen || 60 });
  if (!on || !s.clips) return;
  try { if (globalShortcut.register(s.clipKey || 'F8', () => send('clips:save', null))) clipKeyOn = s.clipKey || 'F8'; } catch {}
}
h('clips:source', async () => {
  const { desktopCapturer } = require('electron');
  const list = await desktopCapturer.getSources({ types: ['window', 'screen'], thumbnailSize: { width: 0, height: 0 } });
  const mc = list.find(x => /^Minecraft/i.test(x.name));
  return (mc || list.find(x => x.id.startsWith('screen:')) || {}).id || null;
});
h('clips:write', (buf, ext) => {
  fs.mkdirSync(CLIPS, { recursive: true });
  const f = path.join(CLIPS, `Момент ${new Date().toISOString().slice(0, 19).replace('T', ' ').replace(/:/g, '-')}.${ext === 'mp4' ? 'mp4' : 'webm'}`);
  fs.writeFileSync(f, Buffer.from(buf));
  return f;
});
h('clips:list', () => {
  if (!fs.existsSync(CLIPS)) return [];
  return fs.readdirSync(CLIPS).filter(f => /\.(webm|mp4)$/.test(f)).map(f => { const p = path.join(CLIPS, f); const st = fs.statSync(p); return { name: f, path: p, url: require('url').pathToFileURL(p).href, size: st.size, time: st.mtimeMs }; }).sort((a, b) => b.time - a.time);
});
h('clips:reveal', p => p ? shell.showItemInFolder(p) : (fs.mkdirSync(CLIPS, { recursive: true }), shell.openPath(CLIPS)));
h('clips:delete', p => { if (path.dirname(p) === CLIPS) fs.rmSync(p, { force: true }); });

h('friends:get', () => friends.snapshot());
h('friends:send', (id, text) => friends.sendMsg(id, text));
h('friends:chat', id => friends.readChat(id));
h('friends:add', code => friends.add(code));
h('friends:remove', id => friends.remove(id));
h('friends:invite', id => friends.invite(id));

// --quickPlayMultiplayer есть с 1.20, в старых версиях заходим через --server
function hasQuickPlay(v) {
  const m = String(v).match(/^(\d+)\.(\d+)/);
  if (!m) return true;
  const a = +m[1], b = +m[2];
  return a > 1 || b >= 20;
}

// Игра с другом через интернет: e4mc даёт публичный адрес, LAN World Plug-n-Play разрешает вход с офлайн-ником
const FRIEND_MODS = [{ slug: 'e4mc', title: 'e4mc', token: 'e4mc' }, { slug: 'mcwifipnp', title: 'LAN World Plug-n-Play', token: 'mcwifipnp' }];
h('friend:setup', async id => {
  const inst = loadInst(id);
  if (inst.loader === 'vanilla') throw new Error('NEED_LOADER');
  const modsDir = path.join(gameDir(id), 'mods');
  const have = fs.existsSync(modsDir) ? fs.readdirSync(modsDir).join(' ').toLowerCase() : '';
  const added = [], unavailable = [];
  for (const m of FRIEND_MODS) {
    if (have.includes(m.token)) continue;
    send('pack:progress', { task: `Игра с другом: ${m.title}`, current: added.length + unavailable.length, total: FRIEND_MODS.length });
    if (m.only && !m.only.test(inst.loader)) continue;
    let ok = false;
    for (const slug of [m.slug, ...(m.alt || [])]) {
      try { await content.installProject(inst, gameDir(id), slug, 'mod'); added.push(slug === m.slug ? m.title : slug); ok = true; break; } catch {}
    }
    if (!ok) unavailable.push(m.title);
  }
  saveInst(inst);
  send('pack:progress', null);
  return { added, unavailable, ready: !unavailable.includes('e4mc') };
});
h('inst:kill', id => { running.get(id)?.kill(); return true; });

h('inst:files', (id, folder) => {
  const dir = path.join(gameDir(id), folder);
  if (!fs.existsSync(dir)) return [];
  const inst = loadInst(id);
  const byFile = {};
  for (const [pid, c] of Object.entries(inst.content || {})) byFile[c.file] = { projectId: pid, ...c };
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter(d => !d.name.startsWith('.') && !d.name.endsWith('.part'))
    .map(d => {
      const full = path.join(dir, d.name);
      const st = fs.statSync(full);
      const base = d.name.replace(/\.disabled$/, '');
      const mr = byFile[base] || null;
      let info = null;
      if (folder === 'mods' && /\.jar$/.test(base)) info = content.readJarMeta(full, st.mtimeMs);
      else if (folder === 'resourcepacks' && /\.zip$/.test(base)) info = zipIcon(full, 'pack.png');
      else if (folder === 'saves' && d.isDirectory()) info = dirIcon(path.join(full, 'icon.png'));
      else if (folder === 'screenshots' && /\.png$/.test(base) && st.size < 8e6) info = { icon: require('url').pathToFileURL(full).href };
      return {
        name: d.name, dir: d.isDirectory(), size: st.size, mtime: st.mtimeMs, enabled: !d.name.endsWith('.disabled'),
        title: mr?.title || info?.name || null, version: mr?.version || info?.version || null,
        icon: mr?.icon || info?.icon || null, fromModrinth: !!mr,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
});
h('inst:toggleFile', (id, folder, name) => {
  const dir = path.join(gameDir(id), folder);
  const to = name.endsWith('.disabled') ? name.slice(0, -9) : name + '.disabled';
  fs.renameSync(path.join(dir, name), path.join(dir, to)); return to;
});
h('inst:removeFile', (id, folder, name) => {
  fs.rmSync(path.join(gameDir(id), folder, name), { recursive: true, force: true });
  const inst = loadInst(id);
  const base = name.replace(/\.disabled$/, '');
  for (const [pid, c] of Object.entries(inst.content || {})) if (c.file === base) delete inst.content[pid];
  saveInst(inst); return true;
});
h('inst:addLocal', async (id, folder) => {
  const filters = folder === 'saves' ? [{ name: 'Мир (zip)', extensions: ['zip'] }] : folder === 'mods' ? [{ name: 'Моды', extensions: ['jar'] }] : [{ name: 'Архивы', extensions: ['zip'] }];
  const r = await dialog.showOpenDialog(focusWin(), { properties: ['openFile', 'multiSelections'], filters });
  if (r.canceled) return [];
  const out = [];
  for (const f of r.filePaths) {
    if (folder === 'saves') out.push(...content.extractWorld(f, path.join(gameDir(id), 'saves'), path.basename(f, '.zip')));
    else { fs.copyFileSync(f, path.join(gameDir(id), folder, path.basename(f))); out.push(path.basename(f)); }
  }
  return out;
});
// файлы, перетащенные в окно сборки (моды, ресурспаки, шейдеры, миры в zip)
h('inst:importFiles', (id, folder, files) => {
  if (!['mods', 'resourcepacks', 'shaderpacks', 'saves'].includes(folder)) throw new Error('Нельзя');
  const out = [];
  for (const f of (files || []).map(String)) {
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) continue;
    if (folder === 'saves') out.push(...content.extractWorld(f, path.join(gameDir(id), 'saves'), path.basename(f, '.zip')));
    else { fs.mkdirSync(path.join(gameDir(id), folder), { recursive: true }); fs.copyFileSync(f, path.join(gameDir(id), folder, path.basename(f))); out.push(path.basename(f)); }
  }
  return out;
});
h('inst:pickIcon', async id => {
  const r = await dialog.showOpenDialog(focusWin(), { properties: ['openFile'], filters: [{ name: 'Картинки', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }] });
  if (r.canceled) return null;
  const inst = loadInst(id); inst.icon = copyIcon(id, r.filePaths[0]); saveInst(inst);
  return inst.icon;
});

// Каталог
// результаты поиска Modrinth держим 10 минут: страницы открываются мгновенно
const searchCache = new Map();
h('mr:search', async params => {
  const key = JSON.stringify(params);
  const hit = searchCache.get(key);
  if (hit && Date.now() - hit.t < 600000) return hit.r;
  const r = await content.search(params);
  searchCache.set(key, { t: Date.now(), r });
  if (searchCache.size > 80) searchCache.delete(searchCache.keys().next().value);
  return r;
});
h('mr:random', count => content.randomProjects(count));
h('mr:project', id => content.project(id));
h('mr:versions', (id, filter) => content.versions(id, filter));
h('mr:install', async (instId, projectId, type, versionId) => {
  const inst = loadInst(instId);
  const added = await content.installProject(inst, gameDir(instId), projectId, type, m => send('launch:event', { id: instId, kind: 'log', data: m }), versionId);
  saveInst(inst);
  return added;
});
async function installPackInst(source, meta = {}) {
  // одну и ту же версию модпака второй раз не ставим
  const vid = String(source.versionId || source.fileId || '');
  if (vid) {
    const dup = listInstances().find(x => x.pack && String(x.pack.versionId || '') === vid);
    if (dup) throw new Error(`Эта версия уже установлена: «${dup.name}». Открой её в «Моих сборках».`);
  }
  const id = makeId(meta.name || 'modpack');
  const gd = gameDir(id);
  fs.mkdirSync(gd, { recursive: true });
  try {
    const r = await content.installPack(source, gd, TMP, cfKey(), p => send('pack:progress', p));
    if (!r.mcVersion) throw new Error('В модпаке не указана версия Minecraft');
    for (const d of ['mods', 'resourcepacks', 'shaderpacks', 'saves', 'screenshots']) fs.mkdirSync(path.join(gd, d), { recursive: true });
    let icon = meta.icon || null;
    if (meta.iconPath) icon = copyIcon(id, meta.iconPath);
    const inst = { id, name: meta.name || r.name || 'Модпак', mcVersion: r.mcVersion, loader: r.loader, loaderVersion: r.loaderVersion, icon, group: meta.group || '', created: Date.now(), playTime: 0, content: {}, banner: /^https:\/\//.test(meta.banner || '') ? meta.banner : null, pack: { source: source.kind, version: r.packVersion || null, versionId: vid || null, projectId: meta.projectId || null } };
    try { inst.pack.files = r.files ? r.files.map(f => f.file) : fs.readdirSync(path.join(gd, 'mods')); } catch {}
    saveInst(inst);
    if (getSettings().applyProfile) { try { four.profileApply(id, { force: true }); } catch {} }
    if (meta.ram) { inst.ramMax = meta.ram; }
    if (meta.featured) inst.pack.featured = meta.featured;
    // моды, которые автор запретил качать из лаунчеров: окно сборки покажет кнопки для загрузки со страницы
    inst.blocked = (r.blocked || []).filter(b => b.url);
    saveInst(inst);
    return { inst, blocked: r.blocked };
  } catch (e) { fs.rmSync(instDir(id), { recursive: true, force: true }); throw e; }
}
h('pack:install', (source, meta) => installPackInst(source, meta || {}));

// Настройки графики, которые задаёт сама сборка (дальность прорисовки и т.п.): ставятся при установке и обновлении
function applyPackOptions(gd, options) {
  if (!options || typeof options !== 'object') return 0;
  const file = path.join(gd, 'options.txt');
  let lines = [];
  try { lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean); } catch {}
  let n = 0;
  for (const [k, v] of Object.entries(options)) {
    if (!/^[\w.]+$/.test(k)) continue;
    const line = `${k}:${v}`, i = lines.findIndex(l => l.startsWith(k + ':'));
    if (i < 0) { lines.push(line); n++; } else if (lines[i] !== line) { lines[i] = line; n++; }
  }
  if (n) fs.writeFileSync(file, lines.join('\n') + '\n');
  return n;
}
// Файлы и настройки, которые сборка ставит поверх (выбранный шейдер, дальность прорисовки).
// Применяются один раз на каждую версию сборки — даже если её обновил старый лаунчер.
function applyFeaturedExtras(instId, p) {
  const inst = loadInst(instId);
  if (!inst || !p || inst.pack?.applied === p.version) return false;
  const gd = gameDir(instId), root = path.resolve(gd) + path.sep;
  for (const [rel, text] of Object.entries(p.files || {})) {
    const dest = path.resolve(gd, rel);
    if (!dest.startsWith(root) || typeof text !== 'string') continue;
    try { fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, text); } catch {}
  }
  try { applyPackOptions(gd, p.options); } catch {}
  inst.pack = { ...inst.pack, applied: p.version };
  saveInst(inst);
  return true;
}

// ===== Сборки от OneLauncher: ставятся в один клик =====
const FEATURED_URL = 'https://raw.githubusercontent.com/ilia2013/OneLauncher/main/packs/featured.json';
let featuredCache = null;
async function featuredList() {
  if (featuredCache && Date.now() - featuredCache.t < 10 * 60000) return featuredCache.list;
  let list;
  try { list = await getJSON(FEATURED_URL + '?t=' + Math.floor(Date.now() / 600000)); }
  catch { list = readJSON(path.join(__dirname, 'featured.json'), []); } // без интернета — список из лаунчера
  featuredCache = { t: Date.now(), list };
  return list;
}
h('featured:list', async () => {
  const list = await featuredList();
  const insts = listInstances();
  return list.map(p => {
    const inst = insts.find(i => i.pack?.featured === p.id);
    const cur = inst?.pack?.version || null;
    return { ...p, installed: inst?.id || null, installedVersion: cur, update: !!inst && cur !== p.version };
  });
});
h('featured:install', async id => {
  const p = (await featuredList()).find(x => x.id === id);
  if (!p) throw new Error('Сборка не найдена');
  const have = listInstances().find(i => i.pack?.featured === id);
  if (have) throw new Error(`«${have.name}» уже установлена`);
  send('pack:progress', { task: 'Скачиваю сборку', current: 0, total: 1 });
  const zip = await download(p.zip, path.join(TMP, `featured-${id}-${p.version}.zip`), { sha1: p.sha1 });
  try {
    const r = await installPackInst({ kind: 'file', path: zip }, { name: p.name, banner: p.banner, icon: p.icon, group: 'Сборки OneLauncher', ram: p.ram, featured: id });
    applyFeaturedExtras(r.inst.id, p);
    return { ...r, inst: loadInst(r.inst.id) };
  } finally { fs.rmSync(zip, { force: true }); }
});

// Обновление установленной сборки: докачиваем только новые и изменённые файлы,
// убираем моды, которых нет в новой версии; миры, настройки и моды игрока не трогаем
h('featured:update', async id => {
  const p = (await featuredList()).find(x => x.id === id);
  const inst = listInstances().find(i => i.pack?.featured === id);
  if (!p || !inst) throw new Error('Сборка не найдена');
  if (running.has(inst.id)) throw new Error('Сначала закрой игру');
  const gd = gameDir(inst.id);
  send('pack:progress', { task: 'Скачиваю обновление', current: 0, total: 1 });
  const zip = await download(p.zip, path.join(TMP, `featured-${id}-${p.version}.zip`), { sha1: p.sha1 });
  try {
    const r = await content.installPack({ kind: 'file', path: zip }, gd, TMP, cfKey(), x => send('pack:progress', x), { keepOverrides: true });
    const now = new Set((r.files || []).map(f => f.file));
    let removed = 0;
    for (const f of inst.pack.files || []) {
      // убираем только то, что раньше ставила сама сборка и чего больше нет в её списке
      if (!now.has(f) && /\.jar$/.test(f)) { try { fs.renameSync(path.join(gd, 'mods', f), path.join(gd, 'mods', f + '.disabled')); removed++; } catch {} }
    }
    const fresh = loadInst(inst.id);
    fresh.pack = { ...fresh.pack, version: p.version, files: [...now] };
    fresh.blocked = (r.blocked || []).filter(b => b.url);
    fresh.loaderVersion = r.loaderVersion || fresh.loaderVersion;
    if (p.ram && (fresh.ramMax || 0) < p.ram) fresh.ramMax = p.ram;
    saveInst(fresh);
    applyFeaturedExtras(fresh.id, p);
    return { inst: loadInst(fresh.id), blocked: r.blocked, removed, version: p.version };
  } finally { fs.rmSync(zip, { force: true }); }
});

// Мод, который автор разрешил качать только с сайта: открываем страницу CurseForge,
// игрок нажимает «Скачать» сам, а лаунчер кладёт файл прямо в папку модов сборки
h('cf:manual', (instId, item) => new Promise((resolve, reject) => {
  const m = String(item.url || '').match(/^https:\/\/www\.curseforge\.com\/minecraft\/[\w-]+\/[\w-]+\/files\/(\d+)$/);
  if (!m) return reject(new Error('Неверная ссылка'));
  const dl = item.url.replace(/\/files\/(\d+)$/, '/download/$1');
  const w = new BrowserWindow({ width: 1100, height: 760, parent: focusWin(), title: `Скачать ${item.name}`, autoHideMenuBar: true, backgroundColor: '#101113',
    webPreferences: { partition: 'persist:cfweb', contextIsolation: true, sandbox: true } });
  let done = false;
  w.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\/(www\.)?curseforge\.com\//.test(url)) w.loadURL(url); return { action: 'deny' }; });
  w.webContents.session.on('will-download', function onDl(_e, itemDl) {
    if (itemDl.getFilename() !== item.file && !/\.jar$/i.test(itemDl.getFilename())) return;
    const dir = path.join(gameDir(instId), 'mods'); fs.mkdirSync(dir, { recursive: true });
    const dest = path.join(dir, path.basename(itemDl.getFilename()));
    itemDl.setSavePath(dest);
    itemDl.once('done', (_e2, state) => {
      w.webContents.session.removeListener('will-download', onDl);
      if (state === 'completed') { done = true; resolve({ file: path.basename(dest) }); try { w.close(); } catch {} }
      else reject(new Error('Загрузка прервана'));
    });
  });
  w.on('closed', () => { if (!done) reject(new Error('Окно закрыто до загрузки')); });
  w.loadURL(dl);
}));
h('cf:search', params => content.cfSearch(cfKey(), params));
h('cf:files', (modId, filter) => content.cfFiles(cfKey(), modId, filter || {}));
h('cf:install', async (instId, modId, classId, fileId) => {
  const inst = loadInst(instId);
  const r = await content.cfInstall(cfKey(), inst, gameDir(instId), modId, classId, fileId, m => send('launch:event', { id: instId, kind: 'log', data: m }));
  saveInst(inst);
  return r;
});
// текст файла из папки сборки (журналы, отчёты о крашах) для «Другие журналы»
h('inst:readText', (id, rel) => {
  const f = path.resolve(gameDir(id), String(rel));
  if (!f.startsWith(path.resolve(gameDir(id)) + path.sep) || !fs.existsSync(f)) throw new Error('Файл не найден');
  if (/\.gz$/i.test(f)) return require('zlib').gunzipSync(fs.readFileSync(f)).toString('utf8').slice(-2000000);
  const st = fs.statSync(f);
  const fd = fs.openSync(f, 'r'); const len = Math.min(st.size, 3000000); const buf = Buffer.alloc(len);
  fs.readSync(fd, buf, 0, len, st.size - len); fs.closeSync(fd);
  return buf.toString('utf8');
});
h('inst:deleteFile', async (id, rel) => {
  const f = path.resolve(gameDir(id), String(rel));
  if (!f.startsWith(path.resolve(gameDir(id)) + path.sep)) throw new Error('Нет доступа');
  try { await shell.trashItem(f); } catch { fs.rmSync(f, { recursive: true, force: true }); }
  return true;
});
h('cf:desc', id => content.cfDescription(cfKey(), id));
h('cf:installMap', async (instId, map) => {
  const file = (map.files || []).find(f => f.downloadUrl);
  if (!file) throw new Error('Эту карту можно скачать только с сайта CurseForge.');
  const zipPath = await download(file.downloadUrl, path.join(TMP, `map-${map.id}.zip`));
  try { return content.extractWorld(zipPath, path.join(gameDir(instId), 'saves'), map.title); }
  finally { fs.rmSync(zipPath, { force: true }); }
});
h('dialog:pick', async kind => {
  const filters = kind === 'image' ? [{ name: 'Картинки', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }] : [{ name: 'Модпак (.mrpack, .zip)', extensions: ['mrpack', 'zip'] }];
  const r = await dialog.showOpenDialog(focusWin(), { properties: ['openFile'], filters });
  if (r.canceled) return null;
  const p = r.filePaths[0];
  return { path: p, url: 'file://' + p.replace(/\\/g, '/') };
});
// Оптимизация в один клик: ставим проверенный набор модов на FPS
const OPTIMIZE = [
  { slug: 'sodium', alt: ['embeddium'], title: 'Sodium', why: 'рендер, главный прирост FPS', clash: /optifabric|optifine|embeddium|rubidium/ },
  { slug: 'moreculling', title: 'More Culling', why: 'не рисует скрытые грани блоков', only: /fabric|quilt/ },
  { slug: 'lithium', title: 'Lithium', why: 'быстрее логика мира' },
  { slug: 'ferrite-core', title: 'FerriteCore', why: 'меньше расход памяти' },
  { slug: 'modernfix', title: 'ModernFix', why: 'быстрый запуск и меньше памяти' },
  { slug: 'entityculling', title: 'Entity Culling', why: 'не рисует то, что за стенами' },
  { slug: 'immediatelyfast', title: 'ImmediatelyFast', why: 'быстрее интерфейс и текст' },
  { slug: 'dynamic-fps', title: 'Dynamic FPS', why: 'экономит ресурсы, когда игра свёрнута' },
  { slug: 'krypton', title: 'Krypton', why: 'оптимизация сети' },
];
h('inst:optimize', async id => {
  const inst = loadInst(id);
  if (inst.loader === 'vanilla') throw new Error('NEED_LOADER');
  const modsDir = path.join(gameDir(id), 'mods');
  const have = fs.existsSync(modsDir) ? fs.readdirSync(modsDir).join(' ').toLowerCase() : '';
  const added = [], skipped = [], unavailable = [];
  for (const m of OPTIMIZE) {
    const token = m.slug.replace(/-/g, '');
    if (have.replace(/[-_ ]/g, '').includes(token) || Object.values(inst.content || {}).some(c => (c.title || '').toLowerCase() === m.title.toLowerCase())) { skipped.push(m.title); continue; }
    if (m.clash && m.clash.test(have)) { skipped.push(m.title); continue; }
    send('pack:progress', { task: `Оптимизация: ${m.title}`, current: added.length + skipped.length + unavailable.length, total: OPTIMIZE.length });
    try { await content.installProject(inst, gameDir(id), m.slug, 'mod'); added.push(m.title); }
    catch { unavailable.push(m.title); }
  }
  saveInst(inst);
  send('pack:progress', null);
  return { added, skipped, unavailable };
});

// ИИ-сборщик
h('agent:plan', (prompt, opts, current) => {
  const st = getSettings();
  return agent.buildPlan(prompt, opts, { apiKey: (st.claudeKey || '').trim(), model: st.aiModel || 'claude-sonnet-5-5' }, step => send('agent:step', step), current || null);
});
h('agent:create', async (plan, meta = {}) => {
  const inst = createInstance({ name: meta.name || plan.name, mcVersion: plan.gameVersion, loader: plan.loader, group: meta.group || '', icon: meta.icon || null });
  const gd = gameDir(inst.id);
  const failed = [];
  await pool(plan.mods, 4, async m => {
    try { await content.installProject(inst, gd, m.id, 'mod', () => {}, m.versionId); }
    catch { failed.push(m.title); }
  }, (d, t) => send('pack:progress', { task: 'Ставлю моды', current: d, total: t }));
  saveInst(inst);
  send('pack:progress', null);
  return { inst, failed };
});

// Доктор: разбор вылета и исправления
h('doctor:diagnose', async (id, consoleText) => {
  const st = getSettings();
  return doctor.diagnose({ gameDir: gameDir(id), inst: loadInst(id), since: lastStart.get(id) || 0, consoleText: consoleText || '', apiKey: (st.claudeKey || '').trim(), model: st.aiModel || 'claude-sonnet-5-5' });
});
h('doctor:fix', async (id, actions) => {
  if (running.has(id)) throw new Error('Сначала закрой игру');
  return doctor.fix({ gameDir: gameDir(id), inst: loadInst(id), actions, saveInst, saveSettings: patch => writeJSON(SETTINGS_FILE, { ...getSettings(), ...patch }) });
});

// Поделиться
const LAUNCHER_URL = 'https://github.com/ilia2013/OneLauncher/raw/main/release/OneLauncher-Setup.exe';
async function withLoaderVersion(inst) {
  if (inst.loader !== 'vanilla' && !inst.loaderVersion) { await ensureLoader(inst); }
  return inst;
}
h('share:code', async id => share.makeCode(await withLoaderVersion(loadInst(id)), gameDir(id)));
h('share:parse', code => share.parseCode(code));
h('share:import', async (code, meta = {}) => {
  const d = share.parseCode(code);
  const inst = createInstance({ name: meta.name || d.name, mcVersion: d.mcVersion, loader: d.loader, loaderVersion: d.loaderVersion, group: meta.group || 'От друзей' });
  try {
    await share.installVersions(inst, gameDir(inst.id), d.versions, p => send('pack:progress', p));
  } catch (e) { fs.rmSync(instDir(inst.id), { recursive: true, force: true }); throw e; }
  saveInst(inst);
  send('pack:progress', null);
  return inst;
});
h('share:mrpack', async id => {
  const inst = await withLoaderVersion(loadInst(id));
  const r = await dialog.showSaveDialog(focusWin(), { defaultPath: `${inst.name.replace(/[<>:"/\\|?*]/g, '_')}.mrpack`, filters: [{ name: 'Модпак Modrinth', extensions: ['mrpack'] }] });
  if (r.canceled) return null;
  const res = await share.exportMrpack(inst, gameDir(id), r.filePath);
  shell.showItemInFolder(r.filePath);
  return { ...res, file: r.filePath };
});
h('share:launcherUrl', () => LAUNCHER_URL);
h('clipboard:read', () => clipboard.readText().slice(0, 20000));
h('clipboard:write', text => { clipboard.writeText(String(text)); return true; });
h('clipboard:image', dataUrl => { clipboard.writeImage(nativeImage.createFromDataURL(String(dataUrl))); return true; });
h('file:saveImage', async (dataUrl, name) => {
  const r = await dialog.showSaveDialog(focusWin(), { defaultPath: path.join(app.getPath('pictures'), String(name || 'image.png').replace(/[<>:"/\\|?*]/g, '_')), filters: [{ name: 'PNG', extensions: ['png'] }] });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, Buffer.from(String(dataUrl).split(',')[1], 'base64'));
  return r.filePath;
});

h('open:url', url => { if (/^https:\/\//.test(url)) shell.openExternal(url); return true; });
h('open:root', () => shell.openPath(ROOT));
h('open:sub', name => {
  const map = { root: ROOT, logs: path.join(ROOT, 'logs'), instances: INSTANCES, java: path.join(DATA, 'runtime'), cache: path.join(ROOT, 'cache'), tools: path.join(ROOT, 'tools') };
  const p = map[name] || ROOT; fs.mkdirSync(p, { recursive: true }); return shell.openPath(p);
});
h('open:file', f => { if (f && path.resolve(f).startsWith(INSTANCES)) shell.openPath(f); return true; });

// Обновления лежат в репозитории на GitHub (папка release).
// Обычно качается только app.asar (несколько МБ) и подхватывается при перезапуске;
// установщик целиком нужен, только если сменилась версия Electron.
const UPDATE_BASE = 'https://raw.githubusercontent.com/ilia2013/OneLauncher/main/release/';
const APP_VERSION = (global.__OL && global.__OL.version) || app.getVersion();
const UPD_DIR = (global.__OL && global.__OL.updatesDir) || path.join(ROOT, 'updates');
const ofs = require('original-fs');
const newer = (a, b) => { const p = v => String(v).replace(/^v/, '').split('.').map(n => parseInt(n, 10) || 0); const x = p(a), y = p(b); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
let updateState = { status: 'idle' };

async function fetchToFile(url, dest, label, sha256) {
  const res = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': 'OneLauncher' } });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const total = +res.headers.get('content-length') || 0;
  const hash = crypto.createHash('sha256');
  ofs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = dest + '.part';
  const out = ofs.createWriteStream(tmp);
  let got = 0, last = 0;
  for await (const chunk of res.body) {
    out.write(chunk); hash.update(chunk); got += chunk.length;
    if (Date.now() - last > 200) { last = Date.now(); send('update:progress', { label, got, total }); }
  }
  await new Promise(r => out.end(r));
  if (sha256 && hash.digest('hex') !== sha256) { ofs.rmSync(tmp, { force: true }); throw new Error('Файл обновления повреждён, попробую позже'); }
  ofs.renameSync(tmp, dest);
}

async function checkForUpdates(manual = false) {
  if (!app.isPackaged) { if (manual) send('update:state', { status: 'dev' }); return { status: 'dev' }; }
  if (['checking', 'downloading', 'ready'].includes(updateState.status)) return updateState;
  try {
    updateState = { status: 'checking' };
    if (manual) send('update:state', updateState);
    const meta = await getJSON(UPDATE_BASE + 'update.json?t=' + Date.now(), { 'Cache-Control': 'no-cache' });
    const ver = String(meta.version);
    const notes = meta.notes || '';
    if (!newer(ver, APP_VERSION)) { updateState = { status: 'latest', version: APP_VERSION }; if (manual) send('update:state', updateState); return updateState; }

    if (meta.electron === process.versions.electron && meta.asar) {
      updateState = { status: 'downloading', version: ver, notes };
      send('update:state', updateState);
      const file = `app-${ver}.asar`;
      await fetchToFile(UPDATE_BASE + meta.asar, path.join(UPD_DIR, file), 'Обновление', meta.sha256);
      ofs.writeFileSync(path.join(UPD_DIR, 'current.json'), JSON.stringify({ version: ver, file, electron: meta.electron }));
      updateState = { status: 'ready', kind: 'asar', version: ver, notes };
    } else {
      if (!meta.setup || process.platform !== 'win32') { updateState = { status: 'latest', version: APP_VERSION }; return updateState; }
      updateState = { status: 'downloading', version: ver, notes };
      send('update:state', updateState);
      const file = path.join(TMP, `OneLauncher-Setup-${ver}.exe`);
      await fetchToFile(meta.setup.startsWith('http') ? meta.setup : UPDATE_BASE + meta.setup, file, 'Обновление', meta.setupSha256);
      updateState = { status: 'ready', kind: 'installer', version: ver, file, notes };
    }
    send('update:state', updateState);
  } catch (e) {
    updateState = { status: 'error', error: e.message };
    if (manual) send('update:state', updateState);
  }
  return updateState;
}

function applyUpdate() {
  if (updateState.status !== 'ready') return false;
  if (running.size) return false;
  if (updateState.kind === 'asar') { app.relaunch(); app.exit(0); return true; }
  updateState.status = 'installing';
  require('child_process').spawn(updateState.file, ['/S', '--updated'], { detached: true, stdio: 'ignore' }).unref();
  setTimeout(() => app.quit(), 300);
  return true;
}

function cleanOldUpdates() {
  try {
    const cur = JSON.parse(ofs.readFileSync(path.join(UPD_DIR, 'current.json'), 'utf8')).file;
    for (const f of ofs.readdirSync(UPD_DIR)) if (/^app-.*\.asar(\.part)?$/.test(f) && f !== cur) ofs.rmSync(path.join(UPD_DIR, f), { force: true });
  } catch { /* нет обновлений */ }
}

h('update:check', () => checkForUpdates(true));
h('update:install', () => applyUpdate());
h('update:state', () => ({ ...updateState, current: APP_VERSION }));
let friendsBye = false;
app.on('before-quit', e => {
  srv.killAll();
  if (!friendsBye) { friendsBye = true; e.preventDefault(); friends.goOffline().finally(() => app.quit()); return; }
  if (updateState.status === 'ready' && updateState.kind === 'installer' && !running.size) {
    updateState.status = 'installing';
    require('child_process').spawn(updateState.file, ['/S', '--updated'], { detached: true, stdio: 'ignore' }).unref();
  }
});

// Окно
// окно запоминает размер и положение
const WIN_FILE = path.join(ROOT, 'window.json');
function createWindow() {
  Menu.setApplicationMenu(null);
  const b = readJSON(WIN_FILE, {});
  // главное окно с обычной рамкой Windows, как у Prism Launcher
  win = windows.create({ route: 'main', key: 'main', title: `OneLauncher ${APP_VERSION}`, width: b.width || 980, height: b.height || 620, minWidth: 640, minHeight: 420, bounds: Number.isFinite(b.x) ? { x: b.x, y: b.y } : undefined });
  windows.setMain(win);
  win.on('page-title-updated', e => e.preventDefault());
  if (b.maximized) win.maximize();
  // закрыли главное окно — закрываем и остальные (окна сборок, настройки)
  win.on('closed', () => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.close(); });
  let saveT;
  const saveBounds = () => { clearTimeout(saveT); saveT = setTimeout(() => { if (!win || win.isDestroyed()) return; writeJSON(WIN_FILE, { ...(win.isMaximized() ? readJSON(WIN_FILE, {}) : win.getBounds()), maximized: win.isMaximized() }); }, 400); };
  win.on('resize', saveBounds); win.on('move', saveBounds);
  win.webContents.once('did-finish-load', () => {
    try { ofs.rmSync(path.join(UPD_DIR, 'starting.lock'), { force: true }); } catch {}
    cleanOldUpdates();
  });
}

const IMG_CACHE = path.join(ROOT, 'cache', 'images');
const imgMem = new Map(); // небольшой кэш в памяти, чтобы не читать диск при каждой прокрутке
async function handleImage(req) {
  const u = new URL(req.url).searchParams.get('u') || '';
  if (!/^https:\/\//.test(u)) return new Response('bad url', { status: 400 });
  const key = crypto.createHash('sha1').update(u).digest('hex');
  const hit = imgMem.get(key);
  if (hit) { imgMem.delete(key); imgMem.set(key, hit); return new Response(hit.buf, { headers: { 'Content-Type': hit.type, 'Cache-Control': 'max-age=604800' } }); }
  const file = path.join(IMG_CACHE, key);
  const remember = (buf, type) => { if (buf.length < 400000) { imgMem.set(key, { buf, type }); if (imgMem.size > 250) imgMem.delete(imgMem.keys().next().value); } };
  try {
    const buf = await fs.promises.readFile(file);
    const type = await fs.promises.readFile(file + '.type', 'utf8').catch(() => 'image/png');
    remember(buf, type);
    return new Response(buf, { headers: { 'Content-Type': type, 'Cache-Control': 'max-age=604800' } });
  } catch { /* нет в кэше — качаем */ }
  try {
    const res = await net.fetch(u, { headers: { 'User-Agent': 'Onelove/OneLauncher/1.0.0' } });
    if (!res.ok) return new Response('', { status: res.status });
    const buf = Buffer.from(await res.arrayBuffer());
    // некоторые CDN отдают картинки как application/octet-stream: определяем тип по первым байтам
    let type = res.headers.get('content-type') || '';
    if (!/^image\//.test(type)) {
      const sig = buf.subarray(0, 12);
      type = sig[0] === 0x89 && sig[1] === 0x50 ? 'image/png' : sig[0] === 0xff && sig[1] === 0xd8 ? 'image/jpeg' : sig.toString('ascii', 0, 3) === 'GIF' ? 'image/gif' : sig.toString('ascii', 8, 12) === 'WEBP' ? 'image/webp' : '';
      if (!type) return new Response('', { status: 415 });
    }
    await fs.promises.mkdir(IMG_CACHE, { recursive: true });
    fs.promises.writeFile(file, buf).then(() => fs.promises.writeFile(file + '.type', type)).catch(() => {});
    remember(buf, type);
    return new Response(buf, { headers: { 'Content-Type': type } });
  } catch (e) { return new Response(String(e.message), { status: 502 }); }
}

// второй запуск лаунчера просто показывает уже открытое окно
// плавность: видеокарта рисует интерфейс даже если драйвер в «чёрном списке» Chromium
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
app.commandLine.appendSwitch('enable-features', 'CanvasOopRasterization');
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
// ярлык сборки на рабочем столе запускает лаунчер с --launch <id>
const argLaunch = argv => { const i = argv.indexOf('--launch'); return i >= 0 ? argv[i + 1] : null; };
app.on('second-instance', (_e, argv) => {
  if (!win || win.isDestroyed()) { createWindow(); } else { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
  const id = argLaunch(argv);
  if (id && loadInst(id)) launch(id, {}).catch(e => send('launch:event', { id, kind: 'status', data: 'Ошибка: ' + e.message }));
});

// Любая непойманная ошибка лаунчера пишется в logs/launcher.log, а не роняет его молча
function launcherLog(kind, err) {
  try {
    const dir = path.join(ROOT, 'logs'); fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, 'launcher.log');
    if (fs.existsSync(f) && fs.statSync(f).size > 2e6) fs.renameSync(f, f + '.old');
    fs.appendFileSync(f, `[${new Date().toISOString()}] ${kind}: ${err && err.stack || err}\n`);
  } catch {}
}
process.on('uncaughtException', e => launcherLog('main', e));
process.on('unhandledRejection', e => launcherLog('main promise', e));
h('log:renderer', (msg) => launcherLog('renderer', String(msg).slice(0, 4000)));

if (gotLock) app.whenReady().then(() => {
  protocol.handle('olimg', handleImage);
  createWindow();
  { const id = argLaunch(process.argv); if (id && loadInst(id)) setTimeout(() => launch(id, {}).catch(e => send('launch:event', { id, kind: 'status', data: 'Ошибка: ' + e.message })), 1500); }
  friends.setSkinDir(path.join(ROOT, 'friend-skins'));
  try { friends.start(path.join(ROOT, 'friends.json'), (getSettings().username || 'Player').trim(), snap => send('friends:update', snap), ev => send('friends:event', ev)); skinChanged(); } catch {}
  try { discord.configure(getSettings().discordId); } catch {}
  setTimeout(() => checkForUpdates(), 4000);
  setInterval(() => checkForUpdates(), 3 * 60 * 60 * 1000);
});
app.on('window-all-closed', () => app.quit());
