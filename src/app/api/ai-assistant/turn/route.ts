import { createClient } from "@/lib/supabase/server";
import { featureOn } from "@/lib/flags";
import { voicePilotAvailable } from "@/lib/voice-assistant-provider";
import { approvedAccount, sameOrigin } from "@/lib/voice-assistant-policy";
import { MAX_WAV_BYTES, parseUsage, wavSeconds } from "@/lib/ai-usage";
import { accountLookup } from "@/lib/ai-account-lookups";
import { answerTurn, transcribeTurn } from "@/lib/ai-turn-provider";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const reply = (body: object, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function boundedBody(req: Request, max: number): Promise<Uint8Array | null> {
  const length = req.headers.get("content-length");
  if (length && (!/^\d+$/.test(length) || Number(length) > max)) return null;
  if (!req.body) return null;
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > max) { await reader.cancel(); return null; }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    return bytes;
  } catch { return null; }
}

export async function POST(req: Request) {
  if (!featureOn("ai_usage_enforcement") || !sameOrigin(req.headers.get("origin"), req.url))
    return reply({ error: "Assistant unavailable." }, 403);
  const sb = await createClient();
  const { data: { user }, error: authError } = await sb.auth.getUser();
  if (authError || !user || !voicePilotAvailable(user.id)) return reply({ error: "Assistant unavailable." }, 403);
  const [state, verified] = await Promise.all([sb.rpc("my_account_state"), sb.rpc("my_email_verified")]);
  if (state.error || verified.error || !approvedAccount(state.data) || verified.data !== true)
    return reply({ error: "Assistant unavailable." }, 403);

  let kind: "status" | "text" | "voice";
  let input = "";
  let wav: Uint8Array | null = null;
  let seconds = 0;
  const type = req.headers.get("content-type")?.split(";")[0].trim();
  if (type === "audio/wav") {
    wav = await boundedBody(req, MAX_WAV_BYTES);
    const duration = wav && wavSeconds(wav);
    if (!duration) return reply({ error: "Invalid or overlong recording." }, 400);
    seconds = duration; kind = "voice";
  } else if (type === "application/json") {
    const bytes = await boundedBody(req, 8192);
    if (!bytes) return reply({ error: "Invalid request." }, 400);
    try {
      const body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as { kind?: unknown; text?: unknown };
      if (body.kind === "status") kind = "status";
      else if (body.kind === "text" && typeof body.text === "string" && body.text.trim().length > 0 && body.text.trim().length <= 1000) {
        kind = "text"; input = body.text.trim();
      } else return reply({ error: "Invalid request." }, 400);
    } catch { return reply({ error: "Invalid request." }, 400); }
  } else return reply({ error: "Unsupported content type." }, 415);

  const [memberships, roster] = await Promise.all([
    sb.from("memberships").select("orgs(kind)").eq("user_id", user.id),
    sb.from("labor_roster").select("user_id").eq("user_id", user.id).limit(1),
  ]);
  if (memberships.error || roster.error) return reply({ error: "Assistant unavailable." }, 503);
  const kinds = ((memberships.data ?? []) as unknown as { orgs: { kind: string } | null }[])
    .flatMap(m => m.orgs ? [m.orgs.kind] : []);
  if (roster.data?.length) kinds.push("freelancer");
  const reservation = await sb.rpc("ai_usage_reserve", { p_kind: kind, p_seconds: seconds });
  const usage = parseUsage(reservation.data);
  if (reservation.error || !usage) return reply({ error: "Plan usage is unavailable." }, 503);
  if (usage.status === "limit") return reply({ error: "Monthly allowance reached.", usage }, 429);
  if (kind === "status") return reply({ usage });

  // The reservation is intentionally retained on errors to prevent retry abuse.
  const signal = AbortSignal.any([req.signal, AbortSignal.timeout(50_000)]);
  try {
    if (wav) input = await transcribeTurn(wav, signal);
    if (featureOn("ai_account_lookups")) {
      const lookup = await accountLookup(sb, user.id, input, usage.advanced);
      if (lookup.handled) return reply({ usage, input, answer: lookup.answer });
    }
    const answer = await answerTurn(input, kinds, signal);
    return reply({ usage, input, answer });
  } catch { return reply({ error: "The assistant could not complete this turn.", usage }, 503); }
}
