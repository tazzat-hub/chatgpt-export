# gpt_export

Export ChatGPT conversations to local files for people and coding agents, keeping what other
exporters drop: uploaded files (including long pastes ChatGPT turns into `Pasted text.txt`), files
GPT generated for download, images (generated, Python charts, web images), the interactive UI GPT
draws in its answers, HTML apps it writes, charts, maps, citations, scheduled tasks, hidden parts
and every branch of edited or regenerated messages.

Status: working Chrome extension (MV3), version 0.1.0, not published. Chat data never goes into this repo.

## Install and use

```sh
npm install
npm run build          # → dist/extension (npm run build:zip also writes dist/chatgpt-export-<version>.zip)
```

Chrome → `chrome://extensions` → Developer mode → **Load unpacked** → `dist/extension`. Open a chat on
chatgpt.com and click the toolbar button. The exporter tab reads the chat, downloads its files, builds
the export and offers **Save as .zip** or **Save to a folder…** (the folder is remembered; shift-click to
pick another). Without a chat open, it can export a saved `conversation.json` (no files).

How it works:

- `content.js` (chatgpt.com) only fetches, same-origin with your session: the conversation JSON,
  uploads, generated images and `sandbox:` files. Files go to the exporter in 8 MB chunks.
- `exporter.html` orchestrates and fetches web images itself (host permission for images.openai.com).
- `sandbox.html` runs the export core. It is a manifest sandbox page (own origin, no extension APIs,
  no cookies), because the core runs model-generated code to build the UI outlines and SVGs.
- Permissions: `scripting` (inject the content script into tabs opened before install), hosts
  chatgpt.com, images.openai.com, *.oaiusercontent.com.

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

- `extension/` — manifest, `background.js` (toolbar button), `content.js`, `exporter.*`, `sandbox.*`, icons.
- `core/export-core.js` — payload → files of one chat folder (no file system; shared by CLI and extension).
- `core/source-md.js`, `core/resolve.js`, `core/dil-tree.js` — see below.
- `tools/build-extension.js` — bundles with esbuild into `dist/extension` (viewer, libraries and Lucide icons go into `assets.js`).
- `tools/test-extension.js` — end-to-end test in Playwright's Chromium (offline: compares with the CLI; online: real chats with given cookies).
- `tools/check-html.js` — opens exported chat.html files offline: page errors, failed UI, broken images, network requests.
- `renderer/runtime.js` — DIL runtime, components, charts, maps, app iframes, DOM patching.
- `renderer/markdown.js`, `renderer/chat.js`, `renderer/viewer.css` — the chat.html viewer.
- `tools/export.js` — CLI: saved payloads → the folder above (Node vm runs model code, `tools/run-node.js`).
- `core/source-md.js` — splits message source into Markdown, UI, logic, writing, code and app segments.
- `core/resolve.js` — server components and widget tags → Markdown with URLs and local paths.
- `core/dil-tree.js` — builds the component tree; pairs UI elements; text outline; SVG.
- `tools/browser-download.js` — in-page downloader (uploads, generated, sandbox files).
- `tools/downloads.js` — spike glue: Playwright job → files + `downloads.json`.
- `spike/` — investigation and check scripts (`check-pairing.js`, `md-audit.js`, `inventory.js`, …).

## CLI (without the extension)

```sh
# raw.json: { "<conversationId>": { "status": 200, "body": <payload> } }
node tools/export.js <outDir> <raw.json>...
node tools/downloads.js job <outDir>/<chat> job.js     # run job.js in a logged-in page (Playwright)
node tools/downloads.js save <outDir>/<chat> result.json
node tools/export.js <outDir> <raw.json>...            # again: links point at the downloaded files
node spike/serve.js <outDir> 8765                      # or open chat.html directly
```

## Results (six chats, 2026-12-08)

Extension, end to end in Playwright's Chromium with a real session:

- Both fixture chats and the four older chats exported through the toolbar flow: 250/250 files
  downloaded (uploads, generated images, sandbox files, 176 web images), 0 build errors.
- chat.html of all six opened offline: 0 page errors, 0 failed UI blocks, 0 broken images, 0 network
  requests. chat.md: 0 broken local links.
- Same payload, no downloads: the extension's zip is byte-identical to the CLI output (160/160 and 6/6
  files); "Save to a folder" writes the same files.

CLI and viewer:


- Every answer renders (0 failures, 0 unknown components, 0 page errors); 345 UI elements exported
  as code and all 345 as standalone HTML.
- Fixture chats: to-do app, live search, 3-step form wizard, sliders, stopwatch/countdown app,
  charts, maps, stock chart, image galleries, math, code, nested Markdown, branches all work offline.
- Fixture chat downloads: 55/55 files (15 uploads and data files, 5 sandbox files, 34 web images, the
  generated images).

## Not done yet

- Chrome Web Store packaging and listing; exporting many chats at once.
- Model code in the sandbox has no time limit (the CLI's vm has 2 s); a block that loops forever
  would hang the export.
- App (MCP) widgets: tool results are exported; the app's own HTML template is not in the payload.
- Mermaid code blocks are shown as code, not drawn.
