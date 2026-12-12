// ИИ-сборщик: по описанию словами подбирает моды с Modrinth.
// С ключом Claude работает настоящий агент (сам ищет моды через инструменты),
// без ключа — встроенный подбор по ключевым словам и категориям Modrinth.
const { getJSON } = require('./net');

const MR = 'https://api.modrinth.com/v2';
const BASE = ['sodium', 'lithium', 'ferrite-core', 'entityculling', 'immediatelyfast', 'modmenu'];
const QOL = ['appleskin', 'jade', 'mouse-tweaks', 'emi'];

// слово в запросе -> категории и поисковые запросы Modrinth
const THEMES = [
  { keys: ['техн', 'механ', 'create', 'автомат', 'tech', 'індустр', 'завод', 'электр'], cats: ['technology'], queries: ['create'] },
  { keys: ['маги', 'магі', 'magic', 'заклин', 'волшеб', 'чарів'], cats: ['magic'] },
  { keys: ['приключ', 'пригод', 'adventure', 'данж', 'dungeon', 'исслед', 'досл', 'босс'], cats: ['adventure'], queries: ['dungeons'] },
  { keys: ['rpg', 'рпг', 'прокач', 'навык', 'класс', 'уров'], cats: ['adventure'], queries: ['rpg', 'skills'] },
  { keys: ['ферм', 'еда', 'їж', 'food', 'кулин', 'готов', 'урож'], cats: ['food'], queries: ['farmers delight'] },
  { keys: ['строит', 'будів', 'декор', 'мебел', 'building', 'decor', 'дом'], cats: ['decoration'] },
  { keys: ['генерац', 'біом', 'биом', 'worldgen', 'terrain', 'ландшафт', 'мир кра'], cats: ['worldgen'], queries: ['terralith'] },
  { keys: ['моб', 'животн', 'твар', 'mobs', 'существ', 'звер'], cats: ['mobs'] },
  { keys: ['хоррор', 'страш', 'жуть', 'horror', 'жах'], queries: ['horror', 'cave dweller'] },
  { keys: ['хранен', 'сундук', 'storage', 'инвент', 'склад'], cats: ['storage'] },
  { keys: ['транспорт', 'корабл', 'самол', 'поезд', 'transport', 'машин'], cats: ['transportation'] },
  { keys: ['уют', 'cozy', 'спокой', 'затиш', 'чил'], cats: ['decoration', 'food'], queries: ['cozy'] },
  { keys: ['друз', 'голос', 'voice', 'мультиплеер', 'сервер'], queries: ['simple voice chat'] },
  { keys: ['карт', 'map', 'миникарт', 'мінікарт'], queries: ['xaeros minimap', 'xaeros world map'] },
  { keys: ['красив', 'графи', 'шейдер', 'shader', 'реалист'], queries: ['iris shaders', 'continuity', 'falling leaves'] },
  { keys: ['оптимиз', 'фпс', 'fps', 'слаб', 'лаг', 'perform'], cats: ['optimization'] },
];

const hitsFor = async ({ query = '', cats = [], gameVersion, loader, limit = 8 }) => {
  const facets = [['project_type:mod'], [`versions:${gameVersion}`], [`categories:${loader}`], ...cats.map(c => [`categories:${c}`])];
  const q = new URLSearchParams({ query, index: query ? 'relevance' : 'downloads', limit, facets: JSON.stringify(facets) });
  const r = await getJSON(`${MR}/search?${q}`);
  return r.hits.filter(h => !(h.categories || []).includes('library'));
};

async function localPlan(prompt, { gameVersion, loader }, step, extraOnly = false) {
  const p = prompt.toLowerCase();
  const small = /лёгк|легк|малень|мінім|миним|простая|ванил/.test(p);
  const big = /больш|велик|хардкор|много|огромн|все подряд/.test(p);
  const perTheme = small ? 3 : big ? 7 : 5;
  const themes = THEMES.filter(t => t.keys.some(k => p.includes(k)));
  step({ kind: 'think', text: themes.length ? `Понял запрос: ${themes.map(t => (t.cats || t.queries)[0]).join(', ')}` : 'Особых тем не нашёл — соберу сбалансированную сборку для выживания' });
  const picked = new Map();
  const add = (slug, reason) => { if (!picked.has(slug)) picked.set(slug, reason); };
  if (!extraOnly) {
    BASE.forEach(s => add(s, 'Оптимизация: больше FPS и меньше лагов'));
    if (!small) QOL.forEach(s => add(s, 'Удобство: еда, подсказки, рецепты'));
  }
  const fallback = extraOnly ? words(prompt).slice(0, 3).map(w => ({ queries: [w] })) : [{ cats: ['adventure'] }, { cats: ['worldgen'] }, { cats: ['decoration'] }];
  const work = themes.length ? themes : fallback;
  for (const t of work) {
    for (const query of t.queries || []) {
      step({ kind: 'search', text: `Ищу «${query}»` });
      const hits = await hitsFor({ query, gameVersion, loader, limit: 3 }).catch(() => []);
      hits.slice(0, 2).forEach(h => add(h.slug, `По запросу «${query}»`));
    }
    for (const c of t.cats || []) {
      step({ kind: 'search', text: `Лучшие моды в категории «${c}»` });
      const hits = await hitsFor({ cats: [c], gameVersion, loader, limit: perTheme + 3 }).catch(() => []);
      hits.slice(0, perTheme).forEach(h => add(h.slug, `Популярный мод: ${c}`));
    }
  }
  const name = prompt.trim().split(/\s+/).slice(0, 4).join(' ').replace(/^./, c => c.toUpperCase()) || 'Моя сборка';
  return { name: name.length > 32 ? name.slice(0, 32) + '…' : name, mods: [...picked].map(([slug, reason]) => ({ slug, reason })) };
}

// ---------- агент на Claude ----------
const TOOLS = [
  {
    name: 'search_modrinth',
    description: 'Ищет моды на Modrinth, совместимые с выбранной версией Minecraft и загрузчиком. Возвращает до 8 модов: slug, название, описание, скачивания, категории.',
    input_schema: { type: 'object', properties: { query: { type: 'string', description: 'Поисковый запрос на английском, например "magic", "create addon", "minimap"' }, category: { type: 'string', description: 'Необязательная категория Modrinth: adventure, magic, technology, decoration, food, worldgen, mobs, storage, optimization, transportation, utility, equipment' } }, required: ['query'] },
  },
  {
    name: 'submit_modpack',
    description: 'Отправить итоговую сборку. Вызывай один раз, когда моды подобраны.',
    input_schema: { type: 'object', properties: { name: { type: 'string', description: 'Короткое название сборки на языке пользователя' }, summary: { type: 'string', description: 'Одно-два предложения о сборке на языке пользователя' }, mods: { type: 'array', items: { type: 'object', properties: { slug: { type: 'string' }, reason: { type: 'string', description: 'Зачем этот мод, коротко, на языке пользователя' } }, required: ['slug', 'reason'] } } }, required: ['name', 'mods'] },
  },
];

async function claudePlan(prompt, { gameVersion, loader }, apiKey, model, step, current) {
  const system = `Ты собираешь модпаки для Minecraft ${gameVersion} на загрузчике ${loader}. Пользователь описывает, какую игру хочет. ` +
    `Ищи моды инструментом search_modrinth (используй только slug из результатов поиска, ничего не выдумывай). ` +
    `Всегда добавляй основу оптимизации (sodium, lithium, ferrite-core, entityculling, immediatelyfast) и modmenu, если пользователь не просит иначе. ` +
    `Не добавляй библиотеки — зависимости ставятся автоматически. Подбирай 15–40 модов, которые хорошо сочетаются и не дублируют друг друга. ` +
    `Сделай 4–10 поисков, затем вызови submit_modpack. Причины пиши коротко, на языке пользователя.`;
  const intro = current
    ? `Текущая сборка «${current.name}»: ${current.mods.map(m => m.slug).join(', ')}.\nИзмени её по просьбе: ${prompt}\nВерни ПОЛНЫЙ итоговый список через submit_modpack (оставь подходящие моды, убери лишние, добавь новые).`
    : prompt;
  const messages = [{ role: 'user', content: intro }];
  for (let turn = 0; turn < 14; turn++) {
    step({ kind: 'think', text: turn ? 'Думаю дальше…' : 'Читаю твой запрос…' });
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model, max_tokens: 4096, system, tools: TOOLS, messages }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error?.message ? `Claude: ${data.error.message}` : `Claude: HTTP ${res.status}`);
    messages.push({ role: 'assistant', content: data.content });
    const text = (data.content || []).filter(c => c.type === 'text').map(c => c.text).join(' ').trim();
    if (text) step({ kind: 'say', text });
    const calls = (data.content || []).filter(c => c.type === 'tool_use');
    if (!calls.length) break;
    const results = [];
    for (const c of calls) {
      if (c.name === 'submit_modpack') return { name: c.input.name, summary: c.input.summary, mods: c.input.mods || [] };
      step({ kind: 'search', text: `Ищу «${c.input.query}»${c.input.category ? ' · ' + c.input.category : ''}` });
      let out;
      try {
        const hits = await hitsFor({ query: c.input.query, cats: c.input.category ? [c.input.category] : [], gameVersion, loader });
        out = hits.map(h => ({ slug: h.slug, title: h.title, description: h.description, downloads: h.downloads, categories: h.categories }));
      } catch (e) { out = { error: e.message }; }
      results.push({ type: 'tool_result', tool_use_id: c.id, content: JSON.stringify(out) });
    }
    messages.push({ role: 'user', content: results });
  }
  throw new Error('Агент не успел собрать сборку. Попробуй описать короче.');
}

// проверяем каждый мод: есть ли версия под нужный Minecraft и загрузчик
async function resolve(mods, { gameVersion, loader }, step) {
  const out = [], missing = [];
  const seen = new Set();
  let i = 0;
  const queue = mods.filter(m => m.slug && !seen.has(m.slug) && seen.add(m.slug));
  const worker = async () => {
    while (i < queue.length) {
      const m = queue[i++];
      try {
        const [p, vs] = await Promise.all([
          getJSON(`${MR}/project/${encodeURIComponent(m.slug)}`),
          getJSON(`${MR}/project/${encodeURIComponent(m.slug)}/version?loaders=${encodeURIComponent(JSON.stringify([loader]))}&game_versions=${encodeURIComponent(JSON.stringify([gameVersion]))}`),
        ]);
        const v = vs.find(x => x.version_type === 'release') || vs[0];
        if (!v || p.project_type !== 'mod') { missing.push(p.title || m.slug); continue; }
        out.push({ id: p.id, slug: p.slug, title: p.title, description: p.description, icon_url: p.icon_url, downloads: p.downloads, versionId: v.id, reason: m.reason || '' });
        step({ kind: 'found', mod: out[out.length - 1] });
      } catch { missing.push(m.slug); }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  const order = new Map(queue.map((m, k) => [m.slug, k]));
  out.sort((a, b) => (order.get(a.slug) ?? 0) - (order.get(b.slug) ?? 0));
  return { mods: out, missing };
}

const STOP = new Set(['мод', 'моды', 'модов', 'всё', 'все', 'это', 'эти', 'него', 'нее', 'ещё', 'еще', 'больше', 'меньше', 'пожалуйста', 'надо', 'нужно', 'сборку', 'сборки']);
const words = t => t.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(w => w.length >= 3 && !STOP.has(w));

// правка готовой сборки без ключа: «убери хоррор», «добавь магии»
async function localRefine(prompt, opts, current, step) {
  const p = prompt.toLowerCase();
  let mods = [...current.mods];
  const removed = [];
  const rm = p.match(/(?:убери|удали|без|убрать|удалить|не надо|прибери|прибрати|видали)\s+(.+?)(?:[,.;]| и (?:добав|ещё|еще)|$)/);
  if (rm) {
    const ws = words(rm[1]).map(w => w.slice(0, Math.max(4, w.length - 2)));
    // «хоррор» -> ещё и horror, cave dweller: моды часто описаны по-английски
    for (const t of THEMES) if (t.keys.some(k => ws.some(w => w.startsWith(k) || k.startsWith(w)))) ws.push(...(t.queries || []), ...(t.cats || []));
    mods = mods.filter(m => {
      const hay = `${m.title} ${m.slug} ${m.reason}`.toLowerCase();
      const hit = ws.some(w => hay.includes(w));
      if (hit) removed.push(m.title);
      return !hit;
    });
    step({ kind: 'think', text: removed.length ? `Убираю: ${removed.join(', ')}` : 'Не нашёл, что убрать' });
  }
  let added = [];
  if (/добав|ещё|еще|больше|хочу|плюс|додай|більше/.test(p) || !rm) {
    const extra = await localPlan(prompt, opts, step, true);
    const have = new Set(mods.map(m => m.slug));
    const r = await resolve(extra.mods.filter(m => !have.has(m.slug)), opts, step);
    added = r.mods;
    mods = mods.concat(added);
  }
  return { ...current, mods, changes: { added: added.map(m => m.title), removed } };
}

async function buildPlan(prompt, opts, { apiKey, model }, step, current = null) {
  if (current && !apiKey) return localRefine(prompt, opts, current, step);
  if (current && apiKey) {
    const raw = await claudePlan(prompt, opts, apiKey, model, step, current);
    const known = new Map(current.mods.map(m => [m.slug, m]));
    const keep = raw.mods.filter(m => known.has(m.slug)).map(m => ({ ...known.get(m.slug), reason: m.reason || known.get(m.slug).reason }));
    const fresh = await resolve(raw.mods.filter(m => !known.has(m.slug)), opts, step);
    const mods = keep.concat(fresh.mods);
    const removed = current.mods.filter(m => !mods.some(x => x.slug === m.slug)).map(m => m.title);
    return { ...current, name: raw.name || current.name, summary: raw.summary || current.summary, mods, missing: fresh.missing, changes: { added: fresh.mods.map(m => m.title), removed } };
  }
  const raw = apiKey ? await claudePlan(prompt, opts, apiKey, model, step) : await localPlan(prompt, opts, step);
  step({ kind: 'think', text: `Проверяю совместимость ${raw.mods.length} модов с ${opts.gameVersion} ${opts.loader}` });
  const r = await resolve(raw.mods, opts, step);
  return { name: raw.name, summary: raw.summary || '', gameVersion: opts.gameVersion, loader: opts.loader, mods: r.mods, missing: r.missing, engine: apiKey ? 'claude' : 'local' };
}

module.exports = { buildPlan };
