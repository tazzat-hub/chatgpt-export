const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

async function main() {
  const origin = 'https://chatgpt.com';
  const conversation = '/backend-api/conversation/demo';
  const sandboxPath = '/workspace/scratch/example/report.json';
  const executor = `${conversation}/executor/file`;
  const signed = 'https://files.oaiusercontent.com/report.json';
  const files = new Map([
    ['first', { url: executor, bytes: 'first report' }],
    ['second', { url: signed, bytes: 'second report' }],
  ]);
  let active;
  let listener;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8'), {
    URL, location: { origin }, Uint8Array, btoa,
    chrome: { runtime: { onMessage: { addListener: (fn) => { listener = fn; } }, onConnect: { addListener() {} } } },
    fetch: async (target, options) => {
      const url = new URL(target, origin);
      if (url.pathname === '/api/auth/session') return Response.json({ accessToken: 'mock-session' });
      const auth = options.headers?.Authorization;
      if (url.pathname === `${conversation}/interpreter/download`) {
        assert.equal(auth, 'Bearer mock-session');
        assert.equal(url.searchParams.get('download_intent'), 'false');
        assert.equal(url.searchParams.get('message_id'), active);
        assert.equal(url.searchParams.get('sandbox_path'), sandboxPath);
        const { url: downloadUrl } = files.get(active);
        return Response.json({ download_url: downloadUrl });
      }
      const file = files.get(active);
      assert.equal(url.href, new URL(file.url, origin).href);
      assert.equal(auth, active === 'first' ? 'Bearer mock-session' : undefined);
      return new Response(file.bytes);
    },
  });

  const send = (data) => new Promise((resolve) => listener({ gptExport: true, ...data }, {}, resolve));
  for (const [messageId, { bytes }] of files) {
    active = messageId;
    const reply = await send({ type: 'download', conversationId: 'demo', item: { kind: 'sandbox', messageId, sandboxPath } });
    assert.ok(reply.ok, reply.error);
    const chunk = await send({ type: 'chunk', token: reply.token, start: 0, end: reply.size });
    assert.equal(Buffer.from(chunk.b64, 'base64').toString(), bytes);
  }
  console.log('ok   generated downloads follow executor and signed storage URLs');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
