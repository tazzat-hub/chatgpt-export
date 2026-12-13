// Render the toolbar and store icon to extension/icons/{16,32,48,128}.png with Playwright's Chromium:
// the archive box the side panel and the store images use (panel.html .px-logo), white on an
// indigo (#5E6AD2) rounded square. 128 keeps the Chrome Web Store's 16 px transparent margin
// (96×96 artwork); the toolbar sizes fill the square and get a thicker stroke so they stay sharp.
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const INDIGO = '#5E6AD2';
// The panel's glyph, in a 24×24 box (Feather "archive").
const GLYPH = '<path d="M21 8v13H3V8"/><path d="M1 3h22v5H1z"/><path d="M10 12h4"/>';
// size → [tile inset, tile radius, glyph width, stroke] in pixels of the final image, or the glyph
// drawn on the pixel grid for the small sizes, where a scaled glyph blurs (16: a solid lid).
const SIZES = {
  16: [0, 4, '<rect x="3" y="3" width="10" height="3" rx=".5" fill="#fff"/><path d="M4.5 6v6.5h7V6M7 8.5h2" fill="none" stroke="#fff" stroke-width="1"/>'],
  32: [0, 7, '<g fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"><rect x="7" y="8" width="18" height="4" rx=".5"/><path d="M8 12v12h16V12"/><path d="M14 17h4" stroke-linecap="round"/></g>'],
  48: [1, 10, 29, 3],
  128: [16, 20, 56, 5],
};

function svg(size) {
  const [inset, radius, glyph, stroke] = SIZES[size];
  const tile = size - 2 * inset;
  let mark = glyph;
  if (typeof glyph === 'number') {
    const scale = glyph / 22; // the glyph spans x 1..23
    const offset = size / 2 - 12 * scale;
    mark = `<g transform="translate(${offset} ${offset}) scale(${scale})" fill="none" stroke="#fff" stroke-width="${stroke / scale}" stroke-linecap="round" stroke-linejoin="round">${GLYPH}</g>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect x="${inset}" y="${inset}" width="${tile}" height="${tile}" rx="${radius}" fill="${INDIGO}"/>
  ${mark}
</svg>`;
}

(async () => {
  const dir = path.join(__dirname, '..', 'extension', 'icons');
  fs.mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const s of Object.keys(SIZES).map(Number)) {
    await page.setViewportSize({ width: s, height: s });
    await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block}</style>${svg(s)}`);
    await page.screenshot({ path: path.join(dir, `${s}.png`), omitBackground: true });
  }
  await browser.close();
  console.log('icons written to', dir);
})();
