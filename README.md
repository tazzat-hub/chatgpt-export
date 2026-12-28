# Chat Archive

<img alt="Chat Archive: every ChatGPT chat, saved as a folder. The side panel lists the chat in this tab and recent chats" src="docs/store/screenshot-1.png">

**Chat Archive** is a Chrome extension that works with ChatGPT: it saves a ChatGPT chat to a
folder, keeping what other exporters lose:

- **the interactive UI GPT draws in its answers**: cards, forms, sliders, timers, charts, maps, and
  HTML apps it wrote. They keep working offline.
- **your uploads**, including long pastes that ChatGPT turns into `Pasted text.txt`;
- **files GPT generated**: downloads, generated images, Python charts and data, and images from web
  search;
- **every version** of edited or regenerated messages, math, Mermaid diagrams, citations and
  tool calls.

Each export serves two readers:

- **`chat.html` for people.** The chat looks and works as it does in ChatGPT, offline, in light or
  dark.
- **`chat.md` for coding agents.** A transcript with local file paths, the source code of each UI
  element, and a plain-text outline of what it shows.

**Private by design:** everything runs on your computer. Your chats are sent to no server: no
backend, no account, no analytics. See [Privacy](#privacy).

**Not affiliated with OpenAI.** Chat Archive is an independent project. ChatGPT is a trademark of
OpenAI; it is named here only to say which site the extension works with.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/chat-dark.png"><img alt="An exported chat: the question with its attachment, an interactive budget card and a chart" src="docs/screenshots/chat-light.png"></picture>

**[Try the live demo](https://tazzat-hub.github.io/chatgpt-export/)**: the real side panel with an
invented chat, in your browser. Pick a scenario (preparing, ready, rate limited, signed out…) or click
through, and save the export as a zip. The result is there too:
[chat.html](https://tazzat-hub.github.io/chatgpt-export/chat.html) (move the slider, switch
versions, open **Search & view**) and [chat.md](https://tazzat-hub.github.io/chatgpt-export/chat.md).

## Screenshots

| Export from the side panel | The result, offline |
| --- | --- |
| <img alt="The side panel docked next to a web page, preparing an export" src="docs/store/screenshot-2.png"> | <img alt="The exported chat.html in dark, with an interactive budget card" src="docs/store/screenshot-4.png"> |

<img alt="Three side panel states: ready, waiting to retry a rate-limited download, and not logged in" src="docs/store/screenshot-5.png">

These images are made from the real side panel and the demo chat with `npm run store-screenshots`
(see [docs/RELEASING.md](docs/RELEASING.md), "Store and README images").

## Install

1. Download `chatgpt-export-<version>.zip` from the latest
   [release](https://github.com/tazzat-hub/chatgpt-export/releases) and unzip it.
2. In Chrome, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and
   pick the unzipped folder.
3. Pin the extension (puzzle icon → pin) so its button is in the toolbar.

To update, replace the folder's contents with the new release and click the reload icon on the
extension card. Tested in Chrome and Chromium; other Chromium browsers (Edge, Brave) should work the
same way.

## Use

1. Click the **Chat Archive** button in the toolbar. The side panel opens next to the page.
2. Pick a chat: the one in the current tab, another open ChatGPT tab, or one of your recent chats
   (search by title). With no ChatGPT tab open, **Open ChatGPT** opens one.
3. The panel reads the chat and shows what the export will hold: messages, files to download, UI
   elements, diagrams, tool calls. Nothing is downloaded yet.
4. Click **Prepare export**. It downloads the chat's files and builds the export; **Cancel** stops it.
5. Click **Save as .zip**, or **Save to folder**. The folder is remembered and shown ("Saving to:
   …") until you click **Change** or **Reset**.

Keep a ChatGPT tab open until the export has finished.

| Pick a chat | Export ready |
| --- | --- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/panel-picker-dark.png"><img alt="The side panel listing the chat in this tab and recent chats" src="docs/screenshots/panel-picker-light.png" width="300"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/panel-ready-dark.png"><img alt="The side panel after a finished export, with Save to folder and Save as .zip" src="docs/screenshots/panel-ready-light.png" width="300"></picture> |

The panel can also export from a file (**Export from a file…**), but then the chat's files are
not downloaded. It accepts:
- a saved `conversation.json`;
- `conversations.json` from ChatGPT's data export (Settings → Data controls → Export data). You
  pick the chat.

### When something goes wrong

The panel says what happened and what to do: you're logged out, the tab was closed, ChatGPT asked
for a security check, the chat is missing, or requests are rate-limited.

- **Retries:** temporary errors are retried automatically.
- **Missing files:** a file ChatGPT no longer has (deleted or expired) is listed, and the rest of
  the export still works. **Retry failed downloads** tries those files again.
- **Reporting:** **Copy error details** appears only when something failed. It copies the error
  and the failed steps, without the chat's id, title or the names of files that downloaded fine.

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/panel-error-dark.png"><img alt="The side panel explaining that you are not logged in to ChatGPT, with Try again" src="docs/screenshots/panel-error-light.png" width="300"></picture>

## What you get

```
Lisbon-trip-on-a-budget-demo_00000000/
  chat.html            open in a browser: the whole chat, interactive, offline
  chat.md              for agents: transcript + UI source code + file paths
  files/               uploads, pastes, generated images and downloads, web images
  ui/                  each UI element as source (.chatgpt-ui.txt), alone (.html) and as SVG
  conversation.json    ChatGPT's raw data for the chat (all branches)
  manifest.json        every file with its source and download status
```

### chat.html

The interactive UI works offline: buttons, sliders, forms and timers update as they do in ChatGPT.
The theme button switches between auto, light and dark.

Mermaid diagrams are drawn, with a **Code** view of their source:

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/mermaid-dark.png"><img alt="A Mermaid diagram of the three days with Diagram, Code and Copy buttons" src="docs/screenshots/mermaid-light.png"></picture>

Edited and regenerated messages keep all their versions, behind the same `‹ 2/2 ›` switcher as in
ChatGPT (above the answer, top left). Math, highlighted code and tables render as in ChatGPT:

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/versions-dark.png"><img alt="A regenerated answer showing version 2 of 2, with a formula, Python code and a table" src="docs/screenshots/versions-light.png"></picture>

### chat.md

Plain Markdown an agent can read without running anything. Each UI element gets links to its
code, a standalone page and an SVG, plus an outline of what it shows:

````markdown
## You · 2025-12-06 05:47 UTC

Help me plan a 3-day Lisbon trip on a budget. My notes are attached.

- Attached file: [Pasted text.txt](files/Pasted%20text.txt) — long text you pasted, saved as a file (1180 bytes)

## ChatGPT

**UI element 001-1** (card, interactive) — code: [ui/001-1.chatgpt-ui.txt](ui/001-1.chatgpt-ui.txt) · open: [ui/001-1.html](ui/001-1.html)

Shows (initial state):

> Lisbon trip budget
> [minus]
> 3 nights
> [plus]
> Daily spend: €60 [slider 20–150: 60]
> €315
````

The rest of the answer follows the same way: code blocks, tool calls with their output, chart data
as tables, and the other versions of edited messages at the end.

## OpenAI's Terms of Use

OpenAI's [Terms of Use](https://openai.com/policies/terms-of-use/) forbid "automatically or
programmatically extracting data or Output" from its services. Chat Archive reads your own chats
with your own login, the way the ChatGPT page does, but it is still a program doing it, so
exporting this way is a grey area. Decide for yourself whether to use it.

## Privacy

Everything happens on your computer. Full details: the [privacy policy](https://tazzat-hub.github.io/chatgpt-export/privacy.html)
(the same text as [docs/PRIVACY.md](docs/PRIVACY.md)).

- **No servers.** The extension has no backend. It only talks to chatgpt.com and OpenAI's file servers,
  and only to download: the chat (with your existing login) and its files and images. It uploads
  nothing, and Chrome lets it read from no other website.
- **Generated-file header.** To download files GPT generated, its requests carry the header
  `x-openai-web-frontend: codex_webview`, the same value ChatGPT's own page sends; without it
  ChatGPT refuses those downloads. It identifies no one and carries no data.
- **No tracking.** No account, no analytics, no error reporting.
- **Local only.** Exports are written only to your disk, where you choose.
- **Offline export.** The viewer in `chat.html` contacts nothing by itself. Links you click,
  pictures that live on the web and code GPT wrote can use the network.
- **Code GPT wrote.** In the extension it runs in an isolated page without cookies or extension
  access. In the export, HTML apps run in sandboxed frames, but cards, sliders and forms run in the
  page itself, next to the chat. Open only exports of chats you trust.

## Develop

```sh
npm install
npm test              # everything CI runs: fixtures, CLI export, viewer checks, extension end-to-end tests
npm run build         # → dist/extension (Load unpacked); npm run build:zip also writes the release zip
npm run export -- <outDir> <raw.json>   # CLI export of a saved payload: { "<id>": { "body": … } }
npm run screenshots   # regenerate docs/screenshots from the demo chat
npm run store-screenshots   # regenerate docs/store: Chrome Web Store and README images
```

The tests use invented chats (`test/fixtures`), never real ones.

| Doc | Covers |
| --- | --- |
| [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) | Setup, commands, where things live, tests, checking real chats, rules, workflow |
| [docs/how-it-works.md](docs/how-it-works.md) | ChatGPT's data format, export folder, viewer, extension design, code layout |
| [docs/MAINTENANCE.md](docs/MAINTENANCE.md) | What breaks over time and how to fix it, dependencies, GitHub rules, open decisions |
| [docs/RELEASING.md](docs/RELEASING.md) | Branches (feature → `stage` → `main`), CI, versioning, the release pipeline (draft on merge, admin publishes) |
| [docs/PRIVACY.md](docs/PRIVACY.md) | What the extension reads, writes and never sends; permissions |
| [CHANGELOG.md](CHANGELOG.md) | Changes per version |
| [AGENTS.md](AGENTS.md) | Rules for coding agents working in this repo |

## Limits

- One chat per export.
- Apps from the ChatGPT app directory (MCP tools): their results are exported, but not the app's own
  UI, because ChatGPT doesn't include it in the chat data.
- Files ChatGPT has deleted (old uploads expire) can't be downloaded. They are listed in
  `manifest.json`.
- Actions that need ChatGPT, such as a button that sends a message, show a notice instead.

## Licence

[Apache License 2.0](LICENSE). Third-party libraries bundled in the extension keep their own
licences, listed in `THIRD_PARTY_NOTICES.txt` inside the release zip.
