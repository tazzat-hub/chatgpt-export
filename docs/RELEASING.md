# Releasing

GitHub builds, tests and drafts every release; an admin publishes it with one click. Nothing is
built on a laptop for a release.

## Branches

```
feat/… ──PR (squash)──▶ stage ──PR (merge commit)──▶ main ──▶ draft release ──▶ admin publishes
```

- **Feature branches** start from `stage` and open a pull request into `stage`. Squash-merge
  them once CI is green and the maintainer has approved (MAINTENANCE.md, "GitHub rules").
  Only an admin merges into `stage` and `main`.
- **`stage`** collects the next release. The pull request `stage` → `main` builds the extension
  zip as a CI artifact, so the combined changes can be tried in Chrome before they reach `main`.
- **`main`** only receives pull requests from `stage` (CI fails any other pull request into
  `main`). Merge them with **Create a merge commit**, not squash: a squash would leave `stage`
  with commits `main` doesn't have, and the next `stage` → `main` pull request would conflict.
- **Fixes** follow the same path: branch from `stage`, pull request into `stage`, then `stage` →
  `main`.

## What happens automatically

| When | Workflow | Result |
| --- | --- | --- |
| Any pull request | `CI` (`.github/workflows/ci.yml`) | Tests run. The packaged extension `chatgpt-export-<version>.zip` is attached to the run as an artifact (30 days). It runs again when the title, the text or the target changes, so `flow` can't be passed by pointing a pull request at `main` later. If the PR sets a new version, CI also checks that `CHANGELOG.md` has a section for it. A pull request into `main` from any branch but `stage` fails the `flow` job. |
| Merge (push) to `stage` | none | The pull request was tested. The next pull request tests the combined changes, at the latest the one into `main`. |
| Merge (push) to `main` | `CI`, same workflow | Tests and the zip artifact. If the `package.json` version has no published release yet, the `release` job then drafts release `vX.Y.Z` for the merged commit: that version's `CHANGELOG.md` section as notes, the tested zip and `SHA256SUMS.txt`. |
| Merge (push) to `main`, public repository only | `Pages` (`.github/workflows/pages.yml`) | Builds the site with `tools/demo-site.js` (landing page, interactive side panel, the demo chat's export, and `privacy.html`, the Store's privacy policy URL) and deploys it to GitHub Pages. Skipped while the repository is private. |
| An admin clicks **Publish release** on the draft | none | GitHub creates tag `vX.Y.Z` on the merged commit and the release goes live. |

A merge that keeps the version only produces the artifact. Releasing is a version bump.

**Why a draft:** the ruleset `version-tags-admin-only` lets only admins create `v*` tags
(MAINTENANCE.md, "GitHub rules"), so the workflow can't create the tag. A draft has no tag until it is
published, and publishing creates the tag as the admin who clicks.

The tests need no ChatGPT account. CI runs `npm test` with these steps:

1. **Fixtures.** `test/fixtures/*.json` must match `make-demo.js`. They are invented chats, never
   real ones.
2. **CLI export, Pages site and viewer checks.** These cover the interactive UI, charts, Mermaid,
   math, the version switcher, and the broken-code cases (endless loops, errors, invalid diagrams),
   plus the Pages site: the privacy policy, the landing page and every side panel demo scenario.
3. **Extension build and end-to-end tests** in Chromium:
   - the extension's output matches the CLI byte for byte;
   - save to a folder;
   - the side panel with a fake ChatGPT tab: chat picker, overview, Prepare, Cancel, saving;
   - error scenarios: logged out, chat not found, security check, closed tab, no ChatGPT tab, rate
     limit with retry, a deleted file with "Retry failed downloads", and bad input files.

A version with a SemVer suffix (`0.2.0-beta.1`) becomes a pre-release; any other version becomes
the latest release.

## Versioning

- SemVer tags `vX.Y.Z`, equal to `package.json` `version`. The build copies it into
  `manifest.json`.
- MAJOR: the export folder layout changes in a way that breaks tools reading it.
- MINOR: new content exported, new viewer features.
- PATCH: fixes.

## Cutting a release

When `stage` holds everything for the release and has been tried in Chrome (`npm run build` on a
`stage` checkout, or the zip from the CI run on the pull request of step 3, before its merge):

1. Open a small pull request into `stage` with the version bump:
   - in `CHANGELOG.md`, move the entries under `## Unreleased` into a new section,
     `## X.Y.Z — YYYY-MM-DD`;
   - set `"version": "X.Y.Z"` in `package.json`, then run `npm install --package-lock-only` so the
     lock file matches;
   - optional: update the screenshots with `npm run screenshots`;
   - run `npm run store-screenshots` and commit `docs/store/`: the hero and marquee show the
     version from `package.json` (see "Store and README images");
   - check the notes locally: `node tools/release-notes.js vX.Y.Z` prints what the release will say.
2. Squash-merge it into `stage`.
3. Open the release pull request `stage` → `main`
   (`gh pr create --base main --head stage --title "release: vX.Y.Z"`) and merge it with
   **Create a merge commit** (`gh pr merge --merge`). The `release` job of the CI run on `main`
   drafts the release (the run summary links to it).
4. On the Releases page, open the draft, check the notes and files (`chatgpt-export-X.Y.Z.zip`,
   `SHA256SUMS.txt`), and click **Publish release**. Or from a terminal:
   `gh release edit vX.Y.Z --draft=false`.

There is no tag to push by hand: publishing creates `vX.Y.Z` on the merged commit.

Until the draft is published, every merge to `main` replaces it with a draft for the newer
commit, so the draft always holds the latest tested build of that version. If the release job
fails, fix the cause and re-run the failed job from the run page, or merge the fix (through
`stage`). A tag
`vX.Y.Z` left on an older commit blocks the job (it says so); an admin deletes it with
`git push origin :refs/tags/vX.Y.Z`.

## Store and README images

`docs/store/` holds the Chrome Web Store images, which the README also shows:
`screenshot-1.png` to `screenshot-5.png` (1280×800), `promo-small.png` (440×280) and
`promo-marquee.png` (1400×560), all 24-bit PNG without alpha as the Store requires. Regenerate
them with:

```sh
npm run store-screenshots
```

It builds the extension and the demo site, then fills the templates in `store/templates/` with the
real side panel (the fake-tab gallery of `tools/test-extension.js`, demo chat, light theme) and
the demo chat's `chat.html` (dark), and checks each image's size and format. Run it after a
version bump (the hero and marquee show the version), and after a change to the side panel or
`chat.html` that the images show. Look at every image before committing: real UI visible, nothing
cut through a line of text, no focus rings.

- **Copy and layout** are in the templates (plain HTML, one `store.css`). They were rebuilt from the
  Stitch project "Chrome Extension Store Templates" (screens 0001-0007); keep the `data-slot`
  names, which the script fills. Which panel screen goes in which slot is the `IMAGES` list in
  `tools/store-screenshots.js`.
- **Offline:** the templates load only local files (fonts in `store/fonts/`, OFL); the script fails
  if one tries the network.
- **Where the images go in the Store:** [CHROME-WEB-STORE.md](CHROME-WEB-STORE.md).

## Installing a release

Download the zip from the release and unzip it. In Chrome, open `chrome://extensions`, turn on
**Developer mode** and click **Load unpacked** on the unzipped folder. To update, replace the folder
contents and click the reload icon on the extension card.

## Making the repository public

Only on the owner's decision. Then, as an admin:

1. Settle the open items in MAINTENANCE.md ("Repository status and open decisions").
2. `gh repo edit tazzat-hub/chatgpt-export --visibility public --accept-visibility-change-consequences`
3. Apply the rulesets (the free plan enforces them only on public repositories):
   `for f in .github/rulesets/*.json; do gh api repos/tazzat-hub/chatgpt-export/rulesets --input "$f"; done`
4. Turn on secret scanning and push protection:
   `gh api -X PATCH repos/tazzat-hub/chatgpt-export --input` a file with
   `{"security_and_analysis":{"secret_scanning":{"status":"enabled"},"secret_scanning_push_protection":{"status":"enabled"}}}`.
5. Turn on GitHub Pages from Actions: `gh api -X POST repos/tazzat-hub/chatgpt-export/pages -f build_type=workflow`,
   then run the **Pages** workflow (Actions → Pages → Run workflow). The README's live demo
   link (`https://tazzat-hub.github.io/chatgpt-export/`) works from then on.
6. Check: `gh api repos/tazzat-hub/chatgpt-export/rulesets` lists six rulesets.

## Later (not set up)

- **Chrome Web Store.** Not needed yet. Store uploads don't run from this repository: the private
  `Tazzat-Lab/extension-publishing` repository fetches the released zip as data, verifies its
  checksum and submits it, with keyless Google authentication (as for Stitch Orchestrator). Use
  [PRIVACY.md](PRIVACY.md) as the privacy policy for the store listing. What to enter in the
  listing, the images and the permission justifications: [CHROME-WEB-STORE.md](CHROME-WEB-STORE.md).
- **Signed `.crx` for self-hosting.** Only needed for installs outside the store via enterprise
  policy.

Actions are pinned to full commit SHAs (a project rule, MAINTENANCE.md "GitHub rules"). To update one,
resolve the new tag with `gh api repos/<owner>/<action>/commits/<tag> -q .sha` and keep the version
in the comment.
