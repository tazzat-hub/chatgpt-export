// A fake ChatGPT tab for the side panel: tab 1 shows chat `cid` and answers the content-script
// messages with the payload, a recent-chats list, and for every file a small text naming it.
// Two users, one fixture:
// - tools/test-extension.js (mock, errors, gallery) patches it into the real extension page with
//   Playwright's addInitScript;
// - the Pages demo (tools/panel-demo.js) runs the panel page outside the extension, so it also
//   provides chrome.runtime, chrome.tabs.connect and the tab events (plan.standalone).
// The function is serialized into the page: it must not use anything from this module's scope.
// plan: { conv: <error reply>, list: <error reply>, noTab, noChatgptTab, rateLimitFirst,
//         goneUntilRetry (until window.__mockFixed), slow (true = 1.5 s per download, or ms),
//         standalone, version, contents: { <fileId>: text } }
function fakeChatgptTab([cid, body, plan]) {
  if (!globalThis.chrome?.tabs) {
    if (!plan.standalone) return; // the sandbox frame has no extension APIs
    const event = () => ({ addListener() {} });
    globalThis.chrome = {
      runtime: { getManifest: () => ({ version: plan.version || '0.0.0' }), lastError: undefined },
      tabs: { onActivated: event(), onRemoved: event(), onCreated: event(), onUpdated: event(), connect: () => ({ onDisconnect: event(), disconnect() {} }) },
      scripting: {},
    };
  }
  const enc = new TextEncoder(); const blobs = new Map(); let next = 1; let downloads = 0;
  window.__calls = {}; window.__copied = null;
  if (!plan.standalone) navigator.clipboard.writeText = async (t) => { window.__copied = t; };
  const b64 = (u) => btoa(String.fromCharCode(...u));
  const tab = { id: 1, windowId: 1, active: true, status: 'complete', url: `https://chatgpt.com/c/${cid}`, title: `${body.title} | ChatGPT` };
  chrome.tabs.query = async () => (plan.noChatgptTab ? [] : [tab]);
  chrome.tabs.get = async () => { if (plan.noTab) throw new Error('No tab with id: 1.'); return tab; };
  chrome.tabs.create = async (o) => { window.__created = o; return { id: 2, ...o }; };
  chrome.tabs.update = async () => tab;
  chrome.scripting.executeScript = async () => { throw new Error('Cannot access contents of the page'); };
  chrome.tabs.sendMessage = async (id, m) => {
    window.__calls[m.type] = (window.__calls[m.type] || 0) + 1;
    if (plan.noTab) throw new Error('Could not establish connection. Receiving end does not exist.');
    if (m.type === 'ping') return { ok: true };
    if (m.type === 'list') return plan.list || { ok: true, items: [{ id: '00000000-0000-4000-8000-000000000abc', title: 'An older demo chat', update_time: 1764000000 }], total: 1 };
    if (m.type === 'conversation') return plan.conv || { ok: true, body };
    if (m.type === 'download') {
      downloads++;
      if (plan.slow) await new Promise((r) => setTimeout(r, plan.slow === true ? 1500 : plan.slow));
      if (plan.rateLimitFirst && downloads === 1) return { ok: false, code: 'http', status: 429, error: 'Too many requests (HTTP 429)' };
      if (plan.goneUntilRetry && !window.__mockFixed) return { ok: false, code: 'gone', status: 404, error: 'File not found (HTTP 404)' };
      const handle = m.item.fileId || `${m.item.messageId} ${m.item.sandboxPath}`;
      const text = plan.contents?.[m.item.fileId] ?? `Demo file for ${m.item.kind} ${handle}\n`.repeat(20);
      const bytes = enc.encode(text); const t = next++; blobs.set(t, bytes);
      return { ok: true, token: t, size: bytes.length, mime: 'text/plain' };
    }
    if (m.type === 'chunk') return { ok: true, b64: b64(blobs.get(m.token).slice(m.start, m.end)) };
    if (m.type === 'release') { blobs.delete(m.token); return { ok: true }; }
    return { ok: false, error: 'unknown ' + m.type };
  };
}

module.exports = { fakeChatgptTab };
