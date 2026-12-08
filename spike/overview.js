// Overview of the active path: one line per message.
const fs = require('fs');
for (const { body } of Object.values(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')))) {
  console.log(`\n##### ${body.title} (${Object.keys(body.mapping).length} nodes)`);
  const path = []; let id = body.current_node;
  while (id) { path.unshift(body.mapping[id]); id = body.mapping[id].parent; }
  let branches = Object.values(body.mapping).filter((n) => n.children.length > 1).length;
  console.log('branch points:', branches);
  for (const n of path) {
    const m = n.message; if (!m) continue;
    const md = m.metadata || {};
    const c = m.content;
    const parts = (c.parts || []).map((p) => typeof p === 'string' ? `str${p.length}` : p.content_type || Object.keys(p).join('|'));
    const flags = [md.model_dil_v2 ? 'DIL' : '', md.attachments?.length ? `att:${md.attachments.map((a) => a.name).join(',')}` : '', md.is_visually_hidden_from_conversation ? 'hidden' : '', md.content_references?.length ? `refs:${[...new Set(md.content_references.map((r) => r.type))].join(',')}` : '', md.chatgpt_sdk ? 'sdk' : '', md.image_gen_title ? 'imggen' : '', md.canvas ? 'canvas' : ''].filter(Boolean).join(' ');
    const txt = (c.parts || []).filter((p) => typeof p === 'string').join(' ').replace(/\s+/g, ' ').slice(0, 90) || (c.text || '').slice(0, 90);
    console.log(`${m.author.role}${m.author.name ? '/' + m.author.name : ''} -> ${m.recipient} [${c.content_type}] ${parts.join(',')} ${flags} | ${txt}`);
  }
}
