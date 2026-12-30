import { assistantInstructions } from "@/lib/voice-assistant-policy";

// All provider calls stay on the server. Each request has bounded input/output.
const headers = () => ({ Authorization: `Bearer ${process.env.OPENAI_API_KEY}` });
const endpoint = "https://api.openai.com/v1";
export async function transcribeTurn(wav: Uint8Array, signal: AbortSignal): Promise<string> {
  const form = new FormData();
  form.set("model", "gpt-transcribe");
  form.set("file", new Blob([new Uint8Array(wav)], { type: "audio/wav" }), "turn.wav");
  const r = await fetch(endpoint + "/audio/transcriptions", { method: "POST", headers: headers(), body: form, signal });
  if (!r.ok) throw new Error("Provider unavailable");
  const data = await r.json() as { text?: unknown };
  if (typeof data.text !== "string" || !data.text.trim()) throw new Error("No transcript");
  return data.text.trim().slice(0, 1000);
}

export async function answerTurn(input: string, kinds: string[], signal: AbortSignal): Promise<string> {
  const r = await fetch(endpoint + "/responses", {
    method: "POST", headers: { ...headers(), "Content-Type": "application/json" }, signal,
    body: JSON.stringify({ model: "gpt-4.1-mini", instructions: assistantInstructions(kinds),
      input, max_output_tokens: 180, store: false }),
  });
  if (!r.ok) throw new Error("Provider unavailable");
  const data = await r.json() as { output?: { content?: { type?: string; text?: string }[] }[] };
  const answer = (data.output ?? []).flatMap(x => x.content ?? [])
    .filter(x => x.type === "output_text" && typeof x.text === "string").map(x => x.text).join("\n").trim();
  if (!answer) throw new Error("Empty response");
  return answer.slice(0, 600);
}

