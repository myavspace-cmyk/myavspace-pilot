# Credential-free reproduction of the Claude job's permission engine

These scripts run the **installed Claude Code CLI** with exactly the settings, allowed tools, denied tools, permission
mode and `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` value from a `claude.yml`. A scripted mock Messages API on 127.0.0.1
sends fixed tool calls, so the runs need no credentials and no network, and cost nothing. Fixture git wrappers sit at
the real runner path and only print.

`bwrap` and `socat` here are **logging stand-ins, not isolation**: `bwrap` records every command that Claude Code
routes into isolation and then runs it unconfined, and `socat` is a minimal socket bridge. So these runs show
*which* calls are isolated, not what isolation blocks. The real tmpfs over `/home` (why the wrappers disappear,
exit 127) is visible in the recorded bwrap arguments.

| Script | What it shows |
|---|---|
| `root-cause.sh <claude.yml at 640e052> <port>` | With the scrub on, the excluded wrapper call **is** isolated; with the scrub off, the same exclusion takes it out |
| `run2.sh <case> <repo> new-design.json <port>` | Under this PR's settings: file edits work, every git and wrapper call is denied, `.github` writes are denied, and the trusted export produces the patch |

Outputs go to `/tmp/claude-repro` (override with `REPRO_OUT`). Requirements: `claude` on PATH, Python 3 with PyYAML.
These scripts are maintainer tools and are not run in CI, because CI has no Claude Code CLI without the token job.

Recorded results (Claude Code 2.1.345 locally; the runner used 2.1.337, which could not be downloaded here):

```
A-scrub-on:   sandbox-wrapped calls = ['git-add.sh README.md', 'git status', 'pwd (non-excluded control)']
E-scrub-off:  sandbox-wrapped calls = ['pwd (non-excluded control)']
N-new-design: sandbox-wrapped calls = ['pwd (non-excluded control)']; git-add.sh, git-push.sh, git add,
              git commit and the .github write denied; README edit allowed; export 248 bytes, 1 file
```
