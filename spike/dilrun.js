// Spike: execute every compiled DIL block (model_dil_v2.code) with a recording shim.
// Proves the runtime surface is small and catalogs props per component.
// Usage: node dilrun.js raw/raw_two.json raw/raw_portfolio.json
const fs = require('fs');
const vm = require('vm');

const tagProps = {}, tagSample = {}, globalsSeen = new Set();
let ok = 0, fail = 0; const failures = [];

function runBlock(dil) {
  let tree = null;
  const hooks = [];
  const record = (tag, props, children) => {
    const t = typeof tag === 'string' ? tag : (tag === FRAG ? '#fragment' : 'fn');
    tagProps[t] = tagProps[t] || {};
    for (const [k, v] of Object.entries(props || {})) tagProps[t][k] = typeof v;
    if (!tagSample[t]) tagSample[t] = JSON.stringify({ props, children: children.map(c => typeof c === 'object' && c ? `<${c.tag}>` : c) }, (k, v) => typeof v === 'function' ? 'ƒ' : v).slice(0, 400);
  };
  const FRAG = Symbol('frag');
  const __dil = {
    Fragment: FRAG,
    jsx: (tag, props, ...children) => { record(tag, props, children); return { tag: typeof tag === 'string' ? tag : '#fragment', props, children }; },
  };
  const DIL = {
    render: (fnOrNode) => { tree = typeof fnOrNode === 'function' ? fnOrNode() : fnOrNode; },
    useConstants: () => dil.constants,
    useAppData: (sel) => sel(dil.appData || {}),
    useState: (init) => { const v = typeof init === 'function' ? init() : init; hooks.push(v); return [v, () => {}]; },
  };
  const ctx = vm.createContext(new Proxy({ __dil, DIL, GenUI: { copy() {} }, console: { log() {} } }, {
    has: () => true,
    get: (t, k) => { if (k in t) return t[k]; if (typeof k === 'string' && !(k in globalThis)) globalsSeen.add(k); return globalThis[k]; },
  }));
  // __dil.jsx(() => ...) is how the root is passed: a component function
  __dil.jsx = ((orig) => (tag, props, ...children) => typeof tag === 'function' ? tag(props || {}) : orig(tag, props, ...children))(__dil.jsx);
  vm.runInContext(dil.code, ctx, { timeout: 1000 });
  return tree;
}

for (const file of process.argv.slice(2)) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const { body } of Object.values(data)) {
    for (const n of Object.values(body.mapping)) {
      const dil = n.message?.metadata?.model_dil_v2;
      if (!dil?.code) continue;
      try { const t = runBlock(dil); if (!t) throw new Error('no tree'); ok++; }
      catch (e) { fail++; failures.push(`${body.title} ${n.message.id}: ${String(e).slice(0, 200)}`); }
    }
  }
}
console.log({ executed: ok, failed: fail });
failures.slice(0, 10).forEach(f => console.log(' FAIL', f));
console.log('unknown globals referenced:', [...globalsSeen]);
console.log('\n-- components and props');
for (const t of Object.keys(tagProps).sort()) console.log(`${t}: ${Object.keys(tagProps[t]).join(', ')}`);
console.log('\n-- samples');
for (const t of ['table', 'list', 'icon', 'math', '__chatgptClientDefinedWidget', 'title', 'text', 'radio', 'slider', 'select', 'popover', 'form', 'image', 'link', 'label', 'input', 'textarea'])
  if (tagSample[t]) console.log(`\n# ${t}\n${tagSample[t]}`);
