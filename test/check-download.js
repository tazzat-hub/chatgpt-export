const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Generated (sandbox) files: ChatGPT answers the lookup only to requests that name the web frontend
// like its own page does (header x-openai-web-frontend); the file is then served by ChatGPT itself
// (executor, needs the same headers) or from signed storage (no custom headers: cross-origin).
async function main() {
  const origin = 'https://chatgpt.com';
  const conversation = '/backend-api/conversation/demo';
  const sandboxPath = '/workspace/scratch/example/report.json';
  const executor = `${conversation}/executor/file`;
  const signed = 'https://files.oaiusercontent.com/report.json';
  const files = new Map([
    ['first', { url: executor, bytes: 'first report' }],
    ['second', { url: signed, bytes: 'second report' }],
    ['legacy', { url: signed, bytes: 'older kind of file', noFrontend: true }], // lookup works only without the header
    ['expired', { url: executor, expired: true }], // lookup answers, the file is gone
  ]);
  let active;
  let listener;
  const seen = [];
  const refuse = () => Response.json({ detail: 'File not available' }, { status: 404 });
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8'), {
    URL, location: { origin }, Uint8Array, btoa,
    chrome: { runtime: { onMessage: { addListener: (fn) => { listener = fn; } }, onConnect: { addListener() {} } } },
    fetch: async (target, options) => {
      const url = new URL(target, origin);
      if (url.pathname === '/api/auth/session') return Response.json({ accessToken: 'mock-session' });
      const auth = options.headers?.Authorization;
      const frontend = options.headers?.['x-openai-web-frontend'];
      if (url.pathname === `${conversation}/interpreter/download`) {
        assert.equal(auth, 'Bearer mock-session');
        assert.equal(url.searchParams.get('download_intent'), 'false');
        assert.equal(url.searchParams.get('message_id'), active);
        assert.equal(url.searchParams.get('sandbox_path'), sandboxPath);
        seen.push(`lookup:${frontend || '-'}`);
        const file = files.get(active);
        if (!file) return refuse();
        if (file.noFrontend ? frontend : frontend !== 'codex_webview') return refuse();
        return Response.json({ download_url: file.url });
      }
      const file = files.get(active);
      assert.equal(url.href, new URL(file.url, origin).href);
      seen.push(`file:${frontend || '-'}`);
      if (file.expired) return refuse();
      if (file.url === executor) { assert.equal(auth, 'Bearer mock-session'); assert.equal(frontend, 'codex_webview'); }
      else assert.equal(options.headers, undefined); // signed storage: no custom headers (they would force a CORS preflight)
      return new Response(file.bytes);
    },
  });

  const send = (data) => new Promise((resolve) => listener({ gptExport: true, ...data }, {}, resolve));
  const download = (messageId) => { active = messageId; return send({ type: 'download', conversationId: 'demo', item: { kind: 'sandbox', messageId, sandboxPath } }); };
  for (const [messageId, { bytes, expired }] of files) {
    if (expired) continue;
    const reply = await download(messageId);
    assert.ok(reply.ok, reply.error);
    const chunk = await send({ type: 'chunk', token: reply.token, start: 0, end: reply.size });
    assert.equal(Buffer.from(chunk.b64, 'base64').toString(), bytes);
  }
  console.log('ok   generated downloads send the frontend header and follow executor and signed storage URLs');

  // The failing step and HTTP status are reported, so a manifest shows what ChatGPT refused.
  const gone = await download('expired');
  assert.deepEqual([gone.ok, gone.code, gone.status, gone.step], [false, 'gone', 404, 'file']);
  const unknown = await download('never-seen');
  assert.deepEqual([unknown.ok, unknown.code, unknown.status, unknown.step], [false, 'gone', 404, 'lookup']);
  assert.match(unknown.error, /HTTP 404/);
  console.log('ok   a refused generated file reports the step (lookup or file) and HTTP status');

  // Falls back to a request without the header only when the lookup with it says "not available".
  seen.length = 0;
  await download('legacy');
  assert.deepEqual(seen.slice(0, 2), ['lookup:codex_webview', 'lookup:-']);
  console.log('ok   a lookup refused with the header is retried without it');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
