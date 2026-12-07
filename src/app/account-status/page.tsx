import { createClient } from "@/lib/supabase/server";

// Shown to an account that a MyAVSpace admin has blocked, suspended, rejected, or not approved yet.
export default async function AccountStatus() {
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
        {ok ? <a className="btn pri" href="/">Go to MyAVSpace</a>
          : <form action="/auth/signout" method="post"><button className="btn">Sign out</button></form>}
      </div>
    </main>
  );
}
