// Content script on chatgpt.com. Only fetches (same-origin, with the user's session); it never
// runs model-generated code. The exporter page asks for:
//   { type: 'ping' }                         → { ok: true }
//   { type: 'conversation', id }             → { ok, body }
//   { type: 'download', conversationId, item } → { ok, token, size, mime }  (file | sandbox item)
//   { type: 'chunk', token, start, end }     → { ok, b64 }
//   { type: 'release', token }               → { ok }
// Files are handed over in chunks so large uploads stay under the message size limit.
(() => {
  if (globalThis.__gptExportContent) return;
  globalThis.__gptExportContent = true;

  let tokenPromise = null;
  const accessToken = () => (tokenPromise ||= fetch('/api/auth/session', { credentials: 'include' })
    .then((r) => r.json())
    .then((s) => { if (!s?.accessToken) throw new Error('Not logged in to ChatGPT'); return s.accessToken; })
    .catch((e) => { tokenPromise = null; throw e; }));
  const api = async (path) => {
    const r = await fetch(path, { credentials: 'include', headers: { Authorization: `Bearer ${await accessToken()}` } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${r.status} ${j.detail?.message || j.detail || j.error_code || r.statusText}`);
    return j;
  };

  const blobs = new Map();
  let nextToken = 1;
  const b64 = (buf) => {
    const bytes = new Uint8Array(buf); let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  };

  async function download(cid, it) {
    const path = it.kind === 'file'
      ? `/backend-api/files/download/${encodeURIComponent(it.fileId)}?conversation_id=${encodeURIComponent(cid)}&inline=false`
      : `/backend-api/conversation/${encodeURIComponent(cid)}/interpreter/download?message_id=${encodeURIComponent(it.messageId)}&sandbox_path=${encodeURIComponent(it.sandboxPath)}`;
    const j = await api(path);
    if (!j.download_url) throw new Error(j.status || j.error_code || 'no download_url (file expired or deleted?)');
    const r = await fetch(j.download_url, { credentials: 'include' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const blob = await r.blob();
    const token = nextToken++;
    blobs.set(token, blob);
    return { token, size: blob.size, mime: blob.type };
  }

  const handlers = {
    ping: async () => ({}),
    conversation: async (m) => ({ body: await api(`/backend-api/conversation/${encodeURIComponent(m.id)}`) }),
    download: (m) => download(m.conversationId, m.item),
    chunk: async (m) => ({ b64: b64(await blobs.get(m.token).slice(m.start, m.end).arrayBuffer()) }),
    release: async (m) => { blobs.delete(m.token); return {}; },
  };

  chrome.runtime.onMessage.addListener((m, sender, reply) => {
    const h = m?.gptExport && handlers[m.type];
    if (!h) return false;
    h(m).then((r) => reply({ ok: true, ...r }), (e) => reply({ ok: false, error: String(e?.message || e) }));
    return true; // async reply
  });
})();
