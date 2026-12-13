// README screenshots, all from the demo chat (test/fixtures/demo.json, invented content), each in a
// light and a dark version for <picture>:
//   node tools/screenshots.js <demoSiteDir> <outDir>     (npm run screenshots does the whole chain)
// <demoSiteDir> comes from tools/demo-site.js. Needs the built extension (npm run build) for the
// side panel screenshots, which come from the gallery mode of tools/test-extension.js.
//   chat-*.png      chat.html from the top: title, the question with its attachment, the
//                   interactive budget after moving its slider, and the chart
//   versions-*.png  the regenerated answer with its version switcher, math, code and a table
//   mermaid-*.png   a drawn diagram
//   panel-picker-*.png, panel-ready-*.png, panel-error-*.png   the side panel
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');

const [dir, out] = process.argv.slice(2);
if (!dir || !out) { console.error('usage: node tools/screenshots.js <demoSiteDir> <outDir>'); process.exit(2); }
const root = path.resolve(__dirname, '..');
const url = 'file:///' + path.resolve(dir, 'chat.html').replace(/\\/g, '/');
// page coordinates (boundingBox is relative to the viewport)
const absBox = async (page, loc) => { const b = await loc.boundingBox(); const y = await page.evaluate(() => scrollY); return { ...b, y: b.y + y }; };
const W = 1000;

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  for (const theme of ['dark', 'light']) {
    const page = await browser.newPage({ viewport: { width: W, height: 900 }, deviceScaleFactor: 2, colorScheme: theme });
    await page.addInitScript(() => { try { localStorage.clear(); } catch {} });
    await page.goto(url);
    await page.waitForTimeout(600);
    // use the card: daily spend 80 (3 nights, as the question asks)
    await page.locator('input.d-slider').first().fill('80');
    await page.evaluate(() => document.activeElement?.blur()); // no focus ring in the picture
    await page.waitForTimeout(300);
    // the floating "Search & view" button would sit on top of the content in a crop
    await page.addStyleTag({ content: '.cx-pill{visibility:hidden}' });
    const chart = await absBox(page, page.locator('.d-chart').first());
    await page.screenshot({ path: path.join(out, `chat-${theme}.png`), clip: { x: 0, y: 0, width: W, height: Math.round(chart.y + chart.height + 8) }, fullPage: true });

    const pager = page.locator('.version-pager').last();
    await pager.scrollIntoViewIfNeeded();
    const question = await absBox(page, page.locator('.turn.user').nth(1));
    const table = await absBox(page, page.locator('table').last());
    await page.screenshot({ path: path.join(out, `versions-${theme}.png`), clip: { x: 0, y: Math.round(question.y - 16), width: W, height: Math.round(table.y + table.height - question.y + 40) }, fullPage: true });

    const diagram = page.locator('.d-mermaid').first();
    await diagram.scrollIntoViewIfNeeded();
    await page.waitForSelector('.d-mermaid-view svg');
    await diagram.screenshot({ path: path.join(out, `mermaid-${theme}.png`) });
    await page.close();
  }
  await browser.close();

  // side panel: the gallery of every panel screen, then the three the README shows
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'panel-shots-'));
  execFileSync(process.execPath, [path.join(root, 'tools', 'test-extension.js'), 'gallery', work, path.join(root, 'test', 'fixtures', 'demo.json')], { stdio: 'inherit' });
  for (const [from, to] of [['0120-picker', 'panel-picker'], ['0155-ready', 'panel-ready'], ['0160-error', 'panel-error']]) {
    for (const theme of ['light', 'dark']) fs.copyFileSync(path.join(work, `${from}-${theme}.png`), path.join(out, `${to}-${theme}.png`));
  }
  fs.rmSync(work, { recursive: true, force: true });
  console.log('screenshots written to', out);
})();
