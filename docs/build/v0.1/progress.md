# V0.1 build run: progress

A fresh session continues from this file with `decisions.md`, `standing-orders.md` and `for-user.md`. Newest entry at the bottom. The native blocked-by edges on the children of #29 are the source of truth for order; the board here is a snapshot.

## Session 1, 2026-12-22: planning (complete)

**Next: build round 1.** No lead has been dispatched yet.

### What happened

- State checked against the brief: 8 children closed, no open PRs, `t40` 6 ahead and 3 behind `develop` with uncommitted work, `t38` with uncommitted work only. All as described.
- Owner answered six questions (D1 to D6). Orchestrator decisions D7 to D12.
- 27 tickets added (#79 to #105), 12 originals narrowed, edges rewired. 57 open children.
- No main-into-develop PR: `develop` already contains `main` (D10).

### Board

Gate: R = review and CI, V = visual (WebKit and Chromium at 390 px), O = owner feedback. Lead runs on Opus where the builder's column says "Opus, by eye", otherwise Sonnet.

| # | Ticket | Gate | Builder | Open blockers | State |
|---|---|---|---|---|---|
| 40 | Engine skeleton | R | Opus | none | in flight in `t40`, no PR |
| 38 | KB measures and lookups | R | Sonnet | none | barely started in `t38` |
| 51 | Query module (pure) | R | Sonnet | none | ready |
| 102 | Recipe page extractor | R | Sonnet | none | ready |
| 79 | Web design foundation | V | Opus, by eye | none | ready |
| 81 | Prototype: Type it in and import states | O | Opus, by eye | none | ready |
| 82 | Prototype: recipe view | O | Opus, by eye | none | ready |
| 83 | Prototype: Recipes and filter sheet | O | Opus, by eye | none | ready |
| 84 | Prototype: review and sample-check | O | Opus, by eye | none | ready |
| 85 | Prototype: Plan | O | Opus, by eye | none | ready |
| 86 | Prototype: Shop | O | Opus, by eye | none | ready |
| 39 | Own-layer seed and gap list | R | Sonnet | 38 | |
| 41 | Clef client, record script, fixture cassettes | R | Sonnet | 40 | |
| 66 | Clef canary (inert until owner enables) | R | Sonnet | 41 | |
| 42 | Engine extraction | R | Opus | 38, 40 | |
| 87 | Recipe storage | R | Sonnet | 40 | |
| 46 | Scale module | R | Sonnet | 38, 42 | |
| 43 | Engine resolution and validate-and-flag | R | Opus | 39, 41, 42 | |
| 44 | Engine recipe level | R | Opus | 43 | |
| 105 | Golden pass rule on recorded cassettes | R | Sonnet | 41, 44, owner recording | needs owner |
| 95 | Query compiler and conformance | R | Sonnet | 38, 51, 87 | |
| 58 | buildList | R | Sonnet | 39, 46 | |
| 45 | Recipes in: service and API | R | Opus | 44, 87 | |
| 47 | Lazy completion, batch re-parse, rebuild | R | Opus | 45 | |
| 90 | Clef spend guard | R | Sonnet | 47 | |
| 49 | Corrections as pins | R | Opus | 45 | |
| 91 | Extract audit | R | Sonnet | 49 | |
| 96 | Recipes API | R | Sonnet | 45, 95 | |
| 97 | User tags and filter values API | R | Sonnet | 96 | |
| 98 | Plans API and cookings | R | Sonnet | 96 | |
| 55 | Suggest module | R | Sonnet | 51, 95 | |
| 99 | Suggest API | R | Sonnet | 55, 98 | |
| 100 | Plan lifecycle API | R | Sonnet | 98 | |
| 101 | Shopping API (frozen tick input) | R | Opus | 58, 100 | |
| 61 | Import by link: fetch, capture, duplicates | R | Sonnet | 45, 102 | |
| 63 | Import tokens and POST /api/v1/import | R | Opus | 61 | |
| 32 | Sign-in screen and empty Recipes | V | Opus, by eye | 79 | backend merged (PR #69) |
| 33 | Offline indicator, icons, installability | V | Opus, by eye | 32, 79 | plumbing merged (PR #77) |
| 80 | Offline queue and sign-in | R | Opus | 32 | |
| 88 | Type it in form and basic recipe view | V | Opus, by eye | 32, 45, 79, 81, 82 | hands-on stop after this |
| 89 | Recipe view stepper, notes, delete | V | Opus, by eye | 46, 82, 88 | |
| 48 | Settings | V | Opus, by eye | 32, 46, 89 | |
| 104 | Settings: iPhone devices | V | Opus, by eye | 48, 63 | |
| 92 | Review: check-line cards | V | Opus, by eye | 49, 84, 88 | |
| 50 | Review: glance, clear, bulk confirm | V | Opus, by eye | 49, 84, 92 | |
| 94 | Review: tags block, marker, routing | V | Opus, by eye | 50 | |
| 93 | Sample-check view | V | Opus, by eye | 84, 91, 92 | |
| 52 | Recipes screen | V | Opus, by eye | 51, 83, 88, 96 | |
| 53 | Filter sheet, user tags, tag links | V | Opus, by eye | 52, 83, 89, 97 | |
| 54 | Plan screen | V | Opus, by eye | 46, 52, 85, 89, 98 | |
| 56 | Suggestions on the Plan screen | V | Opus, by eye | 54, 55, 85, 99 | |
| 57 | Plan lifecycle screens | V | Opus, by eye | 54, 85, 100 | |
| 59 | Shop screen and Always have | V | Opus, by eye | 48, 57, 58, 86, 101 | |
| 60 | Offline shopping | V | Opus, by eye | 33, 59, 80, 86 | |
| 103 | Paste a link screens | V | Opus, by eye | 61, 81, 88 | |
| 62 | Android share target | V | Opus, by eye | 33, 61, 81, 103 | |
| 64 | Go-live | owner | - | everything | not ours |

### Frontier for round 1 (11 tickets, at most 4 leads at once)

Dispatch in this order, refilling a slot as each lead reports:

1. #40 from `.claude/worktrees/t40` on `feature/40-engine-skeleton`: first builder inspects the uncommitted changes (4 files and the untracked `packages/engine/src/output-entry.test.ts`), commits or stashes them, brings the branch up to date with `develop`, opens the PR.
2. #38 from `.claude/worktrees/t38` on `feature/38-kb-measures-lookups`: first builder inspects the uncommitted `packages/kb/package.json` change and the untracked `packages/kb/src/snapshot/`, then keeps or stashes.
3. #82 prototype: recipe view.
4. #81 prototype: Type it in and import states.
5. #79 web design foundation.
6. #84, #83 prototypes.
7. #51, #102.
8. #85, #86 prototypes.

The engine chain (#40, then #41 and #42, #43, #44, #45) is the critical path to the hands-on stop at #88. Everything else on the frontier has slack, so #40 and #38 go first and the prototypes fill the other slots, because owner feedback is the slowest step on the screen path.

### Round log

| Round | Done | In review | Blocked or parked | Agent tokens |
|---|---|---|---|---|
| planning | splits, run state | - | - | orchestrator only |
