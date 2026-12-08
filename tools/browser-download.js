// Runs inside a logged-in chatgpt.com page (the extension's content script will do the same).
// Downloads the files an export planned and returns them base64-encoded.
//
// items: [{ key, kind: 'file' | 'sandbox' | 'web', fileId?, messageId?, sandboxPath?, url? }]
// returns: { [key]: { ok: true, mime, size, b64 } | { ok: false, error } }
async function downloadAll(conversationId, items) {
  const session = await (await fetch('/api/auth/session')).json();
  const auth = { Authorization: `Bearer ${session.accessToken}` };
  const toB64 = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = rej; r.readAsDataURL(blob); });
  const signed = async (apiPath) => {
    const r = await fetch(apiPath, { headers: auth });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.download_url) throw new Error(`${r.status} ${j.detail?.message || j.detail || j.error_code || j.status || 'no download_url'}`);
    return j.download_url;
  };
  const out = {};
  const one = async (it) => {
    try {
      let url;
      if (it.kind === 'file') url = await signed(`/backend-api/files/download/${encodeURIComponent(it.fileId)}?conversation_id=${conversationId}&inline=false`);
      else if (it.kind === 'sandbox') url = await signed(`/backend-api/conversation/${conversationId}/interpreter/download?message_id=${it.messageId}&sandbox_path=${encodeURIComponent(it.sandboxPath)}`);
      else url = it.url;
      const r = await fetch(url, it.kind === 'web' ? { mode: 'cors', credentials: 'omit' } : {});
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const blob = await r.blob();
      out[it.key] = { ok: true, mime: blob.type, size: blob.size, b64: await toB64(blob) };
    } catch (e) {
      out[it.key] = { ok: false, error: String(e.message || e) };
    }
  };
  for (let i = 0; i < items.length; i += 4) await Promise.all(items.slice(i, i + 4).map(one));
  return out;
}

if (typeof module !== 'undefined') module.exports = { downloadAll };
