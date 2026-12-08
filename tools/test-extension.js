// End-to-end test of the built extension (dist/extension) in Playwright's Chromium.
//   node tools/test-extension.js offline <workDir> <raw.json>        exporter page + conversation.json file input
//   node tools/test-extension.js mock    <workDir> <raw.json> [--shot <png>]   toolbar flow with a fake ChatGPT tab
//   node tools/test-extension.js errors  <workDir> <raw.json>        failure scenarios (fake tab) and file input
//   node tools/test-extension.js online  <workDir> <cookies.json> <conversationId>... [--headed]
// offline: compares the extension's zip with the Node CLI output (same payload, no downloads), then
//          tests "Save to a folder".
// mock:    exporter.html?tab=… with chrome.tabs.sendMessage answered by a fake content script that
//          serves the payload and generated file contents: covers downloads, chunking and the final
//          export without ChatGPT (CI). --shot saves a screenshot of the finished exporter page.
// Exit code 1 when a check fails.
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
const shotAt = rest.indexOf('--shot');
const shot = shotAt >= 0 ? rest[shotAt + 1] : null;
const args = rest.filter((a, i) => a !== '--headed' && (shotAt < 0 || (i !== shotAt && i !== shotAt + 1)));
let failures = 0;
const check = (ok, what) => { if (!ok) { failures++; console.log('CHECK FAILED:', what); } };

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

// Exporter page whose chrome.tabs.sendMessage is answered by a fake content script: the payload, and
// for every file a small text naming it. plan: { conv: <error reply>, noTab, rateLimitFirst, goneUntilRetry }
async function mockPage(ctx, body, plan) {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => mockErrors.push(`exporter: ${e.message}`));
  await page.addInitScript(([body, plan]) => {
    if (!globalThis.chrome?.tabs) return; // the sandbox frame has no extension APIs
    const enc = new TextEncoder(); const blobs = new Map(); let next = 1; let calls = 0;
    const b64 = (u) => btoa(String.fromCharCode(...u));
    chrome.tabs.get = async () => { if (plan.noTab) throw new Error('No tab with id: 1.'); return { id: 1, url: 'https://chatgpt.com/c/x' }; };
    chrome.scripting.executeScript = async () => { throw new Error('Cannot access contents of the page'); };
    chrome.tabs.sendMessage = async (tab, m) => {
      if (plan.noTab) throw new Error('Could not establish connection. Receiving end does not exist.');
      if (m.type === 'ping') return { ok: true };
      if (m.type === 'conversation') return plan.conv || { ok: true, body };
      if (m.type === 'download') {
        calls++;
        if (plan.rateLimitFirst && calls === 1) return { ok: false, code: 'http', status: 429, error: 'Too many requests (HTTP 429)' };
        if (plan.goneUntilRetry && !window.__mockFixed) return { ok: false, code: 'gone', status: 404, error: 'File not found (HTTP 404)' };
        const bytes = enc.encode(`Demo file for ${m.item.kind} ${m.item.fileId || m.item.sandboxPath}\n`.repeat(20)); const t = next++; blobs.set(t, bytes);
        return { ok: true, token: t, size: bytes.length, mime: 'text/plain' };
      }
      if (m.type === 'chunk') return { ok: true, b64: b64(blobs.get(m.token).slice(m.start, m.end)) };
      if (m.type === 'release') { blobs.delete(m.token); return { ok: true }; }
      return { ok: false, error: 'unknown ' + m.type };
    };
  }, [body, plan]);
  return page;
}
const mockErrors = [];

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
        const cmp = compare(path.join(nodeOut, dir), path.join(outDir, dir));
        console.log('compare node vs extension:', cmp);
        check(!cmp.onlyA.length && !cmp.onlyB.length && !cmp.differ.length, `${dir}: extension output differs from the CLI`);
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
        check(/^Saved to/.test(saved) && !sizeMismatch.length && Object.keys(written).length === zipped.length, `${dir}: folder save`);
        console.log(`folder save: "${saved}" — ${Object.keys(written).length} files written, ${zipped.length} in zip, ${sizeMismatch.length} mismatched`, sizeMismatch.slice(0, 5));
        await page.close();
      }
    } else if (mode === 'errors') {
      // Failure scenarios with the fake tab; each must end in a clear message, not a hang.
      const [[cid, { body }]] = Object.entries(JSON.parse(fs.readFileSync(args[0], 'utf8')));
      const scenario = async (name, plan, expect) => {
        const page = await mockPage(ctx, body, plan);
        await page.goto(`chrome-extension://${id}/exporter.html?tab=1&id=${cid}`);
        if (shot && name === 'not logged in') { await page.setViewportSize({ width: 860, height: 520 }); }
        const ok = await expect(page).catch((e) => { console.log('   ', e.message.split('\n')[0]); return false; });
        if (shot && name === 'not logged in') await page.screenshot({ path: shot });
        check(ok, `error scenario: ${name}`);
        if (ok) console.log(`ok   error scenario: ${name}`);
        await page.close();
      };
      const errorText = async (page) => { await page.waitForSelector('#error:not([hidden])', { timeout: 20_000 }); return page.textContent('#error'); };
      await scenario('not logged in', { conv: { ok: false, code: 'logged-out', error: 'not logged in to ChatGPT' } }, async (p) => /not logged in/.test(await errorText(p)));
      await scenario('chat not found (404)', { conv: { ok: false, code: 'gone', status: 404, error: 'Conversation not found (HTTP 404)' } }, async (p) => /could not find this chat/.test(await errorText(p)));
      await scenario('security check page', { conv: { ok: false, code: 'challenge', status: 403, error: 'web page instead of data' } }, async (p) => /security check/.test(await errorText(p)));
      await scenario('ChatGPT tab closed', { noTab: true }, async (p) => /Lost the connection|closed/.test(await errorText(p)));
      await scenario('rate limited once, then retried', { rateLimitFirst: true }, async (p) => {
        await p.waitForSelector('#result:not([hidden])', { timeout: 60_000 });
        return /1\/1 downloaded/.test(await p.textContent('#steps')) && /retry 1/.test(await p.textContent('#log'));
      });
      await scenario('file deleted in ChatGPT, then "Retry failed downloads"', { goneUntilRetry: true }, async (p) => {
        await p.waitForSelector('#result:not([hidden])', { timeout: 60_000 });
        const first = await p.textContent('#summary');
        if (!/no longer available in ChatGPT/.test(first) || await p.isHidden('#refetch')) return false;
        await p.evaluate(() => { window.__mockFixed = true; });
        await p.click('#refetch');
        await p.waitForFunction(() => /1 downloaded/.test(document.getElementById('summary').textContent) && !/failed/.test(document.getElementById('summary').textContent), null, { timeout: 30_000 });
        return true;
      });
      // file input
      const page = await ctx.newPage();
      await page.goto(`chrome-extension://${id}/exporter.html`);
      const tmp = (name, text) => { const f = path.join(work, name); fs.writeFileSync(f, text); return f; };
      fs.mkdirSync(work, { recursive: true });
      const shows = (re) => page.waitForFunction((src) => new RegExp(src).test(document.getElementById('openerr').textContent), re.source, { timeout: 10_000 }).then(() => true, () => false);
      await page.setInputFiles('#json', tmp('bad.json', '{ not json'));
      check(await shows(/not valid JSON/), 'file: invalid JSON is explained');
      await page.setInputFiles('#json', tmp('other.json', '{"hello": 1}'));
      check(await shows(/not a ChatGPT conversation/), 'file: other JSON is explained');
      await page.setInputFiles('#json', tmp('conversations.json', JSON.stringify([{ ...body, title: 'First' }, { ...body, title: 'Second' }])));
      await page.waitForSelector('#pick:not([hidden])');
      check((await page.$$eval('#chats option', (o) => o.map((x) => x.textContent))).length === 2, 'file: data export (conversations.json) lists its chats');
      await page.selectOption('#chats', '1'); await page.click('#pickgo');
      await page.waitForSelector('#result:not([hidden])', { timeout: 60_000 });
      check(/Second/.test(await page.textContent('#title')), 'file: picked chat from the data export is exported');
      await page.close();
    } else if (mode === 'mock') {
      const raw = JSON.parse(fs.readFileSync(args[0], 'utf8'));
      for (const [cid, { body }] of Object.entries(raw)) {
        const page = await mockPage(ctx, body, {});
        await page.setViewportSize({ width: 860, height: 640 });
        await page.goto(`chrome-extension://${id}/exporter.html?tab=1&id=${cid}`);
        const outDir = path.join(work, 'mock'); fs.mkdirSync(outDir, { recursive: true });
        const r = await saveZip(page, outDir);
        const dir = Object.keys(r.files)[0].split('/')[0];
        console.log(`\n## ${dir}\n${r.steps.join('\n')}`);
        const manifest = JSON.parse(fs.readFileSync(path.join(outDir, dir, 'manifest.json'), 'utf8'));
        const all = [...manifest.files, ...manifest.generated_files]; // web images need the network: not in mock mode
        const missing = all.filter((f) => f.status !== 'downloaded' || !fs.existsSync(path.join(outDir, dir, f.path)));
        check(!missing.length, `${dir}: ${missing.length} of ${all.length} files not downloaded`);
        const md = fs.readFileSync(path.join(outDir, dir, 'chat.md'), 'utf8');
        const broken = [...md.matchAll(/\]\(((?:files|ui|writing|tool-outputs)\/[^)]+)\)/g)].map((m) => decodeURIComponent(m[1])).filter((p) => !fs.existsSync(path.join(outDir, dir, p)));
        check(!broken.length, `${dir}: broken links in chat.md: ${broken.slice(0, 3)}`);
        check(r.steps.every((x) => /^(done|warn)/.test(x)), `${dir}: a step failed or did not finish`); // warn: e.g. UI elements with problems, listed in the summary
        console.log(`files downloaded: ${all.length - missing.length}/${all.length}, chat.md broken links: ${broken.length}`);
        if (shot) { await page.evaluate(() => scrollTo(0, 0)); await page.screenshot({ path: shot }); }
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
  } catch (e) {
    check(false, `test crashed: ${e.stack || e}`);
  } finally {
    console.log('page errors:', errors.length ? errors : 'none');
    errors.push(...mockErrors);
    check(!errors.length, 'page errors');
    console.log(failures ? `${failures} check(s) failed` : 'all checks passed');
    process.exitCode = failures ? 1 : 0;
    await ctx.close();
  }
})();
