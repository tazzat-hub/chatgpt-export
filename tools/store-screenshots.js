// Chrome Web Store and README images, from the templates in store/templates/ (rebuilt from the
// Stitch project "Chrome Extension Store Templates") filled with the real extension UI:
//   node tools/store-screenshots.js [outDir]       (npm run store-screenshots; default docs/store)
// Builds the extension and the demo site, then
//   1. measures every [data-slot] to fill in each template (its [data-fill] child if it has one);
//   2. screenshots the real side panel at exactly that size (deviceScaleFactor 2), from the gallery
//      mode of tools/test-extension.js (fake ChatGPT tab, invented demo chat);
//   3. screenshots chat.html of the demo site (dark theme) for the output slot;
//   4. renders each template with the pictures in place, and writes it as a 24-bit PNG without alpha
//      (a Chrome Web Store rule), checking its size.
// Rendering needs no network: fonts are vendored in store/fonts/ and every http(s) request fails the
// run. The version in the templates ([data-version]) comes from package.json.
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const out = path.resolve(process.argv[2] || path.join(root, 'docs', 'store'));
const templates = path.join(root, 'store', 'templates');
const version = require('../package.json').version;
const fileUrl = (f) => 'file:///' + path.resolve(f).replace(/\\/g, '/');

// Invented chats for the picker's "Recent chats" (the fake tab's list), newest first.
const RECENT = {
  ok: true, total: 6,
  items: [
    ['Sourdough starter schedule', 1764900000],
    ['Mermaid diagram for a login flow', 1764800000],
    ['Python: plot daily step counts', 1764600000],
    ['Quarterly budget in a spreadsheet', 1764300000],
    ['Spanish phrases for a market visit', 1764000000],
    ['Bike commute gear checklist', 1763700000],
  ].map(([title, t], i) => ({ id: `00000000-0000-4000-8000-00000000010${i}`, title, update_time: t })),
};

// Panel slots name a screen of the gallery (tools/test-extension.js); captions in the templates match.
const IMAGES = [
  { file: 'screenshot-1.png', template: 't1-hero.html', size: [1280, 800], slots: { panel: { shot: '0120-picker', plan: { list: RECENT } } } },
  { file: 'screenshot-2.png', template: 't2-in-the-browser.html', size: [1280, 800], slots: { panel: { shot: '0140-preparing' } } },
  { file: 'screenshot-3.png', template: 't3-feature-callouts.html', size: [1280, 800], slots: { panel: { shot: '0130-overview' } } },
  { file: 'screenshot-4.png', template: 't4-output-showcase.html', size: [1280, 800], slots: { output: { chat: 'dark' } } },
  { file: 'screenshot-5.png', template: 't5-states.html', size: [1280, 800], slots: { 'panel-1': { shot: '0155-ready' }, 'panel-2': { shot: '0142-preparing-retry', collapse: true }, 'panel-3': { shot: '0160-error' } } },
  { file: 'promo-small.png', template: 'p1-promo-small.html', size: [440, 280], slots: {} },
  { file: 'promo-marquee.png', template: 'p2-marquee.html', size: [1400, 560], slots: { panel: { shot: '0155-ready' } } },
];

// ---- PNG: decode 8-bit RGB/RGBA, write 24-bit RGB (alpha composited on white) ----
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = (buf) => { let c = -1; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function readPng(buf) {
  let pos = 8; const idat = []; let ihdr;
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos); const type = buf.toString('latin1', pos + 4, pos + 8); const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') ihdr = { width: data.readUInt32BE(0), height: data.readUInt32BE(4), depth: data[8], color: data[9], interlace: data[12] };
    else if (type === 'IDAT') idat.push(data);
    pos += 12 + len;
  }
  return { ...ihdr, idat: Buffer.concat(idat) };
}
function toRgbPng(buf) {
  const png = readPng(buf);
  if (png.depth !== 8 || png.interlace || ![2, 6].includes(png.color)) throw new Error(`unexpected PNG: depth ${png.depth}, color type ${png.color}, interlace ${png.interlace}`);
  const bpp = png.color === 6 ? 4 : 3; const stride = png.width * bpp;
  const raw = zlib.inflateSync(png.idat);
  const rgb = Buffer.alloc((png.width * 3 + 1) * png.height);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < png.height; y++) {
    const filter = raw[y * (stride + 1)]; const line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? line[i - bpp] : 0; const b = prev[i]; const c = i >= bpp ? prev[i - bpp] : 0;
      const p = a + b - c; const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c);
      line[i] = (line[i] + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter]) & 0xff;
    }
    const o = y * (png.width * 3 + 1); // filter byte 0 (None)
    for (let x = 0; x < png.width; x++) {
      const alpha = bpp === 4 ? line[x * 4 + 3] / 255 : 1;
      for (let k = 0; k < 3; k++) rgb[o + 1 + x * 3 + k] = Math.round(line[x * bpp + k] * alpha + 255 * (1 - alpha));
    }
    prev = line;
  }
  const chunk = (type, data) => { const t = Buffer.from(type, 'latin1'); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data]))); return Buffer.concat([len, t, data, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(png.width, 0); ihdr.writeUInt32BE(png.height, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(rgb, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// Templates may load only local files.
async function offline(page, blocked) {
  await page.route(/^https?:/, (route) => { blocked.push(route.request().url()); return route.abort(); });
}

(async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'store-shots-'));
  const node = (...args) => execFileSync(process.execPath, args, { cwd: root, stdio: 'inherit' });
  try {
    node('tools/build-extension.js');
    node('tools/demo-site.js', path.join(work, 'site'));

    const browser = await chromium.launch();
    const blocked = [];

    // 1. slot sizes, from the templates themselves
    const measure = await browser.newPage();
    await offline(measure, blocked);
    for (const img of IMAGES) {
      await measure.setViewportSize({ width: img.size[0], height: img.size[1] });
      await measure.goto(fileUrl(path.join(templates, img.template)));
      for (const [slot, fill] of Object.entries(img.slots)) {
        const r = await measure.evaluate((s) => {
          const el = document.querySelector(`[data-slot="${s}"]`); const f = el?.querySelector('[data-fill]') || el;
          if (!f) return null;
          const { width, height } = f.getBoundingClientRect();
          // T4: the file badges sit outside the chat window, never across its border
          const win = el.getBoundingClientRect(); const b = document.querySelector('[data-slot="files"]')?.getBoundingClientRect();
          const overlaps = !!b && b.left < win.right && b.right > win.left && b.top < win.bottom && b.bottom > win.top;
          return { width, height, overlaps };
        }, slot);
        if (!r || !Number.isInteger(r.width) || !Number.isInteger(r.height)) throw new Error(`${img.template}: slot ${slot} missing or not whole pixels (${JSON.stringify(r)})`);
        if (r.overlaps) throw new Error(`${img.template}: the file badges overlap slot ${slot}`);
        delete r.overlaps;
        Object.assign(fill, r, { png: path.join(work, `${path.basename(img.file, '.png')}-${slot}.png`) });
      }
    }
    await measure.close();

    // 2. the real side panel, light theme, at each slot's size; panel.css asks for Inter and
    //    JetBrains Mono, here the vendored copies so the pictures don't depend on installed fonts
    const font = (family, file) => `@font-face{font-family:${family};font-weight:100 900;src:url(data:font/woff2;base64,${fs.readFileSync(path.join(root, 'store', 'fonts', file)).toString('base64')}) format('woff2')}`;
    fs.writeFileSync(path.join(work, 'fonts.css'), [font('Inter', 'Inter-latin-wght.woff2'), font("'JetBrains Mono'", 'JetBrainsMono-latin-wght.woff2')].join('\n'));
    const spec = IMAGES.flatMap((img) => Object.values(img.slots).filter((f) => f.shot).map((f) => ({ shot: f.shot, plan: f.plan, scheme: 'light', width: f.width, height: f.height, collapse: f.collapse, out: path.basename(f.png) })));
    fs.writeFileSync(path.join(work, 'spec.json'), JSON.stringify(spec, null, 2));
    node('tools/test-extension.js', 'gallery', work, path.join(root, 'test', 'fixtures', 'demo.json'), '--spec', path.join(work, 'spec.json'), '--scale', '2', '--css', path.join(work, 'fonts.css'));

    // 3. chat.html of the demo chat after moving the budget slider: the title, the question and the
    //    interactive budget card
    for (const fill of IMAGES.flatMap((img) => Object.values(img.slots)).filter((f) => f.chat)) {
      const page = await browser.newPage({ viewport: { width: fill.width, height: fill.height }, deviceScaleFactor: 2, colorScheme: fill.chat });
      await page.addInitScript(() => { try { localStorage.clear(); } catch {} });
      await page.goto(fileUrl(path.join(work, 'site', 'chat.html')));
      await page.waitForTimeout(600);
      // the viewer's fixed "Search & view" pill would float over the picture: hide it
      await page.addStyleTag({ content: '.cx-dock { display: none !important; }' });
      const pill = page.locator('.cx-dock .cx-pill');
      if (!(await pill.count()) || await pill.first().isVisible()) throw new Error('chat.html: the "Search & view" pill (.cx-dock .cx-pill) is missing or still visible');
      await page.locator('input.d-slider').first().fill('80');
      // Scroll so the first line of text after the card (the chart's heading) ends just above the
      // bottom edge, with only the chart's empty top under it.
      const scrolled = await page.evaluate((margin) => {
        const slider = document.querySelector('input.d-slider');
        slider.blur();
        let card = slider; while (card.parentElement && !(parseFloat(getComputedStyle(card).borderTopWidth) > 0 && parseFloat(getComputedStyle(card).borderRadius) > 0)) card = card.parentElement;
        const below = card.getBoundingClientRect().bottom;
        const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); const range = document.createRange(); let next = null;
        while (!next && w.nextNode()) { if (!w.currentNode.textContent.trim()) continue; range.selectNodeContents(w.currentNode); const r = range.getBoundingClientRect(); if (r.height && r.top > below) next = r; }
        // at least past the chat's header, so its bottom border doesn't double the window's title bar line
        const head = document.querySelector('.chat-head')?.getBoundingClientRect().bottom ?? 0;
        scrollTo(0, Math.max(0, Math.ceil(head + scrollY), Math.ceil(next.bottom + scrollY - (innerHeight - margin))));
        return scrollY;
      }, 20);
      console.log(`chat.html scrolled by ${scrolled}px`);
      await page.waitForTimeout(300);
      await page.screenshot({ path: fill.png });
      await page.close();
    }

    // 4. the templates with the pictures in place
    fs.mkdirSync(out, { recursive: true });
    for (const img of IMAGES) {
      const [width, height] = img.size;
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
      await offline(page, blocked);
      await page.goto(fileUrl(path.join(templates, img.template)));
      const fills = Object.entries(img.slots).map(([slot, f]) => [slot, fileUrl(f.png)]);
      await page.evaluate(async ([v, fills]) => {
        for (const el of document.querySelectorAll('[data-version]')) el.textContent = `v${v}`;
        for (const [slot, src] of fills) {
          const el = document.querySelector(`[data-slot="${slot}"]`); const f = el.querySelector('[data-fill]') || el;
          const pic = new Image(); pic.alt = ''; pic.src = src; f.replaceChildren(pic);
          await pic.decode();
        }
        await document.fonts.ready;
      }, [version, fills]);
      const fonts = await page.evaluate(() => [...document.fonts].map((f) => `${f.family.replace(/"/g, '')} ${f.status}`));
      if (!fonts.includes('Inter loaded') || fonts.some((f) => f.endsWith(' error'))) throw new Error(`${img.template}: fonts ${fonts.join(', ')}`);
      const overflow = await page.evaluate(() => [...document.querySelectorAll('[data-slot] *, [data-slot]')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow === 'visible' && e.clientWidth > 0).map((e) => e.dataset.slot || e.className || e.tagName));
      if (overflow.length) console.log(`${img.file}: text wider than its box: ${overflow.join(', ')}`);
      const png = toRgbPng(await page.screenshot({ clip: { x: 0, y: 0, width, height } }));
      const check = readPng(png);
      if (check.width !== width || check.height !== height || check.color !== 2 || check.depth !== 8) throw new Error(`${img.file}: ${check.width}×${check.height}, color type ${check.color}`);
      fs.writeFileSync(path.join(out, img.file), png);
      console.log(`${path.relative(root, path.join(out, img.file))}: ${width}×${height}, 24-bit RGB, ${(png.length / 1024).toFixed(0)} KB`);
      await page.close();
    }
    await browser.close();
    if (blocked.length) throw new Error(`templates tried to use the network: ${[...new Set(blocked)].join(', ')}`);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
})().catch((e) => { console.error(e.message || e); process.exitCode = 1; });
