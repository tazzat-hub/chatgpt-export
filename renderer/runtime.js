// Offline renderer for ChatGPT generative UI ("DIL") blocks.
// Runs model_dil_v2.code with a small hooks runtime and maps components to DOM. State changes
// re-render the block and patch the live DOM (focus, typing, open popovers and running app
// iframes survive). Optional globals set by the exporter: window.DIL_ICONS (Lucide icon bodies),
// window.temml (LaTeX → MathML).
(function () {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const SVG_TAGS = new Set(['svg', 'g', 'rect', 'path', 'circle', 'ellipse', 'line', 'polygon', 'polyline', 'defs', 'pattern', 'stop', 'radialGradient', 'linearGradient', 'clipPath', 'mask', 'use', 'tspan', 'marker', 'filter', 'feGaussianBlur', 'feOffset', 'feMerge', 'feMergeNode', 'feDropShadow', 'symbol', 'image', 'textPath', 'title', 'animate', 'animateTransform']);
  const KEEP_CASE = new Set(['viewBox', 'patternUnits', 'gradientUnits', 'preserveAspectRatio', 'gradientTransform', 'patternTransform', 'markerWidth', 'markerHeight', 'refX', 'refY', 'markerUnits', 'stdDeviation', 'attributeName', 'repeatCount', 'dur', 'keyTimes', 'keySplines', 'calcMode', 'pathLength', 'startOffset', 'clipPathUnits', 'maskUnits', 'filterUnits', 'primitiveUnits']);
  const FRAG = { frag: true };
  const DEFAULT_COMPONENTS = ['Link', 'AsyncImage', 'AsyncImageGroup', 'Cite', 'FileCite', 'MemoryCite', 'DisplayAutomation', 'Entity', 'StockChart'];

  const COLORS = {
    default: 'var(--fg)', primary: 'var(--fg)', secondary: 'var(--fg2)', tertiary: 'var(--fg3)', muted: 'var(--fg3)',
    success: '#22c55e', warning: '#eab308', danger: '#ef4444', error: '#ef4444', info: '#60a5fa', accent: '#60a5fa', discovery: '#a78bfa', caution: '#f97316',
    surface: 'var(--bg)', 'surface-secondary': 'var(--surface)', 'surface-tertiary': 'var(--surface2)', 'surface-elevated': 'var(--surface)',
  };
  const color = (c) => (c == null ? undefined : COLORS[c] || c);
  const space = (v) => (v == null ? undefined : typeof v === 'number' ? `${v * 4}px` : v);
  const px = (v) => (typeof v === 'number' ? `${v}px` : v);
  const RADIUS = { none: '0', xs: '2px', sm: '4px', md: '8px', lg: '12px', xl: '16px', '2xl': '20px', full: '9999px' };
  const radius = (r) => (r == null ? undefined : RADIUS[r] || r);
  const ICON_SIZE = { xs: 12, sm: 14, md: 16, lg: 20, xl: 24, '2xl': 32 };
  // ChatGPT icon names that are not in Lucide (24×24, stroke-based like Lucide)
  const CUSTOM_ICONS = {
    'check-circle-filled': '<circle cx="12" cy="12" r="10" fill="currentColor"/><path d="m8 12.5 2.8 2.8L16.5 9.5" stroke="var(--bg,#fff)"/>',
    'x-circle-filled': '<circle cx="12" cy="12" r="10" fill="currentColor"/><path d="m15 9-6 6m0-6 6 6" stroke="var(--bg,#fff)"/>',
    'circle-filled': '<circle cx="12" cy="12" r="10" fill="currentColor"/>',
  };
  const FALLBACK_ICONS = { check: '✓', x: '✕', plus: '+', minus: '−', 'arrow-right': '→', 'arrow-left': '←', 'chevron-right': '›', 'chevron-left': '‹', star: '★', info: 'ℹ', 'alert-triangle': '⚠' };

  function boxStyle(el, p) {
    const s = el.style;
    if (p.gap != null) s.gap = space(p.gap);
    if (p.padding != null) s.padding = typeof p.padding === 'object' ? `${space(p.padding.y ?? p.padding.top ?? 0)} ${space(p.padding.x ?? p.padding.left ?? 0)}` : space(p.padding);
    if (p.background) s.background = color(p.background);
    if (p.radius) s.borderRadius = radius(p.radius);
    if (p.border) s.border = p.border === true ? '1px solid var(--border)' : `${p.border.size ?? 1}px solid ${color(p.border.color) || 'var(--border)'}`;
    if (p.width) s.width = px(p.width);
    if (p.maxWidth) s.maxWidth = px(p.maxWidth);
    if (p.minWidth) s.minWidth = px(p.minWidth);
    if (p.height) { s.height = px(p.height); s.flexShrink = '0'; }
    if (p.minHeight) s.minHeight = px(p.minHeight);
    if (p.maxHeight) s.maxHeight = px(p.maxHeight);
    if (p.size) { s.width = px(p.size); s.height = px(p.size); s.flexShrink = '0'; }
    if (p.flex != null) s.flex = String(p.flex);
    if (p.align) s.alignItems = { start: 'flex-start', end: 'flex-end' }[p.align] || p.align;
    if (p.justify) s.justifyContent = { between: 'space-between', around: 'space-around', evenly: 'space-evenly', start: 'flex-start', end: 'flex-end' }[p.justify] || p.justify;
    if (p.direction) s.flexDirection = p.direction === 'row' ? 'row' : 'column';
    if (p.wrap) s.flexWrap = 'wrap';
    if (p.clip) s.overflow = 'hidden';
    if (p.scrollable) s.overflow = 'auto';
    if (p.aspectRatio) s.aspectRatio = String(p.aspectRatio).replace(':', '/');
    if (p.theme === 'dark' || p.theme === 'light') el.dataset.theme = p.theme;
  }

  function textStyle(el, p) {
    if (!p) return;
    if (p.color) el.style.color = color(p.color);
    if (p.size) el.dataset.size = p.size;
    if (p.weight) el.style.fontWeight = { semibold: 600, bold: 700, medium: 500, normal: 400, regular: 400 }[p.weight] || p.weight;
    if (p.tabularNums) el.style.fontVariantNumeric = 'tabular-nums';
    if (p.lineThrough) el.style.textDecoration = 'line-through';
    if (p.textAlign) el.style.textAlign = p.textAlign;
    if (p.preserveWhitespace) el.style.whiteSpace = 'pre-wrap';
    if (p.maxLines) { el.style.display = '-webkit-box'; el.style.webkitBoxOrient = 'vertical'; el.style.webkitLineClamp = String(p.maxLines); el.style.overflow = 'hidden'; }
  }

  const svgAttr = (k) => (KEEP_CASE.has(k) ? k : k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase()));

  // ---- toast for actions that need ChatGPT (send a message, submit a form) ----
  function toast(text) {
    let t = document.getElementById('dil-toast');
    if (!t) { t = document.createElement('div'); t.id = 'dil-toast'; document.body.appendChild(t); }
    t.textContent = text; t.className = 'show';
    clearTimeout(t._h); t._h = setTimeout(() => { t.className = ''; }, 3500);
  }

  // ---- DOM patching: update the live tree in place so focus/scroll/iframes survive ----
  const HANDLERS = ['onclick', 'oninput', 'onchange', 'onsubmit', 'onkeydown'];
  const keyOf = (n) => (n.nodeType === 1 ? n.getAttribute('data-key') : null);
  function morph(a, b) {
    if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName || keyOf(a) !== keyOf(b)) { a.replaceWith(b); return; }
    if (a.nodeType !== 1) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
    if (a.hasAttribute('data-self')) { a.__update?.(b); return; } // self-managed widget (app iframe, stock chart)
    for (const { name } of [...a.attributes]) if (!b.hasAttribute(name) && !(name === 'open' && a.nodeName === 'DETAILS')) a.removeAttribute(name);
    for (const { name, value } of [...b.attributes]) if (a.getAttribute(name) !== value && !(name === 'open' && a.nodeName === 'DETAILS')) a.setAttribute(name, value);
    for (const h of HANDLERS) if (a[h] !== b[h]) a[h] = b[h];
    if ('disabled' in b) a.disabled = b.disabled;
    const controlled = !b.hasAttribute('data-uncontrolled'); // defaultValue/defaultChecked: the user's input wins
    if (a.nodeName === 'INPUT' && controlled) { if (a.checked !== b.checked) a.checked = b.checked; }
    morphChildren(a, b);
    if (controlled && (a.nodeName === 'INPUT' || a.nodeName === 'TEXTAREA' || a.nodeName === 'SELECT')) { if (a.value !== b.value) a.value = b.value; }
  }
  function morphChildren(a, b) {
    const keyed = new Map();
    for (const c of a.childNodes) { const k = keyOf(c); if (k != null) keyed.set(k, c); }
    let cur = a.firstChild;
    const newKids = [...b.childNodes];
    const same = (x, y) => x && y && x.nodeName === y.nodeName && (x.nodeType !== 1 || x.className === y.className);
    newKids.forEach((nb, ni) => {
      const k = keyOf(nb);
      if (k != null && keyed.has(k)) {
        const m = keyed.get(k); keyed.delete(k);
        if (m === cur) cur = cur.nextSibling; else a.insertBefore(m, cur);
        morph(m, nb); return;
      }
      if (cur && k == null && keyOf(cur) == null) {
        if (!same(cur, nb)) {
          // Conditional content appeared or disappeared: shift instead of rebuilding what follows.
          let later = cur.nextSibling, n = 0;
          while (later && n < 6 && !(keyOf(later) == null && same(later, nb))) { later = later.nextSibling; n++; }
          if (later && n < 6 && keyOf(later) == null && same(later, nb)) { while (cur !== later) { const nx = cur.nextSibling; cur.remove(); cur = nx; } } // old nodes removed
          else if (newKids.slice(ni + 1, ni + 7).some((x) => keyOf(x) == null && same(x, cur))) { a.insertBefore(nb, cur); return; } // new node inserted
        }
        const next = cur.nextSibling; morph(cur, nb); cur = next; return;
      }
      a.insertBefore(nb, cur);
    });
    while (cur) { const next = cur.nextSibling; cur.remove(); cur = next; }
  }

  // ---- one block instance with its own hook state ----
  let blockSeq = 0;
  function mountBlock(container, block) {
    const hooks = [];
    const memos = [];
    let idx = 0, memoIdx = 0;
    const names = [...new Set([...DEFAULT_COMPONENTS, ...(block.components || [])])].filter((n) => /^[A-Z][\w$]*$/.test(n));
    const fn = new Function('DIL', '__dil', 'GenUI', '__dilTick', ...names, block.code);
    const results = block.appData?.opGenui?.componentResults || {};
    const resolved = (name) => (props) => ({ tag: '@' + name, props: props || {}, children: [].concat(props?.children ?? []), state: results[props?.__resolutionId]?.state });
    const blockId = ++blockSeq;
    const localUi = {};
    const GenUI = {
      copy: (t) => { navigator.clipboard?.writeText(String(t)); toast('Copied to clipboard'); },
      sendMessage: (t) => toast(`Offline copy: in ChatGPT this would send “${String(t?.text ?? t ?? '').slice(0, 120)}”`),
      issueNewTurn: (t) => toast(`Offline copy: in ChatGPT this would send “${String(t?.prompt ?? t?.text ?? t ?? '').slice(0, 120)}”`),
      openUrl: (u) => window.open(typeof u === 'object' ? u.url : u, '_blank', 'noopener'),
    };

    function render() {
      idx = 0; memoIdx = 0;
      let tree = null;
      const DIL = {
        render: (n) => { tree = n; },
        useConstants: () => block.constants,
        useAppData: (sel) => sel(block.appData || {}),
        useState: (init) => {
          const i = idx++;
          if (!(i in hooks)) hooks[i] = typeof init === 'function' ? init() : init;
          return [hooks[i], (v) => { const nv = typeof v === 'function' ? v(hooks[i]) : v; if (Object.is(nv, hooks[i])) return; hooks[i] = nv; queue(); }];
        },
        useMemo: (f, deps) => {
          const i = memoIdx++;
          const m = memos[i];
          if (m && deps && m.deps && deps.length === m.deps.length && deps.every((d, k) => Object.is(d, m.deps[k]))) return m.value;
          const value = f(); memos[i] = { deps, value }; return value;
        },
        useEffect: () => {},
        useRef: (v) => ({ current: v }),
      };
      const __dil = {
        Fragment: FRAG,
        jsx: (tag, props, ...children) => (typeof tag === 'function' ? tag({ ...(props || {}), children }) : { tag, props: props || {}, children }),
      };
      fn(DIL, __dil, GenUI, dilTick, ...names.map(resolved));
      // block.only: render just one item of the message (hooks still run for the whole message):
      // a top-level index, or a path of child indexes for elements nested in lists/tables.
      if (block.only != null) {
        const path = [].concat(block.only);
        tree = topLevel(tree)[path[0]];
        for (const i of path.slice(1)) tree = topLevel(tree?.children)[i];
      }
      const next = document.createElement('div');
      // seq: per-render counters for stable radio names / local widget state; ui: local state kept across renders
      const dom = toDom(tree, { inSvg: false, block, blockId, radioSeq: { n: 0, c: 0 }, ui: localUi, rerender: () => queue() });
      if (dom) next.appendChild(dom);
      morphChildren(container, next);
    }
    // Re-renders after a click or input. Errors are shown on the element instead of failing
    // silently, and an element that keeps re-rendering itself (state set during render) is stopped
    // before it freezes the page.
    let pending = false, stopped = false, burst = 0;
    const stop = (msg) => {
      stopped = true;
      const note = h('div', 'd-block-error');
      note.textContent = `⚠ This element stopped working: ${msg}`;
      container.appendChild(note);
    };
    const queue = () => {
      if (pending || stopped) return;
      pending = true;
      if (burst++ === 0) setTimeout(() => { burst = 0; });
      queueMicrotask(() => {
        pending = false;
        if (burst > 200) return stop('it kept re-rendering itself');
        try { render(); } catch (e) { stop(e?.message || String(e)); }
      });
    };
    render();
  }

  // Loop guard for model code: loops were given __dilTick() calls at export time (core/guard.js).
  const dilTick = (() => {
    let start = 0, n = 0;
    return function __dilTick() {
      if ((++n & 1023) !== 0) return;
      const now = Date.now();
      if (!start) { start = now; queueMicrotask(() => { start = 0; }); return; }
      if (now - start > 3000) { start = 0; throw new Error('stopped a loop that ran for more than 3 s (it probably never ends)'); }
    };
  })();

  // Flatten fragments/arrays into an ordered list of nodes.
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
    for (const c of [].concat(children).flat(Infinity)) { const d = toDom(c, ctx); if (d) el.appendChild(d); }
    return el;
  }

  const h = (t, cls) => { const e = document.createElement(t); if (cls) e.className = cls; return e; };

  function icon(name, size, col) {
    const body = window.DIL_ICONS?.[name] || CUSTOM_ICONS[name];
    const n = ICON_SIZE[size] || (typeof size === 'number' ? size : 16);
    if (!body) { const s = h('span', 'd-icon'); s.textContent = FALLBACK_ICONS[name] || '•'; s.title = name; if (col) s.style.color = color(col); s.style.fontSize = n + 'px'; return s; }
    const svg = document.createElementNS(SVG_NS, 'svg');
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: n, height: n, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: 'd-icon-svg' })) svg.setAttribute(k, v);
    svg.innerHTML = body;
    if (col) svg.style.color = color(col);
    svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', name);
    return svg;
  }

  function mathEl(value, block) {
    const el = h(block ? 'div' : 'span', 'd-math');
    if (window.temml) { try { window.temml.render(String(value), el, { displayMode: !!block, throwOnError: false }); return el; } catch { /* fall through */ } }
    el.textContent = block ? `$$ ${value} $$` : `$${value}$`;
    return el;
  }

  // Syntax highlighting when highlight.js is embedded (window.hljs).
  function highlight(code, lang) {
    const hl = window.hljs; if (!hl) return;
    const l = { js: 'javascript', ts: 'typescript', sh: 'bash', shell: 'bash', py: 'python', ps1: 'powershell', yml: 'yaml' }[lang] || lang;
    try { code.innerHTML = l && hl.getLanguage(l) ? hl.highlight(code.textContent, { language: l, ignoreIllegals: true }).value : hl.highlightAuto(code.textContent).value; code.classList.add('hljs'); } catch { /* keep plain text */ }
  }
  window.dilHighlight = highlight;
  window.dilChart = (c) => chartWidget(c);

  // Mermaid diagrams: drawn view and source view (Diagram / Code). The library is shipped next to
  // chat.html (assets/mermaid.min.js) only when a chat has diagrams; without it the code is shown.
  // securityLevel 'strict': labels are text only, no clicks or scripts.
  let mermaidTheme = null, mermaidSeq = 0, mermaidChain = Promise.resolve();
  const mermaidViews = new Set();
  function mermaidView(src) {
    const box = h('div', 'd-writing d-mermaid'); box.setAttribute('data-self', '');
    const head = h('div', 'd-writing-head');
    const label = h('span'); label.textContent = 'Mermaid diagram';
    const tabs = h('div', 'd-seg');
    const tab = (name) => { const b = h('button'); b.type = 'button'; b.textContent = name; tabs.appendChild(b); return b; };
    const tDiagram = tab('Diagram'), tCode = tab('Code');
    const copy = h('button', 'd-button'); copy.dataset.variant = 'ghost'; copy.textContent = 'Copy'; copy.onclick = () => { navigator.clipboard?.writeText(src); toast('Copied to clipboard'); };
    const right = h('div', 'd-row'); right.append(tabs, copy);
    head.append(label, right);
    const view = h('div', 'd-mermaid-view');
    const pre = h('pre', 'd-pre'); const code = h('code'); code.textContent = src; pre.appendChild(code);
    const note = h('div', 'd-caption'); note.hidden = true;
    box.append(head, view, note, pre);
    const show = (which) => { view.hidden = which !== 'diagram'; pre.hidden = which !== 'code'; tDiagram.className = which === 'diagram' ? 'on' : ''; tCode.className = which === 'code' ? 'on' : ''; };
    tDiagram.onclick = () => show('diagram'); tCode.onclick = () => show('code');
    const fail = (msg) => { note.hidden = false; note.textContent = msg; tDiagram.disabled = true; show('code'); };
    const draw = () => (mermaidChain = mermaidChain.then(async () => {
      if (!window.mermaid) return fail('Diagram drawing is not included in this file; showing the code.');
      const light = window.DIL_THEME ? window.DIL_THEME === 'light' : matchMedia('(prefers-color-scheme: light)').matches;
      const theme = light ? 'default' : 'dark';
      if (theme !== mermaidTheme) { mermaidTheme = theme; window.mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme, suppressErrorRendering: true }); }
      try { const { svg } = await window.mermaid.render(`dil-mermaid-${++mermaidSeq}`, src); view.innerHTML = svg; }
      catch (e) { fail(`Could not draw this diagram (${String(e?.message || e).split('\n')[0].slice(0, 160)}); showing the code.`); }
    }));
    box.__update = () => {};
    box.__redraw = draw;
    mermaidViews.add(box);
    show('diagram');
    draw();
    return box;
  }
  window.dilMermaid = mermaidView;
  window.dilRedrawMermaid = () => mermaidViews.forEach((b) => (b.isConnected ? b.__redraw() : mermaidViews.delete(b)));

  const imgSrc = (ctx, url) => ctx.block.assets?.[url] || url;
  function img(ctx, im, cls) {
    const i = h('img', cls || 'd-img');
    const remote = im?.content_url || im?.thumbnail_url || im?.url || '';
    i.src = imgSrc(ctx, remote);
    if (i.src !== remote) i.onerror = () => { i.onerror = null; i.src = remote; };
    i.alt = im?.title || '';
    i.loading = 'lazy';
    return i;
  }

  // ---- app blocks: GPT-written HTML/JS apps, run in a sandboxed iframe like ChatGPT does ----
  // Bindings: DIL state passed as globalThis.__bindings; __effect(fn) re-runs fn when they change;
  // callback bindings call back into the DIL block via postMessage.
  const APP_PRELUDE = `<script>(function(){var fx=[];function mk(v){var o={};Object.keys(v||{}).forEach(function(k){var e=v[k];o[k]=e&&e.__cb?function(){parent.postMessage({type:'dil-app-call',name:k,args:JSON.parse(JSON.stringify([].slice.call(arguments)))},'*')}:e;});return o;}
globalThis.__bindings=mk(window.__INIT_BINDINGS__);globalThis.__effect=function(f){fx.push(f);try{f()}catch(e){console.error(e)}};
addEventListener('message',function(e){if(e.source!==parent||!e.data)return;if(e.data.type==='dil-theme'){document.documentElement.style.colorScheme=e.data.scheme;return;}if(e.data.type!=='dil-bindings')return;globalThis.__bindings=mk(e.data.values);fx.forEach(function(f){try{f()}catch(err){console.error(err)}});});
function size(){parent.postMessage({type:'dil-app-size',h:Math.ceil(document.documentElement.scrollHeight)},'*')}addEventListener('load',size);new ResizeObserver(size).observe(document.documentElement);})();<\/script>`;
  const bindValues = (bind) => {
    const out = {};
    for (const [k, e] of Object.entries(bind || {})) out[k] = e?.__appBlockBindEntry === 'callback' ? { __cb: true } : e?.__appBlockBindEntry === 'value' ? safeParse(e.value) : e;
    return out;
  };
  const safeParse = (s) => { try { return JSON.parse(s); } catch { return s; } };
  window.addEventListener('message', (e) => {
    const f = [...document.querySelectorAll('iframe.d-app')].find((x) => x.contentWindow === e.source);
    if (!f || !e.data) return;
    if (e.data.type === 'dil-app-size') f.style.height = Math.min(Math.max(e.data.h, 60), 4000) + 'px';
    if (e.data.type === 'dil-app-call') { const cb = f.__bind?.[e.data.name]; if (cb?.__appBlockBindEntry === 'callback') cb.value(...(e.data.args || [])); }
  });
  function appBlock(w, p, ctx) {
    const wrap = h('div', 'd-app-wrap');
    if (w.data?.title) { const t = h('div', 'd-caption'); t.textContent = w.data.title; wrap.appendChild(t); }
    const f = h('iframe', 'd-app');
    f.setAttribute('sandbox', 'allow-scripts allow-forms allow-popups allow-modals');
    f.setAttribute('data-self', '');
    f.__bind = p.bind;
    const init = `<script>window.__INIT_BINDINGS__=${JSON.stringify(bindValues(p.bind)).replace(/</g, '\\u003c')}<\/script>`;
    // Same colour scheme as the viewer (apps use light-dark()/prefers-color-scheme like in ChatGPT)
    const scheme = window.DIL_THEME || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
    f.srcdoc = `<!doctype html><html style="color-scheme:${scheme}"><head><meta charset="utf-8"><style>html,body{margin:0;background:transparent;color:CanvasText;font-family:system-ui,sans-serif}</style>${init}${APP_PRELUDE}</head><body>${w.data?.content || ''}</body></html>`;
    f.__update = (nb) => {
      const nf = nb.nodeName === 'IFRAME' ? nb : nb.querySelector?.('iframe');
      if (!nf) return;
      f.__bind = nf.__bind;
      f.contentWindow?.postMessage({ type: 'dil-bindings', values: bindValues(nf.__bind) }, '*');
    };
    wrap.appendChild(f);
    wrap.setAttribute('data-key', 'app:' + p.invocationId);
    return wrap;
  }

  // ---- charts (visualization widget, "recharts-json"): bar, line, area, scatter, pie ----
  const PALETTE = ['#10a37f', '#60a5fa', '#f59e0b', '#a78bfa', '#ef4444', '#14b8a6', '#f472b6', '#94a3b8'];
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  function chartWidget(c) {
    const el = h('div', 'd-card d-chart');
    el.setAttribute('data-self', '');
    el.__update = () => {};
    const data = c.data || [], fdata = c.formattedData || data, series = c.series || [];
    const tip = h('div', 'd-caption d-chart-tip'); tip.textContent = ' ';
    const legend = h('div', 'd-chart-legend');
    const W = 640, H = 300, L = 56, R = 16, T = 16, B = 44;
    let svg = '';
    if (c.chartType === 'pie' || c.chartType === 'donut') {
      const vk = c.valueKey || series[0]?.dataKey || 'value', nk = c.nameKey || 'name';
      const total = data.reduce((s, d) => s + (+d[vk] || 0), 0) || 1;
      let a = -Math.PI / 2; const cx = W / 2, cy = H / 2, r = 120, ir = c.chartType === 'donut' || c.innerRadius ? 70 : 0;
      data.forEach((d, i) => {
        const v = +d[vk] || 0, a2 = a + (v / total) * Math.PI * 2, large = a2 - a > Math.PI ? 1 : 0;
        const p = (rad, ang) => `${(cx + rad * Math.cos(ang)).toFixed(1)},${(cy + rad * Math.sin(ang)).toFixed(1)}`;
        const path = ir ? `M${p(r, a)} A${r},${r} 0 ${large} 1 ${p(r, a2)} L${p(ir, a2)} A${ir},${ir} 0 ${large} 0 ${p(ir, a)}Z` : `M${cx},${cy} L${p(r, a)} A${r},${r} 0 ${large} 1 ${p(r, a2)}Z`;
        svg += `<path d="${path}" fill="${PALETTE[i % PALETTE.length]}" data-tip="${esc(`${d[nk]}: ${fdata[i]?.[vk] ?? v} (${Math.round((v / total) * 100)}%)`)}"/>`;
        a = a2;
        legend.insertAdjacentHTML('beforeend', `<span><i style="background:${PALETTE[i % PALETTE.length]}"></i>${esc(d[nk])}</span>`);
      });
    } else {
      const xk = c.xKey; const axis = (c.axes || []).find((x) => x.dimension === 'y');
      const vals = data.flatMap((d) => series.map((s) => +d[s.dataKey])).filter((v) => !isNaN(v));
      let lo = c.yAxisMin ?? axis?.domain?.[0] ?? Math.min(0, ...vals), hi = c.yAxisMax ?? axis?.domain?.[1] ?? Math.max(...vals);
      if (hi === lo) hi = lo + 1;
      let ticks = axis?.ticks;
      if (!ticks) { // round tick values: step 1/2/2.5/5 × 10^n, about 5 ticks
        const raw = (hi - lo) / 4, mag = 10 ** Math.floor(Math.log10(raw || 1)), step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || raw;
        lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
        ticks = []; for (let v = lo; v <= hi + step / 2; v += step) ticks.push({ value: v, label: String(+v.toFixed(6)) });
      }
      const sy = (v) => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
      const numericX = c.chartType === 'scatter' && data.every((d) => typeof d[xk] === 'number');
      const xs = numericX ? data.map((d) => d[xk]) : null, xlo = numericX ? Math.min(...xs) : 0, xhi = numericX ? Math.max(...xs) : 1;
      const band = (W - L - R) / Math.max(1, data.length);
      const sx = (i) => (numericX ? L + ((data[i][xk] - xlo) / (xhi - xlo || 1)) * (W - L - R) : L + band * i + band / 2);
      for (const t of ticks) svg += `<line x1="${L}" x2="${W - R}" y1="${sy(t.value)}" y2="${sy(t.value)}" stroke="currentColor" opacity=".12"/><text x="${L - 8}" y="${sy(t.value) + 4}" text-anchor="end" font-size="11" fill="currentColor" opacity=".6">${esc(t.label)}</text>`;
      const xticks = numericX ? data.map((d, i) => [sx(i), fdata[i]?.[xk] ?? d[xk]]) : data.map((d, i) => [sx(i), d[xk]]);
      const every = Math.ceil(xticks.length / 12);
      xticks.forEach(([x, lab], i) => { if (i % every === 0) svg += `<text x="${x}" y="${H - B + 18}" text-anchor="middle" font-size="11" fill="currentColor" opacity=".6">${esc(lab)}</text>`; });
      if (c.xAxisLabel) svg += `<text x="${(L + W - R) / 2}" y="${H - 6}" text-anchor="middle" font-size="11" fill="currentColor" opacity=".5">${esc(c.xAxisLabel)}</text>`;
      series.forEach((s, si) => {
        const col = s.color || PALETTE[si % PALETTE.length];
        legend.insertAdjacentHTML('beforeend', `<span><i style="background:${col}"></i>${esc(s.label || s.dataKey)}</span>`);
        const t = (i) => esc(`${data[i][xk]} · ${s.label || s.dataKey}: ${fdata[i]?.[s.dataKey] ?? data[i][s.dataKey]}`);
        if (c.chartType === 'bar') {
          const bw = (band * 0.7) / series.length;
          data.forEach((d, i) => { const v = +d[s.dataKey]; if (isNaN(v)) return; const x = L + band * i + band * 0.15 + bw * si, y = sy(Math.max(v, lo)), y0 = sy(Math.max(lo, 0)); svg += `<rect x="${x.toFixed(1)}" y="${Math.min(y, y0).toFixed(1)}" width="${Math.max(1, bw - 2).toFixed(1)}" height="${Math.abs(y0 - y).toFixed(1)}" rx="3" fill="${col}" data-tip="${t(i)}"/>`; });
        } else {
          const pts = data.map((d, i) => [sx(i), sy(+d[s.dataKey])]).filter(([, y]) => !isNaN(y));
          if (c.chartType !== 'scatter') {
            if (c.chartType === 'area') svg += `<polygon points="${pts[0][0]},${sy(Math.max(lo, 0))} ${pts.map((p) => p.join(',')).join(' ')} ${pts[pts.length - 1][0]},${sy(Math.max(lo, 0))}" fill="${col}" opacity=".15"/>`;
            svg += `<polyline points="${pts.map((p) => p.map((n) => n.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="${col}" stroke-width="2.5" stroke-linejoin="round"/>`;
          }
          data.forEach((d, i) => { const v = +d[s.dataKey]; if (!isNaN(v)) svg += `<circle cx="${sx(i).toFixed(1)}" cy="${sy(v).toFixed(1)}" r="${c.chartType === 'scatter' ? 5 : 3.5}" fill="${col}" data-tip="${t(i)}"/>`; });
        }
      });
    }
    const box = h('div');
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block;color:var(--fg)">${svg}</svg>`;
    box.onmouseover = (e) => { const t = e.target.getAttribute?.('data-tip'); if (t) { tip.textContent = t; e.target.style.opacity = '.75'; } };
    box.onmouseout = (e) => { if (e.target.getAttribute?.('data-tip')) e.target.style.opacity = ''; };
    el.append(box, legend, tip);
    return el;
  }

  // Map widget: tiles need the network, so show the places with coordinates and map links.
  function mapWidget(d) {
    const el = h('div', 'd-card d-map');
    const pts = d.points || [];
    if (pts.length > 1) {
      const lats = pts.map((p) => p.latitude), lons = pts.map((p) => p.longitude);
      const [a, b, c2, e] = [Math.min(...lats), Math.max(...lats), Math.min(...lons), Math.max(...lons)];
      const W = 600, H = 220, P = 24, sx = (x) => P + ((x - c2) / (e - c2 || 1)) * (W - 2 * P), sy = (y) => H - P - ((y - a) / (b - a || 1)) * (H - 2 * P);
      const box = h('div');
      box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block;background:var(--surface2);border-radius:12px">${pts.map((p, i) => `<circle cx="${sx(p.longitude)}" cy="${sy(p.latitude)}" r="6" fill="${PALETTE[i % PALETTE.length]}"/><text x="${sx(p.longitude) + 9}" y="${sy(p.latitude) + 4}" font-size="12" fill="currentColor">${esc(p.name)}</text>`).join('')}</svg>`;
      el.appendChild(box);
    }
    for (const p of pts) {
      const row = h('div', 'd-row');
      const a = h('a', 'd-link'); a.href = `https://www.openstreetmap.org/?mlat=${p.latitude}&mlon=${p.longitude}#map=16/${p.latitude}/${p.longitude}`; a.target = '_blank'; a.rel = 'noopener'; a.textContent = `${p.icon || '📍'} ${p.name}`;
      const meta = h('span', 'd-caption'); meta.textContent = [p.category, p.address, `${(+p.latitude).toFixed(4)}, ${(+p.longitude).toFixed(4)}`].filter(Boolean).join(' · ');
      row.append(a, meta); el.appendChild(row);
    }
    return el;
  }

  // ---- stock chart from resolved data, with its own range selector ----
  function stockChart(st) {
    const el = h('div', 'd-card d-stock');
    el.setAttribute('data-self', '');
    if (!st?.timeframe_configs) { el.textContent = st?.fallback_summary || 'Stock chart (no data in export)'; return el; }
    const ranges = (st.timeframe_order || Object.keys(st.timeframe_configs)).filter((r) => st.timeframe_configs[r]?.chart?.data?.length);
    let range = ranges.includes(st.default_range) ? st.default_range : ranges[0];
    const head = h('div', 'd-stock-head');
    const name = h('div', 'd-title'); name.dataset.size = 'md'; name.textContent = st.asset_display_name || '';
    const price = h('div', 'd-title'); price.dataset.size = '2xl'; price.textContent = st.current_price_text || '';
    const status = h('div', 'd-caption'); status.textContent = [st.price_status_text, st.market_status].filter((x) => typeof x === 'string').join(' · ');
    head.append(name, price, status);
    const chart = h('div');
    const seg = h('div', 'd-seg');
    const hover = h('div', 'd-caption');
    const draw = () => {
      const data = st.timeframe_configs[range].chart.data;
      const W = 600, H = 200, xs = data.map((_, i) => (i / Math.max(1, data.length - 1)) * W);
      const vals = data.map((d) => d.close), lo = Math.min(...vals), hi = Math.max(...vals), sy = (v) => H - 10 - ((v - lo) / (hi - lo || 1)) * (H - 20);
      const up = vals[vals.length - 1] >= vals[0], col = up ? '#22c55e' : '#ef4444';
      const pts = data.map((d, i) => `${xs[i].toFixed(1)},${sy(d.close).toFixed(1)}`).join(' ');
      chart.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block"><polyline points="${pts}" fill="none" stroke="${col}" stroke-width="2"/><polygon points="0,${H} ${pts} ${W},${H}" fill="${col}" opacity=".08"/></svg>`;
      const svg = chart.firstChild;
      svg.onmousemove = (e) => { const r = svg.getBoundingClientRect(); const i = Math.round(((e.clientX - r.left) / r.width) * (data.length - 1)); const d = data[Math.max(0, Math.min(data.length - 1, i))]; hover.textContent = `${d.formatted} · ${d.price_formatted || d.close}`; };
      seg.replaceChildren(...ranges.map((r) => { const b = h('button'); b.textContent = r; if (r === range) b.className = 'on'; b.onclick = () => { range = r; draw(); }; return b; }));
      hover.textContent = `${data[0].formatted} – ${data[data.length - 1].formatted}`;
    };
    el.append(head, chart, hover, seg);
    if (ranges.length) draw();
    return el;
  }

  // Controlled by activeIndex/onChange when GPT wires them; otherwise keeps its own position.
  function carousel(p, children, ctx) {
    const el = h('div', 'd-carousel');
    const track = h('div', 'd-carousel-track');
    const itemWidths = [];
    for (const c of topLevel(children)) {
      const w = typeof c === 'object' && c.props?.width != null ? px(c.props.width) : '100%';
      itemWidths.push(w);
      const d = toDom(c, ctx); if (!d) continue;
      if (d.nodeType === 1) { d.classList.add('d-carousel-item'); d.style.flex = `0 0 ${w}`; d.style.width = ''; }
      track.appendChild(d);
    }
    const count = track.children.length;
    const key = 'carousel' + ctx.radioSeq.c++;
    const active = Math.max(0, Math.min(count - 1, p.onChange ? (p.activeIndex ?? 0) : (ctx.ui[key] ?? 0)));
    track.style.transform = `translateX(calc(${-active} * (${itemWidths[0] || '100%'} + 12px)))`;
    [...track.children].forEach((it, k) => it.classList.toggle('on', k === active));
    el.appendChild(track);
    if (p.showArrows !== false && count > 1) {
      const prev = h('button', 'd-button d-carousel-prev'); prev.textContent = '‹';
      const next = h('button', 'd-button d-carousel-next'); next.textContent = '›';
      const go = (d) => {
        const n = Math.max(0, Math.min(count - 1, active + d));
        if (p.onChange) p.onChange(n); else { ctx.ui[key] = n; ctx.rerender(); }
      };
      prev.onclick = () => go(-1); next.onclick = () => go(1);
      prev.disabled = active === 0; next.disabled = active === count - 1;
      el.append(prev, next);
    }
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
        if (v == null || typeof v === 'function' || typeof v === 'object' || k === 'key' || k === 'children') continue;
        if (tag === 'svg' && k === 'size') { el.setAttribute('width', v); el.setAttribute('height', v); continue; }
        el.setAttribute(svgAttr(k), String(v));
      }
      for (const [k, v] of Object.entries(p)) if (typeof v === 'function' && /^on[A-Z]/.test(k)) el.addEventListener(k.slice(2).toLowerCase(), () => v());
      if (tag === 'svg') { el.style.maxWidth = '100%'; el.style.display = 'block'; if (!p.fill) el.setAttribute('fill', 'currentColor'); }
      return appendChildren(el, children, { ...ctx, inSvg: true });
    }

    const el = element(node, tag, p, children, ctx);
    if (el && el.nodeType === 1 && p.key != null && !el.hasAttribute('data-key')) el.setAttribute('data-key', String(p.key));
    return el;
  }

  function element(node, tag, p, children, ctx) {
    const kids = (el, c = ctx) => appendChildren(el, children, c);
    let el;
    switch (tag) {
      case 'card': el = h('div', 'd-card'); boxStyle(el, p); return kids(el);
      case 'box': case 'col': case 'grid-item': case 'carousel-item': el = h('div', 'd-box'); boxStyle(el, p); if (p.span) el.style.gridColumn = `span ${p.span}`; if (p.rowSpan) el.style.gridRow = `span ${p.rowSpan}`; return kids(el);
      case 'row': el = h('div', 'd-row'); boxStyle(el, p); return kids(el);
      case 'grid': el = h('div', 'd-grid'); el.style.gridTemplateColumns = typeof p.columns === 'number' ? `repeat(${p.columns}, minmax(0,1fr))` : (p.columns || 'repeat(2,1fr)'); el.style.gap = space(p.gap ?? 2); return kids(el);
      case 'spacer': return h('div', 'd-spacer');
      case 'divider': el = h('hr', 'd-divider'); if (p.color) el.style.borderColor = color(p.color); return el;
      case 'text': el = h('p', 'd-text'); textStyle(el, p); return kids(el);
      case 'title': el = h('div', 'd-title'); el.dataset.size = p.size || 'md'; textStyle(el, { ...p, size: undefined }); return kids(el);
      case 'caption': el = h('div', 'd-caption'); textStyle(el, p); return kids(el);
      case 'bold': return kids(h('strong'));
      case 'italic': return kids(h('em'));
      case 'underline': return kids(h('u'));
      case 'strikethrough': return kids(h('s'));
      case 'code': return kids(h('code', 'd-code'));
      case 'blockquote': return kids(h('blockquote', 'd-quote'));
      case 'label': el = h('div', 'd-label'); textStyle(el, p); return kids(el);
      case 'badge': el = h('span', 'd-badge'); el.style.setProperty('--c', color(p.color || 'secondary')); return kids(el);
      case 'icon': return icon(p.name, p.size, p.color);
      case 'favicon': { el = h('span', 'd-favicon'); let host = ''; try { host = new URL(p.url).hostname.replace(/^www\./, ''); } catch { host = String(p.url || '?'); } el.textContent = host[0]?.toUpperCase() || '?'; el.title = host; const n = ICON_SIZE[p.size] || 16; el.style.width = el.style.height = n + 'px'; el.style.fontSize = Math.round(n * 0.62) + 'px'; return el; }
      case 'math': return mathEl(p.value ?? children.join(''), p.block);
      case 'list': el = h(p.marker === 'number' || p.marker === 'decimal' ? 'ol' : 'ul', 'd-list'); if (p.marker === 'none' || p.marker === 'check') el.style.listStyle = 'none'; if (p.gap != null) el.style.gap = space(p.gap); return kids(el);
      case 'list-item': return kids(h('li'));
      case 'table': { const wrap = h('div', 'd-table'); const t = h('table'); wrap.appendChild(t); kids(t); return wrap; }
      case 'table-row': return kids(h('tr'));
      case 'table-cell': el = h(p.header ? 'th' : 'td'); if (p.align) el.style.textAlign = p.align === 'end' ? 'right' : p.align === 'start' ? 'left' : p.align; return kids(el);
      case 'button': el = h('button', 'd-button'); el.type = p.submit ? 'submit' : 'button'; el.dataset.variant = p.variant || 'solid'; if (p.size) el.dataset.size = p.size; if (p.block) el.style.width = '100%'; el.disabled = !!p.disabled;
        if (p.onClick) el.onclick = (e) => { if (!p.submit) e.preventDefault(); p.onClick(); }; return kids(el);
      case 'pressable': el = h('div', 'd-pressable'); boxStyle(el, p); if (p.disabled) el.dataset.disabled = ''; if (p.onClick && !p.disabled) el.onclick = () => p.onClick(); return kids(el);
      case 'checkbox': { el = h('label', 'd-check'); const i = h('input'); i.type = 'checkbox'; i.checked = !!(p.checked ?? p.defaultChecked); if (p.checked === undefined) i.setAttribute('data-uncontrolled', ''); i.disabled = !!p.disabled; i.onchange = (e) => p.onChange?.(e.currentTarget.checked); el.appendChild(i);
        const body = h('div'); if (p.lineThrough && i.checked) body.style.textDecoration = 'line-through'; el.appendChild(kids(body)); return el; }
      case 'radio-group': el = h('div', 'd-radio-group'); el.style.flexDirection = p.direction === 'row' ? 'row' : 'column'; return kids(el, { ...ctx, radio: { value: p.value, onChange: p.onChange, name: `r${ctx.blockId}-${ctx.radioSeq.n++}` } });
      case 'radio': { el = h('label', 'd-check'); const i = h('input'); i.type = 'radio'; i.name = ctx.radio?.name || ''; i.checked = ctx.radio?.value === p.value; i.disabled = !!p.disabled; i.onchange = () => ctx.radio?.onChange?.(p.value); el.appendChild(i); el.appendChild(kids(h('div'))); return el; }
      case 'segmented-control': { el = h('div', 'd-seg'); for (const o of p.options || []) { const b = h('button'); b.type = 'button'; const v = typeof o === 'object' ? o.value : o; b.textContent = typeof o === 'object' ? o.label : o; if (v === p.value) b.className = 'on'; b.onclick = () => p.onChange?.(v); el.appendChild(b); } return el; }
      case 'select': { el = h('select', 'd-input'); for (const o of p.options || []) { const opt = h('option'); opt.value = typeof o === 'object' ? o.value : o; opt.textContent = typeof o === 'object' ? o.label : o; el.appendChild(opt); } el.value = p.value ?? ''; el.disabled = !!p.disabled; el.onchange = (e) => p.onChange?.(e.currentTarget.value); return el; }
      case 'slider': { el = h('input', 'd-slider'); el.type = 'range'; el.min = p.min ?? 0; el.max = p.max ?? 100; el.step = p.step ?? 1; el.value = p.value ?? p.defaultValue ?? 0; el.disabled = !!p.disabled; el.oninput = (e) => p.onChange?.(Number(e.currentTarget.value)); return el; }
      case 'input': { el = h('input', 'd-input'); el.type = p.inputType || 'text'; el.placeholder = p.placeholder || ''; el.value = p.value ?? p.defaultValue ?? ''; if (p.value === undefined) el.setAttribute('data-uncontrolled', ''); el.disabled = !!p.disabled; el.required = !!p.required; if (p.invalid) el.dataset.invalid = '';
        el.oninput = (e) => p.onChange?.(e.currentTarget.value); return el; }
      case 'textarea': { el = h('textarea', 'd-input'); el.placeholder = p.placeholder || ''; el.rows = p.rows || 3; el.value = p.value ?? p.defaultValue ?? ''; if (p.value === undefined) el.setAttribute('data-uncontrolled', ''); el.disabled = !!p.disabled; el.oninput = (e) => p.onChange?.(e.currentTarget.value); return el; }
      case 'date-picker': { el = h('input', 'd-input'); el.type = 'date'; el.value = p.value ?? ''; el.oninput = (e) => p.onChange?.(e.currentTarget.value || null); return el; }
      case 'form': el = h('form', 'd-box'); boxStyle(el, p); el.onsubmit = (e) => { e.preventDefault(); if (p.onSubmit) p.onSubmit(); else toast('Offline copy: in ChatGPT this form would send its answers.'); }; return kids(el);
      case 'popover': el = h('details', 'd-popover'); return kids(el);
      case 'popover-trigger': return kids(h('summary'));
      case 'popover-content': return kids(h('div', 'd-card d-popover-body'));
      case 'carousel': return carousel(p, children, ctx);
      case '__chatgptClientDefinedWidget': {
        const w = ctx.block.widgets?.[p.invocationId];
        if (w?.category === 'app_block') return appBlock(w, p, ctx);
        if (w?.category === 'visualization' && w.data?.content) { el = chartWidget(w.data.content); el.setAttribute('data-key', 'w:' + p.invocationId); return el; }
        if (w?.category === 'map') { el = mapWidget(w.data || {}); el.setAttribute('data-key', 'w:' + p.invocationId); return el; }
        if (w?.category === 'code_block' && /^mermaid$/i.test(w.data?.language || '') && w.data?.content) { el = mermaidView(w.data.content); el.setAttribute('data-key', 'w:' + p.invocationId); return el; }
        el = h('div', 'd-writing'); el.dataset.kind = w?.category === 'code_block' ? 'code' : 'writing';
        const head = h('div', 'd-writing-head');
        const label = h('span'); label.textContent = w?.category === 'code_block' ? (w.data?.language || 'code') : (w?.data?.title || 'Writing'); head.appendChild(label);
        const copy = h('button', 'd-button'); copy.dataset.variant = 'ghost'; copy.textContent = 'Copy'; copy.onclick = () => { navigator.clipboard?.writeText(w?.data?.content ?? ''); toast('Copied to clipboard'); }; head.appendChild(copy);
        el.appendChild(head);
        const pre = h('pre'); const code = h('code'); code.textContent = w?.data?.content ?? '(widget content not found)'; pre.appendChild(code); el.appendChild(pre);
        if (w?.category === 'code_block') highlight(code, w.data?.language);
        el.setAttribute('data-key', 'w:' + p.invocationId);
        return el;
      }
      case '@Link': { el = h('a', 'd-link'); el.href = node.state?.url || p.url || p.href || '#'; el.target = '_blank'; el.rel = 'noopener'; if (children.length) return kids(el); el.textContent = node.state?.title || node.state?.url || 'link'; return el; }
      case '@Entity': { el = h('span', 'd-entity'); el.textContent = children.length ? '' : (node.state?.value || p.value || ''); el.title = [p.category, p.location].filter(Boolean).join(' · ').replace(/_/g, ' '); return children.length ? kids(el) : el; }
      case '@AsyncImage': {
        const st = node.state || {};
        el = h('div', 'd-imgframe');
        el.style.aspectRatio = String(st.frame_aspect_ratio || p.aspectRatio || '16:9').replace(':', '/');
        if (p.maxWidth || st.frame_max_width) el.style.maxWidth = px(p.maxWidth || st.frame_max_width);
        el.style.borderRadius = radius(p.radius || st.presentation?.radius || 'lg');
        const im = st.images?.[0];
        if (im) { const i = img(ctx, im); i.style.objectFit = p.fit || st.image_fit || 'cover'; el.appendChild(i); if (im.url) { el.title = im.title || im.url; el.onclick = () => window.open(im.url, '_blank', 'noopener'); } }
        else { el.classList.add('d-imgmissing'); el.textContent = `Image: ${[].concat(p.query || '').join(', ')}`; }
        return el;
      }
      case '@AsyncImageGroup': {
        const st = node.state || {};
        el = h('div', 'd-imggroup'); el.dataset.layout = st.layout || p.layout || 'grid';
        const bento = el.dataset.layout === 'bento';
        if (bento) el.style.gridAutoRows = st.item_height || '140px'; // ChatGPT: large first image, small ones beside it
        for (const im of st.images || []) { const f = h('div', 'd-imgframe'); if (!bento) f.style.aspectRatio = String(st.aspect_ratio || p.aspectRatio || '4:3').replace(':', '/'); f.appendChild(img(ctx, im)); if (im.url) { f.title = im.title || im.url; f.onclick = () => window.open(im.url, '_blank', 'noopener'); } el.appendChild(f); }
        return el;
      }
      case '@Cite': {
        el = h('span', 'd-cite');
        for (const it of node.state?.items || []) { const a = h('a'); a.href = it.url; a.target = '_blank'; a.rel = 'noopener'; let label = it.source_label || it.source_name; try { label ||= new URL(it.url).hostname.replace(/^www\./, ''); } catch { label ||= 'source'; } a.textContent = label; a.title = it.title || it.url; el.appendChild(a); }
        if (!el.childNodes.length) el.textContent = 'source';
        return el;
      }
      case '@StockChart': { el = stockChart(node.state); el.setAttribute('data-key', 'stock:' + (p.ticker || '')); el.__update = () => {}; return el; }
      case '@DisplayAutomation': {
        const st = node.state; if (!st?.title) return null;
        el = h('div', 'd-card d-row d-automation');
        const em = h('span'); em.textContent = st.emoji || '⏰'; em.style.fontSize = '22px';
        const txt = h('div', 'd-box'); txt.style.flex = '1';
        const t = h('div', 'd-title'); t.dataset.size = 'sm'; t.textContent = st.title;
        const c = h('div', 'd-caption'); c.textContent = ['Scheduled task', st.schedule_label, st.compact_schedule_label, st.status].filter(Boolean).join(' · ');
        txt.append(t, c);
        const a = h('a', 'd-button'); a.dataset.variant = 'outline'; a.href = st.url || '#'; a.target = '_blank'; a.rel = 'noopener'; a.textContent = st.open_label || 'Open';
        el.append(em, txt, a);
        return el;
      }
      case '@FileCite': {
        const st = node.state; if (!st?.file_name) return null;
        el = h('span', 'd-cite'); const a = h('a'); a.textContent = st.file_name; a.title = [p.line_range_start != null ? `lines ${p.line_range_start}–${p.line_range_end}` : '', st.file_action_payload?.snippet || ''].filter(Boolean).join('\n');
        const local = ctx.block.fileLinks?.[st.file_id]; if (local) { a.href = local; a.target = '_blank'; }
        el.appendChild(a); return el;
      }
      case '@MemoryCite': return null;
      default: el = h('div', 'd-unknown'); el.dataset.tag = tag; return kids(el);
    }
  }

  window.mountDilBlock = mountBlock;

  window.renderDilBlocks = function (blocks, root) {
    for (const b of blocks) {
      const sec = document.createElement('section'); sec.className = 'msg';
      const hd = document.createElement('div'); hd.className = 'msg-head'; hd.textContent = `${b.chat} · ${b.id}`; sec.appendChild(hd);
      const body = document.createElement('div'); body.className = 'msg-body'; sec.appendChild(body);
      root.appendChild(sec);
      try { mountBlock(body, b); } catch (e) { body.textContent = 'RENDER ERROR: ' + e; body.style.color = '#ef4444'; }
    }
  };
})();
