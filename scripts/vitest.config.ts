import { databaseTeardownTimeout } from '@finders-eaters/db/testing/teardown-timeout'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    // Each wizard run is a real bash process (and many short-lived child
    // processes) driven over stdin and stdout. One file at a time keeps that
    // load from starving the other workspaces' tests, which turbo runs alongside.
    testTimeout: 60_000,
    fileParallelism: false,
    // Names and drops the throwaway database test/backup-role.test.ts makes.
    globalSetup: ['@finders-eaters/db/testing/global-setup'],
    teardownTimeout: databaseTeardownTimeout,
  },
})
