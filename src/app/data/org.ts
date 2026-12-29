import { notFound } from "next/navigation";
import { featureOn } from "@/lib/flags";
import { requireUser } from "@/lib/session";
import { denyInhouseTech } from "@/lib/office-guard";

// Job costing pages are for a production company's approvers (its admins, plus listed members if the company chose).
// The database refuses everyone else; this finds the company and keeps the page off when the switch is off.
export async function jobSession() {
  if (!featureOn("job_costing")) notFound();
  const s = await requireUser();
  await denyInhouseTech(s);
  const org = s.memberships.find((m) => m.orgs.kind === "production");
  return { s, org: org?.org_id ?? null, isAdmin: org?.role === "admin" };
}
