// The GitHub Pages site (https://tazzat-hub.github.io/chatgpt-export/), all from invented data:
//   node tools/demo-site.js <outDir>
// <outDir> gets:
// - the export of the demo chat (test/fixtures/demo.json) at its root: chat.html, chat.md,
//   conversation.json, files/, … (their URLs are linked from the README and the Store listing);
// - index.html, the landing page: site/index.html with its {{…}} slots filled, plus site.css,
//   site.js, the fonts (store/fonts) and the icon;
// - demo/, the interactive side panel (tools/panel-demo.js; this script builds the extension first);
// - privacy.html, the privacy policy rendered from docs/PRIVACY.md (tools/privacy-page.js).
// The CLI can't download files, so the demo's attachments are written here with invented content
// and marked downloaded, as the extension would. test/check-site.js checks the result.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { iconBody } = require('../core/icons');
const { writePanelDemo, SCENARIOS } = require('./panel-demo');

const root = path.resolve(__dirname, '..');
const out = path.resolve(process.argv[2] || '');
if (!process.argv[2]) { console.error('usage: node tools/demo-site.js <outDir>'); process.exit(2); }
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Invented contents for the demo's files, by file id (also served by the panel demo's fake tab).
const CONTENT = {
  'file-demo-notes': [
    'Lisbon, 3 days, spring',
    '',
    '- Budget: about EUR 60 a day plus the room',
    '- Rooms: guesthouses in Graça or Mouraria are around EUR 45 a night',
    '- Must see: Alfama, the castle, Belém, Sintra',
    '- Transport: 24-hour Viva Viagem pass, tram 28 early in the morning',
    '- Food: pastéis de nata, a tasca for lunch (prato do dia)',
    '- Avoid: taxis from the airport, take the metro',
    '',
  ].join('\n'),
};

// ---- the demo chat's export ----
const demo = path.join(root, 'test', 'fixtures', 'demo.json');
const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'demo-site-'));
const exportTo = () => execFileSync(process.execPath, [path.join(root, 'tools', 'export.js'), tmp, demo], { stdio: 'ignore' });

exportTo();
const [folder] = fs.readdirSync(tmp);
const dir = path.join(tmp, folder);
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
const downloads = {};
for (const f of manifest.files) {
  const text = CONTENT[f.id] ?? `Demo file ${f.name || f.id} (invented content)\n`;
  fs.mkdirSync(path.dirname(path.join(dir, f.path)), { recursive: true });
  fs.writeFileSync(path.join(dir, f.path), text);
  downloads[f.id] = { status: 'downloaded', path: f.path, mime: f.mime_type || 'text/plain', size: Buffer.byteLength(text) };
}
fs.writeFileSync(path.join(dir, 'downloads.json'), JSON.stringify(downloads, null, 2));
exportTo(); // again, now with the files in downloads.json

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(dir, out, { recursive: true });
fs.rmSync(tmp, { recursive: true, force: true });
fs.rmSync(path.join(out, 'downloads.json'), { force: true }); // only the CLI's input
const left = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8')).files.filter((f) => f.status !== 'downloaded');
if (left.length) { console.error('not downloaded:', left.map((f) => f.path)); process.exit(1); }

// ---- the interactive side panel (needs the built extension) ----
execFileSync(process.execPath, [path.join(root, 'tools', 'build-extension.js')], { stdio: 'ignore' });
const [[cid, { body }]] = Object.entries(JSON.parse(fs.readFileSync(demo, 'utf8')));
const { version } = writePanelDemo(out, { cid, body, contents: CONTENT });

// ---- the landing page ----
// What each top-level entry of an export holds (README, "What you get"); an entry missing here
// fails the build, so a new one gets a description.
const TREE = {
  'chat.html': 'Open in a browser: the whole chat, interactive, offline',
  'chat.md': 'For agents: transcript, UI source code and file paths',
  'files/': 'Uploads, pastes, generated images and downloads, web images',
  'ui/': 'Each UI element as source, alone (.html) and as SVG',
  'assets/': 'The scripts and styles chat.html needs, so it works offline',
  'conversation.json': "ChatGPT's raw data for the chat (all branches)",
  'manifest.json': 'Every file with its source and download status',
};
const entries = fs.readdirSync(out, { withFileTypes: true })
  .filter((e) => !['demo', 'index.html', 'privacy.html'].includes(e.name))
  .map((e) => (e.isDirectory() ? `${e.name}/` : e.name));
const unknown = entries.filter((e) => !TREE[e]);
if (unknown.length) throw new Error(`demo site: describe ${unknown.join(', ')} in TREE (tools/demo-site.js)`);
const tree = Object.keys(TREE).filter((e) => entries.includes(e)).map((e) => `          <dt>${esc(e)}</dt><dd>${esc(TREE[e])}</dd>`).join('\n');

const icon = (name) => {
  const f = path.join(root, 'node_modules', 'lucide-static', 'icons', `${name}.svg`);
  if (!fs.existsSync(f)) throw new Error(`demo site: no Lucide icon "${name}"`);
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${iconBody(fs.readFileSync(f, 'utf8'))}</svg>`;
};
const slots = {
  version: esc(version),
  'export-dir': esc(folder),
  'export-tree': tree,
  'chat-md': esc(fs.readFileSync(path.join(out, 'chat.md'), 'utf8')),
  'scenario-options': SCENARIOS.map((s) => `            <option value="${esc(s.key)}" data-hint="${esc(s.hint)}">${esc(s.label)}</option>`).join('\n'),
};
const page = fs.readFileSync(path.join(root, 'site', 'index.html'), 'utf8')
  .replace(/^<!--[\s\S]*?-->\n/m, '')
  .replace(/\{\{([a-z-]+)(?::([a-z-]+))?\}\}/g, (m, k, arg) => {
    if (k === 'icon') return icon(arg);
    if (!(k in slots)) throw new Error(`demo site: unknown slot ${m} in site/index.html`);
    return slots[k];
  });
fs.writeFileSync(path.join(out, 'index.html'), page.replace('<!doctype html>', '<!doctype html>\n<!-- Generated by tools/demo-site.js from site/index.html. -->'));
for (const f of ['site.css', 'site.js']) fs.copyFileSync(path.join(root, 'site', f), path.join(out, f));
fs.mkdirSync(path.join(out, 'fonts'), { recursive: true });
for (const f of fs.readdirSync(path.join(root, 'store', 'fonts'))) fs.copyFileSync(path.join(root, 'store', 'fonts', f), path.join(out, 'fonts', f));
fs.mkdirSync(path.join(out, 'img'), { recursive: true });
fs.copyFileSync(path.join(root, 'extension', 'icons', '32.png'), path.join(out, 'img', 'icon-32.png'));

// ---- the privacy policy (the Chrome Web Store links to it) ----
fs.writeFileSync(path.join(out, 'privacy.html'), require('./privacy-page').privacyPage(fs.readFileSync(path.join(root, 'docs', 'PRIVACY.md'), 'utf8')));
console.log('demo site written to', out);
