# AI plan allowances

The existing plan catalog stores AI allowance metadata in the plan limits JSON. Basic freelancer and planner plans are configured for 5 voice minutes and 20 text messages per month. Pro planner and freelancer plans and production and labor plans are configured for 60 voice minutes and 200 text messages per licensed seat per month. Advanced assistance is marked for the paid plans.

The billing admin plan editor can change these values. Prices, trials, existing subscriptions, payment processing and provider settings remain unchanged. The plan catalog is part of the existing billing sandbox.

The owner selected inclusion in existing paid memberships at no additional charge. There is no mandatory AI add-on, standalone subscription or $9.95 charge. Basic plans retain their smaller allowance.

Optional ways to obtain more voice time are planned. Billing admins can configure a higher monthly AI allowance and a one-time block of extra minutes in each plan. Time pack expiry is in days, with zero meaning no expiration. Prices are stored in cents. These settings remain blank until configured. Checkout, purchase fulfillment and usage accounting are not implemented or enabled in this change.

The values describe the intended entitlement. They do not yet meter or enforce voice or text usage. The existing allowlisted voice pilot remains separate. Before general activation, implement durable per-account and per-seat usage accounting, server-side voice termination, entitlement checks and spending controls. Define seat allocation and billing-period boundaries before enabling company quotas. Advanced account lookups and drafting also require permission-checked server tools.

Review and apply the migration only after owner approval. Verify the catalog and admin editor in a test environment first.

## Actual provider costs

Billing admins can open AI Costs from MAVS Admin or Plans & pricing and request a monthly provider report. Configure `OPENAI_AI_PROJECT_ID` for a project dedicated to MyAVSpace AI. The voice API key must belong to that project. `OPENAI_COSTS_ADMIN_KEY` is an optional server-only OpenAI organization Admin API credential for the Costs API. It has broader privileges than a project key. Obtain separate approval before creating or storing it. Prefer an isolated reporting service if available. Never expose it in a public environment variable.

The planning calculator allocates AI costs across paying seats. Its scenario never changes membership prices or creates charges.

The report reads provider-reported USD costs for the selected project, including signed adjustments. Reporting may lag the final invoice. No live credential or billing configuration is changed by this code.
