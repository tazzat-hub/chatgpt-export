// Export core shared by the Node CLI (tools/export.js) and the extension (sandboxed page):
// a /backend-api/conversation payload → the files of one chat folder:
//   chat.html  for people: looks and behaves like the ChatGPT page, interactive UI works offline
//   chat.md    for agents: Markdown with relative file paths and the UI elements' source code
// No file system access here: everything is returned in a Map (relative path → string).
//
// env: {
//   asset(name)          → text of renderer/<name> (viewer.css, runtime.js, markdown.js, controls.js, chat.js)
//   lucide               → { has(name), body(name) } icon SVG bodies
//   lib(name)            → text of 'temml', 'hljs', 'hljs-dark.css', 'hljs-light.css'
//   downloads            → downloads.json record: key → { status, path, mime, size } | { status: 'failed', error }
//   readText(path)       → text of a downloaded file (small data files only), or null
//   run(code, globals)   → runs model code (optional; default: Function)
// }
const { sourceToAgentMarkdown, splitSource, moduleDeclarations } = require('./source-md');
const { treeText, buildTree, uiItems, pairItems, withModules, resolvedNames, hasHandlers, findSvgs, svgString } = require('./dil-tree');
const { makeResolver, resolvedCalls } = require('./resolve');
const { guardLoops } = require('./guard');

// Relative path for a Markdown link: URL-encoded, parentheses too (file names like "image(1).png").
const mdPath = (p) => encodeURI(p).replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29'));
const basename = (p) => p.split('/').pop();
const INLINE_OUTPUT_LIMIT = 4000; // longer tool inputs/outputs go to tool-outputs/
const INLINE_UI_LIMIT = 1500; // UI code up to this size is also inlined in chat.md
const INLINE_WRITING_LIMIT = 3000; // longer writing blocks go to writing/
const DATA_EMBED_LIMIT = 512 * 1024; // python tables/charts up to this size are embedded in chat.html

const slug = (s) => (s || 'untitled').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60);
const iso = (t) => (t ? new Date(t * 1000).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : '');
const safeJson = (o) => JSON.stringify(o).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const safeName = (s) => s.replace(/[\\/:*?"<>|]+/g, '_').replace(/^\.+/, '_').slice(0, 120);
const fence = (lang, text) => { const n = Math.max(2, ...((text.match(/`+/g) || []).map((r) => r.length))) + 1; return `${'`'.repeat(n)}${lang}\n${text}\n${'`'.repeat(n)}`; };
const folderName = (id, body) => `${slug(body.title)}_${id.slice(0, 8)}`;

// Libraries included only when a chat needs them: Lucide icons (only the ones used), Temml (LaTeX →
// MathML), highlight.js and Mermaid. Both viewers use the same library sources.
function libsFor(env, blocks, markdownTexts) {
  const icons = {};
  for (const b of blocks) {
    const strings = [...JSON.stringify(b.constants || {}).matchAll(/"([a-z0-9-]+)"/g), ...b.code.matchAll(/"([a-z0-9-]+)"/g)].map((m) => m[1]);
    for (const s of strings) if (env.lucide.has(s) && !icons[s]) icons[s] = env.lucide.body(s);
  }
  const hasMath = blocks.some((b) => /__dil\.jsx\("math",\{"(?!key":"cdw:)/.test(b.code)) /* not the widget-fallback branch */ || markdownTexts.some((t) => /\$\$|\\\(|\\\[|(^|[^\\$\w])\$[^\s$\d][^$\n]*\$(?![\w$])/m.test(t));
  const scripts = [];
  if (Object.keys(icons).length) scripts.push(['ui-icons.js', `window.DIL_ICONS=${safeJson(icons)};`]);
  if (hasMath) scripts.push(['temml.min.js', env.lib('temml')]);
  const hasCode = blocks.some((b) => Object.values(b.widgets || {}).some((w) => w.category === 'code_block')) || markdownTexts.some((t) => /^\s*```/m.test(t));
  let css = '';
  if (hasCode) {
    // dark colours by default, light colours scoped to the light theme (explicit or from the system)
    const scope = (css, pre) => css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/([^{}]+)\{/g, (m, sel) => `${sel.split(',').map((x) => `${pre} ${x.trim()}`).join(',')}{`);
    const light = env.lib('hljs-light.css');
    css = `${env.lib('hljs-dark.css')} ${scope(light, 'html[data-theme=light]')} @media (prefers-color-scheme: light){${scope(light, 'html:not([data-theme])')}} .hljs{background:transparent!important;padding:0}`;
    scripts.push(['highlight.min.js', env.lib('hljs')]);
  }
  // Mermaid is large (~6 MB): shipped once as assets/mermaid.min.js next to chat.html, not inlined.
  const mermaid = blocks.some((b) => Object.values(b.widgets || {}).some((w) => w.category === 'code_block' && /^mermaid$/i.test(w.data?.language || ''))) || markdownTexts.some((t) => /^\s*(`{3,}|~{3,})\s*mermaid\b/mi.test(t));
  return { css, scripts, mermaid };
}

const scriptTag = (src) => `<script src="${src}"></script>`;

function standaloneHtml(title, block, scripts) {
  // asset paths are relative to the chat folder; this file lives in ui/
  const assets = Object.fromEntries(Object.entries(block.assets || {}).map(([u, p]) => [u, `../${p}`]));
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${title.replace(/</g, '&lt;')}</title><link rel="stylesheet" href="../assets/ui-viewer.css"></head>
<body><main><div class="msg-body" id="root"></div></main>
${scripts}
<script>window.mountDilBlock(document.getElementById('root'), ${safeJson({ ...block, assets })});</script>
</body></html>`;
}

// An app block (HTML/JS app GPT wrote) as its own page, with the same globals ChatGPT provides.
function appHtml(data) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${String(data?.title || 'App').replace(/</g, '&lt;')}</title>
<script>globalThis.__bindings={};globalThis.__effect=function(f){try{f()}catch(e){console.error(e)}};</script>
</head><body>
${data?.content || ''}
</body></html>`;
}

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

const TOOL_LABELS = { 'web.run': 'Web search', web: 'Web search', browser: 'Browser', python: 'Python', 'container.exec': 'Shell' };
function toolName(m) {
  const sdk = m.metadata?.chatgpt_sdk;
  if (sdk?.resource_name) return sdk.resource_name.replace(/_/, ' · ');
  return TOOL_LABELS[m.recipient] || m.recipient;
}

// Search results attached to a web tool result: one line per page.
function searchResultsText(m) {
  const groups = m.metadata?.search_result_groups || [];
  const lines = groups.flatMap((g) => (g.entries || []).map((e) => `- ${(e.title || g.domain || '').replace(/\s+/g, ' ').trim()} — ${e.url}`));
  return lines.length ? `${lines.length} results:\n${lines.join('\n')}` : '';
}

// Items of a manifest still to download: [{ key, kind: 'file'|'sandbox'|'web', … }]
function pendingDownloads(manifest) {
  const todo = (x) => x.status !== 'downloaded';
  return [
    ...manifest.files.filter(todo).map((f) => ({ key: f.id, kind: 'file', fileId: /#(file_[\w-]+)#/.exec(f.id)?.[1] || f.id, path: f.path, name: f.name })),
    ...manifest.generated_files.filter(todo).map((g) => ({ key: `sandbox:${g.message_id}:${g.sandbox_path}`, kind: 'sandbox', messageId: g.message_id, sandboxPath: g.sandbox_path, path: g.path })),
    ...(manifest.web_images || []).filter(todo).map((w) => ({ key: w.url, kind: 'web', url: w.url, path: w.path })),
  ];
}

// Web images get their real extension from the response type.
const IMAGE_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif', 'image/svg+xml': 'svg' };
const downloadedPath = (item, mime) => (item.kind === 'web' && IMAGE_EXT[mime] ? item.path.replace(/\.[a-z]+$/, '.' + IMAGE_EXT[mime]) : item.path);

function exportConversation(id, body, env) {
  const out = new Map(); // relative path → content
  const write = (p, content) => out.set(p, content);
  const dl = env.downloads || {};
  const readText = env.readText || (() => null);
  const stats = { ui: 0, uiInteractive: 0, uiHtml: 0, svg: 0, apps: 0, images: 0, writing: 0, writingFiles: 0, hidden: 0, unmatched: 0, repairedModules: 0, buildErrors: [] };
  const dilBlocks = []; // every DIL block, for choosing embedded libraries
  const deferred = []; // standalone files written once libraries are known
  let answerNo = 0;
  write('conversation.json', JSON.stringify(body));

  const applyDl = (rec, key) => { const d = dl[key]; if (d?.status === 'downloaded') Object.assign(rec, { status: 'downloaded', path: d.path, mime_type: rec.mime_type || d.mime, size: rec.size ?? d.size }); else if (d?.status === 'failed') Object.assign(rec, { status: 'failed', error: d.error }); return rec; };
  const files = new Map(); // file id → planned file record
  const usedNames = new Set();
  const planFile = (fileId, name, extra) => {
    if (files.has(fileId)) return files.get(fileId);
    let n = safeName(name || fileId);
    if (usedNames.has(n)) n = `${fileId.slice(-8)}_${n}`;
    usedNames.add(n);
    const rec = applyDl({ id: fileId, name, path: `files/${n}`, status: 'pending_download', ...extra }, fileId);
    files.set(fileId, rec);
    return rec;
  };
  const generated = new Map();
  const generatedNames = new Set();
  const planGenerated = (sandboxPath, messageId) => {
    const key = `sandbox:${messageId}:${sandboxPath}`;
    if (generated.has(key)) return generated.get(key).path;
    const name = safeName(basename(sandboxPath));
    let filename = name;
    for (let i = 2; generatedNames.has(filename.toLowerCase()); i++) filename = `${i}-${name}`;
    generatedNames.add(filename.toLowerCase());
    const record = applyDl({ sandbox_path: sandboxPath, message_id: messageId, path: `files/generated/${filename}`, status: 'pending_download' }, key);
    generated.set(key, record);
    return record.path;
  };
  // Images ChatGPT found on the web (AsyncImage): content_url → files/web/<answer>-<n>.jpg
  const webImages = new Map();
  const planWebImage = (url, info) => {
    if (!webImages.has(url)) webImages.set(url, applyDl({ url, path: `files/web/${info.answer}-${[...webImages.values()].filter((w) => w.answer === info.answer).length + 1}.jpg`, status: 'pending_download', ...info }, url));
    return webImages.get(url).path;
  };
  // Image parts (sediment://file_… pointers) in tool messages: generated images, python charts, page renders
  const imageParts = (m) => [
    ...(m.content.parts || []).filter((p) => p?.content_type === 'image_asset_pointer').map((p) => ({ pointer: p.asset_pointer, width: p.width, height: p.height, size: p.size_bytes, mime: p.mime_type })),
    ...(m.metadata?.aggregate_result?.messages || []).filter((x) => x.message_type === 'image' && x.image_url).map((x) => ({ pointer: x.image_url, width: x.width, height: x.height })),
  ];
  const pointerId = (ptr) => { const f = /(file[_-][\w-]+)/.exec(ptr); return f && !ptr.includes('#') ? f[1] : ptr.replace(/^\w+:\/\//, ''); };
  // ChatGPT has used both /mnt/data and /workspace/scratch for interpreter files.
  const rewriteSandbox = (text, mid) => text.replace(/sandbox:(\/(?:mnt\/data|workspace\/scratch)\/[^)\s"'\]]+)/g, (_, p) => planGenerated(decodeURI(p), mid));

  const chat = { title: body.title, url: `https://chatgpt.com/c/${id}`, created: iso(body.create_time), exported: new Date().toISOString().slice(0, 10), turns: [] };
  let md = [`# ${body.title}`, '', `Source: https://chatgpt.com/c/${id}`, `Created: ${iso(body.create_time)} · Updated: ${iso(body.update_time)}`, '',
    'Files referenced below are relative to this folder. Interactive UI elements are given as their ChatGPT source code in `chatgpt-ui` blocks; open chat.html to use them.', ''];
  let turn = null, work = null, toolNo = 0, pendingTool = null, lastAnswerText = '', turnsOut = chat.turns, curMsg = null;
  const ensureAssistant = () => { if (!turn || turn.role !== 'assistant') { turn = { role: 'assistant', id: curMsg?.id, parts: [] }; turnsOut.push(turn); md.push('## ChatGPT', ''); } return turn; };
  const ensureWork = () => { ensureAssistant(); if (!work) { work = { kind: 'work', items: [] }; turn.parts.push(work); } return work; };

  // Forks on the active path: a message with several children (edited prompt, regenerated answer).
  const pathIds = []; for (let x = body.current_node; x; x = body.mapping[x]?.parent) pathIds.unshift(x);
  const forkNote = new Map(); // active child id → note for chat.md
  pathIds.forEach((x, i) => { const kids = body.mapping[x].children; if (kids.length > 1 && pathIds[i + 1]) forkNote.set(pathIds[i + 1], { n: kids.length, k: kids.indexOf(pathIds[i + 1]) + 1 }); });

  const walk = (messages) => { for (const m of messages) {
    curMsg = m;
    if (forkNote.has(m.id) && turnsOut === chat.turns) { const fk = forkNote.get(m.id); md.push(`> _Branch point: this is version ${fk.k} of ${fk.n} (you edited the message or regenerated the answer). The other versions are under “Other versions” at the end._`, ''); }
    const role = m.author.role;
    const ct = m.content.content_type;
    if (role === 'system') continue;
    if (m.metadata?.is_visually_hidden_from_conversation) {
      // Hidden assistant text (e.g. a sources footnote with extra tables) is still context: keep it, marked.
      const t = role === 'assistant' && ct === 'text' && m.recipient === 'all' ? textOf(m).trim() : '';
      if (t && !lastAnswerText.includes(t.slice(0, 200))) {
        ensureAssistant();
        stats.hidden++;
        turn.parts.push({ kind: 'hidden', markdown: rewriteSandbox(t, m.id), label: m.metadata?.content_references?.some((r) => r.type === 'sources_footnote') ? 'Sources note' : 'Hidden part' });
        md.push('> _ChatGPT did not show the following part of the answer in the chat (hidden message):_', '', rewriteSandbox(t, m.id), '');
      }
      continue;
    }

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
      turn = { role: 'user', id: m.id, time: iso(m.create_time), text, attachments };
      turnsOut.push(turn);
      md.push(`## You · ${iso(m.create_time)}`, '');
      if (text) md.push(text, '');
      for (const a of attachments) md.push(a.isImage ? `![${a.name}](${mdPath(a.path)})` : `- Attached file: [${a.name}](${mdPath(a.path)})${a.bigPaste ? ' — long text you pasted, saved as a file' : ''}${a.size ? ` (${a.size} bytes)` : ''}`);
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
      if (!pendingTool.input.trim()) continue;
      if (pendingTool.input.length > INLINE_OUTPUT_LIMIT) {
        const p = `tool-outputs/${String(toolNo).padStart(3, '0')}-${safeName(pendingTool.name)}.input.txt`;
        write(p, pendingTool.input);
        md.push(`Input (${pendingTool.input.length} chars): [${p}](${mdPath(p)})`, '');
      } else md.push(fence(m.content.language && m.content.language !== 'unknown' ? m.content.language : '', pendingTool.input), '');
      continue;
    }

    if (role === 'tool') {
      // Interactive dataframes / charts from python (ChatGPT renders them from a data file).
      for (const v of m.metadata?.ada_visualizations || []) {
        if (!v.file_id) continue;
        const f = planFile(v.file_id, `${slug(v.title || v.type)}.${v.type === 'table' ? 'csv' : 'json'}`, { message_id: m.id, kind: `python_${v.type}`, title: v.title, chart_type: v.chart_type });
        ensureAssistant();
        const data = f.status === 'downloaded' && (f.size ?? 0) < DATA_EMBED_LIMIT ? readText(f.path) : null;
        turn.parts.push({ kind: 'dataviz', vizType: v.type, title: v.title, path: f.path, data });
        md.push(`**${v.type === 'table' ? 'Interactive table' : 'Interactive chart'}: ${v.title || ''}** — data: [${f.path}](${mdPath(f.path)})`, '');
      }
      const imgs = imageParts(m);
      if (imgs.length) {
        // Image generation and python charts show in the answer itself; other tool images (e.g. PDF
        // page renders from reading a file) stay in the work log.
        const visible = m.metadata?.image_gen_title != null || m.content.content_type === 'execution_output' || imgs.some((i) => /^sediment:\/\/file_/.test(i.pointer) && m.author.name !== 'api_tool');
        const title = m.metadata?.image_gen_title || (m.content.content_type === 'execution_output' ? 'Chart from Python' : 'Tool image');
        imgs.forEach((im, i) => {
          // A page render of an uploaded document (pointer "…#file_x#p_0…"): point to the document itself.
          const docId = /#(file[_-][\w-]+)#/.exec(im.pointer)?.[1];
          if (docId && files.has(docId)) {
            const doc = files.get(docId); const page = /#p_(\d+)/.exec(im.pointer)?.[1];
            const target = ensureWork().items.at(-1)?.kind === 'tool' ? work.items.at(-1) : null;
            if (target) target.output = `${target.output ? target.output + '\n' : ''}Viewed page ${Number(page ?? 0) + 1} of ${doc.name}`;
            md.push(`Tool viewed page ${Number(page ?? 0) + 1} of [${doc.name}](${mdPath(doc.path)})`, '');
            return;
          }
          const fid = pointerId(im.pointer);
          const ext = /png/.test(im.mime || '') ? 'png' : /\.jpe?g$/.test(im.pointer) ? 'jpg' : 'png';
          const f = planFile(fid, `${slug(title)}${imgs.length > 1 ? '-' + (i + 1) : ''}.${ext}`, { size: im.size, width: im.width, height: im.height, message_id: m.id, kind: visible ? 'generated_image' : 'tool_image', asset_pointer: im.pointer });
          stats.images++;
          if (visible) {
            ensureAssistant();
            turn.parts.push({ kind: 'image', path: f.path, alt: title, width: im.width, height: im.height });
            md.push(`![${title}](${mdPath(f.path)})`, '');
          } else {
            const target = ensureWork().items.at(-1)?.kind === 'tool' ? work.items.at(-1) : null;
            if (target) (target.images ||= []).push(f.path);
            md.push(`Tool image: [${basename(f.path)}](${mdPath(f.path)})`, '');
          }
        });
        if (m.metadata?.image_gen_title != null && !textOf(m).trim()) { pendingTool = null; continue; }
      }
      const outText = m.metadata?.chatgpt_sdk?.tool_response_metadata?.call_tool_result
        ? JSON.stringify(m.metadata.chatgpt_sdk.tool_response_metadata.call_tool_result, null, 2)
        : textOf(m) || searchResultsText(m);
      const target = pendingTool && !pendingTool.output ? pendingTool : (ensureWork(), work.items.push({ kind: 'tool', name: m.author.name || 'tool', n: ++toolNo }), work.items[work.items.length - 1]);
      if (!outText) continue;
      if (outText.length > INLINE_OUTPUT_LIMIT) {
        const p = `tool-outputs/${String(target.n).padStart(3, '0')}-${safeName(target.name)}.txt`;
        write(p, outText);
        target.output = outText.slice(0, 1500) + '\n…';
        target.outputPath = p;
        md.push(`Output (${outText.length} chars): [${p}](${mdPath(p)})`, '');
      } else {
        target.output = outText;
        md.push('Output:', '', fence('', outText), '');
      }
      for (const a of m.metadata?.attachments || []) md.push(`- Tool file: [${a.name}](${mdPath(planFile(a.id, basename(a.name), { mime_type: a.mime_type, size: a.size, message_id: m.id, kind: 'tool' }).path)})`);
      continue;
    }

    if (role === 'assistant' && ct === 'text') {
      const text = rewriteSandbox(textOf(m), m.id);
      if (!text.trim()) continue;
      lastAnswerText = text;
      ensureAssistant();
      work = null;
      const restored = m.metadata?.model_dil_v2 && withModules(m.metadata.model_dil_v2, moduleDeclarations(text));
      // loops in model code get a time limit (core/guard.js), here and in chat.html
      const dil = restored?.code ? { ...restored, code: guardLoops(restored.code) } : restored;
      if (!dil?.code) { turn.parts.push({ kind: 'answer', markdown: text }); md.push(text, ''); continue; }

      const nnn = String(++answerNo).padStart(3, '0');
      const widgets = widgetsFor(m);
      const block = { code: dil.code, constants: dil.constants, appData: dil.appData, widgets, components: resolvedNames(dil), assets: {} };
      dilBlocks.push(block);
      for (const c of resolvedCalls(dil)) if (c.name === 'FileCite' && files.has(c.state?.file_id)) (block.fileLinks ||= {})[c.state.file_id] = files.get(c.state.file_id).path;
      turn.parts.push({ kind: 'answer', dil: block, markdown: dil.fallbackMarkdown });
      if (dil.modulesRepaired) stats.repairedModules += dil.modulesRepaired;

      // Pair source UI segments with rendered items for per-element files.
      let items = [];
      try { items = uiItems(buildTree(dil, env.run ? { run: env.run } : {})); } catch (e) { stats.buildErrors.push(`answer ${nnn} (message ${m.id}): ${e.message}`); }
      const pairs = pairItems(splitSource(text).filter((s) => s.kind === 'ui'), items);
      stats.unmatched += pairs.filter((p) => !p).length;

      // Server components → Markdown with real URLs; web images planned as local files.
      const resolver = makeResolver(dil, {
        planWebImage: (url, info) => { const p = planWebImage(url, { ...info, message_id: m.id, answer: nnn }); block.assets[url] = p; return p; },
        fileById: (fid) => files.get(fid)?.path,
        widgets: Object.values(widgets),
        writeJson: (name, data) => { const f = `ui/${nnn}-${safeName(name)}.json`; write(f, JSON.stringify(data, null, 2)); return f; },
      });
      // GPT-written HTML apps (app blocks), in widget order: one standalone file each.
      const apps = Object.entries(widgets).filter(([, w]) => w.category === 'app_block');
      apps.forEach(([, w], i) => {
        const f = `ui/${nnn}-app-${i + 1}.html`;
        write(f, appHtml(w.data));
        w.file = f; stats.apps++;
      });
      let appNo = 0;
      const appLine = (w) => `**App ${w.file.replace(/^ui\/|\.html$/g, '')}** (HTML/JS app GPT wrote${w.data?.title ? `: “${w.data.title}”` : ''}) — open/code: [${w.file}](${w.file})`;

      md.push(sourceToAgentMarkdown(text, {
        onMd: (t) => resolver.markdown(t),
        onApp: (seg) => {
          const w = apps[appNo++]?.[1];
          return w ? appLine(w) : fence('html', seg.text.trim());
        },
        onUi: (seg, k) => {
          const base = `ui/${nnn}-${k}`;
          const code = seg.text.trim();
          write(`${base}.chatgpt-ui.txt`, code);
          stats.ui++;
          const item = pairs[k - 1];
          const interactive = item ? hasHandlers(item.node) : /on(Click|Change|Submit)=|DIL\.useState/.test(code);
          if (interactive) stats.uiInteractive++;
          const links = [`code: [${base}.chatgpt-ui.txt](${base}.chatgpt-ui.txt)`];
          const extra = resolver.uiExtras(code);
          // app blocks nested in this element
          for (let n = (code.match(/<AppBlock\b/g) || []).length; n > 0; n--) { const w = apps[appNo++]?.[1]; if (w) extra.push(appLine(w)); }
          if (item) {
            const only = item.index;
            deferred.push((scripts) => write(`${base}.html`, standaloneHtml(`${body.title} · UI ${nnn}-${k}`, { ...block, only }, scripts)));
            stats.uiHtml++;
            links.push(`open: [${base}.html](${base}.html)`);
            findSvgs(item.node).forEach((svg, i, all) => {
              const f = all.length === 1 ? `${base}.svg` : `${base}-${i + 1}.svg`;
              write(f, svgString(svg));
              stats.svg++;
              extra.push(`![diagram ${nnn}-${k}${all.length > 1 ? '.' + (i + 1) : ''}](${f})`);
            });
          }
          const head = `**UI element ${nnn}-${k}** (${item?.node.tag || 'markup'}${interactive ? ', interactive' : ''}) — ${links.join(' · ')}`;
          const shows = item ? treeText(item.node) : '';
          const showsMd = shows ? `Shows (initial state):\n\n${shows.split('\n').map((l) => `> ${l}`).join('\n')}` : '';
          return [head, showsMd, ...extra, code.length <= INLINE_UI_LIMIT ? fence('chatgpt-ui', code) : ''].filter(Boolean).join('\n\n');
        },
        onWriting: (seg, k) => {
          stats.writing++;
          if (seg.text.length <= INLINE_WRITING_LIMIT) return `Writing block:\n\n${fence('text', seg.text)}`;
          const f = `writing/${nnn}-${k}.md`;
          write(f, seg.text);
          stats.writingFiles++;
          const first = seg.text.split('\n').find((l) => l.trim()) || '';
          return `Writing block (${seg.text.length} chars): [${f}](${f}) — starts with: ${first.slice(0, 120)}`;
        },
      }), '');
      continue;
    }
  } };
  walk(activePath(body));

  // Other versions: each non-active child of a fork, followed down its latest replies.
  chat.versions = [];
  const versionsMd = [];
  pathIds.forEach((forkId, i) => {
    const kids = body.mapping[forkId].children; const activeKid = pathIds[i + 1];
    if (kids.length < 2 || !activeKid) return;
    const versions = kids.map((kid) => {
      if (kid === activeKid) return { active: true };
      const msgs = []; for (let x = kid; x; x = body.mapping[x].children.at(-1)) { const mm = body.mapping[x]?.message; if (mm) msgs.push(mm); }
      const keep = { md, turnsOut };
      md = []; turnsOut = []; turn = null; work = null; pendingTool = null;
      walk(msgs);
      const v = { turns: turnsOut, md, time: iso(msgs[0]?.create_time) };
      md = keep.md; turnsOut = keep.turnsOut; turn = null; work = null; pendingTool = null;
      return v;
    }).filter((v) => v.active || v.turns.length);
    if (versions.length < 2) return;
    // first turn of the active branch at this fork
    const ids = pathIds.slice(i + 1);
    const at = chat.turns.findIndex((t) => ids.includes(t.id));
    if (at < 0) return;
    chat.versions.push({ at, versions: versions.map((v) => (v.active ? { active: true } : { turns: v.turns, time: v.time })) });
    versions.forEach((v, k) => {
      if (v.active) return;
      versionsMd.push(`### Version ${k + 1} of ${versions.length} at turn ${at + 1} (${v.time})`, '', ...v.md.map((l) => l.replace(/^(#{2,4}) /, '$1## ')), '');
    });
  });
  if (versionsMd.length) md.push('---', '', '## Other versions', '', 'ChatGPT keeps every version of an edited message or regenerated answer. The transcript above follows the version that was open; these are the others.', '', ...versionsMd);

  const allTurns = [...chat.turns, ...chat.versions.flatMap((f) => f.versions.flatMap((v) => v.turns || []))];
  const libs = libsFor(env, dilBlocks, allTurns.flatMap((t) => (t.parts || []).filter((p) => !p.dil && p.markdown).map((p) => p.markdown)));
  const viewerCss = env.asset('viewer.css');
  const runtime = env.asset('runtime.js');
  const mermaidPath = 'assets/mermaid.min.js';
  if (libs.mermaid) write(mermaidPath, env.lib('mermaid'));

  if (deferred.length) {
    write('assets/ui-viewer.css', `${viewerCss}\n${libs.css}`);
    write('assets/ui-runtime.js', runtime);
    const paths = libs.scripts.map(([name, source]) => {
      const path = `assets/${name}`;
      write(path, source);
      return path;
    });
    if (libs.mermaid) paths.push(mermaidPath);
    paths.push('assets/ui-runtime.js');
    const scripts = paths.map((path) => scriptTag(`../${path}`)).join('\n');
    deferred.forEach((fn) => fn(scripts));
  }

  const inlineLibraries = libs.scripts.map(([, source]) => `<script>${source}</script>`).join('');
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${chat.title.replace(/</g, '&lt;')}</title><style>${viewerCss}</style></head>
<body><main class="chat" id="root"></main>
${inlineLibraries}${libs.css ? `<style>${libs.css}</style>` : ''}${libs.mermaid ? scriptTag(mermaidPath) : ''}<script>${env.asset('markdown.js')}</script>
<script>${runtime}</script>
<script>${env.asset('controls.js')}</script>
<script>${env.asset('chat.js')}</script>
<script>window.CHAT = ${safeJson(chat)};</script>
<script>window.renderChat(window.CHAT, document.getElementById('root'));</script>
</body></html>`;
  write('chat.html', html);
  write('chat.md', md.join('\n'));
  const manifest = { conversation_id: id, title: body.title, files: [...files.values()], generated_files: [...generated.values()], web_images: [...webImages.values()], tool_outputs: toolNo };
  write('manifest.json', JSON.stringify(manifest, null, 2));
  if (Object.keys(dl).length) write('downloads.json', JSON.stringify(dl, null, 2));
  const mermaid = chat.turns.flatMap((t) => t.parts || []).reduce((n, p) => n + ((p.markdown || '').match(/```mermaid\b/gi) || []).length, 0);
  const summary = { dir: folderName(id, body), turns: chat.turns.length, userTurns: chat.turns.filter((t) => t.role === 'user').length, versions: chat.versions.length, mermaid, files: files.size, generated: generated.size, webImages: webImages.size, tools: toolNo, ...stats, htmlKB: Math.round(html.length / 1024), mdKB: Math.round(md.join('\n').length / 1024) };
  return { dir: folderName(id, body), files: out, manifest, summary };
}

module.exports = { exportConversation, pendingDownloads, downloadedPath, folderName };
