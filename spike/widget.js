// Print client-defined widget data by category. Usage: node spike/widget.js raw.json category [chars]
const fs = require('fs'); const [, , file, cat, n = 3000] = process.argv;
for (const { body } of Object.values(JSON.parse(fs.readFileSync(file, 'utf8')))) for (const node of Object.values(body.mapping)) {
  for (const r of node.message?.metadata?.content_references || []) if (r.type === 'client_defined_widget' && (!cat || r.category === cat)) console.log(node.message.id.slice(0, 8), r.category, JSON.stringify(r.data).slice(0, Number(n)));
}
