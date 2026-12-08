// Print the outline of a message's built component tree. Usage: node spike/tree.js raw.json idPrefix [depth]
const fs = require('fs'); const { buildTree } = require('../tools/dil-node');
const [, , file, id, maxD = 3] = process.argv;
const show = (n, d) => { if (d > maxD) return; if (typeof n === 'string') { if (n.trim()) console.log('  '.repeat(d) + JSON.stringify(n.slice(0, 60))); return; } console.log('  '.repeat(d) + n.tag + ' ' + JSON.stringify(Object.fromEntries(Object.entries(n.props).filter(([k, v]) => typeof v !== 'function' && k !== 'children'))).slice(0, 120)); n.children.forEach((c) => show(c, d + 1)); };
for (const { body } of Object.values(JSON.parse(fs.readFileSync(file, 'utf8'))))
  for (const node of Object.values(body.mapping)) {
    const m = node.message; if (!m?.id.startsWith(id) || !m.metadata.model_dil_v2) continue;
    buildTree(m.metadata.model_dil_v2).forEach((n) => show(n, 0));
  }
