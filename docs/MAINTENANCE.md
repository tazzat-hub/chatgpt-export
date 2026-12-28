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

1. **Get the payload.** Export a chat **of your own** that shows the fault, and keep it outside the
   repo. From a reporter, ask for the panel's **Copy error details** and a description.
   **Never run `npm run export` or anything in `spike/` on a chat from somebody else:** they run the
   chat's code on your computer with all your rights, and Node's `vm` is no sandbox. If a reporter
   sends a `conversation.json`, read it as text, build an invented example of the same shape
   (step 4) and go on with that.
2. **Reproduce without the browser,** with your own chat or the invented one:
   `npm run export -- <outDir> <raw.json>`, then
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

## GitHub rules

The repository lives in the `tazzat-hub` organization. Its rules are repository rulesets, kept as
JSON in [`.github/rulesets/`](../.github/rulesets/):

| Ruleset | Effect |
| --- | --- |
| `main-required-pr-and-ci` | Changes reach `main` only by pull request, merged with a merge commit, after the `flow` and `test` checks pass. `flow` fails any pull request into `main` that doesn't come from `stage`. |
| `main-maintainer-review` | A code owner (`.github/CODEOWNERS`) approves pull requests into `main`, and only admins can merge into `main` (restrict updates). Admins bypass both in the pull request, so a member's approved pull request still waits for an admin to merge it. |
| `release-branch-no-force-push-no-delete` | `main` can't be force-pushed or deleted. |
| `stage-required-pr-and-ci` | Changes reach `stage` only by squash-merged pull request after `test` passes; `stage` can't be force-pushed or deleted. |
| `stage-maintainer-review` | A code owner approves every pull request into `stage`, Dependabot's included, and only admins can merge into `stage` (restrict updates). Admins bypass both in the pull request. |
| `version-tags-admin-only` | Only admins create, move or delete `v*` tags. This is why the release workflow drafts a release and an admin publishes it (RELEASING.md). |

Why the admin bypass: GitHub never lets the author of a pull request approve it, and the
maintainer opens most pull requests (agents push as the maintainer). The bypass is limited to
pull requests, so nobody, admins included, can push directly to `main` or `stage`, and the CI
rulesets (`*-required-pr-and-ci`) have no bypass at all. A member without admin rights needs the
maintainer to merge their pull requests; they can never merge into `stage` or `main` themselves.

`tazzat-hub` is on GitHub's free plan, which enforces rulesets only on public repositories. This
one is public, so they are applied.

Project rules that no setting enforces:

- **Actions are pinned to full commit SHAs.** To update an action, resolve the new tag with
  `gh api repos/<owner>/<action>/commits/<tag> -q .sha` and keep the version in the comment
  (`# v7.0.1`). Nothing proposes these updates: look when CI warns about an old action. Security
  updates of packages come as pull requests from Dependabot against `main`, where `flow` stops
  them: make the same change in `stage`.

CI artifacts (the zip of each run) expire after 30 days; releases are permanent.

## Repository status and open decisions

- The repository is **public** in `tazzat-hub`, licensed under **Apache-2.0**. Its history was
  rewritten so that every commit carries a GitHub no-reply address. The earlier private repository
  `Tazzat-Lab/chatgpt-export` keeps the original history.
- **Settled:**
  - **Name.** OpenAI's brand guidelines don't allow "GPT"/"ChatGPT" in a product name, so the
    extension is called **Chat Archive** (manifest `name` and `short_name`, side panel, README,
    release title). "ChatGPT" appears only to say which site it works with. The repository,
    `package.json` name, CLI and release zip (`chatgpt-export-<version>.zip`) keep the old name:
    the CI and release workflows depend on the zip name.
  - **Not affiliated with OpenAI.** Stated in the README, PRIVACY.md and the manifest description.
  - **Terms of Use.** OpenAI's Terms of Use forbid "automatically or programmatically extracting
    data or Output". The README ("OpenAI's Terms of Use") says exporting your own chats this way
    is a grey area and leaves the decision to users.
  - **Generated-file header.** Downloading generated files sends `x-openai-web-frontend:
    codex_webview` (see "Fetching and login"), the value ChatGPT's own page sends. PRIVACY.md and
    the README's "Privacy" section say so.
- **Chrome Web Store:** not planned yet (RELEASING.md, "Later"). The listing worksheet is ready in
  [CHROME-WEB-STORE.md](CHROME-WEB-STORE.md), with its open points (privacy policy page, icon
  color, remote-code answer).
