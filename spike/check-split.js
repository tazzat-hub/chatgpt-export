// Spike check: split every assistant message's source and look for markup leaking into Markdown.
// Usage: node spike/check-split.js <raw.json>...
const fs = require('fs');
const { splitSource } = require('../tools/source-md');
const LEAK = /<\/?(card|box|row|col|grid|svg|checkbox|button|text|title|caption|table|list|radio|slider|WritingBlock)\b|\{[#@][a-z]/;
let msgs = 0, ui = 0, writing = 0, leaks = 0;
const samples = [];
for (const f of process.argv.slice(2)) {
  for (const { body } of Object.values(JSON.parse(fs.readFileSync(f, 'utf8')))) {
    for (const n of Object.values(body.mapping)) {
      const m = n.message;
      if (!m || m.author.role !== 'assistant' || m.recipient !== 'all' || m.content.content_type !== 'text') continue;
      const text = (m.content.parts || []).filter((p) => typeof p === 'string').join('\n');
      if (!text) continue;
      msgs++;
      for (const s of splitSource(text)) {
        if (s.kind === 'ui') ui++;
        if (s.kind === 'writing') writing++;
        if (s.kind === 'md') {
          // ignore fenced code in markdown
          const outside = s.text.replace(/```[\s\S]*?```/g, '');
          const hit = outside.match(LEAK);
          if (hit) { leaks++; if (samples.length < 5) { const i = outside.indexOf(hit[0]); samples.push(`${body.title} ${m.id}: …${outside.slice(Math.max(0, i - 120), i + 120)}…`); } }
        }
      }
    }
  }
}
console.log({ msgs, ui, writing, leaks });
samples.forEach((s) => console.log('\nLEAK', s));
