import { databaseTeardownTimeout } from '@finders-eaters/db/testing/teardown-timeout'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    globalSetup: ['@finders-eaters/db/testing/global-setup', './src/kb-test-setup.ts'],
    teardownTimeout: databaseTeardownTimeout,
  },
})
