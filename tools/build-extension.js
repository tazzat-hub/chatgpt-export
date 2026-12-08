// Build the unpacked extension into dist/extension (load it at chrome://extensions → Load unpacked).
//   node tools/build-extension.js [--zip]   (--zip also writes dist/chatgpt-export-<version>.zip)
const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');
const { iconBody } = require('../core/icons');

const root = path.resolve(__dirname, '..');
const src = path.join(root, 'extension');
const out = path.join(root, 'dist', 'extension');
const nm = (...p) => path.join(root, 'node_modules', ...p);
const read = (f) => fs.readFileSync(f, 'utf8');

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

// Static files
for (const f of ['manifest.json', 'background.js', 'content.js', 'exporter.html', 'exporter.css', 'sandbox.html']) fs.copyFileSync(path.join(src, f), path.join(out, f));
fs.cpSync(path.join(src, 'icons'), path.join(out, 'icons'), { recursive: true });
const manifest = JSON.parse(read(path.join(src, 'manifest.json')));
manifest.version = require('../package.json').version;
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2));

// Everything chat.html embeds: viewer files, libraries, Lucide icons
const lucideDir = nm('lucide-static', 'icons');
const lucide = Object.fromEntries(fs.readdirSync(lucideDir).filter((f) => f.endsWith('.svg')).map((f) => [f.slice(0, -4), iconBody(read(path.join(lucideDir, f)))]));
const assets = {
  renderer: Object.fromEntries(['viewer.css', 'runtime.js', 'markdown.js', 'controls.js', 'chat.js'].map((f) => [f, read(path.join(root, 'renderer', f))])),
  libs: {
    temml: read(nm('temml', 'dist', 'temml.min.js')),
    hljs: read(nm('@highlightjs', 'cdn-assets', 'highlight.min.js')),
    'hljs-dark.css': read(nm('@highlightjs', 'cdn-assets', 'styles', 'github-dark.min.css')),
    'hljs-light.css': read(nm('@highlightjs', 'cdn-assets', 'styles', 'github.min.css')),
    mermaid: read(nm('mermaid', 'dist', 'mermaid.min.js')),
  },
  lucide,
};
fs.writeFileSync(path.join(out, 'assets.js'), `globalThis.EXPORT_ASSETS=${JSON.stringify(assets)};`);

// Bundles
const common = { bundle: true, format: 'iife', platform: 'browser', target: 'chrome116', legalComments: 'none', logLevel: 'warning' };
esbuild.buildSync({ ...common, entryPoints: [path.join(src, 'sandbox-entry.js')], outfile: path.join(out, 'sandbox.js') });
esbuild.buildSync({ ...common, entryPoints: [path.join(src, 'exporter-entry.js')], outfile: path.join(out, 'exporter.js') });

// Licences of the libraries shipped inside the extension (and inside every export)
const shipped = ['lucide-static', 'temml', '@highlightjs/cdn-assets', 'mermaid', 'fflate', 'acorn'];
const notices = shipped.map((p) => {
  const dir = nm(...p.split('/'));
  const pkg = JSON.parse(read(path.join(dir, 'package.json')));
  const lic = fs.readdirSync(dir).find((f) => /^(licen[cs]e|copying)/i.test(f));
  return `${pkg.name} ${pkg.version} (${pkg.license})\n${pkg.homepage || ''}\n\n${lic ? read(path.join(dir, lic)).trim() : '(licence text not included in the package)'}\n`;
});
fs.writeFileSync(path.join(out, 'THIRD_PARTY_NOTICES.txt'), `Third-party software included in this extension and in the exports it creates:\n\n${notices.join(`\n${'-'.repeat(72)}\n\n`)}`);

const size = (f) => `${(fs.statSync(path.join(out, f)).size / 1024).toFixed(0)} KB`;
console.log(`built ${path.relative(root, out)} v${manifest.version}: assets.js ${size('assets.js')}, sandbox.js ${size('sandbox.js')}, exporter.js ${size('exporter.js')}`);

if (process.argv.includes('--zip')) {
  const { zipSync } = require('fflate');
  const files = {};
  const add = (dir, rel = '') => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); const r = rel ? `${rel}/${e.name}` : e.name; if (e.isDirectory()) add(p, r); else files[r] = new Uint8Array(fs.readFileSync(p)); } };
  add(out);
  const z = path.join(root, 'dist', `chatgpt-export-${manifest.version}.zip`);
  fs.writeFileSync(z, zipSync(files, { level: 9 }));
  console.log(`zip: ${path.relative(root, z)} (${(fs.statSync(z).size / 1024).toFixed(0)} KB)`);
}
