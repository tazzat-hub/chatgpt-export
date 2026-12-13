# How it works

## What ChatGPT returns

Verified on 2026-12-08 against real chats. The source is `GET /backend-api/conversation/<id>`,
called with the page's bearer token from `/api/auth/session`.

| Content | Where it lives |
| --- | --- |
| Message tree, all branches | `mapping` (parent/children); the open branch ends at `current_node` |
| Uploads, long pastes | `message.metadata.attachments[]` (`id`, `name`, `mime_type`, `is_big_paste`) |
| Images in messages, generated images, Python charts | `image_asset_pointer` parts / `aggregate_result.messages[].image_url` (`sediment://file_…`) |
| File downloads | `GET /backend-api/files/download/<file_id>?conversation_id=…` → signed `download_url` |
| Files GPT generated | `sandbox:/mnt/data/…` and `sandbox:/workspace/scratch/…` links → `GET /backend-api/conversation/<cid>/interpreter/download?download_intent=false&message_id=…&sandbox_path=…`. This can return a same-origin executor file URL or a signed storage URL. |
| Python interactive table/chart | `metadata.ada_visualizations[]` (`file_id` of a CSV / JSON chart spec) |
| Generative UI ("DIL") | Markup in the message text, compiled in `metadata.model_dil_v2` (`code`, `constants`, `appData`, `requiredComponents`) |
| Server components | `appData.opGenui.componentResults`: Link, Cite, FileCite, AsyncImage(Group), Entity, StockChart, DisplayAutomation |
| Client widgets | `content_references[]` of type `client_defined_widget`: `writing_block`, `code_block`, `app_block` (HTML/JS app), `visualization` (chart spec), `map` |
| Web search results | `search_result_groups` on the tool message |
| App (MCP) calls | `api_tool.call_tool` messages; `metadata.chatgpt_sdk.tool_response_metadata` |

Quirks:

- **`{@module …}` declarations are dropped.** The compiled code leaves them out, so a message that
  uses them throws ReferenceErrors and ChatGPT itself shows it broken. The exporter puts them back,
  repairing an unbalanced brace GPT wrote if needed, so the offline copy works.
- **Missing server components fail silently.** The compiled code wraps each one in a try/catch, so a
  missing component renders nothing. The exporter defines every name in `requiredComponents`.
- **Web images need host permission.** images.openai.com blocks cross-origin `fetch` from the
  chatgpt.com page, so the extension fetches them itself.
- **App (MCP) widgets export only their results.** The app's own HTML template is not in the payload.

## Export folder

```
<title>_<id8>/
  chat.html                 for people: whole chat, ChatGPT-like, interactive, offline; light/dark/auto
  chat.md                   for agents: transcript with real links, UI source code, "Shows:" text of each
                            UI element, chart data tables, other versions of edited/regenerated messages
  files/                    uploads, long pastes, generated images, Python data; files/generated/ (sandbox
                            downloads); files/web/ (web images)
  ui/NNN-k.chatgpt-ui.txt   source code of UI element k in answer NNN, exactly as GPT wrote it
  ui/NNN-k.html             that element alone, interactive
  ui/NNN-k.svg              diagrams inside it as standalone SVG
  ui/NNN-app-k.html         an HTML/JS app GPT wrote (app block)
  ui/NNN-chart-k.json       chart specs; ui/NNN-stock-T.json stock chart data
  writing/NNN-k.md          writing blocks longer than 3,000 characters
  tool-outputs/NNN-*.txt    tool inputs/outputs longer than 4,000 characters (web search: result list)
  assets/ui-viewer.css      shared stylesheet for the standalone UI pages in ui/
  assets/ui-runtime.js      shared scripts for those pages, with extra local libraries as needed
  assets/mermaid.min.js     only when the chat has Mermaid diagrams (too large to inline)
  conversation.json         raw API payload (source of truth, all branches)
  manifest.json             every file with its source and download status
  downloads.json            what was downloaded (key → path, type, size) or why it failed
```

## Viewer (chat.html)

- **Generative UI.** `renderer/runtime.js` runs `model_dil_v2.code` with a small hooks runtime.
- **DOM patching.** State changes patch the live DOM (keyed, with insert/delete lookahead), so
  typing, focus, open popovers and running app iframes survive re-renders.
- **App blocks.** They run in sandboxed iframes with ChatGPT's `__bindings` / `__effect` globals, so
  DIL controls drive them (for example, a slider resizing text inside the app).
- **Markdown.** `renderer/markdown.js` renders Markdown, including LaTeX: `\(…\)`, `\[…\]`, `$$…$$`,
  and `$…$` (prices like "$5 and $10" stay text).
- **Mermaid.** Code blocks get a **Diagram / Code** switch.
- **Libraries.** Included only when a chat needs them: Lucide icons (just the ones used), Temml
  (LaTeX → MathML), highlight.js and Mermaid.
- **Viewer controls.** `renderer/controls.js`: an image viewer (click any image), and a floating panel
  with search, filters by kind of content, theme, expand/collapse and an outline of your messages.
  It never changes the rendered messages (the runtime patches them): search uses the CSS Custom
  Highlight API, filters hide pieces by the `data-cx-cat` that `chat.js` sets, through classes on
  `<body>`. Shortcuts: `/` search, Esc, j / k next and previous message, ← / → in the image viewer.
- **ChatGPT-only actions.** Actions that need ChatGPT (send a message, submit to ChatGPT) show a
  notice.

### Failure handling

- **Endless loops.** At export time every loop in model code gets a `__dilTick()` call
  (`core/guard.js`, parsed with acorn). A synchronous run longer than 2 s during export, or 3 s in
  chat.html, is stopped. The element then shows ChatGPT's text version and the reason; the page
  never freezes.
- **Re-render storms.** An element that keeps re-rendering itself is stopped with a message.
- **Errors after a click.** They are shown on the element.

## Extension

- **`background.js`** makes the toolbar button open the side panel. Nothing else runs in the
  background.
- **`panel.html`** (side panel) does everything, and only when the user asks:
  - **Picker:** ChatGPT tabs from `chrome.tabs.query` (titles come with the chatgpt.com host
    permission) and recent chats from `/backend-api/conversations` through a ChatGPT tab.
  - **Overview:** reads the chosen chat and runs the export core once without downloads, to count
    messages, files, UI elements, diagrams and tool calls.
  - **Prepare:** downloads the files (web images directly, with host permission), retries rate
    limits, server errors and network errors, then builds the export. **Cancel** stops it.
  - **Save:** as a zip, or into a folder whose handle is remembered in IndexedDB until **Reset**.
  - **Errors:** every failure is explained, with **Copy error details** only when something failed.
  The side panel stays open while the user works in the page, so an export isn't lost on a click
  elsewhere (a popup would close).
- **`content.js`** runs on chatgpt.com. It only fetches, same-origin with the user's session: the
  recent-chats list, the conversation, uploads, generated images and `sandbox:` files. It never
  runs model code. Files go to the panel in 8 MB chunks.
- **`sandbox.html`** is a manifest sandbox page (own origin, no extension APIs, no cookies) and runs
  the export core. It is sandboxed because the core runs model-generated code to build the UI
  outlines and SVGs.
- **Permissions:**
  - `sidePanel`: the panel.
  - `scripting`: inject the content script into tabs opened before install.
  - Hosts chatgpt.com, images.openai.com, *.oaiusercontent.com.

## Code layout

- `extension/`: manifest, `background.js` (toolbar button → side panel), `panel.*` (side panel; `panel-entry.js` is its code), `content.js`, `sandbox.*`, icons.
- `core/export-core.js`: payload → files of one chat folder (no file system; shared by the CLI and the extension).
- `core/source-md.js`: splits message source into Markdown, UI, logic, writing, code and app segments.
- `core/resolve.js`: server components and widget tags → Markdown with URLs and local paths.
- `core/dil-tree.js`: builds the component tree; pairs UI elements; text outline; SVG.
- `core/guard.js`: endless-loop guard.
- `renderer/`: the chat.html viewer (`runtime.js`, `markdown.js`, `chat.js`, `controls.js`, `viewer.css`).
- `tools/export.js`: CLI, saved payloads → export folders (Node vm runs model code, `tools/run-node.js`).
- `tools/build-extension.js`: esbuild bundle into `dist/extension` (viewer, libraries and icons go into `assets.js`).
- `tools/test-extension.js`: end-to-end tests in Playwright's Chromium (offline, mock, errors, online).
- `tools/check-html.js`: opens exported chat.html files offline (page errors, failed UI, broken images, network).
- `test/`: fixtures (invented chats) and the test runner used by CI.
- `spike/`: investigation scripts from the research phase.
