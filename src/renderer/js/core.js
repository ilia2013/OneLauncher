// OneLauncher в стиле Prism Launcher: общие помощники, тема Fusion, иконки, меню, подсказки, виджеты.
'use strict';
window.addEventListener('error', e => { try { api.call('log:renderer', `${e.message} @ ${e.filename?.split('/').pop()}:${e.lineno}:${e.colno}`); } catch {} });
window.addEventListener('unhandledrejection', e => { try { api.call('log:renderer', 'promise: ' + (e.reason?.stack || e.reason)); } catch {} });

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const el = html => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const call = (...a) => api.call(...a);
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const LOADER_NAME = { vanilla: 'Vanilla', fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge' };

// ===== Форматирование как в Prism =====
function prettyDuration(ms, noDays = false) {
  let s = Math.floor((ms || 0) / 1000);
  const d = noDays ? 0 : Math.floor(s / 86400); s -= d * 86400;
  const h = Math.floor(s / 3600); s -= h * 3600;
  const m = Math.floor(s / 60); s -= m * 60;
  if (d) return `${d}д ${h}ч ${m}мин`;
  if (h) return `${h}ч ${m}мин`;
  if (m) return `${m}мин ${s}с`;
  return `${s}с`;
}
const fmtDate = t => t ? new Date(t).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
const fmtSize = b => b >= 1073741824 ? (b / 1073741824).toFixed(2) + ' ГБ' : b >= 1048576 ? (b / 1048576).toFixed(1) + ' МБ' : Math.max(1, Math.round((b || 0) / 1024)) + ' КБ';
const plural = (n, a, b, c) => { const m10 = n % 10, m100 = n % 100; return m10 === 1 && m100 !== 11 ? a : m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20) ? b : c; };

// ===== Палитра Qt Fusion (формулы из qfusionstyle.cpp) =====
const QC = (() => {
  const hex = c => '#' + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  const rgb = h => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  function hsv([r, g, b]) {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    const s = mx ? Math.round(255 * d / mx) : 0;
    let h = -1;
    if (d) h = mx === r ? ((60 * ((g - b) / d)) % 360 + 360) % 360 : mx === g ? 60 * ((b - r) / d) + 120 : 60 * ((r - g) / d) + 240;
    return [h, s, mx];
  }
  function fromHsv(h, s, v) {
    if (h < 0 || !s) return [v, v, v];
    const hh = h / 60, i = Math.floor(hh) % 6, f = hh - Math.floor(hh), sv = s / 255;
    const p = v * (1 - sv), q = v * (1 - sv * f), t = v * (1 - sv * (1 - f));
    return [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i];
  }
  const lighter = (c, f) => { let [h, s, v] = hsv(c); v = Math.floor(v * f / 100); if (v > 255) { s = Math.max(0, s - (v - 255)); v = 255; } return fromHsv(h, s, v); };
  const darker = (c, f) => { const [h, s, v] = hsv(c); return fromHsv(h, s, Math.floor(v * 100 / f)); };
  const gray = c => Math.floor((c[0] * 11 + c[1] * 16 + c[2] * 5) / 32);
  const merged = (a, b, f) => a.map((v, i) => Math.floor((v * f + b[i] * (100 - f)) / 100));
  const buttonColor = btn => { const c = lighter(btn, 100 + Math.max(1, Math.floor((180 - gray(btn)) / 6))); const [h, s, v] = hsv(c); return fromHsv(h, Math.floor(s * 0.75), v); };
  const lum = c => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
  return { hex, rgb, lighter, darker, merged, buttonColor, lum, gray };
})();

// Темы: Prism Dark / Bright и цветовые темы OneLauncher, переведённые в палитру Qt
const THEMES = {
  dark: { name: 'Тёмная', window: '#313131', base: '#222222', alt: '#2a2a2a', button: '#303030', text: '#ffffff', hl: '#96db59', hltext: '#000000', link: '#2fa3c6', tip: '#2a82da', tiptext: '#ffffff' },
  bright: { name: 'Светлая', light: true, window: '#ffffff', base: '#fafafa', alt: '#f0f0f0', button: '#f9f9f9', text: '#111111', hl: '#89cf54', hltext: '#000000', link: '#2589a4', tip: '#111111', tiptext: '#ffffff' },
};
const OL_THEMES = {
  graphite: ['Графит', '#2ea84a', ['#101113', '#16171a', '#1a1b1f', '#202126', '#292a30', '#33343b']],
  midnight: ['Полночь', '#3b82f6', ['#0b0f1a', '#0f1424', '#131a2c', '#182036', '#1f2842', '#28324f']],
  oled: ['Чёрная', '#e5e7eb', ['#000000', '#050506', '#0c0c0e', '#121215', '#1a1a1e', '#232328']],
  forest: ['Лес', '#22c55e', ['#0b120e', '#0f1712', '#131d17', '#18251d', '#1f2e25', '#28392e']],
  sunset: ['Закат', '#f97316', ['#14100e', '#191412', '#1f1916', '#261f1b', '#2f2722', '#39302a']],
  violet: ['Фиалка', '#a855f7', ['#110e18', '#15111e', '#1b1626', '#211b2e', '#29223a', '#322a46']],
  ocean: ['Океан', '#06b6d4', ['#07141a', '#0a1a21', '#0e212a', '#132a34', '#193540', '#21414e']],
  nether: ['Незер', '#f97316', ['#160a0a', '#1c0d0d', '#231111', '#2c1616', '#381c1c', '#452424']],
  end: ['Энд', '#c084fc', ['#0d0a14', '#120e1b', '#171223', '#1d172c', '#251d38', '#2e2545']],
  coffee: ['Кофе', '#d97706', ['#13100d', '#191511', '#1f1a15', '#27211b', '#302821', '#3a3129']],
  slate: ['Сланец', '#0ea5e9', ['#0f1215', '#14181c', '#191e23', '#1f252b', '#272e35', '#313941']],
  mint: ['Мята', '#10b981', ['#0a1412', '#0e1a17', '#12211d', '#172924', '#1e332d', '#263e37']],
  wine: ['Вино', '#f472b6', ['#140a10', '#1a0e15', '#21121b', '#291722', '#331d2b', '#3e2435']],
  ice: ['Лёд', '#7dd3fc', ['#0c1218', '#10171f', '#141d27', '#1a2430', '#212d3b', '#2a3747']],
  olive: ['Олива', '#84cc16', ['#11120b', '#16170f', '#1c1d13', '#232418', '#2b2c1e', '#353626']],
  steel: ['Сталь', '#94a3b8', ['#121314', '#17181a', '#1c1e20', '#232527', '#2c2e31', '#36393c']],
  amber: ['Янтарь', '#eab308', ['#15110a', '#1b160d', '#221b11', '#2a2215', '#342a1b', '#3f3322']],
  cosmos: ['Космос', '#818cf8', ['#08081a', '#0c0c22', '#10102b', '#151535', '#1b1b42', '#232350']],
  light: ['Светлая голубая', '#2563eb', ['#eef0f3', '#e4e7ec', '#ffffff', '#f3f4f6', '#e8eaee', '#dcdfe5'], true],
  paper: ['Бумага', '#b45309', ['#f3efe7', '#e9e3d7', '#fffdf8', '#f6f2ea', '#ece6da', '#e0d8c9'], true],
  w_trails: ['Тропы и истории', '#f472b6', ['#140e15', '#1a121b', '#211722', '#2a1d2b', '#352537', '#412e44'], false, 'trails'],
  w_bees: ['Пчёлы', '#facc15', ['#11120a', '#16170d', '#1c1d11', '#232516', '#2c2e1c', '#363923'], false, 'bees'],
  w_caves: ['Пещеры и скалы', '#a855f7', ['#0c0b14', '#100f1a', '#151321', '#1b1929', '#231f34', '#2c2740'], false, 'caves'],
  w_nether: ['Незер (обои)', '#f97316', ['#150909', '#1b0c0c', '#221010', '#2b1515', '#361b1b', '#422222'], false, 'nether'],
  w_spring: ['Весна', '#f59e0b', ['#10120c', '#151810', '#1b1f15', '#22271a', '#2b3121', '#353c29'], false, 'spring'],
  w_garden: ['Бледный сад', '#f97316', ['#0f1011', '#141516', '#191b1c', '#202223', '#292b2d', '#333638'], false, 'garden'],
  w_tiny: ['Малыши', '#fbbf24', ['#12100f', '#181514', '#1f1b19', '#27221f', '#312a27', '#3c3430'], false, 'tiny'],
  w_trials: ['Испытания', '#ea7a3c', ['#0c1213', '#101819', '#141e20', '#1a2628', '#213032', '#293b3e'], false, 'trials'],
  w_wild: ['Дикие земли', '#f59e0b', ['#140d09', '#1a110c', '#211610', '#2a1c14', '#35241a', '#412d21'], false, 'wild'],
  w_axolotl: ['Аксолотль', '#db2777', ['#efe7f6', '#e4d9f1', '#fcf9ff', '#f4eefb', '#e9dff5', '#dbcdec'], true, 'axolotl'],
  w_babybee: ['Пчёлка', '#ca8a04', ['#f1f4e2', '#e6ecd0', '#fdfef5', '#f5f8e7', '#eaf0d5', '#dce4c0'], true, 'babybee'],
};
for (const [id, [name, acc, c, light, wall]] of Object.entries(OL_THEMES)) {
  const hlText = QC.lum(QC.rgb(acc)) > 0.42 ? '#000000' : '#ffffff';
  THEMES[id] = light
    ? { name, light: true, wall, window: c[3], base: c[2], alt: c[0], button: c[3], text: '#16181d', hl: acc, hltext: hlText, link: acc, tip: '#16181d', tiptext: '#ffffff' }
    : { name, wall, window: c[4], base: c[2], alt: c[3], button: c[4], text: '#f2f3f5', hl: acc, hltext: hlText, link: acc, tip: QC.hex(QC.darker(QC.rgb(acc), 160)), tiptext: '#ffffff' };
}
const WALLS = { trails: 'Тропы и истории', bees: 'Пчёлы', caves: 'Пещеры и скалы', nether: 'Незер', spring: 'Весна', garden: 'Бледный сад', tiny: 'Малыши', trials: 'Испытания', wild: 'Дикие земли', axolotl: 'Аксолотль', babybee: 'Пчёлка' };

function themeVars(t) {
  const r = QC.rgb, x = QC.hex, L = QC.lighter, D = QC.darker;
  const win = r(t.window), base = r(t.base), btn = r(t.button), text = r(t.text), hl = r(t.hl);
  const outline = D(win, 140), bc = QC.buttonColor(btn);
  let hlo = D(hl, 125);
  const dark = !t.light;
  const n = D(bc, 104);
  const v = {
    '--window': t.window, '--wtext': t.text, '--base': t.base, '--alt': t.alt, '--text': t.text, '--btn': x(bc),
    '--btn-n1': x(L(n, 124)), '--btn-n2': x(L(n, 102)), '--btn-h1': x(L(bc, 124)), '--btn-h2': x(L(bc, 102)), '--btn-down': x(D(bc, 110)),
    '--btn-def': x(QC.merged(bc, L(hlo, 130), 90)),
    '--outline': x(outline), '--outline-l': x(L(outline, 108)), '--hl': t.hl, '--hltext': t.hltext, '--hlo': x(hlo), '--link': t.link,
    '--menu-bg': x(L(base, 108)), '--menu-border': x(D(win, 160)), '--tb1': x(L(win, 104)), '--tb2': t.window,
    '--hdr1': x(L(bc, 104)), '--hdr2': x(D(bc, 102)), '--hdr-mid1': x(QC.merged(L(bc, 104), D(bc, 102), 60)), '--hdr-mid2': x(QC.merged(L(bc, 104), D(bc, 102), 40)), '--hdr-end': x(D(D(bc, 102), 104)),
    '--sb-g1': x(D(bc, 107)), '--sb-g2': x(D(bc, 105)), '--sb-h1': x(L(bc, 108)), '--sb-h2': x(bc), '--sb-hh1': x(L(bc, 118)), '--sb-hh2': x(L(bc, 110)),
    '--tabframe': x(L(bc, 104)), '--cb-border': x(dark ? L(outline, 240) : L(outline, 110)), '--cb-top': x(D(base, 115)), '--check': x(D(text, 120)),
    '--sep-d': x(D(win, 110)), '--sep-l': x(L(win, 110)), '--dis': x(QC.merged(text, win, 50)), '--pressed': x(QC.merged(base, text, 85)),
    '--tip': t.tip, '--tiptext': t.tiptext, '--icon': dark ? '#eeeeee' : '#333333', '--item-bg': `rgba(${win.join(',')},.627)`,
    '--frame-gb': dark ? 'rgba(0,0,0,.42)' : 'rgba(0,0,0,.2)', '--frame-gb-l': dark ? 'rgba(255,255,255,.05)' : 'rgba(255,255,255,.7)',
    '--inner': 'rgba(255,255,255,.118)', '--sel-inactive': t.hl, 'color-scheme': dark ? 'dark' : 'light',
  };
  return v;
}
const S = { settings: {}, accounts: [], instances: [] };
function applyTheme(s = S.settings) {
  const t = THEMES[s.uiTheme] || THEMES.dark;
  const v = themeVars(t);
  const root = document.documentElement;
  for (const [k, val] of Object.entries(v)) root.style.setProperty(k, val);
  const icons = s.iconTheme === 'flat' ? '#333333' : s.iconTheme === 'flat_white' ? '#eeeeee' : v['--icon'];
  root.style.setProperty('--icon', icons);
  root.classList.toggle('light', !!t.light);
  root.style.setProperty('--console-font', `"${(s.consoleFont || 'Consolas').replace(/"/g, '')}", Consolas, monospace`);
  root.style.setProperty('--console-size', (s.consoleSize || 10) + 'pt');
}

// ===== Иконки =====
const ico = (name, cls = '') => `<i class="ico ${cls}" style="--src:url(icons/${name}.svg)"></i>`;

// ===== Подсказки (QToolTip: в тёмной теме Prism синие) =====
(() => {
  let tip, timer, target;
  const hide = () => { clearTimeout(timer); tip?.remove(); tip = null; target = null; };
  document.addEventListener('mouseover', e => {
    const t = e.target.closest?.('[data-tip]');
    if (t === target) return;
    hide();
    if (!t || !t.dataset.tip) return;
    target = t;
    timer = setTimeout(() => {
      tip = el(`<div class="qtip">${esc(t.dataset.tip)}</div>`);
      document.body.appendChild(tip);
      const x = Math.min(innerWidth - tip.offsetWidth - 4, e.clientX + 2), y = e.clientY + 20 + tip.offsetHeight > innerHeight ? e.clientY - tip.offsetHeight - 4 : e.clientY + 20;
      tip.style.left = Math.max(2, x) + 'px'; tip.style.top = y + 'px';
    }, 700);
  });
  document.addEventListener('mousedown', hide, true);
  document.addEventListener('wheel', hide, { passive: true });
})();

// ===== Меню (QMenu в стиле Fusion) =====
const Menu = (() => {
  let stack = [];
  function closeAll() { for (const m of stack) { m.el.remove(); m.onClose && m.onClose(); } stack = []; }
  function closeFrom(level) { while (stack.length > level) { const m = stack.pop(); m.el.remove(); m.onClose && m.onClose(); } }
  function build(items, level) {
    const m = el('<div class="qmenu" tabindex="-1"></div>');
    const hasIcon = items.some(i => i && (i.icon || i.checkable || i.checked !== undefined || i.radio));
    if (hasIcon) m.classList.add('has-icons');
    items.forEach((it, idx) => {
      if (!it) return;
      if (it.sep) { m.appendChild(el(`<div class="qm-sep">${it.label ? `<span>${esc(it.label)}</span>` : ''}</div>`)); return; }
      const row = el(`<div class="qm-item${it.disabled ? ' dis' : ''}${it.sub ? ' sub' : ''}" data-i="${idx}">
        <span class="qm-ic">${it.checked ? (it.radio ? '<i class="qm-radio"></i>' : '<i class="qm-check"></i>') : it.icon ? (/^(data:|file:|olimg:|https?:)/.test(it.icon) ? `<img src="${esc(it.icon)}">` : ico(it.icon)) : ''}</span>
        <span class="qm-t">${esc(it.label)}</span><span class="qm-sc">${esc(it.shortcut || '')}</span>${it.sub ? '<i class="qm-arrow"></i>' : ''}</div>`);
      row.addEventListener('mouseenter', () => {
        $$('.qm-item.on', m).forEach(x => x.classList.remove('on'));
        if (!it.disabled) row.classList.add('on');
        closeFrom(level + 1);
        if (it.sub && !it.disabled) {
          clearTimeout(row._t);
          row._t = setTimeout(() => { const r = row.getBoundingClientRect(); open(typeof it.sub === 'function' ? it.sub() : it.sub, r.right - 1, r.top - 1, { level: level + 1, alt: r.left }); }, 180);
        }
      });
      row.addEventListener('mouseup', e => {
        if (it.disabled || it.sub) return;
        e.stopPropagation();
        closeAll();
        setTimeout(() => it.click && it.click(), 0);
      });
      m.appendChild(row);
    });
    return m;
  }
  function open(items, x, y, opts = {}) {
    const level = opts.level || 0;
    if (!level) closeAll();
    const m = build(items, level);
    m.style.visibility = 'hidden';
    document.body.appendChild(m);
    const w = m.offsetWidth, hgt = m.offsetHeight;
    let left = x, top = y;
    if (left + w > innerWidth) left = opts.alt != null ? opts.alt - w + 1 : innerWidth - w - 1;
    if (top + hgt > innerHeight) top = opts.above != null ? opts.above - hgt : Math.max(0, innerHeight - hgt - 1);
    m.style.left = Math.max(0, left) + 'px'; m.style.top = Math.max(0, top) + 'px'; m.style.visibility = '';
    if (opts.minWidth) m.style.minWidth = opts.minWidth + 'px';
    stack.push({ el: m, onClose: opts.onClose });
    if (opts.current != null) { const r = $(`.qm-item[data-i="${opts.current}"]`, m); r && r.classList.add('on'); }
    m.focus({ preventScroll: true });
    return m;
  }
  document.addEventListener('mousedown', e => { if (stack.length && !e.target.closest('.qmenu')) closeAll(); }, true);
  window.addEventListener('blur', closeAll);
  window.addEventListener('resize', closeAll);
  document.addEventListener('keydown', e => {
    if (!stack.length) return;
    const top = stack[stack.length - 1].el;
    const rows = $$('.qm-item:not(.dis)', top);
    let i = rows.findIndex(r => r.classList.contains('on'));
    if (e.key === 'Escape') { e.preventDefault(); closeFrom(stack.length - 1); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      rows.forEach(r => r.classList.remove('on'));
      i = e.key === 'ArrowDown' ? (i + 1) % rows.length : (i - 1 + rows.length) % rows.length;
      rows[i] && rows[i].classList.add('on');
    } else if (e.key === 'Enter' && i >= 0) { e.preventDefault(); rows[i].dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); }
  }, true);
  // меню под кнопкой (кнопка остаётся нажатой, пока меню открыто)
  function under(btn, items, opts = {}) {
    const r = btn.getBoundingClientRect();
    btn.classList.add('down');
    return open(items, opts.right ? r.right : r.left, r.bottom, { ...opts, above: r.top, alt: r.right, onClose: () => btn.classList.remove('down') });
  }
  return { open, under, closeAll };
})();

// ===== Виджеты =====
// Выпадающий список (QComboBox Fusion): всплывает как меню, текущий пункт поверх поля
function combo(options, value, onChange, { editable = false, placeholder = '', width } = {}) {
  const c = el(`<div class="combo${editable ? ' editable' : ''}" tabindex="${editable ? -1 : 0}">${editable ? `<input class="combo-in" spellcheck="false" placeholder="${esc(placeholder)}">` : '<span class="combo-t"></span>'}<i class="combo-arrow"></i></div>`);
  if (width) c.style.width = width + 'px';
  let opts = options, val = value;
  const label = v => { const o = opts.find(o => (o.value ?? o) === v); return o ? (o.label ?? o) : (v ?? ''); };
  const render = () => { if (editable) $('.combo-in', c).value = val ?? ''; else $('.combo-t', c).textContent = label(val); };
  const pop = () => {
    if (c.classList.contains('disabled')) return;
    const r = c.getBoundingClientRect();
    const cur = opts.findIndex(o => (o.value ?? o) === val);
    const items = opts.map(o => ({ label: o.label ?? o, icon: o.icon, checked: (o.value ?? o) === val, click: () => set(o.value ?? o, true) }));
    const m = Menu.open(items, r.left, r.bottom, { minWidth: r.width, current: cur, onClose: () => c.classList.remove('down') });
    m.classList.add('combo-pop');
    // как в Qt: выбранный пункт открывается прямо над полем
    if (cur >= 0 && !editable) {
      const row = $(`.qm-item[data-i="${cur}"]`, m);
      if (row) { const top = r.top - row.offsetTop - 1; m.style.top = Math.max(0, Math.min(innerHeight - m.offsetHeight, top)) + 'px'; }
    }
    if (m.scrollHeight > m.clientHeight) { const row = $(`.qm-item[data-i="${cur}"]`, m); row && row.scrollIntoView({ block: 'center' }); }
    c.classList.add('down');
  };
  const set = (v, fire) => { val = v; render(); if (fire && onChange) onChange(v); };
  if (editable) {
    $('.combo-arrow', c).addEventListener('mousedown', e => { e.preventDefault(); pop(); });
    $('.combo-in', c).addEventListener('input', e => { val = e.target.value; onChange && onChange(val); });
  } else {
    c.addEventListener('mousedown', e => { if (e.button === 0) { e.preventDefault(); c.focus(); pop(); } });
    c.addEventListener('keydown', e => {
      const i = opts.findIndex(o => (o.value ?? o) === val);
      if (e.key === 'ArrowDown' && i < opts.length - 1) { e.preventDefault(); set(opts[i + 1].value ?? opts[i + 1], true); }
      if (e.key === 'ArrowUp' && i > 0) { e.preventDefault(); set(opts[i - 1].value ?? opts[i - 1], true); }
      if (e.key === ' ' || e.key === 'Enter' || (e.altKey && e.key === 'ArrowDown')) { e.preventDefault(); pop(); }
    });
  }
  render();
  Object.defineProperty(c, 'value', { get: () => val, set: v => set(v, false) });
  c.setOptions = (o, v) => { opts = o; if (v !== undefined) val = v; render(); };
  c.setDisabled = d => c.classList.toggle('disabled', !!d);
  return c;
}

// Поле-счётчик (QSpinBox)
function spin(value, { min = 0, max = 999999, step = 1, suffix = '', width = 90 } = {}, onChange) {
  const s = el(`<div class="spin" style="width:${width}px"><input type="text" inputmode="numeric" spellcheck="false"><span class="spin-b"><b class="up"></b><b class="dn"></b></span></div>`);
  const inp = $('input', s);
  let v = value;
  const show = () => { inp.value = v + suffix; };
  const set = (n, fire = true) => { n = Math.max(min, Math.min(max, Math.round(+n || 0))); if (n !== v) { v = n; if (fire && onChange) onChange(v); } show(); };
  inp.addEventListener('change', () => set(parseInt(inp.value, 10)));
  inp.addEventListener('keydown', e => { if (e.key === 'ArrowUp') { e.preventDefault(); set(v + step); } if (e.key === 'ArrowDown') { e.preventDefault(); set(v - step); } });
  inp.addEventListener('wheel', e => { if (document.activeElement === inp) { e.preventDefault(); set(v + (e.deltaY < 0 ? step : -step)); } }, { passive: false });
  const hold = dir => { set(v + dir * step); let t = setTimeout(function rep() { set(v + dir * step); t = setTimeout(rep, 60); }, 400); const up = () => { clearTimeout(t); removeEventListener('mouseup', up); }; addEventListener('mouseup', up); };
  $('.up', s).addEventListener('mousedown', e => { e.preventDefault(); hold(1); });
  $('.dn', s).addEventListener('mousedown', e => { e.preventDefault(); hold(-1); });
  show();
  Object.defineProperty(s, 'value', { get: () => v, set: n => set(n, false) });
  return s;
}

// Вкладки (QTabWidget)
function tabs(list, onSwitch) {
  const w = el('<div class="qtabs"><div class="qtab-bar"></div><div class="qtab-frame"></div></div>');
  const bar = $('.qtab-bar', w), frame = $('.qtab-frame', w);
  list.forEach((t, i) => {
    const b = el(`<button class="qtab" type="button">${esc(t.label)}</button>`);
    const pane = el('<div class="qtab-pane"></div>');
    if (t.content) pane.appendChild(t.content);
    b.onclick = () => show(i);
    bar.appendChild(b); frame.appendChild(pane);
  });
  function show(i) {
    $$('.qtab', bar).forEach((b, k) => b.classList.toggle('on', k === i));
    $$('.qtab-pane', frame).forEach((p, k) => { p.hidden = k !== i; });
    onSwitch && onSwitch(i);
  }
  show(0);
  w.show = show;
  w.pane = i => $$('.qtab-pane', frame)[i];
  return w;
}

// Разделитель панелей (QSplitter)
function splitter(a, b, { vertical = false, size = 260, min = 120, key } = {}) {
  const w = el(`<div class="qsplit${vertical ? ' v' : ''}"></div>`);
  const h = el('<div class="qsplit-h"></div>');
  let sz = +(key && localStorage['split:' + key]) || size;
  w.append(a, h, b);
  const apply = () => { a.style.flex = `0 0 ${sz}px`; };
  apply();
  h.addEventListener('mousedown', e => {
    e.preventDefault();
    const start = vertical ? e.clientY : e.clientX, s0 = sz;
    const total = vertical ? w.clientHeight : w.clientWidth;
    const mv = ev => { sz = Math.max(min, Math.min(total - min, s0 + (vertical ? ev.clientY : ev.clientX) - start)); apply(); };
    const up = () => { removeEventListener('mousemove', mv); removeEventListener('mouseup', up); if (key) localStorage['split:' + key] = sz; };
    addEventListener('mousemove', mv); addEventListener('mouseup', up);
  });
  return w;
}

// Таблица (QTreeView с заголовком): сортировка, выделение строк, флажки, двойной клик
function treeView({ columns, rows = [], key = r => r.id, multi = true, check = null, onSelect, onActivate, onContext, sortable = true, alternate = true, empty = '' }) {
  const w = el(`<div class="qview qtree${alternate ? ' alt' : ''}" tabindex="0"><table><thead><tr></tr></thead><tbody></tbody></table><div class="qview-empty" hidden></div></div>`);
  const thr = $('thead tr', w), tb = $('tbody', w);
  let data = rows, sel = new Set(), anchor = null, sortCol = -1, sortDir = 1;
  columns.forEach((c, i) => {
    const th = el(`<th style="${c.width ? `width:${c.width}px` : ''}">${esc(c.label || '')}<i class="sort"></i></th>`);
    if (sortable && c.sort !== false) th.onclick = () => { if (sortCol === i) sortDir = -sortDir; else { sortCol = i; sortDir = 1; } render(); };
    thr.appendChild(th);
  });
  function sorted() {
    if (sortCol < 0) return data;
    const c = columns[sortCol]; const f = c.sortKey || c.value || (r => r[c.key]);
    return [...data].sort((a, b) => { const x = f(a), y = f(b); return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x ?? '').localeCompare(String(y ?? ''), 'ru', { numeric: true })) * sortDir; });
  }
  let view = [];
  function render() {
    view = sorted();
    $$('th', thr).forEach((th, i) => th.className = i === sortCol ? (sortDir > 0 ? 'asc' : 'desc') : '');
    tb.textContent = '';
    const frag = document.createDocumentFragment();
    for (const r of view) {
      const k = key(r);
      const tr = document.createElement('tr');
      tr.dataset.k = k;
      if (sel.has(k)) tr.className = 'sel';
      if (r._dim) tr.classList.add('dim');
      columns.forEach((c, ci) => {
        const td = document.createElement('td');
        if (ci === 0 && check) {
          const cb = el(`<input type="checkbox" class="qcb" ${check.get(r) ? 'checked' : ''}>`);
          cb.addEventListener('mousedown', e => e.stopPropagation());
          cb.addEventListener('click', e => { e.stopPropagation(); check.set(r, cb.checked); });
          td.appendChild(cb);
        }
        const html = c.html ? c.html(r) : esc(c.value ? c.value(r) : r[c.key]);
        td.insertAdjacentHTML('beforeend', html);
        if (c.cls) td.className = c.cls;
        tr.appendChild(td);
      });
      frag.appendChild(tr);
    }
    tb.appendChild(frag);
    const em = $('.qview-empty', w); em.hidden = !!view.length || !empty; em.textContent = empty;
  }
  const emit = () => onSelect && onSelect(selected());
  const selected = () => view.filter(r => sel.has(key(r)));
  tb.addEventListener('mousedown', e => {
    const tr = e.target.closest('tr'); if (!tr) return;
    const k = tr.dataset.k;
    if (e.button === 2 && sel.has(k)) return;
    if (multi && e.shiftKey && anchor != null) {
      const ks = view.map(r => String(key(r))); const a = ks.indexOf(String(anchor)), b = ks.indexOf(k);
      sel = new Set(ks.slice(Math.min(a, b), Math.max(a, b) + 1));
    } else if (multi && e.ctrlKey) { sel.has(k) ? sel.delete(k) : sel.add(k); anchor = k; }
    else { sel = new Set([k]); anchor = k; }
    $$('tr', tb).forEach(t => t.classList.toggle('sel', sel.has(t.dataset.k)));
    emit();
  });
  tb.addEventListener('dblclick', e => { const tr = e.target.closest('tr'); if (tr && onActivate) onActivate(view.find(r => String(key(r)) === tr.dataset.k)); });
  w.addEventListener('contextmenu', e => { e.preventDefault(); onContext && onContext(e, selected()); });
  w.addEventListener('keydown', e => {
    if (e.key === 'a' && e.ctrlKey && multi) { e.preventDefault(); sel = new Set(view.map(r => String(key(r)))); render(); emit(); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const ks = view.map(r => String(key(r))); let i = ks.indexOf(String(anchor)); i = Math.max(0, Math.min(ks.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)));
      if (ks[i] != null) { sel = new Set([ks[i]]); anchor = ks[i]; render(); emit(); $(`tr[data-k="${CSS.escape(ks[i])}"]`, tb)?.scrollIntoView({ block: 'nearest' }); }
    }
    if (e.key === 'Enter' && onActivate) { const s = selected(); if (s[0]) onActivate(s[0]); }
  });
  render();
  w.setRows = r => { data = r; const keys = new Set(r.map(x => String(key(x)))); sel = new Set([...sel].filter(k => keys.has(String(k)))); render(); };
  w.selected = selected;
  w.rows = () => view;
  w.select = ks => { sel = new Set(ks.map(String)); anchor = ks[0] ?? null; render(); emit(); };
  w.refresh = render;
  return w;
}

// Список с иконками (QListView): для списка страниц, аккаунтов и т.п.
function listView({ items = [], onSelect, onActivate, onContext, iconSize = 16, cls = '' }) {
  const w = el(`<div class="qview qlist ${cls}" tabindex="0"></div>`);
  let data = items, cur = null;
  function render() {
    w.textContent = '';
    for (const it of data) {
      const row = el(`<div class="ql-item${it.id === cur ? ' sel' : ''}${it.dim ? ' dim' : ''}" data-id="${esc(it.id)}">${it.icon ? (/^(data:|file:|olimg:|https?:)/.test(it.icon) ? `<img class="ql-img" src="${esc(it.icon)}" style="width:${iconSize}px;height:${iconSize}px">` : ico(it.icon)) : ''}<span class="ql-t">${it.html || esc(it.label)}</span></div>`);
      w.appendChild(row);
    }
  }
  w.addEventListener('mousedown', e => { const r = e.target.closest('.ql-item'); if (!r) return; set(r.dataset.id, true); });
  w.addEventListener('dblclick', e => { const r = e.target.closest('.ql-item'); if (r && onActivate) onActivate(data.find(i => String(i.id) === r.dataset.id)); });
  w.addEventListener('contextmenu', e => { e.preventDefault(); const r = e.target.closest('.ql-item'); if (r) set(r.dataset.id, true); onContext && onContext(e, data.find(i => String(i.id) === cur)); });
  w.addEventListener('keydown', e => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const i = data.findIndex(x => String(x.id) === String(cur)), j = Math.max(0, Math.min(data.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)));
    if (data[j]) set(String(data[j].id), true);
  });
  function set(id, fire) {
    cur = id;
    $$('.ql-item', w).forEach(r => r.classList.toggle('sel', r.dataset.id === String(id)));
    if (fire && onSelect) onSelect(data.find(i => String(i.id) === String(id)));
  }
  render();
  w.setItems = (it, keep = true) => { data = it; if (!keep || !data.some(x => String(x.id) === String(cur))) cur = null; render(); };
  w.select = id => set(String(id), true);
  w.current = () => data.find(i => String(i.id) === String(cur)) || null;
  w.setIconSize = n => { iconSize = n; render(); };
  iconSize && w.style.setProperty('--ql-icon', iconSize + 'px');
  return w;
}

// Панель инструментов справа от страницы (WideBar в Prism): кнопки с текстом
function wideBar(actions, { vertical = true } = {}) {
  const bar = el(`<div class="toolbar widebar${vertical ? ' vertical' : ''}"></div>`);
  for (const a of actions) {
    if (!a) continue;
    if (a === '-') { bar.appendChild(el('<div class="tb-sep"></div>')); continue; }
    const b = el(`<button class="tb text-only${a.menu ? ' has-menu' : ''}" type="button" data-tip="${esc(a.tip || '')}">${esc(a.label)}${a.menu ? '<i class="tb-mi"></i>' : ''}</button>`);
    if (a.id) b.dataset.act = a.id;
    b.onclick = () => { if (b.classList.contains('disabled')) return; a.menu ? Menu.under(b, typeof a.menu === 'function' ? a.menu() : a.menu) : a.click && a.click(); };
    bar.appendChild(b);
  }
  bar.enable = (id, on) => { const b = $(`[data-act="${id}"]`, bar); if (b) b.classList.toggle('disabled', !on); };
  bar.show = (id, on) => { const b = $(`[data-act="${id}"]`, bar); if (b) b.hidden = !on; };
  return bar;
}

// Рамка с инфо о выбранном моде/ресурсе (InfoFrame)
function infoFrame() {
  const f = el('<div class="infoframe" hidden><img class="if-icon" alt=""><div class="if-body"><div class="if-name"></div><div class="if-desc"></div></div></div>');
  f.set = info => {
    if (!info) { f.hidden = true; return; }
    f.hidden = false;
    const img = $('.if-icon', f); img.hidden = !info.icon; if (info.icon) img.src = iconSrc(info.icon, info.name);
    $('.if-name', f).innerHTML = info.nameHtml || esc(info.name || '');
    $('.if-desc', f).innerHTML = info.descHtml || esc(info.desc || '');
  };
  return f;
}

// ===== Диалоги (отдельные модальные окна, как QDialog / QMessageBox) =====
const ui = {
  message: (spec) => call('win:dialog', { type: 'message', ...spec }),
  async confirm(title, text, { yes = 'Да', no = 'Нет', icon = 'question' } = {}) {
    return (await call('win:dialog', { type: 'message', title, text, icon, buttons: [{ id: 'yes', label: yes, def: true }, { id: 'no', label: no }] })) === 'yes';
  },
  error: (title, text) => call('win:dialog', { type: 'message', title, text: String(text?.message || text), icon: 'critical', buttons: [{ id: 'ok', label: 'OK', def: true }] }),
  info: (title, text) => call('win:dialog', { type: 'message', title, text, icon: 'information', buttons: [{ id: 'ok', label: 'OK', def: true }] }),
  prompt: (title, label, value = '', opts = {}) => call('win:dialog', { type: 'prompt', title, label, value, ...opts }),
  form: spec => call('win:dialog', { type: 'form', ...spec }),
};
async function safe(fn, title = 'Ошибка') {
  try { return await fn(); } catch (e) { ui.error(title, e.message || String(e)); return undefined; }
}

// Перед запуском: есть ли аккаунт (как в Prism: если нет аккаунта по умолчанию — спросить, под кем играть)
async function ensureAccount(inst) {
  const accs = await call('accounts:list').catch(() => []);
  if (!accs.length) {
    const r = await ui.message({ title: 'Нет аккаунта', icon: 'warning', text: 'Чтобы играть, добавь аккаунт: войди через Ely.by или укажи офлайн-ник.', buttons: [{ id: 'add', label: 'Добавить аккаунт', def: true }, { id: 'no', label: 'Отмена' }] });
    if (r === 'add') call('win:open', 'settings', 'accounts');
    return false;
  }
  if (accs.some(a => a.default) || (inst?.account && accs.some(a => a.id === inst.account))) return true;
  const r = await ui.form({ title: 'Выбор аккаунта', width: 380, fields: [
    { type: 'note', label: 'Выбери аккаунт для игры.' },
    { id: 'acc', label: 'Аккаунт:', type: 'combo', options: accs.map(a => ({ value: a.id, label: `${a.name}${a.type === 'elyby' ? ' (Ely.by)' : ' (офлайн)'}` })), value: accs[0].id },
    { id: 'def', label: 'Сделать аккаунтом по умолчанию', type: 'check', value: true },
  ], ok: 'Играть' });
  if (!r) return false;
  if (r.def) await call('accounts:setDefault', r.acc);
  else await call('inst:update', inst.id, { account: r.acc });
  return true;
}

// ===== Голова скина для меню аккаунтов =====
const Heads = (() => {
  const cache = new Map();
  function faceFromImage(img) {
    const c = document.createElement('canvas'); c.width = c.height = 16;
    const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
    g.drawImage(img, 8, 8, 8, 8, 0, 0, 16, 16);
    g.drawImage(img, 40, 8, 8, 8, 0, 0, 16, 16);
    return c.toDataURL();
  }
  async function forAccount(a) {
    if (!a) return null;
    const k = a.type + ':' + a.name;
    if (cache.has(k)) return cache.get(k);
    let src = null;
    try {
      if (a.type === 'elyby') src = remoteImg(`https://skinsystem.ely.by/skins/${encodeURIComponent(a.name)}.png`);
      else { const s = await call('skin:get'); src = s?.dataUrl || s?.url || null; }
    } catch {}
    const p = new Promise(res => {
      if (!src) return res(null);
      const img = new Image(); img.crossOrigin = 'anonymous';
      img.onload = () => { try { res(faceFromImage(img)); } catch { res(null); } };
      img.onerror = () => res(null);
      img.src = src;
    });
    cache.set(k, p);
    return p;
  }
  return { forAccount, clear: () => cache.clear() };
})();

// ===== Запуск по маршруту =====
const Routes = {};
async function boot() {
  try { S.settings = await call('settings:get'); } catch { S.settings = {}; }
  applyTheme();
  api.on('settings:changed', s => { S.settings = s; applyTheme(); document.dispatchEvent(new CustomEvent('settings', { detail: s })); });
  const [kind, ...args] = decodeURIComponent(location.hash.slice(1) || 'main').split('/');
  document.body.dataset.win = kind;
  const fn = Routes[kind] || Routes.main;
  await fn(...args);
  api.on('win:route', route => { const [k, ...a] = String(route).split('/'); if (Routes[k]?.reroute) Routes[k].reroute(...a); });
}
document.addEventListener('contextmenu', e => { if (!e.target.closest('input,textarea,[contenteditable]')) e.preventDefault(); });
document.addEventListener('DOMContentLoaded', boot);
