# @finders-eaters/engine

The recipe-reading engine: `run(input, pins, deps) -> EngineOutput`
(`docs/spec/engine-pipeline.md`). Clef is a port (`ClefClient`); this package
has three implementations of it.

- **Workers AI client** (`src/clef/workers-ai.ts`): hosted Clef 27B. The URL
  (`.../accounts/{accountId}/ai/run/{modelId}`, model id as path segments),
  model id and token are options (the model id is `config.model.id`; the body
  carries its last segment, `clef`). The URL is either given whole (`url`) or
  built from a template (`urlTemplate`, default the Workers AI endpoint). The
  deployment setting `CLEF_BASE_URL` holds that template, with `{accountId}`
  and `{modelId}` placeholders; the record script reads it, and
  `baseUrlTemplate(env)` gives other callers the same value. It is not engine
  configuration: it changes where requests go, not what they answer. The client
  unwraps the `{result, success, errors, messages}` envelope, times out at
  about 5 s per attempt, takes an optional overall `budgetMs` (the spec's 8 s)
  that caps each attempt and stops retries, retries twice with backoff on 429,
  5xx and network errors, keeps
  connections alive, runs at most 8 requests at once and redacts the account ID
  and token from logs and errors. It never reads the provider's `confidence`.
- **Replay client** (`src/clef/cassette.ts`): answers from cassettes. A missing
  cassette fails, so tests and CI never call Clef. Tests use the small
  hand-built cassettes in `fixtures/cassettes/`.
- **Recording client** (same file): wraps a live client and writes a cassette
  for each answer.

A cassette is
`cassettes/<framing version>/<model id>/<answer fingerprint>/<request hash>.json`,
where the answer fingerprint is `config.model.answerFingerprint` (the directory
is `unbaselined` while it is null). Cassettes recorded under one fingerprint
are invalid under another: re-baselining means re-recording. A cassette holds
the request, the answers and their own answer fingerprint (SHA-256 of the
canonicalised choices and probabilities); replay checks all of it, including
that the file sits under the key it was recorded for.

A missing cassette through `run()` gives a partial run, not an error, so a
test that needs recorded answers must assert `runStatus` is `complete`.

## Recording cassettes (owner)

The record script sends the golden requests to hosted Clef and writes the
cassettes to `packages/engine/cassettes/`. It reads `CLOUDFLARE_ACCOUNT_ID` and
`CLOUDFLARE_API_TOKEN` from the environment only, plus the optional
`CLEF_BASE_URL` (see above). Source the env file into the
shell without printing it:

```sh
set -a; . ~/.config/finderseaters/cloudflare.env; set +a

# What would be sent: no network call, nothing written, nothing secret printed.
pnpm --filter @finders-eaters/engine record --dry-run

# Record the dev golden requests (live, costs a little).
pnpm --filter @finders-eaters/engine record

# Held-out lines: only for a framing, model, fingerprint or gate change.
pnpm --filter @finders-eaters/engine record --set heldout --allow-heldout
```

Options: `--set dev|heldout` (default `dev`), `--allow-heldout` (required for
`--set heldout`), `--dry-run`, `--out <dir>`, `--golden <file>`. Exit codes: 0
done, 1 a request failed (the others are still written), 2 bad usage or
missing environment.

The same thing runs from GitHub as the manual **Clef live** workflow
(`.github/workflows/clef-live.yml`), using the repository secrets of the same
names; it uploads the cassettes as an artifact.

## The Clef canary (owner)

Workers AI has no versioned Clef ids, so engine configuration holds the model
id plus an **answer fingerprint** (`config.model.answerFingerprint`, null until
baselined): a SHA-256 over the canonical serialisation of the answers to every
request the engine builds for the dev golden lines (stable key and option
order, probabilities to nine decimals, choices and probabilities only). Both
feed the engine version and the cassette key. The canary sends only dev
requests, whatever the engine builds for them, and has no way to send held-out
lines.

```sh
# What would be sent: no network call.
pnpm --filter @finders-eaters/engine canary check --dry-run

# Compare the live answers with the baseline (live, about $0.04).
pnpm --filter @finders-eaters/engine canary check

# First baseline, or after a golden-set rerun: print old and new fingerprint and
# per-stage scores; refuse unless the pass rule holds for every auto stage.
pnpm --filter @finders-eaters/engine canary rebaseline --heldout-report <golden --json file>
# ...then add --write to put the fingerprint into src/config.ts.
```

`check` does nothing, and says so, until `CLOUDFLARE_ACCOUNT_ID` and
`CLOUDFLARE_API_TOKEN` exist and a fingerprint is baselined; `--require` (the
pre-deploy gate) turns both into failures. A mismatch exits 1 and, with
`--issue-body <file>`, writes the issue text (per-stage dev scores and the
changed answers against the cassettes recorded at the baseline).
`--request-budget <n>` refuses to send if the dev requests exceed it. Its
requests count against the Clef spend cap: the output states how many were
sent.

`rebaseline` takes the held-out numbers from a report file (the output of
`golden --set heldout --allow-heldout --json <file>`, the held-out rerun, which the manual `Golden set held-out` workflow runs and uploads as the `golden-heldout-report` artifact; the report is rules-only until #41, see `unavailableClef`), because held-out lines are never sent
by this command. The pass rule per auto stage: held-out accuracy within 5
points of the live dev accuracy and acc@gate at least 0.95. Extract (`auto`
at 0.6 by owner decision) is held to acc@0.6 of at least 0.95 instead, and a
miss sets it to `review-first`. After `--write`: `pnpm format`, re-record the
dev and held-out cassettes under the new fingerprint, commit.

Workflows: `.github/workflows/clef-canary.yml` (daily, off until the repository
variable `CLEF_CANARY_ENABLED` is `true` and both secrets exist; on a mismatch it
opens or updates one issue labelled `clef-canary`) and the `Clef canary` step of
`.github/workflows/deploy.yml` (production only, before `fly deploy`).
