// For exported chats: Mermaid diagrams drawn vs failed, and every Markdown math span (to eyeball
// false positives of the $…$ rule).   node spike/math-mermaid-audit.js <chatFolder>...
const path = require('path');
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch();
  for (const dir of process.argv.slice(2)) {
    const page = await browser.newPage();
    await page.goto('file:///' + path.resolve(dir, 'chat.html').replace(/\\/g, '/'));
    await page.waitForTimeout(4000);
    const r = await page.evaluate(() => ({
      mermaid: document.querySelectorAll('.d-mermaid').length,
      drawn: document.querySelectorAll('.d-mermaid-view svg').length,
      failed: [...document.querySelectorAll('.d-mermaid .d-caption:not([hidden])')].map((e) => e.textContent.slice(0, 140)),
      math: [...document.querySelectorAll('.msg-body .d-math')].map((e) => e.querySelector('annotation')?.textContent || e.textContent).map((t) => t.slice(0, 60)),
    }));
    console.log(path.basename(dir), { mermaid: r.mermaid, drawn: r.drawn, failed: r.failed, mathSpans: r.math.length, mathSamples: [...new Set(r.math)].slice(0, 12) });
    await page.close();
  }
  await browser.close();
})();
