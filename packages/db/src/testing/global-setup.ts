// Vitest global setup for database tests (docs/spec/v0.1.md section 17.2).
// One Postgres container serves the run (the CI service container, or Docker
// Compose locally). Each run tags its databases with a tag of its own, creates
// its migrated database and applies the migrations once. Its teardown drops
// every database the run made, tests' throwaway ones included, and fails the
// run if any is left (./empty-database.ts says why tests do not drop their
// own). The tags keep concurrent runs from touching each other's databases.
//
// Use it from a workspace's vitest.config.ts:
//   test: { globalSetup: ['@finders-eaters/db/testing/global-setup'] }
import type { TestProject } from 'vitest/node'
import { migrateDatabase } from '../migrate.ts'
import { createRunDatabase, dropRunDatabases, newRunTag, serverUrl } from './empty-database.ts'
import './provided-context.ts'

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const server = serverUrl()
  const runTag = newRunTag()
  const teardown = () => dropDatabases(server, runTag)
  try {
    const database = await createRunDatabase(server, runTag, 'fe_test')
    await migrateDatabase(database.url)
    project.provide('databaseUrl', database.url)
    project.provide('testRunTag', runTag)
  } catch (error) {
    // The setup's own error is the one to report; a failed drop only adds to it.
    await teardown().catch((dropError: unknown) => {
      console.error(`Database test run ${runTag}: could not drop its databases`, dropError)
    })
    throw error
  }
  return teardown
}

// The drops wait on forced checkpoints and can take seconds under load, so the
// teardown logs how long it took. `vitest run` waits for the teardown however
// long it takes, but a run that is quit or cancelled gives it only
// `teardownTimeout` (./teardown-timeout.ts), then ends the process with the
// exit code set at that moment. So the run is marked failed until the drops
// finish: a teardown cut off fails the run instead of passing with databases
// left behind.
async function dropDatabases(server: string, runTag: string): Promise<void> {
  const exitCode = process.exitCode
  process.exitCode = 1
  const started = performance.now()
  await dropRunDatabases(server, runTag)
  const seconds = ((performance.now() - started) / 1000).toFixed(1)
  console.log(`Database test run ${runTag}: teardown dropped its databases in ${seconds} s`)
  process.exitCode = exitCode
}
