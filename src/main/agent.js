// ИИ-помощник: по описанию словами подбирает моды с Modrinth.
// С ключом Claude работает настоящий агент (сам ищет моды через инструменты),
// без ключа — встроенный подбор: проверенные наборы модов под каждую тему + лучшие моды категорий.
const { getJSON } = require('./net');

const MR = 'https://api.modrinth.com/v2';

// Основа любой сборки: FPS и память
const BASE = ['sodium', 'lithium', 'ferrite-core', 'modernfix', 'entityculling', 'immediatelyfast', 'dynamic-fps', 'modmenu'];
// Удобство: подсказки, рецепты, еда
const QOL = ['emi', 'jade', 'appleskin', 'mouse-tweaks', 'controlling', 'shulkerboxtooltip', 'inventory-profiles-next', 'no-chat-reports'];
// Атмосфера: звук, свет, анимации
const AMBIENCE = ['continuity', 'falling-leaves', 'sound-physics-remastered', 'ambientsounds', 'presence-footsteps', 'lambdynamiclights', 'not-enough-animations', 'visuality', 'skin-layers-3d'];
// Лёгкие моды для слабых ПК
const LIGHT = ['moreculling', 'badoptimizations', 'enhanced-block-entities'];

// Темы: слова из запроса -> проверенные моды (по порядку важности) и категории Modrinth для добора
const THEMES = [
  { id: 'tech', name: 'техника', keys: ['техн', 'механ', 'create', 'автомат', 'tech', 'індустр', 'завод', 'электр', 'фабрик'], mods: ['create-fabric', 'createaddition', 'create-steam-n-rails', 'ae2', 'tech-reborn', 'modern-industrialization'], cats: ['technology'] },
  { id: 'magic', name: 'магия', keys: ['маги', 'магі', 'magic', 'заклин', 'волшеб', 'чарів', 'колдов'], mods: ['wizards', 'spell-engine', 'botania', 'enchancement', 'paladins-and-priests', 'mana-and-artifice'], cats: ['magic'] },
  { id: 'adventure', name: 'приключения', keys: ['приключ', 'пригод', 'adventure', 'данж', 'dungeon', 'исслед', 'досл', 'босс', 'подзем'], mods: ['yungs-better-dungeons', 'when-dungeons-arise', 'waystones', 'artifacts', 'bosses-of-mass-destruction', 'explorers-compass', 'natures-compass', 'travelersbackpack'], cats: ['adventure'] },
  { id: 'rpg', name: 'RPG', keys: ['rpg', 'рпг', 'прокач', 'навык', 'класс', 'уров', 'бой', 'сраж', 'оруж'], mods: ['bettercombat', 'combat-roll', 'pufferfish-skills', 'archers', 'wizards', 'paladins-and-priests', 'simply-swords'], cats: ['equipment'] },
  { id: 'food', name: 'ферма и еда', keys: ['ферм', 'еда', 'їж', 'food', 'кулин', 'готов', 'урож', 'сад', 'огород'], mods: ['farmers-delight-refabricated', 'croptopia', 'lets-do-vinery', 'lets-do-bakery', 'lets-do-farm-charm', 'animal-feeding-trough'], cats: ['food'] },
  { id: 'build', name: 'строительство', keys: ['строит', 'будів', 'декор', 'мебел', 'building', 'decor', 'дом', 'архит'], mods: ['supplementaries', 'handcrafted', 'mcw-furniture', 'mcw-windows', 'mcw-roofs', 'chipped', 'another-furniture'], cats: ['decoration'] },
  { id: 'world', name: 'генерация мира', keys: ['генерац', 'біом', 'биом', 'worldgen', 'terrain', 'ландшафт', 'красив', 'пейзаж', 'горы'], mods: ['terralith', 'tectonic', 'towns-and-towers', 'yungs-better-mineshafts', 'yungs-better-strongholds', 'incendium', 'nullscape'], cats: ['worldgen'] },
  { id: 'mobs', name: 'мобы', keys: ['моб', 'животн', 'твар', 'mobs', 'существ', 'звер', 'монстр'], mods: ['friends-and-foes', 'naturalist', 'creeper-overhaul', 'ecologics', 'critters-and-companions'], cats: ['mobs'] },
  { id: 'horror', name: 'хоррор', keys: ['хоррор', 'страш', 'жуть', 'horror', 'жах', 'пугающ'], mods: ['from-the-fog', 'the-graveyard', 'cave-dweller-evolved', 'sanity', 'true-darkness'], queries: ['horror'] },
  { id: 'storage', name: 'хранение', keys: ['хранен', 'сундук', 'storage', 'инвент', 'склад'], mods: ['toms-storage', 'expanded-storage', 'travelersbackpack'], cats: ['storage'] },
  { id: 'transport', name: 'транспорт', keys: ['транспорт', 'корабл', 'самол', 'поезд', 'transport', 'машин', 'лодк'], mods: ['immersive-aircraft', 'create-steam-n-rails', 'smallships', 'automobility'], cats: ['transportation'] },
  { id: 'cozy', name: 'уют', keys: ['уют', 'cozy', 'спокой', 'затиш', 'чил', 'расслаб'], mods: ['comforts', 'supplementaries', 'farmers-delight-refabricated', 'handcrafted', 'animal-feeding-trough', 'chipped'], cats: ['decoration', 'food'] },
  { id: 'friends', name: 'игра с друзьями', keys: ['друз', 'голос', 'voice', 'мультиплеер', 'сервер', 'вместе', 'кооп'], mods: ['simple-voice-chat', 'emotecraft', 'chat-heads', 'waystones'] },
  { id: 'map', name: 'карты', keys: ['карт', 'map', 'миникарт', 'мінікарт', 'навигац'], mods: ['xaeros-minimap', 'xaeros-world-map'] },
  { id: 'pretty', name: 'графика', keys: ['красив', 'графи', 'шейдер', 'shader', 'реалист', 'атмосф'], mods: ['iris', 'continuity', 'falling-leaves', 'visuality', 'lambdynamiclights'] },
];
// моды, которые делают одно и то же: из группы берём только первый
const CONFLICTS = [['emi', 'jei', 'roughly-enough-items'], ['xaeros-minimap', 'journeymap'], ['iris', 'optifabric'], ['toms-storage', 'ae2']];

const hitsFor = async ({ query = '', cats = [], gameVersion, loader, limit = 10 }) => {
  const facets = [['project_type:mod'], [`versions:${gameVersion}`], loader === 'quilt' ? ['categories:quilt', 'categories:fabric'] : [`categories:${loader}`], ...cats.map(c => [`categories:${c}`])];
  const q = new URLSearchParams({ query, index: query ? 'relevance' : 'downloads', limit, facets: JSON.stringify(facets) });
  const r = await getJSON(`${MR}/search?${q}`);
  return r.hits.filter(h => !(h.categories || []).includes('library'));
};

const STOP = new Set(['мод', 'моды', 'модов', 'всё', 'все', 'это', 'эти', 'него', 'нее', 'ещё', 'еще', 'больше', 'меньше', 'пожалуйста', 'надо', 'нужно', 'сборку', 'сборки', 'хочу', 'добавь', 'убери']);
const words = t => t.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(w => w.length >= 3 && !STOP.has(w));
const themesOf = text => { const p = text.toLowerCase(); return THEMES.filter(t => t.keys.some(k => p.includes(k))); };

// Встроенный подбор: упорядоченный список кандидатов (сначала важное)
async function localCandidates(prompt, { gameVersion, loader, target }, step, extraOnly = false) {
  const p = prompt.toLowerCase();
  const weak = /слаб|ноут|лаг|фпс|fps|оптимиз|lite|лёгк|легк/.test(p);
  let themes = themesOf(prompt);
  if (!themes.length && !extraOnly) themes = THEMES.filter(t => ['adventure', 'world', 'build', 'food'].includes(t.id));
  step({ kind: 'think', text: themes.length ? `Темы сборки: ${themes.map(t => t.name).join(', ')}` : 'Ищу моды по твоим словам' });

  const list = [];
  const add = (slug, reason) => { if (!list.some(x => x.slug === slug)) list.push({ slug, reason }); };
  if (!extraOnly) {
    BASE.forEach(s => add(s, 'Основа: больше FPS и меньше лагов'));
    if (weak) LIGHT.forEach(s => add(s, 'Для слабого ПК: ещё больше FPS'));
  }
  // по одному проверенному моду из каждой темы по кругу, чтобы сборка была сбалансированной
  const queues = themes.map(t => t.mods.map(slug => ({ slug, reason: `Тема «${t.name}»` })));
  while (queues.some(q => q.length)) for (const q of queues) { const x = q.shift(); if (x) add(x.slug, x.reason); }
  if (!extraOnly) {
    QOL.forEach(s => add(s, 'Удобство: рецепты, подсказки, сортировка'));
    if (!weak && target >= 30) AMBIENCE.forEach(s => add(s, 'Атмосфера: звук, свет, анимации'));
  }
  // добор лучшими модами категорий и запросами, если до нужного числа не хватает
  const need = Math.ceil(target * 1.4);
  const sources = [];
  for (const t of themes) { (t.cats || []).forEach(c => sources.push({ cats: [c], why: `Популярное: ${t.name}` })); (t.queries || []).forEach(q => sources.push({ query: q, why: `По теме «${t.name}»` })); }
  if (extraOnly && !themes.length) words(prompt).slice(0, 4).forEach(w => sources.push({ query: w, why: `По запросу «${w}»` }));
  if (!extraOnly) ['adventure', 'decoration', 'worldgen', 'utility'].forEach(c => sources.push({ cats: [c], why: 'Популярное' }));
  for (const src of sources) {
    if (list.length >= need) break;
    step({ kind: 'search', text: src.query ? `Ищу «${src.query}»` : `Лучшие моды: ${src.cats[0]}` });
    const hits = await hitsFor({ ...src, gameVersion, loader, limit: Math.min(30, need - list.length + 6) }).catch(() => []);
    hits.forEach(h => add(h.slug, src.why));
  }
  return list;
}

// агент на Claude
const TOOLS = [
  {
    name: 'search_modrinth',
    description: 'Ищет моды на Modrinth, совместимые с выбранной версией Minecraft и загрузчиком. Возвращает до 10 модов: slug, название, описание, скачивания, категории.',
    input_schema: { type: 'object', properties: { query: { type: 'string', description: 'Поисковый запрос на английском, например "magic", "create addon", "minimap"' }, category: { type: 'string', description: 'Необязательная категория Modrinth: adventure, magic, technology, decoration, food, worldgen, mobs, storage, optimization, transportation, utility, equipment' } }, required: ['query'] },
  },
  {
    name: 'submit_modpack',
    description: 'Отправить итоговую сборку. Вызывай один раз, когда моды подобраны.',
    input_schema: { type: 'object', properties: { name: { type: 'string', description: 'Короткое название сборки на языке пользователя' }, summary: { type: 'string', description: 'Одно-два предложения о сборке на языке пользователя' }, mods: { type: 'array', items: { type: 'object', properties: { slug: { type: 'string' }, reason: { type: 'string', description: 'Зачем этот мод, коротко, на языке пользователя' } }, required: ['slug', 'reason'] } } }, required: ['name', 'mods'] },
  },
];

async function claudePlan(prompt, { gameVersion, loader, target }, apiKey, model, step, current) {
  const system = `Ты опытный сборщик модпаков Minecraft ${gameVersion} на загрузчике ${loader}. Пользователь описывает, какую игру хочет. ` +
    `Ищи моды инструментом search_modrinth и используй только slug из результатов поиска, ничего не выдумывай. ` +
    `Собери цельную сборку примерно из ${target} модов (допустимо ±15%): основа оптимизации (sodium, lithium, ferrite-core, modernfix, entityculling, immediatelyfast), удобство (emi, jade, appleskin, modmenu), ` +
    `затем моды под запрос пользователя, генерация мира и атмосфера, если подходят. Моды должны сочетаться: не бери два мода с одной ролью (две мини-карты, два просмотрщика рецептов), не бери библиотеки — зависимости ставятся сами. ` +
    `Делай столько поисков, сколько нужно (обычно 6–15), затем вызови submit_modpack. Причины пиши коротко, на языке пользователя.`;
  const intro = current
    ? `Текущая сборка «${current.name}» (${current.mods.length} модов): ${current.mods.map(m => m.slug).join(', ')}.\nИзмени её по просьбе: ${prompt}\nНужно примерно ${target} модов. Верни ПОЛНЫЙ итоговый список через submit_modpack.`
    : prompt;
  const messages = [{ role: 'user', content: intro }];
  for (let turn = 0; turn < 20; turn++) {
    step({ kind: 'think', text: turn ? 'Думаю дальше…' : 'Читаю твой запрос…' });
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model, max_tokens: 8192, system, tools: TOOLS, messages }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error?.message ? `Claude: ${data.error.message}` : `Claude: HTTP ${res.status}`);
    messages.push({ role: 'assistant', content: data.content });
    const text = (data.content || []).filter(c => c.type === 'text').map(c => c.text).join(' ').trim();
    if (text) step({ kind: 'say', text: text.length > 220 ? text.slice(0, 220) + '…' : text });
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

// Проверка совместимости: один запрос на 100 модов (версия игры и загрузчик)
async function resolve(cands, { gameVersion, loader }, step) {
  const okLoaders = loader === 'quilt' ? ['quilt', 'fabric'] : [loader];
  const uniq = [];
  for (const c of cands) if (c.slug && !uniq.some(x => x.slug === c.slug)) uniq.push(c);
  const found = new Map();
  for (let i = 0; i < uniq.length; i += 100) {
    const ids = uniq.slice(i, i + 100).map(c => c.slug);
    const projects = await getJSON(`${MR}/projects?ids=${encodeURIComponent(JSON.stringify(ids))}`).catch(() => []);
    for (const p of projects) { found.set(p.slug, p); found.set(p.id, p); }
  }
  const mods = [], missing = [];
  const taken = new Set();
  for (const c of uniq) {
    const p = found.get(c.slug);
    if (!p) continue; // такого мода нет на Modrinth
    const fits = p.project_type === 'mod' && (p.game_versions || []).includes(gameVersion) && (p.loaders || []).some(l => okLoaders.includes(l));
    if (!fits) { missing.push(p.title); continue; }
    const group = CONFLICTS.find(g => g.includes(p.slug));
    if (group && group.some(s => taken.has(s))) continue;
    if (taken.has(p.slug)) continue;
    taken.add(p.slug);
    const m = { id: p.id, slug: p.slug, title: p.title, description: p.description, icon_url: p.icon_url, downloads: p.downloads, versionId: null, reason: c.reason || '' };
    mods.push(m);
    step({ kind: 'found', mod: m });
  }
  return { mods, missing };
}

const nameFrom = prompt => {
  const n = prompt.trim().split(/\s+/).slice(0, 4).join(' ').replace(/^./, c => c.toUpperCase()) || 'Моя сборка';
  return n.length > 32 ? n.slice(0, 32) + '…' : n;
};

// правка готовой сборки без ключа: «убери хоррор», «добавь магии», «добери до 60»
async function localRefine(prompt, opts, current, step) {
  const p = prompt.toLowerCase();
  let mods = [...current.mods];
  const rm = p.match(/(?:убери|удали|без|убрать|удалить|не надо|прибери|прибрати|видали)\s+(.+?)(?:[,.;]| и (?:добав|ещё|еще)|$)/);
  if (rm) {
    const ws = words(rm[1]).map(w => w.slice(0, Math.max(4, w.length - 2)));
    // «хоррор» -> ещё и моды темы и английские слова: моды часто описаны по-английски
    for (const t of THEMES) if (t.keys.some(k => ws.some(w => w.startsWith(k) || k.startsWith(w)))) ws.push(...t.mods, t.name, ...(t.queries || []), ...(t.cats || []));
    const removed = [];
    mods = mods.filter(m => {
      const hay = `${m.title} ${m.slug} ${m.reason}`.toLowerCase();
      const hit = !BASE.includes(m.slug) && ws.some(w => hay.includes(String(w).toLowerCase()));
      if (hit) removed.push(m.title);
      return !hit;
    });
    step({ kind: 'think', text: removed.length ? `Убираю: ${removed.join(', ')}` : 'Не нашёл, что убрать' });
  }
  if (/добав|ещё|еще|больше|хочу|плюс|додай|більше|добери/.test(p) || !rm) {
    const room = Math.max(5, opts.target - mods.length);
    const theme = current.prompt && !themesOf(prompt).length && /добери|ещё модов|еще модов/.test(p) ? current.prompt : prompt;
    const cands = await localCandidates(theme, { ...opts, target: room }, step, true);
    const have = new Set(mods.map(m => m.slug));
    const r = await resolve(cands.filter(c => !have.has(c.slug)), opts, step);
    mods = mods.concat(r.mods.slice(0, room));
  }
  return { ...current, mods };
}

async function buildPlan(prompt, opts, { apiKey, model }, step, current = null) {
  opts = { ...opts, target: Math.max(5, Math.min(200, +opts.target || 35)) };
  if (current) {
    if (!apiKey) return localRefine(prompt, opts, current, step);
    const raw = await claudePlan(prompt, opts, apiKey, model, step, current);
    const known = new Map(current.mods.map(m => [m.slug, m]));
    const keep = raw.mods.filter(m => known.has(m.slug)).map(m => ({ ...known.get(m.slug), reason: m.reason || known.get(m.slug).reason }));
    const fresh = await resolve(raw.mods.filter(m => !known.has(m.slug)), opts, step);
    return { ...current, name: raw.name || current.name, summary: raw.summary || current.summary, mods: keep.concat(fresh.mods), missing: fresh.missing };
  }
  let raw;
  if (apiKey) raw = await claudePlan(prompt, opts, apiKey, model, step);
  else raw = { name: nameFrom(prompt), mods: await localCandidates(prompt, opts, step) };
  step({ kind: 'think', text: `Проверяю совместимость с ${opts.gameVersion} ${opts.loader}` });
  const r = await resolve(raw.mods, opts, step);
  const mods = apiKey ? r.mods : r.mods.slice(0, opts.target);
  return { name: raw.name, summary: raw.summary || '', prompt, gameVersion: opts.gameVersion, loader: opts.loader, mods, missing: r.missing, engine: apiKey ? 'claude' : 'local' };
}

module.exports = { buildPlan };
