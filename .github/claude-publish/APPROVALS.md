# Independent GitHub approval strategy

## Current state (read-only check of ruleset 29252544, "MyAVSpace Production Protection")
- Applies to `main` (default branch) and `design/ai-collaboration`. It requires a pull request and blocks deletion
  and force pushes. It has no bypass actors. Repository auto-merge is off.
- **Required approvals: 0.** Anyone or any token with write access can merge an open PR. No workflow in this
  repository merges, approves or marks PRs ready; `workflow-policy-tests.py` fails if one does.

## Who authors what
| PR source | GitHub author | Who can approve it independently |
|---|---|---|
| Trusted publisher (Claude tasks) | `github-actions[bot]` | The founder (`myavspace-cmyk`) |
| Maintainer sessions (e.g. PR #20) | `myavspace-cmyk` (the founder's account) | Nobody yet: GitHub never counts an approval from the PR's author |
| ChatGPT reviews | Comments posted through the founder's account | ChatGPT is a reviewer of record in comments, not a GitHub approver |

## Recommended settings (owner decision; nothing here is changed by this PR)
1. In the ruleset's pull-request rule:
   - set required approvals to **1**;
   - turn on **dismiss stale approvals on push**;
   - turn on **require approval of the most recent reviewable push**, so the last pusher cannot be the approver;
   - turn on **require conversation resolution**.
2. Turn on **require review from Code Owners**. `.github/CODEOWNERS` (added here) names the founder for the whole
   repository, with explicit entries for `.github/`, `vercel.json` and `supabase/`.
3. Give maintainer sessions an identity that is not the founder's. Either use a separate machine account with write
   access for maintainer Claude sessions, or add the Co-Founder (Sondley Cajuste) as a collaborator and code owner.
   Then every PR has an approver who did not write it:
   - **Agent PRs:** the bot authors them and the founder approves.
   - **Maintainer PRs:** the machine account or founder authors them and the founder or Co-Founder approves.
4. Keep "Allow GitHub Actions to create and approve pull requests" only as long as the publisher needs to create
   PRs. GitHub ties creating and approving to the same setting. A bot approval still cannot satisfy step 2, because
   the bot is not a code owner. The policy tests forbid any review or approval call in the workflows.
5. Until step 3 is done, the founder merging a PR from the founder's own account is the only path. To keep that
   path explicit, the founder can add themself as a ruleset bypass actor in **pull-request-only** mode. That leaves
   an audit trail of each bypass, and it keeps direct pushes blocked.

## Order of operations for PR #20
ChatGPT's final review, then the founder's approval decision, then the founder's merge. No automation merges it.
