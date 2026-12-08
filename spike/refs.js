// Print content_references (type/category, keys, short data) for a message.
const fs = require('fs'); const [, , file, id] = process.argv;
for (const { body } of Object.values(JSON.parse(fs.readFileSync(file, 'utf8')))) for (const n of Object.values(body.mapping)) {
  const m = n.message; if (!m?.id.startsWith(id)) continue;
  console.log('meta keys', Object.keys(m.metadata));
  console.log('clientDefinedWidgets', JSON.stringify(m.metadata.model_dil_v2?.clientDefinedWidgets)?.slice(0, 400));
  (m.metadata.content_references || []).forEach((r, i) => console.log(i, r.type, r.category || '', Object.keys(r).join(','), JSON.stringify(r.data ?? r.items ?? r.alt ?? '').slice(0, 250)));
}
