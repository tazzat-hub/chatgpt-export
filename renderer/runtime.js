// Spike prototype: offline renderer for ChatGPT generative UI ("DIL") blocks.
// Runs model_dil_v2.code with a tiny hooks runtime and maps components to DOM.
(function () {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const SVG_TAGS = new Set(['svg', 'g', 'rect', 'path', 'circle', 'ellipse', 'line', 'polygon', 'polyline', 'defs', 'pattern', 'stop', 'radialGradient', 'linearGradient', 'clipPath', 'mask', 'use', 'tspan']);
  const KEEP_CASE = new Set(['viewBox', 'patternUnits', 'gradientUnits', 'preserveAspectRatio', 'gradientTransform', 'patternTransform']);
  const FRAG = { frag: true };

  const COLORS = {
    default: 'var(--fg)', primary: 'var(--fg)', secondary: 'var(--fg2)', tertiary: 'var(--fg3)',
    success: '#22c55e', warning: '#eab308', danger: '#ef4444', error: '#ef4444', info: '#60a5fa', accent: '#60a5fa',
    'surface': 'var(--bg)', 'surface-secondary': 'var(--surface)', 'surface-tertiary': 'var(--surface2)', 'surface-elevated': 'var(--surface)',
  };
  const color = (c) => (c == null ? undefined : COLORS[c] || c);
  const space = (v) => (v == null ? undefined : typeof v === 'number' ? `${v * 4}px` : v);
  const RADIUS = { none: '0', xs: '2px', sm: '4px', md: '8px', lg: '12px', xl: '16px', '2xl': '20px', full: '9999px' };
  const radius = (r) => (r == null ? undefined : RADIUS[r] || r);
  const ICONS = {
    check: '✓', 'check-circle': '✓', 'check-circle-filled': '✔', circle: '○', 'circle-dot': '◉', x: '✕', 'x-circle': '✖', close: '✕',
    copy: '⧉', archive: '🗄', warning: '⚠', 'alert-triangle': '⚠', info: 'ℹ', 'arrow-right': '→', 'arrow-left': '←', 'chevron-right': '›',
    star: '★', search: '⌕', lock: '🔒', file: '🗎', folder: '🗀', link: '🔗', clock: '🕒', 'external-link': '↗', plus: '+', minus: '−',
  };

  function boxStyle(el, p) {
    const s = el.style;
    if (p.gap != null) s.gap = space(p.gap);
    if (p.padding != null) s.padding = typeof p.padding === 'object' ? `${space(p.padding.y ?? p.padding.top ?? 0)} ${space(p.padding.x ?? p.padding.left ?? 0)}` : space(p.padding);
    if (p.background) s.background = color(p.background);
    if (p.radius) s.borderRadius = radius(p.radius);
    if (p.border) s.border = p.border === true ? '1px solid var(--border)' : `${p.border.size ?? 1}px solid ${color(p.border.color) || 'var(--border)'}`;
    const px = (v) => (typeof v === 'number' ? `${v}px` : v);
    if (p.width) s.width = px(p.width);
    if (p.height) { s.height = px(p.height); s.flexShrink = '0'; }
    if (p.minHeight) s.minHeight = px(p.minHeight);
    if (p.maxHeight) s.maxHeight = px(p.maxHeight);
    if (p.size) { s.width = px(p.size); s.height = px(p.size); s.flexShrink = '0'; }
    if (p.flex != null) s.flex = String(p.flex);
    if (p.align) s.alignItems = { start: 'flex-start', end: 'flex-end' }[p.align] || p.align;
    if (p.justify) s.justifyContent = { between: 'space-between', around: 'space-around', start: 'flex-start', end: 'flex-end' }[p.justify] || p.justify;
    if (p.direction) s.flexDirection = p.direction === 'row' ? 'row' : 'column';
    if (p.wrap) s.flexWrap = 'wrap';
    if (p.clip) s.overflow = 'hidden';
    if (p.scrollable) s.overflow = 'auto';
    if (p.aspectRatio) s.aspectRatio = String(p.aspectRatio);
  }

  function textStyle(el, p) {
    if (!p) return;
    if (p.color) el.style.color = color(p.color);
    if (p.size) el.dataset.size = p.size;
    if (p.weight) el.style.fontWeight = { semibold: 600, bold: 700, medium: 500, normal: 400 }[p.weight] || p.weight;
    if (p.tabularNums) el.style.fontVariantNumeric = 'tabular-nums';
    if (p.lineThrough) el.style.textDecoration = 'line-through';
    if (p.textAlign) el.style.textAlign = p.textAlign;
    if (p.preserveWhitespace) el.style.whiteSpace = 'pre-wrap';
  }

  function svgAttr(k) {
    if (KEEP_CASE.has(k)) return k;
    return k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
  }

  // ---- one block instance with its own hook state ----
  function mountBlock(container, block) {
    const hooks = [];
    let idx = 0;
    const fn = new Function('DIL', '__dil', 'GenUI', 'Link', 'AsyncImage', 'AsyncImageGroup', 'Cite', 'FileCite', 'MemoryCite', 'DisplayAutomation', block.code);
    const results = block.appData?.opGenui?.componentResults || {};
    const resolved = (name) => (props) => ({ tag: '@' + name, props: props || {}, children: [].concat(props?.children ?? []), state: results[props?.__resolutionId]?.state });

    function render() {
      idx = 0;
      let tree = null;
      const DIL = {
        render: (n) => { tree = n; },
        useConstants: () => block.constants,
        useAppData: (sel) => sel(block.appData || {}),
        useState: (init) => {
          const i = idx++;
          if (!(i in hooks)) hooks[i] = typeof init === 'function' ? init() : init;
          return [hooks[i], (v) => { hooks[i] = typeof v === 'function' ? v(hooks[i]) : v; queue(); }];
        },
        useMemo: (f) => f(),
        useEffect: () => {},
        useRef: (v) => ({ current: v }),
      };
      const __dil = {
        Fragment: FRAG,
        jsx: (tag, props, ...children) => (typeof tag === 'function' ? tag({ ...(props || {}), children }) : { tag, props: props || {}, children }),
      };
      const GenUI = { copy: (t) => navigator.clipboard?.writeText(String(t)), sendMessage: () => {}, openUrl: (u) => window.open(u, '_blank') };
      fn(DIL, __dil, GenUI, resolved('Link'), resolved('AsyncImage'), resolved('AsyncImageGroup'), resolved('Cite'), resolved('FileCite'), resolved('MemoryCite'), resolved('DisplayAutomation'));
      // block.only: render just one top-level item of the message (hooks still run for the whole message)
      if (block.only != null) tree = topLevel(tree)[block.only];
      container.replaceChildren(toDom(tree, { inSvg: false, block }));
    }
    let pending = false;
    const queue = () => { if (!pending) { pending = true; queueMicrotask(() => { pending = false; render(); }); } };
    render();
  }

  // Flatten fragments/arrays at the root into the message's ordered list of top-level nodes.
  function topLevel(node) {
    const out = [];
    const walk = (n) => {
      if (n == null || n === false || n === true) return;
      if (Array.isArray(n)) return n.forEach(walk);
      if (typeof n === 'object' && n.tag === FRAG) return n.children.forEach(walk);
      out.push(n);
    };
    walk(node);
    return out;
  }

  function appendChildren(el, children, ctx) {
    for (const c of children.flat(Infinity)) { const d = toDom(c, ctx); if (d) el.appendChild(d); }
    return el;
  }

  function toDom(node, ctx) {
    if (node == null || node === false || node === true) return null;
    if (typeof node === 'string' || typeof node === 'number') return document.createTextNode(String(node));
    if (Array.isArray(node)) return appendChildren(document.createDocumentFragment(), node, ctx);
    const { tag, props: p = {}, children = [] } = node;
    if (tag === FRAG) return appendChildren(document.createDocumentFragment(), children, ctx);

    // SVG subtree (note: <text> inside svg is SVG text, not DIL text)
    if (tag === 'svg' || (ctx.inSvg && (SVG_TAGS.has(tag) || tag === 'text'))) {
      const el = document.createElementNS(SVG_NS, tag);
      for (const [k, v] of Object.entries(p)) {
        if (v == null || typeof v === 'function' || k === 'key') continue;
        if (tag === 'svg' && k === 'size') { el.setAttribute('width', v); el.setAttribute('height', v); continue; }
        el.setAttribute(svgAttr(k), String(v));
      }
      if (tag === 'svg') { el.style.maxWidth = '100%'; el.style.display = 'block'; if (!p.fill) el.setAttribute('fill', 'currentColor'); }
      return appendChildren(el, children, { ...ctx, inSvg: true });
    }

    const h = (t, cls) => { const e = document.createElement(t); if (cls) e.className = cls; return e; };
    const kids = (el, c = ctx) => appendChildren(el, children, c);
    let el;
    switch (tag) {
      case 'card': el = h('div', 'd-card'); boxStyle(el, p); return kids(el);
      case 'box': case 'col': el = h('div', 'd-box'); boxStyle(el, p); return kids(el);
      case 'row': el = h('div', 'd-row'); boxStyle(el, p); return kids(el);
      case 'grid': el = h('div', 'd-grid'); el.style.gridTemplateColumns = typeof p.columns === 'number' ? `repeat(${p.columns}, minmax(0,1fr))` : (p.columns || 'repeat(2,1fr)'); el.style.gap = space(p.gap ?? 2); return kids(el);
      case 'grid-item': el = h('div', 'd-box'); boxStyle(el, p); return kids(el);
      case 'spacer': return h('div', 'd-spacer');
      case 'divider': el = h('hr', 'd-divider'); if (p.color) el.style.borderColor = color(p.color); return el;
      case 'text': el = h('p', 'd-text'); textStyle(el, p); return kids(el);
      case 'title': el = h('div', 'd-title'); el.dataset.size = p.size || 'md'; textStyle(el, { ...p, size: undefined }); return kids(el);
      case 'caption': el = h('div', 'd-caption'); textStyle(el, p); return kids(el);
      case 'bold': return kids(h('strong'));
      case 'italic': return kids(h('em'));
      case 'code': return kids(h('code', 'd-code'));
      case 'blockquote': return kids(h('blockquote', 'd-quote'));
      case 'label': return kids(h('div', 'd-label'));
      case 'badge': el = h('span', 'd-badge'); el.style.setProperty('--c', color(p.color || 'secondary')); return kids(el);
      case 'icon': el = h('span', 'd-icon'); el.textContent = ICONS[p.name] || '•'; el.title = p.name; if (p.color) el.style.color = color(p.color); el.dataset.size = p.size || 'md'; return el;
      case 'math': el = h(p.block ? 'div' : 'span', 'd-math'); el.textContent = p.block ? `$$ ${p.value} $$` : `$${p.value}$`; return el;
      case 'list': el = h(p.marker === 'number' || p.marker === 'decimal' ? 'ol' : 'ul', 'd-list'); if (p.marker === 'none') el.style.listStyle = 'none'; return kids(el);
      case 'list-item': return kids(h('li'));
      case 'table': { const wrap = h('div', 'd-table'); const t = h('table'); wrap.appendChild(t); kids(t); return wrap; }
      case 'table-row': return kids(h('tr'));
      case 'table-cell': el = h(p.header ? 'th' : 'td'); if (p.align) el.style.textAlign = p.align; return kids(el);
      case 'button': el = h('button', 'd-button'); el.dataset.variant = p.variant || 'solid'; if (p.block) el.style.width = '100%'; if (p.disabled) el.disabled = true;
        if (p.onClick) el.onclick = (e) => { e.preventDefault(); p.onClick(); }; return kids(el);
      case 'pressable': el = h('div', 'd-pressable'); boxStyle(el, p); if (p.onClick) el.onclick = () => p.onClick(); return kids(el);
      case 'checkbox': { el = h('label', 'd-check'); const i = h('input'); i.type = 'checkbox'; i.checked = !!p.checked; i.onchange = () => p.onChange?.(i.checked); el.appendChild(i);
        const body = h('div'); if (p.lineThrough && p.checked) body.style.textDecoration = 'line-through'; el.appendChild(kids(body)); return el; }
      case 'radio-group': el = h('div', 'd-radio-group'); el.style.flexDirection = p.direction === 'row' ? 'row' : 'column'; return kids(el, { ...ctx, radio: { value: p.value, onChange: p.onChange, name: 'r' + Math.random().toString(36).slice(2) } });
      case 'radio': { el = h('label', 'd-check'); const i = h('input'); i.type = 'radio'; i.name = ctx.radio?.name; i.checked = ctx.radio?.value === p.value; i.onchange = () => ctx.radio?.onChange?.(p.value); el.appendChild(i); el.appendChild(kids(h('div'))); return el; }
      case 'segmented-control': { el = h('div', 'd-seg'); for (const o of p.options || []) { const b = h('button'); const v = typeof o === 'object' ? o.value : o; b.textContent = typeof o === 'object' ? o.label : o; if (v === p.value) b.className = 'on'; b.onclick = () => p.onChange?.(v); el.appendChild(b); } return el; }
      case 'select': { el = h('select', 'd-input'); for (const o of p.options || []) { const opt = h('option'); opt.value = o.value; opt.textContent = o.label; opt.selected = o.value === p.value; el.appendChild(opt); } el.onchange = () => p.onChange?.(el.value); return el; }
      case 'slider': { el = h('input', 'd-slider'); el.type = 'range'; Object.assign(el, { min: p.min ?? 0, max: p.max ?? 100, step: p.step ?? 1, value: p.value ?? 0 }); el.oninput = () => p.onChange?.(Number(el.value)); return el; }
      case 'input': { el = h('input', 'd-input'); el.type = p.inputType || 'text'; el.placeholder = p.placeholder || ''; el.value = p.value ?? ''; el.onchange = () => p.onChange?.(el.value); return el; }
      case 'textarea': { el = h('textarea', 'd-input'); el.placeholder = p.placeholder || ''; el.rows = p.rows || 3; el.value = p.value ?? ''; el.onchange = () => p.onChange?.(el.value); return el; }
      case 'form': el = h('form', 'd-box'); boxStyle(el, p); el.onsubmit = (e) => { e.preventDefault(); alert('Offline export: this form would send its answers to ChatGPT.'); }; return kids(el);
      case 'popover': el = h('details', 'd-popover'); return kids(el);
      case 'popover-trigger': return kids(h('summary'));
      case 'popover-content': return kids(h('div', 'd-card'));
      case '__chatgptClientDefinedWidget': {
        const w = ctx.block.widgets?.[p.invocationId];
        el = h('div', 'd-writing');
        const head = h('div', 'd-caption'); head.textContent = w?.category === 'code_block' ? 'Code' : 'Writing'; el.appendChild(head);
        const pre = h('pre'); pre.textContent = w?.data?.content ?? '(widget content not found)'; el.appendChild(pre); return el;
      }
      case '@Link': { el = h('a', 'd-link'); el.href = node.state?.url || '#'; el.target = '_blank'; if (children.length) return kids(el); el.textContent = node.state?.title || node.state?.url || 'link'; return el; }
      case '@AsyncImage': { const img = node.state?.images?.[0]; el = h('img', 'd-img'); el.src = img?.content_url || ''; el.alt = img?.title || ''; return el; }
      case '@AsyncImageGroup': { el = h('div', 'd-imggroup'); for (const im of node.state?.images || []) { const i = h('img', 'd-img'); i.src = im.content_url; el.appendChild(i); } return el; }
      case '@Cite': { el = h('span', 'd-cite'); el.textContent = (node.state?.items || []).map((i) => new URL(i.url).hostname).join(', ') || 'source'; return el; }
      case '@FileCite': case '@MemoryCite': case '@DisplayAutomation': return null;
      default: el = h('div', 'd-unknown'); el.dataset.tag = tag; return kids(el);
    }
  }

  window.mountDilBlock = mountBlock;

  window.renderDilBlocks = function (blocks, root) {
    for (const b of blocks) {
      const sec = document.createElement('section'); sec.className = 'msg';
      const h = document.createElement('div'); h.className = 'msg-head'; h.textContent = `${b.chat} · ${b.id}`; sec.appendChild(h);
      const body = document.createElement('div'); body.className = 'msg-body'; sec.appendChild(body);
      root.appendChild(sec);
      try { mountBlock(body, b); } catch (e) { body.textContent = 'RENDER ERROR: ' + e; body.style.color = '#ef4444'; }
    }
  };
})();
