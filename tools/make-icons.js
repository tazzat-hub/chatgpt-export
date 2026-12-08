// Render the toolbar icon (SVG below) to extension/icons/{16,32,48,128}.png with Playwright's Chromium.
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <rect x="4" y="4" width="120" height="120" rx="28" fill="#10a37f"/>
  <path d="M64 26v50M42 56l22 22 22-22" fill="none" stroke="#fff" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M32 86v10a6 6 0 0 0 6 6h52a6 6 0 0 0 6-6V86" fill="none" stroke="#fff" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

(async () => {
  const dir = path.join(__dirname, '..', 'extension', 'icons');
  fs.mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const s of [16, 32, 48, 128]) {
    await page.setViewportSize({ width: s, height: s });
    await page.setContent(`<style>html,body{margin:0;background:transparent}</style><img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}" width="${s}" height="${s}">`);
    await page.screenshot({ path: path.join(dir, `${s}.png`), omitBackground: true });
  }
  await browser.close();
  console.log('icons written to', dir);
})();
