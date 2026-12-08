// Node-side helpers for ChatGPT generative-UI blocks (metadata.model_dil_v2):
// build the initial component tree, find top-level UI elements, and serialize SVG diagrams.
//
// NOTE: runs model-generated JS in a Node vm context. Acceptable for local tooling on your own
// chats; the browser extension runs it in a sandboxed page instead.
const vm = require('vm');

const FRAG = '#fragment';
const TEXT_TAGS = new Set(['text', 'title', 'caption', 'bold', 'italic', 'code', 'divider', 'spacer', 'table', 'list', 'math', 'blockquote', 'label', 'icon', 'badge']);

function buildTree(dil) {
  let tree = null;
  const results = dil.appData?.opGenui?.componentResults || {};
  const resolved = (name) => (props) => ({ tag: '@' + name, props: props || {}, children: [].concat(props?.children ?? []), state: results[props?.__resolutionId]?.state ?? null });
  const __dil = { Fragment: FRAG, jsx: (tag, props, ...children) => (typeof tag === 'function' ? tag({ ...(props || {}), children }) : { tag, props: props || {}, children }) };
  const DIL = {
    render: (n) => { tree = n; }, useConstants: () => dil.constants, useAppData: (sel) => sel(dil.appData || {}),
    useState: (init) => [typeof init === 'function' ? init() : init, () => {}], useMemo: (f) => f(), useEffect: () => {}, useRef: (v) => ({ current: v }),
  };
  const sandbox = { __dil, DIL, GenUI: { copy() {}, sendMessage() {}, openUrl() {} } };
  for (const n of ['Link', 'AsyncImage', 'AsyncImageGroup', 'Cite', 'FileCite', 'MemoryCite', 'DisplayAutomation']) sandbox[n] = resolved(n);
  vm.runInContext(dil.code, vm.createContext(sandbox), { timeout: 2000 });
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

// Top-level positions (same order runtime.js uses for block.only) of elements that are UI,
// i.e. not plain prose/tables that Markdown already represents.
function uiItems(nodes) {
  const items = [];
  nodes.forEach((n, index) => {
    if (typeof n === 'string' || TEXT_TAGS.has(n.tag) || n.tag.startsWith('@') || n.tag === '__chatgptClientDefinedWidget') return;
    items.push({ index, node: n });
  });
  return items;
}

const hasHandlers = (n) => typeof n === 'object' && (Object.values(n.props).some((v) => typeof v === 'function') || n.children.some(hasHandlers));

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

module.exports = { buildTree, uiItems, hasHandlers, findSvgs, svgString };
