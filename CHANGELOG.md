# Changelog

All notable changes to this project. Versions follow [SemVer](https://semver.org/); tags are `vX.Y.Z`
and match `package.json`. Release process: [docs/RELEASING.md](docs/RELEASING.md).

## Unreleased

- `chat.html`: image viewer (click any image; previous/next, Esc, "Open original"), and a floating
  panel with search (highlighted matches, opens collapsed sections), filters by kind of content,
  the theme switch, expand/collapse all, jump to top/bottom and an outline of your messages.
  Shortcuts: `/` search, j / k next/previous message.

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
