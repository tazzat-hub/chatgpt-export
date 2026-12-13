// Side panel (panel.html). Nothing is read or downloaded until the user asks:
//   picker (ChatGPT tabs + recent chats) → overview (reads the chat, counts what the export holds)
//   → Prepare (downloads files, builds chat.html / chat.md in the sandbox) → Save as .zip / to a folder.
// Requests to ChatGPT go through the content script of a chatgpt.com tab (the user's session); web
// images are fetched here (host permission). Model code runs only in the sandbox iframe.
// Every failure ends in a message that says what happened and what to do.
const { zipSync, strToU8 } = require('fflate');

const $ = (id) => document.getElementById(id);
const VERSION = chrome.runtime.getManifest().version;
const CHAT_URL = /^https:\/\/chatgpt\.com\/(?:g\/[^/]+\/)?c\/([0-9a-z-]{36})/i;
const IS_CHATGPT = /^https:\/\/chatgpt\.com\//;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const plural = (n, w, ws = `${w}s`) => `${n} ${n === 1 ? w : ws}`;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
$('version').textContent = `v${VERSION}`;

// ---- log ----
// Two records, both local only: the raw technical log (hidden #log; "Copy error details" sends a
// reduced version) and the activity list people see, grouped by step (Stitch 0142/0160): time,
// status, a plain message and the file name on a second line.
const log = (...a) => { $('log').textContent += `[${new Date().toISOString().slice(11, 19)}] ${a.join(' ')}\n`; };
const LEVELS = { done: 'Done', info: 'Info', retry: 'Retry', wait: 'Waiting', warn: 'Warning', fail: 'Failed' };
let phase = 'Read chat'; // the step the activity entries belong to
let activityCount = 0;
function note(level, msg, sub, step = phase) {
  const list = $('activity');
  let group = list.lastElementChild;
  if (!group || group.dataset.step !== step) {
    group = el('li', 'px-ev-group'); group.dataset.step = step;
    group.append(el('span', 'px-ev-step', step), el('ol'));
    list.append(group);
  }
  const li = el('li', `px-ev ${level}`);
  const body = el('span', 'msg', msg);
  if (sub) body.append(el('span', 'sub', sub));
  li.append(el('time', null, new Date().toTimeString().slice(0, 8)), el('span', 'lvl', LEVELS[level]), body);
  group.lastElementChild.append(li);
  $('activity-count').textContent = `(${++activityCount})`;
  $('logbox').classList.add('has');
}
function clearActivity() { $('activity').replaceChildren(); activityCount = 0; $('activity-count').textContent = ''; $('logbox').classList.remove('has'); $('logbox').open = false; }
window.addEventListener('unhandledrejection', (e) => log(`unhandled: ${e.reason?.stack || e.reason}`));
window.addEventListener('error', (e) => log(`error: ${e.message}`));

// ---- screens ----
const SCREENS = ['s-loading', 's-empty', 's-pick', 's-file', 's-overview', 's-progress', 's-result', 's-error'];
let screen = 's-loading';
function show(id) {
  screen = id; for (const s of SCREENS) $(s).hidden = s !== id; document.body.dataset.screen = id;
  $('activity-title').textContent = id === 's-error' ? 'Details' : 'Activity';
  $('menu').open = false;
}
document.addEventListener('click', (e) => { if (!$('menu').contains(e.target)) $('menu').open = false; });

// ---- privacy sheet (menu → Privacy) ----
const privacy = (open) => { $('privacy').hidden = !open; $('menu').open = false; if (open) $('privacy-done').focus(); };
$('open-privacy').addEventListener('click', () => privacy(true));
$('privacy-done').addEventListener('click', () => privacy(false));
$('privacy-x').addEventListener('click', () => privacy(false));
$('privacy').addEventListener('click', (e) => { if (e.target === $('privacy')) privacy(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('privacy').hidden) privacy(false); });

// ---- progress steps ----
const STEPS = ['Read the chat', 'Find files', 'Download files', 'Build chat.html and chat.md'];
const stepEls = STEPS.map((s) => { const li = el('li'); li.textContent = s; $('steps').append(li); return li; });
const step = (i, state, detail = '') => {
  const li = stepEls[i]; li.className = state; li.replaceChildren(STEPS[i]);
  if (detail) li.append(el('span', 'detail', detail));
};
const resetSteps = () => { stepEls.forEach((_, i) => step(i, '')); progress(0); $('current').textContent = ''; $('waitnote').hidden = true; $('bar').classList.remove('warn'); };
const progress = (f) => { $('bar').style.width = `${Math.round(f * 100)}%`; };

// ---- errors: what happened, and what to do ----
const err = (code, message, extra = {}) => Object.assign(new Error(message), { code, ...extra });
function explain(e) {
  const s = e.status;
  switch (e.code) {
    case 'no-tab': return ['Lost the connection to the ChatGPT tab', 'Keep a ChatGPT tab open while exporting (don’t close or reload it), then click Try again.'];
    case 'no-chatgpt': return ['No ChatGPT tab is open', 'Open chatgpt.com in a tab (log in if asked), then click Try again.'];
    case 'not-chatgpt': return ['The tab is no longer showing ChatGPT', 'Open chatgpt.com in that tab again, then click Try again.'];
    case 'logged-out': return ['You are not logged in to ChatGPT', 'Log in on chatgpt.com, then click Try again.'];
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
function fileReason(e, kind) {
  if (e.code === 'gone' || e.status === 404 || e.status === 410) {
    // Generated files: say which step failed, so a report shows whether the lookup or the file itself was refused.
    return kind === 'sandbox' ? `ChatGPT says this file is not available (it may have expired), HTTP ${e.status || 404} at the ${e.step === 'lookup' ? 'lookup' : 'download'} step` : 'no longer available in ChatGPT (deleted or expired)';
  }
  if (e.status === 403) return 'access denied';
  if (e.status === 429) return 'ChatGPT limited the requests; try again later';
  if (e.code === 'network') return 'network error';
  if (e.code === 'no-tab') return 'the ChatGPT tab was closed or reloaded';
  return e.message;
}
const transient = (e) => e.code === 'network' || e.status === 429 || e.status >= 500;
async function withRetry(fn, what) {
  for (let attempt = 1; ; attempt++) {
    try { return await fn(); } catch (e) {
      if (attempt >= 3 || !transient(e)) throw e;
      log(`retry ${attempt} ${what}: ${e.message}`);
      const why = e.status === 429 ? 'ChatGPT rate limit' : fileReason(e);
      const text = `Waiting ${attempt * 2} s: ${why} (retry ${attempt} of 2)`;
      note('retry', text, what);
      const w = $('waitnote'); w.textContent = text; w.hidden = false;
      await sleep(attempt * 2000);
      w.hidden = true;
    }
  }
}

let lastError = null; // { title, hint, e }
let onRetry = null; let onBack = null;
function showError(e, { retry, back }) {
  const [title, hint] = explain(e);
  const i = stepEls.findIndex((li) => li.className === 'run');
  if (i >= 0) step(i, 'fail', title);
  lastError = { title, hint, e };
  $('errtitle').textContent = title;
  $('errhint').textContent = hint;
  onRetry = retry; onBack = back;
  log(`ERROR ${e.code || ''} ${e.status || ''} ${e.stack || e.message}`);
  note('fail', title);
  show('s-error');
}
$('retry').addEventListener('click', () => onRetry?.());

// "Copy error details": only offered when something failed. It leaves out the chat id, titles and
// the names of files that downloaded fine.
function problemsList() {
  if (!state || !result) return [];
  const failed = state.pending.filter((it) => state.downloads[it.key]?.status === 'failed');
  return [
    ...failed.map((it) => `${it.path} — ${state.downloads[it.key].error}`),
    ...result.summary.buildErrors.map((b) => `UI element in ${b} — it is still in chat.md as code; in chat.html it shows ChatGPT's text version`),
  ];
}
function errorDetails() {
  const lines = [`ChatGPT Export ${VERSION}`, navigator.userAgent, `source: ${sel?.body ? 'file' : 'ChatGPT tab'}`, ''];
  if (screen === 's-error' && lastError) lines.push(`Error: ${lastError.title}`, `${lastError.e.code || ''} ${lastError.e.status || ''} ${lastError.e.message}`.trim(), '');
  const steps = stepEls.filter((li) => li.className).map((li) => `${li.className}: ${li.textContent}`);
  if (steps.length) lines.push(...steps, '');
  const probs = problemsList();
  if (probs.length) lines.push('Problems:', ...probs.map((p) => `- ${p}`), '');
  lines.push('Log (successful downloads left out):', ...$('log').textContent.split('\n').filter((l) => l && !/\] ok {3}/.test(l) && !/^\[[\d:]+\] summary:/.test(l)));
  return lines.join('\n');
}
for (const b of document.querySelectorAll('.copy-details')) {
  b.addEventListener('click', async () => {
    await navigator.clipboard.writeText(errorDetails());
    b.textContent = 'Copied';
    setTimeout(() => { b.textContent = 'Copy error details'; }, 1500);
  });
}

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
async function runExport(id, body, downloads, texts) {
  await Promise.race([sandboxReady, sleep(15_000).then(() => { throw err('build', 'the export page (sandbox) did not load'); })]);
  const s = ++seq;
  return new Promise((res, rej) => {
    // model code has a loop guard (core/guard.js); this is the last resort
    const t = setTimeout(() => { waiting.delete(s); rej(err('timeout', 'no answer from the export sandbox within 3 minutes')); }, 180_000);
    waiting.set(s, { res: (v) => { clearTimeout(t); res(v); }, rej: (e) => { clearTimeout(t); rej(e); } });
    sandbox.contentWindow.postMessage({ type: 'export', seq: s, id, body, downloads, texts }, '*');
  });
}

// ---- ChatGPT tabs (content script) ----
async function tabMsg(tabId, msg) {
  let r;
  try { r = await chrome.tabs.sendMessage(tabId, { gptExport: true, ...msg }); } catch (e) { throw err('no-tab', e.message); }
  if (!r) throw err('no-tab', 'no reply from the ChatGPT tab');
  if (!r.ok) throw err(r.code, r.error, { status: r.status, step: r.step });
  return r;
}
// While the panel is open it holds a port to each tab it uses. When the panel closes (or the
// browser does), the port disconnects and the content script drops any file data it still holds.
const ports = new Map();
function holdTab(tabId) {
  if (ports.has(tabId)) return;
  try {
    const p = chrome.tabs.connect(tabId, { name: 'gpt-export' });
    ports.set(tabId, p);
    p.onDisconnect.addListener(() => { void chrome.runtime.lastError; ports.delete(tabId); });
  } catch { /* tab gone: nothing to hold */ }
}
async function ensureContentScript(tabId) {
  try { await tabMsg(tabId, { type: 'ping' }); holdTab(tabId); return; } catch { /* inject below */ }
  let tab;
  try { tab = await chrome.tabs.get(tabId); } catch { throw err('no-tab', 'the ChatGPT tab was closed'); }
  if (!IS_CHATGPT.test(tab.url || '')) throw err('not-chatgpt', `tab is on ${tab.url}`);
  // tab opened before the extension was installed or reloaded
  await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] }).catch((e) => { throw err('no-tab', e.message); });
  await tabMsg(tabId, { type: 'ping' });
  holdTab(tabId);
}
const chatgptTabs = () => chrome.tabs.query({ url: 'https://chatgpt.com/*' });
async function activeTab() { const [t] = await chrome.tabs.query({ active: true, currentWindow: true }); return t; }
const cleanTitle = (t) => (t || '').replace(/\s*[|–-]\s*ChatGPT\s*$/i, '').trim();
// A chatgpt.com tab to send requests through: the chat's own tab, else the active one, else any.
async function viaTab(preferId) {
  const tabs = await chatgptTabs();
  const act = await activeTab();
  const pick = tabs.find((t) => t.id === preferId) || tabs.find((t) => t.id === act?.id) || tabs.find((t) => t.status === 'complete') || tabs[0];
  if (!pick) throw err('no-chatgpt', 'no chatgpt.com tab is open');
  return pick.id;
}

// ---- picker ----
let recent = []; let recentTotal = null; let recentState = 'idle'; // idle | loading | done | error
const fmtDate = (sec) => (sec ? new Date((typeof sec === 'number' ? sec * 1000 : sec)).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '');
const matches = (title) => { const q = $('q').value.trim().toLowerCase(); return !q || title.toLowerCase().includes(q); };
function chatRow(c, meta, badge) {
  const li = el('li', 'px-row'); li.tabIndex = 0; li.dataset.id = c.id;
  const t = el('span', 'px-row-title');
  t.append(el('span', 'px-row-name', c.title || 'Untitled chat'));
  if (badge) t.append(el('span', 'px-badge', badge));
  li.append(t);
  if (meta) li.append(el('span', 'px-row-meta', meta));
  const go = () => openChat(c);
  li.addEventListener('click', go);
  li.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  return li;
}
let pickerTabs = [];
async function refreshPicker() {
  const tabs = await chatgptTabs();
  if (!tabs.length) { if (['s-loading', 's-pick', 's-empty'].includes(screen)) show('s-empty'); return; }
  if (['s-loading', 's-empty'].includes(screen)) show('s-pick');
  if (screen !== 's-pick') return;
  pickerTabs = tabs;
  const act = await activeTab();
  renderPicker(act);
  if (recentState === 'idle' || (recentState === 'error' && tabs.some((t) => t.status === 'complete'))) loadRecent(true);
}
function renderPicker(act) {
  const chats = pickerTabs.map((t) => ({ tab: t, m: CHAT_URL.exec(t.url || '') })).filter((x) => x.m)
    .map(({ tab, m }) => ({ id: m[1], title: cleanTitle(tab.title) || 'Untitled chat', tabId: tab.id, active: tab.id === act?.id }));
  const here = chats.find((c) => c.active);
  const card = $('this-tab'); card.replaceChildren();
  if (here && matches(here.title)) {
    const row = chatRow(here, null, 'This tab'); row.className = 'px-card'; card.append(row);
  }
  const others = chats.filter((c) => c !== here && matches(c.title));
  $('open-tabs').replaceChildren(...(others.length ? others.map((c) => chatRow(c, null, 'Open tab')) : [el('li', 'px-row-meta', chats.length > (here ? 1 : 0) ? 'No open chats match.' : 'No other chats are open in tabs.')]));
  const inTabs = new Set(chats.map((c) => c.id));
  const list = $('recent');
  if (recentState === 'loading' && !recent.length) { list.replaceChildren(...[1, 2, 3, 4].map(() => el('li', 'px-skeleton'))); return; }
  const rows = recent.filter((c) => !inTabs.has(c.id) && matches(c.title || '')).map((c) => chatRow(c, fmtDate(c.update_time || c.create_time)));
  list.replaceChildren(...rows);
  if (recentState === 'done' && !rows.length && recent.length) list.append(el('li', 'px-row-meta', `No chats match “${$('q').value.trim()}”.`));
  $('more').hidden = !(recentState === 'done' && (recentTotal == null ? recent.length % 50 === 0 && recent.length > 0 : recent.length < recentTotal));
}
async function loadRecent(reset) {
  if (recentState === 'loading') return;
  if (reset) { recent = []; recentTotal = null; }
  recentState = 'loading'; $('recent-note').hidden = true; $('more').hidden = true;
  renderPicker(await activeTab());
  let via;
  try {
    via = await viaTab();
    await ensureContentScript(via);
    const r = await withRetry(() => tabMsg(via, { type: 'list', offset: recent.length, limit: 50 }), 'recent chats');
    recent.push(...r.items); recentTotal = r.total;
    recentState = 'done';
  } catch (e) {
    recentState = 'error';
    log(`recent chats: ${e.code || ''} ${e.status || ''} ${e.message}`);
    const note = $('recent-note'); note.replaceChildren(); note.hidden = false;
    const msg = e.code === 'logged-out' ? 'Log in to ChatGPT to see recent chats.'
      : e.code === 'challenge' ? 'ChatGPT is asking for a security check.'
        : `Could not load recent chats: ${explain(e)[0].toLowerCase()}.`;
    note.append(el('span', null, msg));
    if (via && (e.code === 'logged-out' || e.code === 'challenge')) {
      const b = el('button', 'px-btn px-secondary px-sm', e.code === 'logged-out' ? 'Open ChatGPT to log in' : 'Show the ChatGPT tab'); b.onclick = () => chrome.tabs.update(via, { active: true }); note.append(b);
    }
    const again = el('button', 'px-link', 'Try again'); again.onclick = () => loadRecent(true); note.append(again);
  }
  if (screen === 's-pick') renderPicker(await activeTab());
}
$('q').addEventListener('input', async () => renderPicker(await activeTab()));
$('more').addEventListener('click', () => loadRecent(false));
$('open-chatgpt').addEventListener('click', () => chrome.tabs.create({ url: 'https://chatgpt.com/' }));
let refreshTimer = null;
const refreshSoon = () => { clearTimeout(refreshTimer); refreshTimer = setTimeout(() => refreshPicker().catch((e) => log(`picker: ${e.message}`)), 150); };
chrome.tabs.onActivated.addListener(refreshSoon);
chrome.tabs.onRemoved.addListener(refreshSoon);
chrome.tabs.onCreated.addListener(refreshSoon);
chrome.tabs.onUpdated.addListener((id, info) => { if (info.url || info.title || info.status === 'complete') refreshSoon(); });
function backToPicker() { sel = null; state = null; result = null; recentState = recentState === 'loading' ? 'loading' : (recent.length ? 'done' : 'idle'); show('s-loading'); refreshPicker(); }

// ---- export from a file ----
for (const b of document.querySelectorAll('.to-file')) b.addEventListener('click', () => { run++; $('openerr').hidden = true; show('s-file'); });
async function fromFile(f) {
  $('openerr').hidden = true; $('file-pick').hidden = true;
  let data;
  try { data = JSON.parse(await f.text()); } catch { throw err('file', 'This file is not valid JSON.'); }
  if (Array.isArray(data)) { // ChatGPT's data export: a list of conversations → pick one
    const chats = data.filter((c) => c && typeof c.mapping === 'object');
    if (!chats.length) throw err('file', 'This JSON list has no ChatGPT conversations in it.');
    const draw = () => {
      const q = $('fq').value.trim().toLowerCase();
      $('file-chats').replaceChildren(...chats.filter((c) => !q || (c.title || '').toLowerCase().includes(q))
        .map((c) => chatRow({ id: c.conversation_id || c.id || 'offline', title: c.title || 'Untitled chat', body: c, label: f.name }, fmtDate(c.update_time || c.create_time))));
    };
    $('fq').value = ''; $('fq').oninput = draw; draw();
    $('file-pick').hidden = false;
    return;
  }
  let id = null;
  // also accept the CLI's raw format { "<id>": { body } }
  if (data && !data.mapping && typeof data === 'object') { const [[k, v] = []] = Object.entries(data); if (v?.body?.mapping || v?.mapping) { id = k; data = v.body || v; } }
  if (!data?.mapping) throw err('file', 'This JSON is not a ChatGPT conversation (it has no "mapping"). Use the /backend-api/conversation/<id> response or ChatGPT’s conversations.json.');
  openChat({ id: data.conversation_id || data.id || id || 'offline', title: data.title || 'Untitled chat', body: data, label: f.name });
}
const takeFile = (f) => { if (f) fromFile(f).catch((e) => { $('openerr').textContent = e.message; $('openerr').hidden = false; log(e.stack || e); }); };
$('json').addEventListener('change', () => { takeFile($('json').files[0]); $('json').value = ''; });
const drop = $('drop');
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); takeFile(e.dataTransfer.files[0]); });

// ---- overview: read the chat and count what the export will hold (no downloads) ----
let sel = null; // { id, title, tabId?, body?, label? } — body set: from a file (nothing downloaded)
let state = null; // { id, body, online, via, pending, plan, downloads, binaries, texts }
let result = null; // { dir, files: [[path, text]], summary, manifest }
const countKinds = (items) => {
  const c = {}; for (const it of items) c[it.kind] = (c[it.kind] || 0) + 1;
  const names = { file: ['upload or ChatGPT file', 'uploads and ChatGPT files'], sandbox: ['generated download', 'generated downloads'], web: ['web image', 'web images'] };
  return Object.entries(c).map(([k, n]) => `${n} ${names[k][n === 1 ? 0 : 1]}`).join(', ') || 'none';
};
async function openChat(c) {
  sel = c; state = null; result = null; // the previous export's data is dropped here (freed)
  clearActivity(); phase = 'Read chat';
  show('s-overview');
  $('title').textContent = c.title || 'Untitled chat';
  $('dates').textContent = c.label ? `From ${c.label}` : '';
  $('stats').replaceChildren(); $('prepare').disabled = true;
  $('ov-status').textContent = 'Reading the chat…';
  try {
    let body = c.body; let via = null;
    if (!body) {
      via = await viaTab(c.tabId);
      await ensureContentScript(via);
      ({ body } = await withRetry(() => tabMsg(via, { type: 'conversation', id: c.id }), 'conversation'));
    }
    if (sel !== c) return;
    if (!body || typeof body.mapping !== 'object') throw err('build', 'the chat data has no messages (no "mapping")');
    $('ov-status').textContent = 'Counting what the export will contain…';
    const plan = await runExport(c.id, body, {}, {});
    if (sel !== c) return;
    state = { id: c.id, body, online: !c.body, via, plan, pending: plan.pending };
    log(`read: ${Object.keys(body.mapping).length} nodes; plan: ${plan.files.length} text files, ${plan.pending.length} downloads`);
    note('done', `${c.body ? 'Opened the file' : 'Read the chat'}: ${plural(plan.summary.turns, 'message')}, ${plural(plan.pending.length, 'file')} to download`);
    renderOverview();
  } catch (e) {
    if (sel === c) showError(e, { retry: () => openChat(c), back: backToPicker });
  }
}
function renderOverview() {
  const { body, plan, online } = state; const s = plan.summary;
  $('title').textContent = body.title || sel.title || 'Untitled chat';
  const dates = [body.create_time && `Created ${fmtDate(body.create_time)}`, body.update_time && `updated ${fmtDate(body.update_time)}`].filter(Boolean).join(', ');
  $('dates').textContent = [sel.label && `From ${sel.label}`, dates].filter(Boolean).join(' · ');
  const chips = [
    [s.turns, 'message', 'messages'], [s.userTurns, 'of yours', 'of yours'],
    [state.pending.length, online ? 'file to download' : 'file (not downloaded from a file export)', online ? 'files to download' : 'files (not downloaded from a file export)'],
    [s.images, 'image', 'images'], [s.ui, 'UI element', 'UI elements'], [s.svg + (s.mermaid || 0), 'diagram', 'diagrams'],
    [s.tools, 'tool call', 'tool calls'], [s.versions, 'edited or regenerated message', 'edited or regenerated messages'],
  ];
  $('stats').replaceChildren(...chips.filter(([n], i) => i === 0 || n > 0).map(([n, one, many]) => { const li = el('li'); li.append(el('b', null, String(n)), ` ${n === 1 ? one : many}`); return li; }));
  $('ov-status').textContent = online ? 'Nothing has been downloaded yet.' : 'Exporting from a file: the chat’s files are listed but not downloaded.';
  $('prepare').disabled = false;
}

// ---- prepare: download files, then build ----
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
  const via = state.via;
  const d = await tabMsg(via, { type: 'download', conversationId: state.id, item: it });
  try {
    const bytes = new Uint8Array(d.size);
    for (let s = 0; s < d.size; s += CHUNK) bytes.set(fromB64((await tabMsg(via, { type: 'chunk', token: d.token, start: s, end: Math.min(d.size, s + CHUNK) })).b64), s);
    return { bytes, mime: d.mime };
  } finally { tabMsg(via, { type: 'release', token: d.token }).catch(() => {}); }
}
const IMAGE_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif', 'image/svg+xml': 'svg' };
const finalPath = (it, mime) => (it.kind === 'web' && IMAGE_EXT[mime] ? it.path.replace(/\.[a-z]+$/, '.' + IMAGE_EXT[mime]) : it.path);

let run = 0; // bumped by Cancel: work from an older run stops and its results are dropped
async function downloadAll(items, my) {
  let done = 0, failed = 0;
  const queue = [...items];
  phase = 'Download files';
  step(2, 'run', `0/${items.length}`);
  const worker = async () => {
    for (let it; my === run && (it = queue.shift());) {
      $('current').textContent = it.path;
      try {
        const { bytes, mime } = await withRetry(() => fetchOnce(it), it.path);
        if (my !== run) return;
        const p = finalPath(it, mime);
        state.binaries.set(p, bytes);
        state.downloads[it.key] = { status: 'downloaded', path: p, mime, size: bytes.length };
        if (/\.(csv|json|txt|md)$/i.test(p) && bytes.length < 512 * 1024) state.texts[p] = new TextDecoder().decode(bytes);
        log(`ok   ${p} (${bytes.length} B)`);
      } catch (e) {
        if (my !== run) return;
        failed++;
        const reason = fileReason(e, it.kind);
        state.downloads[it.key] = { status: 'failed', error: reason };
        log(`FAIL ${it.path}: ${e.code || ''} ${e.status || ''} ${e.message}`);
        note('fail', `Not downloaded: ${reason}`, it.path);
        if (e.code === 'no-tab') queue.length = 0; // no point continuing without the tab
      }
      done++;
      step(2, 'run', `${done}/${items.length}${failed ? `, ${failed} failed` : ''}`);
      progress(0.2 + 0.7 * (done / Math.max(1, items.length))); $('bar').classList.toggle('warn', failed > 0);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  if (my !== run) return;
  $('current').textContent = '';
  const missing = items.length - (done - failed);
  step(2, missing ? 'warn' : 'done', `${items.length - missing}/${items.length} downloaded${missing ? `, ${missing} not downloaded (listed after the export)` : ''}`);
  note(missing ? 'warn' : 'done', `${items.length - missing} of ${plural(items.length, 'file')} downloaded`, missing ? `${missing} not downloaded; they are listed in the export` : undefined);
}
async function build(my) {
  phase = 'Build';
  step(3, 'run');
  const fin = await runExport(state.id, state.body, state.downloads, state.texts);
  if (my !== run) return;
  result = { dir: fin.dir, files: fin.files, summary: fin.summary, manifest: fin.manifest };
  step(3, fin.summary.buildErrors.length ? 'warn' : 'done', `${fin.files.length + state.binaries.size} files${fin.summary.buildErrors.length ? `, ${fin.summary.buildErrors.length} UI element(s) with problems` : ''}`);
  progress(1);
  log('summary: ' + JSON.stringify(fin.summary));
  for (const b of fin.summary.buildErrors) note('warn', 'A UI element could not be rebuilt; chat.html shows its text version', b);
  note('done', `Built chat.html and chat.md: ${plural(fin.files.length + state.binaries.size, 'file')}`);
  phase = 'Save';
  showResult();
}
async function prepare() {
  const my = ++run;
  Object.assign(state, { downloads: {}, binaries: new Map(), texts: {} });
  show('s-progress'); resetSteps();
  $('ptitle').textContent = $('title').textContent;
  step(0, 'done', state.online ? plural(state.plan.summary.turns, 'message') : 'from a file');
  step(1, 'done', plural(state.pending.length, 'file')); log(`files: ${countKinds(state.pending)}`);
  progress(0.2);
  try {
    if (!state.online) { step(2, 'skip', 'skipped: exporting from a file (the files are listed in manifest.json)'); note('info', 'Files are not downloaded when exporting from a file', undefined, 'Download files'); }
    else if (state.pending.length) { await ensureContentScript(state.via); await downloadAll(state.pending, my); } else step(2, 'done', 'nothing to download');
    if (my !== run) return;
    await build(my);
  } catch (e) {
    if (my === run) showError(e, { retry: prepare, back: () => { run++; renderOverview(); show('s-overview'); } });
  }
}
$('prepare').addEventListener('click', prepare);
$('cancel').addEventListener('click', () => {
  run++; log('cancelled'); note('info', 'Cancelled; the downloaded files were dropped');
  state.binaries = new Map(); state.texts = {}; // free the memory now, not at the next export
  renderOverview(); show('s-overview');
});

// ---- result ----
const bytesOf = (s) => strToU8(s).length;
const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;
function showResult() {
  const s = result.summary;
  const failed = state.pending.filter((it) => state.downloads[it.key]?.status === 'failed');
  const notTried = state.online ? 0 : state.pending.length;
  let total = 0; for (const [, t] of result.files) total += bytesOf(t); for (const b of state.binaries.values()) total += b.length;
  $('ready').textContent = `Ready: ${plural(result.files.length + state.binaries.size, 'file')}, ${mb(total)}`;
  const rows = [
    ['Folder', result.dir],
    ['Messages', s.turns],
    ['Interactive UI', `${plural(s.ui, 'element')} (${s.uiInteractive} interactive), ${plural(s.apps, 'HTML app')}, ${plural(s.svg, 'diagram')}`],
    ['Files', `${state.binaries.size} downloaded${failed.length ? `, ${failed.length} failed` : ''}${notTried ? `, ${notTried} not downloaded (export from a file)` : ''}`],
    ['Tool calls', s.tools],
  ];
  const t = $('summary'); t.replaceChildren();
  for (const [k, v] of rows) { const tr = t.insertRow(); tr.insertCell().textContent = k; const td = tr.insertCell(); td.textContent = String(v); if (k === 'Folder') td.className = 'px-mono'; }
  const probs = problemsList();
  $('problems').hidden = !probs.length;
  if (probs.length) {
    $('problems-title').textContent = `${plural(probs.length, 'problem')}; the export is still usable`;
    $('problems-list').replaceChildren(...probs.slice(0, 50).map(probItem), ...(probs.length > 50 ? [el('li', null, `… and ${probs.length - 50} more (see the log)`)] : []));
  }
  $('refetch').hidden = !(state.online && failed.length);
  saved('');
  updateFolderRow();
  show('s-result');
}
$('refetch').addEventListener('click', async () => {
  const my = ++run;
  const items = state.pending.filter((it) => state.downloads[it.key]?.status === 'failed');
  $('refetch').disabled = true; saved('');
  try {
    for (const it of items) delete state.downloads[it.key];
    show('s-progress');
    await ensureContentScript(state.via);
    await downloadAll(items, my);
    if (my === run) await build(my);
  } catch (e) { if (my === run) showError(e, { retry: () => $('refetch').click(), back: showResult }); } finally { $('refetch').disabled = false; }
});
$('another').addEventListener('click', () => { run++; backToPicker(); });
for (const b of document.querySelectorAll('.back')) {
  b.addEventListener('click', () => {
    if (screen === 's-error' && onBack) onBack();
    else { run++; backToPicker(); }
  });
}

// ---- saving ----
// A problem line "<file or place> — <reason>": the file in mono, the reason in words.
const probItem = (p) => { const [what, ...why] = p.split(' — '); const li = el('li'); li.append(el('code', null, what)); if (why.length) li.append(el('span', null, why.join(' — '))); return li; };
// The result screen's status line: ok (saved), bad (could not save), info (folder forgotten).
function saved(msg, kind = 'ok') { const p = $('saved'); p.textContent = msg; p.hidden = !msg; p.className = `px-callout px-${kind} px-small`; }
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
    saved(`Saved ${result.dir}.zip (${mb(zipped.length)})`); note('done', 'Saved as .zip', `${result.dir}.zip · ${mb(zipped.length)}`);
  } catch (e) {
    log(`zip: ${e.stack || e}`);
    saved(e instanceof RangeError ? 'This chat is too large to zip in the browser. Use “Save to folder” instead.' : `Could not create the zip: ${e.message}`, 'bad');
  }
});

// The chosen parent folder is remembered (IndexedDB) until Reset.
const idb = () => new Promise((res, rej) => { const r = indexedDB.open('gpt-export', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const kv = async (mode, fn) => { const db = await idb(); return new Promise((res, rej) => { const tx = db.transaction('kv', mode); const r = fn(tx.objectStore('kv')); tx.oncomplete = () => res(r?.result); tx.onerror = () => rej(tx.error); }); };
const storedFolder = () => kv('readonly', (s) => s.get('folder')).catch(() => null);
async function chooseFolder() {
  const h = await showDirectoryPicker({ id: 'gpt-export', mode: 'readwrite' });
  await kv('readwrite', (s) => s.put(h, 'folder')).catch(() => {});
  return h;
}
async function parentFolder() {
  let h = await storedFolder();
  if (h && (await h.requestPermission({ mode: 'readwrite' }).catch(() => 'denied')) !== 'granted') h = null;
  return h || chooseFolder();
}
async function updateFolderRow() {
  const h = await storedFolder();
  const label = $('folder-label'); label.replaceChildren();
  if (h) label.append('Saving to: ', el('b', null, h.name)); else label.append('No folder chosen yet');
  $('folder-change').textContent = h ? 'Change' : 'Choose…';
  $('folder-reset').hidden = !h;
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
    if (++n % 10 === 0 || n === files.length) $('folder').textContent = `Writing ${n}/${files.length}`;
  }
}
const folderError = (e) => {
  log(`folder: ${e.stack || e}`);
  const why = { NotAllowedError: 'permission to write there was denied', NoModificationAllowedError: 'that folder is read-only', QuotaExceededError: 'the disk is full', InvalidModificationError: 'a file there is in use', SecurityError: 'Chrome does not allow saving into that folder (system folders are blocked); pick another one' }[e?.name];
  saved(`Could not save: ${why || e.message}.`, 'bad'); note('fail', `Could not save to the folder: ${why || e.message}`);
};
if (typeof showDirectoryPicker !== 'function') {
  for (const id of ['folder', 'folder-change']) { $(id).disabled = true; $(id).title = 'This browser cannot save into a folder; use Save as .zip.'; }
}
$('folder').addEventListener('click', async () => {
  const b = $('folder');
  try {
    const parent = await parentFolder();
    b.classList.add('busy'); saved('');
    const dir = await parent.getDirectoryHandle(result.dir, { create: true });
    await writeTree(dir, allFiles());
    saved(`Saved to ${parent.name}/${result.dir}`); note('done', 'Saved to folder', `${parent.name}/${result.dir}`);
  } catch (e) { if (e?.name !== 'AbortError') folderError(e); } finally { b.classList.remove('busy'); b.textContent = 'Save to folder'; }
  updateFolderRow();
});
$('folder-change').addEventListener('click', async () => {
  try { await chooseFolder(); } catch (e) { if (e?.name !== 'AbortError') folderError(e); }
  updateFolderRow();
});
$('folder-reset').addEventListener('click', async () => {
  await kv('readwrite', (s) => s.delete('folder')).catch(() => {});
  saved('Folder forgotten. Save to folder will ask again.', 'info');
  updateFolderRow();
});

// ---- start ----
show('s-loading');
refreshPicker().catch((e) => { log(`start: ${e.stack || e}`); show('s-empty'); });
