# Split Claude workflow: code generation without write credentials, trusted publisher

## Why

Runs 48779889299 and 48827975826 failed with exit 127 on the action's git wrapper. The cause was not pattern
matching. `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1` (set in `claude.yml` to keep secrets out of Claude's commands)
makes Claude Code run **every** Bash call under bubblewrap. `sandbox.excludedCommands` therefore cannot take a
command out of isolation. Inside isolation `/home` is a tmpfs, so `/home/runner/work/_actions/.../git-add.sh` does
not exist. The reproduction is in `../claude-tests/repro/`.

Keeping isolation and giving the agent a push path cannot both be had through exclusions. So the agent gets no
push path at all.

## Jobs

| Job | Credentials | Runs agent-written code? | Does |
|---|---|---|---|
| claude | Claude token; workflow token with contents **read**, issues write (progress comment) | No | Claude edits files; trusted `export_patch.sh` (copied to runner temp before Claude starts) exports `claude.patch` and `meta.json` |
| validate | Read-only token, no secrets | Yes (npm ci, typecheck, build) | Validates the patch, applies it to the base commit and builds it |
| publish | contents and pull-requests **write**; no Claude token, no secrets | **No** | Re-validates, applies to the base commit and commits to a new `claude/issue-<n>-run-<id>` branch; pushes without force (an existing branch is refused); opens a **draft** PR |
| report | issues write | No | Posts results |

## Threat model

| Threat | Control |
|---|---|
| Prompt-injected agent pushes to main or another branch | The agent job has no write token. The publisher picks the branch name from trusted context, refuses existing branches, never force-pushes, and the ruleset protects main |
| Agent steals the Claude or GitHub token | Env scrub and the sandbox stay on with no exclusions. The GitHub token in that job is read-only, plus issues write |
| Patch edits CI, tool config, lockfiles, deploy config or env files | Rejected at **any depth**, case-insensitively: `.github/`, `.claude*/`, `.husky/`, `.vercel/`, `.vscode/`, `.idea/` and `.devcontainer/` directories; `package.json`, lockfiles, `next.config.*`, `tsconfig*`, `vercel.json`, `now.json`, `.vercelignore`, `.npmrc`, `.yarnrc*`, `.nvmrc`, `.gitattributes`, `.gitmodules` and `.env*` files |
| Patch rewrites the agent's own rules or instructions | The rules Claude obeys are loaded from `design/ai-collaboration`, which the ruleset protects (PR required, no force push or deletion, no bypass actors). The publisher only opens PRs against `main`. On `main`, any path under `docs/ai-collaboration/` and any `AUTONOMY.md`, `TOKEN_POLICY.md`, `CLAUDE.md`, `CLAUDE.local.md`, `AGENTS.md` or `SECURITY.md` at any depth is rejected. Nested `CLAUDE.md` files would reach future sessions |
| Patch adds agent or MCP configuration | `.mcp.json` and `.claude.json` are rejected at any depth. The claude job sets `enableAllProjectMcpServers`, so a project `.mcp.json` would start servers inside the job that holds the Claude token |
| Patch changes the database or its tooling | **Blocked entirely during autonomous tasks.** Rejected at any depth: any `supabase/`, `migrations/`, `prisma/` or `drizzle/` directory, and any `.sql`, `.prisma` or `drizzle.config.*` file, migrations included. Claude's instructions say to stop and report a needed database change as a blocker for the owner |
| Publisher runs agent-written code while holding write credentials | The publisher runs only scripts copied from the base commit to runner temp, starts Python in isolated mode (`-I`, so no module in the checkout is importable), runs git with hooks and fsmonitor off and `commit --no-verify`, and never runs npm, node, make or repository scripts. Evidence: `publisher-exec-trace.py` runs the real `apply_patch.sh` under `strace` on a patch full of files that would run if imported or executed (`sitecustomize.py`, `os.py`, `json.py`, `Makefile`, a fake `git`). Only `/usr/bin` bash, git, coreutils and isolated python3 executed, and the marker file was never written |
| Patch smuggles a symlink, submodule, executable, binary, rename or mode change | Rejected by header parsing; the post-apply check confirms every result is a regular non-executable file inside the checkout |
| Path traversal, `.git` writes, unusual paths | `..`, `.`, `.git` segments and absolute, quoted, space or non-ASCII paths are rejected; `git apply` also refuses paths beyond symlinks |
| Oversized or malformed patch | 1 MB, 100 files and 512 KB per file; NUL, CR, control characters, stray lines and duplicates are rejected; the validator fails closed on any error |
| Patch swapped or modified between jobs | The trusted export step records SHA-256 of `claude.patch` and `meta.json` as job outputs. validate and publish download the artifact **by ID** (not by name), require exactly those two regular files, and check both hashes before reading them. `apply_patch.sh` checks the hashes again. Another job in the run, including untrusted build code with a stolen runtime token, cannot substitute bytes |
| Patch built against a different commit | `meta.json` must contain exactly the base SHA the trusted step recorded before Claude ran, and the export refuses if HEAD moved |
| Code execution during export or publish | Hooks, fsmonitor and external diff are off. Export refuses repo-configured filter, diff and merge drivers. The publisher never runs npm or scripts |
| Preview deployments of agent branches | `vercel.json` sets `git.deploymentEnabled` to `{"claude/**": false}` |
| Validation job builds hostile code | It runs on its own VM with no secrets, no environment, `contents: read`, a non-persisted checkout token and no artifact uploads. The publisher uses only validate's pass or fail, never its files. **No workflow uses the Actions cache** (`cache: npm` removed from `ci.yml`), so a build that stole the runtime token in main's cache scope has no cache to poison |
| Unauthorized merge | Only publish holds `contents: write`, and it runs no code from the patch, has no merge call and always opens drafts. The ruleset on `main` and `design/ai-collaboration` requires a PR and blocks force pushes and deletion, with no bypass actors; auto-merge is off. Static policy tests fail on any merge, auto-merge, ready-for-review or approval call. **Residual risk:** the ruleset requires 0 approvals, so any human or token with write access can merge a PR. Raising that is an owner decision (see the PR) |

## Resource and spending controls

These are unchanged from `main` at `640e052`, and `workflow-policy-tests.py` checks them:
- Model `claude-sonnet-5-5` with a 40-turn limit, on the subscription token only (no API key).
- The claude job is limited to 50 min, and the Claude step to 40 min.
- One task at a time (concurrency group `claude-engineering`, nothing cancelled).
- validate 20 min, report 5 min, requeue 5 min.
- The self-test is manual, coordinator-only and limited to 30 min.

New: the publish job is capped at 5 min, and the patch artifact (at most 1 MB) is kept 3 days. Dropping the npm cache adds a few seconds to CI. The repository is public, so standard GitHub-hosted runner minutes are free.

## Export failures

Run 48859213585 found two defects, both fixed. First, the exclude pathspec for `.claude-rules` failed because the
runner also lists that folder in `.git/info/exclude`. The export now stages with `git add -A` and then unstages
`.claude-rules`. Second, under GitHub's default `bash -e` the step lost the exit code and diagnostics, so the
report said "none". The step now prints sanitized diagnostics and sets `status` to exported, empty or failed. On
failure it fails closed, and the results comment says **export FAILED**. `pipeline-tests.py` runs the real step
scripts end to end: the claude export, validate, and publish (commit, push to a local bare origin, draft-PR request
to a stubbed `gh`), then the report. It reproduces the runner's ignore configuration.

## Approvals

See `APPROVALS.md` for the independent GitHub approval strategy (owner settings, not changed here).

## Limitations

- Only issue-triggered tasks are supported; PR comment triggers were removed, because the base would be a PR head.
- The scrub-mode behavior was reproduced on Claude Code 2.1.345. The runner used 2.1.337, which was not downloadable here.
- These are unverified until an authorized run:
  - the action in tag mode with a read-only `github_token`;
  - `GITHUB_TOKEN` creating a `claude/**` branch under the ruleset;
  - the "Allow GitHub Actions to create and approve pull requests" setting;
  - whether Vercel honors `deploymentEnabled` from the first commit that adds it.
- Drafts opened with `GITHUB_TOKEN` do not trigger other workflows; build results come from the validate job.
