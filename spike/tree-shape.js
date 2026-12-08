// Print a conversation's message tree (branches) compactly. Usage: node spike/tree-shape.js raw.json [titleFilter]
const fs = require('fs');
for (const { body } of Object.values(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')))) {
  if (process.argv[3] && !body.title.includes(process.argv[3])) continue;
  const active = new Set(); for (let id = body.current_node; id; id = body.mapping[id].parent) active.add(id);
  console.log(`### ${body.title}`);
  const walk = (id, d) => {
    const n = body.mapping[id]; const m = n.message;
    const t = m ? ((m.content.parts || []).filter((p) => typeof p === 'string').join(' ') || m.content.content_type).replace(/\s+/g, ' ').slice(0, 70) : '(root)';
    if (m && m.author.role !== 'system' || n.children.length > 1) console.log(`${'  '.repeat(d)}${active.has(id) ? '*' : ' '} ${m?.author.role || '-'} ${id.slice(0, 8)} ${m ? new Date(m.create_time * 1000).toISOString().slice(11, 19) : ''} ${t}${n.children.length > 1 ? `  [${n.children.length} children]` : ''}`);
    n.children.forEach((c) => walk(c, n.children.length > 1 ? d + 1 : d));
  };
  const root = Object.keys(body.mapping).find((k) => !body.mapping[k].parent);
  walk(root, 0);
}
