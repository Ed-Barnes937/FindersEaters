# @finders-eaters/suggest

Pure suggestion scoring and selection (`docs/spec/suggestion-scoring.md`). No I/O, no clock, no
randomness: `suggest(request, context, weights?)` returns picks with reasons. Card and detail
reasons are `cardReasons` and `detailReasons`. `fixtures.ts` (not in the barrel; import it by path) builds deterministic synthetic
libraries of any size (the tests use 30 and 60 recipes).

## suggest-report

Prints the picks, each pick's card reasons, every reason with its signed contribution, the score and
the weights used. It is the owner-review tool from `docs/spec/v0.1.md` section 17.2: run it on the
real library snapshot before the weights are frozen.

```
pnpm --filter @finders-eaters/suggest suggest-report --demo
pnpm --filter @finders-eaters/suggest suggest-report path/to/input.json
pnpm --filter @finders-eaters/suggest suggest-report path/to/input.json --weights '{"overlap":1.2}'
pnpm --filter @finders-eaters/suggest suggest-report path/to/input.json --weights weights.json
```

(It runs `node src/report.ts`; Node 24 strips the types itself.)

`--demo` runs 7 picks on the synthetic 60 recipe library with the default weights, so output is
visible now.

### Input file

JSON of the same shape `suggest` takes:

```
{ "request": SuggestRequest, "context": SuggestContext, "weights"?: WeightOverrides,
  "names"?: { "<recipe or ingredient id>": "display name" } }
```

Types are in `src/types.ts` and `src/weights.ts`. `names` is optional; ids are printed when a name
is missing. `--weights` (a JSON object or a path to a JSON file) beats `weights` in the input file;
any weight left out keeps its default.

### Running it on real data (what the owner must do)

This ticket's CLI does **not** connect to a database. The module is pure on purpose, and the
server-side assembly of `SuggestContext` (the library with effective tags and resolved ingredient
ids, the is-a closure, always-haves, plan items, and the group query results as `pool`) is ticket
#99. Until #99 lands there is nothing in this package that can build a real context.

Once #99 exists:

1. On staging, use #99's context assembly for a plan on the real library snapshot and write
   `{ request, context }` (plus `names` if wanted) as JSON to a file. The JSON must come from
   there, not be hand-built.
2. Run `suggest-report <file>`, optionally with `--weights` to try other numbers.
3. Review the picks and reasons; adjust weights and re-run; freeze them for go-live.

A later ticket may add a `--plan <id>` mode that calls #99 directly; that would live in the server
package so this one stays free of database access.
