// Content script on chatgpt.com. Only fetches (same-origin, with the user's session); it never
// runs model-generated code. The side panel asks for:
//   { type: 'ping' }                           → { ok: true }
//   { type: 'list', offset, limit }            → { ok, items: [{ id, title, create_time, update_time }], total }
//   { type: 'conversation', id }               → { ok, body }
//   { type: 'download', conversationId, item } → { ok, token, size, mime }  (file | sandbox item)
//   { type: 'chunk', token, start, end }       → { ok, b64 }
//   { type: 'release', token }                 → { ok }
// Failures reply { ok: false, error, code, status }; code is one of: logged-out, challenge, http,
// gone, network (plus step: 'lookup' | 'file' for generated files). Files are handed over in chunks so large uploads stay under the message size limit.
(() => {
  if (globalThis.__gptExportContent) return;
  globalThis.__gptExportContent = true;

  const fail = (code, message, status, step) => Object.assign(new Error(message), { code, status, step });
  const get = async (url, opts) => {
    try { return await fetch(url, { credentials: 'include', ...opts }); } catch (e) { throw fail('network', `network error (${e.message})`); }
  };
  const json = async (r) => {
    if (!/json/.test(r.headers.get('content-type') || '')) throw fail(r.status === 403 || r.status === 503 ? 'challenge' : 'http', `ChatGPT returned a web page instead of data (HTTP ${r.status})`, r.status);
    return r.json().catch(() => { throw fail('http', `unreadable response (HTTP ${r.status})`, r.status); });
  };

  let tokenPromise = null;
  const accessToken = () => (tokenPromise ||= (async () => {
    const s = await json(await get('/api/auth/session'));
    if (!s?.accessToken) throw fail('logged-out', 'not logged in to ChatGPT');
    return s.accessToken;
  })().catch((e) => { tokenPromise = null; throw e; }));

  const api = async (path, extra, step) => {
    const r = await get(path, { headers: { Authorization: `Bearer ${await accessToken()}`, ...extra } });
    if (r.status === 401) tokenPromise = null; // session expired: get a fresh token next time
    const j = await json(r);
    if (!r.ok) throw fail(r.status === 404 || r.status === 410 ? 'gone' : 'http', `${j.detail?.message || (typeof j.detail === 'string' ? j.detail : '') || j.error_code || 'request failed'} (HTTP ${r.status})`, r.status, step);
    return j;
  };

  const blobs = new Map();
  let nextToken = 1;
  const b64 = (buf) => {
    const bytes = new Uint8Array(buf); let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  };

  // ChatGPT hands out generated (sandbox) files only to requests that name the web frontend the way its
  // own page does; without this header the lookup answers 404 "File not available" (checked live, 2026-12).
  const FRONTEND = { 'x-openai-web-frontend': 'codex_webview' };

  async function download(cid, it) {
    const conversation = `/backend-api/conversation/${encodeURIComponent(cid)}`;
    const path = it.kind === 'file'
      ? `/backend-api/files/download/${encodeURIComponent(it.fileId)}?conversation_id=${encodeURIComponent(cid)}&inline=false`
      : `${conversation}/interpreter/download?download_intent=false&message_id=${encodeURIComponent(it.messageId)}&sandbox_path=${encodeURIComponent(it.sandboxPath)}`;
    // Generated files: with the frontend header first; without it as a fallback (older kinds of generated files).
    let extra = it.kind === 'sandbox' ? FRONTEND : undefined, j, first;
    for (const attempt of it.kind === 'sandbox' ? [FRONTEND, undefined] : [undefined]) {
      try { j = await api(path, attempt, 'lookup'); extra = attempt; break; } catch (e) { first ||= e; if (e.code !== 'gone') throw e; }
    }
    if (!j) throw first;
    if (!j.download_url) throw fail('gone', j.error_code || j.status || 'ChatGPT has no download for this file (deleted or expired)', undefined, 'lookup');
    const url = new URL(j.download_url, location.origin);
    // Live executor files are served by ChatGPT itself. Signed storage URLs need no bearer token.
    const executor = url.origin === location.origin && url.pathname === `${conversation}/executor/file`;
    const r = await get(url.href, executor ? { headers: { Authorization: `Bearer ${await accessToken()}`, ...extra } } : undefined);
    if (!r.ok) throw fail(r.status === 404 || r.status === 410 ? 'gone' : 'http', `download failed (HTTP ${r.status})`, r.status, 'file');
    const blob = await r.blob();
    const token = nextToken++;
    blobs.set(token, blob);
    return { token, size: blob.size, mime: blob.type };
  }

  const handlers = {
    ping: async () => ({}),
    list: async (m) => {
      const j = await api(`/backend-api/conversations?offset=${Number(m.offset) || 0}&limit=${Math.min(100, Number(m.limit) || 50)}&order=updated`);
      const items = (j.items || []).map((c) => ({ id: c.id, title: c.title || '', create_time: c.create_time, update_time: c.update_time }));
      return { items, total: typeof j.total === 'number' ? j.total : null };
    },
    conversation: async (m) => ({ body: await api(`/backend-api/conversation/${encodeURIComponent(m.id)}`) }),
    download: (m) => download(m.conversationId, m.item),
    chunk: async (m) => {
      const blob = blobs.get(m.token);
      if (!blob) throw fail('http', 'file data is gone (the ChatGPT tab was reloaded?)');
      return { b64: b64(await blob.slice(m.start, m.end).arrayBuffer()) };
    },
    release: async (m) => { blobs.delete(m.token); return {}; },
  };

  // The side panel keeps a port open while it uses this tab. When the last panel goes away (closed
  // mid-export, browser closed), drop the file data it never collected.
  let panels = 0;
  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== 'gpt-export') return;
    panels++;
    port.onDisconnect.addListener(() => { if (--panels <= 0) { panels = 0; blobs.clear(); } });
  });

  chrome.runtime.onMessage.addListener((m, sender, reply) => {
    const h = m?.gptExport && handlers[m.type];
    if (!h) return false;
    h(m).then((r) => reply({ ok: true, ...r }), (e) => reply({ ok: false, error: String(e?.message || e), code: e?.code || 'error', status: e?.status, step: e?.step }));
    return true; // async reply
  });
})();
