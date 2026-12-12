import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/session";
import { WS_COOKIE, workspaceOrgError } from "@/lib/workspace";

/** Company writes: when a workspace has been chosen, the posted org must be a current membership AND the active
 *  workspace (a form opened in another tab/workspace is rejected, even if the user belongs to both companies).
 *  Without a workspace cookie nothing changes (RLS and the database functions decide, as today). */
export async function guardWorkspaceOrg(org: string) {
  if (!(await cookies()).get(WS_COOKIE)) return;
  const s = await requireUser();
  const e = workspaceOrgError(s, org);
  if (e) redirect(`/?${new URLSearchParams({ err: e })}`);
}

/** Company writes that post a resource id instead of an org (remove a task, close a job, …): rejected from the personal
 *  workspace (a stale company form from another tab). The resource's company is still enforced by RLS. */
export async function guardCompanyContext() {
  if (!(await cookies()).get(WS_COOKIE)) return;
  const s = await requireUser();
  if (s.workspaceChosen && s.workspace.kind === "personal") redirect(`/?${new URLSearchParams({ err: "You're working in your personal workspace. Switch to the company to make this change." })}`);
}
