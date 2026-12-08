// Node CLI around core/export-core.js: saved /backend-api/conversation payloads → one folder per chat.
// Usage: node tools/export.js <outDir> <raw.json>...
//   raw.json: { "<conversationId>": { "status": 200, "body": <payload> } }
// Files are not downloaded here (the extension does that); tools/downloads.js fills downloads.json
// from a logged-in page, and re-running this uses it.
const fs = require('fs');
const path = require('path');
const { exportConversation, folderName } = require('../core/export-core');
const run = require('./run-node');

const root = path.resolve(__dirname, '..');
const nm = (...p) => path.join(root, 'node_modules', ...p);
const LUCIDE_DIR = nm('lucide-static', 'icons');
const LUCIDE = fs.existsSync(LUCIDE_DIR) ? new Set(fs.readdirSync(LUCIDE_DIR).map((f) => f.replace(/\.svg$/, ''))) : new Set();
const { iconBody } = require('../core/icons');
const LIBS = {
  temml: nm('temml', 'dist', 'temml.min.js'),
  hljs: nm('@highlightjs', 'cdn-assets', 'highlight.min.js'),
  'hljs-dark.css': nm('@highlightjs', 'cdn-assets', 'styles', 'github-dark.min.css'),
  'hljs-light.css': nm('@highlightjs', 'cdn-assets', 'styles', 'github.min.css'),
  mermaid: nm('mermaid', 'dist', 'mermaid.min.js'),
};

function envFor(dir) {
  const dlPath = path.join(dir, 'downloads.json');
  return {
    asset: (f) => fs.readFileSync(path.join(root, 'renderer', f), 'utf8'),
    lucide: { has: (n) => LUCIDE.has(n), body: (n) => iconBody(fs.readFileSync(path.join(LUCIDE_DIR, `${n}.svg`), 'utf8')) },
    lib: (n) => fs.readFileSync(LIBS[n], 'utf8'),
    downloads: fs.existsSync(dlPath) ? JSON.parse(fs.readFileSync(dlPath, 'utf8')) : {},
    readText: (p) => { const f = path.join(dir, p); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null; },
    run,
  };
}

const [outDir, ...inputs] = process.argv.slice(2);
for (const f of inputs) {
  for (const [id, { body }] of Object.entries(JSON.parse(fs.readFileSync(f, 'utf8')))) {
    const dir = path.join(outDir, folderName(id, body));
    const res = exportConversation(id, body, envFor(dir));
    for (const [p, content] of res.files) {
      fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true });
      fs.writeFileSync(path.join(dir, p), content);
    }
    console.log(res.summary);
  }
}
