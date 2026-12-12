// ИИ-помощник: по описанию словами подбирает моды с Modrinth.
// С ключом Claude работает настоящий агент (сам ищет моды через инструменты),
// без ключа — встроенный подбор: проверенные наборы модов под каждую тему + лучшие моды категорий.
const { getJSON } = require('./net');

const MR = 'https://api.modrinth.com/v2';

// Основа любой сборки: FPS и память
// для Forge: Embeddium вместо Sodium, Canary вместо Lithium
const BASE_FORGE = ['embeddium', 'canary', 'ferrite-core', 'modernfix', 'entityculling', 'immediatelyfast'];
const BASE = ['sodium', 'lithium', 'ferrite-core', 'modernfix', 'entityculling', 'immediatelyfast', 'dynamic-fps', 'modmenu'];
// Удобство: подсказки, рецепты, еда
const QOL = ['emi', 'jade', 'appleskin', 'mouse-tweaks', 'controlling', 'shulkerboxtooltip', 'inventory-profiles-next', 'no-chat-reports'];
// Атмосфера: звук, свет, анимации
const AMBIENCE = ['continuity', 'falling-leaves', 'sound-physics-remastered', 'ambientsounds', 'presence-footsteps', 'lambdynamiclights', 'not-enough-animations', 'visuality', 'skin-layers-3d'];
// Лёгкие моды для слабых ПК
const LIGHT = ['moreculling', 'badoptimizations', 'enhanced-block-entities'];

// Темы: слова из запроса -> проверенные моды (по порядку важности) и категории Modrinth для добора
const THEMES = [
  { id: 'tech', name: 'техника', keys: ['техн', 'механ', 'create', 'автомат', 'tech', 'індустр', 'завод', 'электр', 'фабрик'], mods: ['create-fabric', 'create', 'createaddition', 'create-steam-n-rails', 'ae2', 'tech-reborn', 'modern-industrialization'], cats: ['technology'] },
  { id: 'magic', name: 'магия', keys: ['маги', 'магі', 'magic', 'заклин', 'волшеб', 'чарів', 'колдов'], mods: ['wizards', 'irons-spells-n-spellbooks', 'ars-nouveau', 'spell-engine', 'botania', 'enchancement', 'paladins-and-priests', 'mana-and-artifice'], cats: ['magic'] },
  { id: 'adventure', name: 'приключения', keys: ['приключ', 'пригод', 'adventure', 'данж', 'dungeon', 'исслед', 'досл', 'босс', 'подзем'], mods: ['yungs-better-dungeons', 'when-dungeons-arise', 'waystones', 'artifacts', 'bosses-of-mass-destruction', 'explorers-compass', 'natures-compass', 'travelersbackpack'], cats: ['adventure'] },
  { id: 'rpg', name: 'RPG', keys: ['rpg', 'рпг', 'прокач', 'навык', 'класс', 'уров', 'бой', 'сраж', 'оруж'], mods: ['bettercombat', 'combat-roll', 'pufferfish-skills', 'archers', 'wizards', 'paladins-and-priests', 'simply-swords'], cats: ['equipment'] },
  { id: 'food', name: 'ферма и еда', keys: ['ферм', 'еда', 'їж', 'food', 'кулин', 'готов', 'урож', 'сад', 'огород'], mods: ['farmers-delight-refabricated', 'farmers-delight', 'croptopia', 'lets-do-vinery', 'lets-do-bakery', 'lets-do-farm-charm', 'animal-feeding-trough'], cats: ['food'] },
  { id: 'build', name: 'строительство', keys: ['строит', 'будів', 'декор', 'мебел', 'building', 'decor', 'дом', 'архит'], mods: ['supplementaries', 'handcrafted', 'mcw-furniture', 'mcw-windows', 'mcw-roofs', 'chipped', 'another-furniture'], cats: ['decoration'] },
  { id: 'world', name: 'генерация мира', keys: ['генерац', 'біом', 'биом', 'worldgen', 'terrain', 'ландшафт', 'красив', 'пейзаж', 'горы'], mods: ['terralith', 'tectonic', 'towns-and-towers', 'yungs-better-mineshafts', 'yungs-better-strongholds', 'incendium', 'nullscape'], cats: ['worldgen'] },
  { id: 'mobs', name: 'мобы', keys: ['моб', 'животн', 'твар', 'mobs', 'существ', 'звер', 'монстр'], mods: ['friends-and-foes', 'alexs-mobs', 'naturalist', 'creeper-overhaul', 'ecologics', 'critters-and-companions'], cats: ['mobs'] },
  { id: 'horror', name: 'хоррор', keys: ['хоррор', 'страш', 'жуть', 'horror', 'жах', 'пугающ'], mods: ['from-the-fog', 'the-graveyard', 'cave-dweller-evolved', 'sanity', 'true-darkness'], queries: ['horror'] },
  { id: 'storage', name: 'хранение', keys: ['хранен', 'сундук', 'storage', 'инвент', 'склад'], mods: ['toms-storage', 'sophisticated-backpacks', 'expanded-storage', 'travelersbackpack'], cats: ['storage'] },
  { id: 'transport', name: 'транспорт', keys: ['транспорт', 'корабл', 'самол', 'поезд', 'transport', 'машин', 'лодк'], mods: ['immersive-aircraft', 'create-steam-n-rails', 'smallships', 'automobility'], cats: ['transportation'] },
  { id: 'cozy', name: 'уют', keys: ['уют', 'cozy', 'спокой', 'затиш', 'чил', 'расслаб'], mods: ['comforts', 'supplementaries', 'farmers-delight-refabricated', 'farmers-delight', 'handcrafted', 'animal-feeding-trough', 'chipped'], cats: ['decoration', 'food'] },
  { id: 'friends', name: 'игра с друзьями', keys: ['друз', 'голос', 'voice', 'мультиплеер', 'сервер', 'вместе', 'кооп'], mods: ['simple-voice-chat', 'emotecraft', 'chat-heads', 'waystones'] },
  { id: 'map', name: 'карты', keys: ['карт', 'map', 'миникарт', 'мінікарт', 'навигац'], mods: ['xaeros-minimap', 'xaeros-world-map'] },
  { id: 'pretty', name: 'графика', keys: ['красив', 'графи', 'шейдер', 'shader', 'реалист', 'атмосф'], mods: ['iris', 'continuity', 'falling-leaves', 'visuality', 'lambdynamiclights'] },
];
// моды, которые делают одно и то же: из группы берём только первый
const CONFLICTS = [['sodium', 'embeddium', 'rubidium'], ['lithium', 'canary', 'radium'], ['create-fabric', 'create'], ['farmers-delight-refabricated', 'farmers-delight'], ['emi', 'jei', 'roughly-enough-items'], ['xaeros-minimap', 'journeymap'], ['iris', 'optifabric'], ['toms-storage', 'ae2']];

const hitsFor = async ({ query = '', cats = [], gameVersion, loader, limit = 10, index }) => {
  const facets = [['project_type:mod'], [`versions:${gameVersion}`], loader === 'quilt' ? ['categories:quilt', 'categories:fabric'] : [`categories:${loader}`], ...cats.map(c => [`categories:${c}`])];
  const q = new URLSearchParams({ query, index: index || (query ? 'relevance' : 'downloads'), limit, facets: JSON.stringify(facets) });
  const r = await getJSON(`${MR}/search?${q}`);
  return r.hits.filter(h => !(h.categories || []).includes('library'));
};

// Свои темы без ключа: русские слова -> английские запросы для Modrinth (моды почти все описаны по-английски)
const DICT = [
  [['сиреноголов', 'сирен'], 'siren head'], [['херобрин'], 'herobrine'], [['зомби', 'зомбі'], 'zombie'], [['апокал'], 'apocalypse'],
  [['пират'], 'pirates'], [['дракон'], 'dragons'], [['космос', 'планет', 'космич'], 'space'], [['ракет'], 'rocket'], [['ниндзя'], 'ninja'],
  [['самура'], 'samurai'], [['рыцар', 'лицар'], 'knights'], [['замок', 'замки', 'замк'], 'castles'], [['викинг'], 'vikings'],
  [['оружи', 'пушк', 'огнестр', 'автомат', 'зброя'], 'guns'], [['танк'], 'tanks'], [['машин', 'автомоб'], 'cars'], [['поезд', 'потяг'], 'trains'],
  [['самол', 'літак'], 'planes'], [['корабл'], 'ships'], [['динозавр'], 'dinosaurs'], [['покемон'], 'pokemon'], [['аниме', 'аніме'], 'anime'],
  [['эндермен'], 'enderman'], [['варден'], 'warden'], [['призрак', 'привид'], 'ghost'], [['вампир'], 'vampire'], [['оборот', 'вервольф'], 'werewolf'],
  [['ведьм', 'відьм'], 'witch'], [['демон'], 'demon'], [['незер', 'преисподн'], 'nether'], [['небес', 'облак'], 'sky'], [['остров', 'скайблок'], 'skyblock'],
  [['океан', 'море'], 'ocean'], [['подвод', 'підвод'], 'underwater'], [['пещер', 'печер'], 'caves'], [['зим', 'снег', 'сніг'], 'winter'],
  [['новогод', 'рождеств', 'новоріч'], 'christmas'], [['хэллоуин', 'хеллоуин'], 'halloween'], [['брон'], 'armor'], [['питом', 'домашн'], 'pets'],
  [['лошад', 'коня', 'коне'], 'horses'], [['кошк', 'котик', 'коты'], 'cats'], [['собак', 'пёс', 'псов'], 'dogs'], [['рыбал', 'рибал'], 'fishing'],
  [['экономик', 'торгов', 'деньг', 'магазин'], 'economy'], [['квест'], 'quests'], [['закулис', 'бэкрумс', 'backrooms'], 'backrooms'],
  [['фнаф', 'фредди', 'аниматрон'], 'fnaf'], [['паркур'], 'parkour'], [['мебел', 'мебл'], 'furniture'], [['фонар', 'освещ'], 'lights'],
  [['зелья', 'зелье', 'алхим'], 'alchemy'], [['гном', 'дварф'], 'dwarves'], [['эльф'], 'elves'], [['орк'], 'orcs'], [['робот'], 'robots'],
  [['инопланет', 'пришел', 'нло'], 'aliens'], [['ядер', 'радиац'], 'nuclear'], [['постапок'], 'post apocalyptic'], [['средневек', 'середньов'], 'medieval'],
  [['деревн', 'жител', 'сельск'], 'villagers'], [['кровь', 'кровав'], 'blood'], [['паук', 'павук'], 'spider'], [['чудовищ', 'монстр'], 'monsters'],
];
const translit = w => w.replace(/./g, c => ({ а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ы: 'y', э: 'e', ю: 'yu', я: 'ya', і: 'i', ї: 'i', є: 'e', ь: '', ъ: '' })[c] ?? c);
// ===== Понимание запроса без ключа =====
// основа слова (рус/укр) -> английские слова, которыми моды описаны на Modrinth; t — связанная тема
const LEX = [
  // действия
  [['лета', 'летат', 'полет', 'літа', 'політ', 'крыль', 'крил'], ['flying', 'wings']],
  [['строи', 'постро', 'будува', 'стро'], ['building'], 'build'], [['копа', 'шахт', 'добыв', 'руд'], ['mining', 'ores']],
  [['стреля', 'стріля', 'огнестр', 'пушк', 'ружь', 'пистол', 'винтов', 'зброя', 'гвинтів', 'автоматы', 'автомата'], ['guns', 'firearms']],
  [['езди', 'їзди', 'катат', 'ездить'], ['vehicles', 'riding']], [['плава', 'плыть', 'нырян'], ['swimming', 'underwater']],
  [['готов', 'кулин', 'кухн', 'рецеп', 'готува'], ['cooking', 'food'], 'food'], [['торгов', 'торгу', 'купи', 'прода', 'магазин', 'деньг', 'монет', 'гроші', 'экономик'], ['economy', 'trading', 'coins']],
  [['прируч', 'приручи', 'питом', 'домашн', 'приручен'], ['taming', 'pets']], [['выращ', 'сажа', 'урож', 'огород', 'грядк', 'ферм', 'вирощ'], ['farming', 'crops'], 'food'],
  [['охот', 'полюв'], ['hunting']], [['рыбал', 'рыб', 'рибал', 'риб'], ['fishing', 'fish']], [['исслед', 'путешеств', 'подорож', 'досліджув'], ['exploration'], 'adventure'],
  [['сража', 'драк', 'бить', 'битв', 'бой', 'бої', 'воева', 'війн', 'войн'], ['combat', 'battle'], 'rpg'], [['прокач', 'уров', 'навык', 'скилл', 'рівн'], ['skills', 'leveling', 'rpg'], 'rpg'],
  [['колдо', 'заклин', 'чарува', 'магі', 'маги', 'волшеб'], ['magic', 'spells'], 'magic'], [['автомат', 'механиз', 'механі', 'техн', 'завод', 'фабрик', 'індустр', 'индустр', 'электр', 'енерг', 'энерг'], ['technology', 'automation', 'machines'], 'tech'],
  [['хран', 'сундук', 'склад', 'инвентар', 'рюкзак', 'скрин'], ['storage', 'backpacks'], 'storage'], [['телепорт'], ['teleport', 'waystones']],
  [['выжив', 'вижив'], ['survival']], [['хардкор'], ['hardcore', 'difficulty']], [['сложн', 'складн', 'трудн'], ['difficulty', 'challenge']],
  [['говор', 'голос', 'общ', 'войс', 'спілкув'], ['voice chat']], [['танц', 'эмоц', 'жест'], ['emotes']],
  // существа
  [['дракон'], ['dragons', 'dragon']], [['сиреноголов', 'сирен'], ['siren head']], [['херобрин'], ['herobrine']], [['зомби', 'зомбі'], ['zombie', 'zombies']],
  [['скелет'], ['skeleton']], [['крипер'], ['creeper']], [['эндермен', 'эндер', 'енд'], ['enderman', 'end']], [['варден'], ['warden']],
  [['призрак', 'привид', 'дух'], ['ghost', 'spirits']], [['вампир', 'вампір'], ['vampire', 'vampirism']], [['оборот', 'вервольф', 'перевертн'], ['werewolf']],
  [['ведьм', 'відьм'], ['witch']], [['демон', 'бес', 'чорт', 'черт'], ['demon']], [['ангел'], ['angel']], [['монстр', 'чудовищ', 'чудовиськ'], ['monsters']],
  [['динозавр', 'ящер'], ['dinosaurs', 'prehistoric']], [['покемон'], ['pokemon', 'cobblemon']], [['животн', 'звер', 'звір', 'твар'], ['animals', 'wildlife'], 'mobs'],
  [['лошад', 'коня', 'кони', 'коне', 'кінь', 'коні'], ['horses']], [['кошк', 'котик', 'коты', 'кіт', 'коти'], ['cats']], [['собак', 'пёс', 'псов', 'пес', 'щен'], ['dogs']],
  [['птиц', 'птах'], ['birds']], [['паук', 'павук'], ['spider']], [['акул'], ['shark']], [['медвед', 'ведмед'], ['bear']], [['волк', 'вовк'], ['wolf']],
  [['гном', 'дварф'], ['dwarves']], [['эльф', 'ельф'], ['elves']], [['орк'], ['orcs']], [['робот'], ['robots']], [['инопланет', 'пришел', 'нло', 'прибульц'], ['aliens', 'ufo']],
  [['жител', 'деревн', 'селян', 'сел'], ['villagers', 'villages']], [['босс', 'бос'], ['bosses'], 'adventure'], [['моб'], ['mobs'], 'mobs'],
  [['фнаф', 'фредди', 'аниматрон'], ['fnaf', 'animatronics']], [['аниме', 'аніме'], ['anime']], [['ниндзя'], ['ninja']], [['самура'], ['samurai']],
  [['рыцар', 'лицар'], ['knights', 'medieval']], [['викинг', 'вікінг'], ['vikings']], [['пират', 'пірат'], ['pirates']], [['ковбо', 'дикий запад'], ['western', 'cowboy']],
  // мир и места
  [['замок', 'замки', 'замк', 'фортец', 'крепост'], ['castles']], [['город', 'міст', 'мисто'], ['cities', 'towns']], [['деревн'], ['villages']],
  [['данж', 'подземел', 'підземел'], ['dungeons'], 'adventure'], [['пещер', 'печер'], ['caves'], 'world'], [['горы', 'гори', 'горн', 'скал'], ['mountains'], 'world'],
  [['лес', 'ліс', 'джунгл'], ['forest', 'trees'], 'world'], [['пустын', 'пустел'], ['desert']], [['океан', 'море', 'морск'], ['ocean'], 'world'],
  [['подвод', 'підвод', 'под водой'], ['underwater', 'ocean']], [['остров', 'острів'], ['islands']], [['скайблок'], ['skyblock']],
  [['небес', 'облак', 'хмар', 'небо'], ['sky', 'floating islands']], [['незер', 'преисподн', 'ад', 'пекл'], ['nether']], [['энд', 'край'], ['end dimension']],
  [['биом', 'біом'], ['biomes'], 'world'], [['генерац', 'ландшафт', 'рельеф'], ['world generation', 'terrain'], 'world'], [['измерен', 'вимір'], ['dimensions']],
  [['космос', 'космич', 'планет', 'луна', 'місяц', 'марс'], ['space', 'planets']], [['ракет'], ['rockets', 'space']],
  [['зим', 'снег', 'сніг', 'холод', 'мороз'], ['winter', 'snow']], [['летн', 'літн', 'тропик'], ['summer', 'tropical']], [['осен', 'осін'], ['autumn', 'fall']],
  [['погод', 'дожд', 'дощ', 'гроз', 'шторм', 'торнадо'], ['weather', 'storms']], [['сезон', 'времена года', 'пори року'], ['seasons']],
  [['новогод', 'рождеств', 'новоріч', 'різдв'], ['christmas']], [['хэллоуин', 'хеллоуин', 'хелловін'], ['halloween']],
  [['апокал', 'постапок', 'конец света'], ['apocalypse', 'post apocalyptic']], [['закулис', 'бэкрумс', 'бекрумс', 'backrooms'], ['backrooms']],
  [['средневек', 'середньов'], ['medieval']], [['ядер', 'радиац', 'радіац'], ['nuclear', 'radiation']], [['кровь', 'кров', 'кровав'], ['blood', 'gore']],
  // вещи
  [['меч', 'мечи', 'оружи', 'оруж', 'клинк', 'топор', 'сокир'], ['weapons', 'swords'], 'rpg'], [['брон', 'доспех', 'обладун'], ['armor']], [['лук', 'стрел', 'арбалет'], ['bows', 'archery']],
  [['зель', 'алхим', 'зілл'], ['potions', 'alchemy']], [['мебел', 'мебл', 'меблі', 'интерьер', 'декор'], ['furniture', 'decoration'], 'build'], [['дом', 'хат', 'будин'], ['houses', 'building'], 'build'],
  [['свет', 'освещ', 'фонар', 'світл', 'ліхтар'], ['lighting', 'lights']], [['машин', 'автомоб', 'тачк'], ['cars', 'vehicles']], [['поезд', 'потяг', 'рельс', 'железн'], ['trains', 'railways']],
  [['самол', 'літак', 'авиац'], ['planes', 'aircraft']], [['корабл', 'лодк', 'човн', 'судн'], ['ships', 'boats']], [['танк'], ['tanks']], [['вертол'], ['helicopter']],
  [['еда', 'еду', 'їж', 'їжа', 'продукт'], ['food'], 'food'], [['квест', 'задани', 'завдан'], ['quests']], [['карта', 'карту', 'карты', 'карти', 'миникарт', 'мінікарт', 'навигац'], ['minimap', 'map'], 'map'],
  [['сюжет', 'истори', 'історі'], ['story', 'lore']], [['паркур'], ['parkour']], [['мини-игр', 'миниигр', 'міні-ігр'], ['minigames']],
  // настроение и вид
  [['страш', 'хоррор', 'хорор', 'жутк', 'жуть', 'жах', 'пугающ', 'ужас', 'стрем'], ['horror', 'scary'], 'horror'], [['уют', 'спокой', 'затиш', 'чил', 'расслаб', 'мирн'], ['cozy', 'peaceful'], 'cozy'],
  [['красив', 'граф', 'шейдер', 'реалист', 'атмосф', 'гарн'], ['shaders', 'graphics', 'realistic'], 'pretty'], [['приключ', 'пригод'], ['adventure'], 'adventure'],
  [['реализм', 'реалист', 'реаліст'], ['realism', 'realistic']], [['весел', 'смешн', 'прикол', 'смішн'], ['funny', 'fun']], [['мультяш', 'мультик', 'мультфильм'], ['cartoon']],
  [['друз', 'друг', 'вместе', 'разом', 'кооп', 'мультиплеер', 'сервер'], ['multiplayer'], 'friends'],
];
// слова-связки, которые сами по себе ничего не значат
const FILLER_EXACT = new Set('и й в на с з со а но по к у о от из за до что що как як мне мені мой моя мои меня мене я ты ти он они вони его його их їх все всё усе про для где де чем там тут это эт це игра игры игру игре гра гри грати играть играю мод моды модов модами чтоб чтобы щоб есть є был была были было будет буде хочу хочеться хочется надо треба нужно нужен нужна только лише тільки просто типа типу очень дуже много багато немного трохи можно можна тоже також также ещё еще ще разные різні всякие какой какие який які побольше поменьше'.split(' '));
const FILLER = { test: w => FILLER_EXACT.has(w) || /^(сборк|збірк|модпак|майнкрафт|minecraft|сдела|зроб|собер|збер|добав|дода|чтото|щось|нибуд|небуд|лучш|кращ|найкращ|самы[йме])/.test(w) };
// короткая основа совпадает только с короткими формами: «ад» — да, «адрес» — нет
const matchStem = (w, s) => w.startsWith(s) && (s.length >= 4 || w.length <= s.length + (s.length === 3 ? 3 : 2));
const NEG = /^(без|не|нет|ні|ни|никак|ніяк|никаких|ніяких|кроме|крім|убери|прибери|без|исключи|without|no|not)$/;

// разбор: чего хочет игрок, чего не хочет; каждый кусок со своими английскими словами для поиска
function understand(prompt) {
  const p = prompt.toLowerCase().replace(/ё/g, 'е');
  const parts = p.split(/([,.;!?\n]+|\s(?:и|й|та|а|но|але|плюс|также|також|ещё|еще)\s)/);
  const wants = [], avoid = [];
  let prevAvoid = false;
  for (let k = 0; k < parts.length; k += 2) {
    const cl = parts[k].trim(), delim = (parts[k - 1] || '').trim();
    const ws = cl.replace(/[^\p{L}\p{N} -]/gu, ' ').split(/\s+/).filter(Boolean);
    if (!ws.length) continue;
    const negAt = ws.findIndex(w => NEG.test(w));
    let isAvoid = negAt >= 0 && negAt < ws.length - 1;
    const content = ws.filter((w, i) => !NEG.test(w) && !FILLER.test(w) && w.length >= 3 && (!isAvoid || i > negAt));
    if (!content.length) continue;
    // «без магии и хоррора»: голое слово после «и» продолжает список «без»
    if (negAt < 0 && prevAvoid && /^(и|й|та)$/.test(delim) && content.length === ws.length && ws.length <= 2) isAvoid = true;
    const en = [], terms = [], themes = new Set();
    for (const w of content) {
      // берём самое длинное совпадение: «драконах» — это драконы, а не «драка»
      let best = 0, hit = [];
      for (const ent of LEX) { const l = Math.max(0, ...ent[0].filter(s => matchStem(w, s)).map(s => s.length)); if (l > best) { best = l; hit = [ent]; } else if (l && l === best) hit.push(ent); }
      if (hit.length) { for (const [, e, t] of hit.slice(0, 2)) { en.push(...e); if (t) themes.add(t); } terms.push(hit[0][1][0]); }
      else if (/^[a-z0-9-]{3,}$/.test(w)) { en.push(w); terms.push(w); }
      else if (w.length >= 5) { const tr = translit(w); en.push(tr); terms.push(tr); }
    }
    for (const t of THEMES) if (t.keys.some(k2 => content.some(w => w.startsWith(k2)))) themes.add(t.id);
    const item = { text: content.join(' '), en: [...new Set(en)].slice(0, 8), terms: [...new Set(terms)], themes: [...themes] };
    if (!item.en.length && !item.themes.length) continue;
    (isAvoid ? avoid : wants).push(item);
    prevAvoid = isAvoid;
  }
  const only = /(^|\s)(только|тільки|лише|only)(\s|$)/.test(p);
  return { wants, avoid, only };
}

const GENERIC = /^(сборк|збірк|выжив|вижив|игра|грат|играт|хочу|чтоб|чтобы|было|про|для|с|и|или|модпак|майнкрафт|minecraft|немного|много|очень|друг|друз|вместе|один|красив|уют)/;
// конкретные вещи из запроса (не общие темы): по ним выбираем версию игры и загрузчик
function specificQueries(prompt) {
  return understand(prompt).wants.filter(w => w.terms.length && !w.themes.length).map(w => ({ q: w.terms[0], word: w.text })).slice(0, 5);
}

const STOP = new Set(['мод', 'моды', 'модов', 'всё', 'все', 'это', 'эти', 'него', 'нее', 'ещё', 'еще', 'больше', 'меньше', 'пожалуйста', 'надо', 'нужно', 'сборку', 'сборки', 'хочу', 'добавь', 'убери']);
const words = t => t.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(w => w.length >= 3 && !STOP.has(w));
// слово из запроса должно начинаться с ключа: «орк» не найдётся внутри «сборку»
const allWords = t => t.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean);
const hasStem = (ws, stem) => ws.some(w => w.startsWith(stem.trim()));
const themesOf = text => { const ws = allWords(text); return THEMES.filter(t => t.keys.some(k => hasStem(ws, k))); };

// Встроенный подбор: упорядоченный список кандидатов (сначала важное)
// если под выбранную версию модов на тему нет — подскажем, на какой версии они есть
async function whereElse(sq, loader, gameVersion) {
  try {
    const q = new URLSearchParams({ query: sq.q, limit: 5, facets: JSON.stringify([['project_type:mod'], loader === 'quilt' ? ['categories:quilt', 'categories:fabric'] : [`categories:${loader}`]]) });
    const r = await getJSON(`${MR}/search?${q}`);
    const hit = r.hits.find(h => (h.title + ' ' + h.description).toLowerCase().includes(sq.q.split(' ')[0]));
    if (!hit) return `Модов про «${sq.word}» на Modrinth не нашёл.`;
    const vs = (hit.versions || []).filter(v => /^\d+\.\d+(\.\d+)?$/.test(v));
    return `Мод «${hit.title}» есть только для ${vs.slice(-3).join(', ') || 'других версий'}, а не для ${gameVersion}. Выбери эту версию Minecraft внизу и собери заново.`;
  } catch { return ''; }
}

async function localCandidates(prompt, { gameVersion, loader, target }, step, extraOnly = false, notes = []) {
  const p = prompt.toLowerCase();
  const weak = /слаб|ноут|лаг|фпс|fps|оптимиз|lite|лёгк|легк/.test(p);
  const u = understand(prompt);
  const avoidThemes = new Set(u.avoid.flatMap(a => a.themes));
  let themes = THEMES.filter(t => u.wants.some(w => w.themes.includes(t.id)) && !avoidThemes.has(t.id));
  if (!u.wants.length && !extraOnly) themes = THEMES.filter(t => ['adventure', 'world', 'build', 'food'].includes(t.id) && !avoidThemes.has(t.id));
  const said = [];
  if (u.wants.length) said.push('хочешь: ' + u.wants.map(w => `«${w.text}»`).join(', '));
  if (u.avoid.length) said.push('не нужно: ' + u.avoid.map(w => `«${w.text}»`).join(', '));
  step({ kind: 'think', text: said.length ? `Понял так: ${said.join('; ')}` : 'Конкретики в запросе нет, соберу сбалансированную сборку' });

  const blocked = new Set(THEMES.filter(t => avoidThemes.has(t.id)).flatMap(t => t.mods));
  const list = [];
  const add = (slug, reason) => { if (!blocked.has(slug) && !list.some(x => x.slug === slug)) list.push({ slug, reason }); };
  if (!extraOnly) {
    (loader === 'forge' ? BASE_FORGE.concat('modmenu') : BASE).forEach(s => add(s, 'Основа: больше FPS и меньше лагов'));
    if (weak) LIGHT.forEach(s => add(s, 'Для слабого ПК: ещё больше FPS'));
  }
  // сначала то, что игрок написал своими словами: ищем на Modrinth по каждому куску запроса
  const perWant = Math.max(3, Math.ceil((target * (u.only ? 0.9 : 0.55)) / Math.max(1, u.wants.length)));
  // общие слова («выживание», «приключения») закрывают готовые темы, искать стоит конкретику
  const GENERIC_EN = new Set(['survival', 'multiplayer', 'adventure', 'building', 'food', 'cooking', 'cozy', 'technology', 'magic', 'combat', 'exploration', 'furniture', 'shaders', 'farming', 'storage', 'weapons', 'skills', 'mobs', 'animals', 'biomes', 'world generation', 'horror']);
  for (const w of u.wants) {
    w.terms = w.terms.filter(t => !GENERIC_EN.has(t) || !w.themes.length);
    if (!w.terms.length) continue;
    step({ kind: 'search', text: `Ищу по твоим словам «${w.text}»: ${w.terms.join(', ')}` });
    const pool = new Map();
    const queries = [w.terms.slice(0, 2).join(' '), ...w.terms, ...w.en.filter(e => !w.terms.includes(e)).slice(0, 2)];
    for (const q of [...new Set(queries)]) for (const h of await hitsFor({ query: q, gameVersion, loader, limit: 20 }).catch(() => [])) pool.set(h.slug, h);
    const terms = w.terms.map(e => e.split(' ')[0].replace(/s$/, ''));
    const syn = w.en.map(e => e.split(' ')[0].replace(/s$/, '')).filter(e => !terms.includes(e));
    const scored = [...pool.values()].map(h => {
      const hay = `${h.title} ${h.slug} ${h.description} ${(h.categories || []).join(' ')}`.toLowerCase();
      const inTitle = terms.some(t => h.title.toLowerCase().includes(t));
      const hits = terms.filter(t => hay.includes(t)).length;
      // мелкие и заброшенные моды отсеиваем: важны и совпадение, и популярность
      return { h, ok: hits > 0 && ((h.downloads || 0) >= 3000 || (inTitle && (h.downloads || 0) >= 300)), score: hits * 3 + syn.filter(t => hay.includes(t)).length + (inTitle ? 2 : 0) + Math.log10((h.downloads || 0) + 10) * 0.9 };
    }).filter(x => x.ok).sort((a, b) => b.score - a.score);
    scored.slice(0, perWant).forEach(x => add(x.h.slug, `Ты написал «${w.text}»`));
    if (!scored.length) notes.push(await whereElse({ q: w.terms[0] || w.en[0], word: w.text }, loader, gameVersion));
  }
  // по одному проверенному моду из каждой темы по кругу, чтобы сборка была сбалансированной
  const whyTheme = t => { const w = u.wants.find(x => x.themes.includes(t.id)); return w ? `Ты написал «${w.text}»` : `Тема «${t.name}»`; };
  const queues = themes.map(t => t.mods.map(slug => ({ slug, reason: whyTheme(t) })));
  while (queues.some(q => q.length)) for (const q of queues) { const x = q.shift(); if (x) add(x.slug, x.reason); }
  if (!extraOnly && !u.only) QOL.slice(0, 4).forEach(s => add(s, 'Удобство: рецепты, подсказки, еда'));
  // сначала добираем модами по теме (по скачиваниям), потом остальное удобство и атмосфера
  const themeNeed = Math.ceil(target * 1.1);
  for (const t of themes) {
    for (const c of t.cats || []) { if (list.length >= themeNeed) break; step({ kind: 'search', text: `Лучшие моды: ${t.name}` }); (await hitsFor({ cats: [c], gameVersion, loader, limit: 12, index: 'downloads' }).catch(() => [])).forEach(h => add(h.slug, whyTheme(t))); }
    for (const q of t.queries || []) { if (list.length >= themeNeed) break; step({ kind: 'search', text: `Ищу «${q}»` }); (await hitsFor({ query: q, gameVersion, loader, limit: 10, index: 'downloads' }).catch(() => [])).forEach(h => add(h.slug, `По теме «${t.name}»`)); }
  }
  if (!extraOnly && !u.only) {
    QOL.slice(4).forEach(s => add(s, 'Удобство: сортировка, подсказки'));
    if (!weak && target >= 30) AMBIENCE.forEach(s => add(s, 'Атмосфера: звук, свет, анимации'));
  }
  // добор лучшими модами категорий и запросами, если до нужного числа не хватает
  const need = Math.ceil(target * 1.4);
  const sources = [];
  for (const t of themes) { (t.cats || []).forEach(c => sources.push({ cats: [c], why: `Популярное: ${t.name}` })); (t.queries || []).forEach(q => sources.push({ query: q, why: `По теме «${t.name}»` })); }
  u.wants.forEach(w => w.en.forEach(e => sources.push({ query: e, why: `Ты написал «${w.text}»` })));
  if (!extraOnly && !u.only) ['adventure', 'decoration', 'worldgen', 'utility'].filter(c => !THEMES.some(t => avoidThemes.has(t.id) && (t.cats || []).includes(c))).forEach(c => sources.push({ cats: [c], why: 'Популярное' }));
  for (const src of sources) {
    if (list.length >= need) break;
    step({ kind: 'search', text: src.query ? `Ищу «${src.query}»` : `Лучшие моды: ${src.cats[0]}` });
    const hits = await hitsFor({ ...src, gameVersion, loader, limit: Math.min(30, need - list.length + 6), index: 'downloads' }).catch(() => []);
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
// то, что игрок просил не добавлять: моды тем, категории и слова в описании
function avoidOf(prompt) {
  const u = understand(prompt || '');
  if (!u.avoid.length) return null;
  const th = THEMES.filter(t => u.avoid.some(a => a.themes.includes(t.id)));
  return { slugs: new Set(th.flatMap(t => t.mods)), cats: th.flatMap(t => t.cats || []), terms: [...new Set(u.avoid.flatMap(a => a.en.map(e => e.split(' ')[0].replace(/s$/, ''))))] };
}
function avoidHit(p, a) {
  if (a.slugs.has(p.slug)) return true;
  if (BASE.includes(p.slug) || BASE_FORGE.includes(p.slug)) return false;
  if ((p.categories || []).some(c => a.cats.includes(c))) return true;
  const hay = `${p.title} ${p.slug} ${p.description}`.toLowerCase();
  return a.terms.some(t => t.length >= 4 && new RegExp(`\\b${t}`).test(hay));
}
async function resolve(cands, { gameVersion, loader, avoid }, step) {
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
    if (avoid && avoidHit(p, avoid)) continue;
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
  const ws = prompt.trim().split(/\s+/);
  while (ws.length > 1 && FILLER.test(ws[0].toLowerCase().replace(/[^\p{L}]/gu, ''))) ws.shift();
  const n = ws.slice(0, 4).join(' ').replace(/[,.;!?]+$/, '').replace(/^./, c => c.toUpperCase()) || 'Моя сборка';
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
    for (const w of understand(rm[1]).wants) { ws.push(...w.en.map(e => e.split(' ')[0])); for (const t of THEMES) if (w.themes.includes(t.id)) ws.push(...t.mods, t.name); }
    const removed = [];
    mods = mods.filter(m => {
      const hay = `${m.title} ${m.slug} ${m.reason} ${m.description || ""}`.toLowerCase();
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

// «Авто»: выбираем загрузчик и версию игры, где есть моды про то, что просит игрок
async function pickTarget(prompt, opts, step) {
  const sqs = specificQueries(prompt);
  const prefV = opts.gameVersion && opts.gameVersion !== 'auto' ? opts.gameVersion : null;
  const prefL = opts.loader && opts.loader !== 'auto' ? opts.loader : null;
  if (!sqs.length || (prefV && prefL)) return { gameVersion: prefV || '1.21.1', loader: prefL || 'fabric' };
  const score = new Map();
  for (const sq of sqs) {
    const facets = [['project_type:mod']];
    if (prefV) facets.push([`versions:${prefV}`]);
    if (prefL) facets.push([`categories:${prefL}`]);
    const r = await getJSON(`${MR}/search?${new URLSearchParams({ query: sq.q, limit: 15, facets: JSON.stringify(facets) })}`).catch(() => ({ hits: [] }));
    for (const h of r.hits.filter(h => (h.title + ' ' + h.description + ' ' + h.slug).toLowerCase().includes(sq.q.split(' ')[0]))) {
      const loaders = (h.categories || []).filter(c => ['fabric', 'forge', 'neoforge', 'quilt'].includes(c));
      const vers = (h.versions || []).filter(v => /^1\.(2[01]|19|18)(\.\d+)?$/.test(v));
      for (const l of loaders) for (const v of vers) {
        if ((prefL && l !== prefL) || (prefV && v !== prefV)) continue;
        const k = `${l}|${v}`;
        score.set(k, (score.get(k) || 0) + 10 + (['1.21.1', '1.20.1'].includes(v) ? 3 : 0) + (l === 'fabric' ? 1 : 0));
      }
    }
  }
  const best = [...score].sort((a, b) => b[1] - a[1])[0];
  if (!best) return { gameVersion: prefV || '1.21.1', loader: prefL || 'fabric' };
  const [loader, gameVersion] = best[0].split('|');
  step({ kind: 'think', text: `Моды про «${sqs[0].word}» есть на ${loader === 'neoforge' ? 'NeoForge' : loader[0].toUpperCase() + loader.slice(1)} ${gameVersion} — собираю на нём` });
  return { gameVersion, loader };
}

async function buildPlan(prompt, opts, { apiKey, model }, step, current = null) {
  opts = { ...opts, target: Math.max(5, Math.min(200, +opts.target || 35)) };
  if (!current && (opts.loader === 'auto' || opts.gameVersion === 'auto')) Object.assign(opts, await pickTarget(prompt, opts, step));
  if (opts.loader === 'auto') opts.loader = 'fabric';
  if (opts.gameVersion === 'auto') opts.gameVersion = '1.21.1';
  opts.avoid = avoidOf(prompt);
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
  const notes = [];
  if (!apiKey) raw = { name: nameFrom(prompt), mods: await localCandidates(prompt, opts, step, false, notes) };
  step({ kind: 'think', text: `Проверяю совместимость с ${opts.gameVersion} ${opts.loader}` });
  const r = await resolve(raw.mods, opts, step);
  const mods = apiKey ? r.mods : r.mods.slice(0, opts.target);
  return { name: raw.name, summary: raw.summary || '', prompt, gameVersion: opts.gameVersion, loader: opts.loader, mods, missing: r.missing, notes: notes.filter(Boolean), engine: apiKey ? 'claude' : 'local' };
}

module.exports = { buildPlan };
