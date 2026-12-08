import { createClient } from "@/lib/supabase/server";

// One-click unsubscribe from MyAVSpace marketing email (the link goes in every marketing email once email is connected).
// A button, not an automatic action on page load, so link scanners in mail apps can't unsubscribe people by accident.
export const dynamic = "force-dynamic";
async function unsubscribe(f: FormData) {
  "use server";
  const { redirect } = await import("next/navigation");
  const sb = await createClient();
  const { data } = await sb.rpc("comm_unsubscribe", { p_token: String(f.get("t") ?? "") });
  redirect(`/unsubscribe?done=${data === "ok" ? "1" : "0"}`);
}
export default async function Unsubscribe({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  return (
    <div className="auth"><div className="box">
      <div className="logo"><i></i>MyAVSpace</div>
      {sp.done === "1" ? <><h2>You&apos;re unsubscribed</h2><p>You won&apos;t get MyAVSpace marketing email any more. Account and security notices still come through.</p></>
        : sp.done === "0" ? <><h2>That link didn&apos;t work</h2><p>Sign in and change your choices under Settings &gt; Messages.</p></>
        : <><h2>Unsubscribe from marketing email?</h2><p>You&apos;ll still get account and security notices.</p>
          <form action={unsubscribe}><input type="hidden" name="t" value={sp.t ?? ""} /><button className="btn pri">Unsubscribe</button></form></>}
      <p className="small mut" style={{ marginTop: 16 }}><a href="/">MyAVSpace</a></p>
    </div></div>
  );
}
