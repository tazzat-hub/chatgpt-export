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
    check(!errors.length, `no page errors ${errors.join(' | ')}`);
    check(!remote.length, `no network requests ${remote.slice(0, 3).join(' ')}`);
    const ui = await ctx.newPage(); const uiErr = []; ui.on('pageerror', (e) => uiErr.push(e.message));
    await ui.goto(url(dirOf('Lisbon'), 'ui/001-1.html')); await ui.waitForTimeout(300);
    check(/Lisbon trip budget/.test(await ui.textContent('body')) && !uiErr.length, 'standalone ui/001-1.html renders');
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

  await browser.close();
  console.log(failures ? `${failures} check(s) failed` : 'all viewer checks passed');
  process.exitCode = failures ? 1 : 0;
})();
