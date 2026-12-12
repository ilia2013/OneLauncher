// Поделиться сборкой: короткий код для чата или файл .mrpack
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const AdmZip = require('adm-zip');
const { getJSON, postJSON, download, pool, safeJoin } = require('./net');

const MR = 'https://api.modrinth.com/v2';
const FOLDERS = ['mods', 'resourcepacks', 'shaderpacks'];
const PREFIX = 'OL1:';

const hashFile = (file, algo) => crypto.createHash(algo).update(fs.readFileSync(file)).digest('hex');

// узнаём файлы сборки на Modrinth по хешу (так находятся и моды, поставленные вручную)
async function identify(gameDir) {
  const files = [];
  for (const folder of FOLDERS) {
    const dir = path.join(gameDir, folder);
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      if (name.endsWith('.disabled') || name.endsWith('.part') || !fs.statSync(full).isFile()) continue;
      files.push({ folder, name, full, sha1: hashFile(full, 'sha1') });
    }
  }
  let map = {};
  for (let i = 0; i < files.length; i += 300) {
    const chunk = files.slice(i, i + 300).map(f => f.sha1);
    Object.assign(map, await postJSON(`${MR}/version_files`, { hashes: chunk, algorithm: 'sha1' }));
  }
  for (const f of files) f.version = map[f.sha1] || null;
  return files;
}

async function makeCode(inst, gameDir) {
  const files = await identify(gameDir);
  const known = files.filter(f => f.version);
  const payload = { n: inst.name, v: inst.mcVersion, l: inst.loader, lv: inst.loaderVersion || undefined, m: [...new Set(known.map(f => f.version.id))] };
  const code = PREFIX + zlib.deflateRawSync(Buffer.from(JSON.stringify(payload)), { level: 9 }).toString('base64url');
  return { code, count: payload.m.length, missing: files.filter(f => !f.version).map(f => f.name) };
}

function parseCode(text) {
  const m = String(text || '').replace(/\s+/g, '').match(/OL1:([A-Za-z0-9_-]+)/);
  if (!m) throw new Error('Это не код сборки OneLauncher');
  const data = JSON.parse(zlib.inflateRawSync(Buffer.from(m[1], 'base64url')).toString('utf8'));
  if (!data.v || !Array.isArray(data.m)) throw new Error('Код сборки повреждён');
  return { name: data.n || 'Сборка друга', mcVersion: data.v, loader: data.l || 'vanilla', loaderVersion: data.lv || null, versions: data.m };
}

// ставит файлы по списку id версий Modrinth
async function installVersions(inst, gameDir, versionIds, progress = () => {}) {
  const versions = [];
  for (let i = 0; i < versionIds.length; i += 100) {
    versions.push(...await getJSON(`${MR}/versions?ids=${encodeURIComponent(JSON.stringify(versionIds.slice(i, i + 100)))}`));
  }
  const projectIds = [...new Set(versions.map(v => v.project_id))];
  const projects = [];
  for (let i = 0; i < projectIds.length; i += 100) {
    projects.push(...await getJSON(`${MR}/projects?ids=${encodeURIComponent(JSON.stringify(projectIds.slice(i, i + 100)))}`));
  }
  const byId = Object.fromEntries(projects.map(p => [p.id, p]));
  const folderOf = { mod: 'mods', resourcepack: 'resourcepacks', shader: 'shaderpacks' };
  inst.content = inst.content || {};
  await pool(versions, 8, async v => {
    const p = byId[v.project_id] || {};
    const file = v.files.find(f => f.primary) || v.files[0];
    const folder = folderOf[p.project_type] || 'mods';
    await download(file.url, safeJoin(path.join(gameDir, folder), file.filename), { sha1: file.hashes?.sha1 });
    inst.content[v.project_id] = { file: file.filename, type: p.project_type || 'mod', version: v.version_number, versionId: v.id, title: p.title || null, icon: p.icon_url || null };
  }, (d, t) => progress({ task: 'Скачиваю моды', current: d, total: t }));
  return versions.length;
}

// .mrpack: моды ссылками на Modrinth, всё остальное (конфиги, свои моды) внутри архива
async function exportMrpack(inst, gameDir, outFile) {
  const files = await identify(gameDir);
  const zip = new AdmZip();
  const index = {
    formatVersion: 1, game: 'minecraft', versionId: '1.0.0', name: inst.name, summary: 'Сборка из OneLauncher',
    files: [], dependencies: { minecraft: inst.mcVersion },
  };
  if (inst.loader === 'fabric') index.dependencies['fabric-loader'] = inst.loaderVersion;
  if (inst.loader === 'quilt') index.dependencies['quilt-loader'] = inst.loaderVersion;
  if (inst.loader === 'forge') index.dependencies.forge = inst.loaderVersion;
  if (inst.loader === 'neoforge') index.dependencies.neoforge = inst.loaderVersion;
  for (const f of files) {
    const vf = f.version && f.version.files.find(x => x.hashes.sha1 === f.sha1);
    if (vf) {
      index.files.push({ path: `${f.folder}/${f.name}`, hashes: { sha1: f.sha1, sha512: hashFile(f.full, 'sha512') }, env: { client: 'required', server: 'optional' }, downloads: [vf.url], fileSize: fs.statSync(f.full).size });
    } else {
      zip.addLocalFile(f.full, `overrides/${f.folder}`);
    }
  }
  const cfg = path.join(gameDir, 'config');
  if (fs.existsSync(cfg)) zip.addLocalFolder(cfg, 'overrides/config');
  zip.addFile('modrinth.index.json', Buffer.from(JSON.stringify(index, null, 2)));
  zip.writeZip(outFile);
  return { linked: index.files.length, bundled: files.length - index.files.length };
}

module.exports = { makeCode, parseCode, installVersions, exportMrpack };
