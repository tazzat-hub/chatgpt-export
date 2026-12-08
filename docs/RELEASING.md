# Releasing

GitHub builds, tests and publishes every release. Nothing is built on a laptop for a release.

## What happens automatically

| When | Workflow | Result |
| --- | --- | --- |
| Push to `main`, any pull request | `CI` (`.github/workflows/ci.yml`) | Tests run. The packaged extension `chatgpt-export-<version>.zip` is attached to the run as an artifact (30 days). |
| Push a tag `vX.Y.Z` | `Release` (`.github/workflows/release.yml`) | Checks the tag against `package.json` and `CHANGELOG.md`, runs CI, then publishes a GitHub release with the zip and `SHA256SUMS.txt`. |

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

1. Make sure `main` is green in Actions.
2. In `CHANGELOG.md`, move the entries under `## Unreleased` into a new section,
   `## X.Y.Z — YYYY-MM-DD`.
3. Set `"version": "X.Y.Z"` in `package.json`, then run `npm install --package-lock-only` so the lock
   file matches.
4. Optional: update the screenshots with `npm run screenshots`.
5. Commit and tag:

   ```sh
   node tools/release-notes.js vX.Y.Z      # checks version + changelog, prints the notes
   git commit -am "chore(release): vX.Y.Z"
   git tag -a vX.Y.Z -m "vX.Y.Z"
   git push origin main vX.Y.Z
   ```

6. Watch the `Release` run in Actions. The release appears under Releases with
   `chatgpt-export-X.Y.Z.zip` and `SHA256SUMS.txt`.

If the release run fails, fix the cause on `main`, then move the tag:
`git tag -d vX.Y.Z && git push origin :refs/tags/vX.Y.Z`, tag again and push.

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
