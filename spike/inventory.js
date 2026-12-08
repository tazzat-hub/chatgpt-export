// Inventory: tags used (with prop names), resolved components, and componentResults shapes.
const fs = require('fs'); const { buildTree, withModules } = require('../tools/dil-node'); const { moduleDeclarations } = require('../tools/source-md');
const tags = {}; const resolvedKinds = {};
const walk = (n) => { if (typeof n !== 'object') return; const t = (tags[n.tag] ||= { n: 0, props: new Set() }); t.n++; Object.keys(n.props).forEach((k) => t.props.add(k)); n.children.forEach(walk); };
for (const f of process.argv.slice(2)) for (const { body } of Object.values(JSON.parse(fs.readFileSync(f, 'utf8')))) for (const node of Object.values(body.mapping)) {
  const m = node.message; const d = m?.metadata?.model_dil_v2; if (!d?.code) continue;
  const text = m.content.parts.filter((p) => typeof p === 'string').join('\n');
  try { buildTree(withModules(d, moduleDeclarations(text))).forEach(walk); } catch (e) { console.log('ERR', m.id, e.message); }
  for (const [k, v] of Object.entries(d.appData?.opGenui?.componentResults || {})) { const key = v.componentName || v.type || Object.keys(v).join('|'); (resolvedKinds[key] ||= []).push(JSON.stringify(v).slice(0, 300)); }
  for (const x of d.code.matchAll(/__dil\.jsx\(([A-Z][\w.]*)/g)) (tags['fn:' + x[1]] ||= { n: 0, props: new Set() }).n++;
}
for (const [t, v] of Object.entries(tags).sort()) console.log(t.padEnd(28), String(v.n).padStart(4), [...v.props].join(','));
console.log('\n=== componentResults kinds');
for (const [k, v] of Object.entries(resolvedKinds)) console.log(k, v.length, '\n   ', v[0]);
