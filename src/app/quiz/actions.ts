"use server";
import { redirect } from "next/navigation";
import { requireUser, errMsg } from "@/lib/session";

// Answers go to the database for grading against the locked quiz version; the app never sees which option is right.
export async function submitQuiz(f: FormData) {
  const position = String(f.get("position") ?? "");
  const session = String(f.get("session") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(position) || !/^[0-9a-f-]{36}$/i.test(session)) redirect("/quiz?err=Unknown%20quiz");
  const answers: Record<string, number> = {};
  for (const [k, v] of f.entries()) {
    const m = /^q_([0-9a-f-]{36})$/i.exec(k);
    if (m && /^\d$/.test(String(v))) answers[m[1]] = Number(v);
  }
  const s = await requireUser({ shell: false });
  const { data, error } = await s.supabase.rpc("quiz_submit_session", { p_session: session, p_answers: answers });
  if (error) redirect(`/quiz/${position}?err=${encodeURIComponent(errMsg(error))}`);
  const r = (data as { score: number; total: number; passed: boolean }[])[0];
  const a = Buffer.from(JSON.stringify(answers)).toString("base64url");
  redirect(`/quiz/${position}?score=${r.score}&total=${r.total}&passed=${r.passed ? 1 : 0}&session=${session}&a=${a}`);
}
