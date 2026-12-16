// Видеокарта для игры. На ноутбуках две видеокарты: встроенная (Intel/AMD) и мощная (NVIDIA/AMD).
// Windows по умолчанию отдаёт Java встроенную, и игра идёт в 3-5 раз медленнее.
// Записываем для javaw.exe ту же настройку, что ставится вручную в «Параметры → Дисплей → Графика → Высокая производительность».
const path = require('path');
const { execFile } = require('child_process');

const KEY = 'HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences';
const INTEGRATED = /Intel|Iris|UHD Graphics|HD Graphics|Radeon\(TM\) (Vega )?Graphics|Radeon Graphics|AMD Radeon\(TM\) \d+M|Microsoft Basic/i;

function reg(args) {
  return new Promise(resolve => execFile('reg', args, { windowsHide: true, timeout: 8000 }, (e, out) => resolve(e ? null : String(out || ''))));
}

let listCache = null;
async function list(app) {
  if (listCache) return listCache;
  try {
    const g = await app.getGPUInfo('basic');
    listCache = (g.gpuDevice || []).map(d => ({
      name: d.deviceString || (d.vendorId === 0x10de ? 'NVIDIA' : d.vendorId === 0x1002 ? 'AMD' : d.vendorId === 0x8086 ? 'Intel' : `0x${(d.vendorId || 0).toString(16)}`),
      vendor: d.vendorId, active: !!d.active,
    })).filter(d => d.vendor && d.name !== 'Microsoft Basic Render Driver');
  } catch { listCache = []; }
  return listCache;
}

const isDiscrete = d => d.vendor === 0x10de || (d.vendor === 0x1002 && !INTEGRATED.test(d.name));
const isIntegratedName = name => INTEGRATED.test(name || '') && !/NVIDIA|GeForce|RTX|GTX|Radeon RX|Radeon Pro/i.test(name || '');

// Ставим «Высокая производительность» для java.exe и javaw.exe из папки этой Java
async function preferHigh(javaPath) {
  if (process.platform !== 'win32' || !javaPath) return false;
  const dir = path.dirname(javaPath);
  let ok = false;
  for (const exe of ['javaw.exe', 'java.exe'].map(x => path.join(dir, x))) {
    const cur = await reg(['query', KEY, '/v', exe]);
    if (cur && /GpuPreference=2;/.test(cur)) { ok = true; continue; }
    if (await reg(['add', KEY, '/v', exe, '/t', 'REG_SZ', '/d', 'GpuPreference=2;', '/f']) !== null) ok = true;
  }
  return ok;
}

// Строка в логе игры, по которой видно, на какой видеокарте она реально работает
function rendererFromLog(line) {
  const m = line.match(/OpenGL Renderer: (.+?)\s*$/) || line.match(/\[Oculus\/\]: GPU: (.+?) \(Supports/) || line.match(/GL_RENDERER[:=]\s*(.+?)\s*$/) || line.match(/Renderer: ([^,]+(?:NVIDIA|GeForce|Intel|Radeon)[^,]*)/);
  return m ? m[1].trim() : null;
}

module.exports = { list, isDiscrete, isIntegratedName, preferHigh, rendererFromLog };
