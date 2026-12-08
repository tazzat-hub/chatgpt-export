// Helpers for ChatGPT generative-UI blocks (metadata.model_dil_v2), shared by the Node CLI and the
// extension: build the initial component tree, find top-level UI elements, serialize SVG diagrams.
//
// buildTree runs model-generated JS. The Node CLI passes a vm runner (tools/run-node.js); the
// extension runs this inside its sandboxed page, where the default Function runner is used.
const { makeTick } = require('./guard');
const runWithFunction =(code, globals) => { const names = Object.keys(globals); return new Function(...names, code)(...names.map((n) => globals[n])); };

const FRAG = '#fragment';
const TEXT_TAGS = new Set(['text', 'title', 'caption', 'bold', 'italic', 'code', 'divider', 'spacer', 'table', 'list', 'math', 'blockquote', 'label', 'icon', 'badge']);

// Server-resolved components (their data is in appData.opGenui.componentResults). The compiled code
// wraps each use in __dilSafe, so a missing one silently renders nothing: always define every name
// the message lists in requiredComponents.
const RESOLVED = ['Link', 'AsyncImage', 'AsyncImageGroup', 'Cite', 'FileCite', 'MemoryCite', 'DisplayAutomation', 'Entity', 'StockChart'];
const resolvedNames = (dil, extra = []) => [...new Set([...RESOLVED, ...(dil.requiredComponents || []), ...extra])].filter((n) => /^[A-Z][\w$]*$/.test(n));

function buildTree(dil, { extraComponents = [], run = runWithFunction } = {}) {
  let tree = null;
  const results = dil.appData?.opGenui?.componentResults || {};
  const resolved = (name) => (props) => ({ tag: '@' + name, props: props || {}, children: [].concat(props?.children ?? []), state: results[props?.__resolutionId]?.state ?? null });
  const __dil = { Fragment: FRAG, jsx: (tag, props, ...children) => (typeof tag === 'function' ? tag({ ...(props || {}), children }) : { tag, props: props || {}, children }) };
  const DIL = {
    render: (n) => { tree = n; }, useConstants: () => dil.constants, useAppData: (sel) => sel(dil.appData || {}),
    useState: (init) => [typeof init === 'function' ? init() : init, () => {}], useMemo: (f) => f(), useEffect: () => {}, useRef: (v) => ({ current: v }),
  };
  const noop = () => 0;
  const sandbox = { __dil, DIL, __dilTick: makeTick(2000), GenUI: { copy() {}, sendMessage() {}, openUrl() {}, issueNewTurn() {} }, setTimeout: noop, setInterval: noop, clearTimeout: noop, clearInterval: noop, requestAnimationFrame: noop, cancelAnimationFrame: noop };
  for (const n of resolvedNames(dil, extraComponents)) sandbox[n] = resolved(n);
  run(dil.code, sandbox);
  return normalize(tree);
}

function normalize(n) {
  if (n == null || n === false || n === true) return [];
  if (typeof n === 'string' || typeof n === 'number') return [String(n)];
  if (Array.isArray(n)) return n.flatMap(normalize);
  if (n.tag === FRAG) return n.children.flatMap(normalize);
  const node = { tag: n.tag, props: n.props || {}, children: (n.children || []).flatMap(normalize) };
  if (n.state !== undefined) node.state = n.state;
  return [node];
}

// UI elements in document order, each with its path (child indexes from the top level, same
// flattening runtime.js uses for block.only). Text-level nodes are skipped, but lists, tables and
// quotes are searched, since GPT can place a widget inside a list item.
const CONTAINERS = new Set(['list', 'list-item', 'table', 'table-row', 'table-cell', 'blockquote']);
function uiItems(nodes, prefix = [], items = []) {
  nodes.forEach((n, i) => {
    if (typeof n === 'string' || n.tag.startsWith('@') || n.tag === '__chatgptClientDefinedWidget') return;
    if (CONTAINERS.has(n.tag)) return uiItems(n.children, [...prefix, i], items);
    if (TEXT_TAGS.has(n.tag)) return;
    items.push({ index: prefix.length ? [...prefix, i] : i, node: n });
  });
  return items;
}

// Pair source UI segments with rendered items. Same count: by order. Otherwise align by root tag,
// in order, skipping items that have no segment (e.g. elements GPT wrote inside Markdown).
function pairItems(segs, items) {
  if (segs.length === items.length) return segs.map((_, k) => items[k]);
  let p = 0;
  return segs.map((s) => {
    const q = items.findIndex((it, x) => x >= p && it.node.tag === s.root);
    if (q < 0) return null;
    p = q + 1;
    return items[q];
  });
}

// Re-insert {@module} declarations that the compiled code references but does not define.
function withModules(dil, decls) {
  const missing = decls.filter((d) => {
    const name = (d.code.match(/^(?:const|let|var|function\*?|class|async\s+function)\s+([\w$]+)/) || [])[1];
    return !d.broken && name && !new RegExp(`(?:const|let|var|function|class)\\s+${name.replace(/\$/g, '\\$')}\\b`).test(dil.code);
  });
  if (!missing.length) return dil;
  return { ...dil, code: missing.map((d) => d.code).join(';\n') + ';\n' + dil.code, modulesAdded: missing.length, modulesRepaired: missing.filter((d) => d.repaired).length };
}

// Visible text of an element in its initial state, one line per block, for agents to read
// without running the code. SVG labels are included; control values are shown in brackets.
const BLOCK = new Set(['card', 'box', 'col', 'grid', 'grid-item', 'title', 'text', 'caption', 'label', 'list-item', 'table-row', 'blockquote', 'divider', 'button', 'checkbox', 'radio', 'form', 'popover-content', 'carousel-item']);
function treeText(node, max = 900) {
  let out = '';
  const walk = (n) => {
    if (typeof n !== 'object') { out += n; return; }
    const p = n.props;
    if (BLOCK.has(n.tag)) out += '\n';
    if (n.tag === 'table-cell') out += ' | ';
    if (n.tag === 'row' && n.children.length) out += '\n';
    if (n.tag === 'button') out += n.children.length && n.children.every((c) => c.tag === 'icon') ? `[${n.children.map((c) => c.props.name).join(' ')}` : '[';
    if (n.tag === 'checkbox') out += p.checked ? '[x] ' : '[ ] ';
    if (n.tag === 'slider') out += ` [slider ${p.min ?? 0}–${p.max ?? 100}: ${p.value}] `;
    if (n.tag === 'input' || n.tag === 'textarea') out += ` [input: ${p.value || p.placeholder || ''}] `;
    if (n.tag === 'select' || n.tag === 'segmented-control') out += ` [${n.tag}: ${(p.options || []).map((o) => (typeof o === 'object' ? o.label : o)).join(' / ')} = ${p.value}] `;
    if (n.tag === 'math') out += ` $${p.value}$ `;
    if (n.tag === '@Entity') out += n.state?.value || p.value || '';
    if (n.tag === '@Link' && !n.children.length) out += n.state?.title || '';
    if (n.tag === 'text' && n.children.every((c) => typeof c === 'string') && p.x != null) out += ' '; // svg label
    n.children.forEach(walk);
    if (n.tag === 'button') out += ']';
    if (n.tag === 'row' && n.children.length) out += '\n';
    if (n.tag === 'svg') out += '\n';
    else if (n.tag === 'g' || n.tag === 'text') out += ' ';
  };
  walk(node);
  const lines = out.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l && l !== '|');
  let s = lines.join('\n');
  if (s.length > max) s = s.slice(0, max).replace(/\n[^\n]*$/, '') + '\n…';
  return s;
}

const hasHandlers =(n) => typeof n === 'object' && (Object.values(n.props).some((v) => typeof v === 'function') || n.children.some(hasHandlers));

function findSvgs(n, out = []) {
  if (typeof n !== 'object') return out;
  if (n.tag === 'svg') out.push(n); else n.children.forEach((c) => findSvgs(c, out));
  return out;
}

const KEEP_CASE = new Set(['viewBox', 'patternUnits', 'gradientUnits', 'preserveAspectRatio', 'gradientTransform', 'patternTransform']);
const attr = (k) => (KEEP_CASE.has(k) ? k : k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase()));
const escText = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => escText(s).replace(/"/g, '&quot;');

// Standalone SVG file; currentColor resolves to light text on a dark card like the chat UI.
function svgString(node, { color = '#ececec', background = '#1e1e1e' } = {}) {
  const ser = (n) => {
    if (typeof n !== 'object') return escText(n);
    const attrs = Object.entries(n.props).filter(([k, v]) => v != null && typeof v !== 'function' && typeof v !== 'object' && k !== 'key' && !(n.tag === 'svg' && k === 'size'))
      .map(([k, v]) => ` ${attr(k)}="${escAttr(v)}"`).join('');
    return `<${n.tag}${attrs}>${n.children.map(ser).join('')}</${n.tag}>`;
  };
  const p = { ...node.props };
  const vb = String(p.viewBox || '0 0 100 100').split(/[\s,]+/).map(Number);
  const inner = node.children.map(ser).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${escAttr(p.viewBox || '0 0 100 100')}" width="${vb[2] * 2}" height="${vb[3] * 2}" fill="${escAttr(p.fill || 'currentColor')}" style="color:${color};background:${background};font-family:system-ui,sans-serif">${inner}</svg>`;
}

module.exports = { treeText, resolvedNames, buildTree, uiItems, pairItems, withModules, hasHandlers, findSvgs, svgString };
