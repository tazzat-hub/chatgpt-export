// Spike: widget categories per conversation, and locate a phrase anywhere in the payload.
// Usage: node find.js <raw.json> "<phrase>"
const fs = require('fs');
const data = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const phrase = process.argv[3];
for (const [id, { body }] of Object.entries(data)) {
  const cats = {};
  for (const n of Object.values(body.mapping)) {
    const m = n.message; if (!m) continue;
    for (const r of m.metadata?.content_references || []) if (r.type === 'client_defined_widget') cats[r.category] = (cats[r.category] || 0) + 1;
    const s = JSON.stringify(m);
    if (phrase && s.includes(phrase)) {
      console.log(`\n[${id}] phrase in msg ${m.id} ${m.author.role}/${m.author.name || '-'} -> ${m.recipient} ${m.content.content_type}`);
      for (const r of m.metadata?.content_references || []) {
        if (r.type !== 'client_defined_widget') continue;
        const rs = JSON.stringify(r);
        console.log('  widget', r.category, 'keys(data)=', Object.keys(r.data || {}).join(','), 'len', rs.length, '\n  ', rs.slice(0, 2500));
      }
    }
  }
  console.log(id, body.title, 'widget categories:', cats);
}
