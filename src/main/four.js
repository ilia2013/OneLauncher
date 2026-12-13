// OneLauncher 4.0: проверка модов, профиль настроек, авто-графика, импорт из других лаунчеров, обновление модпака
const fs = require('fs');
const os = require('os');
const path = require('path');
const AdmZip = require('adm-zip');

let D;
const init = deps => { D = deps; };

// ================= Проверка модов перед запуском =================
const jarCache = new Map();
function jarInfo(file) {
  const st = fs.statSync(file);
  const key = file + ':' + st.mtimeMs;
  if (jarCache.has(key)) return jarCache.get(key);
  const info = { file: path.basename(file), kinds: [], id: null, name: null, version: null, depends: [], breaks: [], provides: [] };
  try {
    const zip = new AdmZip(file);
    const fab = zip.getEntry('fabric.mod.json');
    const qlt = zip.getEntry('quilt.mod.json');
    const toml = zip.getEntry('META-INF/mods.toml');
    const neo = zip.getEntry('META-INF/neoforge.mods.toml');
    const clean = t => t.replace(/^﻿/, '').replace(/[\u0000-\u001f]+/g, ' ');
    const readNested = (list) => {
      for (const j of list || []) {
        const p = typeof j === 'string' ? j : j.file;
        const e = p && zip.getEntry(p);
        if (!e) continue;
        try {
          const nz = new AdmZip(e.getData());
          const nf = nz.getEntry('fabric.mod.json');
          if (nf) { const nj = JSON.parse(clean(nz.readAsText(nf))); info.provides.push(nj.id, ...(nj.provides || [])); }
        } catch {}
      }
    };
    if (fab) {
      const j = JSON.parse(clean(zip.readAsText(fab)));
      info.kinds.push('fabric'); info.id = j.id; info.name = j.name || j.id; info.version = j.version;
      info.depends = Object.keys(j.depends || {});
      info.breaks = Object.keys(j.breaks || {});
      info.provides.push(...(j.provides || []));
      info.env = j.environment;
      readNested(j.jars);
    }
    if (qlt) {
      const j = JSON.parse(clean(zip.readAsText(qlt))).quilt_loader || {};
      info.kinds.push('quilt'); info.id = info.id || j.id; info.name = info.name || j.metadata?.name || j.id; info.version = info.version || j.version;
      info.provides.push(...(j.provides || []).map(p => (typeof p === 'string' ? p : p.id)));
    }
    for (const [e, kind] of [[toml, 'forge'], [neo, 'neoforge']]) {
      if (!e) continue;
      info.kinds.push(kind);
      const t = zip.readAsText(e);
      const m = t.match(/\[\[mods\]\][\s\S]*?modId\s*=\s*"([^"]+)"/);
      if (m && !info.id) info.id = m[1];
      info.name = info.name || (t.match(/displayName\s*=\s*"([^"]+)"/) || [])[1];
    }
  } catch { info.broken = true; }
  jarCache.set(key, info);
  return info;
}

const BUILTIN = /^(minecraft|java|fabricloader|fabric-loader|quilt_loader|quilt_base|forge|neoforge|mixinextras)$/;
// Известные несовместимые пары: игра с ними обычно не запускается или ломается
const KNOWN = [
  ['optifine', 'sodium', 'OptiFine и Sodium делают одно и то же и вместе не работают'],
  ['optifabric', 'sodium', 'OptiFine и Sodium делают одно и то же и вместе не работают'],
  ['optifabric', 'iris', 'OptiFine и Iris вместе не работают: шейдеры уже есть в Iris'],
  ['sodium', 'rubidium', 'Rubidium — это копия Sodium, нужен только один'],
  ['sodium', 'embeddium', 'Embeddium — это копия Sodium, нужен только один'],
  ['iris', 'oculus', 'Oculus — это копия Iris, нужен только один'],
  ['lithium', 'canary', 'Canary — это копия Lithium, нужен только один'],
  ['phosphor', 'starlight', 'Phosphor и Starlight меняют свет одинаково, нужен только один'],
];

function checkMods(inst) {
  const dir = path.join(D.gameDir(inst.id), 'mods');
  if (inst.loader === 'vanilla' || !fs.existsSync(dir)) return { issues: [], count: 0 };
  const jars = fs.readdirSync(dir).filter(f => f.endsWith('.jar')).map(f => jarInfo(path.join(dir, f)));
  const issues = [];
  const want = inst.loader;
  const ids = new Set(), byId = {};
  for (const j of jars) {
    if (j.id) { (byId[j.id] = byId[j.id] || []).push(j); ids.add(j.id); }
    j.provides.forEach(p => p && ids.add(p));
  }
  // 1) мод не для этого загрузчика
  for (const j of jars) {
    if (j.broken) { issues.push({ type: 'broken', files: [j.file], text: `Файл ${j.file} повреждён или это не мод` }); continue; }
    if (!j.kinds.length) continue;
    const ok = want === 'quilt' ? j.kinds.includes('quilt') || j.kinds.includes('fabric') : want === 'neoforge' ? j.kinds.includes('neoforge') || j.kinds.includes('forge') : j.kinds.includes(want);
    if (!ok && !ids.has('connector')) issues.push({ type: 'loader', files: [j.file], text: `${j.name || j.file} сделан для ${j.kinds.map(k => ({ fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge' })[k]).join(' / ')}, а сборка на ${({ fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge' })[want]}` });
  }
  // 2) один мод два раза
  for (const [id, list] of Object.entries(byId)) if (list.length > 1) issues.push({ type: 'dup', files: list.map(j => j.file), keep: newest(list).file, text: `${list[0].name || id} установлен ${list.length} раза: ${list.map(j => j.file).join(', ')}` });
  // 3) не хватает обязательного мода (только для Fabric/Quilt: у Forge зависимости внутри toml сложнее)
  if (want === 'fabric' || want === 'quilt') {
    const hasApi = ids.has('fabric-api') || ids.has('fabric') || ids.has('qsl') || ids.has('quilted_fabric_api');
    const missing = {};
    for (const j of jars) for (const d of j.depends) {
      if (BUILTIN.test(d) || ids.has(d)) continue;
      if (hasApi && /^fabric(-|$)/.test(d)) continue;
      (missing[d] = missing[d] || []).push(j.name || j.file);
    }
    for (const [d, who] of Object.entries(missing)) issues.push({ type: 'missing', dep: d === 'fabric' || /^fabric-/.test(d) ? 'fabric-api' : d, text: `Для ${who.slice(0, 3).join(', ')} нужен мод «${d === 'fabric' || /^fabric-/.test(d) ? 'Fabric API' : d}», а его нет` });
    // 4) мод сам пишет, что ломается с другим
    for (const j of jars) for (const b of j.breaks) if (ids.has(b) && b !== j.id) issues.push({ type: 'breaks', files: [j.file], text: `${j.name} не работает вместе с «${b}»` });
  }
  // 5) известные пары
  const lower = jars.map(j => ((j.id || '') + ' ' + j.file).toLowerCase());
  const has = s => lower.some(l => l.split(/[\s_.-]/).includes(s) || l.startsWith(s));
  for (const [a, b, why] of KNOWN) if (has(a) && has(b)) issues.push({ type: 'known', text: why });
  return { issues, count: jars.length };
}
function newest(list) { return list.slice().sort((a, b) => cmpVer(b.version, a.version))[0]; }
function cmpVer(a = '', b = '') {
  const pa = String(a).split(/[^0-9]+/).filter(Boolean).map(Number), pb = String(b).split(/[^0-9]+/).filter(Boolean).map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d; }
  return 0;
}

// Что можно исправить автоматически: лишние копии и моды не для того загрузчика отключаем, нужные моды ставим
async function fixMods(inst, issues) {
  const dir = path.join(D.gameDir(inst.id), 'mods');
  const done = [];
  for (const it of issues) {
    if (it.type === 'dup') for (const f of it.files) if (f !== it.keep) { off(dir, f); done.push(`отключил копию ${f}`); }
    if (it.type === 'loader' || it.type === 'broken') for (const f of it.files) { off(dir, f); done.push(`отключил ${f}`); }
    if (it.type === 'missing') {
      try { await D.content.installProject(inst, D.gameDir(inst.id), it.dep, 'mod'); done.push(`поставил ${it.dep}`); }
      catch { done.push(`не нашёл «${it.dep}» на Modrinth`); }
    }
  }
  return done;
}
function off(dir, f) { const p = path.join(dir, f); if (fs.existsSync(p)) fs.renameSync(p, p + '.disabled'); }

// ================= Мои настройки игры (клавиши, звук, графика) =================
const profFile = () => path.join(D.ROOT, 'profile', 'options.txt');
const KEEP_KEYS = /^(key_|soundCategory_|mouseSensitivity|invertYMouse|fov|gamma|guiScale|renderDistance|simulationDistance|maxFps|enableVsync|graphicsMode|renderClouds|particles|entityShadows|chatScale|chatOpacity|chatWidth|lang|autoJump|toggleCrouch|toggleSprint|rawMouseInput|fullscreen|bobView|narrator|showSubtitles|darkMojangStudiosBackground|hideLightningFlashes|ao|biomeBlendRadius|mipmapLevels|entityDistanceScaling|fovEffectScale|screenEffectScale|damageTiltStrength|soundDevice|resourcePacks|incompatibleResourcePacks)/;
function parseOpts(t) { const m = new Map(); for (const l of t.split(/\r?\n/)) { const i = l.indexOf(':'); if (i > 0) m.set(l.slice(0, i), l.slice(i + 1)); } return m; }
function profileSave(id) {
  const src = path.join(D.gameDir(id), 'options.txt');
  if (!fs.existsSync(src)) throw new Error('В этой сборке ещё нет настроек: зайди в игру хотя бы раз');
  fs.mkdirSync(path.dirname(profFile()), { recursive: true });
  fs.copyFileSync(src, profFile());
  return profileInfo();
}
function profileInfo() { const f = profFile(); if (!fs.existsSync(f)) return null; const m = parseOpts(fs.readFileSync(f, 'utf8')); return { time: fs.statSync(f).mtimeMs, keys: [...m.keys()].filter(k => k.startsWith('key_')).length }; }
function profileClear() { fs.rmSync(profFile(), { force: true }); }
// Переносим только личные настройки; служебные строки сборки (версия данных, ресурспаки модпака) не трогаем
function profileApply(id, { force = true } = {}) {
  const f = profFile();
  if (!fs.existsSync(f)) return false;
  const dst = path.join(D.gameDir(id), 'options.txt');
  const mine = parseOpts(fs.readFileSync(f, 'utf8'));
  if (!fs.existsSync(dst)) {
    // новая сборка: берём файл целиком, кроме списка ресурспаков (у каждой сборки свои)
    const lines = [...mine].filter(([k]) => k !== 'resourcePacks' && k !== 'incompatibleResourcePacks').map(([k, v]) => `${k}:${v}`);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, lines.join('\n') + '\n');
    return true;
  }
  if (!force) return false;
  const cur = parseOpts(fs.readFileSync(dst, 'utf8'));
  for (const [k, v] of mine) if (KEEP_KEYS.test(k) && !/^(resourcePacks|incompatibleResourcePacks)$/.test(k)) cur.set(k, v);
  fs.writeFileSync(dst, [...cur].map(([k, v]) => `${k}:${v}`).join('\n') + '\n');
  return true;
}

// ================= Авто-настройка графики под компьютер =================
async function autoGraphics(id, gpu) {
  const ram = os.totalmem() / 1073741824, cores = os.cpus().length;
  const g = String(gpu || '').toLowerCase();
  const weakGpu = !g || /intel|uhd|hd graphics|iris xe|vega [0-9]\b|radeon\(tm\) graphics|mali|adreno|swiftshader|llvmpipe|microsoft basic/.test(g);
  const strongGpu = /rtx|rx [67]\d{3}|rx 9\d{3}|arc a7|gtx 1[06][6-8]0|gtx 10[78]0/.test(g);
  let tier = 1;
  if (!weakGpu && ram >= 12 && cores >= 6) tier = 2;
  if (strongGpu && ram >= 16 && cores >= 8) tier = 3;
  if (weakGpu && (ram < 8 || cores < 4)) tier = 0;
  const P = [
    { renderDistance: 6, simulationDistance: 5, graphicsMode: 0, particles: 2, entityShadows: false, ao: false, renderClouds: '"false"', biomeBlendRadius: 0, mipmapLevels: 0, maxFps: 120, entityDistanceScaling: 0.75 },
    { renderDistance: 10, simulationDistance: 8, graphicsMode: 0, particles: 1, entityShadows: true, ao: true, renderClouds: '"fast"', biomeBlendRadius: 1, mipmapLevels: 2, maxFps: 144, entityDistanceScaling: 1.0 },
    { renderDistance: 14, simulationDistance: 10, graphicsMode: 1, particles: 0, entityShadows: true, ao: true, renderClouds: '"true"', biomeBlendRadius: 2, mipmapLevels: 4, maxFps: 240, entityDistanceScaling: 1.0 },
    { renderDistance: 20, simulationDistance: 12, graphicsMode: 1, particles: 0, entityShadows: true, ao: true, renderClouds: '"true"', biomeBlendRadius: 3, mipmapLevels: 4, maxFps: 260, entityDistanceScaling: 1.25 },
  ][tier];
  const dst = path.join(D.gameDir(id), 'options.txt');
  const cur = fs.existsSync(dst) ? parseOpts(fs.readFileSync(dst, 'utf8')) : new Map();
  for (const [k, v] of Object.entries(P)) cur.set(k, String(v));
  cur.set('enableVsync', 'false');
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.writeFileSync(dst, [...cur].map(([k, v]) => `${k}:${v}`).join('\n') + '\n');
  return { tier, name: ['Слабый компьютер', 'Средний компьютер', 'Хороший компьютер', 'Мощный компьютер'][tier], renderDistance: P.renderDistance, gpu: gpu || 'не определена', ram: Math.round(ram), cores };
}

// ================= Импорт из других лаунчеров =================
function loaderFromJson(j) {
  const libs = (j.libraries || []).map(l => l.name || '');
  const find = re => { for (const n of libs) { const m = n.match(re); if (m) return m[1]; } return null; };
  let v;
  if ((v = find(/^net\.fabricmc:fabric-loader:(.+)$/))) return ['fabric', v];
  if ((v = find(/^org\.quiltmc:quilt-loader:(.+)$/))) return ['quilt', v];
  if ((v = find(/^net\.neoforged:(?:neoforge|forge):(.+?)(?::.*)?$/))) return ['neoforge', v.replace(/^[\d.]+-/, '')];
  if ((v = find(/^net\.minecraftforge:(?:forge|fmlloader):(.+?)(?::.*)?$/))) return ['forge', v.split('-').length > 1 ? v.split('-')[1] : v];
  const id = j.id || '';
  if (/forge/i.test(id)) { const m = id.match(/forge-?([\d.]+)$/i) || id.match(/-forge-?([\d.]+)/i); return ['forge', m ? m[1] : null]; }
  return ['vanilla', null];
}
function countJars(d) { try { return fs.readdirSync(d).filter(f => f.endsWith('.jar')).length; } catch { return 0; } }
function countWorlds(d) { try { return fs.readdirSync(d).filter(f => fs.existsSync(path.join(d, f, 'level.dat'))).length; } catch { return 0; } }

function scanOfficial() {
  const root = path.join(D.appData, '.minecraft');
  const out = [];
  const vdir = path.join(root, 'versions');
  if (!fs.existsSync(vdir)) return out;
  const tl = fs.existsSync(path.join(root, 'TlauncherProfiles.json')) || fs.existsSync(path.join(D.appData, '.tlauncher'));
  for (const name of fs.readdirSync(vdir)) {
    const jf = path.join(vdir, name, name + '.json');
    if (!fs.existsSync(jf)) continue;
    let j; try { j = JSON.parse(fs.readFileSync(jf, 'utf8')); } catch { continue; }
    const mc = j.inheritsFrom || (j.id && /^\d+\.\d+(\.\d+)?$/.test(j.id) ? j.id : null) || (name.match(/(\d+\.\d+(?:\.\d+)?)/) || [])[1];
    if (!mc) continue;
    const [loader, loaderVersion] = loaderFromJson(j);
    // TLauncher с отдельными папками держит моды прямо в папке версии
    const own = fs.existsSync(path.join(vdir, name, 'mods')) || fs.existsSync(path.join(vdir, name, 'saves'));
    const dir = own ? path.join(vdir, name) : root;
    if (loader === 'vanilla' && !own) continue; // чистую ванилу без своей папки переносить нечего
    out.push({ source: tl ? 'TLauncher' : 'Официальный лаунчер', name: name, mcVersion: mc, loader, loaderVersion, dir, mods: loader === 'vanilla' ? 0 : countJars(path.join(dir, 'mods')), worlds: countWorlds(path.join(dir, 'saves')), shared: !own });
  }
  return out;
}
function scanPrism() {
  const out = [];
  for (const base of ['PrismLauncher', 'MultiMC', 'PolyMC'].map(n => path.join(D.appData, n, 'instances'))) {
    if (!fs.existsSync(base)) continue;
    for (const name of fs.readdirSync(base)) {
      const d = path.join(base, name);
      const pack = path.join(d, 'mmc-pack.json');
      if (!fs.existsSync(pack)) continue;
      let p; try { p = JSON.parse(fs.readFileSync(pack, 'utf8')); } catch { continue; }
      const c = uid => (p.components || []).find(x => x.uid === uid);
      const mc = c('net.minecraft')?.version;
      if (!mc) continue;
      let loader = 'vanilla', lv = null;
      for (const [uid, l] of [['net.fabricmc.fabric-loader', 'fabric'], ['org.quiltmc.quilt-loader', 'quilt'], ['net.neoforged', 'neoforge'], ['net.minecraftforge', 'forge']]) if (c(uid)) { loader = l; lv = c(uid).version; break; }
      let title = name;
      try { const cfg = fs.readFileSync(path.join(d, 'instance.cfg'), 'utf8'); title = (cfg.match(/^name=(.+)$/m) || [])[1] || name; } catch {}
      const gd = ['.minecraft', 'minecraft'].map(x => path.join(d, x)).find(x => fs.existsSync(x)) || path.join(d, '.minecraft');
      out.push({ source: base.includes('MultiMC') ? 'MultiMC' : base.includes('PolyMC') ? 'PolyMC' : 'Prism', name: title, mcVersion: mc, loader, loaderVersion: lv, dir: gd, mods: countJars(path.join(gd, 'mods')), worlds: countWorlds(path.join(gd, 'saves')) });
    }
  }
  return out;
}
function importScan() {
  const already = new Set(D.listInstances().map(i => i.importedFrom).filter(Boolean));
  return [...scanOfficial(), ...scanPrism()].map(x => ({ ...x, done: already.has(x.dir + '|' + x.name) }));
}
function importOne(item, { worlds = true } = {}) {
  const inst = D.createInstance({ name: item.name, mcVersion: item.mcVersion, loader: item.loader, loaderVersion: item.loaderVersion, group: item.source });
  const gd = D.gameDir(inst.id);
  const folders = ['resourcepacks', 'shaderpacks', 'config', 'screenshots', 'schematics', 'defaultconfigs', 'kubejs'];
  if (item.loader !== 'vanilla') folders.unshift('mods');
  if (worlds) folders.push('saves');
  for (const f of folders) {
    const s = path.join(item.dir, f);
    if (fs.existsSync(s)) fs.cpSync(s, path.join(gd, f), { recursive: true, force: true });
  }
  for (const f of ['options.txt', 'servers.dat', 'optionsof.txt', 'optionsshaders.txt']) { const s = path.join(item.dir, f); if (fs.existsSync(s)) fs.copyFileSync(s, path.join(gd, f)); }
  inst.importedFrom = item.dir + '|' + item.name;
  D.saveInst(inst);
  return inst;
}

// ================= Обновление модпака одной кнопкой (миры и настройки остаются) =================
async function packCheck(inst) {
  if (!inst.pack || inst.pack.source !== 'modrinth' || !inst.pack.projectId) return null;
  const loaders = inst.loader === 'vanilla' ? [] : [inst.loader];
  const q = new URLSearchParams({ game_versions: JSON.stringify([inst.mcVersion]) });
  if (loaders.length) q.set('loaders', JSON.stringify(loaders));
  const list = await D.getJSON(`https://api.modrinth.com/v2/project/${inst.pack.projectId}/version?${q}`);
  const latest = list.filter(v => v.version_type === 'release')[0] || list[0];
  if (!latest || latest.id === inst.pack.versionId) return null;
  const curIdx = list.findIndex(v => v.id === inst.pack.versionId);
  if (curIdx !== -1 && curIdx < list.indexOf(latest)) return null;
  return { versionId: latest.id, version: latest.version_number, name: latest.name, date: latest.date_published, changelog: (latest.changelog || '').slice(0, 2000) };
}
async function packUpdate(inst, versionId, progress) {
  const gd = D.gameDir(inst.id);
  // на всякий случай: старые моды и конфиги лежат рядом, если новая версия не понравится
  const stamp = new Date().toISOString().slice(0, 10);
  const keep = path.join(D.instDir(inst.id), `before-update-${stamp}`);
  fs.rmSync(keep, { recursive: true, force: true });
  fs.mkdirSync(keep, { recursive: true });
  for (const f of ['mods', 'config']) { const s = path.join(gd, f); if (fs.existsSync(s)) fs.cpSync(s, path.join(keep, f), { recursive: true }); }
  // личное, что модпак мог бы перезаписать
  const personal = {};
  for (const f of ['options.txt', 'servers.dat', 'optionsof.txt', 'optionsshaders.txt']) { const p = path.join(gd, f); if (fs.existsSync(p)) personal[f] = fs.readFileSync(p); }
  // моды, которые игрок поставил сам (их нет в старом модпаке), переносим в новую версию
  const oldPack = new Set(inst.pack.files || []);
  const userMods = oldPack.size ? fs.readdirSync(path.join(gd, 'mods')).filter(f => f.endsWith('.jar') && !oldPack.has(f)) : [];
  fs.rmSync(path.join(gd, 'mods'), { recursive: true, force: true });
  fs.mkdirSync(path.join(gd, 'mods'), { recursive: true });
  try {
    const r = await D.content.installPack({ kind: 'modrinth', versionId }, gd, D.TMP, null, progress);
    const packFiles = fs.readdirSync(path.join(gd, 'mods'));
    for (const f of userMods) { const s = path.join(keep, 'mods', f); if (fs.existsSync(s) && !packFiles.includes(f)) fs.copyFileSync(s, path.join(gd, 'mods', f)); }
    for (const [f, b] of Object.entries(personal)) fs.writeFileSync(path.join(gd, f), b);
    inst.loaderVersion = r.loaderVersion || inst.loaderVersion;
    inst.mcVersion = r.mcVersion || inst.mcVersion;
    inst.pack = { ...inst.pack, versionId, version: r.packVersion || inst.pack.version, files: packFiles };
    D.saveInst(inst);
    return { version: inst.pack.version, kept: userMods.length, backup: keep };
  } catch (e) {
    // откат: возвращаем старые моды
    fs.rmSync(path.join(gd, 'mods'), { recursive: true, force: true });
    fs.cpSync(path.join(keep, 'mods'), path.join(gd, 'mods'), { recursive: true });
    throw e;
  }
}

module.exports = { init, checkMods, fixMods, profileSave, profileInfo, profileClear, profileApply, autoGraphics, importScan, importOne, packCheck, packUpdate };
