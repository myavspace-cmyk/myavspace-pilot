import { createClient } from "@/lib/supabase/server";
import Markdown from "../Markdown";

export const metadata = { title: "Maintenance · MyAVSpace" };
export const dynamic = "force-dynamic";

// Shown to members while maintenance mode is on (admins can still work in MAVS Admin).
export default async function Maintenance() {
  const sb = await createClient();
  const [{ data: m }, { data: notes }] = await Promise.all([sb.rpc("maintenance_info"), sb.rpc("content_live", { p_kinds: ["maintenance"] })]);
  const info = (m ?? {}) as { on?: boolean; message?: string; until?: string | null };
  const note = ((notes ?? []) as { title: string; body: string | null }[])[0];
  return (
    <div className="auth"><div className="box">
      <div className="logo"><i></i>MyAVSpace</div>
      <h2 style={{ marginTop: 8 }}>{info.on ? "We'll be right back" : "MyAVSpace is up"}</h2>
      {info.on ? <><p>{info.message}</p>{info.until && <p className="small mut">Expected back: {info.until}</p>}{note && <Markdown text={note.body} />}</>
        : <p><a href="/">Go to MyAVSpace</a></p>}
    </div></div>
  );
}
