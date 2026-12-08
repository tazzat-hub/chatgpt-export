// Spike: catalog what a ChatGPT /backend-api/conversation payload contains.
// Usage: node analyze.js <raw_two.json>
const fs = require('fs');
let txt = fs.readFileSync(process.argv[2], 'utf8');
let data = JSON.parse(txt);
if (typeof data === 'string') data = JSON.parse(data);

const inc = (m, k) => (m[k] = (m[k] || 0) + 1);

for (const [id, { status, body }] of Object.entries(data)) {
  console.log('\n==========', id, body.title, 'status', status);
  console.log('top-level keys:', Object.keys(body).join(', '));
  const nodes = Object.values(body.mapping || {});
  const ct = {}, recips = {}, authors = {}, metaKeys = {}, refTypes = {}, partTypes = {};
  const attachments = [], samples = {}, sandbox = new Set(), assetPtrs = new Set();
  let branches = 0;
  for (const n of nodes) {
    if ((n.children || []).length > 1) branches++;
    const m = n.message;
    if (!m) continue;
    const t = m.content?.content_type;
    const key = `${m.author?.role}/${m.author?.name || '-'} -> ${m.recipient} : ${t}`;
    inc(ct, key);
    for (const k of Object.keys(m.metadata || {})) inc(metaKeys, k);
    for (const a of m.metadata?.attachments || []) attachments.push({ msg: m.id, ...a });
    for (const r of m.metadata?.content_references || []) inc(refTypes, r.type);
    for (const p of m.content?.parts || []) {
      if (p && typeof p === 'object') {
        inc(partTypes, p.content_type || 'object:' + Object.keys(p).join('|'));
        if (p.asset_pointer) assetPtrs.add(p.asset_pointer);
      }
    }
    const s = JSON.stringify(m.content);
    for (const mm of s.matchAll(/sandbox:\/mnt\/data\/[^)\s"\\]+/g)) sandbox.add(mm[0]);
    if (!samples[key]) samples[key] = { id: m.id, content: s.slice(0, 600), meta: Object.keys(m.metadata || {}) };
  }
  console.log('nodes:', nodes.length, 'branch points:', branches);
  console.log('\n-- author/name -> recipient : content_type');
  console.table(ct);
  console.log('\n-- object part types'); console.table(partTypes);
  console.log('\n-- content_reference types'); console.table(refTypes);
  console.log('\n-- metadata keys'); console.log(Object.entries(metaKeys).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${v}`).join('  '));
  console.log('\n-- attachments'); for (const a of attachments) console.log(JSON.stringify(a).slice(0, 400));
  console.log('\n-- asset pointers'); for (const a of assetPtrs) console.log(a);
  console.log('\n-- sandbox links'); for (const a of sandbox) console.log(a);
  console.log('\n-- samples');
  for (const [k, v] of Object.entries(samples)) console.log('\n#', k, '\n', v.content, '\n meta:', v.meta.join(','));
}
