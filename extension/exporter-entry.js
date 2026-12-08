// Exporter page (chrome-extension://…/exporter.html?tab=<tabId>&id=<conversationId>).
// 1. conversation JSON from the ChatGPT tab (content script, user's session)
// 2. first export in the sandbox → list of files to download
// 3. downloads: uploads / generated / sandbox files through the content script, web images directly
//    (host permission)
// 4. final export in the sandbox with the downloaded paths → save as .zip or into a folder
const { zipSync, strToU8 } = require('fflate');

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const tabId = Number(params.get('tab')) || null;
let convId = params.get('id');

const log = (...a) => { $('log').textContent += a.join(' ') + '\n'; };
const STEPS = ['Read the chat', 'Find files', 'Download files', 'Build chat.html and chat.md'];
const stepEls = STEPS.map((s) => { const li = document.createElement('li'); li.textContent = s; $('steps').append(li); return li; });
const step = (i, state, detail = '') => {
  const li = stepEls[i]; li.className = state;
  li.innerHTML = ''; li.append(STEPS[i]);
  if (detail) { const d = document.createElement('span'); d.className = 'detail'; d.textContent = detail; li.append(d); }
};
const progress = (f) => { $('bar').style.width = `${Math.round(f * 100)}%`; };

// ---- sandbox (export core) ----
const sandbox = $('sandbox');
const sandboxReady = new Promise((res) => sandbox.addEventListener('load', res, { once: true }));
let seq = 0; const waiting = new Map();
window.addEventListener('message', (e) => {
  if (e.source !== sandbox.contentWindow) return;
  const w = waiting.get(e.data?.seq); if (!w) return;
  waiting.delete(e.data.seq);
  e.data.ok ? w.res(e.data) : w.rej(new Error(e.data.error));
});
async function runExport(body, downloads, texts) {
  await sandboxReady;
  const s = ++seq;
  return new Promise((res, rej) => { waiting.set(s, { res, rej }); sandbox.contentWindow.postMessage({ type: 'export', seq: s, id: convId, body, downloads, texts }, '*'); });
}

// ---- ChatGPT tab (content script) ----
async function tabMsg(msg) {
  const r = await chrome.tabs.sendMessage(tabId, { gptExport: true, ...msg });
  if (!r?.ok) throw new Error(r?.error || 'no reply from the ChatGPT tab');
  return r;
}
async function ensureContentScript() {
  try { await tabMsg({ type: 'ping' }); } catch {
    // tab opened before the extension was installed or reloaded
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
    await tabMsg({ type: 'ping' });
  }
}

const fromB64 = (s) => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
const CHUNK = 8 << 20;
async function fetchItem(it) {
  if (it.kind === 'web') {
    const r = await fetch(it.url, { credentials: 'omit' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const b = await r.blob();
    return { bytes: new Uint8Array(await b.arrayBuffer()), mime: b.type };
  }
  const d = await tabMsg({ type: 'download', conversationId: convId, item: it });
  try {
    const bytes = new Uint8Array(d.size);
    for (let s = 0; s < d.size; s += CHUNK) bytes.set(fromB64((await tabMsg({ type: 'chunk', token: d.token, start: s, end: Math.min(d.size, s + CHUNK) })).b64), s);
    return { bytes, mime: d.mime };
  } finally { tabMsg({ type: 'release', token: d.token }).catch(() => {}); }
}
const IMAGE_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif', 'image/svg+xml': 'svg' };
const finalPath = (it, mime) => (it.kind === 'web' && IMAGE_EXT[mime] ? it.path.replace(/\.[a-z]+$/, '.' + IMAGE_EXT[mime]) : it.path);

// ---- export ----
let result = null; // { dir, files: [[path, text]], binaries: Map(path → bytes), summary, downloads }

async function exportChat(body, { online }) {
  $('title').textContent = body.title || 'Untitled chat';
  step(1, 'run');
  const plan = await runExport(body, {}, {});
  const pending = plan.pending;
  step(1, 'done', `${pending.length} file${pending.length === 1 ? '' : 's'}: ${countKinds(pending)}`);
  log(`plan: ${plan.files.length} text files, ${pending.length} downloads`);

  const downloads = {}; const binaries = new Map(); const texts = {};
  step(2, 'run');
  if (!online) step(2, 'fail', 'skipped: no ChatGPT tab (files are listed in manifest.json)');
  else {
    let done = 0, failed = 0;
    const queue = [...pending];
    const worker = async () => {
      for (let it; (it = queue.shift());) {
        try {
          const { bytes, mime } = await fetchItem(it);
          const p = finalPath(it, mime);
          binaries.set(p, bytes);
          downloads[it.key] = { status: 'downloaded', path: p, mime, size: bytes.length };
          if (/\.(csv|json|txt|md)$/i.test(p) && bytes.length < 512 * 1024) texts[p] = new TextDecoder().decode(bytes);
          log(`ok   ${p} (${bytes.length} B)`);
        } catch (e) {
          failed++;
          downloads[it.key] = { status: 'failed', error: String(e.message || e) };
          log(`FAIL ${it.path}: ${e.message || e}`);
        }
        done++;
        step(2, 'run', `${done}/${pending.length}${failed ? `, ${failed} failed` : ''}`);
        progress(0.2 + 0.7 * (done / Math.max(1, pending.length)));
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    step(2, failed ? 'fail' : 'done', `${done - failed}/${pending.length} downloaded${failed ? `, ${failed} failed (see the log)` : ''}`);
  }

  step(3, 'run');
  const fin = await runExport(body, downloads, texts);
  result = { dir: fin.dir, files: fin.files, binaries, summary: fin.summary, downloads, manifest: fin.manifest };
  step(3, 'done', `${fin.files.length + binaries.size} files`);
  progress(1);
  log('summary: ' + JSON.stringify(fin.summary));
  showResult();
}

const countKinds = (items) => {
  const c = {}; for (const it of items) c[it.kind] = (c[it.kind] || 0) + 1;
  const names = { file: 'uploads and ChatGPT files', sandbox: 'generated downloads', web: 'web images' };
  return Object.entries(c).map(([k, n]) => `${n} ${names[k]}`).join(', ') || 'none';
};

function showResult() {
  const s = result.summary;
  const failed = Object.entries(result.downloads).filter(([, d]) => d.status === 'failed');
  const pendingLeft = result.manifest.files.length + result.manifest.generated_files.length + result.manifest.web_images.length - Object.values(result.downloads).filter((d) => d.status === 'downloaded').length;
  const rows = [
    ['Folder', result.dir],
    ['Turns', s.turns],
    ['Interactive UI', `${s.ui} elements (${s.uiInteractive} interactive), ${s.apps} HTML apps, ${s.svg} diagrams`],
    ['Files', `${result.binaries.size} downloaded${pendingLeft ? `, ${pendingLeft} not downloaded` : ''}`],
    ['Tool calls', s.tools],
  ];
  const el = $('summary'); el.innerHTML = '';
  const t = document.createElement('table');
  for (const [k, v] of rows) { const tr = t.insertRow(); tr.insertCell().textContent = k; tr.insertCell().textContent = String(v); }
  el.append(t);
  if (failed.length || s.buildErrors.length) {
    const p = document.createElement('div'); p.className = 'fail'; p.textContent = 'Problems:';
    const ul = document.createElement('ul');
    for (const [k, d] of failed) { const li = document.createElement('li'); li.textContent = `${k.slice(0, 80)} — ${d.error}`; ul.append(li); }
    for (const b of s.buildErrors) { const li = document.createElement('li'); li.textContent = `UI element: ${b}`; ul.append(li); }
    p.append(ul); el.append(p);
  }
  $('result').hidden = false;
}

// ---- saving ----
const STORED = /\.(png|jpe?g|gif|webp|avif|zip|gz|pdf|docx?|xlsx?|pptx?|mp[34]|mov|webm)$/i;
function allFiles() {
  const out = [];
  for (const [p, text] of result.files) out.push([p, strToU8(text)]);
  for (const [p, bytes] of result.binaries) out.push([p, bytes]);
  return out;
}

$('zip').addEventListener('click', () => {
  const entries = {};
  for (const [p, bytes] of allFiles()) entries[`${result.dir}/${p}`] = [bytes, { level: STORED.test(p) ? 0 : 6 }];
  const zipped = zipSync(entries);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([zipped], { type: 'application/zip' }));
  a.download = `${result.dir}.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  $('saved').textContent = `Saved ${result.dir}.zip (${(zipped.length / 1048576).toFixed(1)} MB)`;
});

// The chosen parent folder is remembered (IndexedDB) so the next export goes to the same place.
const idb = () => new Promise((res, rej) => { const r = indexedDB.open('gpt-export', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const kv = async (mode, fn) => { const db = await idb(); return new Promise((res, rej) => { const tx = db.transaction('kv', mode); const r = fn(tx.objectStore('kv')); tx.oncomplete = () => res(r?.result); tx.onerror = () => rej(tx.error); }); };
async function parentFolder(pickNew) {
  let h = pickNew ? null : await kv('readonly', (s) => s.get('folder')).catch(() => null);
  if (h && (await h.requestPermission({ mode: 'readwrite' })) !== 'granted') h = null;
  if (!h) { h = await showDirectoryPicker({ id: 'gpt-export', mode: 'readwrite' }); await kv('readwrite', (s) => s.put(h, 'folder')); }
  return h;
}
async function writeTree(root, files) {
  const dirs = new Map([['', root]]);
  const dirOf = async (p) => {
    if (dirs.has(p)) return dirs.get(p);
    const i = p.lastIndexOf('/');
    const h = await (await dirOf(i < 0 ? '' : p.slice(0, i))).getDirectoryHandle(p.slice(i + 1), { create: true });
    dirs.set(p, h); return h;
  };
  let n = 0;
  for (const [p, bytes] of files) {
    const i = p.lastIndexOf('/');
    const fh = await (await dirOf(i < 0 ? '' : p.slice(0, i))).getFileHandle(p.slice(i + 1), { create: true });
    const w = await fh.createWritable(); await w.write(bytes); await w.close();
    if (++n % 10 === 0) $('saved').textContent = `Writing… ${n}/${files.length}`;
  }
}
$('folder').addEventListener('click', async (e) => {
  try {
    const parent = await parentFolder(e.shiftKey);
    const dir = await parent.getDirectoryHandle(result.dir, { create: true });
    await writeTree(dir, allFiles());
    $('saved').textContent = `Saved to ${parent.name}/${result.dir} (shift-click to choose another folder)`;
  } catch (err) {
    if (err?.name !== 'AbortError') { $('saved').textContent = `Could not save: ${err.message}`; log(err.stack || err); }
  }
});

// ---- start ----
async function main() {
  if (!tabId || !convId) {
    $('open').hidden = false; $('progress').hidden = true;
    $('json').addEventListener('change', async () => {
      const f = $('json').files[0]; if (!f) return;
      try {
        let body = JSON.parse(await f.text());
        // also accept the spike's raw format { "<id>": { body } }
        if (!body.mapping) { const [[id, v]] = Object.entries(body); convId = id; body = v.body || v; }
        convId ||= body.conversation_id || body.id || 'offline';
        $('open').hidden = true; $('progress').hidden = false;
        $('source').textContent = `From file ${f.name}`;
        step(0, 'done', 'from file');
        await exportChat(body, { online: false });
      } catch (err) { log(err.stack || err); $('source').textContent = `Could not export: ${err.message}`; }
    });
    return;
  }
  $('source').textContent = `https://chatgpt.com/c/${convId}`;
  try {
    step(0, 'run');
    await ensureContentScript();
    const { body } = await tabMsg({ type: 'conversation', id: convId });
    step(0, 'done', `${Object.keys(body.mapping || {}).length} messages`);
    progress(0.15);
    await exportChat(body, { online: true });
  } catch (err) {
    const i = stepEls.findIndex((li) => li.className === 'run');
    step(i < 0 ? 0 : i, 'fail', err.message);
    log(err.stack || err);
    $('logbox').open = true;
  }
}
main();
