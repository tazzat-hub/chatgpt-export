// The live demo: the export of the demo chat (test/fixtures/demo.json, invented content) as a static
// site, for GitHub Pages and the README screenshots.
//   node tools/demo-site.js <outDir>
// <outDir> gets the export folder's contents at its root (chat.html, chat.md, files/, …) and
// index.html, a copy of chat.html, plus privacy.html, the privacy policy rendered from
// docs/PRIVACY.md (tools/privacy-page.js). The CLI can't download files, so the demo's attachments are
// written here with invented content and marked downloaded, as the extension would.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const out = path.resolve(process.argv[2] || '');
if (!process.argv[2]) { console.error('usage: node tools/demo-site.js <outDir>'); process.exit(2); }

// Invented contents for the demo's files, by file id.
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
fs.copyFileSync(path.join(out, 'chat.html'), path.join(out, 'index.html'));
fs.rmSync(path.join(out, 'downloads.json'), { force: true }); // only the CLI's input
// the privacy policy (the Chrome Web Store links to it), from docs/PRIVACY.md
fs.writeFileSync(path.join(out, 'privacy.html'), require('./privacy-page').privacyPage(fs.readFileSync(path.join(root, 'docs', 'PRIVACY.md'), 'utf8')));
const left = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8')).files.filter((f) => f.status !== 'downloaded');
if (left.length) { console.error('not downloaded:', left.map((f) => f.path)); process.exit(1); }
console.log('demo site written to', out);
