// Print props and resolved state of a component kind. Usage: node spike/state.js raw.json Kind [chars] [max]
const fs = require('fs');
const { buildTree, withModules } = require('../tools/dil-node');
const { moduleDeclarations } = require('../tools/source-md');
const [, , file, kind, n = 1500, max = 2] = process.argv;
let shown = 0;
const walk = (node, id) => {
  if (typeof node !== 'object' || shown >= Number(max)) return;
  if (node.tag === '@' + kind) {
    shown++;
    const { children, ...props } = node.props;
    console.log(`--- ${id} props ${JSON.stringify(props).slice(0, 300)}\n state keys ${Object.keys(node.state || {})}\n ${JSON.stringify(node.state).slice(0, Number(n))}`);
  }
  node.children.forEach((c) => walk(c, id));
};
for (const { body } of Object.values(JSON.parse(fs.readFileSync(file, 'utf8')))) for (const node of Object.values(body.mapping)) {
  const m = node.message; const d = m?.metadata?.model_dil_v2; if (!d?.code) continue;
  const text = m.content.parts.filter((p) => typeof p === 'string').join('\n');
  try { buildTree(withModules(d, moduleDeclarations(text)), { extraComponents: [kind] }).forEach((x) => walk(x, m.id.slice(0, 8))); } catch (e) { /* skip */ }
}
