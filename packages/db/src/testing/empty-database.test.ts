// Every database a test run creates carries the run's tag, so the run's global
// teardown can find and drop all of them, the failed tests' included.
import { inject, it, expect } from 'vitest'

import { createEmptyDatabase, runDatabaseNames, serverUrl } from './empty-database.ts'
import './provided-context.ts'

const nameOf = (url: string) => new URL(url).pathname.slice(1)

it("lists the run's migrated database and each empty one a test makes as the run's databases", async () => {
  const empty = await createEmptyDatabase('fe_test')

  const names = await runDatabaseNames(serverUrl(), inject('testRunTag'))

  expect(names).toContain(nameOf(inject('databaseUrl')))
  expect(names).toContain(nameOf(empty.url))
})
