// All automated tests, as CI runs them (no ChatGPT account or chat data needed):
//   node test/run.js            (npm test)
// 1. fixtures are up to date with test/fixtures/make-demo.js
// 2. CLI export of the fixtures and the Pages site: privacy.html must match docs/PRIVACY.md
//    (test/check-privacy.js); the landing page and every side panel demo scenario work offline
//    (test/check-site.js); then the viewer checks (test/check-viewer.js)
// 3. extension build, then extension tests: offline (= CLI output), mock (side panel with a fake
//    ChatGPT tab, downloads), errors (failure scenarios and file input)
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.resolve(__dirname, '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'chatgpt-export-test-'));
const node = (...args) => execFileSync(process.execPath, args, { cwd: root, stdio: 'inherit' });
const fixtures = ['demo.json', 'edge.json'].map((f) => path.join(root, 'test', 'fixtures', f));
const steps = [
  ['fixtures are generated from make-demo.js', () => {
    const before = fixtures.map((f) => fs.readFileSync(f, 'utf8'));
    node('test/fixtures/make-demo.js');
    if (fixtures.some((f, i) => fs.readFileSync(f, 'utf8') !== before[i])) throw new Error('test/fixtures/*.json were out of date: run "npm run fixtures" and commit them');
  }],
  ['CLI export and the Pages site (landing page, panel demo, privacy.html)', () => {
    node('tools/export.js', path.join(work, 'cli'), ...fixtures);
    node('tools/demo-site.js', path.join(work, 'site'));
    node('test/check-privacy.js', path.join(work, 'site'));
    node('test/check-site.js', path.join(work, 'site'));
  }],
  ['viewer checks', () => node('test/check-viewer.js', path.join(work, 'cli'))],
  ['extension build', () => node('tools/build-extension.js', '--zip')],
  ['extension: offline (same as CLI) and save to folder', () => node('tools/test-extension.js', 'offline', path.join(work, 'offline'), fixtures[0])],
  ['extension: side panel with a fake ChatGPT tab (demo)', () => node('tools/test-extension.js', 'mock', path.join(work, 'mock'), fixtures[0])],
  ['extension: generated-file downloads and side panel edge cases', () => {
    node('test/check-download.js');
    node('tools/test-extension.js', 'mock', path.join(work, 'mock-edge'), fixtures[1]);
  }],
  ['extension: error scenarios', () => node('tools/test-extension.js', 'errors', path.join(work, 'errors'), fixtures[0])],
];

let failed = 0;
for (const [name, run] of steps) {
  console.log(`\n=== ${name}`);
  try { run(); } catch (e) { failed++; console.log(`=== FAILED: ${name}${e.status == null ? `: ${e.message}` : ''}`); }
}
fs.rmSync(work, { recursive: true, force: true });
console.log(failed ? `\n${failed} of ${steps.length} test steps failed` : `\nall ${steps.length} test steps passed`);
process.exitCode = failed ? 1 : 0;
