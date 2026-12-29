import type { NextRequest } from "next/server";
import { isUuid } from "@/lib/job-costing";
import { begin, refused, reply, str, time } from "../shared";

// POST { event, key, at, title, qty, note?, photo_path? } — a crew member logs a show-site add-on from their phone.
// The key makes retries safe: sending the same add-on twice returns the first one.
export async function POST(req: NextRequest) {
  const r = await begin(req);
  if ("fail" in r) return r.fail;
  const { sb, body } = r;
  const qty = Number(body.qty ?? 1);
  if (!isUuid(body.event) || !isUuid(body.key)) return reply({ error: "Bad request" }, 400);
  if (!str(body.title, 200)) return reply({ error: "Say what was added" }, 400);
  if (!(qty > 0 && qty < 100000)) return reply({ error: "Quantity must be more than zero" }, 400);
  const { data, error } = await sb.rpc("job_addon_submit", {
    p_event: body.event, p_key: body.key, p_title: str(body.title, 200), p_qty: qty, p_note: str(body.note, 1000) || null,
    p_photo_path: str(body.photo_path, 300) || null, p_at: time(body.at),
  });
  if (error) return refused(error, /^$/);
  return reply({ id: data });
}
