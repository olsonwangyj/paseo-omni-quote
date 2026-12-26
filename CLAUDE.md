# CLAUDE.md — OmniQuote (`paseo-omni-quote`)

Project guidelines, verification steps, and release automation rules for Claude Code and AI agents working on `paseo-omni-quote` (plugin ID: `omni-quote`). Kept in sync with `AGENTS.md`.

## Architecture & Cross-Platform Isolation

OmniQuote runs across Paseo desktop, web, iOS, and Android from one shared codebase:

- `shared/` — Pure TypeScript + Zod helpers (`format.ts`, `quote-message.ts`, `quote-draft.ts`, `annotation.ts`, `settings.ts`). Zero React, React Native, or DOM imports.
- `index.server.ts` — Host-scoped settings (`omni-quote`) and attachment source RPC.
- `index.client.tsx` & `client/` — Pure React Native primitives (`View`, `Text`, `Pressable`, `ScrollView`, `TextInput`) styled exclusively with Paseo's `theme.colors`, `theme.fontSize`, and `layout.compact`.
- `client/web.ts` — The **only** file allowed to access browser globals or DOM APIs.
  - Every exported function in `client/web.ts` must guard on `Platform.OS === "web"`.
  - **Never** mutate, reparent, or wrap Paseo's React-managed DOM elements (such as composer `<textarea>` nodes); use Shadow DOM overlays attached to `document.body` and clean up every listener, observer, and node on teardown.
- **`tsconfig.json`**: **Never** add `"DOM"` or `"dom.*"` to `compilerOptions.lib`.
- **Zero runtime dependencies**: `package.json` must have zero third-party `dependencies`.
- **Registry overview validator**: `OVERVIEW.md` and `OVERVIEW.zh-CN.md` must never include `paseo plugin add`, `npm install`, or `npm i`.
- **Clean tarball (`package.json` `files`)**: Keep `AGENTS.md`, `CLAUDE.md`, `tests/`, `scripts/`, and `.github/` excluded from the published plugin package.

## Standard Verification Workflow

Run before every commit or release:

```bash
npm run check
npm pack --dry-run --ignore-scripts
```

`npm run check` runs:
1. `npm run typecheck` (`tsc --noEmit`)
2. `npm test` (Node test runner with `--experimental-strip-types`)
3. `npm run audit` (`scripts/check-release.mjs` — DOM isolation, `tsconfig.json`, manifest/media, `OVERVIEW*.md` rules, zero runtime deps)

For live local testing in Paseo:

```bash
paseo plugin reload omni-quote
paseo plugin ls
paseo plugin logs omni-quote
```

Write all code, comments, documentation, and commit messages in English, making small atomic commits after verified steps.

## Release & Official Paseo Registry (`getpaseo/plugins`) Workflow

### SHA-256 Git Repository Note

`olsonwangyj/paseo-omni-quote` uses **SHA-256 Git object format** (`git init --object-format=sha256`).
GitHub Actions handles SHA-256 checkout explicitly in `.github/workflows/ci.yml` — do not replace it with stock `actions/checkout` unless SHA-256 support is confirmed.

### Release Checklist (`vX.Y.Z`)

1. Bump the version in both `package.json` and `package-lock.json`.
2. Move `[Unreleased]` entries in `CHANGELOG.md` under `## [X.Y.Z] - YYYY-MM-DD`.
3. Run `npm run check` and `npm pack --dry-run --ignore-scripts` and verify:
   - All tests and audits pass.
   - `AGENTS.md` and `CLAUDE.md` are **not** in the tarball list.
4. Commit on `main`:
   ```bash
   git commit -m "chore(release): prepare vX.Y.Z"
   ```
5. Create an annotated tag and push:
   ```bash
   git tag -a vX.Y.Z -m "Release vX.Y.Z"
   git push origin main --follow-tags
   ```
6. Publish the GitHub Release via `gh` CLI:
   ```bash
   gh release create vX.Y.Z --title "vX.Y.Z" --notes "<release summary>"
   ```
7. Verify GitHub Actions CI passes on `main` (`gh run list` / `gh run watch`).

### Mandatory Official Registry Update (`getpaseo/plugins`)

`getpaseo/plugins` does **not** automatically bump Git-sourced plugins when a new Git tag or GitHub Release is published.

Whenever publishing a new version `vX.Y.Z` of `paseo-omni-quote`, the releasing agent **must** automatically submit the registry update via `gh` CLI using one of the following:

- **Option A (PR to registry)**: Fork/branch `getpaseo/plugins`, update `plugins/olsonwangyj/omni-quote.json` to reference `vX.Y.Z`, and open a pull request with `gh pr create --repo getpaseo/plugins`.
- **Option B (Registry update issue)**: Submit an update request issue referencing the repository and new tag:
  ```bash
  gh issue create --repo getpaseo/plugins \
    --title "Update omni-quote to vX.Y.Z" \
    --body "Repository: https://github.com/olsonwangyj/paseo-omni-quote\nTag: vX.Y.Z\nRelease: https://github.com/olsonwangyj/paseo-omni-quote/releases/tag/vX.Y.Z"
  ```
