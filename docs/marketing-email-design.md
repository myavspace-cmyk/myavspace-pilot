# Marketing email designs

The Communications designer saves reusable email-only marketing templates using the existing communications tables and approval workflow. The editor supports starting layouts, colors, a public HTTPS banner image, sections, buttons, and desktop/mobile previews. Existing plain-text templates remain supported.

## Release order

1. Obtain the usual approval for the production release. Deploy the updated `send-email` Edge Function with its `_shared/marketing-design.ts` dependency first. It remains compatible with existing emails.
2. Verify the deployed worker version and its existing queue/secret configuration. Set `MARKETING_DESIGN_READY=true` in the application environment only after the updated worker is available. Until then, designed drafts can be saved but their test, submit and approval actions are blocked.
3. In Admin → Communications → Marketing template designer, save a design. Select Use it, save a campaign draft and send yourself a test through the existing workflow. Check the delivered message and unsubscribe link before sending to an audience.

The design is stored in the existing message body with a versioned, encoded format. Only email is supported for designed templates. The worker escapes text and validates URLs and colors. Marketing consent, unsubscribe handling, recipient confirmation and second-admin approvals remain in the existing communications workflow. No database migration is included.
