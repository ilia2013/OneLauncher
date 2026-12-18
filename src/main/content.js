// Modrinth (моды, модпаки, ресурспаки, шейдеры) и CurseForge (модпаки, карты)
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
const { getJSON, postJSON, download, pool, safeJoin } = require('./net');

const MR = 'https://api.modrinth.com/v2';
const CF = 'https://api.curseforge.com/v1';
const FOLDER = { mod: 'mods', resourcepack: 'resourcepacks', shader: 'shaderpacks' };
const CF_CLASS_FOLDER = { 6: 'mods', 12: 'resourcepacks', 6552: 'shaderpacks' };

// ================= Modrinth =================
async function search({ query = '', type = 'mod', loader, loaders, gameVersion, sort = 'relevance', offset = 0, limit = 30 }) {
  const facets = [[`project_type:${type}`]];
  if (loader && type === 'mod') facets.push([`categories:${loader}`]);
  if (loaders && loaders.length) facets.push(loaders.map(l => `categories:${l}`));
  if (gameVersion) facets.push([`versions:${gameVersion}`]);
  const q = new URLSearchParams({ query, index: sort, offset, limit, facets: JSON.stringify(facets) });
  return getJSON(`${MR}/search?${q}`);
}

async function randomProjects(count = 60) {
  const list = await getJSON(`${MR}/projects_random?count=${count}`);
  return list.filter(p => p.icon_url).map(p => ({
    id: p.id, slug: p.slug, title: p.title, description: p.description,
    icon_url: p.icon_url, downloads: p.downloads, project_type: p.project_type,
  }));
}

const project = id => getJSON(`${MR}/project/${id}`);

async function versions(id, { loader, gameVersion } = {}) {
  const q = new URLSearchParams();
  if (loader) q.set('loaders', JSON.stringify([loader]));
  if (gameVersion) q.set('game_versions', JSON.stringify([gameVersion]));
  return getJSON(`${MR}/project/${id}/version?${q}`);
}

/** Ставит мод/ресурспак/шейдер в сборку вместе с обязательными зависимостями. */
async function installProject(inst, gameDir, projectId, type, log = () => {}, firstVersionId = null) {
  const installed = inst.content || (inst.content = {});
  const queue = [{ projectId, type, versionId: firstVersionId }];
  const seen = new Set();
  const added = [];
  while (queue.length) {
    const { projectId: pid, type: t, versionId } = queue.shift();
    if (seen.has(pid) || (pid !== projectId && installed[pid])) continue;
    seen.add(pid);

    let ver;
    if (versionId) ver = await getJSON(`${MR}/version/${versionId}`);
    else {
      const loader = t === 'mod' ? (inst.loader === 'vanilla' ? null : inst.loader) : null;
      let list = await versions(pid, { loader, gameVersion: inst.mcVersion });
      // Quilt запускает и моды для Fabric
      if (!list.length && loader === 'quilt') list = await versions(pid, { loader: 'fabric', gameVersion: inst.mcVersion });
      ver = list.find(v => v.version_type === 'release') || list[0];
    }
    if (!ver) throw new Error(`Нет версии для Minecraft ${inst.mcVersion}${inst.loader !== 'vanilla' ? ' / ' + inst.loader : ''}`);
    let proj = {};
    try { proj = await project(pid); } catch { /* иконка не обязательна */ }

    const file = ver.files.find(f => f.primary) || ver.files[0];
    const dir = path.join(gameDir, FOLDER[t] || 'mods');
    if (installed[pid]?.file) { try { fs.rmSync(path.join(dir, installed[pid].file), { force: true }); } catch {} }
    log(`Скачиваю ${file.filename}`);
    await download(file.url, safeJoin(dir, file.filename), { sha1: file.hashes?.sha1 });
    installed[pid] = { file: file.filename, type: t, version: ver.version_number, versionId: ver.id, title: proj.title || null, icon: proj.icon_url || null };
    added.push(proj.title || file.filename);

    for (const dep of ver.dependencies || []) {
      if (dep.dependency_type !== 'required') continue;
      if (dep.project_id) queue.push({ projectId: dep.project_id, type: 'mod', versionId: dep.version_id });
      else if (dep.version_id) {
        const v = await getJSON(`${MR}/version/${dep.version_id}`);
        queue.push({ projectId: v.project_id, type: 'mod', versionId: dep.version_id });
      }
    }
  }
  return added;
}

// ================= Модпаки =================
function extractOverrides(zip, gameDir, prefixes, keepExisting = false) {
  for (const entry of zip.getEntries()) {
    for (const prefix of prefixes) {
      if (!entry.entryName.startsWith(prefix) || entry.isDirectory) continue;
      const dest = safeJoin(gameDir, entry.entryName.slice(prefix.length));
      // при обновлении сборки не трогаем то, что игрок уже настроил (конфиги, выбранный шейдер)
      if (keepExisting && fs.existsSync(dest)) continue;
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, entry.getData());
    }
  }
}

async function unpackMrpack(zip, gameDir, progress) {
  const index = JSON.parse(zip.readAsText('modrinth.index.json'));
  const deps = index.dependencies || {};
  let loader = 'vanilla', loaderVersion = null;
  if (deps['fabric-loader']) { loader = 'fabric'; loaderVersion = deps['fabric-loader']; }
  else if (deps['quilt-loader']) { loader = 'quilt'; loaderVersion = deps['quilt-loader']; }
  else if (deps.neoforge) { loader = 'neoforge'; loaderVersion = deps.neoforge; }
  else if (deps.forge) { loader = 'forge'; loaderVersion = deps.forge; }

  const files = (index.files || []).filter(f => !f.env || f.env.client !== 'unsupported');
  await pool(files, 10, f => download(f.downloads[0], safeJoin(gameDir, f.path), { sha1: f.hashes?.sha1 }),
    (d, t) => progress({ task: 'Скачиваю файлы модпака', current: d, total: t }));
  extractOverrides(zip, gameDir, ['overrides/', 'client-overrides/']);
  return { mcVersion: deps.minecraft, loader, loaderVersion, name: index.name, packVersion: index.versionId, blocked: [] };
}

async function unpackCurseforge(zip, gameDir, apiKey, progress, opts = {}) {
  if (!apiKey) throw new Error('Для модпаков CurseForge нужен API-ключ (Настройки → Ключ CurseForge API).');
  const man = JSON.parse(zip.readAsText('manifest.json'));
  const ml = (man.minecraft.modLoaders || []).find(l => l.primary) || man.minecraft.modLoaders?.[0];
  let loader = 'vanilla', loaderVersion = null;
  if (ml) {
    const [kind, ...rest] = ml.id.split('-');
    if (['fabric', 'quilt', 'forge', 'neoforge'].includes(kind)) { loader = kind; loaderVersion = rest.join('-'); }
    else throw new Error('Неизвестный загрузчик модпака: ' + ml.id);
  }
  const ids = (man.files || []).filter(f => f.required !== false);
  const H = { 'x-api-key': apiKey };
  const filesInfo = ids.length ? (await postJSON(`${CF}/mods/files`, { fileIds: ids.map(f => f.fileID) }, H)).data : [];
  const modsInfo = ids.length ? (await postJSON(`${CF}/mods`, { modIds: [...new Set(ids.map(f => f.projectID))] }, H)).data : [];
  const classOf = Object.fromEntries(modsInfo.map(m => [m.id, m.classId]));
  const nameOf = Object.fromEntries(modsInfo.map(m => [m.id, { name: m.name, url: m.links?.websiteUrl }]));

  const blocked = [];
  const ok = filesInfo.filter(f => {
    if (f.downloadUrl) return true;
    // уже скачан вручную раньше — не просим ещё раз
    if (fs.existsSync(path.join(gameDir, CF_CLASS_FOLDER[classOf[f.modId]] || 'mods', f.fileName))) return false;
    blocked.push({ name: nameOf[f.modId]?.name || f.fileName, file: f.fileName, url: nameOf[f.modId]?.url ? `${nameOf[f.modId].url}/files/${f.id}` : null });
    return false;
  });
  await pool(ok, 10, f => {
    const folder = CF_CLASS_FOLDER[classOf[f.modId]] || 'mods';
    const sha1 = f.hashes?.find(h => h.algo === 1)?.value;
    return download(f.downloadUrl, safeJoin(path.join(gameDir, folder), f.fileName), { sha1 });
  }, (d, t) => progress({ task: 'Скачиваю файлы модпака', current: d, total: t }));
  extractOverrides(zip, gameDir, [(man.overrides || 'overrides') + '/'], !!opts.keepOverrides);
  const files = filesInfo.map(f => ({ folder: CF_CLASS_FOLDER[classOf[f.modId]] || 'mods', file: f.fileName }));
  return { mcVersion: man.minecraft.version, loader, loaderVersion, name: man.name, packVersion: man.version, blocked, files };
}

/**
 * Разворачивает модпак в папку игры. source:
 *   { kind: 'modrinth', versionId } | { kind: 'curseforge', modId, fileId } | { kind: 'file', path }
 */
// Архив сборки OneLauncher (instance.json + minecraft/) или Prism/MultiMC (mmc-pack.json + .minecraft/)
function unpackInstanceZip(zip, gameDir) {
  const entries = zip.getEntries();
  const find = name => entries.find(e => e.entryName === name || e.entryName.endsWith('/' + name));
  const ol = find('instance.json'), mmc = find('mmc-pack.json');
  if (!ol && !mmc) return null;
  const root = (ol || mmc).entryName.slice(0, -(ol ? 'instance.json' : 'mmc-pack.json').length);
  let info = { mcVersion: null, loader: 'vanilla', loaderVersion: null, name: null };
  if (ol) {
    const j = JSON.parse(ol.getData().toString('utf8'));
    info = { mcVersion: j.mcVersion, loader: j.loader || 'vanilla', loaderVersion: j.loaderVersion || null, name: j.name };
  } else {
    const j = JSON.parse(mmc.getData().toString('utf8'));
    const comp = uid => (j.components || []).find(c => c.uid === uid);
    info.mcVersion = comp('net.minecraft')?.version || null;
    const L = [['net.neoforged', 'neoforge'], ['net.minecraftforge', 'forge'], ['net.fabricmc.fabric-loader', 'fabric'], ['org.quiltmc.quilt-loader', 'quilt']];
    for (const [uid, l] of L) { const c = comp(uid); if (c) { info.loader = l; info.loaderVersion = c.version || null; break; } }
    const cfg = find('instance.cfg');
    if (cfg) { const m = cfg.getData().toString('utf8').match(/^name=(.*)$/m); if (m) info.name = m[1].trim(); }
  }
  const sub = [root + 'minecraft/', root + '.minecraft/'].find(pre => entries.some(e => e.entryName.startsWith(pre)));
  if (sub) extractOverrides(zip, gameDir, [sub]);
  return { ...info, packVersion: null, blocked: [] };
}

async function installPack(source, gameDir, tmpDir, apiKey, progress = () => {}, opts = {}) {
  let packPath, temp = false;
  progress({ task: 'Скачиваю модпак', current: 0, total: 1 });
  if (source.kind === 'modrinth') {
    const ver = await getJSON(`${MR}/version/${source.versionId}`);
    const file = ver.files.find(f => f.primary) || ver.files[0];
    packPath = await download(file.url, path.join(tmpDir, file.filename), { sha1: file.hashes?.sha1 }); temp = true;
  } else if (source.kind === 'curseforge') {
    const f = (await getJSON(`${CF}/mods/${source.modId}/files/${source.fileId}`, { 'x-api-key': apiKey })).data;
    if (!f.downloadUrl) throw new Error('Автор запретил скачивать этот модпак через лаунчеры. Скачай .zip на сайте CurseForge и выбери «Импорт из файла».');
    packPath = await download(f.downloadUrl, path.join(tmpDir, f.fileName)); temp = true;
  } else packPath = source.path;

  try {
    const zip = new AdmZip(packPath);
    if (zip.getEntry('modrinth.index.json')) return await unpackMrpack(zip, gameDir, progress);
    if (zip.getEntry('manifest.json')) return await unpackCurseforge(zip, gameDir, apiKey, progress, opts);
    const inst = unpackInstanceZip(zip, gameDir);
    if (inst) return inst;
    throw new Error('Это не модпак: в архиве нет modrinth.index.json или manifest.json.');
  } finally { if (temp) fs.rmSync(packPath, { force: true }); }
}

// ================= CurseForge: поиск =================
async function cfSearch(apiKey, { classId, query = '', gameVersion = '', sort = 2 }) {
  if (!apiKey) throw new Error('NO_KEY');
  const q = new URLSearchParams({ gameId: 432, classId, searchFilter: query, sortField: sort, sortOrder: 'desc', pageSize: 40 });
  if (gameVersion) q.set('gameVersion', gameVersion);
  const res = await getJSON(`${CF}/mods/search?${q}`, { 'x-api-key': apiKey });
  return res.data.map(m => ({
    id: m.id, title: m.name, description: m.summary, icon_url: m.logo?.thumbnailUrl,
    downloads: m.downloadCount, author: m.authors?.[0]?.name, url: m.links?.websiteUrl,
    screenshots: (m.screenshots || []).slice(0, 4).map(s => s.thumbnailUrl),
    files: (m.latestFiles || []).map(f => ({ id: f.id, name: f.displayName, downloadUrl: f.downloadUrl, gameVersions: f.gameVersions })),
  }));
}
const cfDescription = async (apiKey, id) => (await getJSON(`${CF}/mods/${id}/description`, { 'x-api-key': apiKey })).data;
// Файлы проекта CurseForge под версию игры и загрузчик (для выбора версии, как в Prism)
const CF_LOADER = { forge: 1, fabric: 4, quilt: 5, neoforge: 6 };
async function cfFiles(apiKey, modId, { gameVersion = '', loader = '' } = {}) {
  const q = new URLSearchParams({ pageSize: 50 });
  if (gameVersion) q.set('gameVersion', gameVersion);
  if (CF_LOADER[loader]) q.set('modLoaderType', CF_LOADER[loader]);
  const res = await getJSON(`${CF}/mods/${modId}/files?${q}`, { 'x-api-key': apiKey });
  return (res.data || []).map(f => ({ id: f.id, name: f.displayName, fileName: f.fileName, releaseType: f.releaseType, date: f.fileDate, downloadUrl: f.downloadUrl, gameVersions: f.gameVersions, deps: (f.dependencies || []).filter(d => d.relationType === 3).map(d => d.modId) }));
}
// Ставит мод/ресурспак/шейдер с CurseForge вместе с обязательными зависимостями.
// Файлы, которые автор запретил качать из лаунчеров, возвращаются в blocked (их качают со страницы мода).
async function cfInstall(apiKey, inst, gameDir, modId, classId, fileId, log = () => {}) {
  const installed = inst.content || (inst.content = {});
  const loader = inst.loader === 'vanilla' ? '' : inst.loader;
  const queue = [{ id: modId, fileId, classId }], seen = new Set(), added = [], blocked = [];
  while (queue.length) {
    const it = queue.shift();
    if (seen.has(it.id) || (it.id !== modId && installed['cf:' + it.id])) continue;
    seen.add(it.id);
    const mod = (await getJSON(`${CF}/mods/${it.id}`, { 'x-api-key': apiKey })).data;
    const cls = mod.classId || it.classId || 6;
    const folder = CF_CLASS_FOLDER[cls] || 'mods';
    let file;
    if (it.fileId) file = (await getJSON(`${CF}/mods/${it.id}/files/${it.fileId}`, { 'x-api-key': apiKey })).data;
    else {
      let list = await cfFiles(apiKey, it.id, { gameVersion: inst.mcVersion, loader: cls === 6 ? loader : '' });
      if (!list.length && cls === 6 && loader === 'quilt') list = await cfFiles(apiKey, it.id, { gameVersion: inst.mcVersion, loader: 'fabric' });
      const f = list.find(x => x.releaseType === 1) || list[0];
      if (!f) throw new Error(`У «${mod.name}» нет файла для Minecraft ${inst.mcVersion}${loader ? ' / ' + loader : ''}`);
      file = (await getJSON(`${CF}/mods/${it.id}/files/${f.id}`, { 'x-api-key': apiKey })).data;
    }
    const meta = { file: file.fileName, type: folder === 'mods' ? 'mod' : folder.replace(/s$/, ''), version: file.displayName, title: mod.name, icon: mod.logo?.thumbnailUrl || null, source: 'curseforge' };
    if (!file.downloadUrl) {
      blocked.push({ name: mod.name, file: file.fileName, url: mod.links?.websiteUrl ? `${mod.links.websiteUrl}/files/${file.id}` : null });
      installed['cf:' + it.id] = meta;
    } else {
      const dir = path.join(gameDir, folder);
      const old = installed['cf:' + it.id]?.file;
      if (old && old !== file.fileName) { try { fs.rmSync(path.join(dir, old), { force: true }); } catch {} }
      log(`Скачиваю ${file.fileName}`);
      await download(file.downloadUrl, safeJoin(dir, file.fileName));
      installed['cf:' + it.id] = meta;
      added.push(mod.name);
    }
    for (const d of file.dependencies || []) if (d.relationType === 3) queue.push({ id: d.modId, classId: 6 });
  }
  return { added, blocked };
}

// Распаковывает zip-мир в saves; понимает и мир в корне архива, и во вложенной папке
function extractWorld(zipPath, savesDir, fallbackName) {
  const zip = new AdmZip(zipPath);
  const levels = zip.getEntries().filter(e => /(^|\/)level\.dat$/.test(e.entryName));
  if (!levels.length) throw new Error('Это не мир Minecraft: в архиве нет level.dat.');
  const names = [];
  for (const lv of levels) {
    const prefix = lv.entryName.slice(0, -'level.dat'.length);
    let name = prefix ? prefix.replace(/\/$/, '').split('/').pop() : fallbackName;
    name = name.replace(/[<>:"/\\|?*]/g, '_') || 'World';
    let target = path.join(savesDir, name), n = 2;
    while (fs.existsSync(target)) target = path.join(savesDir, `${name} (${n++})`);
    for (const e of zip.getEntries()) {
      if (!e.entryName.startsWith(prefix) || e.isDirectory) continue;
      const dest = safeJoin(target, e.entryName.slice(prefix.length));
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, e.getData());
    }
    names.push(path.basename(target));
  }
  return names;
}

// ================= Метаданные модов из .jar (имя, версия, иконка) =================
const metaCache = new Map();
// кэш описаний модов на диске: список модов открывается мгновенно и после перезапуска лаунчера
let metaFile = null, metaSaveT = null;
function initMetaCache(file) {
  metaFile = file;
  try { for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')))) metaCache.set(k, v); } catch {}
}
function saveMetaCache() {
  if (!metaFile) return;
  clearTimeout(metaSaveT);
  metaSaveT = setTimeout(() => {
    try {
      // держим не больше 3000 записей, старые выкидываем
      while (metaCache.size > 3000) metaCache.delete(metaCache.keys().next().value);
      fs.mkdirSync(path.dirname(metaFile), { recursive: true });
      fs.writeFileSync(metaFile, JSON.stringify(Object.fromEntries(metaCache)));
    } catch {}
  }, 1500);
}
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
function readJarMeta(file, mtime) {
  const key = file + ':' + mtime;
  if (metaCache.has(key)) return metaCache.get(key);
  let meta = null;
  try {
    const zip = new AdmZip(file);
    let name, version, iconPath, desc, modId, depends = [];
    const fab = zip.getEntry('fabric.mod.json');
    const qlt = zip.getEntry('quilt.mod.json');
    const toml = zip.getEntry('META-INF/mods.toml') || zip.getEntry('META-INF/neoforge.mods.toml');
    if (fab) {
      const j = JSON.parse(zip.readAsText(fab).replace(/^﻿/, '').replace(/[\u0000-\u001f]+/g, ' '));
      name = j.name || j.id; version = j.version; desc = j.description; modId = j.id; depends = Object.keys(j.depends || {});
      iconPath = typeof j.icon === 'string' ? j.icon : j.icon && Object.values(j.icon).pop();
    } else if (qlt) {
      const j = JSON.parse(zip.readAsText(qlt)).quilt_loader || {};
      name = j.metadata?.name || j.id; version = j.version; desc = j.metadata?.description; modId = j.id;
      iconPath = typeof j.metadata?.icon === 'string' ? j.metadata.icon : j.metadata?.icon && Object.values(j.metadata.icon).pop();
    } else if (toml) {
      const t = zip.readAsText(toml);
      name = (t.match(/displayName\s*=\s*"([^"]+)"/) || [])[1];
      version = (t.match(/^\s*version\s*=\s*"([^"]+)"/m) || [])[1];
      iconPath = (t.match(/logoFile\s*=\s*"([^"]+)"/) || [])[1];
    }
    let icon = null;
    if (iconPath) {
      const e = zip.getEntry(iconPath.replace(/^\//, ''));
      const ext = iconPath.split('.').pop().toLowerCase();
      if (e && MIME[ext] && e.header.size < 600000) icon = `data:${MIME[ext]};base64,${e.getData().toString('base64')}`;
    }
    if (version && /\$\{/.test(version)) version = null;
    meta = { name: name || null, version: version || null, icon, description: desc || null, id: modId || null, depends };
  } catch { meta = null; }
  metaCache.set(key, meta);
  saveMetaCache();
  return meta;
}

module.exports = { cfFiles, cfInstall, initMetaCache, search, randomProjects, project, versions, installProject, installPack, cfSearch, cfDescription, extractWorld, readJarMeta, FOLDER };
