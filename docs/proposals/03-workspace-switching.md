# Proposal 3: Personal and company workspace switching for dual-role accounts

**Status:** proposal only. It **changes how the app picks an account's active role**, so it needs separate founder approval. The cookie-only version needs **no database change**; persisting the choice across devices would add one column, which is optional.

## Problem
A person can be **both** a freelancer (on a labor roster) and a company member. Examples: a production company's in-house tech who also freelances, or a labor-provider owner who works shows. Today:
- `requireUser()` returns all memberships, and `Shell` treats `memberships[0]` as "the" company. The menu, title and dashboard follow that.
- Dual-role accounts get the shared company home. Their freelancer offers show only as a banner ("You have N booking offers waiting"). The freelancer dashboard, My Schedule and Invoices views aren't reachable as "me".
- With two or more company memberships, there is no way to choose which company is active.

## Goals
1. A clear **workspace switcher**: "Personal (freelancer)" plus one entry per company membership.
2. The choice decides the home dashboard, menu, page titles and default filters. **It never grants access.** Every query stays under the same RLS, which already scopes rows to the signed-in user.
3. The choice is remembered per device. Optionally it can be remembered across devices.
4. Visible at all times: "Working as: Northwind Productions ▾".

## Design
- **Selection:**
  - a `ws` cookie holding `personal` or an `org_id`;
  - httpOnly, SameSite=Lax, Secure, a 1-year max age;
  - set by a server action, `setWorkspace(value)`, that **validates the value against the user's own memberships and roster**. Unknown values fall back to the default.
- **Session:** `requireUser()` gains `workspace: { kind: "personal" } | { kind: "company", org_id }` and `activeMembership`.
  - Default with no cookie: `personal` if the account is roster-only; the first company otherwise. This is today's behavior, so nothing changes for anyone until they switch.
- **Pages:** replace each `memberships[0]` with `activeMembership`; about 40 call sites, mechanical and covered by tests. `showFreelancerHome(s)` becomes `s.workspace.kind === "personal" && s.isFreelancer`. `isProductionMember(s)` uses `activeMembership`.
- **Shell:** the switcher sits in the sidebar header and the mobile menu (keyboard and screen-reader accessible). The menu is computed from the active workspace.
- **Safety:**
  - **The workspace is a view filter, not a permission.** Server actions keep checking roles through RLS and the existing role helpers (`event_role`, `is_member`, `is_inhouse_tech`), never the cookie.
  - In-house technicians still see only their own bookings in the company workspace.
  - Admin (MAVS Admin) is unaffected.
- **Optional cross-device memory:** `profiles.default_workspace text`, written only by the same validated action. This is a database change that needs approval and can be skipped.

## Rollout
1. Ship the session and switcher behind Feature Management (`workspaces`), off by default.
2. Turn it on for named pilot accounts, then everyone.

**Rollback:** switch the feature off. Defaults equal today's behavior.

## Tests
- A matrix over roster-only, company-only, dual-role, and two companies. For each, check the default and each choice:
  - which home renders;
  - which menu items appear;
  - that a forged cookie (another org's id, garbage) falls back.
- Server-action tests showing that permission checks ignore the cookie.

## Open questions
1. Should dual-role accounts start in Personal or Company by default?
2. Should the freelancer's personal invoices and hours stay separate from the company's billing pages? (Recommended: yes.)

## Effort
About 3 days, plus review of the `memberships[0]` replacements.
