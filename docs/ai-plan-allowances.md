# AI plan allowances

The existing plan catalog stores AI allowance metadata in the plan limits JSON. Basic freelancer and planner plans are configured for 5 voice minutes and 20 text messages per month. Pro planner and freelancer plans and production and labor plans are configured for 60 voice minutes and 200 text messages per licensed seat per month. Advanced assistance is marked for the paid plans.

The billing admin plan editor can change these values. Prices, trials, existing subscriptions, payment processing and provider settings remain unchanged. The plan catalog is part of the existing billing sandbox.

The values describe the intended entitlement. They do not yet meter or enforce voice or text usage. The existing allowlisted voice pilot remains separate. Before general activation, implement durable per-account and per-seat usage accounting, server-side voice termination, entitlement checks and spending controls. Define seat allocation and billing-period boundaries before enabling company quotas. Advanced account lookups and drafting also require permission-checked server tools.

Review and apply the migration only after owner approval. Verify the catalog and admin editor in a test environment first.
