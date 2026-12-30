# External AI connections

Paid-plan members can authorize a compatible MCP client to read their own schedule and permitted quote statuses. The first release is read-only. Company access uses the same permission checks as the existing account lookup code. External agents receive the requested results, so the consent screen explains this before authorization.

## Deployment

1. Review and apply 20261230160000_external_agent_connections.sql in Supabase. It creates revocable grants and checks both an active paid-tier plan and a verified, unexpired payment entitlement on every request. Free, trial, expired and canceled plans do not qualify. The current app uses simulated billing. Before activation, integrate the trusted billing webhook with agent_paid_entitlements using the payer ID, payment reference and verified paid-through date. Revoke or shorten the entitlement on refunds or cancellation as appropriate. Only service_role can write this table; sandbox selections alone never grant access.
2. Set NEXT_PUBLIC_SITE_URL to the canonical HTTPS origin. Set MAVS_AGENT_TOKEN_SECRET to 32 random bytes encoded as 64 hex characters in the server's sensitive environment variables. Keep it private and rotate to invalidate outstanding tokens.
3. Register the exact client metadata URL and callback displayed by the compatible client's connection setup in MAVS_AGENT_CLIENT_ID and MAVS_AGENT_REDIRECT_URI. Only this pinned client is accepted. Client metadata must support public-client PKCE S256. Review the URLs before configuring them.
4. Enable external_agent_connections in MAVS_FEATURES, preserving other flags, and redeploy after owner approval.
5. Test a paid account, a free account, a canceled plan, a revoked grant, and a cross-account request. Verify the client discovers the protected resource and authorization metadata. Connection tokens expire when the underlying MyAVSpace session expires or after 45 minutes, whichever comes first. Reconnect to renew.

## Client setup

The MCP endpoint is /api/agent/mcp. OAuth uses authorization code with S256 PKCE and a single read scope. The client must support remote MCP, OAuth and client ID metadata documents. No dynamic client registration or refresh tokens are provided in this first release. Client availability and configuration depend on the external assistant.

Users manage and revoke grants in Settings, External AI connections. Each grant permits up to 60 tool calls per minute. Revocation and plan changes are checked on every request. There are no booking, messaging or payment tools. The external assistant may have its own charges; MyAVSpace does not charge OpenAI model tokens for these tool calls.
