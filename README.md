# gpt_export

Export ChatGPT conversations to local files for coding agents, keeping what other exporters
drop: uploaded files (including long pastes ChatGPT turns into `Pasted text.txt`), files GPT
generated for download, writing/code blocks, app (MCP) tool results, and the interactive UI
GPT draws in its answers. UI is exported as working HTML/SVG and structured data, not screenshots.

Status: spike. Goal is a Chrome extension (MV3, WXT). Chat data never goes into this repo.

## What ChatGPT returns (verified 2026-12-08 on four real chats)

Source: `GET /backend-api/conversation/<id>` with the page's bearer token (`/api/auth/session`).

| Content | Where it lives |
| --- | --- |
| Message tree, all branches | `mapping` (parent/children); active branch ends at `current_node` |
| Uploads, long pastes | `message.metadata.attachments[]` (`id`, `name`, `mime_type`, `is_big_paste`) |
| Images in messages | `content.parts[]` `image_asset_pointer` (`sediment://file_…`) |
| File downloads | `GET /backend-api/files/download/<file_id>?conversation_id=…` → signed `download_url` |
| GPT-generated files | `sandbox:/mnt/data/…` links in text → `GET /backend-api/conversation/<cid>/interpreter/download?message_id=…&sandbox_path=…` (expire with the sandbox) |
| Generative UI ("DIL") | Markup inline in the message text (`<card>`, `<svg>`, `{#each}` …) and compiled in `metadata.model_dil_v2` (`code`, `constants`, `appData`, `fallbackMarkdown`) |
| Writing / code blocks | `metadata.content_references[]` type `client_defined_widget` (`writing_block`, `code_block`) |
| Resolved components | `model_dil_v2.appData.opGenui.componentResults` (`Link`, `AsyncImage`, `Cite`, …) |
| App (MCP) calls | `api_tool.call_tool` messages; `metadata.chatgpt_sdk.tool_response_metadata` (`call_tool_result.structuredContent`, `ui.resourceUri`) |
| Code runs | `python` / `container.exec` messages with `execution_output` |

`fallbackMarkdown` drops diagrams and widget data and garbles links, which is why
Markdown-based exporters lose the UI.

## Generative UI renderer

`model_dil_v2.code` is plain JS calling a small runtime: `DIL.render`, `DIL.useConstants`,
`DIL.useAppData`, `DIL.useState`, `DIL.useMemo`, `__dil.jsx`, `__dil.Fragment`, `GenUI.copy`,
plus resolved components. `renderer/runtime.js` supplies that runtime with real state and maps
~45 components to DOM/SVG. On the four test chats: 178/178 messages render, 0 unknown
components, checkboxes/radios/sliders/swatches work offline.

Component code is model-generated: the extension must run it in a sandboxed extension page
(no network), never in the chatgpt.com page or an extension page with privileges.

## Export format: two consumers

People get the chat as it looked in ChatGPT, with working sliders, checkboxes and buttons.
Agents get compact Markdown that points to files and contains the UI elements' source code
instead of pictures of them. Large or reusable pieces live in their own files.

```
<title>_<id8>/
  chat.html                 people: whole chat, ChatGPT-like, interactive, works offline (one file)
  chat.md                   agents: transcript of the active branch; references everything below
  files/                    uploads, long pastes (Pasted text.txt), images, files/generated/ (GPT downloads)
  ui/NNN-k.chatgpt-ui.txt   source code of UI element k in answer NNN, exactly as GPT wrote it
  ui/NNN-k.html             that element alone, interactive (self-contained)
  ui/NNN-k.svg              diagrams inside it as standalone SVG
  writing/NNN-k.md          writing blocks longer than 3,000 chars (shorter ones are inline)
  tool-outputs/NNN-*.txt    tool inputs/outputs longer than 4,000 chars
  conversation.json         raw API payload (source of truth, all branches)
  manifest.json             every planned file with its source and download status
```

In `chat.md`, UI code up to 1,500 chars is also inlined in a `chatgpt-ui` fence. Small inline
components (badges, captions inside text or tables) stay in the Markdown as written.

## Layout

- `renderer/runtime.js` — DIL runtime (state, ~45 components) for the browser.
- `renderer/markdown.js` — Markdown renderer for answers without generative UI.
- `renderer/chat.js`, `renderer/viewer.css` — the chat.html viewer.
- `tools/export.js` — offline exporter: saved payloads → the folder above.
- `tools/source-md.js` — splits message source into Markdown, UI elements and writing blocks.
- `tools/dil-node.js` — builds the initial component tree in Node; pairs UI elements; writes SVG.
- `spike/` — investigation and check scripts (`check-split.js`, `check-pairing.js`, `serve.js`).

## Try it

```sh
# raw.json: { "<conversationId>": { "status": 200, "body": <payload> } }
node tools/export.js <outDir> <raw.json>...
node spike/serve.js <outDir> 8765   # browse chat.html over http://127.0.0.1:8765
```

Results on the four test chats: every answer renders in chat.html (0 failures, 0 unknown
components); 283 UI elements exported as code; 278 also as standalone HTML (one answer's
elements could not be paired with rendered items and keep code only).

## Not done yet

- File downloads (endpoints verified; the spike only plans paths in manifest.json).
- App (MCP) widgets: tool results are exported, the app's own HTML template is not available
  in the payload.
- Branches other than the active one (present in conversation.json only).
- The Chrome extension itself.
