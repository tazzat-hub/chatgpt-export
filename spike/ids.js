// List assistant answer ids (active path) with first line, length and DIL flag.
const fs = require('fs');
for (const { body } of Object.values(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')))) {
  let id = body.current_node; const path = [];
  while (id) { path.unshift(body.mapping[id]); id = body.mapping[id].parent; }
  for (const n of path) { const m = n.message; if (!m || m.author.role !== 'assistant' || m.recipient !== 'all' || m.content.content_type !== 'text') continue;
    const t = m.content.parts.join('\n'); if (!t.trim()) continue;
    console.log(m.id.slice(0, 8), String(t.length).padStart(6), m.metadata.model_dil_v2 ? 'DIL' : '   ', t.split('\n')[0].slice(0, 80)); }
}
