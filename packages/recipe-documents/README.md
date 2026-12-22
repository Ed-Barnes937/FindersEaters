# @finders-eaters/recipe-documents

The zod types of the two JSON documents a recipe stores, and nothing else:

- `./source`: the source document, the recipe's original text
  (`docs/spec/engine-pipeline.md` section 2). Ingest produces it, the engine
  reads it.
- `./output`: the engine output document (`docs/spec/engine-pipeline.md`
  sections 1, 3 and 5; `docs/spec/data-model.md` section 4.2). The engine
  produces it, the database stores it, the server, review screen, recipe view,
  scaling and shopping list read it.

It is a leaf: it depends on `zod` only, and has no Node types, so it is safe in
the browser and any package can depend on it without a dependency cycle. The
engine re-exports both documents (`@finders-eaters/engine` and
`@finders-eaters/engine/output`), and `@finders-eaters/db` types its `jsonb`
columns with them.
