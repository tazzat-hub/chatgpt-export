// End-to-end test of the built extension (dist/extension) in Playwright's Chromium. The side panel
// page (panel.html) is opened in a tab; Chrome shows the same page in the side panel.
//   node tools/test-extension.js offline <workDir> <raw.json>        export from a file, save to a folder
//   node tools/test-extension.js mock    <workDir> <raw.json> [--shot <png>]   picker → overview → prepare → zip, fake ChatGPT tab
//   node tools/test-extension.js errors  <workDir> <raw.json> [--shot <png>]   failure scenarios (fake tab) and file input
//   node tools/test-extension.js online  <workDir> <cookies.json> <conversationId>... [--headed]
// offline: no ChatGPT tab; exports the payload from a file and compares the zip with the Node CLI
//          output, then tests "Save to folder", the folder row and Reset.
// mock:    chrome.tabs.query / sendMessage answered by a fake ChatGPT tab that serves the payload, a
//          recent-chats list and generated file contents: covers the picker, the overview (nothing
//          downloaded before Prepare), downloads, chunking and the final export without ChatGPT (CI).
// online:  opens each chat on chatgpt.com with the given cookies, picks it from "Open tabs" in the
//          panel and exports it; saves <workDir>/ext/<folder>/ for comparison.
// Exit code 1 when a check fails. workDir holds chat data: keep it outside the repo.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { unzipSync } = require('fflate');

const root = path.resolve(__dirname, '..');
const ext = path.join(root, 'dist', 'extension');
const [mode, work, ...rest] = process.argv.slice(2);
// --headed is a switch; every other --flag takes a value (--shot <png>, and for gallery --spec,
// --scale, --css: see the gallery mode below)
const flags = {}; const args = [];
for (let i = 0; i < rest.length; i++) {
  if (rest[i] === '--headed') flags.headed = true;
  else if (rest[i].startsWith('--')) flags[rest[i].slice(2)] = rest[++i];
  else args.push(rest[i]);
}
const headed = !!flags.headed;
const shot = flags.shot || null;
let failures = 0;
const check = (ok, what) => { if (!ok) { failures++; console.log('CHECK FAILED:', what); } else console.log('ok  ', what); };
const PANEL = { width: 400, height: 760 };

async function launch() {
  const profile = path.join(work, 'profile');
  const ctx = await chromium.launchPersistentContext(profile, {
    channel: 'chromium', headless: !headed, acceptDownloads: true, ...(process.env.UA ? { userAgent: process.env.UA } : {}),
    ...(flags.scale ? { deviceScaleFactor: Number(flags.scale) } : {}),
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent('serviceworker');
  return { ctx, sw, id: sw.url().split('/')[2] };
}

const visible = (page, screen, timeout = 20_000) => page.waitForSelector(`#${screen}:not([hidden])`, { timeout });
async function saveZip(page, outDir) {
  await visible(page, 's-result', 10 * 60_000);
  const steps = await page.$$eval('#steps li', (els) => els.map((e) => `${e.className.padEnd(4)} ${e.textContent}`));
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#zip')]);
  const zipPath = path.join(outDir, dl.suggestedFilename());
  await dl.saveAs(zipPath);
  const files = unzipSync(new Uint8Array(fs.readFileSync(zipPath)));
  for (const [p, bytes] of Object.entries(files)) { const f = path.join(outDir, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, bytes); }
  return { steps, files, log: await page.$eval('#log', (e) => e.textContent) };
}
async function prepareFromOverview(page) {
  await page.waitForSelector('#prepare:not([disabled])', { timeout: 60_000 });
  await page.click('#prepare');
}

// Panel page with a fake ChatGPT tab (id 1, showing chat `cid`, active) answering the content-script
// messages: the payload, a recent-chats list, and for every file a small text naming it.
// plan: { conv: <error reply>, list: <error reply>, noTab, noChatgptTab, rateLimitFirst, goneUntilRetry, slow }
async function mockPage(ctx, cid, body, plan) {
  const page = await ctx.newPage();
  await page.setViewportSize(PANEL);
  page.on('pageerror', (e) => mockErrors.push(`panel: ${e.message}`));
  await page.addInitScript(([cid, body, plan]) => {
    if (!globalThis.chrome?.tabs) return; // the sandbox frame has no extension APIs
    const enc = new TextEncoder(); const blobs = new Map(); let next = 1; let downloads = 0;
    window.__calls = {}; window.__copied = null;
    navigator.clipboard.writeText = async (t) => { window.__copied = t; };
    const b64 = (u) => btoa(String.fromCharCode(...u));
    const tab = { id: 1, windowId: 1, active: true, status: 'complete', url: `https://chatgpt.com/c/${cid}`, title: `${body.title} | ChatGPT` };
    chrome.tabs.query = async () => (plan.noChatgptTab ? [] : [tab]);
    chrome.tabs.get = async () => { if (plan.noTab) throw new Error('No tab with id: 1.'); return tab; };
    chrome.tabs.create = async (o) => { window.__created = o; return { id: 2, ...o }; };
    chrome.tabs.update = async () => tab;
    chrome.scripting.executeScript = async () => { throw new Error('Cannot access contents of the page'); };
    chrome.tabs.sendMessage = async (id, m) => {
      window.__calls[m.type] = (window.__calls[m.type] || 0) + 1;
      if (plan.noTab) throw new Error('Could not establish connection. Receiving end does not exist.');
      if (m.type === 'ping') return { ok: true };
      if (m.type === 'list') return plan.list || { ok: true, items: [{ id: '00000000-0000-4000-8000-000000000abc', title: 'An older demo chat', update_time: 1764000000 }], total: 1 };
      if (m.type === 'conversation') return plan.conv || { ok: true, body };
      if (m.type === 'download') {
        downloads++;
        if (plan.slow) await new Promise((r) => setTimeout(r, 1500));
        if (plan.rateLimitFirst && downloads === 1) return { ok: false, code: 'http', status: 429, error: 'Too many requests (HTTP 429)' };
        if (plan.goneUntilRetry && !window.__mockFixed) return { ok: false, code: 'gone', status: 404, error: 'File not found (HTTP 404)' };
        const handle = m.item.fileId || `${m.item.messageId} ${m.item.sandboxPath}`;
        const bytes = enc.encode(`Demo file for ${m.item.kind} ${handle}\n`.repeat(20)); const t = next++; blobs.set(t, bytes);
        return { ok: true, token: t, size: bytes.length, mime: 'text/plain' };
      }
      if (m.type === 'chunk') return { ok: true, b64: b64(blobs.get(m.token).slice(m.start, m.end)) };
      if (m.type === 'release') { blobs.delete(m.token); return { ok: true }; }
      return { ok: false, error: 'unknown ' + m.type };
    };
  }, [cid, body, plan]);
  return page;
}
const mockErrors = [];
const calls = (page) => page.evaluate(() => window.__calls);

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
  const panelUrl = `chrome-extension://${id}/panel.html`;
  const errors = [];
  ctx.on('page', (p) => p.on('pageerror', (e) => errors.push(`${p.url().slice(0, 60)}: ${e.message}`)));
  try {
    check(await sw.evaluate(async () => (await chrome.sidePanel.getPanelBehavior()).openPanelOnActionClick), 'toolbar button opens the side panel');
    if (mode === 'offline') {
      // the sandbox's CSP (manifest content_security_policy.sandbox): model code may be evaluated,
      // but nothing can be fetched or loaded
      const sb = await ctx.newPage();
      await sb.goto(`chrome-extension://${id}/sandbox.html`);
      const csp = await sb.evaluate(async () => {
        const blocked = async (f) => { try { await f(); return false; } catch { return true; } };
        return {
          evaluates: (() => { try { return new Function('a', 'return a * 2')(21) === 42; } catch { return false; } })(),
          core: typeof window.EXPORT_ASSETS === 'object',
          fetchHttps: await blocked(() => fetch('https://chatgpt.com/')),
          fetchData: await blocked(() => fetch('data:text/plain,x')),
          image: await new Promise((res) => { const i = new Image(); i.onload = () => res(false); i.onerror = () => res(true); i.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'; }),
        };
      });
      await sb.close();
      check(csp.evaluates && csp.core, `sandbox: scripts load and code can be evaluated ${JSON.stringify(csp)}`);
      check(csp.fetchHttps && csp.fetchData && csp.image, 'sandbox: CSP blocks fetch and images');
      const raw = JSON.parse(fs.readFileSync(args[0], 'utf8'));
      const { execFileSync } = require('child_process');
      const nodeOut = path.join(work, 'node'); fs.rmSync(nodeOut, { recursive: true, force: true });
      execFileSync(process.execPath, [path.join(root, 'tools', 'export.js'), nodeOut, args[0]]);
      for (const [cid, { body }] of Object.entries(raw)) {
        const f = path.join(work, `${cid}.conversation.json`);
        fs.writeFileSync(f, JSON.stringify(body));
        const page = await ctx.newPage();
        await page.setViewportSize(PANEL);
        page.on('pageerror', (e) => errors.push(`panel: ${e.message}`));
        await page.goto(panelUrl);
        await visible(page, 's-empty'); // no ChatGPT tab in this browser
        await page.click('#s-empty .to-file');
        await page.setInputFiles('#json', f);
        await prepareFromOverview(page);
        const outDir = path.join(work, 'ext'); fs.mkdirSync(outDir, { recursive: true });
        const r = await saveZip(page, outDir);
        const dir = Object.keys(r.files)[0].split('/')[0];
        console.log(`\n## ${dir}\n${r.steps.join('\n')}`);
        const cmp = compare(path.join(nodeOut, dir), path.join(outDir, dir));
        console.log('compare node vs extension:', { ...cmp, onlyA: cmp.onlyA.slice(0, 5), onlyB: cmp.onlyB.slice(0, 5), differ: cmp.differ.slice(0, 5) });
        check(!cmp.onlyA.length && !cmp.onlyB.length && !cmp.differ.length, `${dir}: extension output equals the CLI output`);
        check(await page.isHidden('#problems'), 'no "Copy error details" when nothing failed');
        check(/No folder chosen yet/.test(await page.textContent('#folder-label')) && await page.isHidden('#folder-reset'), 'folder row: none chosen, no Reset');
        // "Save to folder": the picker is replaced by a folder in the origin-private file system, then read back
        await page.evaluate(async () => { const opfs = await navigator.storage.getDirectory(); const d = await opfs.getDirectoryHandle('Chat exports', { create: true }); window.showDirectoryPicker = async () => d; });
        await page.click('#folder');
        await page.waitForFunction(() => /^Saved to|^Could not/.test(document.getElementById('saved').textContent), null, { timeout: 120_000 });
        const saved = await page.$eval('#saved', (e) => e.textContent);
        const written = await page.evaluate(async (d) => {
          const out = {};
          const walk = async (h, pre) => { for await (const [n, c] of h.entries()) { if (c.kind === 'directory') await walk(c, pre + n + '/'); else out[pre + n] = (await c.getFile()).size; } };
          await walk(await (await (await navigator.storage.getDirectory()).getDirectoryHandle('Chat exports')).getDirectoryHandle(d), '');
          return out;
        }, dir);
        const zipped = Object.entries(r.files).filter(([p]) => !p.endsWith('/')).map(([p, b]) => [p.slice(dir.length + 1), b.length]);
        const sizeMismatch = zipped.filter(([p, n]) => written[p] !== n).map(([p]) => p);
        check(/^Saved to Chat exports\//.test(saved) && !sizeMismatch.length && Object.keys(written).length === zipped.length, `${dir}: save to folder (${Object.keys(written).length} files written, ${zipped.length} in zip)`);
        await page.waitForFunction(() => /Saving to: Chat exports/.test(document.getElementById('folder-label').textContent));
        check(await page.isVisible('#folder-reset'), 'folder row shows the remembered folder and Reset');
        await page.reload(); // the folder is remembered across reloads; Reset forgets it
        await visible(page, 's-empty'); await page.click('#s-empty .to-file'); await page.setInputFiles('#json', f);
        await prepareFromOverview(page); await visible(page, 's-result', 60_000);
        await page.waitForFunction(() => /Saving to: Chat exports/.test(document.getElementById('folder-label').textContent));
        await page.click('#folder-reset');
        await page.waitForFunction(() => /No folder chosen yet/.test(document.getElementById('folder-label').textContent));
        check(await page.isHidden('#folder-reset'), 'Reset forgets the folder');
        await page.close();
      }
    } else if (mode === 'mock') {
      const raw = JSON.parse(fs.readFileSync(args[0], 'utf8'));
      for (const [cid, { body }] of Object.entries(raw)) {
        const page = await mockPage(ctx, cid, body, {});
        await page.goto(panelUrl);
        await page.waitForSelector('#this-tab .px-card', { timeout: 20_000 });
        check((await page.textContent('#this-tab')).includes(body.title), `${cid.slice(0, 8)}: picker shows the chat of this tab by title`);
        await page.waitForSelector('#recent .px-row');
        check(/An older demo chat/.test(await page.textContent('#recent')), 'picker lists recent chats');
        let c = await calls(page);
        check(!c.conversation && !c.download, 'nothing read or downloaded before a chat is chosen');
        await page.click('#this-tab .px-card');
        await page.waitForSelector('#prepare:not([disabled])', { timeout: 60_000 });
        const chips = await page.textContent('#stats');
        c = await calls(page);
        check(/message/.test(chips) && c.conversation === 1 && !c.download, `overview shows counts, nothing downloaded yet ("${chips}")`);
        await page.click('#prepare');
        const outDir = path.join(work, 'mock'); fs.mkdirSync(outDir, { recursive: true });
        const r = await saveZip(page, outDir);
        const dir = Object.keys(r.files)[0].split('/')[0];
        console.log(`\n## ${dir}\n${r.steps.join('\n')}`);
        const manifest = JSON.parse(fs.readFileSync(path.join(outDir, dir, 'manifest.json'), 'utf8'));
        const all = [...manifest.files, ...manifest.generated_files]; // web images need the network: not in mock mode
        const missing = all.filter((f) => f.status !== 'downloaded' || !fs.existsSync(path.join(outDir, dir, f.path)));
        check(!missing.length, `${dir}: ${all.length - missing.length}/${all.length} files downloaded`);
        if (cid.includes('-edge-')) {
          const reports = manifest.generated_files.filter((f) => f.sandbox_path.endsWith('/report.json'));
          check(reports.length === 2 && reports[0].sandbox_path === reports[1].sandbox_path && reports[0].path !== reports[1].path &&
            reports.every((f) => Buffer.from(r.files[`${dir}/${f.path}`] || []).toString('utf8').includes(`sandbox ${f.message_id} ${f.sandbox_path}`)),
          'generated files with the same sandbox path use their own message IDs and ZIP entries');
        }
        const md = fs.readFileSync(path.join(outDir, dir, 'chat.md'), 'utf8');
        const broken = [...md.matchAll(/\]\(((?:files|ui|writing|tool-outputs)\/[^)]+)\)/g)].map((m) => decodeURIComponent(m[1])).filter((p) => !fs.existsSync(path.join(outDir, dir, p)));
        check(!broken.length, `${dir}: no broken links in chat.md ${broken.slice(0, 3)}`);
        check(r.steps.every((x) => /^(done|warn)/.test(x)), `${dir}: every step finished`); // warn: e.g. UI elements with problems, listed in the result
        if (shot) await page.screenshot({ path: shot, fullPage: true });
        await page.click('#another');
        await page.waitForSelector('#this-tab .px-card');
        check(true, 'Export another chat returns to the picker');
        await page.close();
      }
    } else if (mode === 'gallery') {
      // Screenshots of every panel screen in light and dark (fake tab), for design review and docs:
      // <workDir>/<screen>-<light|dark>.png. Not part of npm test.
      // With --spec <file.json>, only the listed shots, each at its own size (tools/store-screenshots.js):
      //   [{ "shot": "0155-ready", "out": "ready.png", "scheme": "light", "width": 360, "height": 560, "plan": {...} }]
      // "plan" is merged into the shot's fake-tab plan (e.g. a longer recent-chats list); "collapse": true
      // closes the open sections (Activity, Details) for a short panel. --scale <n> sets
      // the device scale factor, --css <file> adds a style sheet to the panel (fonts).
      const [[cid, { body }]] = Object.entries(JSON.parse(fs.readFileSync(args[0], 'utf8')));
      const pick = async (p) => { await p.waitForSelector('#this-tab .px-card', { timeout: 20_000 }); await p.click('#this-tab .px-card'); };
      const shots = [
        ['0110-empty', { noChatgptTab: true }, (p) => visible(p, 's-empty')],
        ['0120-picker', {}, (p) => p.waitForSelector('#recent .px-row')],
        ['0125-picker-logged-out', { list: { ok: false, code: 'logged-out', error: 'not logged in' } }, (p) => p.waitForSelector('#recent-note:not([hidden])')],
        ['0130-overview', {}, async (p) => { await pick(p); await p.waitForSelector('#prepare:not([disabled])'); await p.click('.px-collapse summary'); }],
        ['0140-preparing', { slow: true }, async (p) => { await pick(p); await prepareFromOverview(p); await p.waitForSelector('#steps li.run'); }],
        ['0155-ready', {}, async (p) => { await pick(p); await prepareFromOverview(p); await visible(p, 's-result', 60_000); }],
        ['0150-ready-problems', { goneUntilRetry: true }, async (p) => { await pick(p); await prepareFromOverview(p); await visible(p, 's-result', 60_000); await p.click('#problems-title'); await p.click('#logbox summary'); }],
        ['0160-error', { conv: { ok: false, code: 'logged-out', error: 'not logged in' } }, async (p) => { await pick(p); await visible(p, 's-error'); await p.click('#logbox summary'); }],
        ['0170-file', {}, async (p) => { await p.waitForSelector('#this-tab .px-card'); await p.click('[data-for~="s-pick"] .to-file'); await visible(p, 's-file'); }],
        ['0180-privacy', {}, async (p) => { await p.waitForSelector('#this-tab .px-card'); await p.click('#menu summary'); await p.click('#open-privacy'); await p.waitForSelector('#privacy:not([hidden])'); }],
        ['0142-preparing-retry', { rateLimitFirst: true }, async (p) => { await pick(p); await prepareFromOverview(p); await p.waitForSelector('#waitnote:not([hidden])'); await p.$eval('#logbox', (d) => { d.open = true; }); }],
      ];
      const byName = Object.fromEntries(shots.map(([name, plan, go]) => [name, { plan, go }]));
      const list = flags.spec ? JSON.parse(fs.readFileSync(flags.spec, 'utf8'))
        : ['light', 'dark'].flatMap((scheme) => shots.map(([name]) => ({ shot: name, scheme, out: `${name}-${scheme}.png` })));
      const css = flags.css ? fs.readFileSync(flags.css, 'utf8') : null;
      for (const s of list) {
        if (!byName[s.shot]) throw new Error(`unknown gallery shot ${s.shot}`);
        const { plan, go } = byName[s.shot];
        const page = await mockPage(ctx, cid, body, { ...plan, ...s.plan });
        if (s.width) await page.setViewportSize({ width: s.width, height: s.height });
        await page.emulateMedia({ colorScheme: s.scheme });
        await page.goto(panelUrl);
        if (css) await page.addStyleTag({ content: css });
        await go(page);
        if (css) await page.evaluate(() => document.fonts.ready);
        if (s.collapse) await page.$$eval('details[open]', (ds) => ds.forEach((d) => { d.open = false; }));
        await page.evaluate(() => document.activeElement?.blur()); // no focus ring in the picture
        await page.waitForTimeout(300);
        await page.screenshot({ path: path.join(work, s.out) });
        await page.close();
      }
      check(true, `gallery: ${list.length} screenshots in ${work}`);
    } else if (mode === 'errors') {
      // Failure scenarios with the fake tab; each must end in a clear message, not a hang.
      const [[cid, { body }]] = Object.entries(JSON.parse(fs.readFileSync(args[0], 'utf8')));
      const scenario = async (name, plan, expect) => {
        const page = await mockPage(ctx, cid, body, plan);
        await page.goto(panelUrl);
        const ok = await expect(page).catch((e) => { console.log('   ', e.message.split('\n')[0]); return false; });
        check(ok, `error scenario: ${name}`);
        await page.close();
      };
      const pickThisTab = async (p) => { await p.waitForSelector('#this-tab .px-card', { timeout: 20_000 }); await p.click('#this-tab .px-card'); };
      const errorText = async (p) => { await visible(p, 's-error'); return p.textContent('#s-error'); };
      await scenario('not logged in; Copy error details leaves out the chat id', { conv: { ok: false, code: 'logged-out', error: 'not logged in to ChatGPT' } }, async (p) => {
        await pickThisTab(p);
        if (!/not logged in/.test(await errorText(p))) return false;
        if (shot) await p.screenshot({ path: shot });
        await p.click('[data-for~="s-error"] .copy-details');
        const copied = await p.evaluate(() => window.__copied);
        return /Error: You are not logged in/.test(copied) && !copied.includes(cid) && !copied.includes(body.title);
      });
      await scenario('chat not found (404)', { conv: { ok: false, code: 'gone', status: 404, error: 'Conversation not found (HTTP 404)' } }, async (p) => { await pickThisTab(p); return /could not find this chat/.test(await errorText(p)); });
      await scenario('security check page', { conv: { ok: false, code: 'challenge', status: 403, error: 'web page instead of data' } }, async (p) => { await pickThisTab(p); return /security check/.test(await errorText(p)); });
      await scenario('ChatGPT tab closed', { noTab: true }, async (p) => { await pickThisTab(p); return /Lost the connection|closed/.test(await errorText(p)); });
      await scenario('recent chats while logged out', { list: { ok: false, code: 'logged-out', error: 'not logged in to ChatGPT' } }, async (p) => {
        await p.waitForSelector('#recent-note:not([hidden])'); return /Log in to ChatGPT/.test(await p.textContent('#recent-note'));
      });
      await scenario('no ChatGPT tab: "Open ChatGPT" opens one', { noChatgptTab: true }, async (p) => {
        await visible(p, 's-empty'); await p.click('#open-chatgpt');
        return (await p.evaluate(() => window.__created?.url)) === 'https://chatgpt.com/';
      });
      await scenario('rate limited once, then retried; no "Copy error details" on success', { rateLimitFirst: true }, async (p) => {
        await pickThisTab(p); await prepareFromOverview(p); await visible(p, 's-result', 60_000);
        return /1\/1 downloaded/.test(await p.textContent('#steps')) && /retry 1/.test(await p.textContent('#log')) && await p.isHidden('#problems');
      });
      await scenario('Cancel while downloading returns to the overview', { slow: true }, async (p) => {
        await pickThisTab(p); await prepareFromOverview(p); await visible(p, 's-progress');
        await p.click('#cancel'); await visible(p, 's-overview');
        await p.waitForTimeout(2500);
        return p.isHidden('#s-result');
      });
      await scenario('file deleted in ChatGPT, then "Retry failed downloads"', { goneUntilRetry: true }, async (p) => {
        await pickThisTab(p); await prepareFromOverview(p); await visible(p, 's-result', 60_000);
        await p.click('#problems-title'); // the problem list is collapsed at first
        if (!/no longer available in ChatGPT/.test(await p.textContent('#problems')) || await p.isHidden('#refetch') || await p.isHidden('#problems .copy-details')) return false;
        await p.evaluate(() => { window.__mockFixed = true; });
        await p.click('#refetch');
        await p.waitForFunction(() => !document.getElementById('s-result').hidden && /1 downloaded/.test(document.getElementById('summary').textContent) && !/failed/.test(document.getElementById('summary').textContent), null, { timeout: 30_000 });
        return p.isHidden('#problems');
      });
      // file input
      const page = await mockPage(ctx, cid, body, { noChatgptTab: true });
      await page.goto(panelUrl);
      await visible(page, 's-empty'); await page.click('#s-empty .to-file');
      const tmp = (name, text) => { const f = path.join(work, name); fs.writeFileSync(f, text); return f; };
      const shows = (re) => page.waitForFunction((src) => new RegExp(src).test(document.getElementById('openerr').textContent), re.source, { timeout: 10_000 }).then(() => true, () => false);
      await page.setInputFiles('#json', tmp('bad.json', '{ not json'));
      check(await shows(/not valid JSON/), 'file: invalid JSON is explained');
      await page.setInputFiles('#json', tmp('other.json', '{"hello": 1}'));
      check(await shows(/not a ChatGPT conversation/), 'file: other JSON is explained');
      await page.setInputFiles('#json', tmp('conversations.json', JSON.stringify([{ ...body, title: 'First' }, { ...body, title: 'Second' }])));
      await page.waitForSelector('#file-pick:not([hidden])');
      check((await page.$$('#file-chats .px-row')).length === 2, 'file: data export (conversations.json) lists its chats');
      await page.fill('#fq', 'sec');
      check((await page.$$('#file-chats .px-row')).length === 1, 'file: search filters the chats');
      await page.click('#file-chats .px-row');
      await prepareFromOverview(page);
      await visible(page, 's-result', 60_000);
      check(/Second/.test(await page.textContent('#ptitle')), 'file: picked chat from the data export is exported');
      await page.close();
    } else if (mode === 'online') {
      const [cookieFile, ...ids] = args;
      await ctx.addCookies(JSON.parse(fs.readFileSync(cookieFile, 'utf8')));
      for (const cid of ids) {
        const chat = await ctx.newPage();
        await chat.goto(`https://chatgpt.com/c/${cid}`, { waitUntil: 'domcontentloaded' });
        await chat.waitForTimeout(4000);
        console.log('chat page title:', await chat.title());
        const page = await ctx.newPage();
        await page.setViewportSize(PANEL);
        page.on('pageerror', (e) => errors.push(`panel: ${e.message}`));
        await page.goto(panelUrl);
        const outDir = path.join(work, 'ext'); fs.mkdirSync(outDir, { recursive: true });
        try {
          await page.waitForSelector(`#open-tabs [data-id="${cid}"], #this-tab [data-id="${cid}"]`, { timeout: 30_000 });
          await page.click(`[data-id="${cid}"]`);
          await prepareFromOverview(page);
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
    errors.push(...mockErrors);
    check(!errors.length, `no page errors ${errors.length ? JSON.stringify(errors) : ''}`);
    console.log(failures ? `${failures} check(s) failed` : 'all checks passed');
    process.exitCode = failures ? 1 : 0;
    await ctx.close();
  }
})();
