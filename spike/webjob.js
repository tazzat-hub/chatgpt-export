// Build a Playwright job that fetches web images without CORS (like an extension with host permissions).
const fs = require('fs'); const path = require('path');
const [dir, out] = process.argv.slice(2);
const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
const urls = (m.web_images || []).map((w) => w.url);
fs.writeFileSync(out, `async (page) => {
  const urls = ${JSON.stringify(urls)};
  const res = [];
  for (const u of urls) {
    try {
      const r = await page.request.get(u, { timeout: 30000 });
      const b = await r.body();
      const v = r.ok() ? { ok: true, mime: (r.headers()['content-type'] || '').split(';')[0], size: b.length, b64: b.toString('base64') } : { ok: false, error: 'HTTP ' + r.status() };
      await page.evaluate(([k, x]) => { (window.__dl2 ||= {})[k] = x; }, [u, v]);
      res.push((v.ok ? 'ok ' + v.size + ' ' + v.mime : 'FAIL ' + v.error));
    } catch (e) { res.push('FAIL ' + e.message.slice(0, 80)); }
  }
  return res.join(' | ');
}`);
console.log(urls.length);
