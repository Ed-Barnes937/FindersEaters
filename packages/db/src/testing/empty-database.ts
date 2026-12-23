// Throwaway, empty databases on the test Postgres server (the CI service
// container, or Docker Compose locally): the run's migrated database and the
// ones tests that must start from nothing make, such as the release step's.
//
// Tests never drop their own databases. `drop database` waits for a forced
// checkpoint, and with every workspace's tests running at once each drop
// queued behind the others' checkpoints for seconds, past the test and hook
// timeouts; a drop cut off that way left its database behind (#143). Instead
// every database is named after the test run that made it, and the run's
// global teardown (./global-setup.ts) drops them all at once, the failed
// tests' included, so their drops share checkpoints, then checks none is left.
import { randomBytes } from 'node:crypto'
import pg from 'pg'
import { inject } from 'vitest'
import './provided-context.ts'

export const defaultServerUrl = 'postgres://postgres:postgres@localhost:5432/finders_eaters'

export interface EmptyDatabase {
  url: string
}

export function serverUrl(): string {
  return process.env.DATABASE_URL ?? defaultServerUrl
}

/** A tag naming one test run's databases; unique, so concurrent runs never collide. */
export function newRunTag(): string {
  return randomBytes(4).toString('hex')
}

/**
 * An empty database for a test, dropped by the run's teardown. Needs the
 * global setup in ./global-setup.ts.
 */
export async function createEmptyDatabase(prefix = 'fe_test'): Promise<EmptyDatabase> {
  // Undefined when the workspace lacks the global setup. Without a tag no
  // teardown would ever find the database, so refuse to make one.
  const runTag = inject('testRunTag') as string | undefined
  if (!runTag) {
    throw new Error(
      "createEmptyDatabase needs the database global setup, which tags and drops the run's " +
        "databases. Add globalSetup: ['@finders-eaters/db/testing/global-setup'] to this " +
        "workspace's vitest.config.ts.",
    )
  }
  return createRunDatabase(serverUrl(), runTag, prefix)
}

export async function createRunDatabase(
  server: string,
  runTag: string,
  prefix: string,
): Promise<EmptyDatabase> {
  const name = `${prefix}_${runTag}_${randomBytes(4).toString('hex')}`
  await onServer(server, (client) => client.query(`create database ${name}`))
  const url = new URL(server)
  url.pathname = `/${name}`
  return { url: url.toString() }
}

/** The databases the run tagged `runTag` made that still exist. */
export async function runDatabaseNames(server: string, runTag: string): Promise<string[]> {
  const result = await onServer(server, (client) =>
    client.query<{ datname: string }>(
      String.raw`select datname from pg_database where datname like '%\_' || $1 || '\_%' order by 1`,
      [runTag],
    ),
  )
  return result.rows.map((row) => row.datname)
}

/**
 * Drops every database the run tagged `runTag` made, all at once so their
 * drops share checkpoints, then fails if any is left. One drop failing does
 * not stop the others, and the failure names every database left.
 */
export async function dropRunDatabases(server: string, runTag: string): Promise<void> {
  const names = await runDatabaseNames(server, runTag)
  const drops = await Promise.allSettled(
    names.map((name) =>
      onServer(server, (client) => client.query(`drop database if exists ${name} with (force)`)),
    ),
  )
  const left = await runDatabaseNames(server, runTag)
  if (left.length > 0) {
    const errors = drops.flatMap((drop): unknown[] =>
      drop.status === 'rejected' ? [drop.reason] : [],
    )
    throw new Error(`The test run left databases behind: ${left.join(', ')}`, {
      cause: new AggregateError(errors, 'The drops that failed'),
    })
  }
}

async function onServer<T>(url: string, work: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: url })
  try {
    await client.connect()
  } catch (cause) {
    throw new Error(
      `Database tests need Postgres at ${redact(url)}. Start it with \`docker compose up -d --wait\` ` +
        'from the repo root, or set DATABASE_URL.',
      { cause },
    )
  }
  try {
    return await work(client)
  } finally {
    await client.end()
  }
}

function redact(url: string): string {
  const parsed = new URL(url)
  if (parsed.password) parsed.password = '***'
  return parsed.toString()
}
