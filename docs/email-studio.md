# Email Studio

Open Super Admin → Email → Email Studio. Brand Kit edits the global design. Template Builder selects a template, applies a layout, and adds or reorders blocks. Message and primary action blocks are required. The application supplies security notices, links and unsubscribe controls. The existing Email page edits each template's subject and message.

Upload PNG, JPEG or WebP images up to 512 KB to the public, immutable image library. Use the target selector to place a logo, banner or image block. Public images can be displayed in previously delivered emails.

Preview & Publish provides desktop/mobile and simulated light/dark inbox previews, saved drafts, version restoration, immediate or scheduled publishing, and a test sent only to the signed-in Super Admin's account. Tests still obey email availability and suppression rules. A scheduled design is applied by a once-per-minute Supabase pg_cron job, or earlier when the email worker runs or Studio opens. A changed published version causes a schedule conflict instead of overwriting it.

Designed marketing campaigns retain their own sections and palette. Global logo, fallback banner, width, section font and footer note still apply. Supabase Auth templates are exported from the saved global design and must be published separately in Supabase.

## Release order

1. Merge PR #238 and this change after review. Apply the email-design migration and then the Email Studio migration to the intended Supabase project after approval.
2. Deploy the updated send-email Edge Function and its shared modules, then deploy the app. The worker requires both migrations.
3. Verify a sample sent to the Super Admin, check public image URLs in an external inbox, and test scheduling with a disposable design. Confirm the app and worker use https://myavspace.app.
4. Publish Supabase Auth exports separately and test each security flow.

Rollback the app and worker before running the Studio rollback. Export history and retain public image assets if any delivered emails reference them. The provided rollback deletes those assets, so review it before running it.
