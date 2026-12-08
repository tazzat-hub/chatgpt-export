// Print DIL code (head) and source text around a needle. Usage: node spike/find-code.js raw.json needle [chars]
const fs = require('fs');
const [, , file, needle, n = 1500] = process.argv;
for (const { body } of Object.values(JSON.parse(fs.readFileSync(file, 'utf8'))))
  for (const node of Object.values(body.mapping)) {
    const m = node.message, d = m?.metadata?.model_dil_v2; if (!d?.code) continue;
    const i = d.code.indexOf(needle); if (i < 0) continue;
    console.log('=== msg', m.id, 'codeLen', d.code.length, 'keys', Object.keys(d));
    console.log('--- code head:\n' + d.code.slice(0, Number(n)));
    const t = m.content.parts.filter((p) => typeof p === 'string').join('\n');
    const k = t.indexOf(needle.replace(/[{}]/g, '').split('=')[0]);
    console.log('--- source head:\n' + t.slice(0, Number(n)));
  }
