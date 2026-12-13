// The Pages site from tools/demo-site.js, served over HTTP as GitHub Pages does, in Chromium:
//   node test/check-site.js <siteDir> [--shots <dir>]
// - the landing page loads with no request outside the site, no page error and no CSP violation,
//   in any frame (the panel demo, its sandbox, the embedded chat.html);
// - every scenario of the side panel demo (tools/panel-demo.js) reaches its screen inside the
//   landing page's sandboxed frame; "Ready to save" builds the real export and Save as .zip
//   downloads it; "A file is gone" recovers with Retry failed downloads;
// - the theme button reaches the panel; saving to a folder is disabled in the demo;
// - every #anchor and local link resolves.
// --shots <dir> also saves screenshots of the landing page (desktop and mobile, light and dark)
// for design review. Not run by CI with --shots.
const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright');
const { unzipSync } = require('fflate');
const { SCENARIOS } = require('../tools/panel-demo');

const args = process.argv.slice(2);
const site = args[0];
const shots = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null;
if (!site) { console.error('usage: node test/check-site.js <siteDir> [--shots <dir>]'); process.exit(2); }

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.md': 'text/markdown; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/chatgpt-export\//, '/');
  let file = path.join(site, rel.endsWith('/') ? `${rel}index.html` : rel);
  if (!path.resolve(file).startsWith(path.resolve(site))) { res.writeHead(403).end(); return; }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end('not found'); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

let failures = 0;
const check = (ok, what) => { if (!ok) { failures++; console.log('CHECK FAILED:', what); } else console.log('ok  ', what); };

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/chatgpt-export/`;
  const browser = await chromium.launch();
  const problems = [];
  // Expected: the panel focuses its search field, which a sandboxed frame refuses without a click;
  // switching scenarios quickly aborts the frame's previous load.
  const benign = (text) => /focus-without-user-activation/.test(text);
  const watch = (page) => {
    page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
    page.on('console', (m) => { if ((m.type() === 'error' || /Content.Security.Policy/i.test(m.text())) && !benign(m.text())) problems.push(`console: ${m.text().slice(0, 200)}`); });
    page.on('request', (r) => { const u = r.url(); if (!u.startsWith(base) && !/^(data|blob|about):/.test(u)) problems.push(`request outside the site: ${u}`); });
    page.on('requestfailed', (r) => { if (r.url().startsWith(base) && !(r.failure()?.errorText === 'net::ERR_ABORTED' && /\/demo\/panel\.html/.test(r.url()))) problems.push(`failed: ${r.url()} ${r.failure()?.errorText}`); });
    page.on('response', (r) => { if (r.status() >= 400) problems.push(`HTTP ${r.status()}: ${r.url()}`); });
  };
  try {
    const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, acceptDownloads: true });
    const page = await ctx.newPage();
    watch(page);
    const panelFrame = () => page.frames().find((f) => /\/demo\/panel\.html/.test(f.url()));
    const scenario = async (key) => {
      const s = SCENARIOS.find((x) => x.key === key);
      await page.selectOption('#scenario', key);
      await page.waitForFunction((k) => [...document.querySelectorAll('iframe')].some((f) => f.src.includes(`scenario=${k}`)), key);
      await page.waitForTimeout(100);
      const f = panelFrame();
      await f.waitForSelector('html[data-demo-ready]', { timeout: 60_000 });
      await f.waitForSelector(s.expect, { timeout: 60_000 });
      return f;
    };

    await page.goto(base);
    check(await page.title() === 'Chat Archive: every ChatGPT chat, saved as a folder', 'landing page title');
    const links = await page.evaluate(() => ({
      anchors: [...document.querySelectorAll('a[href^="#"]')].map((a) => a.getAttribute('href')).filter((h) => !document.getElementById(h.slice(1))),
      local: [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')).filter((h) => !/^(https:|#)/.test(h)),
    }));
    check(!links.anchors.length, `anchor links have targets ${links.anchors.join(' ')}`);
    for (const l of [...new Set(links.local)]) check((await (await fetch(base + l)).status) === 200, `local link ${l} resolves`);

    for (const s of SCENARIOS) {
      const ok = await scenario(s.key).then(() => true, (e) => { console.log('   ', e.message.split('\n')[0]); return false; });
      check(ok, `panel demo: ${s.label} (${s.key})`);
    }

    // the real export, downloaded as a zip from the sandboxed frame
    let f = await scenario('ready');
    check(await f.isDisabled('#folder') && /installed extension/.test(await f.getAttribute('#folder', 'title')), 'demo: Save to folder is disabled');
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), f.click('#zip')]);
    const zip = unzipSync(new Uint8Array(fs.readFileSync(await dl.path())));
    const names = Object.keys(zip);
    check(names.some((n) => n.endsWith('/chat.html')) && names.some((n) => n.endsWith('/chat.md')) && names.some((n) => n.includes('/files/')), `demo: Save as .zip downloads the export (${names.length} entries)`);

    f = await scenario('missing');
    await f.click('#refetch');
    await f.waitForSelector('#problems', { state: 'hidden', timeout: 30_000 }).then(() => check(true, 'demo: Retry failed downloads recovers the file'), () => check(false, 'demo: Retry failed downloads recovers the file'));

    // theme: system → light → dark, passed on to the panel
    await scenario('pick');
    const themes = [];
    for (let i = 0; i < 2; i++) {
      await page.click('#theme');
      await page.waitForTimeout(150);
      themes.push([await page.getAttribute('html', 'data-theme'), await panelFrame().getAttribute('html', 'data-theme')]);
    }
    check(JSON.stringify(themes) === '[["light","light"],["dark","dark"]]', `theme button sets the page and the panel ${JSON.stringify(themes)}`);
    await page.click('#theme'); // back to system

    // chat.md tab
    await page.click('#tab-md');
    check(await page.isVisible('#pane-md') && /## You/.test(await page.textContent('#pane-md')), 'chat.md tab shows the Markdown');
    await page.click('#tab-html');

    // the embedded chat.html loads
    await page.locator('#pane-html iframe').scrollIntoViewIfNeeded();
    await page.waitForFunction(() => [...document.querySelectorAll('iframe')].some((f) => f.src.endsWith('chat.html')));
    const chat = page.frames().find((x) => x.url().endsWith('/chat.html'));
    check(!!chat && await chat.waitForSelector('input.d-slider', { timeout: 20_000 }).then(() => true, () => false), 'embedded chat.html renders its interactive card');

    if (shots) {
      fs.mkdirSync(shots, { recursive: true });
      for (const [name, viewport] of [['desktop', { width: 1360, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
        for (const scheme of ['light', 'dark']) {
          const p = await browser.newPage({ viewport, colorScheme: scheme, deviceScaleFactor: name === 'mobile' ? 2 : 1 });
          watch(p);
          await p.goto(base + '?scenario=ready');
          await p.waitForFunction(() => [...document.querySelectorAll('iframe')].length > 0);
          const pf = () => p.frames().find((x) => /\/demo\/panel\.html/.test(x.url()));
          await p.waitForFunction(() => true);
          for (let i = 0; i < 100 && !(pf() && await pf().$('html[data-demo-ready]').catch(() => null)); i++) await p.waitForTimeout(200);
          await p.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 600) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 120)); } scrollTo(0, 0); });
          await p.waitForTimeout(1500);
          await p.screenshot({ path: path.join(shots, `site-${name}-${scheme}.png`), fullPage: true });
          await p.close();
        }
      }
      check(true, `screenshots in ${shots}`);
    }
    await ctx.close();
  } catch (e) {
    check(false, `check crashed: ${e.stack || e}`);
  } finally {
    check(!problems.length, `no outside requests, page errors or CSP violations ${problems.length ? JSON.stringify([...new Set(problems)].slice(0, 10), null, 1) : ''}`);
    await browser.close();
    server.close();
    console.log(failures ? `${failures} check(s) failed` : 'all checks passed');
    process.exitCode = failures ? 1 : 0;
  }
})();
