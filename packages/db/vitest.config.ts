import { databaseTeardownTimeout } from './src/testing/teardown-timeout.ts'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    globalSetup: ['src/testing/global-setup.ts'],
    teardownTimeout: databaseTeardownTimeout,
  },
})
