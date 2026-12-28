# Agent instructions

Chat Archive, a Chrome extension (MV3) that exports a ChatGPT chat to a folder: `chat.html` for
people, `chat.md` for coding agents. Read these before changing anything:

- [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md): setup, commands, where things live, tests, rules.
- [docs/how-it-works.md](docs/how-it-works.md): ChatGPT's data format, export folder, design.
- [docs/MAINTENANCE.md](docs/MAINTENANCE.md): what breaks over time and how to fix it.
- [docs/RELEASING.md](docs/RELEASING.md): versioning and the release pipeline.

## Hard rules

- **No real chat data in the repo**: not in fixtures, screenshots, tests, commits, issues or PR
  text. Test data is invented (`test/fixtures/make-demo.js`). Exports, payloads and cookie files
  stay outside the checkout.
- **Never print or commit credentials.** That includes session cookies and bearer tokens used by
  `tools/test-extension.js online`.
- **Never run `npm run export` or anything in `spike/` on a chat from somebody else.** They run the
  chat's code on this computer with all your rights: Node's `vm` is no sandbox. Read such a file
  as text and build an invented example.
- **Model-generated code never runs in the side panel or the content script:** only in the
  extension's `sandbox.html` and in the export. In `chat.html`, HTML apps run in sandboxed
  iframes; cards, sliders and forms run in the page itself.
- **`chat.html` must not contact anything by itself.** Known exceptions, named in
  [docs/PRIVACY.md](docs/PRIVACY.md): pictures from the web and code GPT wrote. Add no others.
- **No data leaves the computer.** The extension contacts only chatgpt.com and OpenAI's
  file servers (`images.openai.com`, `*.oaiusercontent.com`), the hosts in the manifest. No
  analytics, telemetry, error reporting or other servers; no new host permissions. A change that
  would break this needs the owner's decision and an update of
  [docs/PRIVACY.md](docs/PRIVACY.md), the README and the panel note.
- **The product name is "Chat Archive".** OpenAI's brand rules don't allow "ChatGPT" or "GPT" in
  it; use "ChatGPT" only to describe the site ("works with ChatGPT"). The repository, package,
  CLI and `chatgpt-export-<version>.zip` keep their old name (workflows depend on the zip name).
- **GitHub Actions are pinned to full commit SHAs** (project rule).
- **Don't create `v*` tags** (ruleset: admins only). Releases are drafted by CI, then an admin
  publishes them.

## Before you finish

- `npm test` passes (8 steps). If you changed `test/fixtures/make-demo.js`, run `npm run fixtures`
  and commit the result.
- User-visible change: add a line under `## Unreleased` in `CHANGELOG.md`.
- A new library, permission or host is documented (DEVELOPMENT.md, "Rules").
- Commits use Conventional Commit prefixes (`feat:`, `fix:`, `docs:`, `ci:`, `chore:`). Branch
  from `stage` and open a pull request into `stage`, never into `main`; only `stage` → `main`
  pull requests release ([docs/RELEASING.md](docs/RELEASING.md), "Branches").
