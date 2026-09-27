# GitHub integration

FlowBlocks can connect a GitHub repository, read its structure, and generate a starting system map
from it. This is **not** a git client and never becomes one from this feature:

- No commits, no pushes, no branches created or merged.
- No pull requests, no issue management, no GitHub Actions management.
- No code editing, no code generation written back into the repository.
- No continuous background indexing and no vector database of source code.
- No other version-control providers (GitLab, Bitbucket, …) — GitHub only, for now.

What it does do: **repository → understand structure → propose a FlowBlocks map → keep a
reference to where each block came from.**

## How it works

1. **Connect GitHub** (Dashboard → "Clone repo") installs a GitHub App scoped to
   **Metadata: read** and **Contents: read** only — nothing else. FlowBlocks never asks for a
   personal access token, and the App's private key never leaves the server (Cloud Functions
   Secret Manager); short-lived installation tokens are minted per request and never stored.
2. **Pick a repository and branch.** You choose from the repositories the App was actually
   installed on — FlowBlocks never sees a repo you didn't grant it.
3. **Structural snapshot, not a clone.** FlowBlocks fetches the file tree and a small, prioritized
   set of file contents (manifests like `package.json`, framework config, a few representative
   files per candidate directory) — never the whole repository. Large repositories are handled
   gracefully: analysis covers the highest-signal files first and shows a "Large repository
   detected" notice rather than failing or timing out.
4. **AI-assisted analysis, with a deterministic fallback.** The Gemini model already configured
   for FlowBlocks' AI features reads the file tree and a broad sample of source excerpts and
   proposes the architecture — every block still carries a confidence score and the evidence
   behind it, and the model is instructed to only use paths and dependencies actually present in
   what it was shown. If the AI call fails, is misconfigured, or returns something unusable, a
   rule-based analyzer (directory-name classification, dependency-manifest reading, import
   sampling) takes over automatically — the feature never hard-fails just because the model call
   didn't work.
5. **You review before anything is created.** An import preview shows the proposed blocks and
   relationships, grouped by category, with confidence and evidence visible. Include, exclude,
   rename, or retype anything before creating the project — nothing is committed to your workspace
   silently.
6. **Source stays linked.** Each generated block remembers which repository paths it came from,
   with an "Open on GitHub" link in the block's inspector — but never a copy of the source code
   itself.

## Also on the project-start screen

Alongside "Clone repo," two other ways to start a system map:

- **Import JSON** — load a previously exported FlowBlocks project file.
- **Paste Mermaid** — copy a prompt into whatever coding AI you already use (Claude, Cursor,
  Codex, pointed at your repo), let it read your actual codebase, and paste the Mermaid flowchart
  it hands back. Useful when you'd rather have your own coding assistant do the reading, or for
  languages/setups the deterministic analyzer doesn't cover well yet.

## Failure states

Every one of these shows a clear message and leaves the workspace usable — never a blank screen:
not connected yet, installation cancelled, organization-approval pending, no repositories granted,
a repository that's private and inaccessible, one that's been renamed/transferred/deleted, GitHub
rate-limiting, a large repository, an analysis failure, and GitHub being temporarily unreachable.

## What's next (not built yet)

- **Refresh / re-analyze**: compare a connected project against the repository's current state and
  propose a structural diff — added/changed/removed — without ever silently overwriting your own
  notes, decisions, or renames.
- **Webhooks**: notice when a connected repository changes (push, repository transfer/deletion,
  installation changes) and surface an "Update available" indicator, verified and idempotent,
  without auto-regenerating anything.
- **Deeper AI-assisted confidence scoring**, layered on top of the deterministic heuristics that
  already run today — never replacing them.

See `functions/github/README.md` for the technical setup (registering the GitHub App, required
secrets) and endpoint/data-model reference.
