// Retired 2026-12-05. This script used to push a hand-written set of
// Realtime Database rules straight to production with a service-account key.
// The rules now live in database.rules.json, are tested against the database
// emulator in tests/integration/database-rules/, and deploy with the normal
// Firebase rules deploy. Git history keeps the old body.
console.error(
  'update-rtdb-rules.mjs is retired. The Realtime Database rules live in ' +
    'database.rules.json (tests: tests/integration/database-rules/).'
);
process.exit(1);
