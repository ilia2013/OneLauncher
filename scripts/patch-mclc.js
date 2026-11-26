// minecraft-launcher-core определяет «новизну» версии по второй цифре (1.21 -> 21).
// Новые версии Minecraft нумеруются по году (26.3), поэтому учим его понимать их.
const fs = require('fs');
const path = require('path');
const dir = path.join(__dirname, '..', 'node_modules', 'minecraft-launcher-core', 'components');
const helper = "const __mcMinor = id => { id = String(id || ''); const w = id.match(/^(\\d\\d)w\\d\\d/); if (w) return +w[1] >= 21 ? 99 : 12; const p = id.split('.').map(n => parseInt(n, 10) || 0); return p[0] >= 2 ? 99 : p[1] }\n";
const patches = {
  'handler.js': [["parseInt(this.version.id.split('.')[1])", '__mcMinor(this.version.id)'], ["json.inheritsFrom.split('.')[1]", '__mcMinor(json.inheritsFrom)']],
  'launcher.js': [["parseInt(versionFile.id.split('.')[1])", '__mcMinor(versionFile.id)']],
};
for (const [file, reps] of Object.entries(patches)) {
  const p = path.join(dir, file);
  if (!fs.existsSync(p)) continue;
  let s = fs.readFileSync(p, 'utf8');
  if (s.includes('__mcMinor =')) continue;
  for (const [a, b] of reps) s = s.split(a).join(b);
  s = helper + s;
  fs.writeFileSync(p, s);
  console.log('patched', file);
}
