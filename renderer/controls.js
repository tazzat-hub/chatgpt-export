// Viewer controls for chat.html: image viewer (lightbox), floating panel with search, filters,
// theme, expand/collapse, jump, outline, and keyboard shortcuts.
// The UI runtime patches its own DOM, so this file never inserts nodes into rendered messages:
// search uses the CSS Custom Highlight API, filters use classes on <body> and data-cx-* attributes
// that chat.js sets while rendering (data-cx-cat = user | text | code | media | ui | work).
// All styles: the "cx-" block at the end of viewer.css.
(function () {
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const btn = (cls, text, label) => { const b = el('button', cls, text); b.type = 'button'; if (label) { b.setAttribute('aria-label', label); b.title = label; } return b; };
  const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* file:// without storage */ } } };
  const visible = (e) => (e.checkVisibility ? e.checkVisibility() : !!e.getClientRects().length);
  // Stroke icons (24px grid, currentColor), drawn once per use.
  const ICONS = {
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    up: '<path d="m18 15-6-6-6 6"/>', down: '<path d="m6 9 6 6 6-6"/>',
    left: '<path d="m15 18-6-6 6-6"/>', right: '<path d="m9 18 6-6-6-6"/>',
    close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  };
  const icon = (name) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('class', 'cx-icon'); s.innerHTML = ICONS[name]; return s; };
  const iconBtn = (cls, name, label) => { const b = btn(cls, null, label); b.append(icon(name)); return b; };
  const kbd = (k) => el('kbd', 'cx-kbd', k);
  const typing = (t) => t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

  const CATS = [
    ['user', 'Your messages'],
    ['text', 'ChatGPT text'],
    ['code', 'Code & diagrams'],
    ['media', 'Images & files'],
    ['ui', 'Interactive UI & charts'],
    ['work', 'Thinking & tool calls'],
  ];

  let root = null, list = null;

  // ---------------- theme ----------------
  // System preference by default; Auto / Light / Dark is remembered (same key as before).
  const THEMES = [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']];
  let themeMode = store.get('chat-export-theme') || 'auto';
  function applyTheme() {
    if (themeMode === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.dataset.theme = themeMode;
    const scheme = themeMode === 'auto' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : themeMode;
    document.querySelectorAll('iframe.d-app').forEach((f) => f.contentWindow?.postMessage({ type: 'dil-theme', scheme }, '*'));
    const changed = window.DIL_THEME && window.DIL_THEME !== scheme;
    window.DIL_THEME = scheme;
    if (changed) window.dilRedrawMermaid?.();
    document.querySelectorAll('.cx-theme button').forEach((b) => { const on = b.dataset.mode === themeMode; b.setAttribute('aria-checked', String(on)); b.classList.toggle('cx-on', on); });
  }
  function themeControl() {
    const g = el('div', 'cx-seg cx-theme'); g.setAttribute('role', 'radiogroup'); g.setAttribute('aria-label', 'Theme');
    for (const [mode, label] of THEMES) {
      const b = btn('cx-seg-btn', label); b.dataset.mode = mode; b.setAttribute('role', 'radio');
      b.onclick = () => { themeMode = mode; store.set('chat-export-theme', mode); applyTheme(); };
      g.append(b);
    }
    return g;
  }

  // ---------------- lightbox ----------------
  // Images that open in the viewer. Model-drawn image frames with their own click (a link) keep it;
  // images in app iframes are in another document and never reach this code.
  const IMG_SEL = '.att-img, .gen-img img, img.d-img, .work-tool img';
  const ownClick = (img) => { for (let e = img; e && e !== root; e = e.parentElement) { if (e.onclick || e.tagName === 'A' || e.tagName === 'BUTTON') return true; } return false; };
  const broken = (img) => img.complete && img.naturalWidth === 0 && !!img.getAttribute('src');
  const eligible = (img) => img.matches?.(IMG_SEL) && root.contains(img) && !ownClick(img) && !broken(img);
  let lb = null, lbItems = [], lbIndex = 0, lbReturn = null;
  function buildLightbox() {
    lb = el('div', 'cx-lightbox'); lb.hidden = true;
    lb.setAttribute('role', 'dialog'); lb.setAttribute('aria-modal', 'true'); lb.setAttribute('aria-label', 'Image viewer');
    const fig = el('figure', 'cx-lb-figure');
    const img = el('img', 'cx-lb-img'); img.alt = '';
    const cap = el('figcaption', 'cx-lb-caption');
    fig.append(img);
    const bar = el('div', 'cx-lb-bar');
    const count = el('span', 'cx-lb-count'); count.setAttribute('aria-live', 'polite');
    const open = el('a', 'cx-lb-open'); open.target = '_blank'; open.rel = 'noopener';
    open.append(el('span', null, 'Open original'), icon('external'));
    const meta = el('div', 'cx-lb-meta'); meta.append(count, open);
    bar.append(cap, meta);
    const close = iconBtn('cx-lb-close', 'close', 'Close image viewer (Esc)');
    const prev = iconBtn('cx-lb-prev', 'left', 'Previous image');
    const next = iconBtn('cx-lb-next', 'right', 'Next image');
    close.onclick = closeLightbox;
    prev.onclick = () => stepLightbox(-1);
    next.onclick = () => stepLightbox(1);
    lb.onclick = (e) => { if (e.target === lb || e.target === fig) closeLightbox(); };
    lb.append(fig, bar, prev, next, close);
    document.body.append(lb);
  }
  function showLightbox() {
    const src = lbItems[lbIndex];
    const img = lb.querySelector('.cx-lb-img');
    img.src = src.currentSrc || src.src; img.alt = src.alt || '';
    lb.querySelector('.cx-lb-caption').textContent = src.alt || '';
    lb.querySelector('.cx-lb-count').textContent = `${lbIndex + 1} / ${lbItems.length}`;
    lb.querySelector('.cx-lb-open').href = src.getAttribute('src');
    const many = lbItems.length > 1;
    lb.querySelector('.cx-lb-prev').hidden = !many; lb.querySelector('.cx-lb-next').hidden = !many;
  }
  function openLightbox(target) {
    lbItems = [...root.querySelectorAll(IMG_SEL)].filter((i) => i === target || (eligible(i) && visible(i)));
    lbIndex = Math.max(0, lbItems.indexOf(target));
    lbReturn = document.activeElement;
    lb.hidden = false; document.body.classList.add('cx-lb-active');
    showLightbox();
    lb.querySelector('.cx-lb-close').focus();
  }
  function stepLightbox(d) { if (lbItems.length < 2) return; lbIndex = (lbIndex + d + lbItems.length) % lbItems.length; showLightbox(); }
  function closeLightbox() { lb.hidden = true; document.body.classList.remove('cx-lb-active'); lbReturn?.focus?.(); lbReturn = null; }
  const lightboxOpen = () => lb && !lb.hidden;

  // ---------------- filters ----------------
  const off = new Set();
  const turns = () => [...list.querySelectorAll(':scope > .turn')];
  // A piece counts as shown when it is rendered; a text body only when one of its blocks is.
  const shown = (e) => visible(e) && (e.dataset.cxCat !== 'text' || [...e.children].some(visible));
  function applyFilters() {
    for (const [cat] of CATS) document.body.classList.toggle('cx-off-' + cat, off.has(cat));
    const ts = turns();
    ts.forEach((t) => t.removeAttribute('data-cx-empty'));
    let n = 0;
    for (const t of ts) {
      const pieces = [t, ...t.querySelectorAll('[data-cx-cat]')].filter((e) => e.dataset.cxCat);
      const any = !off.size || pieces.some(shown);
      if (!any) t.setAttribute('data-cx-empty', '');
      else n++;
    }
    if (!panel) return;
    panel.querySelector('.cx-shown').textContent = `Showing ${n} of ${ts.length} messages`;
    panel.querySelector('.cx-reset').hidden = !off.size;
    for (const [cat] of CATS) {
      const c = cat === 'user' ? list.querySelectorAll('.turn.user').length : list.querySelectorAll(`[data-cx-cat~="${cat}"]`).length;
      const box = panel.querySelector(`.cx-filter[data-cat="${cat}"]`);
      box.querySelector('.cx-filter-count').textContent = String(c);
      box.querySelector('input').checked = !off.has(cat);
    }
  }
  function filterControl() {
    const fs = el('fieldset', 'cx-section cx-filters');
    fs.append(el('legend', 'cx-heading', 'Show'));
    for (const [cat, label] of CATS) {
      const row = el('label', 'cx-filter'); row.dataset.cat = cat;
      const cb = el('input'); cb.type = 'checkbox'; cb.checked = true;
      cb.onchange = () => { if (cb.checked) off.delete(cat); else off.add(cat); refresh(); };
      row.append(cb, el('span', 'cx-filter-label', label), el('span', 'cx-filter-count', '0'));
      fs.append(row);
    }
    const status = el('div', 'cx-filter-status');
    const reset = btn('cx-reset', 'Reset filters');
    reset.onclick = () => { off.clear(); refresh(); };
    status.append(el('span', 'cx-shown'), reset);
    fs.append(status);
    return fs;
  }

  // ---------------- search ----------------
  // Text of the chat (not the panel) as one string with a map back to text nodes, so a phrase that
  // spans <strong> or <code> still matches. Blocks are separated so words don't run together.
  const INLINE = /^(A|ABBR|B|CODE|EM|I|KBD|MARK|S|SMALL|SPAN|STRONG|SUB|SUP|U|TIME|LABEL)$/;
  const blockOf = (e) => { while (e && INLINE.test(e.tagName)) e = e.parentElement; return e; };
  const canHighlight = typeof Highlight === 'function' && !!window.CSS?.highlights;
  let query = '', matches = [], current = -1;
  // Searchable when shown, or hidden only by a closed <details> (navigating there opens it).
  function searchable(e, cache) {
    if (cache.has(e)) return cache.get(e);
    let outer = null;
    for (let p = e; p && p !== root; p = p.parentElement) if (p.tagName === 'DETAILS' && !p.open && !(e.closest('summary') && e.closest('details') === p)) outer = p;
    const ok = outer ? visible(outer) : visible(e);
    cache.set(e, ok);
    return ok;
  }
  function runSearch(keepPosition) {
    const prevRange = matches[current];
    matches = [];
    const q = query.trim().toLowerCase();
    if (q && list) {
      const cache = new Map();
      const nodes = []; let text = ''; let lastBlock = null;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode: (n) => (!n.data.trim() || /^(SCRIPT|STYLE)$/.test(n.parentElement?.tagName) || !searchable(n.parentElement, cache) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
      });
      for (let n; (n = walker.nextNode()); ) {
        const b = blockOf(n.parentElement);
        if (lastBlock && b !== lastBlock) text += '\n';
        lastBlock = b;
        nodes.push([n, text.length]);
        text += n.data;
      }
      const lower = text.toLowerCase();
      const locate = (pos) => { let lo = 0, hi = nodes.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (nodes[mid][1] <= pos) lo = mid; else hi = mid - 1; } return nodes[lo]; };
      for (let i = lower.indexOf(q); i >= 0; i = lower.indexOf(q, i + q.length)) {
        const [sn, ss] = locate(i); const [en, es] = locate(i + q.length - 1);
        const r = document.createRange();
        r.setStart(sn, i - ss); r.setEnd(en, i + q.length - es);
        matches.push(r);
      }
    }
    if (keepPosition && prevRange && matches.length) {
      const idx = matches.findIndex((r) => r.compareBoundaryPoints(Range.START_TO_START, prevRange) >= 0);
      current = idx < 0 ? matches.length - 1 : idx;
    } else current = matches.length ? 0 : -1;
    paintSearch();
  }
  function paintSearch() {
    if (canHighlight) {
      CSS.highlights.set('cx-search', new Highlight(...matches.filter((_, i) => i !== current)));
      CSS.highlights.set('cx-search-current', new Highlight(...(current >= 0 ? [matches[current]] : [])));
    }
    if (!panel) return;
    const count = panel.querySelector('.cx-search-count');
    count.textContent = !query.trim() ? '' : matches.length ? `${current + 1} of ${matches.length}` : 'No matches';
    panel.querySelector('.cx-search-prev').disabled = panel.querySelector('.cx-search-next').disabled = matches.length < 1;
  }
  function revealMatch() {
    const r = matches[current]; if (!r) return;
    const start = r.startContainer.parentElement;
    for (let d = start.closest('details:not([open])'); d; d = d.parentElement?.closest('details:not([open])')) d.open = true;
    const collapsed = start.closest('.user-text.collapsed');
    if (collapsed) collapsed.parentElement.querySelector('.show-more')?.click();
    const rect = r.getBoundingClientRect();
    if (rect.top < 80 || rect.bottom > innerHeight - 80) window.scrollBy({ top: rect.top - innerHeight / 3 });
  }
  function stepSearch(d) {
    if (!matches.length) return;
    current = (current + d + matches.length) % matches.length;
    paintSearch(); revealMatch();
  }
  function clearSearch() { query = ''; panel.querySelector('.cx-search-input').value = ''; runSearch(); }
  function searchControl() {
    const box = el('div', 'cx-section cx-search'); box.setAttribute('role', 'search');
    const input = el('input', 'cx-search-input'); input.type = 'search'; input.placeholder = 'Search this chat'; input.setAttribute('aria-label', 'Search this chat');
    const count = el('span', 'cx-search-count'); count.setAttribute('aria-live', 'polite');
    const prev = iconBtn('cx-search-prev', 'up', 'Previous match (Shift+Enter)');
    const next = iconBtn('cx-search-next', 'down', 'Next match (Enter)');
    let t = 0;
    input.oninput = () => { clearTimeout(t); t = setTimeout(() => { query = input.value; runSearch(); revealMatch(); }, 120); };
    input.onkeydown = (e) => {
      if (e.key === 'Enter') { e.preventDefault(); clearTimeout(t); if (query !== input.value) { query = input.value; runSearch(); revealMatch(); } else stepSearch(e.shiftKey ? -1 : 1); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (input.value) clearSearch(); else { input.blur(); setPanel(false); } }
    };
    prev.onclick = () => stepSearch(-1);
    next.onclick = () => stepSearch(1);
    const field = el('div', 'cx-search-field');
    const glass = icon('search'); glass.classList.add('cx-search-icon');
    field.append(glass, input, count, prev, next);
    box.append(field);
    return box;
  }

  // ---------------- outline ----------------
  let outline = null;
  function buildOutline() {
    if (!outline) return;
    const ol = outline.querySelector('ol'); ol.replaceChildren();
    for (const t of list.querySelectorAll(':scope > .turn.user')) {
      const text = (t.querySelector('.user-text')?.textContent || t.querySelector('.att-name, .att-img')?.textContent || 'Attachment').trim().replace(/\s+/g, ' ');
      const li = el('li', 'cx-outline-item');
      const b = btn('cx-outline-link', text.length > 70 ? text.slice(0, 68) + '…' : text);
      b.onclick = () => t.scrollIntoView({ block: 'start' });
      b.__turn = t;
      li.append(b); ol.append(li);
    }
    outline.hidden = !ol.children.length;
    markOutline();
  }
  function markOutline() {
    if (!outline || outline.hidden) return;
    let cur = null;
    for (const b of outline.querySelectorAll('.cx-outline-link')) {
      const t = b.__turn;
      if (visible(t) && t.getBoundingClientRect().top < innerHeight * 0.35) cur = b;
    }
    for (const b of outline.querySelectorAll('.cx-outline-link')) { const on = b === cur; b.classList.toggle('cx-current', on); if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); }
  }

  // ---------------- panel ----------------
  let panel = null, pill = null;
  function setPanel(open) {
    panel.hidden = !open; pill.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('cx-panel-open', open);
    store.set('chat-export-panel', open ? 'open' : 'closed');
    if (open) markOutline();
  }
  function buildPanel() {
    const dock = el('div', 'cx-dock');
    pill = btn('cx-pill', null, 'Search & view'); pill.setAttribute('aria-controls', 'cx-panel'); pill.title = 'Search, filters, theme (shortcut /)';
    pill.append(icon('search'), el('span', 'cx-pill-label', 'Search & view'), kbd('/'));
    panel = el('section', 'cx-panel'); panel.id = 'cx-panel'; panel.setAttribute('aria-label', 'Viewer controls');
    pill.onclick = () => setPanel(panel.hidden);
    const actions = el('div', 'cx-section cx-actions');
    const expand = btn('cx-expand', 'Expand all'); expand.onclick = () => root.querySelectorAll('details.work').forEach((d) => { d.open = true; });
    const collapse = btn('cx-collapse', 'Collapse all'); collapse.onclick = () => root.querySelectorAll('details.work').forEach((d) => { d.open = false; });
    const top = btn('cx-top', 'Top'); top.onclick = () => window.scrollTo({ top: 0 });
    const bottom = btn('cx-bottom', 'Bottom'); bottom.onclick = () => window.scrollTo({ top: document.documentElement.scrollHeight });
    const grid = el('div', 'cx-action-grid'); grid.append(expand, collapse, top, bottom);
    actions.append(el('div', 'cx-heading', 'Actions'), grid);
    const themeRow = el('div', 'cx-section cx-theme-row'); themeRow.append(el('div', 'cx-heading', 'Theme'), themeControl());
    // Phone layout: the panel is a bottom sheet with its own title and close button, over a backdrop.
    const head = el('div', 'cx-sheet-head');
    const close = iconBtn('cx-sheet-close', 'close', 'Close panel'); close.onclick = () => setPanel(false);
    head.append(el('div', 'cx-sheet-handle'), el('span', 'cx-sheet-title', 'Search & view'), close);
    const keys = el('div', 'cx-keys');
    const hint = (parts, text) => { const s = el('span'); s.append(...parts, ' ' + text); return s; };
    keys.append(hint([kbd('/')], 'search'), hint([kbd('j'), '/', kbd('k')], 'message'), hint([kbd('Esc')], 'close'));
    const backdrop = el('div', 'cx-backdrop'); backdrop.onclick = () => setPanel(false);
    outline = el('nav', 'cx-section cx-outline'); outline.setAttribute('aria-label', 'Outline of your messages');
    outline.append(el('div', 'cx-heading', 'Outline'), el('ol', 'cx-outline-list'));
    panel.append(head, searchControl(), filterControl(), themeRow, actions, outline, keys);
    dock.append(backdrop, panel, pill);
    document.body.append(dock);
    setPanel(store.get('chat-export-panel') === 'open');
  }

  // ---------------- keyboard ----------------
  function stepTurn(d) {
    const ts = turns().filter(visible);
    const y = (t) => t.getBoundingClientRect().top;
    const target = d > 0 ? ts.find((t) => y(t) > 12) : ts.reverse().find((t) => y(t) < -12);
    if (target) target.scrollIntoView({ block: 'start' });
  }
  function onKey(e) {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    if (lightboxOpen()) {
      if (e.key === 'Escape') { e.preventDefault(); closeLightbox(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); stepLightbox(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); stepLightbox(1); }
      return;
    }
    if (typing(e.target)) return;
    if (e.key === '/') { e.preventDefault(); setPanel(true); panel.querySelector('.cx-search-input').focus(); panel.querySelector('.cx-search-input').select(); }
    else if (e.key === 'Escape' && !panel.hidden) { if (query) clearSearch(); else setPanel(false); }
    else if (e.key === 'j') stepTurn(1);
    else if (e.key === 'k') stepTurn(-1);
  }

  // ---------------- wiring ----------------
  // Called after every (re)draw of the turn list, and when the runtime changes the chat's DOM.
  let pending = 0;
  function refresh() {
    if (!list) return;
    applyFilters();
    if (query.trim()) runSearch(true);
    buildOutline();
  }
  const scheduleRefresh = () => { clearTimeout(pending); pending = setTimeout(refresh, 150); };

  window.cxMount = function (chatRoot, turnList) {
    root = chatRoot; list = turnList;
    buildPanel();
    buildLightbox();
    applyTheme();
    root.addEventListener('click', (e) => {
      const img = e.target.closest?.('img');
      if (!img || !eligible(img)) return;
      e.preventDefault();
      openLightbox(img);
    });
    document.addEventListener('keydown', onKey);
    addEventListener('scroll', () => { if (!panel.hidden) markOutline(); }, { passive: true });
    new MutationObserver(scheduleRefresh).observe(list, { childList: true, subtree: true, characterData: true });
    refresh();
  };
  window.cxRefresh = refresh;
})();
