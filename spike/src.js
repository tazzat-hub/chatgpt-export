// Print a message's source text. Usage: node spike/src.js raw.json messageIdPrefix [from] [len]
const fs = require('fs');
const [, , file, id, from = 0, len = 4000] = process.argv;
for (const { body } of Object.values(JSON.parse(fs.readFileSync(file, 'utf8'))))
  for (const node of Object.values(body.mapping)) {
    const m = node.message; if (!m?.id.startsWith(id)) continue;
    const t = (m.content.parts || []).filter((p) => typeof p === 'string').join('\n') || m.content.text || '';
    console.log(t.slice(Number(from), Number(from) + Number(len)));
  }
