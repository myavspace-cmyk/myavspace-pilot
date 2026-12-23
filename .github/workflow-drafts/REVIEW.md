# V1 infrastructure review

Both workflow drafts stay inactive. The old #75 activation plan is superseded. Review the infrastructure diff against #80 independently of the read-only #84 candidate. Do not copy these drafts into active workflows.

## Registry metadata

CLI 2.122.1 requires the explicit PostgreSQL 17.12.0.002 override. Compare each tag with the public ECR lock.

```sh
for ref in postgres:17.12.0.002 kong:2.8.1 gotrue:v2.197.0 postgrest:v16.5 storage-api:v1.84.19 realtime:v2.147.1 edge-runtime:v1.77.8; do
  printf '%-28s ' "$ref"; docker buildx imagetools inspect "public.ecr.aws/supabase/$ref" --format '{{json .Manifest.Digest}}'
done
```
**Check before committing:** `node tests/integration/image-lock.mjs check .github/workflow-drafts/supabase-images.lock` should print `Image lock complete: 7 images`. It refuses anything pending, malformed, duplicated or unexpected.

## 1b. Independent verification (owner approval 7723731707, item 5)
Two people, two machines, two methods:
1. **Person A** runs the block above and fills the lock in a commit.
2. **Person B** (a different person on a different machine) runs `sh tests/integration/verify-digests.sh`. It re-resolves every tag with `docker buildx imagetools inspect` **and** with the registry's own HTTP API, and needs `MATCH` on all 7 (`All 7 digests verified by both methods.`). Person B pastes the output on the PR.
3. **In CI later:** `image-lock.mjs pull` pulls by digest only, so a wrong digest can't be swapped in silently.

## Before any separately approved run

- Require independent review of the exact draft, action pins, CLI checksum, runner isolation and network restrictions. Previous workflow reviews do not cover this revision.
- Check project identity, collision refusal, cleanup on failure, version 170012 and schema parity. The six running services exclude edge-runtime, which remains locked.
- Require approved pins for both D5 inputs. The runner stops before stack startup while these are unavailable. Keep D4 security approval separate.
- Verify all original case identities with the V1 reporter. See tests/e2e/README.md. No execution or activation is authorized by this document.

## Proposed D5 correction — review required

The original #86 D5 foundation was recovered unchanged from #46. This draft is
a new revision of that source, not a byte-for-byte recovery. Its proposed Git
blob is `5a0ea7f5169230b77903d438c77103fa67faee05`; the mapping remains `28c2fd76e30b134f000da854f9984cb5d105ef05`.
See `docs/plans/v1-d5-correction-record.md` for the new provenance and re-apply plan.
No activation or SQL execution is approved.

## Atomic award candidate

The D5 draft is revised again. Its new blob is `e63886c6ce07be03d455bbb4534fd27b5d0e5ea9`.
The rollback and re-apply drafts require separate isolated verification.
The activation checker is inactive and cannot authorize a run.
