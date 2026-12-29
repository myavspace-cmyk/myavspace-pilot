import type { NextRequest } from "next/server";
import { isUuid } from "@/lib/job-costing";
import { begin, refused, reply, time } from "../shared";

// POST { offer, action: "in" | "out", key, at } — the show lead's check-in/out, queued on the phone when there's no signal.
// Recorded at the tap time (within 24 h). A retried key is a no-op; "already checked in/out" counts as done.
export async function POST(req: NextRequest) {
  const r = await begin(req);
  if ("fail" in r) return r.fail;
  const { sb, body } = r;
  if (!isUuid(body.offer) || !isUuid(body.key) || (body.action !== "in" && body.action !== "out")) return reply({ error: "Bad request" }, 400);
  const { error } = await sb.rpc("job_record_attendance", { p_offer: body.offer, p_action: body.action, p_at: time(body.at), p_key: body.key });
  if (error) return refused(error, /^Already checked (in|out)/);
  return reply({ ok: true });
}
