# gpt_export

Export ChatGPT conversations to local files for people and coding agents, keeping what other
exporters drop: uploaded files (including long pastes ChatGPT turns into `Pasted text.txt`), files
GPT generated for download, images (generated, Python charts, web images), the interactive UI GPT
draws in its answers, HTML apps it writes, charts, maps, citations, scheduled tasks, hidden parts
and every branch of edited or regenerated messages.

Status: spike. Goal is a Chrome extension (MV3, WXT). Chat data never goes into this repo.

## What ChatGPT returns (verified 2026-12-08 on six real chats)

Source: `GET /backend-api/conversation/<id>` with the page's bearer token (`/api/auth/session`).

| Content | Where it lives |
| --- | --- |
| Message tree, all branches | `mapping` (parent/children); active branch ends at `current_node` |
| Uploads, long pastes | `message.metadata.attachments[]` (`id`, `name`, `mime_type`, `is_big_paste`) |
| Images in messages, generated images, Python charts | `image_asset_pointer` parts / `aggregate_result.messages[].image_url` (`sediment://file_…`) |
| File downloads | `GET /backend-api/files/download/<file_id>?conversation_id=…` → signed `download_url` |
| GPT-generated files | `sandbox:/mnt/data/…` links → `GET /backend-api/conversation/<cid>/interpreter/download?message_id=…&sandbox_path=…` |
| Python interactive table/chart | `metadata.ada_visualizations[]` (`file_id` of a CSV / JSON chart spec) |
| Generative UI ("DIL") | Markup in the message text and compiled in `metadata.model_dil_v2` (`code`, `constants`, `appData`, `requiredComponents`) |
| Server components | `appData.opGenui.componentResults`: Link, Cite, FileCite, AsyncImage(Group), Entity, StockChart, DisplayAutomation |
| Client widgets | `content_references[]` type `client_defined_widget`: `writing_block`, `code_block`, `app_block` (HTML/JS app), `visualization` (chart spec), `map` |
| Web search results | `search_result_groups` on the tool message |
| App (MCP) calls | `api_tool.call_tool` messages; `metadata.chatgpt_sdk.tool_response_metadata` |

Quirks found with the fixture chats:

- `{@module …}` declarations are left out of the compiled code. A message that uses them throws
  ReferenceErrors; ChatGPT itself shows it broken. The exporter puts them back (and repairs an
  unbalanced brace GPT wrote) so the offline copy works.
- Server components are wrapped in a try/catch in the compiled code: a missing one renders nothing
  instead of failing. Every name in `requiredComponents` is defined.
- Web images (images.openai.com) block cross-origin `fetch` from the chatgpt.com page; the extension
  needs host permissions for them.

## Export format: two consumers

```
<title>_<id8>/
  chat.html                 people: whole chat, ChatGPT-like, interactive, offline (one file); light/dark/auto
  chat.md                   agents: transcript with real links, UI source code, "Shows:" text of each UI
                            element, chart data tables, other versions of edited/regenerated messages
  files/                    uploads, long pastes, generated images, Python data, files/generated/ (sandbox
                            downloads), files/web/ (web images)
  ui/NNN-k.chatgpt-ui.txt   source code of UI element k in answer NNN, exactly as GPT wrote it
  ui/NNN-k.html             that element alone, interactive (self-contained)
  ui/NNN-k.svg              diagrams inside it as standalone SVG
  ui/NNN-app-k.html         an HTML/JS app GPT wrote (app block)
  ui/NNN-chart-k.json       chart specs; ui/NNN-stock-T.json stock chart data
  writing/NNN-k.md          writing blocks longer than 3,000 chars
  tool-outputs/NNN-*.txt    tool inputs/outputs longer than 4,000 chars (web search: result list)
  conversation.json         raw API payload (source of truth, all branches)
  manifest.json             every file with its source and download status
  downloads.json            what was downloaded (key → path, type, size)
```

## Viewer (chat.html)

`renderer/runtime.js` runs `model_dil_v2.code` with a small hooks runtime. State changes patch the
live DOM (keyed, with insert/delete lookahead), so typing, focus, open popovers and running app
iframes survive re-renders. App blocks run in sandboxed iframes with ChatGPT's `__bindings` /
`__effect` globals, so DIL controls drive them (e.g. a slider resizing text inside the app).
Embedded only when a chat needs them: Lucide icons (just the ones used), Temml (LaTeX → MathML),
highlight.js. Actions that need ChatGPT (send a message, submit to ChatGPT) show a notice.

Component code is model-generated: the extension must run it in a sandboxed extension page.

## Layout

- `renderer/runtime.js` — DIL runtime, components, charts, maps, app iframes, DOM patching.
- `renderer/markdown.js`, `renderer/chat.js`, `renderer/viewer.css` — the chat.html viewer.
- `tools/export.js` — payloads → the folder above.
- `tools/source-md.js` — splits message source into Markdown, UI, logic, writing, code and app segments.
- `tools/resolve.js` — server components and widget tags → Markdown with URLs and local paths.
- `tools/dil-node.js` — builds the component tree in Node; pairs UI elements; text outline; SVG.
- `tools/browser-download.js` — in-page downloader (uploads, generated, sandbox files).
- `tools/downloads.js` — spike glue: Playwright job → files + `downloads.json`.
- `spike/` — investigation and check scripts (`check-pairing.js`, `md-audit.js`, `inventory.js`, …).

## Try it

```sh
npm install
# raw.json: { "<conversationId>": { "status": 200, "body": <payload> } }
node tools/export.js <outDir> <raw.json>...
node tools/downloads.js job <outDir>/<chat> job.js     # run job.js in a logged-in page (Playwright)
node tools/downloads.js save <outDir>/<chat> result.json
node tools/export.js <outDir> <raw.json>...            # again: links point at the downloaded files
node spike/serve.js <outDir> 8765                      # or open chat.html directly
```

## Results (six chats, 2026-12-08)

- Every answer renders (0 failures, 0 unknown components, 0 page errors); 345 UI elements exported
  as code and all 345 as standalone HTML.
- Fixture chats: to-do app, live search, 3-step form wizard, sliders, stopwatch/countdown app,
  charts, maps, stock chart, image galleries, math, code, nested Markdown, branches all work offline.
- Fixture chat downloads: 55/55 files (15 uploads and data files, 5 sandbox files, 34 web images, the
  generated images).

## Not done yet

- The Chrome extension itself (downloads, sandboxed viewer, packaging).
- App (MCP) widgets: tool results are exported; the app's own HTML template is not in the payload.
- Mermaid code blocks are shown as code, not drawn.
