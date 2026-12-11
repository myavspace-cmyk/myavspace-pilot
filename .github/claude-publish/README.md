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
| Patch edits CI, agent rules, tool config, lockfiles, deploy config or env files | The validator rejects `.github/`, `.claude*/`, `.husky/`, `.vercel/`, `.vscode/`, `.idea/`, `.devcontainer/`, lockfiles, `vercel.json`, `.npmrc`, `.gitattributes`, `.gitmodules` and `.env*` (case-insensitive) |
| Patch smuggles a symlink, submodule, executable, binary, rename or mode change | Rejected by header parsing; the post-apply check confirms every result is a regular non-executable file inside the checkout |
| Path traversal, `.git` writes, unusual paths | `..`, `.`, `.git` segments and absolute, quoted, space or non-ASCII paths are rejected; `git apply` also refuses paths beyond symlinks |
| Oversized or malformed patch | 1 MB, 100 files and 512 KB per file; NUL, CR, control characters, stray lines and duplicates are rejected; the validator fails closed on any error |
| Patch built against a different commit | `meta.json` must contain exactly the base SHA the trusted step recorded before Claude ran, and the export refuses if HEAD moved |
| Code execution during export or publish | Hooks, fsmonitor and external diff are off. Export refuses repo-configured filter, diff and merge drivers. The publisher never runs npm or scripts |
| Preview deployments of agent branches | `vercel.json` sets `git.deploymentEnabled` to `{"claude/**": false}` |
| Validation job builds hostile code | No secrets and a read-only token (unchanged from the earlier verify job) |

## Limitations

- Only issue-triggered tasks are supported; PR comment triggers were removed, because the base would be a PR head.
- The scrub-mode behavior was reproduced on Claude Code 2.1.345. The runner used 2.1.337, which was not downloadable here.
- These are unverified until an authorized run:
  - the action in tag mode with a read-only `github_token`;
  - `GITHUB_TOKEN` creating a `claude/**` branch under the ruleset;
  - the "Allow GitHub Actions to create and approve pull requests" setting;
  - whether Vercel honors `deploymentEnabled` from the first commit that adds it.
- Drafts opened with `GITHUB_TOKEN` do not trigger other workflows; build results come from the validate job.
