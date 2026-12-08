// Spike: catalog the inline generative-UI markup ("DIL") used in assistant messages.
// Usage: node genui.js <raw.json>
const fs = require('fs');
const data = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
for (const [id, { body }] of Object.entries(data)) {
  const tags = {}, directives = {}, dilKeys = {}, vsSamples = [];
  let withDil = 0, roadmap = null;
  for (const n of Object.values(body.mapping)) {
    const m = n.message; if (!m || m.author.role !== 'assistant') continue;
    const t = (m.content.parts || []).filter(p => typeof p === 'string').join('\n');
    const dil = m.metadata?.model_dil_v2;
    if (dil) {
      withDil++;
      for (const k of Object.keys(dil)) dilKeys[k] = (dilKeys[k] || 0) + 1;
      // Tags actually emitted by the compiled renderer
      for (const mm of (dil.code || '').matchAll(/__dil\.jsx\("([a-zA-Z_]+)"/g)) tags[mm[1]] = (tags[mm[1]] || 0) + 1;
      if (m.metadata.view_state && vsSamples.length < 3) vsSamples.push(JSON.stringify(m.metadata.view_state).slice(0, 500));
    }
    for (const mm of t.matchAll(/\{[#:/]([a-z]+)/g)) directives[mm[1]] = (directives[mm[1]] || 0) + 1;
    if (!roadmap && /## Roadmap/.test(t)) { const i = t.indexOf('## Roadmap'); roadmap = t.slice(i, i + 1500); }
  }
  console.log('\n==========', body.title);
  console.log('assistant msgs with model_dil_v2:', withDil, 'keys:', dilKeys);
  console.log('compiled tags:', Object.entries(tags).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${v}`).join('  '));
  console.log('template directives in text:', directives);
  console.log('view_state samples:\n ', vsSamples.join('\n  '));
  if (roadmap) console.log('\nROADMAP SECTION RAW:\n', roadmap);
}
