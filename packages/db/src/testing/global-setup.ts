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
  const teardown = () => dropRunDatabases(server, runTag)
  try {
    const database = await createRunDatabase(server, runTag, 'fe_test')
    await migrateDatabase(database.url)
    project.provide('databaseUrl', database.url)
    project.provide('testRunTag', runTag)
  } catch (error) {
    await teardown()
    throw error
  }
  return teardown
}
