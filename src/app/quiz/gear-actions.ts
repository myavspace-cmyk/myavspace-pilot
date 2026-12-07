"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";

const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const isId = (x: string) => /^[0-9a-f-]{36}$/i.test(x);

// Tech: tick / untick "I can run this"
export async function toggleCanRun(f: FormData) {
  const sb = await createClient();
  const pos = v(f, "position");
  if (!isId(pos)) redirect("/quiz");
  const { error } = await sb.rpc("set_can_run", { p_gear: v(f, "gear"), p_on: v(f, "on") === "1" });
  revalidatePath(`/quiz/${pos}/gear`);
  redirect(`/quiz/${pos}/gear${error ? `?err=${encodeURIComponent(errMsg(error))}` : ""}#g-${v(f, "gear")}`);
}

// Tech: hand in the gear quiz (graded in the database)
export async function submitGearQuiz(f: FormData) {
  const sb = await createClient();
  const pos = v(f, "position"); const session = v(f, "session");
  if (!isId(pos) || !isId(session)) redirect("/quiz");
  const answers: Record<string, number> = {};
  for (const [k, val] of f.entries()) {
    const m = /^q_([0-9a-f-]{36})$/i.exec(k);
    if (m && /^\d$/.test(String(val))) answers[m[1]] = Number(val);
  }
  const { data, error } = await sb.rpc("gear_quiz_submit", { p_session: session, p_answers: answers });
  if (error) redirect(`/quiz/${pos}/gear?err=${encodeURIComponent(errMsg(error))}`);
  const r = (data as { score: number; total: number; passed: boolean }[])[0];
  redirect(`/quiz/${pos}/gear/quiz?score=${r.score}&total=${r.total}&passed=${r.passed ? 1 : 0}`);
}
