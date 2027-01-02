# Google and Apple signup

## Behavior

Join MyAVSpace offers email/password and, when enabled, Google and Apple. Users first select their account type and provide the existing registration details. Company registrations require a business email. Freelancers and coworkers can use personal email addresses. The company check blocks a maintained list of common personal domains. It cannot establish domain ownership or identify every personal email service.

The provider email must match the address entered at signup. Apple users must choose Share My Email and use an Apple Account associated with that address. A private relay address cannot be used for company registration. Apple Accounts using an iCloud address can still be used for individual signup.

A recent OAuth session with a verified Google or Apple identity can verify a new account. Password identities still use the existing inbox-and-password verification or recovery flow. Registration settings, invitations, company membership approval and admin MFA remain in effect.

## Configure production

1. Apply the social signup migration before deploying the application. Review the SQL and run the disposable database test in CI.
2. In Google Cloud, configure the OAuth consent screen and create a Web application OAuth client. Add `https://vfegzpurhlsdansctrpl.supabase.co/auth/v1/callback` as an authorized redirect URI. Configure the client ID and secret in Supabase Authentication > Providers > Google.
3. In Apple Developer, configure a primary App ID and a Services ID for web sign-in. Register the Supabase Auth domain `vfegzpurhlsdansctrpl.supabase.co` and the same HTTPS callback URL as the return URL. Configure the Services ID and generated client secret in Supabase Authentication > Providers > Apple. Rotate the Apple client secret before its expiration (at most six months).
4. In Supabase Authentication > URL Configuration, set the production site URL to `https://myavspace.app` and allow `https://myavspace.app/auth/callback`. Add specific preview callback URLs only if needed.
5. In MyAVSpace Super Admin > Content Management > Login, enable Google and Apple after the corresponding provider is configured. The buttons appear as available only when both switches are on.

Keep client secrets and Apple private keys in the provider/Supabase configuration. Never commit them or share them in chat.

## Smoke tests

- Register a company using its business address with each provider. Verify dashboard access and the recorded verification method.
- Confirm a company registration using Gmail or Apple private relay is rejected. Confirm a freelancer can register with a personal address.
- Confirm mismatched addresses and cancelled consent do not grant access. Retry the original registration after cancellation.
- Test an existing password account, a coworker awaiting approval and an admin with MFA. Confirm existing protections still apply.
