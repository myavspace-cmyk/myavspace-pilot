import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_EMAIL_DESIGN as D, DEFAULT_BLOCKS, newEmailBlock, normalizeBlocks, normalizeEmailDesign } from "../../supabase/functions/_shared/email-design.ts";
import { STUDIO_LAYOUTS } from "../../supabase/functions/_shared/email-studio-layouts.ts";
import { renderTransactional } from "../../supabase/functions/_shared/transactional-email.ts";

const job = { type: "signup_admin", category: "transaction", subject: "A new sign-up", body: "Hello Alex", button: "Review", link: "/notifications", settings: { platform_name: "MyAVSpace" } };
test("legacy designs and every preset retain required blocks", () => {
  assert.deepEqual(normalizeEmailDesign({}).blocks, DEFAULT_BLOCKS);
  for (const layout of Object.values(STUDIO_LAYOUTS)) assert.deepEqual(normalizeBlocks(layout.blocks), layout.blocks);
  assert.deepEqual(normalizeBlocks([]), DEFAULT_BLOCKS);
  assert.deepEqual(normalizeBlocks([...DEFAULT_BLOCKS, DEFAULT_BLOCKS[0]]), DEFAULT_BLOCKS);
});
test("blocks render in order with escaped content and safe links", () => {
  const blocks = [newEmailBlock("heading", "heading"), ...DEFAULT_BLOCKS, { ...newEmailBlock("button", "extra"), label: "More", url: "javascript:alert(1)" }];
  blocks[0].title = "<script>News</script>";
  const out = renderTransactional({ ...job, design: { ...D, preheader: "Preview <test>", blocks } }, "https://myavspace.app");
  assert.ok(out.html.includes("&lt;script&gt;News&lt;/script&gt;"));
  assert.ok(out.html.indexOf("&lt;script&gt;") < out.html.indexOf("Hello Alex"));
  assert.ok(out.html.includes("Preview &lt;test&gt;"));
  assert.ok(!out.html.includes("javascript:") && out.html.includes("Email preferences"));
  assert.ok(out.text.includes("Review: https://myavspace.app/notifications"));
});
test("image and button blocks reject unsafe destinations", () => {
  const blocks = [...DEFAULT_BLOCKS, { ...newEmailBlock("image", "img"), url: "data:image/png;base64,abc" },
    { ...newEmailBlock("button", "btn"), url: "//evil.example", label: "Bad" }];
  const normalized = normalizeBlocks(blocks);
  assert.equal(normalized[2].url, "");
  assert.equal(normalized[3].url, "");
});
