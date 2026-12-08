// Print splitSource segments of a message. Usage: node spike/segs.js raw.json idPrefix
const fs = require('fs'); const { splitSource } = require('../tools/source-md');
const [, , file, id] = process.argv;
for (const { body } of Object.values(JSON.parse(fs.readFileSync(file, 'utf8'))))
  for (const node of Object.values(body.mapping)) {
    const m = node.message; if (!m?.id.startsWith(id)) continue;
    const t = m.content.parts.filter((p) => typeof p === 'string').join('\n');
    for (const s of splitSource(t)) { const l = s.text.split('\n'); console.log(`--- ${s.kind} ${s.root || ''} (${l.length} lines)\n  ${l.slice(0, 3).join('\n  ')}\n  ...\n  ${l.slice(-2).join('\n  ')}`); }
  }
