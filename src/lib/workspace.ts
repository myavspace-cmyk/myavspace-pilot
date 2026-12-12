// Workspace switching (feature "workspaces", ships OFF). A workspace is a VIEW FILTER, never a permission:
// - it only decides which membership pages treat as active (memberships[0]) or, for "personal", that company views are hidden;
// - every read stays under RLS; every company write re-checks membership and role (assertWorkspaceOrg + RLS).
// Cookie `ws` = "<user id>:<org id | personal>" (httpOnly). It is validated on every request against the memberships loaded
// for that request, so a revoked membership, another user's cookie (shared browser) or a forged value falls back to the
// default. No signing secret is used: the live membership check is the control, and no new secret is introduced.
export const WS_COOKIE = "ws";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type Workspace = { kind: "personal" } | { kind: "company"; orgId: string };
type Mem = { org_id: string };

/** Today's behavior: roster-only accounts are personal; otherwise the first company. */
export function defaultWorkspace(memberships: Mem[]): Workspace {
  return memberships.length ? { kind: "company", orgId: memberships[0].org_id } : { kind: "personal" };
}

/** Parse and validate the cookie for this user. Returns null when absent or invalid (caller uses the default). */
export function parseWorkspace(raw: string | undefined, userId: string, memberships: Mem[], onRoster: boolean): Workspace | null {
  if (!raw || raw.length > 80) return null;
  const i = raw.indexOf(":"); if (i < 0) return null;
  const uid = raw.slice(0, i), v = raw.slice(i + 1);
  if (uid !== userId) return null;                       // another account's cookie (shared browser)
  if (v === "personal") return onRoster && memberships.length > 0 ? { kind: "personal" } : null;   // only meaningful for dual-role
  if (!UUID.test(v) || !memberships.some((m) => m.org_id === v)) return null;   // revoked or forged
  return { kind: "company", orgId: v };
}

/** Memberships as pages should see them for the workspace: active company first; none in the personal workspace. */
export function viewMemberships<T extends Mem>(all: T[], ws: Workspace): T[] {
  if (ws.kind === "personal") return [];
  const a = all.find((m) => m.org_id === ws.orgId);
  return a ? [a, ...all.filter((m) => m !== a)] : all;
}

/** Choices for the switcher: personal (roster accounts with a company) and each company. */
export function workspaceChoices(all: { org_id: string; orgs: { name: string } }[], onRoster: boolean) {
  return [...(onRoster && all.length ? [{ value: "personal", label: "Personal (freelance work)" }] : []), ...all.map((m) => ({ value: m.org_id, label: m.orgs.name }))];
}

/** For company writes: the posted org must be a current membership and, when a workspace is chosen, the active one.
 *  A form opened in another workspace (another tab) is rejected instead of writing to a different company. */
export function workspaceOrgError(s: { workspace?: Workspace; workspaceChosen?: boolean; allMemberships?: Mem[]; memberships: Mem[] }, org: string): string | null {
  const all = s.allMemberships ?? s.memberships;
  if (!all.some((m) => m.org_id === org)) return "You aren't a member of that company.";
  if (s.workspaceChosen && s.workspace && (s.workspace.kind !== "company" || s.workspace.orgId !== org))
    return "This form was opened in another workspace. Reload the page and try again.";
  return null;
}
