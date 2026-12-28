# Changelog

All notable changes to this project. Versions follow [SemVer](https://semver.org/); tags are `vX.Y.Z`
and match `package.json`. Release process: [docs/RELEASING.md](docs/RELEASING.md).

## Unreleased

- New GitHub Pages site: a landing page in Chat Archive's own style (light and dark), with the real side panel running on an invented chat. Pick a scenario (preparing, ready, rate limited, a missing file, signed out, export from a file, privacy) or click through; Prepare export builds the actual export in the browser and Save as .zip downloads it. The demo chat's `chat.html`, `chat.md` and `conversation.json` keep their URLs.
- Privacy texts corrected (PRIVACY.md, README, the site and the panel's note). An export can load pictures from the web, and cards, sliders and forms that GPT wrote run in `chat.html` itself, not in a sandboxed frame. Open only exports of chats you trust. They also name the session token that the extension reads in the ChatGPT tab.
- The side panel now has a policy of its own: it can ask only chatgpt.com and OpenAI's file servers, and code that GPT wrote can't open a website from the extension's sandbox. Before, a chat with a picture from another website made the panel ask that server for it.

## 0.3.0 — 2026-12-13

- The extension is now called **Chat Archive** (toolbar button, side panel, Chrome's extension list). OpenAI's brand rules don't allow "ChatGPT" in a product name; it still works with ChatGPT the same way. The release zip keeps its name, `chatgpt-export-<version>.zip`.
- README and PRIVACY.md: Chat Archive is not affiliated with OpenAI; a note on OpenAI's Terms of Use; generated-file downloads send the header `x-openai-web-frontend: codex_webview`, as ChatGPT's own page does.
- README: new screenshots in light and dark, and a link to a live demo of an exported chat (GitHub Pages, once the repository is public).
- README: a hero image at the top and a short Screenshots gallery. They are the Chrome Web Store images (`docs/store/`), made from the real side panel and the demo chat by `npm run store-screenshots`; `docs/CHROME-WEB-STORE.md` is the Store listing worksheet.
- New icon: the indigo archive box of the side panel instead of the green download arrow, so it can't be mistaken for an OpenAI product. The 16 and 32 px sizes are drawn on the pixel grid; the 128 px store icon keeps the Store's transparent margin.
- Privacy policy page on the live demo site, https://tazzat-hub.github.io/chatgpt-export/privacy.html, rendered from `docs/PRIVACY.md` (`npm test` checks they match). The README links it.
- The extension's sandbox page (where the export core evaluates the interactive UI code ChatGPT wrote) now has its own Content Security Policy: it runs only the packaged scripts and can't fetch or load anything. PRIVACY.md says that the Chrome Web Store counts this evaluation as remote code.
- Store screenshot 4: the file badges sit below the chat window instead of across its border, and the viewer's "Search & view" button is hidden.
- Licensed under the Apache License 2.0. The repository moved to `tazzat-hub/chatgpt-export`.

## 0.2.3 — 2026-12-13

- Fix: generated files (`sandbox:` links) are downloaded again. ChatGPT only answers requests that identify its web frontend, which 0.2.0 to 0.2.2 did not do, so every generated file failed.
- A generated file that ChatGPT no longer has is listed with the failing step and HTTP status instead of a generic message.

## 0.2.2 — 2026-12-13

- Download live executor files from ChatGPT and keep separate copies when replies reuse a sandbox path.

## 0.2.1 — 2026-12-13

- Fix generated-file downloads for ChatGPT workspace sandbox links so exported chats link to local copies.

## 0.2.0 — 2026-12-11

- Standalone interactive UI pages share scripts and styles within each export, reducing folder size.
- New side panel design (light and dark follow the system): header with a menu (Export from a
  file, Privacy), action buttons fixed at the bottom, a stepper while preparing, clearer result and
  error screens.
- The raw log is replaced by an **Activity** list (on errors: **Details**): time, status (Done,
  Retry, Waiting, Warning, Failed), step and a plain message; file names on a second line.
- Memory: **Cancel** frees the files downloaded so far; when the panel closes mid-export, the ChatGPT
  tab drops the file data it still held.
- Privacy note: the side panel says that everything runs on your computer and nothing is sent to
  any server; the new [docs/PRIVACY.md](docs/PRIVACY.md) lists what the extension reads, writes and
  never sends.
- `chat.html`: image viewer (click any image; previous/next, Esc, "Open original"), and a floating
  panel with search (highlighted matches, opens collapsed sections), filters by kind of content,
  the theme switch, expand/collapse all, jump to top/bottom and an outline of your messages.
- `chat.html` controls in the extension's design: "Search & view" button with the `/` shortcut, match
  count inside the search box, amber highlights, Reset filters only while something is hidden, key
  hints; on a phone the panel opens as a bottom sheet. The image viewer gets a caption bar.
  Shortcuts: `/` search, j / k next/previous message.
- The extension opens as a **side panel** instead of a new tab. It lists the chat in the current
  tab, other open ChatGPT tabs and your recent chats (with search); with no ChatGPT tab open it
  offers **Open ChatGPT**.
- Nothing is downloaded until you ask: picking a chat shows an overview (messages, files to
  download, UI elements, diagrams, tool calls, versions), then **Prepare export** downloads and
  builds it; **Cancel** stops it.
- **Save to folder** shows the remembered folder ("Saving to: …") with **Change** and **Reset**.
- **Copy error details** appears only when something failed, and leaves out the chat id, title and
  the names of files that downloaded fine.
- Fixed: an empty chat list showed on the "export from a file" page.

## 0.1.0 — 2026-12-08

First release: export a ChatGPT chat from the browser.

- Toolbar button on a chatgpt.com chat opens the exporter; save the result as a `.zip` or straight
  into a folder (remembered between exports).
- `chat.html` for people: the chat as in ChatGPT, interactive UI working offline (forms, sliders,
  timers, charts, maps, HTML apps), light/dark/auto theme, switcher for edited or regenerated
  messages, LaTeX math, Mermaid diagrams with Diagram / Code views.
- `chat.md` for coding agents: transcript with local file paths, the source code of every UI
  element plus a text outline of what it shows, chart data as tables, other message versions.
- Downloads uploads (including long pastes saved as "Pasted text.txt"), generated images, files GPT
  made for download, Python data, and images from web search.
- Also exports a saved `conversation.json` or a chat picked from ChatGPT's data export
  (`conversations.json`), without its files.
- Error handling: clear messages and next steps for a closed tab, logged-out session, security
  check, missing chat, rate limits and network errors; automatic retries; "Retry failed downloads";
  "Copy error details". Model code that loops forever is stopped instead of freezing the export or
  chat.html.
