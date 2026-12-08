// Release helper used by .github/workflows/ci.yml (and by hand before merging a version bump):
//   node tools/release-notes.js <tag> [outFile]
// Checks that <tag> is "v" + package.json version and that CHANGELOG.md has a section for it,
// then prints that section (or writes it to outFile) for the GitHub release notes.
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const [tag, outFile] = process.argv.slice(2);
const version = require('../package.json').version;
const fail = (msg) => { console.error(`release check failed: ${msg}`); process.exit(1); };

if (!tag) fail('usage: node tools/release-notes.js <tag> [outFile]');
if (tag !== `v${version}`) fail(`tag ${tag} does not match package.json version ${version} (expected v${version})`);
const changelog = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
const m = new RegExp(`^## \\[?${version.replace(/\./g, '\\.')}\\]?[^\\n]*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm').exec(changelog);
if (!m || !m[1].trim()) fail(`CHANGELOG.md has no "## ${version}" section with content`);
const notes = `${m[1].trim()}\n\n**Install:** download \`chatgpt-export-${version}.zip\` below, unzip it, then in Chrome open \`chrome://extensions\`, turn on Developer mode and click **Load unpacked** on the unzipped folder.\n`;
if (outFile) fs.writeFileSync(outFile, notes); else process.stdout.write(notes);
