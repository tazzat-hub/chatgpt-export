// Exporter page (chrome-extension://…/exporter.html?tab=<tabId>&id=<conversationId>).
// 1. conversation JSON from the ChatGPT tab (content script, user's session)
// 2. first export in the sandbox → list of files to download
// 3. downloads: uploads / generated / sandbox files through the content script, web images directly
//    (host permission); temporary failures are retried
// 4. final export in the sandbox with the downloaded paths → save as .zip or into a folder
// Every failure ends in a message that says what happened and what to do, plus the log to copy.
const { zipSync, strToU8 } = require('fflate');

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const tabId = Number(params.get('tab')) || null;
let convId = params.get('id');
const VERSION = chrome.runtime.getManifest().version;

const log = (...a) => { $('log').textContent += `[${new Date().toISOString().slice(11, 19)}] ${a.join(' ')}\n`; };
const STEPS = ['Read the chat', 'Find files', 'Download files', 'Build chat.html and chat.md'];
const stepEls = STEPS.map((s) => { const li = document.createElement('li'); li.textContent = s; $('steps').append(li); return li; });
const step = (i, state, detail = '') => {
  const li = stepEls[i]; li.className = state;
  li.innerHTML = ''; li.append(STEPS[i]);
  if (detail) { const d = document.createElement('span'); d.className = 'detail'; d.textContent = detail; li.append(d); }
};
const progress = (f) => { $('bar').style.width = `${Math.round(f * 100)}%`; };

// ---- errors: what happened, and what to do ----
const err = (code, message, extra = {}) => Object.assign(new Error(message), { code, ...extra });
function explain(e) {
  const s = e.status;
  switch (e.code) {
    case 'no-tab': return ['Lost the connection to the ChatGPT tab', 'Keep the ChatGPT tab open while exporting (don’t close or reload it), then click Try again.'];
    case 'not-chatgpt': return ['The tab is no longer showing ChatGPT', 'Open the chat on chatgpt.com again and click the extension button there.'];
    case 'logged-out': return ['You are not logged in to ChatGPT in that tab', 'Log in on chatgpt.com, then click Try again.'];
    case 'challenge': return ['ChatGPT is asking for a security check', 'Switch to the ChatGPT tab, complete the check or reload the page, then click Try again.'];
    case 'network': return ['Network error', 'Check your internet connection, then click Try again.'];
    case 'timeout': return ['Building the export took too long', 'Click Try again. If it happens again, use Copy error details and report it.'];
    case 'build': return ['Could not build the export', 'This is a bug in the exporter. Use Copy error details and report it.'];
    case 'gone': return ['ChatGPT could not find this chat', 'It may have been deleted, or it belongs to a different account than the one logged in.'];
    default: break;
  }
  if (s === 401) return ['Your ChatGPT session has expired', 'Reload the ChatGPT tab (log in again if asked), then click Try again.'];
  if (s === 403) return ['ChatGPT refused access to this chat', 'Make sure the account that owns the chat is logged in, then click Try again.'];
  if (s === 404) return ['ChatGPT could not find this chat', 'It may have been deleted, or it belongs to a different account than the one logged in.'];
  if (s === 429) return ['ChatGPT is limiting requests right now', 'Wait a minute, then click Try again.'];
  if (s >= 500) return [`ChatGPT had a server problem (HTTP ${s})`, 'Try again in a few minutes.'];
  return ['Export failed', `${e.message}. Use Copy error details if you want to report it.`];
}
// Short reason for a file that could not be downloaded.
function fileReason(e) {
  if (e.code === 'gone' || e.status === 404 || e.status === 410) return 'no longer available in ChatGPT (deleted or expired)';
  if (e.status === 403) return 'access denied';
  if (e.status === 429) return 'ChatGPT limited the requests; try again later';
  if (e.code === 'network') return 'network error';
  if (e.code === 'no-tab') return 'the ChatGPT tab was closed or reloaded';
  return e.message;
}
const transient = (e) => e.code === 'network' || e.status === 429 || e.status >= 500;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function showError(e) {
  const [title, hint] = explain(e);
  const i = stepEls.findIndex((li) => li.className === 'run');
  if (i >= 0) step(i, 'fail', title);
  $('errtitle').textContent = title;
  $('errhint').textContent = hint;
  $('error').hidden = false;
  log(`ERROR ${e.code || ''} ${e.status || ''} ${e.stack || e.message}`);
}
$('retry').addEventListener('click', () => location.reload());
for (const b of document.querySelectorAll('.copylog')) {
  b.addEventListener('click', async () => {
    const steps = stepEls.map((li) => `${li.className || 'todo'}: ${li.textContent}`).join('\n');
    const text = `ChatGPT Export ${VERSION}\n${navigator.userAgent}\nchat: ${convId || '(file)'}\n\n${steps}\n\n${$('log').textContent}`;
    await navigator.clipboard.writeText(text);
    b.textContent = 'Copied';
    setTimeout(() => { b.textContent = 'Copy error details'; }, 1500);
  });
}
window.addEventListener('unhandledrejection', (e) => log(`unhandled: ${e.reason?.stack || e.reason}`));
window.addEventListener('error', (e) => log(`error: ${e.message}`));

// ---- sandbox (export core) ----
const sandbox = $('sandbox');
const sandboxReady = new Promise((res) => sandbox.addEventListener('load', res, { once: true }));
let seq = 0; const waiting = new Map();
window.addEventListener('message', (e) => {
  if (e.source !== sandbox.contentWindow) return;
  const w = waiting.get(e.data?.seq); if (!w) return;
  waiting.delete(e.data.seq);
  e.data.ok ? w.res(e.data) : w.rej(err('build', e.data.error));
});
async function runExport(body, downloads, texts) {
  await Promise.race([sandboxReady, sleep(15_000).then(() => { throw err('build', 'the export page (sandbox) did not load'); })]);
  const s = ++seq;
  return new Promise((res, rej) => {
    // model code has a loop guard (core/guard.js); this is the last resort
    const t = setTimeout(() => { waiting.delete(s); rej(err('timeout', 'no answer from the export sandbox within 3 minutes')); }, 180_000);
    waiting.set(s, { res: (v) => { clearTimeout(t); res(v); }, rej: (e) => { clearTimeout(t); rej(e); } });
    sandbox.contentWindow.postMessage({ type: 'export', seq: s, id: convId, body, downloads, texts }, '*');
  });
}

// ---- ChatGPT tab (content script) ----
async function tabMsg(msg) {
  let r;
  try { r = await chrome.tabs.sendMessage(tabId, { gptExport: true, ...msg }); } catch (e) { throw err('no-tab', e.message); }
  if (!r) throw err('no-tab', 'no reply from the ChatGPT tab');
  if (!r.ok) throw err(r.code, r.error, { status: r.status });
  return r;
}
async function ensureContentScript() {
  try { await tabMsg({ type: 'ping' }); return; } catch { /* inject below */ }
  let tab;
  try { tab = await chrome.tabs.get(tabId); } catch { throw err('no-tab', 'the ChatGPT tab was closed'); }
  if (!/^https:\/\/chatgpt\.com\//.test(tab.url || '')) throw err('not-chatgpt', `tab is on ${tab.url}`);
  // tab opened before the extension was installed or reloaded
  await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
  await tabMsg({ type: 'ping' });
}

const fromB64 = (s) => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
const CHUNK = 8 << 20;
async function fetchOnce(it) {
  if (it.kind === 'web') {
    let r;
    try { r = await fetch(it.url, { credentials: 'omit' }); } catch (e) { throw err('network', e.message); }
    if (!r.ok) throw err(r.status === 404 || r.status === 410 ? 'gone' : 'http', `HTTP ${r.status}`, { status: r.status });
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
async function fetchItem(it) {
  for (let attempt = 1; ; attempt++) {
    try { return await fetchOnce(it); } catch (e) {
      if (attempt >= 3 || !transient(e)) throw e;
      log(`retry ${attempt} ${it.path}: ${e.message}`);
      await sleep(attempt * 2000);
    }
  }
}
const IMAGE_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif', 'image/svg+xml': 'svg' };
const finalPath = (it, mime) => (it.kind === 'web' && IMAGE_EXT[mime] ? it.path.replace(/\.[a-z]+$/, '.' + IMAGE_EXT[mime]) : it.path);

// ---- export ----
let state = null; // { body, online, downloads, binaries, texts, pending }
let result = null; // { dir, files: [[path, text]], summary, manifest }

async function downloadAll(items) {
  let done = 0, failed = 0;
  const queue = [...items];
  step(2, 'run', `0/${items.length}`);
  const worker = async () => {
    for (let it; (it = queue.shift());) {
      try {
        const { bytes, mime } = await fetchItem(it);
        const p = finalPath(it, mime);
        state.binaries.set(p, bytes);
        state.downloads[it.key] = { status: 'downloaded', path: p, mime, size: bytes.length };
        if (/\.(csv|json|txt|md)$/i.test(p) && bytes.length < 512 * 1024) state.texts[p] = new TextDecoder().decode(bytes);
        log(`ok   ${p} (${bytes.length} B)`);
      } catch (e) {
        failed++;
        state.downloads[it.key] = { status: 'failed', error: fileReason(e) };
        log(`FAIL ${it.path}: ${e.code || ''} ${e.status || ''} ${e.message}`);
        if (e.code === 'no-tab') { queue.length = 0; } // no point continuing without the tab
      }
      done++;
      step(2, 'run', `${done}/${items.length}${failed ? `, ${failed} failed` : ''}`);
      progress(0.2 + 0.7 * (done / Math.max(1, items.length)));
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  const missing = items.length - (done - failed);
  step(2, missing ? 'warn' : 'done', `${items.length - missing}/${items.length} downloaded${missing ? ` — ${missing} not downloaded (listed below)` : ''}`);
}

async function build() {
  step(3, 'run');
  const fin = await runExport(state.body, state.downloads, state.texts);
  result = { dir: fin.dir, files: fin.files, summary: fin.summary, manifest: fin.manifest };
  step(3, fin.summary.buildErrors.length ? 'warn' : 'done', `${fin.files.length + state.binaries.size} files${fin.summary.buildErrors.length ? ` — ${fin.summary.buildErrors.length} UI element(s) with problems (listed below)` : ''}`);
  progress(1);
  log('summary: ' + JSON.stringify(fin.summary));
  showResult();
}

async function exportChat(body, { online }) {
  if (!body || typeof body.mapping !== 'object') throw err('build', 'the chat data has no messages (no "mapping")');
  $('title').textContent = body.title || 'Untitled chat';
  step(1, 'run');
  const plan = await runExport(body, {}, {});
  state = { body, online, downloads: {}, binaries: new Map(), texts: {}, pending: plan.pending };
  step(1, 'done', `${plan.pending.length} file${plan.pending.length === 1 ? '' : 's'}: ${countKinds(plan.pending)}`);
  log(`plan: ${plan.files.length} text files, ${plan.pending.length} downloads`);
  if (!online) step(2, 'skip', 'skipped: exporting from a file (the files are listed in manifest.json)');
  else if (plan.pending.length) await downloadAll(plan.pending);
  else step(2, 'done', 'nothing to download');
  await build();
}

const countKinds = (items) => {
  const c = {}; for (const it of items) c[it.kind] = (c[it.kind] || 0) + 1;
  const names = { file: ['upload or ChatGPT file', 'uploads and ChatGPT files'], sandbox: ['generated download', 'generated downloads'], web: ['web image', 'web images'] };
  return Object.entries(c).map(([k, n]) => `${n} ${names[k][n === 1 ? 0 : 1]}`).join(', ') || 'none';
};

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
function showResult() {
  const s = result.summary;
  const pending = state.pending;
  const failed = pending.filter((it) => state.downloads[it.key]?.status === 'failed');
  const notTried = state.online ? 0 : pending.length;
  const rows = [
    ['Folder', result.dir],
    ['Turns', s.turns],
    ['Interactive UI', `${plural(s.ui, 'element')} (${s.uiInteractive} interactive), ${plural(s.apps, 'HTML app')}, ${plural(s.svg, 'diagram')}`],
    ['Files', `${state.binaries.size} downloaded${failed.length ? `, ${failed.length} failed` : ''}${notTried ? `, ${notTried} not downloaded (export from a file)` : ''}`],
    ['Tool calls', s.tools],
  ];
  const el = $('summary'); el.innerHTML = '';
  const t = document.createElement('table');
  for (const [k, v] of rows) { const tr = t.insertRow(); tr.insertCell().textContent = k; tr.insertCell().textContent = String(v); }
  el.append(t);
  const problems = [
    ...failed.map((it) => `${it.path} — ${state.downloads[it.key].error}`),
    ...s.buildErrors.map((b) => `UI element in ${b} — it is still in chat.md as code; in chat.html it shows ChatGPT's text version`),
  ];
  if (problems.length) {
    const p = document.createElement('div'); p.className = 'fail'; p.textContent = 'Problems (the export is still usable):';
    const ul = document.createElement('ul');
    for (const x of problems.slice(0, 50)) { const li = document.createElement('li'); li.textContent = x; ul.append(li); }
    if (problems.length > 50) { const li = document.createElement('li'); li.textContent = `… and ${problems.length - 50} more (see the log)`; ul.append(li); }
    p.append(ul); el.append(p);
  }
  $('refetch').hidden = !(state.online && failed.length);
  $('result').hidden = false;
}

$('refetch').addEventListener('click', async () => {
  const items = state.pending.filter((it) => state.downloads[it.key]?.status === 'failed');
  $('refetch').disabled = true; $('saved').textContent = '';
  try {
    for (const it of items) delete state.downloads[it.key];
    await downloadAll(items);
    await build();
  } catch (e) { showError(e); } finally { $('refetch').disabled = false; }
});

// ---- saving ----
const STORED = /\.(png|jpe?g|gif|webp|avif|zip|gz|pdf|docx?|xlsx?|pptx?|mp[34]|mov|webm)$/i;
function allFiles() {
  const out = [];
  for (const [p, text] of result.files) out.push([p, strToU8(text)]);
  for (const [p, bytes] of state.binaries) out.push([p, bytes]);
  return out;
}

$('zip').addEventListener('click', () => {
  try {
    const entries = {};
    for (const [p, bytes] of allFiles()) entries[`${result.dir}/${p}`] = [bytes, { level: STORED.test(p) ? 0 : 6 }];
    const zipped = zipSync(entries);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([zipped], { type: 'application/zip' }));
    a.download = `${result.dir}.zip`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    $('saved').textContent = `Saved ${result.dir}.zip (${(zipped.length / 1048576).toFixed(1)} MB)`;
  } catch (e) {
    log(`zip: ${e.stack || e}`);
    $('saved').textContent = e instanceof RangeError ? 'This chat is too large to zip in the browser. Use “Save to a folder…” instead.' : `Could not create the zip: ${e.message}`;
  }
});

// The chosen parent folder is remembered (IndexedDB) so the next export goes to the same place.
const idb = () => new Promise((res, rej) => { const r = indexedDB.open('gpt-export', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const kv = async (mode, fn) => { const db = await idb(); return new Promise((res, rej) => { const tx = db.transaction('kv', mode); const r = fn(tx.objectStore('kv')); tx.oncomplete = () => res(r?.result); tx.onerror = () => rej(tx.error); }); };
async function parentFolder(pickNew) {
  let h = pickNew ? null : await kv('readonly', (s) => s.get('folder')).catch(() => null);
  if (h && (await h.requestPermission({ mode: 'readwrite' }).catch(() => 'denied')) !== 'granted') h = null;
  if (!h) { h = await showDirectoryPicker({ id: 'gpt-export', mode: 'readwrite' }); await kv('readwrite', (s) => s.put(h, 'folder')).catch(() => {}); }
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
if (typeof showDirectoryPicker !== 'function') {
  $('folder').disabled = true;
  $('folder').title = 'This browser cannot save into a folder; use Save as .zip.';
}
$('folder').addEventListener('click', async (e) => {
  try {
    const parent = await parentFolder(e.shiftKey);
    const dir = await parent.getDirectoryHandle(result.dir, { create: true });
    await writeTree(dir, allFiles());
    $('saved').textContent = `Saved to ${parent.name}/${result.dir} (shift-click to choose another folder)`;
  } catch (err2) {
    if (err2?.name === 'AbortError') return;
    log(`folder: ${err2.stack || err2}`);
    const why = { NotAllowedError: 'permission to write there was denied', NoModificationAllowedError: 'that folder is read-only', QuotaExceededError: 'the disk is full', InvalidModificationError: 'a file there is in use', SecurityError: 'Chrome does not allow saving into that folder (system folders are blocked); pick another one' }[err2?.name];
    $('saved').textContent = `Could not save: ${why || err2.message}.`;
  }
});

// ---- start ----
async function fromFile(f) {
  $('openerr').hidden = true; $('pick').hidden = true;
  let data;
  try { data = JSON.parse(await f.text()); } catch { throw err('file', 'This file is not valid JSON.'); }
  // ChatGPT's data export: an array of conversations → let the user pick one
  if (Array.isArray(data)) {
    const chats = data.filter((c) => c && typeof c.mapping === 'object');
    if (!chats.length) throw err('file', 'This JSON list has no ChatGPT conversations in it.');
    const sel = $('chats'); sel.innerHTML = '';
    chats.forEach((c, i) => { const o = document.createElement('option'); o.value = i; o.textContent = `${c.title || 'Untitled'} — ${c.update_time ? new Date(c.update_time * 1000).toISOString().slice(0, 10) : ''}`; sel.append(o); });
    $('pick').hidden = false;
    $('pickgo').onclick = () => start(chats[Number(sel.value)], `${f.name}: ${chats[Number(sel.value)].title || ''}`);
    return;
  }
  // also accept the CLI's raw format { "<id>": { body } }
  if (data && !data.mapping && typeof data === 'object') { const [[id, v] = []] = Object.entries(data); if (v?.body?.mapping || v?.mapping) { convId = id; data = v.body || v; } }
  if (!data?.mapping) throw err('file', 'This JSON is not a ChatGPT conversation (it has no "mapping"). Use the /backend-api/conversation/<id> response or ChatGPT’s conversations.json.');
  start(data, f.name);
}
async function start(body, label) {
  convId = body.conversation_id || body.id || convId || 'offline';
  $('open').hidden = true; $('progress').hidden = false;
  $('source').textContent = `From ${label}`;
  step(0, 'done', 'from file');
  try { await exportChat(body, { online: false }); } catch (e) { showError(e); }
}

async function main() {
  if (!tabId || !convId) {
    $('open').hidden = false; $('progress').hidden = true;
    $('json').addEventListener('change', () => {
      const f = $('json').files[0]; if (!f) return;
      fromFile(f).catch((e) => { $('openerr').textContent = e.message; $('openerr').hidden = false; log(e.stack || e); });
    });
    return;
  }
  $('source').textContent = `https://chatgpt.com/c/${convId}`;
  try {
    step(0, 'run');
    await ensureContentScript();
    let body;
    for (let attempt = 1; ; attempt++) {
      try { ({ body } = await tabMsg({ type: 'conversation', id: convId })); break; } catch (e) {
        if (attempt >= 3 || !transient(e)) throw e;
        log(`retry ${attempt} conversation: ${e.message}`); await sleep(attempt * 2000);
      }
    }
    step(0, 'done', `${Object.keys(body.mapping || {}).length} messages`);
    progress(0.15);
    await exportChat(body, { online: true });
  } catch (e) {
    showError(e);
  }
}
main();
