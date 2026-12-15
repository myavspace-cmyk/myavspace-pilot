# Proposal 3: Personal and company workspace switching (revision 3)

**Product:** approved by the founder. **Technical:** this revision is submitted for safeguard review.

Nothing is implemented. It ships disabled (flag `workspaces`, `status = 'off'`). With the flag off, behavior is **exactly today's**. Common rules: [00-common-safeguards.md](00-common-safeguards.md).

## Principle
**A workspace is a view filter. It never grants access.**
- Every read stays under RLS, which already scopes rows to the signed-in user.
- Every mutation binds to an **explicit org id that the server re-validates** against the caller's current memberships on that request.

## Database
- **Required:** only the flag row: `insert into feature_flags (key, …, status) values ('workspaces', …, 'off')`.
- **Optional, separately approvable:** `profiles.default_workspace text`, which remembers the choice across devices.
  - Writes are self-only, through the RPC `set_default_workspace(value)`.
  - That RPC validates the value is `'personal'` (and the user is on a roster) or an org the user is a member of.
  - It is not needed for the first release.

## Resolution: on every request, in `requireUser()`
1. Load memberships (as today) and the roster.
2. Read the `ws` cookie:
   - httpOnly, Secure, SameSite=Lax, Path=/, 1 year;
   - the value is `personal` or a UUID;
   - anything else is ignored.
3. **Validate against the memberships just loaded**, never against cached data:
   - `personal` is valid only if the user is on a roster;
   - a UUID is valid only if it is in the current memberships.

   A **revoked membership** fails validation on the very next request. A **forged cookie** (another org's id or garbage) fails validation.
4. On failure, use today's default (`personal` for roster-only accounts, otherwise the first company) and clear the bad cookie.
5. **Membership lookup failed** (`membershipsError`): no company workspace is resolved and pages behave as today.
6. Return `workspace: { kind: "personal" } | { kind: "company", orgId }` and `activeMembership`.

The switcher calls a server action, `setWorkspace(value)`, which runs the same validation before setting the cookie.

## Mutations: explicit org binding
- **Every server action that writes on behalf of a company** (bulletin posts, tasks, jobs, classes, warehouse, rentals, team, crew, requests, labor billing) already sends `org` in the form. Each will:
  - re-check `org ∈ current memberships` with the right role, in the action;
  - keep relying on RLS and the existing database checks.
- **The cookie is never used to choose the org for a write.** A test proves an action called with a different org than the active workspace succeeds or fails **only** on membership and role, not on the cookie.
- **Query filters** for company pages use `activeMembership.org_id` explicitly (for example `.eq("org_id", …)`) instead of relying on `memberships[0]`.

## Inventory of call sites to change (verified on `claude/production-experience`)
- **`memberships[0]` (18):**
  - `Shell.tsx:54`;
  - `page.tsx:78`, `plans:14`, `find-av:17`, `gigs:26`, `jobs:21`, `history:27`, `profile:19`, `suggest:16`, `bulletin:19`, `settings:15`, `schedule:31`, `requests:21`, `tasks:15`, `crew:34`, `classes:15`, `find:15`;
  - `lib/production-home.ts:12`.
- **Other membership selection (13):**
  - `Shell.tsx:53, 74`;
  - `warehouse:15`, `team:13`, `rentals:33`;
  - `events/[id]:41, 46, 79`, `events/[id]/bill:21`;
  - `billing:18, 19, 32`;
  - `evaluations:20`.

Each becomes `s.activeMembership` or `s.workspace`. Pages that legitimately look across all memberships (Team & invites lists every company the user administers; Billing finds the labor and production memberships) keep doing so, but show only the active company's section when the flag is on.

**Gates:**
- `showFreelancerHome(s)` becomes `s.isFreelancer && s.workspace.kind === "personal"`.
- `isProductionMember(s)` uses `activeMembership`.
- Both reduce to today's logic when the flag is off.

## Caching boundaries
- Pages are dynamic, per request, rendered with the user's cookies. The only `fetch` cache in the app is the public auth-provider settings in `auth-providers.ts`, which isn't user-specific. **No user or workspace data is cached across requests.**
- The workspace doesn't use `unstable_cache` or "use cache". A test guards this: it greps `src/` and fails on any cache API outside an allow-list.
- After `setWorkspace`, the action calls `revalidatePath("/", "layout")` and redirects, so no stale render is served.

## Financial separation (preserved)
- **Personal workspace:** the freelancer's own invoices (`crew_invoices` they sent), hours, offers and pay rates (`offer_pay`, visible to them under existing RLS).
- **Company workspace:** company billing (`invoices`, crew invoices received), with no personal pay data mixed in.
- Switching never moves or merges financial records. Billing pages show the active workspace's records only.
- Tests check that personal pay never appears in a company view, and company totals never appear in the personal view, for the same dual-role user.

## Permission matrix (what the workspace changes)
| | Data visible | Writes allowed | Menu and home |
|---|---|---|---|
| Personal | as today for that user (RLS) | as today; personal actions only | freelancer home and menu |
| Company X | as today (RLS) | as today, **re-validated against membership in X** | company X home and menu |
| Revoked X (stale cookie) | falls back to the default on the next request | no X actions (membership check) | default |
| Flag off | today | today | today |

## Testing
- **Matrix:** roster-only, company-only, dual-role, two companies, and a failed membership lookup. For each, check the default and each valid choice: home, menu, page titles and query filters.
- **Negative cases:**
  - a forged cookie (another org's UUID, garbage, oversize);
  - a membership revoked between requests;
  - a roster removal while in `personal`;
  - a cross-org form post with a valid cookie for a different org;
  - a CSRF-style cross-site POST (Next.js server actions check the Origin header; there is a test).
- **Financial separation tests** as above.
- **Cache-API guard test.**
- **Real render tests** of the Shell switcher: keyboard and screen-reader labels.

## Rollback
1. Flag `off`: `requireUser` ignores the cookie and behaves as today.
2. Revert the code.
3. If the optional column was added, its rollback drops `profiles.default_workspace`.

## Resource usage
- No storage, no new services.
- One extra roster lookup per request, which `requireUser` already makes today.
- Engineering: about 3 to 4 days.

## Revision 3 (answers to comment 7655140857; supersedes earlier sections where they differ)
- **Stale or cross-workspace forms:** every company form carries hidden `ws_org` (the workspace it was rendered in) as well as the target `org`.
  - The action **rejects** the submission when `ws_org` differs from the current workspace or from `org`. The message is: "This form was opened in <Company A>, but you're now working as <Company B>. Reload the page and try again."
  - This applies **even when the user is a member of both companies**. There is no silent cross-company write.
  - Personal forms carry `ws_org = personal` and are rejected in a company workspace.
- **The resource parent and role are bound:** actions look up the target resource's owning org (for example a task's `org_id`, a post's `org_id`, an event's `production_org` or a request's `labor_org`) and require it to equal `org`, with the caller's role in that org allowing the action. Today's RLS checks remain as the backstop.
- **The cookie is bound to the account:**
  - its value is `<user_id>:<org_id|personal>`, signed with HMAC-SHA-256 using a server secret that already exists (the session cookie secret);
  - a cookie whose `user_id` differs from the signed-in user, or with a bad signature, is ignored;
  - this protects a shared browser when someone signs out and another person signs in.
- **Clearing is a supported action, not a render:** an invalid cookie is **ignored during render**, never written there (Next.js can't set cookies in a server component). The `setWorkspace` and `clearWorkspace` server actions are the only writers. Sign-out also clears it.
- **Updated inventory** (latest branch `claude/labor-experience` @ `669cc4f`):
  - `memberships[0]`: 18 sites, as listed, plus `lib/labor-home.ts` (`crewDeskOrg`), `lib/company-scope.ts` (`companyStaff`) and `app/page.tsx` (crew desk `m0`);
  - other membership selection: 13 sites;
  - **gates to switch:** `showFreelancerHome`, `isProductionMember`, `crewDeskOrg` and `companyStaff`;
  - before implementation, the inventory is regenerated by a script (`scripts/membership-sites.mjs`) and checked in CI, so no new site is missed.
