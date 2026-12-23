// Every database a test run creates carries the run's tag, so the run's global
// teardown can find and drop all of them, the failed tests' included.
import { randomBytes } from 'node:crypto'
import pg from 'pg'
import { describe, inject, it, expect } from 'vitest'

import {
  createEmptyDatabase,
  createRunDatabase,
  dropRunDatabases,
  runDatabaseNames,
  serverUrl,
} from './empty-database.ts'
import { databaseTeardownTimeout } from './teardown-timeout.ts'
import './provided-context.ts'

const nameOf = (url: string) => new URL(url).pathname.slice(1)

// A tag of its own for a test that runs a teardown, nested inside this run's
// tag so that, if the test fails part way, the run's own teardown still drops
// what it made. The teardown under test is the only drop these tests make.
const nestedTag = () => `${randomBytes(4).toString('hex')}_${inject('testRunTag')}`

async function onServer(work: (client: pg.Client) => Promise<unknown>): Promise<void> {
  const client = new pg.Client({ connectionString: serverUrl() })
  await client.connect()
  try {
    await work(client)
  } finally {
    await client.end()
  }
}

it("lists the run's migrated database and each empty one a test makes as the run's databases", async () => {
  const empty = await createEmptyDatabase('fe_test')

  const names = await runDatabaseNames(serverUrl(), inject('testRunTag'))

  expect(names).toContain(nameOf(inject('databaseUrl')))
  expect(names).toContain(nameOf(empty.url))
})

// These run a real teardown, whose drops wait on checkpoints for as long as the
// run's own teardown does, so they get the same time.
describe('the teardown', { timeout: databaseTeardownTimeout }, () => {
  it("drops every database the run made and leaves other runs' databases alone", async () => {
    const tag = nestedTag()
    const first = await createRunDatabase(serverUrl(), tag, 'fe_test')
    const second = await createRunDatabase(serverUrl(), tag, 'fe_test')
    const otherRuns = await createEmptyDatabase('fe_test')

    await dropRunDatabases(serverUrl(), tag)

    const names = await runDatabaseNames(serverUrl(), inject('testRunTag'))
    expect(names).not.toContain(nameOf(first.url))
    expect(names).not.toContain(nameOf(second.url))
    expect(names).toContain(nameOf(otherRuns.url))
  })

  it('fails the run, naming the database, when one cannot be dropped', async () => {
    const tag = nestedTag()
    const droppable = await createRunDatabase(serverUrl(), tag, 'fe_test')
    const stuck = nameOf((await createRunDatabase(serverUrl(), tag, 'fe_test')).url)
    // Postgres refuses to drop a template database.
    await onServer((client) => client.query(`alter database ${stuck} is_template true`))
    try {
      await expect(dropRunDatabases(serverUrl(), tag)).rejects.toThrow(
        `The test run left databases behind: ${stuck}`,
      )
      expect(await runDatabaseNames(serverUrl(), tag)).toEqual([stuck])
      expect(await runDatabaseNames(serverUrl(), tag)).not.toContain(nameOf(droppable.url))
    } finally {
      // The run's teardown drops it once it is an ordinary database again.
      await onServer((client) => client.query(`alter database ${stuck} is_template false`))
    }
  })
})
