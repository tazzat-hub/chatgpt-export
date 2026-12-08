// End-to-end test of the built extension (dist/extension) in Playwright's Chromium.
//   node tools/test-extension.js offline <workDir> <raw.json>        exporter page + conversation.json file input
//   node tools/test-extension.js online  <workDir> <cookies.json> <conversationId>... [--headed]
// offline: compares the extension's zip with the Node CLI output (same payload, no downloads).
// online:  opens each chat on chatgpt.com with the given cookies, exports it through the toolbar flow
//          (exporter.html?tab=…), and saves <workDir>/ext/<folder>/ for comparison.
// workDir holds chat data: keep it outside the repo.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { unzipSync, strFromU8 } = require('fflate');

const root = path.resolve(__dirname, '..');
const ext = path.join(root, 'dist', 'extension');
const [mode, work, ...rest] = process.argv.slice(2);
const headed = rest.includes('--headed');
const args = rest.filter((a) => a !== '--headed');

async function launch() {
  const profile = path.join(work, 'profile');
  const ctx = await chromium.launchPersistentContext(profile, {
    channel: 'chromium', headless: !headed, acceptDownloads: true, ...(process.env.UA ? { userAgent: process.env.UA } : {}),
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent('serviceworker');
  return { ctx, sw, id: sw.url().split('/')[2] };
}

async function saveZip(page, outDir) {
  await page.waitForSelector('#result:not([hidden])', { timeout: 10 * 60_000 });
  const steps = await page.$$eval('#steps li', (els) => els.map((e) => `${e.className.padEnd(4)} ${e.textContent}`));
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#zip')]);
  const zipPath = path.join(outDir, dl.suggestedFilename());
  await dl.saveAs(zipPath);
  const files = unzipSync(new Uint8Array(fs.readFileSync(zipPath)));
  for (const [p, bytes] of Object.entries(files)) { const f = path.join(outDir, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, bytes); }
  return { steps, files, log: await page.$eval('#log', (e) => e.textContent) };
}

function compare(aDir, bDir) {
  const list = (d, rel = '') => fs.readdirSync(path.join(d, rel), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? list(d, path.join(rel, e.name)) : [path.join(rel, e.name).replace(/\\/g, '/')]));
  const a = new Set(list(aDir)); const b = new Set(list(bDir));
  const onlyA = [...a].filter((x) => !b.has(x)); const onlyB = [...b].filter((x) => !a.has(x));
  const differ = [...a].filter((x) => b.has(x) && !fs.readFileSync(path.join(aDir, x)).equals(fs.readFileSync(path.join(bDir, x))));
  return { same: [...a].filter((x) => b.has(x)).length - differ.length, onlyA, onlyB, differ };
}

(async () => {
  fs.mkdirSync(work, { recursive: true });
  const { ctx, sw, id } = await launch();
  const errors = [];
  ctx.on('page', (p) => p.on('pageerror', (e) => errors.push(`${p.url().slice(0, 60)}: ${e.message}`)));
  try {
    if (mode === 'offline') {
      const raw = JSON.parse(fs.readFileSync(args[0], 'utf8'));
      const { execFileSync } = require('child_process');
      const nodeOut = path.join(work, 'node'); fs.rmSync(nodeOut, { recursive: true, force: true });
      execFileSync(process.execPath, [path.join(root, 'tools', 'export.js'), nodeOut, args[0]]);
      for (const [cid, { body }] of Object.entries(raw)) {
        const f = path.join(work, `${cid}.conversation.json`);
        fs.writeFileSync(f, JSON.stringify(body));
        const page = await ctx.newPage();
        page.on('pageerror', (e) => errors.push(`exporter: ${e.message}`));
        await page.goto(`chrome-extension://${id}/exporter.html`);
        await page.setInputFiles('#json', f);
        const outDir = path.join(work, 'ext'); fs.mkdirSync(outDir, { recursive: true });
        const r = await saveZip(page, outDir);
        const dir = Object.keys(r.files)[0].split('/')[0];
        console.log(`\n## ${dir}\n${r.steps.join('\n')}`);
        console.log('compare node vs extension:', compare(path.join(nodeOut, dir), path.join(outDir, dir)));
        // "Save to a folder": the picker is replaced by the origin-private file system, then read back
        await page.evaluate(() => { window.showDirectoryPicker = () => navigator.storage.getDirectory(); });
        await page.click('#folder');
        await page.waitForFunction(() => /^Saved to|^Could not/.test(document.getElementById('saved').textContent), null, { timeout: 120_000 });
        const saved = await page.$eval('#saved', (e) => e.textContent);
        const written = await page.evaluate(async (d) => {
          const out = {};
          const walk = async (h, pre) => { for await (const [n, c] of h.entries()) { if (c.kind === 'directory') await walk(c, pre + n + '/'); else out[pre + n] = (await c.getFile()).size; } };
          await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle(d), '');
          return out;
        }, dir);
        const zipped = Object.entries(r.files).filter(([p]) => !p.endsWith('/')).map(([p, b]) => [p.slice(dir.length + 1), b.length]);
        const sizeMismatch = zipped.filter(([p, n]) => written[p] !== n).map(([p]) => p);
        console.log(`folder save: "${saved}" — ${Object.keys(written).length} files written, ${zipped.length} in zip, ${sizeMismatch.length} mismatched`, sizeMismatch.slice(0, 5));
        await page.close();
      }
    } else if (mode === 'online') {
      const [cookieFile, ...ids] = args;
      await ctx.addCookies(JSON.parse(fs.readFileSync(cookieFile, 'utf8')));
      for (const cid of ids) {
        const chat = await ctx.newPage();
        await chat.goto(`https://chatgpt.com/c/${cid}`, { waitUntil: 'domcontentloaded' });
        await chat.waitForTimeout(4000);
        console.log('chat page title:', await chat.title());
        const tabId = await sw.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url?.startsWith(u))?.id, `https://chatgpt.com/c/${cid}`);
        const page = await ctx.newPage();
        page.on('pageerror', (e) => errors.push(`exporter: ${e.message}`));
        await page.goto(`chrome-extension://${id}/exporter.html?tab=${tabId}&id=${cid}`);
        const outDir = path.join(work, 'ext'); fs.mkdirSync(outDir, { recursive: true });
        try {
          const r = await saveZip(page, outDir);
          console.log(`\n## ${cid}\n${r.steps.join('\n')}`);
          console.log(r.log.split('\n').filter((l) => /FAIL|summary/.test(l)).join('\n'));
        } catch (e) {
          console.log(`\n## ${cid} FAILED: ${e.message}`);
          console.log(await page.$$eval('#steps li', (els) => els.map((x) => `${x.className} ${x.textContent}`).join('\n')));
          console.log(await page.$eval('#log', (x) => x.textContent));
        }
        await page.close(); await chat.close();
      }
    }
  } finally {
    console.log('page errors:', errors.length ? errors : 'none');
    await ctx.close();
  }
})();
