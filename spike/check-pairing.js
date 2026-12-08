// Spike check: compare source UI segments with rendered top-level UI items per message.
// Usage: node spike/check-pairing.js <raw.json> [maxShown]
const fs = require('fs');
const { splitSource } = require('../tools/source-md');
const { buildTree, uiItems } = require('../tools/dil-node');
const max = Number(process.argv[3] || 3);
let shown = 0;
for (const { body } of Object.values(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')))) {
  for (const n of Object.values(body.mapping)) {
    const m = n.message; const dil = m?.metadata?.model_dil_v2;
    if (!dil?.code || m.recipient !== 'all') continue;
    const text = m.content.parts.filter((p) => typeof p === 'string').join('\n');
    const segs = splitSource(text).filter((s) => s.kind === 'ui');
    let items; try { items = uiItems(buildTree(dil)); } catch (e) { console.log(`
=== ${m.id} buildTree failed: ${e.message}`); continue; }
    if (segs.length === items.length || shown >= max) continue;
    shown++;
    console.log(`\n=== ${body.title} ${m.id}: segments ${segs.length}, items ${items.length}`);
    console.log(' segments:', segs.map((s) => s.text.trim().split('\n')[0].slice(0, 50)));
    console.log(' items   :', items.map((i) => i.node.tag));
  }
}
