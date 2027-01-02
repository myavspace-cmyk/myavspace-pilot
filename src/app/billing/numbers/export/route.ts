// Every invoice on the Invoices page as a spreadsheet (CSV). Same loading and access checks as the page itself.
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/session";
import { denyInhouseTech } from "@/lib/office-guard";
import { todayIn } from "@/lib/invoice-glance";
import { toCsv } from "@/lib/invoice-hub";
import { companyInvoices } from "@/lib/invoice-hub-data";

export async function GET() {
  const s = await requireUser({ shell: false });
  await denyInhouseTech(s);
  const inv = await companyInvoices(s);
  if (inv.problems.length) return new NextResponse("Couldn't load all of your invoices. Try again.", { status: 503, headers: { "Cache-Control": "no-store" } });
  const today = todayIn();
  return new NextResponse("\uFEFF" + toCsv(inv.list, today), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="myavspace-invoices-${today}.csv"`, "Cache-Control": "no-store" } });
}
