import { redirect } from "next/navigation";
export default async function EmailDesignRedirect({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { scope } = await searchParams;
  redirect("/admin/email/studio" + (scope && /^[a-z0-9_]{1,80}$/.test(scope) ? "?scope=" + scope : ""));
}
