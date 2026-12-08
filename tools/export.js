// Spike exporter: saved /backend-api/conversation payloads → two outputs per chat:
//   chat.html  for people: looks and behaves like the ChatGPT page, interactive UI works offline
//   chat.md    for agents: Markdown with relative file paths and the UI elements' source code
// Usage: node tools/export.js <outDir> <raw.json>...
//   raw.json: { "<conversationId>": { "status": 200, "body": <payload> } }
// File downloads happen in the extension; here files/ paths are planned and listed in manifest.json.
const fs = require('fs');
const path = require('path');
const { sourceToAgentMarkdown, splitSource } = require('./source-md');
const { buildTree, uiItems, hasHandlers, findSvgs, svgString } = require('./dil-node');

const root = path.resolve(__dirname, '..');
const asset = (f) => fs.readFileSync(path.join(root, 'renderer', f), 'utf8');
const INLINE_OUTPUT_LIMIT = 4000; // longer tool inputs/outputs go to tool-outputs/
const INLINE_UI_LIMIT = 1500; // UI code up to this size is also inlined in chat.md
const INLINE_WRITING_LIMIT = 3000; // longer writing blocks go to writing/

function standaloneHtml(title, block) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${title.replace(/</g, '&lt;')}</title><style>${asset('viewer.css')}</style></head>
<body><main><div class="msg-body" id="root"></div></main>
<script>${asset('runtime.js')}</script>
<script>window.mountDilBlock(document.getElementById('root'), ${safeJson(block)});</script>
</body></html>`;
}

const slug = (s) => (s || 'untitled').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60);
const iso = (t) => (t ? new Date(t * 1000).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : '');
const safeJson = (o) => JSON.stringify(o).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const safeName = (s) => s.replace(/[\\/:*?"<>|]+/g, '_').replace(/^\.+/, '_').slice(0, 120);
const fence = (lang, text) => { const n = Math.max(2, ...((text.match(/`+/g) || []).map((r) => r.length))) + 1; return `${'`'.repeat(n)}${lang}\n${text}\n${'`'.repeat(n)}`; };

function activePath(body) {
  const ids = [];
  for (let id = body.current_node; id; id = body.mapping[id]?.parent) ids.push(id);
  return ids.reverse().map((id) => body.mapping[id]?.message).filter(Boolean);
}

function widgetsFor(m) {
  const refs = m.metadata?.content_references || [];
  const cdw = refs.filter((r) => r.type === 'client_defined_widget');
  const out = {};
  for (const [inv, w] of Object.entries(m.metadata?.model_dil_v2?.clientDefinedWidgets || {})) {
    const r = refs[w.refIndex]?.type === 'client_defined_widget' ? refs[w.refIndex] : cdw[w.refIndex];
    if (r) out[inv] = { category: r.category, data: r.data };
  }
  return out;
}

const textOf = (m) => {
  const c = m.content;
  if (c.parts) return c.parts.filter((p) => typeof p === 'string').join('\n');
  return c.text ?? c.result ?? '';
};

function toolName(m) {
  const sdk = m.metadata?.chatgpt_sdk;
  if (sdk?.resource_name) return sdk.resource_name.replace(/_/, ' · ');
  return m.recipient;
}

function exportConversation(outDir, id, body) {
  const dir = path.join(outDir, `${slug(body.title)}_${id.slice(0, 8)}`);
  for (const d of ['tool-outputs', 'ui', 'writing']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  const stats = { ui: 0, uiInteractive: 0, uiHtml: 0, svg: 0, writing: 0, writingFiles: 0, unmatched: 0 };
  let answerNo = 0;
  fs.writeFileSync(path.join(dir, 'conversation.json'), JSON.stringify(body));

  const files = new Map(); // file id → planned file record
  const usedNames = new Set();
  const planFile = (fileId, name, extra) => {
    if (files.has(fileId)) return files.get(fileId);
    let n = safeName(name || fileId);
    if (usedNames.has(n)) n = `${fileId.slice(-8)}_${n}`;
    usedNames.add(n);
    const rec = { id: fileId, name, path: `files/${n}`, status: 'pending_download', ...extra };
    files.set(fileId, rec);
    return rec;
  };
  const generated = new Map();
  const planGenerated = (sandboxPath, messageId) => {
    if (!generated.has(sandboxPath)) generated.set(sandboxPath, { sandbox_path: sandboxPath, message_id: messageId, path: `files/generated/${safeName(path.posix.basename(sandboxPath))}`, status: 'pending_download' });
    return generated.get(sandboxPath).path;
  };
  const rewriteSandbox = (text, mid) => text.replace(/sandbox:(\/mnt\/data\/[^)\s"'\]]+)/g, (_, p) => planGenerated(decodeURI(p), mid));

  const chat = { title: body.title, url: `https://chatgpt.com/c/${id}`, created: iso(body.create_time), exported: new Date().toISOString().slice(0, 10), turns: [] };
  const md = [`# ${body.title}`, '', `Source: https://chatgpt.com/c/${id}`, `Created: ${iso(body.create_time)} · Updated: ${iso(body.update_time)}`, '',
    'Files referenced below are relative to this folder. Interactive UI elements are given as their ChatGPT source code in `chatgpt-ui` blocks; open chat.html to use them.', ''];
  let turn = null, work = null, toolNo = 0, pendingTool = null;
  const ensureAssistant = () => { if (!turn || turn.role !== 'assistant') { turn = { role: 'assistant', parts: [] }; chat.turns.push(turn); md.push('## ChatGPT', ''); } return turn; };
  const ensureWork = () => { ensureAssistant(); if (!work) { work = { kind: 'work', items: [] }; turn.parts.push(work); } return work; };

  for (const m of activePath(body)) {
    const role = m.author.role;
    const ct = m.content.content_type;
    if (role === 'system' || m.metadata?.is_visually_hidden_from_conversation) continue;

    if (role === 'user') {
      work = null;
      const attachments = (m.metadata?.attachments || []).map((a) => {
        const f = planFile(a.id, a.name, { mime_type: a.mime_type, size: a.size, message_id: m.id, kind: 'upload' });
        return { name: a.name, path: f.path, size: a.size, mime: a.mime_type, isImage: /^image\//.test(a.mime_type || ''), bigPaste: !!a.is_big_paste };
      });
      // Images pasted inline without an attachments entry
      for (const p of m.content.parts || []) {
        if (p?.content_type !== 'image_asset_pointer') continue;
        const fid = p.asset_pointer.replace(/^\w+:\/\//, '');
        if (!attachments.some((a) => a.path === files.get(fid)?.path)) {
          const f = planFile(fid, `${fid}.png`, { size: p.size_bytes, message_id: m.id, kind: 'image' });
          attachments.push({ name: f.name, path: f.path, size: p.size_bytes, isImage: true });
        }
      }
      const text = textOf(m);
      turn = { role: 'user', time: iso(m.create_time), text, attachments };
      chat.turns.push(turn);
      md.push(`## You · ${iso(m.create_time)}`, '');
      if (text) md.push(text, '');
      for (const a of attachments) md.push(a.isImage ? `![${a.name}](${encodeURI(a.path)})` : `- Attached file: [${a.name}](${encodeURI(a.path)})${a.bigPaste ? ' — long text you pasted, saved as a file' : ''}${a.size ? ` (${a.size} bytes)` : ''}`);
      if (attachments.length) md.push('');
      continue;
    }

    if (role === 'assistant' && ct === 'reasoning_recap') { ensureWork().items.push({ kind: 'recap', text: m.content.content }); continue; }
    if (role === 'assistant' && ct === 'thoughts') {
      for (const t of m.content.thoughts || []) ensureWork().items.push({ kind: 'thought', title: t.summary, text: t.content });
      const summaries = (m.content.thoughts || []).map((t) => t.summary).filter(Boolean);
      if (summaries.length) md.push(...summaries.map((s) => `> _Thinking: ${s}_`), '');
      continue;
    }

    if (role === 'assistant' && m.recipient !== 'all') {
      // Tool call (python, container.exec, app/MCP tool, …)
      toolNo++;
      pendingTool = { kind: 'tool', name: toolName(m), input: textOf(m), n: toolNo };
      ensureWork().items.push(pendingTool);
      md.push(`### Tool call ${toolNo}: ${pendingTool.name}`, '');
      if (pendingTool.input.length > INLINE_OUTPUT_LIMIT) {
        const p = `tool-outputs/${String(toolNo).padStart(3, '0')}-${safeName(pendingTool.name)}.input.txt`;
        fs.writeFileSync(path.join(dir, p), pendingTool.input);
        md.push(`Input (${pendingTool.input.length} chars): [${p}](${encodeURI(p)})`, '');
      } else md.push(fence(m.content.language && m.content.language !== 'unknown' ? m.content.language : '', pendingTool.input), '');
      continue;
    }

    if (role === 'tool') {
      const out = m.metadata?.chatgpt_sdk?.tool_response_metadata?.call_tool_result
        ? JSON.stringify(m.metadata.chatgpt_sdk.tool_response_metadata.call_tool_result, null, 2)
        : textOf(m);
      const target = pendingTool && !pendingTool.output ? pendingTool : (ensureWork(), work.items.push({ kind: 'tool', name: m.author.name || 'tool', n: ++toolNo }), work.items[work.items.length - 1]);
      if (!out) continue;
      if (out.length > INLINE_OUTPUT_LIMIT) {
        const p = `tool-outputs/${String(target.n).padStart(3, '0')}-${safeName(target.name)}.txt`;
        fs.writeFileSync(path.join(dir, p), out);
        target.output = out.slice(0, 1500) + '\n…';
        target.outputPath = p;
        md.push(`Output (${out.length} chars): [${p}](${encodeURI(p)})`, '');
      } else {
        target.output = out;
        md.push('Output:', '', fence('', out), '');
      }
      for (const a of m.metadata?.attachments || []) md.push(`- Tool file: [${a.name}](${encodeURI(planFile(a.id, path.posix.basename(a.name), { mime_type: a.mime_type, size: a.size, message_id: m.id, kind: 'tool' }).path)})`);
      continue;
    }

    if (role === 'assistant' && ct === 'text') {
      const text = rewriteSandbox(textOf(m), m.id);
      if (!text.trim()) continue;
      ensureAssistant();
      work = null;
      const dil = m.metadata?.model_dil_v2;
      if (!dil?.code) { turn.parts.push({ kind: 'answer', markdown: text }); md.push(text, ''); continue; }

      const nnn = String(++answerNo).padStart(3, '0');
      const block = { code: dil.code, constants: dil.constants, appData: dil.appData, widgets: widgetsFor(m) };
      turn.parts.push({ kind: 'answer', dil: block, markdown: dil.fallbackMarkdown });

      // Pair source UI segments with rendered top-level items (same order) for per-element files.
      let items = [];
      try { items = uiItems(buildTree(dil)); } catch { items = []; }
      const segCount = splitSource(text).filter((s) => s.kind === 'ui').length;
      const paired = items.length === segCount;
      if (!paired && segCount) stats.unmatched++;

      md.push(sourceToAgentMarkdown(text, {
        onUi: (seg, k) => {
          const base = `ui/${nnn}-${k}`;
          const code = seg.text.trim();
          fs.writeFileSync(path.join(dir, `${base}.chatgpt-ui.txt`), code);
          stats.ui++;
          const item = paired ? items[k - 1] : null;
          const interactive = item ? hasHandlers(item.node) : /on(Click|Change|Submit)=|DIL\.useState/.test(code);
          if (interactive) stats.uiInteractive++;
          const links = [`code: [${base}.chatgpt-ui.txt](${base}.chatgpt-ui.txt)`];
          const extra = [];
          if (item) {
            fs.writeFileSync(path.join(dir, `${base}.html`), standaloneHtml(`${body.title} · UI ${nnn}-${k}`, { ...block, only: item.index }));
            stats.uiHtml++;
            links.push(`open: [${base}.html](${base}.html)`);
            findSvgs(item.node).forEach((svg, i, all) => {
              const f = all.length === 1 ? `${base}.svg` : `${base}-${i + 1}.svg`;
              fs.writeFileSync(path.join(dir, f), svgString(svg));
              stats.svg++;
              extra.push(`![diagram ${nnn}-${k}${all.length > 1 ? '.' + (i + 1) : ''}](${f})`);
            });
          }
          const head = `**UI element ${nnn}-${k}** (${item?.node.tag || 'markup'}${interactive ? ', interactive' : ''}) — ${links.join(' · ')}`;
          return [head, ...extra, code.length <= INLINE_UI_LIMIT ? fence('chatgpt-ui', code) : ''].filter(Boolean).join('\n\n');
        },
        onWriting: (seg, k) => {
          stats.writing++;
          if (seg.text.length <= INLINE_WRITING_LIMIT) return `Writing block:\n\n${fence('text', seg.text)}`;
          const f = `writing/${nnn}-${k}.md`;
          fs.writeFileSync(path.join(dir, f), seg.text);
          stats.writingFiles++;
          const first = seg.text.split('\n').find((l) => l.trim()) || '';
          return `Writing block (${seg.text.length} chars): [${f}](${f}) — starts with: ${first.slice(0, 120)}`;
        },
      }), '');
      continue;
    }
  }

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${chat.title.replace(/</g, '&lt;')}</title><style>${asset('viewer.css')}</style></head>
<body><main class="chat" id="root"></main>
<script>${asset('markdown.js')}</script>
<script>${asset('runtime.js')}</script>
<script>${asset('chat.js')}</script>
<script>window.CHAT = ${safeJson(chat)};</script>
<script>window.renderChat(window.CHAT, document.getElementById('root'));</script>
</body></html>`;
  fs.writeFileSync(path.join(dir, 'chat.html'), html);
  fs.writeFileSync(path.join(dir, 'chat.md'), md.join('\n'));
  const manifest = { conversation_id: id, title: body.title, files: [...files.values()], generated_files: [...generated.values()], tool_outputs: toolNo };
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return { dir: path.basename(dir), turns: chat.turns.length, files: files.size, generated: generated.size, tools: toolNo, ...stats, htmlKB: Math.round(html.length / 1024), mdKB: Math.round(md.join('\n').length / 1024) };
}

const [outDir, ...inputs] = process.argv.slice(2);
for (const f of inputs) for (const [id, { body }] of Object.entries(JSON.parse(fs.readFileSync(f, 'utf8')))) console.log(exportConversation(outDir, id, body));
