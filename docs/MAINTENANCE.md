# Maintenance

What can break over time, how to notice it, and how to fix it. Development setup and tests:
[DEVELOPMENT.md](DEVELOPMENT.md). Releasing a fix: [RELEASING.md](RELEASING.md).

## What breaks, and where to look

| Cause | Symptom | Where to fix |
| --- | --- | --- |
| ChatGPT changes its conversation data | Missing parts in `chat.md`/`chat.html`, "build errors" in the panel's log (`answer NNN (message id): …`), raw tags in `chat.md` | `core/` (see below) |
| ChatGPT changes its endpoints or login | Exporter says logged out, "chat not found" or HTTP errors for chats that open fine | `extension/content.js` |
| ChatGPT adds a new UI component or widget | The element shows a placeholder or its text version | `renderer/runtime.js`, `core/dil-tree.js`, `core/resolve.js` |
| A dependency update | `npm test` fails, bundle size jumps | `package.json`, `tools/build-extension.js` |
| Chrome changes extension rules | Load unpacked warns or fails | `extension/manifest.json` |
| A GitHub action is deprecated | CI warnings, then failures | `.github/workflows/ci.yml` |

CI uses invented fixtures, so it can't see ChatGPT changing. Check a few real chats before each
release, and whenever a user reports a broken export (DEVELOPMENT.md, "Checking against real
chats").

## When ChatGPT changes its format

1. **Get the payload.** Export the affected chat (or ask the reporter for the panel's
   **Copy error details** and the chat's `conversation.json`). Keep it outside the repo.
2. **Reproduce without the browser:** `npm run export -- <outDir> <raw.json>`, then
   `node tools/check-html.js <outDir>/<chat>` and `node spike/md-audit.js <outDir>/<chat>`.
3. **Find what changed.** The `spike/` scripts take a `raw.json` and print parts of it:
   `overview.js` (one line per message), `genui.js` (UI markup), `check-split.js` (markup leaking
   into Markdown), `dilrun.js` (runs every compiled UI block), `widgets.js` / `widget.js` (client
   widgets), `tree-shape.js` (branches). Compare with the table in how-it-works.md, "What ChatGPT
   returns".
4. **Fix and cover it:** fix `core/` or `renderer/`, then add an **invented** example of the new
   shape to `test/fixtures/make-demo.js` with a check (DEVELOPMENT.md, "Adding a test case").
5. **Update how-it-works.md** ("What ChatGPT returns", with the date it was verified), add a
   `CHANGELOG.md` line, release a patch version.

Old exports keep working: each export folder contains its own viewer and libraries.

## Fetching and login

`extension/content.js` does all requests to chatgpt.com: the bearer token from
`/api/auth/session`, `GET /backend-api/conversation/<id>`, file and sandbox downloads. Each failure
gets a code (`logged-out`, `challenge`, `http`, `gone`, `network`) that
`extension/panel-entry.js` (`explain`) turns into a message and a next step. When ChatGPT
changes an endpoint, update both, and the matching scenario in the `errors` test
(`tools/test-extension.js`).

Generated files (`sandbox:` links) are fetched with `GET …/interpreter/download?download_intent=false&message_id=…&sandbox_path=…`,
then the `download_url` it returns. ChatGPT answers the lookup with 404 "File not available" unless the
request carries `x-openai-web-frontend: codex_webview` (the value its own page sends; checked live
2026-12-13, other `x-openai-*` headers made no difference). The file itself can still be refused
later (404) once ChatGPT no longer keeps it. A failure reports its step (`lookup` or `file`) and HTTP
status in `manifest.json`; `test/check-download.js` covers both. If generated files fail again, compare
the headers of a click in ChatGPT's Network tab with `FRONTEND` in `extension/content.js` (names and
status only: never copy tokens).

## Dependencies

| Package | Used for | Notes |
| --- | --- | --- |
| `mermaid` | Diagrams in `chat.html` | ~5.7 MB; shipped as `assets/mermaid.min.js` only when a chat has diagrams |
| `temml` | LaTeX → MathML | |
| `@highlightjs/cdn-assets` | Code highlighting | |
| `lucide-static` | Icons in UI elements | Only the icons a chat uses are inlined |
| `fflate` | Zip in the side panel | |
| `acorn` | Endless-loop guard (parses model code) | |
| `esbuild`, `playwright` | Build, tests | Dev only |

To update: `npm outdated`, update one package at a time, `npm test`, then export a real chat that
uses it (diagrams for mermaid, math for temml) and look at it. A new major version of mermaid or
temml can change rendering. Keep `THIRD_PARTY_NOTICES.txt` (in `tools/build-extension.js`) in
step with what is bundled.

## GitHub and the org rules

The Tazzat-Lab organization applies these to every repo, including this one:

- **Actions must be pinned to full commit SHAs.** To update an action, resolve the new tag with
  `gh api repos/<owner>/<action>/commits/<tag> -q .sha` and keep the version in the comment
  (`# v7.0.1`). A tag like `@v7` fails the run.
- **`version-tags-admin-only`:** only admins can create, move or delete `v*` tags. This is why the
  release workflow drafts a release and an admin publishes it (RELEASING.md).
- **`main`** can't be force-pushed or deleted.

CI artifacts (the zip of each run) expire after 30 days; releases are permanent.

## Repository status and open decisions

- The repository is **private** and the licence is **UNLICENSED** (no licence chosen).
- **Before making it public:**
  - **Name.** OpenAI's brand guidelines don't allow "GPT"/"ChatGPT" in product names, so rename
    the extension and add "Not affiliated with OpenAI".
  - **Licence.** Choose one; MIT fits the bundled libraries.
  - **History.** Rewrite the commits, which carry a personal email address as author, to a
    GitHub no-reply address.
  - **Risk to note in the README.** OpenAI's Terms of Use forbid "automatically or programmatically
    extracting data or Output". Exporting your own chats this way is a grey area.
- **Chrome Web Store:** not planned yet (RELEASING.md, "Later").
