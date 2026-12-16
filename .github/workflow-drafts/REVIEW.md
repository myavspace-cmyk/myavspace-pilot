# Activating the E2E workflow: reviewer steps (stays INACTIVE until the owner approves)

## 0. Resolving the digests on a GitHub runner (founder-approved 2026-12-15 17:53, subject to ChatGPT review of this exact file)
`e2e-digests.yml` (in this folder, inactive) resolves all seven digests **by two methods**: `docker buildx imagetools inspect` and the registry's own HTTP API. It prints one `DIGEST MATCH|MISMATCH name tag buildx-digest api-digest` line each.

| Constraint (founder, 2026-12-15 17:05) | How it holds |
|---|---|
| Test-only PR off #75 + #49 | Runs only on `pull_request` for head branch `claude/e2e-live` (`if: github.head_ref == 'claude/e2e-live'`). That branch is #75 merged with #49, opened as a draft PR marked "do not merge". Nothing touches main. |
| No secrets | None referenced. Anonymous registry token only. |
| Read-only permissions | `permissions: contents: read`. No checkout, no write of any kind. |
| No spending | Standard GitHub-hosted runner on a public repository: $0. 5-minute timeout. One run. |
| No production or database changes | No Supabase, Vercel or pilot access; nothing is pulled, started or deployed. |

**One-run procedure** (only after ChatGPT approves this exact blob):
1. **Build the branch:** create `claude/e2e-live` from #75's head plus #49 and #46. Its **only** difference under `.github/workflows/` from the base `claude/pilot-release-1` is this file, added byte for byte (same git blob SHA).
2. **Verify before pushing:**
   - `git diff --name-status claude/pilot-release-1 claude/e2e-live -- .github/workflows` shows exactly `A .github/workflows/e2e-digests.yml`;
   - `git hash-object` equals the reviewed blob.
3. **Push once** and open **one draft PR**, `claude/e2e-live` → `claude/pilot-release-1` (never main). The `opened` event is the only trigger. No further pushes, no reopen, and no "re-run" from the Actions page. Any rerun needs a new review and approval.
4. **Read the run log:** seven `DIGEST MATCH` lines, or a failure, which is reported, not retried.
5. **Close the PR and delete the branch**, the same day, whatever the result.
6. **Fill `supabase-images.lock` in #49** from the MATCH lines. A different person on a different machine then runs `tests/integration/verify-digests.sh` (section 1b).

**Cost and scope:** one standard GitHub-hosted job on a public repository ($0, 5-minute cap), read-only token, no secrets, no Supabase, Vercel or pilot access, nothing pulled, started or written. The PR also triggers the repository's existing CI workflows, as every PR does; no other workflow is added or changed.

`e2e.yml` itself is then proposed for its own activation approval (section 3).

## 1. Fill the seven image digests
**File to update:** `.github/workflow-drafts/supabase-images.lock`. Replace each `PENDING` with the digest printed for that line, without the quotes.

**Run on any machine with Docker** (read-only registry lookups; nothing is pulled or started):
```sh
for ref in postgres:17.11.0.006 kong:2.8.1 gotrue:v2.197.0 postgrest:v16.5 storage-api:v1.84.19 realtime:v2.147.1 edge-runtime:v1.77.8; do
  printf '%-28s ' "$ref"; docker buildx imagetools inspect "public.ecr.aws/supabase/$ref" --format '{{json .Manifest.Digest}}'
done
```
**Check before committing:** `node tests/integration/image-lock.mjs check .github/workflow-drafts/supabase-images.lock` should print `Image lock complete: 7 images`. It refuses anything pending, malformed, duplicated or unexpected.

## 1b. Independent verification (owner approval 7723731707, item 5)
Two people, two machines, two methods:
1. **Person A** runs the block above and fills the lock in a commit.
2. **Person B** (a different person on a different machine) runs `sh tests/integration/verify-digests.sh`. It re-resolves every tag with `docker buildx imagetools inspect` **and** with the registry's own HTTP API, and needs `MATCH` on all 7 (`All 7 digests verified by both methods.`). Person B pastes the output on the PR.
3. **In CI later:** `image-lock.mjs pull` pulls by digest only, so a wrong digest can't be swapped in silently.

Digests are not resolved in this session: its network policy doesn't allow `public.ecr.aws`, and that was not bypassed.

## 2. Security review of `e2e.yml` (done 2026-12-14)
| Check | Result |
|---|---|
| Active? | No. It lives in `workflow-drafts/`, which GitHub never runs. Even once moved, the only trigger is `workflow_dispatch` until triggers are approved. |
| Token permissions | `contents: read` only. Checkout uses `persist-credentials: false`. |
| Secrets | None referenced. The stack's keys are generated locally per run and masked. No production URL or key appears anywhere. |
| Isolation from production | The app is built against `127.0.0.1` and the local stack only. The pilot project id never appears. Billing is forced off. |
| Supply chain | Actions pinned to commit SHAs and re-verified against their tags. Supabase CLI pinned by SHA-256 and cross-checked. Images pulled by digest, then every container registry is blocked before anything starts. Container set verified exactly. |
| Runtime limits | Preflight 5 min, E2E 40 min. `concurrency` cancels superseded runs. |
| Cost | $0: a standard GitHub-hosted runner on a public repository. Larger runners are explicitly forbidden in a comment. Failure screenshots only, kept 7 days. |
| Cleanup | Only this run's uniquely named stack is stopped and deleted. |
| Fork pull requests (future trigger) | Safe as written: no secrets and a read-only token. **Never** use `pull_request_target`. |
| Residual risks | `npm ci` runs dependency install scripts (no secrets exist to steal). `edge-runtime` is pulled but not started, adding about 1 minute; kept so the lock matches the CLI's image set. |

## 3. Activation, when approved (separate founder approval; ChatGPT reviews the exact file first)
**What runs:**
- the release candidate (`claude/e2e-live` = #75 + #49 + #46, a test-only draft PR) on a throwaway local stack;
- parity with production first;
- then the V1 database sequence in release order (`tests/e2e/v1-sequence.txt` through `apply-sequence.sh`: #48, 0, 0b, branding, stage 1 with the reviewed mapping);
- then every E2E suite, **with every switch off**: what production would run on day one.

**Trigger:** `pull_request` for head branch `claude/e2e-live` only, on the preflight job (`e2e` needs it). A workflow on a non-default branch can't be started with `workflow_dispatch`, so this is the narrowest trigger available.

**Steps:**
1. Fill the lock (section 0/1) and get its independent verification.
2. ChatGPT reviews `e2e.yml` byte for byte.
3. The founder approves.
4. Copy it to `.github/workflows/` on `claude/e2e-live` only.
5. One run. The **V5 release package requires this run to be clean before any production deployment.**

Nightly and other triggers are separate decisions.
