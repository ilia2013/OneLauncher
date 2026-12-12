// «Доктор»: разбирает вылет игры и предлагает исправления, которые лаунчер умеет делать сам
const fs = require('fs');
const path = require('path');
const content = require('./content');

const SKIP_IDS = new Set(['minecraft', 'java', 'fabricloader', 'fabric-loader', 'quilt_loader', 'quilt-loader', 'mixinextras']);

// какие моды лежат в сборке: id из fabric.mod.json -> файл
function modIndex(gameDir) {
  const dir = path.join(gameDir, 'mods');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => /\.jar(\.disabled)?$/.test(f)).map(f => {
    const full = path.join(dir, f);
    const meta = content.readJarMeta(full, fs.statSync(full).mtimeMs) || {};
    return { file: f, id: meta.id || f.replace(/[-_]?\d.*$/, '').toLowerCase(), name: meta.name || f, enabled: !f.endsWith('.disabled') };
  });
}

function readTail(file, lines = 600) {
  try { const t = fs.readFileSync(file, 'utf8').split(/\r?\n/); return t.slice(-lines).join('\n'); } catch { return ''; }
}

function newestFile(dir, re, since) {
  try {
    return fs.readdirSync(dir).filter(f => re.test(f)).map(f => ({ f: path.join(dir, f), t: fs.statSync(path.join(dir, f)).mtimeMs }))
      .filter(x => x.t >= since - 5000).sort((a, b) => b.t - a.t)[0]?.f || null;
  } catch { return null; }
}

// Собираем текст для разбора: отчёт о краше, лог игры и вывод из консоли лаунчера
function collect(gameDir, since, consoleText) {
  const report = newestFile(path.join(gameDir, 'crash-reports'), /\.txt$/, since);
  const hs = newestFile(gameDir, /^hs_err_pid\d+\.log$/, since);
  return {
    report, hs,
    text: [report ? readTail(report, 400) : '', hs ? readTail(hs, 120) : '', readTail(path.join(gameDir, 'logs', 'latest.log'), 500), consoleText || ''].join('\n'),
  };
}

const uniqBy = (arr, key) => { const s = new Set(); return arr.filter(x => { const k = key(x); if (s.has(k)) return false; s.add(k); return true; }); };

// Правила: узнаём типичные ошибки по тексту
function rules(text, mods, inst) {
  const P = [];
  const byId = id => mods.find(m => m.id === id && m.enabled);
  const nameOf = id => byId(id)?.name || id;

  // Fabric: «Install fabric-api, any version.»
  for (const m of text.matchAll(/Install ([\w.-]+), (?:any version|version [^\n]*?)\./g)) {
    if (SKIP_IDS.has(m[1])) continue;
    P.push({ key: 'install:' + m[1], title: `Не хватает мода ${m[1]}`, detail: `Другие моды не могут работать без «${m[1]}». Лаунчер скачает его с Modrinth.`, actions: [{ type: 'install', id: m[1] }] });
  }
  // «Mod 'Iris' (iris) requires ... mod 'sodium' ..., which is missing!»
  for (const m of text.matchAll(/Mod '(.+?)' \(([\w.-]+)\)[^\n]*?requires[^\n]*?mod '(.+?)' \(([\w.-]+)\)[^\n]*?which is missing/g)) {
    if (SKIP_IDS.has(m[4])) continue;
    P.push({ key: 'install:' + m[4], title: `Не хватает мода ${m[3]}`, detail: `«${m[1]}» требует «${m[3]}», а его нет в сборке. Лаунчер скачает его.`, actions: [{ type: 'install', id: m[4] }] });
  }
  // Forge/NeoForge: «Mod ID: 'geckolib', Requested by: 'sirenhead', Expected range: '[4.0,)', Actual version: '[MISSING]'»
  for (const m of text.matchAll(/Mod ID: '([\w.-]+)', Requested by: '([\w.-]+)', Expected range: '([^']*)', Actual version: '([^']*)'/g)) {
    if (SKIP_IDS.has(m[1]) || m[1] === 'forge' || m[1] === 'neoforge') continue;
    if (m[4] === '[MISSING]') P.push({ key: 'install:' + m[1], title: `Не хватает мода ${m[1]}`, detail: `«${nameOf(m[2])}» требует «${m[1]}», а его нет. Лаунчер скачает его.`, actions: [{ type: 'install', id: m[1] }] });
    else P.push({ key: 'update:' + m[1], title: `Неподходящая версия ${m[1]}`, detail: `«${nameOf(m[2])}» нужна версия ${m[3]}, а стоит ${m[4]}. Лаунчер поставит подходящую.`, actions: [{ type: 'update', id: m[1] }] });
  }
  // «Replace 'Sodium' (sodium) 0.5.3 with any version that is compatible with ...»
  for (const m of text.matchAll(/Replace '(.+?)' \(([\w.-]+)\)[^\n]*?with/g)) {
    if (SKIP_IDS.has(m[2])) continue;
    P.push({ key: 'update:' + m[2], title: `Неподходящая версия ${m[1]}`, detail: `Эта версия «${m[1]}» не подходит к остальным модам. Лаунчер поставит совместимую.`, actions: [{ type: 'update', id: m[2] }] });
  }
  // «Remove mod 'X' (x)»
  for (const m of text.matchAll(/Remove mod '(.+?)' \(([\w.-]+)\)/g)) {
    P.push({ key: 'disable:' + m[2], title: `Мод ${m[1]} мешает`, detail: `Загрузчик просит убрать «${m[1]}». Лаунчер выключит его (файл останется, можно включить обратно).`, actions: [{ type: 'disable', id: m[2] }] });
  }
  // «Mod 'A' (a) ... is incompatible with ... 'B' (b)»
  for (const m of text.matchAll(/Mod '(.+?)' \(([\w.-]+)\)[^\n]*?is incompatible with[^\n]*?'(.+?)' \(([\w.-]+)\)/g)) {
    P.push({ key: 'conflict:' + m[2] + m[4], title: `${m[1]} несовместим с ${m[3]}`, detail: `Эти два мода не работают вместе. Лаунчер выключит «${m[3]}».`, actions: [{ type: 'disable', id: m[4] }] });
  }
  // дубликаты
  for (const m of text.matchAll(/(?:Duplicate mod|duplicate mods?|Found duplicate)[^\n]*?\b([a-z0-9_-]{3,})\b/gi)) {
    const dups = mods.filter(x => x.id === m[1] && x.enabled);
    if (dups.length > 1) P.push({ key: 'dup:' + m[1], title: `Мод ${dups[0].name} стоит дважды`, detail: 'Две копии одного мода ломают запуск. Лаунчер выключит лишнюю.', actions: dups.slice(1).map(d => ({ type: 'disable-file', file: d.file })) });
  }
  // сломанный миксин конкретного мода
  for (const m of text.matchAll(/Mixin (?:apply|transformation)[^\n]*?failed[^\n]*?\n?[^\n]*?from mod ([\w.-]+)/gi)) {
    if (SKIP_IDS.has(m[1])) continue;
    P.push({ key: 'disable:' + m[1], title: `Мод ${nameOf(m[1])} сломал запуск`, detail: `«${nameOf(m[1])}» не смог встроиться в игру: обычно это неподходящая версия. Лаунчер попробует поставить совместимую, а если такой нет — выключит мод.`, actions: [{ type: 'update', id: m[1], orDisable: true }] });
  }
  // нехватка памяти
  if (/java\.lang\.OutOfMemoryError|Out of memory/i.test(text)) {
    const cur = inst.ramMax || 4096;
    P.push({ key: 'ram', title: 'Игре не хватило памяти', detail: `Лаунчер увеличит память для этой сборки с ${cur} до ${cur + 2048} МБ.`, actions: [{ type: 'ram', mb: cur + 2048 }] });
  }
  if (/Could not reserve enough space|Invalid maximum heap size|Initial heap size set to a larger value/i.test(text)) {
    P.push({ key: 'ram-low', title: 'Слишком много памяти в настройках', detail: 'Компьютер не может выделить столько памяти. Лаунчер поставит 4096 МБ.', actions: [{ type: 'ram', mb: 4096 }] });
  }
  // не та Java
  if (/UnsupportedClassVersionError|compiled by a more recent version of the Java Runtime|requires Java \d+/i.test(text)) {
    P.push({ key: 'java', title: 'Не та версия Java', detail: 'Игре нужна другая Java. Лаунчер уберёт ручной путь к Java и сам скачает нужную.', actions: [{ type: 'java-auto' }] });
  }
  // падение в драйвере видеокарты
  const frame = (text.match(/^# Problematic frame:\r?\n# (.*)$/m) || [])[1] || '';
  if (/ig[a-z0-9]{3,}\.dll|nvoglv|atio6|amdxx|OpenGL|GLFW error/i.test(frame + ' ' + (text.match(/EXCEPTION_ACCESS_VIOLATION[^\n]*/) || [''])[0])) {
    const shaders = mods.filter(m => m.enabled && /^(iris|oculus|optifabric)$/.test(m.id));
    P.push({
      key: 'gpu', title: 'Сбой драйвера видеокарты', detail: 'Игра упала внутри драйвера видеокарты. Помогает обновить драйвер (NVIDIA, AMD или Intel) и выключить шейдеры.' + (shaders.length ? ' Лаунчер выключит мод шейдеров.' : ''),
      actions: shaders.map(s => ({ type: 'disable-file', file: s.file })), link: 'https://www.nvidia.com/drivers',
    });
  }
  // подозрительные моды из отчёта о краше
  const sus = (text.match(/Suspected Mods?: (.*)$/m) || [])[1];
  if (sus && !/None|Unknown/i.test(sus)) {
    const ids = [...sus.matchAll(/\(([\w.-]+)\)/g)].map(x => x[1]).filter(id => !SKIP_IDS.has(id) && byId(id));
    if (ids.length && !P.some(p => p.actions.some(a => ids.includes(a.id)))) {
      P.push({ key: 'sus', title: `Вылет из-за мода: ${ids.map(nameOf).join(', ')}`, detail: 'По отчёту о краше игра упала внутри этих модов. Лаунчер поставит их совместимые версии, а если не выйдет — выключит.', actions: ids.map(id => ({ type: 'update', id, orDisable: true })) });
    }
  }
  return uniqBy(P, p => p.key);
}

// Если подключён Claude: он читает лог и предлагает исправления тех же типов
async function askClaude(text, mods, inst, apiKey, model) {
  const system = 'Ты помогаешь чинить вылеты Minecraft с модами. Отвечай ТОЛЬКО JSON вида {"problems":[{"title":"...","detail":"...","actions":[{"type":"install|update|disable|ram|java-auto","id":"mod id","mb":6144}]}]}. ' +
    'title и detail коротко и понятно на русском для обычного игрока. Используй только id модов из списка или из лога. Не выдумывай. Если причина неясна, верни одну проблему без actions с советом.';
  const user = `Minecraft ${inst.mcVersion}, загрузчик ${inst.loader}, память ${inst.ramMax || 'авто'} МБ.\nМоды (id): ${mods.filter(m => m.enabled).map(m => m.id).join(', ')}\n\nЛог (конец):\n${text.slice(-14000)}`;
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model, max_tokens: 1500, system, messages: [{ role: 'user', content: user }] }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error?.message || `HTTP ${res.status}`);
  const t = (data.content || []).map(c => c.text || '').join('');
  const j = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
  const okTypes = new Set(['install', 'update', 'disable', 'ram', 'java-auto']);
  return (j.problems || []).map((p, i) => ({ key: 'ai' + i, title: String(p.title || 'Проблема'), detail: String(p.detail || ''), actions: (p.actions || []).filter(a => okTypes.has(a.type)), ai: true }));
}

async function diagnose({ gameDir, inst, since, consoleText, apiKey, model }) {
  const mods = modIndex(gameDir);
  const { text, report } = collect(gameDir, since, consoleText);
  let problems = rules(text, mods, inst);
  let engine = 'rules';
  if (apiKey) {
    try {
      const ai = await askClaude(text, mods, inst, apiKey, model);
      const covered = new Set(problems.flatMap(p => p.actions.map(a => a.type + (a.id || ''))));
      problems = problems.concat(ai.filter(p => !p.actions.length || p.actions.some(a => !covered.has(a.type + (a.id || '')))));
      engine = 'claude';
    } catch (e) { problems.push({ key: 'ai-err', title: 'Claude не ответил', detail: e.message, actions: [] }); }
  }
  if (!problems.length) {
    problems.push({ key: 'unknown', title: 'Точную причину не нашёл', detail: 'Посмотри строки, подсвеченные красным справа. Часто помогает выключить последние добавленные моды или запустить «Оптимизировать».', actions: [] });
  }
  return { problems, report, engine };
}

// id мода из fabric.mod.json не всегда совпадает с адресом на Modrinth: пробуем так, потом ищем
async function installById(inst, gameDir, id) {
  try { return await content.installProject(inst, gameDir, id, 'mod'); }
  catch (e) {
    const r = await content.search({ query: id.replace(/[_-]/g, ' '), type: 'mod', gameVersion: inst.mcVersion, loader: inst.loader === 'vanilla' ? undefined : inst.loader, limit: 5 });
    const hit = r.hits.find(h => h.slug === id || h.slug.replace(/-/g, '') === id.replace(/[_-]/g, '')) || r.hits[0];
    if (!hit) throw e;
    return content.installProject(inst, gameDir, hit.project_id, 'mod');
  }
}

// Применяем исправления; возвращаем что сделано и как отменить
async function fix({ gameDir, inst, actions, saveInst, saveSettings }) {
  const mods = modIndex(gameDir);
  const dir = path.join(gameDir, 'mods');
  const done = [], undo = [], failed = [];
  const fileOf = id => mods.find(m => m.id === id && m.enabled)?.file;
  const disable = file => { if (!file || file.endsWith('.disabled')) return false; fs.renameSync(path.join(dir, file), path.join(dir, file + '.disabled')); undo.push({ type: 'enable-file', file: file + '.disabled' }); return true; };
  for (const a of actions) {
    try {
      if (a.type === 'install') {
        await installById(inst, gameDir, a.id);
        done.push(`Поставлен мод ${a.id}`);
      } else if (a.type === 'update') {
        const file = fileOf(a.id);
        const before = new Set(fs.readdirSync(dir));
        try {
          await installById(inst, gameDir, a.id);
          const added = fs.readdirSync(dir).filter(f => !before.has(f));
          // поставилась новая версия рядом со старой: старую выключаем
          if (file && added.length && !added.includes(file) && fs.existsSync(path.join(dir, file))) disable(file);
          done.push(added.length ? `Обновлён мод ${a.id}` : `Мод ${a.id} уже последней подходящей версии`);
          if (!added.length && a.orDisable && disable(file)) done.push(`Выключен мод ${a.id}`);
        } catch (e) {
          if (a.orDisable && disable(file)) done.push(`Выключен мод ${a.id} (подходящей версии нет)`);
          else throw e;
        }
      } else if (a.type === 'disable') {
        if (disable(fileOf(a.id))) done.push(`Выключен мод ${a.id}`);
      } else if (a.type === 'disable-file') {
        if (disable(a.file)) done.push(`Выключен ${a.file}`);
      } else if (a.type === 'ram') {
        undo.push({ type: 'ram', mb: inst.ramMax || 0 });
        inst.ramMax = a.mb; done.push(`Память: ${a.mb} МБ`);
      } else if (a.type === 'java-auto') {
        inst.javaPath = ''; saveSettings({ javaPath: '' }); done.push('Java будет скачана автоматически');
      } else if (a.type === 'enable-file') {
        const to = a.file.replace(/\.disabled$/, '');
        fs.renameSync(path.join(dir, a.file), path.join(dir, to)); done.push(`Включён ${to}`);
      }
    } catch (e) { failed.push(`${a.id || a.file || a.type}: ${e.message}`); }
  }
  saveInst(inst);
  return { done, undo, failed };
}

module.exports = { diagnose, fix };
