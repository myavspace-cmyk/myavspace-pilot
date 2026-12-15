import { redirect } from "next/navigation";

// Office-only pages (crew, quote requests, find freelancers/AV, billing, evaluations, warehouse, rentals) are not for
// in-house technicians. Hiding the menu is not authorization, so each page calls this. Only accounts on a crew roster
// can be technicians, so office staff are never checked; for roster accounts a failed check fails closed.
type S = { isFreelancer: boolean; memberships: { org_id: string }[]; supabase: { rpc: (n: string, a: object) => PromiseLike<{ data: unknown; error: unknown }> } };
export async function denyInhouseTech(s: S) {
  const org = s.memberships[0]?.org_id;
  if (!s.isFreelancer || !org) return;
  const { data, error } = await s.supabase.rpc("is_inhouse_tech", { p_org: org });
  if (error) redirect(`/?${new URLSearchParams({ err: "Couldn't confirm your access to that page. Try again." })}`);
  if (data === true) redirect(`/?${new URLSearchParams({ err: "That page is for the office team." })}`);
}
