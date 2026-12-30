import { createHash } from "node:crypto";
import { featureOn } from "@/lib/flags";
import { assistantAccess } from "@/lib/ai-access-policy";
import { assistantInstructions, pilotAllows } from "@/lib/voice-assistant-policy";

// Server-only configuration. A feature switch alone cannot start a paid session.
export function voicePilotAvailable(userId: string): boolean {
  return featureOn("voice_assistant") && !!process.env.OPENAI_API_KEY
    && pilotAllows(userId, process.env.MAVS_VOICE_PILOT_USER_IDS);
}

// General access always requires metering and account-aware authorization.
export function assistantAvailable(userId: string): boolean {
  return assistantAccess({
    userId,
    general: featureOn("ai_general_availability"),
    voice: featureOn("voice_assistant"),
    metered: featureOn("ai_usage_enforcement"),
    lookups: featureOn("ai_account_lookups"),
    keyPresent: !!process.env.OPENAI_API_KEY,
    pilotAllowed: pilotAllows(userId, process.env.MAVS_VOICE_PILOT_USER_IDS),
  });
}

// Keep the provider integration separate from the app and never send the API key to the browser.
export async function connectVoiceProvider(sdp: string, userId: string, kinds: string[], signal: AbortSignal) {
  const form = new FormData();
  form.set("sdp", sdp);
  form.set("session", JSON.stringify({
    type: "realtime",
    model: "gpt-realtime-2.1",
    instructions: assistantInstructions(kinds),
    max_output_tokens: 1024,
    audio: {
      input: { turn_detection: { type: "semantic_vad", interrupt_response: true } },
      output: { voice: "marin" },
    },
  }));
  return fetch("https://api.openai.com/v1/realtime/calls", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      "OpenAI-Safety-Identifier": createHash("sha256").update(userId).digest("hex"),
    },
    body: form, signal, cache: "no-store",
  });
}
