"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { errMsg } from "@/lib/session";
import { adminRedirectFor } from "@/lib/admin";
import { LIMITS, PLATFORM_DEFAULT, SUGGESTED_COPY, categoriesOf, platformOf, type LandingContent } from "@/lib/landing";

const HERE = "/admin/content/landing";
const v = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const on = (f: FormData, k: string) => f.get(k) === "1";
const lines = (s: string) => s.split(/\n+/).map((x) => x.trim()).filter(Boolean);
function done(err: unknown, msg: string, anchor = ""): never {
  revalidatePath(HERE); revalidatePath("/");
  if (err) adminRedirectFor(err, HERE);
  redirect(`${HERE}?${new URLSearchParams(err ? { err: errMsg(err) } : { msg })}${anchor}`);
}
/** Concurrent admins: every write carries the draft's last-saved time from when the page was loaded and is refused if
 *  someone saved the draft since (a later save would otherwise silently discard their changes, and a publish could push
 *  a draft the publisher never saw). Returns the current admin view. */
async function fresh(sb: Awaited<ReturnType<typeof createClient>>, f: FormData) {
  const { data, error } = await sb.rpc("admin_landing");
  if (error) done(error, "");
  const cur = data as { draft: LandingContent; updated_at: string | null; updated_by: string | null; unpublished_changes: boolean };
  if (!f.has("was") || v(f, "was") !== String(cur.updated_at ?? "")) {
    revalidatePath(HERE);
    redirect(`${HERE}?${new URLSearchParams({ err: `The draft was changed${cur.updated_by ? ` by ${cur.updated_by}` : ""} after you opened this page. Nothing was changed; reload to see the latest draft.` })}`);
  }
  return cur;
}
export async function saveLanding(f: FormData) {
  const sb = await createClient();
  const data = await fresh(sb, f);
  const d = (data as { draft: LandingContent }).draft;
  // categoriesOf adds Warehouse Management to a draft saved before it existed, so the editor's fields for it are kept.
  const cats = categoriesOf(d).map((c) => ({
    ...c, title: v(f, `cat_${c.key}_title`), desc: v(f, `cat_${c.key}_desc`), image: v(f, `cat_${c.key}_image`), image_alt: v(f, `cat_${c.key}_alt`),
    link: v(f, `cat_${c.key}_link`), show: on(f, `cat_${c.key}_show`), order: Number(v(f, `cat_${c.key}_order`) || 0),
  })).sort((a, b) => a.order - b.order).map(({ order: _o, ...c }) => c); // eslint-disable-line @typescript-eslint/no-unused-vars
  const next: LandingContent = {
    hero: { title1: v(f, "h_title1"), title2: v(f, "h_title2"), tagline: v(f, "h_tagline"), body: v(f, "h_body"), image: v(f, "h_image"), image_alt: v(f, "h_image_alt"),
      join_label: v(f, "h_join"), login_label: v(f, "h_login"), phone1_image: v(f, "h_phone1"), phone2_image: v(f, "h_phone2"), show_phones: on(f, "h_phones") },
    banner: { show: on(f, "b_show"), text: v(f, "b_text"), link: v(f, "b_link"), link_label: v(f, "b_label") },
    explore: { show: on(f, "e_show"), title: v(f, "e_title"), subtitle: v(f, "e_sub"), categories: cats },
    ecosystem: { show: on(f, "eco_show"), nodes: lines(v(f, "eco_nodes")).slice(0, 8) },
    join: { show: on(f, "j_show"), title1: v(f, "j_title1"), title2: v(f, "j_title2"), subtitle: v(f, "j_sub"), body: v(f, "j_body"), benefits: lines(v(f, "j_benefits")), cta_label: v(f, "j_cta") },
    strip: { show: on(f, "s_show"), images: d.strip.images.map((_, i) => ({ image: v(f, `s_${i}_image`), alt: v(f, `s_${i}_alt`), label: v(f, `s_${i}_label`) })) },
    login: { image: v(f, "l_image"), darkness: Math.round(Number(v(f, "l_dark") || 75)), logo: v(f, "l_logo"), heading: v(f, "l_heading"),
      subtitle: v(f, "l_sub"), slogan: v(f, "l_slogan"), providers: { google: on(f, "l_google"), apple: on(f, "l_apple"), azure: on(f, "l_azure") } },
    // Platform sections (account types, show flow, pilot note): same document, no database change.
    pilot: { show: on(f, "p_show"), text: v(f, "p_text").slice(0, LIMITS.text) },
    roles: { show: on(f, "r_show"), title: v(f, "r_title"), subtitle: v(f, "r_sub"), cards: PLATFORM_DEFAULT.roles.cards.map((c) => ({ key: c.key,
      title: v(f, `r_${c.key}_title`) || c.title, who: v(f, `r_${c.key}_who`), show: on(f, `r_${c.key}_show`),
      benefits: lines(v(f, `r_${c.key}_benefits`)).slice(0, LIMITS.roleBenefits), planned: lines(v(f, `r_${c.key}_planned`)).slice(0, LIMITS.rolePlanned) })) },
    workflow: { show: on(f, "w_show"), title: v(f, "w_title"), subtitle: v(f, "w_sub"), note: v(f, "w_note").slice(0, LIMITS.text),
      steps: Array.from({ length: LIMITS.steps }, (_, i) => ({ title: v(f, `w_${i}_title`), body: v(f, `w_${i}_body`) })).filter((x) => x.title) },
    footer: { about: v(f, "f_about"), copyright: v(f, "f_copy"), social: { instagram: v(f, "f_instagram"), linkedin: v(f, "f_linkedin"), facebook: v(f, "f_facebook"), youtube: v(f, "f_youtube") } },
  };
  done((await sb.rpc("admin_landing_save", { p: next })).error, "Draft saved. Preview it, then publish when it's ready.");
}
export async function publishLanding(f: FormData) {
  const sb = await createClient();
  // The undo copy kept by "Load suggested copy" is draft-only: drop it before publishing so it never reaches the public page data.
  const cur = await fresh(sb, f);
  const dd = (cur as { draft: LandingContent }).draft;
  if (dd.previous_copy !== undefined) {
    const { previous_copy: _p, ...clean } = dd; // eslint-disable-line @typescript-eslint/no-unused-vars
    const { error: e1 } = await sb.rpc("admin_landing_save", { p: clean });
    if (e1) done(e1, "");
  }
  const { data, error } = await sb.rpc("admin_landing_publish");
  done(error, `Published (version ${data}). Visitors see it now.`);
}
export async function restoreLanding(f: FormData) {
  const sb = await createClient();
  await fresh(sb, f);
  done((await sb.rpc("admin_landing_restore", { p_version: Number(v(f, "version")) })).error, `Version ${v(f, "version")} copied into the draft. Publish to make it live.`);
}

// Loads the suggested platform copy into the DRAFT hero, Join and network-diagram text (and the platform sections, if the
// draft has none yet). Nothing changes for visitors until an admin previews and publishes.
// Guard: when the draft has unpublished work, nothing changes unless the admin ticked the confirmation (checked again
// here, not only in the form). The replaced text is kept in the draft so "Undo suggested copy" can put it back.
export async function loadSuggestedCopy(f: FormData) {
  const sb = await createClient();
  const data = await fresh(sb, f);
  const a = data as { draft: LandingContent; unpublished_changes: boolean };
  const d = a.draft;
  if (a.unpublished_changes && f.get("confirm") !== "1")
    done(new Error("Nothing changed. The draft has unpublished work: tick the box to confirm replacing its hero, Join and diagram text."), "", "#suggested");
  const previous_copy = { hero: { title1: d.hero.title1, title2: d.hero.title2, tagline: d.hero.tagline, body: d.hero.body },
    join: { title1: d.join.title1, title2: d.join.title2, subtitle: d.join.subtitle, body: d.join.body, benefits: d.join.benefits }, ecosystem: { nodes: d.ecosystem.nodes } };
  const next: LandingContent = { ...d, ...platformOf(d), previous_copy,
    hero: { ...d.hero, ...SUGGESTED_COPY.hero }, join: { ...d.join, ...SUGGESTED_COPY.join }, ecosystem: { ...d.ecosystem, ...SUGGESTED_COPY.ecosystem } };
  done((await sb.rpc("admin_landing_save", { p: next })).error, "Suggested copy loaded into the draft. Preview it, edit anything, then publish, or undo it.", "#suggested");
}

// Puts back the hero, Join and diagram text that "Load suggested copy" replaced (only while that copy is still in the draft).
export async function undoSuggestedCopy(f: FormData) {
  const sb = await createClient();
  const data = await fresh(sb, f);
  const d = (data as { draft: LandingContent }).draft;
  const prev = d.previous_copy as { hero: Partial<LandingContent["hero"]>; join: Partial<LandingContent["join"]>; ecosystem: Partial<LandingContent["ecosystem"]> } | undefined;
  if (!prev) done(new Error("There is no suggested copy to undo."), "", "#suggested");
  const { previous_copy: _p, ...rest } = d; // eslint-disable-line @typescript-eslint/no-unused-vars
  const next: LandingContent = { ...rest, hero: { ...d.hero, ...prev!.hero }, join: { ...d.join, ...prev!.join }, ecosystem: { ...d.ecosystem, ...prev!.ecosystem } };
  done((await sb.rpc("admin_landing_save", { p: next })).error, "Your previous hero, Join and diagram text is back in the draft.", "#suggested");
}
