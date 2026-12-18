// Иконки сборок по умолчанию (градиент с буквами) и картинки из сети через кэш лаунчера
(() => {
  // иконка по умолчанию: градиент и инициалы
  const hash = str => { let h = 0; for (const c of String(str)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
  const cache = {};
  window.monogram = (name, square = true) => {
    const key = name + square;
    if (cache[key]) return cache[key];
    const words = String(name || '?').replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/);
    const ini = ((words[0] || '?')[0] + (words[1] ? words[1][0] : (words[0] || '')[1] || '')).toUpperCase();
    const h1 = hash(name) % 360, h2 = (h1 + 40) % 360;
    const shape = square ? '<rect width="64" height="64" rx="14" fill="url(#g)"/>' : '<circle cx="32" cy="32" r="32" fill="url(#g)"/>';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${h1},55%,58%)"/><stop offset="1" stop-color="hsl(${h2},60%,38%)"/></linearGradient></defs>${shape}<text x="32" y="41" font-family="Inter,Segoe UI,sans-serif" font-size="24" font-weight="600" fill="#fff" text-anchor="middle">${ini.replace(/[<&]/g, '')}</text></svg>`;
    return (cache[key] = 'data:image/svg+xml;utf8,' + encodeURIComponent(svg));
  };
  // Удалённые картинки идут через olimg:// (загрузка и кэш в лаунчере)
  window.remoteImg = url => /^https:\/\//.test(url || '') ? 'olimg://img/?u=' + encodeURIComponent(url) : url;
  window.iconSrc = (icon, name) => {
    if (!icon) return monogram(name || '?');
    if (/^https:\/\//.test(icon)) return remoteImg(icon);
    if (/^(file:|data:|olimg:)/.test(icon)) return icon;
    return monogram(name || '?');
  };
})();
