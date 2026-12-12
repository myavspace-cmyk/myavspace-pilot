// Workspace switching (feature "workspaces", ships OFF). A workspace never grants anything; it NARROWS:
// - pages see only the active company's membership (none in "personal"); reads stay under RLS;
// - every write is bound to it (workspace-guard.ts): org-posted writes to the active org, record writes to the record's
//   owning company on the acting side (database ws_target_orgs), personal writes to the personal workspace.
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

/** Memberships as pages should see them: only the active company (other companies' data is not shown); none in personal. */
export function viewMemberships<T extends Mem>(all: T[], ws: Workspace): T[] {
  if (ws.kind === "personal") return [];
  return all.filter((m) => m.org_id === ws.orgId);
}

/** Choices for the switcher: personal (roster accounts with a company) and each company. */
export function workspaceChoices(all: { org_id: string; orgs: { name: string } }[], onRoster: boolean) {
  return [...(onRoster && all.length ? [{ value: "personal", label: "Personal (freelance work)" }] : []), ...all.map((m) => ({ value: m.org_id, label: m.orgs.name }))];
}

type Ctx = { workspace?: Workspace; workspaceActive?: boolean; membershipsError?: boolean; allMemberships?: Mem[]; memberships: Mem[] };
const STALE = "This form was opened in another workspace. Reload the page and try again.";

/** Org-posted company writes: a live membership, and with the feature on, exactly the active company. */
export function workspaceOrgError(s: Ctx, org: string): string | null {
  if (s.workspaceActive && s.membershipsError) return "Couldn't confirm your companies. Reload the page and try again.";
  const all = s.allMemberships ?? s.memberships;
  if (!all.some((m) => m.org_id === org)) return "You aren't a member of that company.";
  if (s.workspaceActive && (s.workspace?.kind !== "company" || s.workspace.orgId !== org)) return STALE;
  return null;
}

/** Record writes (feature on): the record's owning company on the acting side must be the active company. */
export function workspaceRecordError(s: Ctx, owners: string[] | null): string | null {
  if (!s.workspaceActive) return null;
  if (s.membershipsError) return "Couldn't confirm which company this belongs to. Reload the page and try again.";
  if (s.workspace?.kind !== "company") return "You're working in your personal workspace. Switch to the company to make this change.";
  if (!owners) return "Couldn't confirm which company this belongs to. Reload the page and try again.";
  return owners.includes(s.workspace.orgId) ? null : STALE;
}

/** Personal writes (feature on, account also has a company): only from the personal workspace. */
export function workspacePersonalError(s: Ctx & { hasPersonal?: boolean }): string | null {
  if (!s.workspaceActive || !s.hasPersonal) return null;
  return s.workspace?.kind === "personal" ? null : "This is a personal action. Switch to your personal workspace to do it.";
}
