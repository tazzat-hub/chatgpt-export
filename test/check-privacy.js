// The Pages site's privacy.html (tools/privacy-page.js) against docs/PRIVACY.md, offline in Chromium:
//   node test/check-privacy.js <siteDir>
// - every line of PRIVACY.md (without its Markdown syntax; table rows cell by cell) is in the page
//   text, so the page can't lose or change a sentence;
// - no request leaves file:/data:, no page error, no script;
// - every #anchor link has its target, and no link is relative to the docs folder.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const site = process.argv[2];
if (!site) { console.error('usage: node test/check-privacy.js <siteDir>'); process.exit(2); }
const norm = (s) => s.replace(/\s+/g, ' ').trim();
const plain = (s) => norm(s.replace(/`/g, '').replace(/\*\*/g, '').replace(/\]\([^)]*\)/g, '').replace(/\[/g, '').replace(/^\s*(#{1,6}|-)\s+/, ''));

const md = fs.readFileSync(path.join(root, 'docs', 'PRIVACY.md'), 'utf8').replace(/\r/g, '').split('\n');
const chunks = md.flatMap((l) => (/^\|[\s:|-]+\|$/.test(l.trim()) ? [] : /^\|/.test(l) ? l.trim().replace(/^\||\|$/g, '').split('|') : [l])).map(plain).filter(Boolean);

(async () => {
  const problems = [];
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ offline: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('request', (r) => { if (!/^(file|data):/.test(r.url())) problems.push(`network request: ${r.url()}`); });
  await page.goto('file:///' + path.resolve(site, 'privacy.html').replace(/\\/g, '/'));
  const s = await page.evaluate(() => ({
    text: document.body.innerText,
    scripts: document.scripts.length,
    anchors: [...document.querySelectorAll('a[href^="#"]')].map((a) => a.getAttribute('href')).filter((h) => !document.getElementById(h.slice(1))),
    relative: [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')).filter((h) => !/^(https:|#|\.\/$)/.test(h)),
    images: [...document.images].filter((i) => !i.naturalWidth).length,
  }));
  await browser.close();
  const text = norm(s.text);
  for (const c of chunks) if (!text.includes(c)) problems.push(`missing from the page: "${c}"`);
  if (s.scripts) problems.push(`${s.scripts} script(s) in the page`);
  if (s.anchors.length) problems.push(`anchor links without a target: ${s.anchors.join(', ')}`);
  if (s.relative.length) problems.push(`links that don't resolve on Pages: ${s.relative.join(', ')}`);
  if (s.images) problems.push(`${s.images} broken image(s)`);
  for (const p of problems) console.log(`FAIL ${p}`);
  console.log(problems.length ? `privacy.html: ${problems.length} problem(s)` : `ok   privacy.html matches docs/PRIVACY.md (${chunks.length} lines), offline, no scripts`);
  process.exitCode = problems.length ? 1 : 0;
})().catch((e) => { console.error(e); process.exitCode = 1; });
