# External agent actions

The external agent interprets the request. MyAVSpace validates and runs a fixed, typed set of existing user RPCs using the signed-in user's permissions. No internal model call is needed. The action catalog is available through the MCP tool list_myavspace_actions.

## Consent and execution

Enable external_agent_actions alongside external_agent_connections only after applying the migration and verifying billing. The client must request both myavspace:read and myavspace:act. The user must opt in on the consent page. Existing read-only tokens stay read-only. Users can disconnect a grant in Settings.

Routine actions execute under standing consent. Financial commitments, submitted hours, job offers, rental acceptance, and team access changes require a separate review in Settings. The agent cannot move money. Live payments and private person-to-person messaging are not implemented in the current app. Use the existing billing and communication pages for unsupported workflows. Admin/security settings remain in the app.

Each request needs a UUID. Reuse it for retries with the same details. The ledger prevents a second execution for the same connection and request ID. An interrupted or uncertain result must be checked in the app before any new request. Review requests expire after 15 minutes and are rechecked against the current grant and paid entitlement.

## Deployment

Review and merge the code, approve the Supabase migration, and enable the separate action flag only after the existing external connection prerequisites are met. Test authorized and unauthorized roles, revoked grants, duplicate IDs, expired reviews, and financial review flows in staging. Check individual RPC behavior and live OAuth compatibility before production activation.
