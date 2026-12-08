// Spike glue for file downloads (the extension will do this in-process):
//   node tools/downloads.js job  <exportDir> <jobFile>    → Playwright job: downloads into window.__dl, returns a summary
//   node tools/downloads.js save <exportDir> <result.json> → writes files, records them in downloads.json
// Re-running tools/export.js afterwards uses downloads.json: real paths/extensions, status "downloaded",
// and embeds small data files (python tables) into chat.html.
const fs = require('fs');
const path = require('path');

const [cmd, dir, file] = process.argv.slice(2);
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
const keyOf = { file: (f) => f.id, sandbox: (g) => `sandbox:${g.message_id}:${g.sandbox_path}`, web: (w) => w.url };

if (cmd === 'job') {
  const todo = (x) => x.status !== 'downloaded';
  const items = [
    ...manifest.files.filter(todo).map((f) => ({ key: keyOf.file(f), kind: 'file', fileId: /#(file_[\w-]+)#/.exec(f.id)?.[1] || f.id })),
    ...manifest.generated_files.filter(todo).map((g) => ({ key: keyOf.sandbox(g), kind: 'sandbox', messageId: g.message_id, sandboxPath: g.sandbox_path })),
    ...(manifest.web_images || []).filter(todo).map((w) => ({ key: keyOf.web(w), kind: 'web', url: w.url })),
  ];
  const src = fs.readFileSync(path.join(__dirname, 'browser-download.js'), 'utf8').replace(/if \(typeof module[\s\S]*$/, '');
  const job = `async (page) => {
  if (!page.url().startsWith('https://chatgpt.com/')) await page.goto('https://chatgpt.com/c/${manifest.conversation_id}');
  return await page.evaluate(async ([src, cid, items]) => {
    const downloadAll = new Function(src + '; return downloadAll;')();
    window.__dl = await downloadAll(cid, items);
    return Object.entries(window.__dl).map(([k, v]) => (v.ok ? 'ok   ' + v.size + ' ' + v.mime : 'FAIL ' + v.error) + '  ' + k.slice(0, 90));
  }, [${JSON.stringify(src)}, ${JSON.stringify(manifest.conversation_id)}, ${JSON.stringify(items)}]);
}`;
  fs.writeFileSync(file, job);
  console.log(`${items.length} items → ${file}`);
}

if (cmd === 'save') {
  const res = JSON.parse(fs.readFileSync(file, 'utf8'));
  const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif', 'image/svg+xml': 'svg' };
  const recPath = path.join(dir, 'downloads.json');
  const record = fs.existsSync(recPath) ? JSON.parse(fs.readFileSync(recPath, 'utf8')) : {};
  const all = [
    ...manifest.files.map((f) => [keyOf.file(f), f.path]),
    ...manifest.generated_files.map((g) => [keyOf.sandbox(g), g.path]),
    ...(manifest.web_images || []).map((w) => [keyOf.web(w), w.path]),
  ];
  let ok = 0, failed = 0;
  for (const [key, planned] of all) {
    const r = res[key];
    if (!r) continue;
    if (!r.ok) { record[key] = { status: 'failed', error: r.error }; failed++; continue; }
    let p = planned;
    // web images: real extension from the response type
    if (/^files\/web\//.test(p) && EXT[r.mime]) p = p.replace(/\.[a-z]+$/, '.' + EXT[r.mime]);
    fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true });
    fs.writeFileSync(path.join(dir, p), Buffer.from(r.b64, 'base64'));
    record[key] = { status: 'downloaded', path: p, mime: r.mime, size: r.size };
    ok++;
  }
  fs.writeFileSync(recPath, JSON.stringify(record, null, 2));
  console.log({ ok, failed, failures: Object.entries(record).filter(([, v]) => v.status === 'failed').map(([k, v]) => `${k.slice(0, 70)}: ${v.error}`) });
}
