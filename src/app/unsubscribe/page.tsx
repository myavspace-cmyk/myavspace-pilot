import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

// Unsubscribe from optional MyAVSpace email (announcements, or reminders with ?c=reminders) from the link in the email.
// A button, not an automatic action on page load, so link scanners in mail apps can't unsubscribe people by accident.
// Mail apps that support one-click unsubscribe use POST /api/unsubscribe instead.
export const dynamic = "force-dynamic";
const LABEL: Record<string, string> = { announcements: "news, announcements and offers", reminders: "reminder emails" };
async function unsubscribe(f: FormData) {
  "use server";
  const c = String(f.get("c") ?? "") === "reminders" ? "reminders" : "announcements";
  const sb = await createClient();
  const { data } = await sb.rpc("comm_unsubscribe_category", { p_token: String(f.get("t") ?? ""), p_cat: c });
  redirect(`/unsubscribe?c=${c}&done=${data === "ok" ? "1" : "0"}`);
}
export default async function Unsubscribe({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const c = sp.c === "reminders" ? "reminders" : "announcements";
  return (
    <div className="auth"><div className="box">
      <div className="logo"><i></i>MyAVSpace</div>
      {sp.done === "1" ? <><h2>You&apos;re unsubscribed</h2><p>You won&apos;t get MyAVSpace {LABEL[c]} by email any more. Sign-in, security and work emails (offers, schedule changes, invoices) still come through. You can turn it back on under Settings &gt; Email &amp; notifications.</p></>
        : sp.done === "0" ? <><h2>That link didn&apos;t work</h2><p>Sign in and change your choices under Settings &gt; Email &amp; notifications.</p></>
        : <><h2>Stop {LABEL[c]} by email?</h2><p>You&apos;ll still get sign-in, security and work emails.</p>
          <form action={unsubscribe}><input type="hidden" name="t" value={sp.t ?? ""} /><input type="hidden" name="c" value={c} /><button className="btn pri">Unsubscribe</button></form></>}
      <p className="small mut" style={{ marginTop: 16 }}><a href="/">MyAVSpace</a></p>
    </div></div>
  );
}
