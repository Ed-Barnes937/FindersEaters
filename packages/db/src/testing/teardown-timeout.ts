// How long the database tests' global teardown (./global-setup.ts) may take
// when vitest is quit or cancelled and stops waiting for it. Every vitest
// config that uses the global setup sets its `teardownTimeout` to this, and
// the teardown tests in ./empty-database.test.ts use it as their timeout.
// Vitest's default of 10 s is too short: under a full parallel run (turbo's
// lint, typecheck, test and build at once) a teardown's drops wait on forced
// checkpoints for up to 21 s measured locally (#143). This allows about three
// times that.
export const databaseTeardownTimeout = 60_000
