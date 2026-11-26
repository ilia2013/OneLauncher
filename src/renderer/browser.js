/* Список проектов: поиск, список, описание, версия */
(() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtNum = n => n >= 1e6 ? (n / 1e6).toFixed(1).replace('.0', '') + ' млн' : n >= 1e3 ? (n / 1e3).toFixed(1).replace('.0', '') + ' тыс' : String(n ?? 0);

  // markdown → html (упрощённо)
  function inline(s) {
    return s
      .replace(/`([^`]+)`/g, (_, c) => `<code>${c}</code>`)
      .replace(/!\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g, '<img alt="$1" src="$2">')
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

  /**
   * opts: { provider: 'modrinth'|'curseforge', type, classId, title, logo, note, sorts,
   *         filter(): {gameVersion, loader}, bottomExtra: Element, actionLabel, onAction(sel), onSelect(sel) }
   */
  window.createBrowser = opts => {
    const root = document.createElement('div');
    root.className = 'page';
    const sorts = opts.provider === 'modrinth'
      ? [['relevance', 'По релевантности'], ['downloads', 'По скачиваниям'], ['follows', 'По подпискам'], ['newest', 'Новые'], ['updated', 'Недавно обновлённые']]
      : [[2, 'По популярности'], [6, 'По скачиваниям'], [3, 'Недавно обновлённые'], [4, 'По названию']];
    root.innerHTML = `
      ${opts.title ? `<div class="page-title">${esc(opts.title)}${opts.logo ? `<img class="src-logo" src="${opts.logo}">` : ''}</div>` : ''}
      ${opts.note ? `<div class="page-note">${opts.note}</div>` : ''}
      <div class="search-row"><input class="search" placeholder="Поиск и фильтр…" /><button class="btn" data-go>Поиск</button></div>
      <div class="split"><div class="plist"></div><div class="desc"><div class="hint">Выбери проект слева, чтобы увидеть описание.</div></div></div>
      <div class="bottom-row">
        <select data-sort>${sorts.map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select>
        <span class="extra" style="display:flex;gap:10px;align-items:center"></span>
        <span class="grow"></span>
        <label class="lbl"><span>Выбранная версия:</span><select data-ver disabled><option></option></select></label>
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
        if (reset && st.items[0]) select(st.items[0], list.querySelector('.pitem'));
      } catch (e) {
        if (req !== st.reqId) return;
        if (e.message === 'NO_KEY') { list.innerHTML = ''; desc.innerHTML = opts.noKeyHtml || '<b>Нужен ключ CurseForge API</b>'; opts.onNoKey && opts.onNoKey(desc); return; }
        list.innerHTML = `<div class="empty"><b>Нет связи</b>${esc(e.message)}</div>`;
      }
    }

    function itemEl(h) {
      const d = document.createElement('div');
      d.className = 'pitem';
      d.innerHTML = `<img src="${esc(iconSrc(h.icon_url, h.title))}" alt="" loading="lazy" decoding="async"><div><div class="t">${esc(h.title)}</div><div class="d">${esc(h.description)}</div></div>`;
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
      desc.innerHTML = `<div class="hint">Загрузка описания…</div>`;
      opts.onSelect && opts.onSelect(selection());
      const myId = h.id;
      try {
        if (opts.provider === 'modrinth') {
          const f = opts.filter ? opts.filter() : {};
          const [p, vs] = await Promise.all([api.call('mr:project', h.id), api.call('mr:versions', h.id, opts.type === 'modpack' ? {} : f)]);
          if (st.sel?.id !== myId) return;
          const links = [['Баги', p.issues_url], ['Вики', p.wiki_url], ['Исходный код', p.source_url], ['Discord', p.discord_url], ...(p.donation_urls || []).map(d => ['Поддержать', d.url])].filter(x => x[1]);
          desc.innerHTML = `
            <div><a href="https://modrinth.com/${esc(p.project_type)}/${esc(p.slug)}"><b>${esc(p.title)}</b></a><br>от <span>${esc(h.author || '')}</span> · ↓ ${fmtNum(p.downloads)} · ♥ ${fmtNum(p.followers)}</div>
            ${links.length ? `<p>Ссылки:<br>${links.map(([n, u]) => `– ${n}: <a href="${esc(u)}">${esc(u)}</a>`).join('<br>')}</p>` : ''}
            ${(p.gallery || []).length ? `<div class="gallery">${p.gallery.slice(0, 4).map(g => `<img src="${esc(remoteImg(g.url))}" alt="">`).join('')}</div>` : ''}
            <hr>${renderDescription(p.body || p.description)}`;
          st.versions = vs.map(v => ({ id: v.id, label: `${v.version_number}${v.version_type !== 'release' ? ' (' + v.version_type + ')' : ''} · MC ${v.game_versions.slice(-2).join(', ')} · ${v.loaders.join('/')}` }));
        } else {
          const html = await api.call('cf:desc', h.id).catch(() => esc(h.description));
          if (st.sel?.id !== myId) return;
          desc.innerHTML = `<div><a href="${esc(h.url || '')}"><b>${esc(h.title)}</b></a><br>от ${esc(h.author || '?')} · ↓ ${fmtNum(h.downloads)}</div>
            ${(h.screenshots || []).length ? `<div class="gallery">${h.screenshots.map(u => `<img src="${esc(remoteImg(u))}">`).join('')}</div>` : ''}<hr>${renderDescription(html, true)}`;
          st.versions = (h.files || []).map(f => ({ id: f.id, label: `${f.name}${f.downloadUrl ? '' : ' (только с сайта)'} · ${(f.gameVersions || []).filter(v => /^\d/.test(v)).slice(0, 2).join(', ')}`, file: f }));
        }
        verSel.innerHTML = st.versions.length ? st.versions.map(v => `<option value="${esc(v.id)}">${esc(v.label)}</option>`).join('') : '<option value="">Нет подходящих версий</option>';
        verSel.disabled = !st.versions.length;
        if (actBtn) actBtn.disabled = !st.versions.length;
        opts.onSelect && opts.onSelect(selection());
      } catch (e) {
        if (st.sel?.id !== myId) return;
        desc.innerHTML = `<b>Ошибка</b><br>${esc(e.message)}`;
        verSel.innerHTML = '<option></option>';
      }
    }

    const selection = () => st.sel && { item: st.sel, versionId: verSel.value || null, version: st.versions.find(v => String(v.id) === verSel.value) || null };

    desc.addEventListener('click', e => { const a = e.target.closest('a'); if (a) { e.preventDefault(); if (a.href.startsWith('https://')) api.call('open:url', a.href); } });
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
