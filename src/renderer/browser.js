/* Список проектов: поиск, список, описание, версия */
(() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtNum = n => n >= 1e6 ? (n / 1e6).toFixed(1).replace('.0', '') + ' млн' : n >= 1e3 ? (n / 1e3).toFixed(1).replace('.0', '') + ' тыс' : String(n ?? 0);

  // markdown → html (упрощённо)
  function inline(s) {
    return s
      .replace(/`([^`]+)`/g, (_, c) => `<code>${c}</code>`)
      .replace(/!\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g, '<img decoding="async" alt="$1" src="$2">')
      .replace(/\[([^\]]+)\]\(([^)\s]+)[^)]*\)/g, '<a href="$2">$1</a>')
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/__([^_]+)__/g, '<b>$1</b>')
      .replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1<i>$2</i>')
      .replace(/(^|[\s(])(https:\/\/[^\s<)]+)/g, '$1<a href="$2">$2</a>');
  }
  function md(src) {
    const out = []; let list = null, para = [];
    const flush = () => { if (para.length) { out.push('<p>' + inline(para.join(' ')) + '</p>'); para = []; } if (list) { out.push(`</${list}>`); list = null; } };
    for (const raw of String(src || '').replace(/\r/g, '').split('\n')) {
      const line = raw.trimEnd();
      let m;
      if (!line.trim()) { flush(); continue; }
      if ((m = line.match(/^(#{1,6})\s+(.*)/))) { flush(); out.push(`<h${Math.min(3, m[1].length)}>${inline(m[2])}</h${Math.min(3, m[1].length)}>`); continue; }
      if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { flush(); out.push('<hr>'); continue; }
      if ((m = line.match(/^\s*([-*+]|\d+\.)\s+(.*)/))) {
        if (para.length) { out.push('<p>' + inline(para.join(' ')) + '</p>'); para = []; }
        const t = /\d/.test(m[1]) ? 'ol' : 'ul';
        if (list !== t) { if (list) out.push(`</${list}>`); out.push(`<${t}>`); list = t; }
        out.push(`<li>${inline(m[2])}</li>`); continue;
      }
      if (/^\s*</.test(line)) { flush(); out.push(line); continue; }
      if (list) { out.push(`</${list}>`); list = null; }
      para.push(line.replace(/^>\s?/, ''));
    }
    flush();
    return out.join('\n');
  }
  // безопасная чистка html
  const OK_TAGS = new Set('P H1 H2 H3 H4 H5 H6 A IMG UL OL LI B STRONG I EM U CODE PRE BR HR BLOCKQUOTE CENTER DIV SPAN TABLE THEAD TBODY TR TD TH SMALL SUP SUB DETAILS SUMMARY FONT'.split(' '));
  function sanitize(html) {
    const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
    const walk = node => {
      for (const ch of [...node.children]) {
        if (!OK_TAGS.has(ch.tagName)) { if (/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|FORM|INPUT|BUTTON|VIDEO|AUDIO)$/.test(ch.tagName)) ch.remove(); else { walk(ch); ch.replaceWith(...ch.childNodes); } continue; }
        for (const a of [...ch.attributes]) {
          const n = a.name.toLowerCase();
          if (n === 'href' && /^https:\/\//.test(a.value)) continue;
          if (n === 'src' && /^https:\/\//.test(a.value)) { a.value = remoteImg(a.value); continue; }
          if (n === 'alt' || n === 'title') continue;
          ch.removeAttribute(a.name);
        }
        if (ch.tagName === 'IMG') ch.setAttribute('loading', 'lazy');
        walk(ch);
      }
    };
    walk(doc.body.firstChild);
    return doc.body.firstChild.innerHTML;
  }
  window.renderDescription = (text, isHtml) => sanitize(isHtml ? text : md(text));

  const LOADER_TAGS = { fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge', iris: 'Iris', optifine: 'OptiFine', canvas: 'Canvas' };
  window.LOADER_TAGS = LOADER_TAGS;
  const timeAgo = iso => {
    const d = (Date.now() - new Date(iso)) / 86400000;
    if (d < 1) return 'сегодня';
    if (d < 30) return `${Math.floor(d)} дн. назад`;
    if (d < 365) return `${Math.floor(d / 30)} мес. назад`;
    return `${Math.floor(d / 365)} г. назад`;
  };
  window.timeAgo = timeAgo;
  const hexColor = c => typeof c === 'number' ? '#' + c.toString(16).padStart(6, '0') : '#2a3947';
  const fmtDate = iso => new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });

  window.lightbox = lightbox;
  function lightbox(urls, start) {
    let i = start;
    const o = document.createElement('div');
    o.className = 'lightbox';
    const draw = () => { o.innerHTML = `<img decoding="async" src="${esc(remoteImg(urls[i]))}"><button class="lb-x">✕</button>${urls.length > 1 ? '<button class="lb-p">‹</button><button class="lb-n">›</button>' : ''}<div class="lb-c">${i + 1} / ${urls.length}</div>`; };
    draw();
    o.onclick = e => {
      if (e.target.classList.contains('lb-p')) { i = (i - 1 + urls.length) % urls.length; draw(); }
      else if (e.target.classList.contains('lb-n')) { i = (i + 1) % urls.length; draw(); }
      else if (e.target.tagName !== 'IMG') { o.remove(); document.removeEventListener('keydown', key); }
    };
    const key = e => { if (e.key === 'Escape') o.click(); if (e.key === 'ArrowRight') { i = (i + 1) % urls.length; draw(); } if (e.key === 'ArrowLeft') { i = (i - 1 + urls.length) % urls.length; draw(); } };
    document.addEventListener('keydown', key);
    document.body.appendChild(o);
  }

  /**
   * Рисует карточку проекта (шапка с баннером, вкладки «Описание / Галерея / Версии»).
   * Возвращает список версий для выбора.
   */
  window.renderProjectDetails = async (box, h, { provider = 'modrinth', filter = {}, isCurrent = () => true } = {}) => {
    box.innerHTML = '<div class="pd-skel"><div></div><div></div><div></div></div>';
    let p, versions = [], gallery = [], body = '', isHtml = false, url = '', stats = [], chips = [], verRows = [];
    if (provider === 'modrinth') {
      const [proj, vs] = await Promise.all([api.call('mr:project', h.id), api.call('mr:versions', h.id, filter)]);
      p = proj;
      if (!isCurrent()) return [];
      gallery = (p.gallery || []).sort((a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0)).map(g => g.url);
      body = p.body || p.description;
      url = `https://modrinth.com/${p.project_type}/${p.slug}`;
      stats = [['download', fmtNum(p.downloads), 'скачиваний'], ['heart', fmtNum(p.followers), 'подписчиков'], ['refresh', fmtDate(p.updated), 'обновлён']];
      chips = [...(p.loaders || []).filter(l => LOADER_TAGS[l]).map(l => `<em class="lt ${l}">${LOADER_TAGS[l]}</em>`), ...(p.categories || []).filter(c => !LOADER_TAGS[c]).slice(0, 4).map(c => `<em>${esc(c)}</em>`)];
      const links = [['Сайт', url], ['Баги', p.issues_url], ['Вики', p.wiki_url], ['Исходники', p.source_url], ['Discord', p.discord_url]].filter(x => x[1]);
      chips.push(...links.map(([n, u]) => `<a class="pd-link" href="${esc(u)}">${n}</a>`));
      // сначала релизы, альфы и беты ниже; группируем по версии Minecraft
      const TYPE = { alpha: 'альфа', beta: 'бета' };
      const LN = { fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge' };
      versions = vs.map(v => ({ id: v.id, type: v.version_type, mc: v.game_versions[v.game_versions.length - 1] || '', label: `${v.version_number}${TYPE[v.version_type] ? ' · ' + TYPE[v.version_type] : ''} · ${v.loaders.map(l => LN[l] || l).join(', ')}`, date: v.date_published }));
      versions.sort((a, b) => (a.type === 'release' ? 0 : 1) - (b.type === 'release' ? 0 : 1) || String(b.date).localeCompare(String(a.date)));
      verRows = vs.slice(0, 60).map(v => `<tr><td><b>${esc(v.version_number)}</b>${v.version_type !== 'release' ? ` <em class="vt ${v.version_type}">${v.version_type}</em>` : ''}</td><td>${esc(v.game_versions.slice(-3).join(', '))}</td><td>${esc(v.loaders.join(', '))}</td><td><small>${fmtDate(v.date_published)}</small></td><td><small>${fmtNum(v.downloads)}</small></td></tr>`);
    } else {
      body = await api.call('cf:desc', h.id).catch(() => esc(h.description));
      if (!isCurrent()) return [];
      isHtml = true; p = { title: h.title, description: h.description, color: null };
      gallery = h.screenshots || []; url = h.url || '';
      stats = [['download', fmtNum(h.downloads), 'скачиваний']];
      if (url) chips.push(`<a class="pd-link" href="${esc(url)}">CurseForge</a>`);
      versions = (h.files || []).map(f => ({ id: f.id, label: `${f.name}${f.downloadUrl ? '' : ' (только с сайта)'} · ${(f.gameVersions || []).filter(v => /^\d/.test(v)).slice(0, 2).join(', ')}`, file: f }));
      verRows = (h.files || []).map(f => `<tr><td><b>${esc(f.name)}</b></td><td>${esc((f.gameVersions || []).filter(v => /^\d/.test(v)).join(', '))}</td><td>${esc((f.gameVersions || []).filter(v => !/^\d/.test(v)).join(', '))}</td><td></td><td>${f.downloadUrl ? '' : '<small>только с сайта</small>'}</td></tr>`);
    }
    const banner = gallery[0];
    const accent = hexColor(p.color);
    box.innerHTML = `
      <div class="pd-hero" style="--acc:${accent}">
        ${banner ? `<img decoding="async" class="pd-banner" src="${esc(remoteImg(banner))}" alt="">` : ''}
        <div class="pd-fade"></div>
        <div class="pd-head">
          <img decoding="async" class="pd-icon" src="${esc(iconSrc(h.icon_url || p.icon_url, h.title))}" alt="">
          <div class="pd-ttl"><h2>${esc(p.title || h.title)}</h2><div class="pd-by">${h.author ? 'от ' + esc(h.author) : ''}</div></div>
        </div>
      </div>
      <div class="pd-sum">${esc(p.description || h.description || '')}</div>
      <div class="pd-stats">${stats.map(([ic, v, l]) => `<div><i class="ic ic-${ic}"></i><b>${v}</b><span>${l}</span></div>`).join('')}</div>
      <div class="pd-chips">${chips.join('')}</div>
      <div class="pd-tabs"><button data-t="d" class="on">Описание</button>${gallery.length ? `<button data-t="g">Галерея <small>${gallery.length}</small></button>` : ''}<button data-t="v">Версии <small>${verRows.length}</small></button></div>
      <div class="pd-pane" data-p="d">${renderDescription(body, isHtml)}</div>
      <div class="pd-pane" data-p="g" hidden><div class="pd-gal">${gallery.map((u, i) => `<img data-i="${i}" src="${esc(remoteImg(u))}" loading="lazy" alt="">`).join('')}</div></div>
      <div class="pd-pane" data-p="v" hidden><table class="qt"><thead><tr><th>Версия</th><th>Minecraft</th><th>Загрузчик</th><th>Дата</th><th></th></tr></thead><tbody>${verRows.join('') || '<tr><td colspan="5"><small>Нет версий</small></td></tr>'}</tbody></table></div>`;
    const icon = box.querySelector('.pd-icon'); icon.onerror = () => { icon.onerror = null; icon.src = monogram(h.title); };
    box.querySelectorAll('.pd-tabs button').forEach(b => b.onclick = () => {
      box.querySelectorAll('.pd-tabs button').forEach(x => x.classList.toggle('on', x === b));
      box.querySelectorAll('.pd-pane').forEach(x => { x.hidden = x.dataset.p !== b.dataset.t; });
    });
    box.querySelectorAll('.pd-gal img').forEach(img => {
      img.onclick = () => lightbox(gallery, +img.dataset.i);
      // одна повторная попытка, потом прячем битую картинку
      img.onerror = () => { if (!img.dataset.retry) { img.dataset.retry = 1; setTimeout(() => { img.src = img.src + (img.src.includes('&r=') ? '' : '&r=1'); }, 800); } else img.classList.add('broken'); };
    });
    const bimg = box.querySelector('.pd-banner'); if (bimg) bimg.onclick = () => lightbox(gallery, 0);
    box.scrollTop = 0;
    return versions;
  };
  // ссылки внутри карточки открываются в браузере системы
  document.addEventListener('click', e => {
    const a = e.target.closest('.desc a, .pd-host a');
    if (!a) return;
    e.preventDefault();
    if (a.href.startsWith('https://')) api.call('open:url', a.href);
  });

  /**
   * opts: { provider: 'modrinth'|'curseforge', type, classId, title, logo, note, sorts,
   *         filter(): {gameVersion, loader}, bottomExtra: Element, actionLabel, onAction(sel), onSelect(sel) }
   */
  window.createBrowser = opts => {
    const root = document.createElement('div');
    root.className = 'page';
    const sorts = opts.provider === 'modrinth'
      ? [['downloads', 'По скачиваниям'], ['follows', 'По подпискам'], ['newest', 'Новые'], ['updated', 'Недавно обновлённые']]
      : [[2, 'По популярности'], [6, 'По скачиваниям'], [3, 'Недавно обновлённые'], [4, 'По названию']];
    root.innerHTML = `
      ${opts.title ? `<div class="page-title">${esc(opts.title)}${opts.logo ? `<img decoding="async" class="src-logo" src="${opts.logo}">` : ''}</div>` : ''}
      ${opts.note ? `<div class="page-note">${opts.note}</div>` : ''}
      <div class="search-row"><input class="search" placeholder="Поиск и фильтр…" /><button class="btn" data-go>Поиск</button></div>
      <div class="split"><div class="plist"></div><div class="desc"><div class="empty">Выбери проект слева</div></div></div>
      <div class="bottom-row">
        <select data-sort>${sorts.map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select>
        <span class="extra" style="display:flex;gap:10px;align-items:center"></span>
        <span class="grow"></span>
        <label class="lbl"><span>Версия</span><select data-ver disabled><option></option></select></label>
        ${opts.actionLabel ? `<button class="btn accent" data-act disabled><i class="ic ic-download"></i>${esc(opts.actionLabel)}</button>` : ''}
      </div>`;
    const $ = s => root.querySelector(s);
    const list = $('.plist'), desc = $('.desc'), verSel = $('[data-ver]'), actBtn = $('[data-act]');
    if (opts.bottomExtra) $('.extra').appendChild(opts.bottomExtra);
    const st = { offset: 0, total: 0, items: [], sel: null, versions: [], reqId: 0 };

    async function run(reset = true) {
      const req = ++st.reqId;
      if (reset) { st.offset = 0; st.items = []; list.innerHTML = '<div class="empty">Загрузка…</div>'; }
      const q = $('.search').value.trim();
      const f = opts.filter ? opts.filter() : {};
      try {
        let hits, total;
        if (opts.provider === 'modrinth') {
          const r = await api.call('mr:search', { query: q, type: opts.type, sort: $('[data-sort]').value, offset: st.offset, limit: 25, gameVersion: f.gameVersion, loader: f.loader });
          hits = r.hits.map(h => ({ id: h.project_id, title: h.title, description: h.description, icon_url: h.icon_url, author: h.author, downloads: h.downloads, follows: h.follows, slug: h.slug, project_type: h.project_type, raw: h }));
          total = r.total_hits;
        } else {
          hits = await api.call('cf:search', { classId: opts.classId, query: q, gameVersion: f.gameVersion || '', sort: +$('[data-sort]').value });
          hits = hits.map(h => ({ ...h, raw: h }));
          total = hits.length;
        }
        if (req !== st.reqId) return;
        if (reset) list.innerHTML = '';
        list.querySelector('.more')?.remove();
        st.items.push(...hits); st.offset += hits.length; st.total = total;
        if (!st.items.length) list.innerHTML = `<div class="empty"><b>Ничего не найдено</b>${f.gameVersion ? 'Попробуй снять фильтр совместимости.' : ''}</div>`;
        for (const h of hits) list.appendChild(itemEl(h));
        if (opts.provider === 'modrinth' && st.offset < total) {
          const more = document.createElement('div'); more.className = 'pitem more'; more.textContent = 'Загрузить ещё';
          more.onclick = () => run(false); list.appendChild(more);
        }
        if (reset && !st.sel) desc.innerHTML = `<div class="empty pick-hint"><b>Выбери ${opts.type === 'modpack' ? 'модпак' : 'проект'} в списке</b>Тут появится описание, галерея и версии.</div>`;
      } catch (e) {
        if (req !== st.reqId) return;
        if (e.message === 'NO_KEY') { list.innerHTML = ''; desc.innerHTML = '<div class="pd-pane">' + (opts.noKeyHtml || '<b>Нужен ключ CurseForge API</b>') + '</div>'; opts.onNoKey && opts.onNoKey(desc); return; }
        list.innerHTML = `<div class="empty"><b>Нет связи</b>${esc(e.message)}</div>`;
      }
    }

    function itemEl(h) {
      const d = document.createElement('div');
      d.className = 'pitem';
      const r = h.raw || {};
      const loaders = (r.display_categories || r.categories || []).filter(c => LOADER_TAGS[c]).slice(0, 3);
      const upd = r.date_modified ? timeAgo(r.date_modified) : '';
      d.innerHTML = `<img src="${esc(iconSrc(h.icon_url, h.title))}" alt="" loading="lazy" decoding="async">
        <div><div class="t">${esc(h.title)}</div><div class="d">${esc(h.description)}</div>
        <div class="pm"><span title="Скачиваний"><i class="ic ic-download"></i>${fmtNum(h.downloads)}</span>${h.follows != null ? `<span title="Подписчиков"><i class="ic ic-heart"></i>${fmtNum(h.follows)}</span>` : ''}${upd ? `<span>${upd}</span>` : ''}${loaders.map(l => `<em class="lt ${l}">${LOADER_TAGS[l]}</em>`).join('')}</div></div>`;
      const img = d.querySelector('img'); img.onerror = () => { img.onerror = null; img.src = monogram(h.title); };
      d.onclick = () => select(h, d);
      return d;
    }

    async function select(h, node) {
      list.querySelectorAll('.pitem.sel').forEach(x => x.classList.remove('sel'));
      node && node.classList.add('sel');
      st.sel = h; st.versions = [];
      verSel.disabled = true; verSel.innerHTML = '<option>Загрузка…</option>';
      if (actBtn) actBtn.disabled = true;
      opts.onSelect && opts.onSelect(selection());
      const myId = h.id;
      try {
        const f = opts.filter ? opts.filter() : {};
        const vs = await renderProjectDetails(desc, h, { provider: opts.provider, filter: opts.type === 'modpack' ? {} : f, isCurrent: () => st.sel?.id === myId });
        if (st.sel?.id !== myId) return;
        st.versions = vs;
        if (vs.length && vs[0].mc !== undefined) {
          const groups = new Map();
          for (const v of vs) { if (!groups.has(v.mc)) groups.set(v.mc, []); groups.get(v.mc).push(v); }
          verSel.innerHTML = [...groups].map(([mc, arr]) => `<optgroup label="Minecraft ${esc(mc)}">${arr.map(v => `<option value="${esc(v.id)}">${esc(v.label)}</option>`).join('')}</optgroup>`).join('');
          verSel.value = vs[0].id;
        } else verSel.innerHTML = vs.length ? vs.map(v => `<option value="${esc(v.id)}">${esc(v.label)}</option>`).join('') : '<option value="">Нет подходящих версий</option>';
        verSel.disabled = !vs.length;
        if (actBtn) actBtn.disabled = !vs.length;
        opts.onSelect && opts.onSelect(selection());
      } catch (e) {
        if (st.sel?.id !== myId) return;
        desc.innerHTML = `<div class="empty"><b>Ошибка</b>${esc(e.message)}</div>`;
        verSel.innerHTML = '<option></option>';
      }
    }

    const selection = () => st.sel && { item: st.sel, versionId: verSel.value || null, version: st.versions.find(v => String(v.id) === verSel.value) || null };

    const debounced = (() => { let t; return () => { clearTimeout(t); t = setTimeout(() => run(true), 400); }; })();
    $('.search').addEventListener('input', debounced);
    $('.search').addEventListener('keydown', e => { if (e.key === 'Enter') run(true); });
    $('[data-go]').onclick = () => run(true);
    $('[data-sort]').onchange = () => run(true);
    verSel.onchange = () => opts.onSelect && opts.onSelect(selection());
    if (actBtn) actBtn.onclick = async () => {
      const sel = selection(); if (!sel || !sel.versionId) return;
      const old = actBtn.innerHTML; actBtn.disabled = true; actBtn.textContent = 'Установка…';
      try { await opts.onAction(sel); actBtn.innerHTML = '<i class="ic ic-check"></i>Готово'; setTimeout(() => { actBtn.innerHTML = old; actBtn.disabled = false; }, 1800); }
      catch { actBtn.innerHTML = old; actBtn.disabled = false; }
    };

    return { el: root, run, selection, setQuery: q => { $('.search').value = q; } };
  };
})();
