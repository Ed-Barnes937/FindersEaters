# V0.1 build run: standing orders

For every ticket lead, implementer and reviewer working on a child of #29. The orchestrator's brief names the ticket; this file holds what is the same for all of them. Owner decisions are in `decisions.md` beside this file.

## Hard rules

- **Gitflow.** Feature branches off `origin/develop`, one PR per ticket into `develop`, titled with the ticket title followed by `(#NN)`. Tests ship in the same PR. No code goes to `main`. Never open, approve or merge a release from `develop` to `main`. Leads do not merge; the orchestrator squash-merges.
- **No real infrastructure.** Never provision, deploy, spend money or call paid APIs: Fly, Neon, Tigris, Cloudflare Workers AI, DNS. Write configs, scripts and CI jobs, test locally or in dry-run, and keep cloud jobs inert until the owner switches them on. A step that needs real infra is reported as an owner checklist item, not done.
- **Clef.** Tests use the fake client and cassettes only. Never call the hosted model. Recording cassettes is the owner's: ship the record script and hand-built fixture cassettes, and report what is waiting on a recording (decision D3).
- **Secrets.** Never read, print or inspect credential files. Only source them into a command's environment.
- **Unreviewed work in a worktree is never discarded.** Inspect it, then commit it or stash it, and name the stash in the report.
- **Bugs** are reproduced end to end, as a user would meet them, before they are fixed. Lint failures, test failures and flaky tests are fixed, not skipped or retried past. CI retries stay at 0.
- **Writing.** No em dashes anywhere (plain dash). No agent co-author line in commits. Never hand-edit `CHANGELOG.md` or generated files. Stop processes by PID.
- **Vocabulary.** Use `CONTEXT.md`. The area spec wins on detail, `docs/spec/v0.1.md` wins on scope, its section 16 settles conflicts.

## What a lead may decide alone

Anything cheap to reverse. Record each in the PR description under "Decisions":

- Names, file and package layout, internal interfaces, test structure, library choices within the stack of ADR 0001.
- Details the spec leaves open inside one module, when a later change would not need a data migration.
- tRPC procedure shapes that are new (they may only change additively afterwards).
- Copy: use the wording in the specs and `docs/design-handoff/BRIEF.md` verbatim. Where a string had to be invented, list it in the PR under "Invented copy" (decision D4).
- Icons and other art: agents make them from the tokens. Empty states are text-only, no illustration (decision D4).
- Thin glue procedures inside a screen ticket. Tables, modules and routes belong to the server ticket.

## What waits for the owner

Stop the affected part, carry on with the rest, and report it as PARKED with the options and what each costs:

- Durable data shape that would be costly to migrate later, beyond what `docs/spec/data-model.md` states.
- The public import API (`POST /api/v1/import` bodies and statuses) and the frozen tick mutation input, beyond what the specs state.
- Anything that costs money or needs real infrastructure.
- Anything that changes the spec's intent or scope.
- Visual identity choices that are hard to reverse (name, wordmark).

## UI rules (decisions D1, D5, D6)

- **Built without a prototype:** the web design foundation, sign-in, the empty Recipes screen, the offline indicator, Settings and the iPhone device settings.
- **Every other screen** is built only after its prototype ticket is closed, which means the owner has seen it and given feedback. The closed prototype and the feedback on its issue are the design for that screen. Do not start a screen ticket whose prototype ticket is open, even to "get ahead".
- **Prototypes** are standalone HTML under `docs/prototypes/v0.1-screens/` on `main`: `docs/design-reference/tokens.css` values unchanged, fake data, 390 px wide, opened straight in a browser, light and dark. They show states, not working logic. A prototype ticket's gate is the owner's feedback, so its lead stops when the pages are pushed and screenshots are taken.
- Behaviour (state, navigation) is proved by a test. Screenshots are for what is judged by eye. UI is checked at the 390 px viewport, and the last visual gate of a UI ticket looks at the live page in WebKit as well as Chromium.
- Build with the shared tokens only, so a later restyle is token-only.

## Loop inside a ticket

1. Builder (model named in the brief) builds test-first and stops at the gate.
2. One fresh reviewer reports correctness bugs, spec drift and unnecessary complexity to a findings file, ending with an acceptance list.
3. A fresh implementer does the fix round from the findings file. A second reviewer runs only when the fix changed the approach.
4. **Failing-ticket rule (decision D2):** a ticket still failing review or CI after two fix rounds stops. Nothing is cut and nothing is merged in reduced form. The lead reports PARKED with the options to proceed and what each costs; the branch and PR stay open.
5. Implementers run the tests for what they touched. The full suite runs once per round on `develop`, after the merge.
6. An implementer that passes about 80 tool calls with work left stops and the lead reports TOO BIG with what is left.

## The lead's report

Five lines: status (DONE, PARKED, BLOCKED or TOO BIG), PR link and CI state, what was built and what was left out, decisions made and invented copy, owner checklist items (real infra, recordings, device checks). Plus each agent's token count.
