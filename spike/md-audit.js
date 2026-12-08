// Audit chat.md files: raw ChatGPT tags left outside code fences, broken local links.
const fs = require('fs'); const path = require('path');
for (const dir of process.argv.slice(2)) {
  const text = fs.readFileSync(path.join(dir, 'chat.md'), 'utf8');
  let inFence = null; const leftovers = {}; const examples = {};
  for (const line of text.split('\n')) {
    const f = /^\s*(`{3,}|~{3,})/.exec(line);
    if (f) { if (!inFence) inFence = f[1]; else if (f[1].length >= inFence.length && f[1][0] === inFence[0]) inFence = null; continue; }
    if (inFence) continue;
    for (const m of line.matchAll(/<\/?([A-Za-z][\w-]*)\b|\{[@#][a-z]+/g)) { const k = m[1] || m[0]; leftovers[k] = (leftovers[k] || 0) + 1; examples[k] ||= line.slice(0, 140); }
  }
  const broken = [...text.matchAll(/\]\(((?:files|ui|writing|tool-outputs)\/[^)]+)\)/g)].map((m) => decodeURIComponent(m[1])).filter((p) => !fs.existsSync(path.join(dir, p)));
  console.log(`## ${path.basename(dir)}  leftovers:`, leftovers);
  for (const [k, v] of Object.entries(examples)) console.log(`   ${k}: ${v}`);
  console.log('   broken local links:', broken.length, [...new Set(broken)].slice(0, 5));
}
