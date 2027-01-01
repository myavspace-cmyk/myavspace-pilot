# Browser checks

Each `*-check.mjs` file signs in as the fictional example.com test accounts and checks one part of the app on a deployed URL. They use Playwright and the pilot Supabase project's publishable key.

## Setup

```
npm install
npx playwright install chromium
cp .env.test.example .env.test   # fill in BASE_URL, SUPABASE_URL, SUPABASE_KEY, PILOT_PW
```

## Running

```
npm run test:list     # every check, and whether it changes pilot data
npm run test:safe     # read-only page checks, fine against the live pilot
node tests/run.mjs crew-check quotes-check   # named checks
```

Checks marked "writes" create stamped QA records, approve quotes, send offers and so on. Run them against a Vercel preview link or a fresh fictional show, not a show you are demoing.

Screenshots go to `shots/` (not committed).

## Tools (not checks)

- `seed-demo.mjs` fills the pilot with a fictional scenario at every stage. Run once.
- `import-av-directory.mjs` imports the master position directory. Safe to run twice.

## Auto logout (no deployment needed)

`tests/browser/auto-logout-check.mjs` checks the timer, tabs, reopening and Settings control with simulated time and an in-memory auth server. The command is at the top of the file.

## After each change

1. CI on GitHub runs the type check and build on every push and pull request.
2. Open the Vercel preview link for the change and run `npm run test:safe` against it.
3. Run the "writes" checks for the area you changed.
