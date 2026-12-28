# Development

How to set up, change and test the extension. Internals and the ChatGPT data format:
[how-it-works.md](how-it-works.md). Releases: [RELEASING.md](RELEASING.md). Keeping it working
over time: [MAINTENANCE.md](MAINTENANCE.md).

## Setup

Needs Node 24 (what CI uses) and npm.

```sh
npm install
npx playwright install chromium     # the browser the tests drive
npm test                            # everything CI runs; ~1-2 minutes
```

## Commands

| Command | What it does |
| --- | --- |
| `npm test` | All checks CI runs (`test/run.js`, 8 steps, below). |
| `npm run build` | Bundles the extension into `dist/extension` (esbuild). |
| `npm run build:zip` | Same, plus `dist/chatgpt-export-<version>.zip` (the release package). |
| `npm run fixtures` | Regenerates `test/fixtures/*.json` from `test/fixtures/make-demo.js`. |
| `npm run export -- <outDir> <raw.json>...` | CLI export of saved payloads, no downloads. |
| `npm run demo-site` | Builds the Pages site in `.screens/site` (it builds the extension first): the landing page `index.html` (from `site/`), the interactive side panel in `demo/` (`tools/panel-demo.js`), the demo chat's export (`chat.html`, `chat.md`, …) and `privacy.html`, the privacy policy rendered from `docs/PRIVACY.md` by `tools/privacy-page.js` (the Chrome Web Store's privacy policy URL). Serve the folder over HTTP to try it (the panel demo needs it), or run `node test/check-site.js .screens/site --shots .screens/review` for screenshots. CI deploys the same site to GitHub Pages. |
| `npm run screenshots` | Regenerates `docs/screenshots/` from the demo chat: `chat.html` and the side panel, each in light and dark (the README picks one by the reader's theme). Builds the extension first. |
| `npm run store-screenshots` | Regenerates `docs/store/`: the Chrome Web Store screenshots and promo tiles (also the README hero and gallery), from `store/templates/` filled with the real side panel and the demo chat. Builds the extension and the demo site first. See RELEASING.md, "Store and README images". |
| `npm run icons` | Regenerates `extension/icons/*.png` (the indigo archive box of the panel; 16 and 32 drawn on the pixel grid) from the SVG in `tools/make-icons.js`. |
| `npm run build && node tools/test-extension.js gallery <outDir> test/fixtures/edge.json` | Screenshots of every side panel screen, light and dark (design review). |

## Try a change in Chrome

1. `npm run build`.
2. `chrome://extensions` → Developer mode → **Load unpacked** → `dist/extension`. Once only; after
   that, rebuild and click the reload icon on the extension card.
3. Reload any open chatgpt.com tab after reloading the extension, so it gets the new content
   script (the panel also injects it into tabs opened before install).
4. Click the toolbar button: the side panel opens. Its **Log** (bottom of the panel) and its
   DevTools (right-click in the panel → Inspect) show what happened; the sandbox page is a separate
   frame there. The same page also opens in a tab at `chrome-extension://<id>/panel.html`.

## Where things live

| Change | Files |
| --- | --- |
| What gets exported, folder layout, `chat.md` | `core/export-core.js`, `core/source-md.js`, `core/resolve.js` |
| UI element trees, outlines, SVG | `core/dil-tree.js`; loop guard `core/guard.js` |
| How `chat.html` looks and behaves | `renderer/` (`chat.js`, `controls.js`, `runtime.js`, `markdown.js`, `viewer.css`) |
| Fetching from ChatGPT, downloads | `extension/content.js` |
| Side panel: picker, overview, steps, errors, retries, saving | `extension/panel-entry.js`, `panel.html`, `panel.css` (all styling) |
| Toolbar button (opens the side panel), permissions | `extension/background.js`, `extension/manifest.json` |
| Bundling, bundled libraries, licence notices | `tools/build-extension.js` |
| Store and README images | `store/templates/` (HTML + `store.css`), `store/fonts/` (Inter, JetBrains Mono, OFL), `tools/store-screenshots.js` → `docs/store/` |
| Pages site: landing page, panel demo and its scenarios | `site/` (`index.html`, `site.css`, `site.js`), `tools/demo-site.js`, `tools/panel-demo.js`; the fake ChatGPT tab shared with the tests: `tools/fake-chatgpt-tab.js` |

`core/` has no file system or browser dependency: the Node CLI (`tools/export.js`) and the
extension's sandbox page run the same code, and the tests check that both produce the same files.

## Tests

`npm test` runs these steps (`test/run.js`); none needs a ChatGPT account:

1. **Fixtures up to date.** `test/fixtures/demo.json` and `edge.json` must equal what
   `make-demo.js` generates.
2. **CLI export** of both fixtures, and the Pages site: its `privacy.html` must contain every line of
   `docs/PRIVACY.md` and load nothing from the network (`test/check-privacy.js`); served over HTTP,
   the landing page and every side panel demo scenario work with no request outside the site, no
   page error and no CSP violation, "Ready to save" builds the real export and saves it as a zip,
   and the theme button reaches the panel (`test/check-site.js`). A change to `panel.html` that the
   demo can't follow fails `tools/panel-demo.js` itself.
3. **Viewer checks** (`test/check-viewer.js`): opens each `chat.html` offline in Chromium and checks
   UI, charts, Mermaid, math, the version switcher, the broken-code cases, no network requests.
4. **Extension build** (with the zip).
5. **Offline:** the sandbox page's CSP still lets it evaluate code but blocks fetch and images;
   export from a file in the panel; the zip equals the CLI output byte for byte; save
   to folder, the folder row, Reset.
6. **Mock, demo** and 7. **mock, edge cases:** the side panel with a fake ChatGPT tab that serves
   the payload, recent chats and file contents: picker, nothing fetched before a chat is chosen,
   overview counts, Prepare, downloads, chunking, final export.
8. **Errors:** logged out (and Copy error details without the chat id), chat not found, security
   check, closed tab, recent chats while logged out, no ChatGPT tab ("Open ChatGPT"), rate limit with
   retry, Cancel, deleted file with "Retry failed downloads", bad input files.

Run one part on its own: `node tools/test-extension.js <offline|mock|errors> <workDir> test/fixtures/demo.json`
(after `npm run build`), or `node test/check-viewer.js <dir with exported chats>`.

### Adding a test case

Test data is invented, never copied from a real chat. To cover a new kind of content or a bug:

1. Add it to `test/fixtures/make-demo.js` (`demo.json` for normal content, `edge.json` for broken
   or hostile content), in the same shape ChatGPT returns (see how-it-works.md).
2. `npm run fixtures`, then add a check in `test/check-viewer.js` or `tools/test-extension.js`.
3. Commit the regenerated fixtures with the change; step 1 fails otherwise.

If the screenshots show the changed area, run `npm run screenshots` and commit them.

### Checking against real chats (local only)

CI can't log in to ChatGPT. Before a release that touches fetching or the format, check a few real
chats by hand:

- **In the browser:** load the built extension, export chats with uploads, generated files, UI
  elements, Mermaid and math, and open `chat.html` and `chat.md`.
- **Scripted:** `node tools/test-extension.js online <workDir> <cookies.json> <conversationId>...`
  picks each chat from "Open tabs" in the panel and exports it. `cookies.json` is a Playwright cookie list from a
  logged-in chatgpt.com session; delete it afterwards. Set `UA` to your browser's user agent if
  ChatGPT shows a security check.
- **Audits on exported folders:** `node tools/check-html.js <chatFolder>...` (page errors, failed
  UI, broken images, network requests), `node spike/md-audit.js <chatFolder>...` (leftover ChatGPT
  tags, broken links in `chat.md`), `node spike/math-mermaid-audit.js <chatFolder>...` (diagrams
  drawn, math spans).
- **CLI on a saved payload of your own:** `npm run export -- <outDir> <raw.json>`, where `raw.json` is
  `{ "<conversationId>": { "body": <conversation.json of an export> } }`. Fast for iterating on
  `core/` and `renderer/` without the browser; files are not downloaded. Never on a chat from
  somebody else (Rules, below).

Keep `<workDir>`, cookies and exported chats **outside the repository**. They contain private chat
data and a session that can act as you.

## Rules

- **No real chat data in the repo**: not in fixtures, screenshots, tests, commit messages or issues.
- **Never run `npm run export` or anything in `spike/` on a chat from somebody else.** They run the
  chat's code in Node with all your rights: `vm` is no sandbox, and some scripts don't even use it.
  Read such a file as text and build an invented example.
- **Model code never runs in the content script or the side panel page.** It runs in the
  extension's `sandbox.html` and in the export. The manifest's `content_security_policy.sandbox`
  lets `sandbox.html` run only its packaged scripts plus `eval`/`new Function`, and blocks every
  fetch, image, frame and form: the export core needs no network there. In `chat.html`, HTML apps
  run in sandboxed iframes; cards, sliders and forms run in the page itself, next to the chat. An
  app's own file, `ui/NNN-app-N.html`, runs without a frame when somebody opens it.
- **`chat.html` works offline:** every library it needs is inlined or shipped next to it, and the
  viewer contacts nothing by itself. Pictures from the web and code GPT wrote can (PRIVACY.md).
- **No data leaves the computer:** the extension contacts only chatgpt.com and OpenAI's file
  servers (the manifest's host permissions; don't add hosts); no analytics, telemetry or error
  reporting. What users are promised is
  in [PRIVACY.md](PRIVACY.md); keep it true.
- **New bundled library:** add its licence to `THIRD_PARTY_NOTICES.txt` in
  `tools/build-extension.js`, and only use licences compatible with open source (MIT, ISC, BSD,
  Apache-2.0).
- **New permission or host:** explain why in how-it-works.md ("Permissions").

## Workflow

- Branch from `stage` and open a pull request into `stage`; CI must be green to merge (squash).
- Try the combined changes from `stage` before a release: the zip artifact of the CI run on the
  pull request `stage` → `main`, or `npm run build` on a `stage` checkout.
- A release is a pull request `stage` → `main`, merged with a merge commit. CI fails pull requests
  into `main` from any other branch. `main` can't be force-pushed or deleted (repository ruleset). Details:
  [RELEASING.md](RELEASING.md).
- Commit messages use Conventional Commit prefixes: `feat:`, `fix:`, `docs:`, `ci:`, `chore:`.
- User-visible changes get a line under `## Unreleased` in `CHANGELOG.md`.
