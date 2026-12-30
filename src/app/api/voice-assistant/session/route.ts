import { featureOn } from "@/lib/flags";
import { createClient } from "@/lib/supabase/server";
import { voicePilotAvailable, connectVoiceProvider } from "@/lib/voice-assistant-provider";
import { approvedAccount, MAX_SDP_BYTES, sameOrigin, validOffer } from "@/lib/voice-assistant-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Best-effort burst protection per server instance. This is not a global spending limit.
const starts = new Map<string, { count: number; until: number }>();
function allowStart(id: string): boolean {
  const now = Date.now();
  for (const [key, value] of starts) if (value.until <= now) starts.delete(key);
  const entry = starts.get(id);
  if (entry) {
    if (entry.count >= 6) return false;
    entry.count++;
    return true;
  }
  if (starts.size >= 1000) return false;
  starts.set(id, { count: 1, until: now + 600_000 });
  return true;
}

const failure = (status: number) => new Response("Voice session unavailable", {
  status, headers: { "Cache-Control": "no-store" },
});

async function readOffer(req: Request): Promise<string | null> {
  if (!req.body) return null;
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_SDP_BYTES) { await reader.cancel(); return null; }
      chunks.push(value);
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch { return null; }
}

export async function POST(req: Request) {
  if (featureOn("ai_usage_enforcement") || featureOn("ai_general_availability")) return failure(403);
  if (!sameOrigin(req.headers.get("origin"), req.url)) return failure(403);
  if (req.headers.get("content-type")?.split(";")[0].trim() !== "application/sdp") return failure(415);
  const sb = await createClient();
  const { data: { user }, error: authError } = await sb.auth.getUser();
  if (authError || !user || !voicePilotAvailable(user.id)) return failure(403);

  // API routes bypass page gates. Fail closed if any account check fails.
  const [{ data: state, error: stateError }, { data: verified, error: verifiedError }] = await Promise.all([
    sb.rpc("my_account_state"), sb.rpc("my_email_verified"),
  ]);
  if (stateError || verifiedError || !approvedAccount(state) || verified !== true) return failure(403);
  const sdp = await readOffer(req);
  if (!sdp || !validOffer(sdp)) return failure(400);
  if (!allowStart(user.id)) return failure(429);

  const [{ data: memberships, error: memberError }, { data: roster, error: rosterError }] = await Promise.all([
    sb.from("memberships").select("orgs(kind)").eq("user_id", user.id),
    sb.from("labor_roster").select("user_id").eq("user_id", user.id).limit(1),
  ]);
  if (memberError || rosterError) return failure(503);
  const kinds = ((memberships ?? []) as unknown as { orgs: { kind: string } | null }[])
    .flatMap(m => m.orgs ? [m.orgs.kind] : []);
  if (roster?.length) kinds.push("freelancer");
  try {
    const upstream = await connectVoiceProvider(sdp, user.id, kinds,
      AbortSignal.any([req.signal, AbortSignal.timeout(20_000)]));
    if (!upstream.ok) return failure(503);
    const answer = await upstream.text();
    if (!validOffer(answer)) return failure(503);
    return new Response(answer, { headers: { "Content-Type": "application/sdp", "Cache-Control": "no-store" } });
  } catch { return failure(503); }
}
