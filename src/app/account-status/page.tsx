import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

async function appeal(f: FormData) {
  "use server";
  const sb = await createClient();
  const { error } = await sb.rpc("support_create", { p_kind: "appeal", p_subject: "Account appeal", p_body: String(f.get("body") ?? ""), p_target_type: null, p_target_id: null });
  redirect(`/account-status?${error ? `err=${encodeURIComponent(error.message)}` : "sent=1"}`);
}

// Shown to an account that a MyAVSpace admin has blocked, suspended, rejected, or not approved yet.
export default async function AccountStatus({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const sb = await createClient();
  const { data } = await sb.rpc("my_account_state");
  const st = (data as { approval: string; blocked: boolean; suspended_until: string | null; reason: string | null }[] | null)?.[0];
  const until = st?.suspended_until ? new Date(st.suspended_until).toLocaleString("en-US", { month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET" : null;
  const [title, body] = !st ? ["You're signed out", "Sign in to continue."]
    : st.blocked ? ["Your account is blocked", "You can't use MyAVSpace right now. If you think this is a mistake, contact MyAVSpace."]
    : st.approval === "rejected" ? ["Your sign-up wasn't approved", "If you think this is a mistake, contact MyAVSpace."]
    : st.approval === "pending" ? ["Your account is waiting for approval", "MyAVSpace will review it soon. Try signing in again later."]
    : until ? ["Your account is suspended", `You can sign in again after ${until}.`]
    : ["Your account is active", "You can go back to MyAVSpace."];
  const ok = st && !st.blocked && st.approval === "approved" && !until;
  return (
    <main style={{ maxWidth: 520, margin: "12vh auto", padding: "0 20px" }}>
      <div className="box" style={{ padding: 24 }} data-testid="account-status">
        <h1 style={{ marginTop: 0, fontSize: 24 }}>{title}</h1>
        <p>{body}</p>
        {st?.reason && !ok && <p className="small mut">Reason: {st.reason}</p>}
        {st && !ok && st.approval !== "pending" && (sp.sent ? <p className="flash ok" data-testid="appeal-sent">Your appeal was sent. A MyAVSpace admin will review it.</p>
          : <form action={appeal} style={{ margin: "12px 0" }} data-testid="appeal-form">
            {sp.err && <p className="flash err">{sp.err}</p>}
            <label className="f">Appeal this decision<textarea name="body" rows={4} required minLength={10} maxLength={4000} placeholder="Tell us why you think this should change." /></label>
            <button className="btn" style={{ marginTop: 8 }}>Send appeal</button></form>)}
        {ok ? <a className="btn pri" href="/">Go to MyAVSpace</a>
          : <form action="/auth/signout" method="post"><button className="btn">Sign out</button></form>}
      </div>
    </main>
  );
}
