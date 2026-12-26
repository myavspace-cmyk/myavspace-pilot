# Account Executive sales workspace

Account Executives with View assigned accounts can open the sales workspace. Super Admins grant the new pipeline, outreach, quotes, and commissions permissions in Admin > Account Executives. Existing grants do not expand automatically.

Pipeline permission lets an AE select an unclaimed production company and manage its opportunities. Each company has one sales owner. Super Admins can transfer ownership with a reason. Transfers preserve the original owner of already-won commissions.

Quotes are drafted with item descriptions, quantities and unit prices. Publishing makes a quote available to approved admins of that production company in Sales quotes. A company admin can accept or decline an unexpired quote. Published quotes cannot be edited. Create a new quote for revisions.

Outreach uses the existing email queue and requires an approved production company admin who opted in to marketing email. Drafting does not send. The Send action queues one message and the workspace shows the delivery status. Existing email provider settings and consent checks govern delivery. Replies use the existing email service configuration.

Super Admins set a default percentage for future closed-won opportunities and may adjust a closed-won rate with an audit reason. The commission basis is the booked opportunity value at close. The default starts at 0%. This workspace records calculated commissions and does not issue payments.

## Rollout

Apply the migration through the approved database release process before granting the new permissions. Confirm the existing account_executives feature is enabled. Review email provider and marketing consent configuration before sending. No production migration, email delivery or payout is performed by this change.
