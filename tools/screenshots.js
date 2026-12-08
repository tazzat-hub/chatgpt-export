// README screenshots from the demo chat (test/fixtures/demo.json, invented content):
//   node tools/screenshots.js <exportedDemoFolder> <outDir>
// chat-dark.png / chat-light.png: chat.html after using the interactive card;
// versions.png: the regenerated answer with its version switcher; mermaid.png: a drawn diagram.
const path = require('path');
const { chromium } = require('playwright');

const [dir, out] = process.argv.slice(2);
// page coordinates (boundingBox is relative to the viewport)
const absBox = async (page, loc) => { const b = await loc.boundingBox(); const y = await page.evaluate(() => scrollY); return { ...b, y: b.y + y }; };
const url = (f) => 'file:///' + path.resolve(dir, f).replace(/\\/g, '/');

(async () => {
  const browser = await chromium.launch();
  for (const theme of ['dark', 'light']) {
    const page = await browser.newPage({ viewport: { width: 900, height: 1000 }, deviceScaleFactor: 2, colorScheme: theme });
    await page.goto(url('chat.html'));
    await page.waitForTimeout(500);
    // use the card: one more night, daily spend 80
    await page.locator('.d-button').nth(1).click();
    await page.locator('input.d-slider').first().fill('80');
    await page.waitForTimeout(200);
    const answer = page.locator('.d-card').first();
    await answer.scrollIntoViewIfNeeded();
    const box = await absBox(page, answer);
    await page.screenshot({ path: path.join(out, `chat-${theme}.png`), clip: { x: 0, y: Math.max(0, box.y - 260), width: 900, height: 900 }, fullPage: true });
    if (theme === 'dark') {
      const last = page.locator('.version-pager').last();
      await last.scrollIntoViewIfNeeded();
      const b = await absBox(page, last.locator('xpath=..'));
      await page.screenshot({ path: path.join(out, 'versions.png'), clip: { x: 0, y: Math.max(0, b.y - 80), width: 900, height: 760 }, fullPage: true });
      const diagram = page.locator('.d-mermaid').first();
      await diagram.scrollIntoViewIfNeeded();
      await page.waitForSelector('.d-mermaid-view svg');
      await diagram.screenshot({ path: path.join(out, 'mermaid.png') });
    }
    await page.close();
  }
  await browser.close();
  console.log('screenshots written to', out);
})();
