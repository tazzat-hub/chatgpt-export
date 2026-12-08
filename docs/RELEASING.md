# Releasing

GitHub builds, tests and publishes every release. Nothing is built on a laptop for a release.

## What happens automatically

| When | Workflow | Result |
| --- | --- | --- |
| Any pull request | `CI` (`.github/workflows/ci.yml`) | Tests run. The packaged extension `chatgpt-export-<version>.zip` is attached to the run as an artifact (30 days). If the PR sets a new version, CI also checks that `CHANGELOG.md` has a section for it. |
| Merge (push) to `main` | `CI`, same workflow | Same as above. If the `package.json` version has no release yet, the `release` job then publishes release `vX.Y.Z`: tag on the merged commit, that version's `CHANGELOG.md` section as notes, the tested zip and `SHA256SUMS.txt`. |

A merge that keeps the version only produces the artifact. Releasing is a version bump.

The tests need no ChatGPT account. CI runs `npm test` with these steps:

1. **Fixtures.** `test/fixtures/*.json` must match `make-demo.js`. They are invented chats, never
   real ones.
2. **CLI export and viewer checks.** These cover the interactive UI, charts, Mermaid, math, the
   version switcher, and the broken-code cases (endless loops, errors, invalid diagrams).
3. **Extension build and end-to-end tests** in Chromium:
   - the extension's output matches the CLI byte for byte;
   - save to a folder;
   - the toolbar flow with a fake ChatGPT tab (downloads);
   - error scenarios: logged out, chat not found, security check, closed tab, rate limit with
     retry, a deleted file with "Retry failed downloads", and bad input files.

Releases `v0.x` are marked as pre-releases.

## Versioning

- SemVer tags `vX.Y.Z`, equal to `package.json` `version`. The build copies it into
  `manifest.json`.
- MAJOR: the export folder layout changes in a way that breaks tools reading it.
- MINOR: new content exported, new viewer features.
- PATCH: fixes.

## Cutting a release

Do the version bump in the pull request that should be released (or in its own small PR):

1. In `CHANGELOG.md`, move the entries under `## Unreleased` into a new section,
   `## X.Y.Z — YYYY-MM-DD`.
2. Set `"version": "X.Y.Z"` in `package.json`, then run `npm install --package-lock-only` so the lock
   file matches.
3. Optional: update the screenshots with `npm run screenshots`.
4. Check the notes locally: `node tools/release-notes.js vX.Y.Z` prints what the release will say.
5. Merge. The `release` job of the CI run on `main` publishes the release; it appears under
   Releases with `chatgpt-export-X.Y.Z.zip` and `SHA256SUMS.txt`.

There is no tag to push by hand: the release job creates `vX.Y.Z` on the merged commit.

If the release job fails, fix the cause and re-run the failed job from the run page. If the fix
needs code changes, merge them: the next CI run on `main` releases the same version, because
it still has no release. A tag `vX.Y.Z` left on an older commit blocks that (the job says so);
delete it first with `git push origin :refs/tags/vX.Y.Z`.

## Installing a release

Download the zip from the release and unzip it. In Chrome, open `chrome://extensions`, turn on
**Developer mode** and click **Load unpacked** on the unzipped folder. To update, replace the folder
contents and click the reload icon on the extension card.

## Later (not set up)

- **Chrome Web Store.** Not needed yet. When it is:
  1. Create a developer account.
  2. Add a `publish` job that uploads the same zip with the Chrome Web Store API (client ID,
     secret and refresh token as repository secrets).
  3. Write a privacy policy for the store listing: the extension reads chats from chatgpt.com and
     writes only to the user's disk.
- **Signed `.crx` for self-hosting.** Only needed for installs outside the store via enterprise
  policy.

Actions are pinned to full commit SHAs (the Tazzat-Lab org requires it). To update one, resolve the new
tag with `gh api repos/<owner>/<action>/commits/<tag> -q .sha` and keep the version in the comment.
