# Marketing email designs

The Communications designer saves reusable email-only marketing templates using the existing communications tables and approval workflow. The editor supports starting layouts, colors, a public HTTPS banner image, sections, buttons, and desktop/mobile previews. Existing plain-text templates remain supported.

## Release order

1. Obtain the usual approval for the production release. Deploy the updated `send-email` Edge Function with its `_shared/marketing-design.ts` dependency first. It remains compatible with existing emails.
2. Verify the deployed worker version and its existing queue/secret configuration. Set `MARKETING_DESIGN_READY=true` in the application environment only after the updated worker is available. Until then, designed drafts can be saved but their test, submit and approval actions are blocked.
3. In Admin → Communications → Marketing template designer, save a design. Select Use it, save a campaign draft and send yourself a test through the existing workflow. Check the delivered message and unsubscribe link before sending to an audience.

The design is stored in the existing message body with a versioned, encoded format. Only email is supported for designed templates. The worker escapes text and validates URLs and colors. Marketing consent, unsubscribe handling, recipient confirmation and second-admin approvals remain in the existing communications workflow. No database migration is included.

## Checks before sending (review follow-up)

- **Postal address.** Marketing emails must include a postal address. Submitting or approving a Marketing email is refused until **Admin → Settings → Mailing address** is filled in. Tests to yourself are still allowed.
- **Readable colours.** A design is refused if white text on the accent or header colour, or the text colour on white, is below 4.5:1 contrast. The editor shows the problem as you edit.
- **Preview.** It uses the real site address and the platform name, mailing address and support email, so it matches the delivered email. Only the sample name and the unsubscribe token differ.
- **Shared rendering.** The worker and the previews render through `renderDesignedJob` / `renderMarketing` in `supabase/functions/_shared/marketing-design.ts`.

## Designer tools

- **Reorder sections.** Use Move up / Move down on each section. The email follows the new order.
- **Duplicate.** Each template has a Duplicate button. It makes an active copy ("Copy of …") through the normal template save, with the same category and channels. A copied designed template opens in the designer.
- **Preview text.** A short line (up to 150 characters) that inbox apps show next to the subject. If it's empty, the subject is used. `{{first_name}}` works here too. It's stored inside the design, so no database change is needed. The updated `send-email` worker uses it.
- **Brand colours.** Six built-in colour sets, all readable, plus the colours of any saved designed template. Applying one changes only the colours.

Consent and unsubscribe don't change: the footer wording, the email preferences link and the unsubscribe link are always added.
## Database safeguards (migration 20261231020000, needs approval)

- **Worker capability (P1).** The updated `send-email` worker claims with `p_caps = ['marketing_design_v1']`. Designed newsletters (including tests) are only handed to a worker that sends that; any other worker still gets every other email and leaves designs queued.
- **Design rules (P2).** A designed body must be Marketing, email only, and at most 19,000 characters. This is checked on save (messages and templates), and again at submit and approval.
- **Postal address (P3).** A Marketing email can't be submitted or approved without a mailing address in Admin → Settings. Sending it back to draft, in-app-only marketing and service messages aren't affected.

Rollout can go in either order. The new worker falls back to the old claim if the migration isn't applied yet, and an old worker simply never receives designs once it is.

Rollback is `supabase/rollback/20261231020000_marketing_design_safeguards_rollback.sql`. It restores the five saved definitions exactly. `tests/db/marketing-safeguards/run.sh` (also run in CI) checks the round trip.

**Note:** with P3 applied, *every* Marketing email (designed or plain) needs the mailing address before it can be submitted. The app check from #192 already enforces this. The production mailing address is currently empty.

## Send-time address hold (migration 20261231030000, needs approval)

Every Marketing email (email types in the Marketing/announcement category, including sales outreach) is checked again at the moment it leaves the queue. This covers scheduled campaigns, retries, and sends approved before the address was removed.

- **Missing or blank address:** the email stays queued and is marked held. It doesn't expire, and admins get a dashboard alert.
- **Everything else** (service, security, work emails, reminders, tests to yourself) is sent as usual.
- **Resuming:** held emails never go out by themselves. Once the address is back, an admin uses Admin → Email to **Resume and send** or **Don't send them**. Both need a fresh sign-in and the number of held emails typed to confirm.
- **Safety on resume:** resuming re-queues the same rows with the same idempotency keys, and the claim re-checks consent, so anyone who unsubscribed in the meantime is skipped.
- **Rollback:** `supabase/rollback/20261231030000_marketing_send_hold_rollback.sql` refuses to run while any email is held.
- **Tests:** `tests/db/marketing-send-hold/run.sh` (also run in CI).
