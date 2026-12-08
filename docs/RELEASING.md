# Releasing

GitHub builds, tests and drafts every release; an admin publishes it with one click. Nothing is
built on a laptop for a release.

## Branches

```
feat/… ──PR (squash)──▶ stage ──PR (merge commit)──▶ main ──▶ draft release ──▶ admin publishes
```

- **Feature branches** start from `stage` and open a pull request into `stage`. Squash-merge
  them once CI is green.
- **`stage`** collects the next release. Every push to it builds the extension zip as a CI
  artifact, so the combined changes can be tried in Chrome before they reach `main`.
- **`main`** only receives pull requests from `stage` (CI fails any other pull request into
  `main`). Merge them with **Create a merge commit**, not squash: a squash would leave `stage`
  with commits `main` doesn't have, and the next `stage` → `main` pull request would conflict.
- **Fixes** follow the same path: branch from `stage`, pull request into `stage`, then `stage` →
  `main`.

## What happens automatically

| When | Workflow | Result |
| --- | --- | --- |
| Any pull request | `CI` (`.github/workflows/ci.yml`) | Tests run. The packaged extension `chatgpt-export-<version>.zip` is attached to the run as an artifact (30 days). If the PR sets a new version, CI also checks that `CHANGELOG.md` has a section for it. A pull request into `main` from any branch but `stage` fails the `flow` job. |
| Merge (push) to `stage` | `CI`, same workflow | Tests and the zip artifact. No release. |
| Merge (push) to `main` | `CI`, same workflow | Tests and the zip artifact. If the `package.json` version has no published release yet, the `release` job then drafts release `vX.Y.Z` for the merged commit: that version's `CHANGELOG.md` section as notes, the tested zip and `SHA256SUMS.txt`. |
| An admin clicks **Publish release** on the draft | none | GitHub creates tag `vX.Y.Z` on the merged commit and the release goes live. |

A merge that keeps the version only produces the artifact. Releasing is a version bump.

**Why a draft:** the Tazzat-Lab org ruleset `version-tags-admin-only` lets only admins create `v*`
tags in every org repo, so the workflow can't create the tag. A draft has no tag until it is
published, and publishing creates the tag as the admin who clicks.

The tests need no ChatGPT account. CI runs `npm test` with these steps:

1. **Fixtures.** `test/fixtures/*.json` must match `make-demo.js`. They are invented chats, never
   real ones.
2. **CLI export and viewer checks.** These cover the interactive UI, charts, Mermaid, math, the
   version switcher, and the broken-code cases (endless loops, errors, invalid diagrams).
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

When `stage` holds everything for the release and has been tried in Chrome (the zip from the
latest CI run on `stage`, or `npm run build` on a `stage` checkout):

1. Open a small pull request into `stage` with the version bump:
   - in `CHANGELOG.md`, move the entries under `## Unreleased` into a new section,
     `## X.Y.Z — YYYY-MM-DD`;
   - set `"version": "X.Y.Z"` in `package.json`, then run `npm install --package-lock-only` so the
     lock file matches;
   - optional: update the screenshots with `npm run screenshots`;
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

## Installing a release

Download the zip from the release and unzip it. In Chrome, open `chrome://extensions`, turn on
**Developer mode** and click **Load unpacked** on the unzipped folder. To update, replace the folder
contents and click the reload icon on the extension card.

## Later (not set up)

- **Chrome Web Store.** Not needed yet. When it is:
  1. Create a developer account.
  2. Add a `publish` job that uploads the same zip with the Chrome Web Store API (client ID,
     secret and refresh token as repository secrets).
  3. Use [PRIVACY.md](PRIVACY.md) as the privacy policy for the store listing.
- **Signed `.crx` for self-hosting.** Only needed for installs outside the store via enterprise
  policy.

Actions are pinned to full commit SHAs (the Tazzat-Lab org requires it). To update one, resolve the new
tag with `gh api repos/<owner>/<action>/commits/<tag> -q .sha` and keep the version in the comment.
