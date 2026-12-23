// What the global setup provides to tests: the run's migrated database, and the
// tag every database the run makes is named with. Any module importing
// `@finders-eaters/db/testing` sees these types.
declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string
    testRunTag: string
  }
}

export {}
