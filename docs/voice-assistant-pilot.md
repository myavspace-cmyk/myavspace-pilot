# Voice assistant pilot

The opt-in pilot provides a floating animated character, live voice, interruptions, captions and typed messages during a voice session. It can guide users to existing screens. It cannot read live event, financial or payroll data and cannot make changes. The animation runs in the browser and is a simple original SVG character, not a phoneme-accurate lip-sync rig.

## Configuration

All settings are server-side. Keep the provider key in deployment secrets, never in source control or a `NEXT_PUBLIC_` variable.

- Add `voice_assistant` to the existing comma-separated `MAVS_FEATURES` value.
- Set `MAVS_VOICE_PILOT_USER_IDS` to a comma-separated list of approved Supabase user UUIDs.
- Set `OPENAI_API_KEY` to an approved OpenAI project key with Realtime access.

The switch, key and exact user allowlist must all be present. The session endpoint also checks authentication, account approval and email verification. HTTPS or localhost and browser microphone permission are required. Voice audio is transmitted to OpenAI during the session. Users can mute or end it. No recordings or transcripts are persisted by this implementation.

## Spending and operations

Realtime audio is billed separately from text. Review current provider pricing and obtain spending approval before configuring a key. Set provider project alerts and any available enforced limits, and verify their behavior. The app has a five-minute client timeout and a per-instance session-start limiter. Neither is a hard global spending cap. Add a durable shared quota and server-side session termination before broad rollout. Test the actual cost per conversation with the pilot users.

The provider adapter is in `src/lib/voice-assistant-provider.ts`. Keep authentication and permission checks in the application when replacing the provider. Live account lookups and actions need separate, permission-checked server tools and explicit confirmation for changes.

## Verification

Run `npm run typecheck`, `npm run test:unit` and `npm run build`. With an approved test key and allowlisted verified account, check microphone permission, interruption, captions, mute, disconnect, mobile audio playback and reduced motion. Also check that non-allowlisted and blocked accounts cannot start sessions. A live voice test incurs provider usage.
