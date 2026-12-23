// How long the database tests' global teardown (./global-setup.ts) may take
// when vitest is quit or cancelled and stops waiting for it. Every vitest
// config that uses the global setup sets its `teardownTimeout` to this, and
// the teardown tests in ./empty-database.test.ts use it as their timeout.
// Vitest's default of 10 s is too short: under a full parallel run each drop
// waits on a forced checkpoint behind the other workspaces' ones (#143).
// Measured worst case: see the PR for #143.
export const databaseTeardownTimeout = 60_000
