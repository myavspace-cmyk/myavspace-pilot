import { redirect } from "next/navigation";

export default async function Calendar({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const q = new URLSearchParams({ v: "agenda" });
  if (sp.msg) q.set("msg", sp.msg);
  if (sp.err) q.set("err", sp.err);
  redirect(`/schedule?${q}`);
}
