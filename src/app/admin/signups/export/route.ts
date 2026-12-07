import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

// CSV of the accounts matching the Sign-ups filters. Admin-only (the database refuses others) and recorded in the audit log.
type Acct = { user_id: string; full_name: string; email: string; phone: string | null; city: string | null; category: string; org_name: string | null;
  approval: string; blocked: boolean; suspended_until: string | null; plan: string | null; plan_status: string | null; registered_at: string; last_sign_in_at: string | null;
  internal_staff: boolean };
const cell = (x: unknown) => {
  const s = x === null || x === undefined ? "" : String(x);
  // Neutralise spreadsheet formulas and quote every cell.
  return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};

export async function GET(req: NextRequest) {
  const sb = await createClient();
  const { data, error } = await sb.rpc("admin_accounts");
  if (error) return new NextResponse("Not allowed", { status: 403 });
  const q = req.nextUrl.searchParams;
  const f = { q: (q.get("q") ?? "").toLowerCase(), cat: q.get("cat") ?? "", approval: q.get("approval") ?? "", status: q.get("status") ?? "", plan: q.get("plan") ?? "" };
  const access = (a: Acct) => (a.blocked ? "blocked" : a.suspended_until ? "suspended" : "active");
  const rows = ((data ?? []) as Acct[]).filter((a) => (!f.cat || a.category === f.cat) && (!f.approval || a.approval === f.approval) && (!f.status || access(a) === f.status)
    && (!f.plan || (f.plan === "none" ? !a.plan : a.plan === f.plan)) && (!f.q || `${a.full_name} ${a.email} ${a.org_name ?? ""} ${a.city ?? ""}`.toLowerCase().includes(f.q)));
  await sb.rpc("admin_log_export", { p_what: "accounts", p_count: rows.length, p_filters: f });
  const head = ["Name", "Email", "Phone", "City", "Category", "Company", "Approval", "Access", "Plan", "Plan status", "Registered", "Last sign-in", "Internal staff"];
  const body = rows.map((a) => [a.full_name, a.email, a.phone, a.city, a.category, a.org_name, a.approval, access(a), a.plan, a.plan_status,
    a.registered_at?.slice(0, 10), a.last_sign_in_at?.slice(0, 10), a.internal_staff ? "yes" : "no"].map(cell).join(","));
  const csv = [head.map(cell).join(","), ...body].join("\r\n");
  return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="myavspace-accounts-${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "no-store" } });
}
