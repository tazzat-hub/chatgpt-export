// Open exported chat.html files (file://) in Chromium, offline: page errors, failed UI blocks,
// remote requests, missing local images.   node tools/check-html.js <chatFolder>...
const path = require('path');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  for (const dir of process.argv.slice(2)) {
    const ctx = await browser.newContext({ offline: true });
    const page = await ctx.newPage();
    const errors = []; const remote = []; const failed = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => { if (!r.url().startsWith('file:') && !r.url().startsWith('data:') && !r.url().startsWith('blob:') && !r.url().startsWith('about:')) remote.push(r.url()); });
    page.on('requestfailed', (r) => { if (r.url().startsWith('file:')) failed.push(decodeURIComponent(r.url().split('/').slice(-2).join('/'))); });
    await page.goto('file:///' + path.resolve(dir, 'chat.html').replace(/\\/g, '/'));
    await page.waitForTimeout(2500);
    const s = await page.evaluate(() => ({
      turns: document.querySelectorAll('.turn, [data-role]').length,
      blockErrors: [...document.querySelectorAll('.d-caption, div')].filter((d) => /interactive rendering failed|^RENDER ERROR/.test(d.textContent) && !d.children.length).length,
      iframes: document.querySelectorAll('iframe').length,
      images: [...document.images].length,
      brokenImages: [...document.images].filter((i) => i.complete && i.naturalWidth === 0).length,
    }));
    console.log(path.basename(dir), { ...s, pageErrors: errors.slice(0, 5), remoteRequests: remote.length, failedLocal: [...new Set(failed)].slice(0, 5) });
    await ctx.close();
  }
  await browser.close();
})();
