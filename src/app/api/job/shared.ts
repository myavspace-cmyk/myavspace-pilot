import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { featureOn } from "@/lib/flags";
import { errMsg } from "@/lib/session";

// Shared checks for the crew phone endpoints (job costing). Same-origin only, no caching, signed in, switch on.
export const noStore = { "Cache-Control": "no-store" };
export const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: noStore });

export async function begin(req: NextRequest) {
  if (!featureOn("job_costing")) return { fail: reply({ error: "Not available" }, 404) };
  const origin = req.headers.get("origin");
  if (!origin || origin !== new URL(req.url).origin) return { fail: reply({ error: "Bad origin" }, 403) };
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return { fail: reply({ error: "Bad request" }, 400) };
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return { fail: reply({ error: "Sign in first" }, 401) };
  return { sb, body };
}

/** A refusal the phone should stop retrying (400), or one that means "already done" (409). */
export function refused(e: unknown, alreadyDone: RegExp) {
  const m = errMsg(e);
  return reply({ error: m }, alreadyDone.test(m) ? 409 : 400);
}
export const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
export const time = (v: unknown) => { const d = typeof v === "string" ? new Date(v) : null; return d && !isNaN(+d) ? d.toISOString() : null; };
