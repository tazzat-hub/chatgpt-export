// Viewer test for the exported fixtures (run after tools/export.js on test/fixtures/*.json):
//   node test/check-viewer.js <outDir>
// demo: interactive card updates, chart and Mermaid diagram are drawn, version switcher works,
//       no network, no page errors.
// edge: broken model code never freezes the page and every failure is shown on the element.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const out = process.argv[2];
const dirOf = (prefix) => path.join(out, fs.readdirSync(out).find((d) => d.startsWith(prefix)));
const url = (dir, f = 'chat.html') => 'file:///' + path.resolve(dir, f).replace(/\\/g, '/');
let failures = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failures++; };

// A small solid-colour PNG (the CLI export downloads nothing, so the test supplies image files).
function png(w, h, [r, g, b]) {
  const zlib = require('zlib');
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const x of buf) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set([r, g, b], y * (w * 3 + 1) + 1 + x * 3);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// Floating panel on the demo chat: theme, filters (with the version switcher), search, actions.
async function controlsChecks(page) {
  await page.locator('.version-pager').first().locator('button').last().click(); // back to 2/2: all six turns
  await page.waitForTimeout(400);
  const panel = page.locator('.cx-panel');
  if (!(await panel.isVisible())) await page.click('.cx-pill');
  check(await panel.isVisible(), 'panel: the pill opens the control panel');

  const theme = () => page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  await page.click('.cx-theme [data-mode=light]'); const light = await theme();
  await page.click('.cx-theme [data-mode=dark]'); const dark = await theme();
  await page.click('.cx-theme [data-mode=auto]'); const auto = await theme();
  check(light === 'light' && dark === 'dark' && auto === null, `theme control switches data-theme (${light}, ${dark}, ${auto})`);

  // State of the chat as the filters see it
  const state = () => page.evaluate(() => {
    const vis = (e) => e.checkVisibility();
    const turns = [...document.querySelectorAll('.turns > .turn')];
    const line = document.querySelector('.cx-shown').textContent;
    const visibleOf = (cat) => cat === 'text'
      ? [...document.querySelectorAll('[data-cx-cat~=text] > :not([data-cx-cat]):not(:has([data-cx-cat]))')].filter(vis).length
      : [...document.querySelectorAll(`[data-cx-cat~=${cat}]`)].filter(vis).length;
    return { total: turns.length, shown: turns.filter(vis).length, line, vis: Object.fromEntries(['user', 'text', 'code', 'media', 'ui', 'work'].map((c) => [c, visibleOf(c)])) };
  });
  const all = await state();
  check(all.line === `Showing ${all.total} of ${all.total} messages` && Object.values(all.vis).every((n) => n > 0), `filters: every category present and shown (${JSON.stringify(all.vis)}, "${all.line}")`);
  for (const cat of ['user', 'text', 'code', 'media', 'ui', 'work']) {
    const box = page.locator(`.cx-filter[data-cat=${cat}] input`);
    await box.uncheck();
    const s = await state();
    // the demo's only file is attached to a user message
    const others = Object.entries(s.vis).filter(([c]) => c !== cat && c !== 'user' && c !== 'text' && !(cat === 'user' && c === 'media'));
    check(s.vis[cat] === 0 && s.line === `Showing ${s.shown} of ${s.total} messages` && (cat !== 'user' || s.shown === s.total - 3) && others.every(([, n]) => n > 0),
      `filter "${cat}" hides its pieces, keeps the others; "${s.line}"`);
    await box.check();
  }
  await page.locator('.cx-filter[data-cat=user] input').uncheck();
  await page.locator('.cx-filter[data-cat=work] input').uncheck();
  await page.click('.cx-reset');
  const reset = await state();
  check(reset.line === all.line && JSON.stringify(reset.vis) === JSON.stringify(all.vis) && await page.locator('.cx-filter input:not(:checked)').count() === 0, 'filters: Reset filters restores everything');

  // filters survive the version switcher redrawing the turns
  await page.locator('.cx-filter[data-cat=work] input').uncheck();
  await page.locator('.version-pager').first().locator('button').last().click();
  await page.waitForTimeout(400);
  const redrawn = await state();
  check(redrawn.vis.work === 0 && redrawn.total === 4 && redrawn.line === `Showing ${redrawn.shown} of 4 messages` && /1\/2/.test(await page.locator('.version-pager').first().textContent()),
    `filters survive the version switcher re-rendering the turns ("${redrawn.line}")`);
  await page.locator('.version-pager').first().locator('button').last().click();
  await page.waitForTimeout(400);
  await page.click('.cx-reset');

  // search: "/" focuses it; a match in a closed "Worked" section opens it
  await page.click('.cx-collapse');
  await page.locator('main h1').click();
  await page.keyboard.press('/');
  check(await page.evaluate(() => document.activeElement?.classList.contains('cx-search-input')), 'search: "/" focuses the search box');
  await page.keyboard.type('budget hotel');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  const count = () => page.locator('.cx-search-count').textContent();
  const first = await count();
  const workOpen = await page.evaluate(() => document.querySelector('details.work').open);
  const hl = await page.evaluate(() => [CSS.highlights.get('cx-search')?.size, CSS.highlights.get('cx-search-current')?.size]);
  check(/^\d of 2$/.test(first) && workOpen && hl[1] === 1 && hl[0] === 1, `search: "budget hotel" found twice (${first}), highlighted, closed Worked section opened`);
  await page.keyboard.press('Enter'); const second = await count();
  await page.keyboard.press('Shift+Enter'); const back = await count();
  check(second !== first && back === first, `search: Enter / Shift+Enter move between matches (${first} → ${second} → ${back})`);
  await page.locator('.cx-filter[data-cat=work] input').uncheck();
  await page.waitForTimeout(300);
  check(await count() === '1 of 1', `search skips content hidden by filters (${await count()})`);
  await page.click('.cx-reset');
  await page.locator('.cx-search-input').press('Escape');
  check(await page.inputValue('.cx-search-input') === '' && await page.evaluate(() => CSS.highlights.get('cx-search-current').size === 0), 'search: Esc clears the search');

  // expand / collapse, jump, j/k
  await page.click('.cx-expand');
  const opened = await page.evaluate(() => [...document.querySelectorAll('details.work')].every((d) => d.open));
  await page.click('.cx-collapse');
  const closed = await page.evaluate(() => [...document.querySelectorAll('details.work')].every((d) => !d.open));
  check(opened && closed, 'Expand all / Collapse all open and close the Worked sections');
  await page.click('.cx-bottom'); const yb = await page.evaluate(() => scrollY);
  await page.click('.cx-top'); const yt = await page.evaluate(() => scrollY);
  check(yb > 0 && yt === 0, 'Jump to bottom / top');
  await page.locator('main h1').click();
  await page.keyboard.press('j'); await page.keyboard.press('j'); const yj = await page.evaluate(() => scrollY);
  await page.keyboard.press('k'); const yk = await page.evaluate(() => scrollY);
  check(yj > 0 && yk < yj, `keyboard: j / k move between messages (${yj} → ${yk})`);
  check(await page.locator('.cx-outline-link').count() === 3, 'outline lists your 3 messages');
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ offline: true });
  const responsive = async (page) => Promise.race([page.evaluate(() => true), new Promise((r) => setTimeout(() => r(false), 6000))]);

  // ---- demo ----
  {
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    const remote = []; page.on('request', (r) => { if (/^https?:/.test(r.url())) remote.push(r.url()); });
    await page.goto(url(dirOf('Lisbon')));
    await page.waitForTimeout(1500);
    const total = () => page.locator('.d-card .d-title, .d-card [class*=title]').last().textContent();
    const before = await page.locator('.d-card').first().textContent();
    await page.locator('.d-card .d-button').nth(1).click();
    await page.locator('.d-card input.d-slider').first().fill('80');
    await page.waitForTimeout(200);
    const after = await page.locator('.d-card').first().textContent();
    check(/3 nights/.test(before) && /€315/.test(before) && /4 nights/.test(after) && /€500/.test(after), 'interactive card: + button and slider update the total (€315 → €500)');
    check(await page.locator('.d-chart svg, svg.d-chart, .d-chart').count() > 0, 'chart widget drawn');
    check(await page.locator('.d-mermaid-view svg').count() === 1, 'Mermaid diagram drawn');
    check(await page.locator('.d-math-block math').count() === 1, 'Markdown: $$ display math drawn');
    await page.locator('.d-mermaid .d-seg button', { hasText: 'Code' }).click();
    check(await page.locator('.d-mermaid pre.d-pre').isVisible() && !(await page.locator('.d-mermaid-view').isVisible()), 'Mermaid: Code view shows the source');
    const pager = page.locator('.version-pager').first();
    check(/2\/2/.test(await pager.textContent()), 'version switcher shows 2/2');
    await pager.locator('button').first().click();
    await page.waitForTimeout(200);
    check(/1\/2/.test(await page.locator('.version-pager').first().textContent()) && /Split per night/.test(await page.textContent('main')), 'version switcher shows the other answer');
    await controlsChecks(page);
    check(!errors.length, `no page errors ${errors.join(' | ')}`);
    check(!remote.length, `no network requests ${remote.slice(0, 3).join(' ')}`);
    const ui = await ctx.newPage();
    const uiErr = []; ui.on('pageerror', (e) => uiErr.push(e.message));
    const uiAssets = new Set();
    ui.on('response', (r) => {
      if (r.ok() && r.url().startsWith('file:')) uiAssets.add(new URL(r.url()).pathname.split('/').pop());
    });
    await ui.goto(url(dirOf('Lisbon'), 'ui/001-1.html'));
    await ui.locator('.d-card .d-button').nth(1).click();
    check(/Lisbon trip budget/.test(await ui.textContent('body')) && /4 nights/.test(await ui.textContent('.d-card')) && !uiErr.length,
      'standalone UI renders and responds to clicks offline');
    check(['ui-viewer.css', 'ui-runtime.js'].every((name) => uiAssets.has(name)), 'standalone UI loads shared local styles and runtime');
  }

  // ---- edge ----
  {
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url(dirOf('Edge')));
    await page.waitForTimeout(5000);
    check(await responsive(page), 'page loads despite an endless loop in render');
    const text = await page.textContent('main');
    check(/interactive rendering failed: .*loop/.test(text), 'endless loop in render: fallback text and a message');
    check(/kept re-rendering itself/.test(text), 're-render storm: stopped with a message');
    check(/interactive rendering failed: .*missing is not defined/.test(text), 'code that throws: fallback text and the error');
    check(/Tickets cost \$5 and \$10\./.test(text), 'Markdown: prices with $ stay text');
    check(await page.locator('.d-math math').count() === 3 && await page.locator('.d-math-block math[display=block]').count() === 1, 'Markdown: \\( \\), $…$ and \\[ \\] math drawn (3 formulas, 1 display)');
    check(/Could not draw this diagram/.test(text) && await page.locator('.d-mermaid pre.d-pre').first().isVisible(), 'invalid Mermaid: message and the code');
    await page.locator('button', { hasText: 'Freeze' }).click({ noWaitAfter: true }).catch(() => {});
    await page.waitForTimeout(4500);
    check(await responsive(page), 'endless loop on click: page stays responsive');
    check(errors.some((e) => /loop/.test(e)), 'endless loop on click: stopped by the guard');
  }

  // ---- image viewer (edge chat: upload, generated images, tool screenshot, Markdown image) ----
  {
    const dir = dirOf('Edge');
    const files = { 'files/street.png': [90, 140, 200], 'files/Yellow-tram-at-sunset.png': [240, 200, 40], 'files/Tool-image.png': [120, 120, 120], 'md-route.png': [60, 170, 90] };
    for (const [p, rgb] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true }); fs.writeFileSync(path.join(dir, p), png(64, 48, rgb)); } // "Map sketch" stays missing
    const page = await ctx.newPage();
    const remote = []; page.on('request', (r) => { if (/^https?:/.test(r.url())) remote.push(r.url()); });
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url(dir));
    await page.waitForTimeout(4500);
    const lb = page.locator('.cx-lightbox');
    const view = async () => ({ open: await lb.isVisible(), count: await page.locator('.cx-lb-count').textContent(), caption: await page.locator('.cx-lb-caption').textContent() });
    check(await page.locator('.img-missing').count() === 1, 'image viewer: the missing image shows its placeholder');
    await page.locator('.att-img').click();
    const v1 = await view();
    check(v1.open && v1.count === '1 / 3' && v1.caption === 'street.png', `image viewer: click opens it with counter and caption (${v1.count}, ${v1.caption})`);
    await page.click('.cx-lb-next'); const v2 = await view();
    await page.keyboard.press('ArrowRight'); const v3 = await view();
    await page.keyboard.press('ArrowRight'); const v4 = await view();
    await page.keyboard.press('ArrowLeft'); const v5 = await view();
    check(v2.count === '2 / 3' && v2.caption === 'Yellow tram at sunset' && v3.count === '3 / 3' && v3.caption === 'Hand-drawn route' && v4.count === '1 / 3' && v5.count === '3 / 3',
      `image viewer: next/previous by button and arrow keys, wraps around (${[v2, v3, v4, v5].map((v) => v.count).join(', ')})`);
    check((await page.getAttribute('.cx-lb-open', 'href')) === 'md-route.png' && (await page.getAttribute('.cx-lb-open', 'target')) === '_blank', 'image viewer: "Open original" links the image file in a new tab');
    await page.click('.cx-lb-close');
    check(!(await lb.isVisible()), 'image viewer: × closes it');
    await page.locator('.turn > .gen-img img').first().click();
    const v6 = await view();
    await page.mouse.click(8, 60);
    check(v6.open && v6.count === '2 / 3' && !(await lb.isVisible()), 'image viewer: backdrop click closes it');
    await page.locator('img.d-img').click();
    const v7 = await view();
    await page.keyboard.press('Escape');
    check(v7.open && !(await lb.isVisible()), 'image viewer: Esc closes it');
    if (!(await page.locator('.cx-panel').isVisible())) await page.click('.cx-pill');
    await page.click('.cx-expand');
    await page.locator('.work-tool img').click();
    const v8 = await view();
    check(v8.count === '2 / 4' && v8.caption === '', `image viewer: images in an opened Worked section join the sequence (${v8.count})`);
    await page.keyboard.press('Escape');
    const unexpected = errors.filter((e) => !/loop|re-render|missing is not defined/.test(e)); // the edge chat's own broken code
    check(!unexpected.length, `image viewer page: no page errors besides the edge cases ${unexpected.join(' | ')}`);
    check(!remote.length, `image viewer page: no network requests ${remote.slice(0, 3).join(' ')}`);
    await page.close();
  }

  await browser.close();
  console.log(failures ? `${failures} check(s) failed` : 'all viewer checks passed');
  process.exitCode = failures ? 1 : 0;
})();
