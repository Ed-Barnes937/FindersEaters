# V0.1 build run: decisions

Decisions for the orchestrated build of the children of #29. Owner answers are recorded as given; orchestrator decisions are marked as such and are all cheap to reverse. Newest at the bottom.

## 2026-12-22 planning session

### D1. Design gate (owner)

Question: tokens and the component sheet are on `main`, the screen designs are not. Do UI tickets build now or wait?

Answer, verbatim: "Build obvious bits now, create small contained prototypes for the rest for me to see and give feedback before proceeding".

Reading (orchestrator): screens that are plain and fully settled by the spec, tokens and component sheet are built now. Every other screen gets a small contained prototype first; the owner looks at it and gives feedback, and only then is the screen's UI ticket built. This replaces the "tokens on main" start rule in the #29 comment of 2026-10-19 and the "wait for the screen rounds" default.

### D2. Failing tickets (owner)

Question: what happens to a ticket still failing after two fix rounds?

Answer, verbatim: "Raise options to proceed with me".

Reading (orchestrator): nothing is cut and nothing is merged in reduced form without the owner. The ticket stops, its branch and PR stay open, and the options with what each costs go into `for-user.md`. Unblocked tickets keep moving.

### D3. Clef cassettes (owner)

Question: no recorded cassettes exist and recording against the hosted model is the owner's. How does the run handle that?

Answer: "Script, then I record". #41 ships the client, a ready-to-run record script and tests on small hand-built fixture cassettes. Recording the real dev and held-out cassettes is an owner checklist item. The golden pass rule in CI (#44) stays parked until the owner has recorded. The spike's raw responses are not converted into cassettes.

### D4. Art and copy (owner)

Answer: "None, agents make all". Agents produce the app icons from the tokens, keep empty states text-only (no illustration) and write interface copy from the specs and the brief. Every string an agent had to invent is listed in its PR so the owner can scan them.

### D5. Which UI is "obvious" (owner)

Built straight into the app, no prototype: the sign-in screen, the empty Recipes screen and the offline indicator (#32, #33), and Settings (#48, and the device settings of #63).

Prototype first, owner feedback before the screen is built: everything else, including the Type it in form and the recipe view (both offered as "obvious" and not chosen), the Recipes list and filter sheet, Review and the sample-check view, Plan, Shop, and the import states.

### D6. Prototype form (owner)

Standalone HTML: one self-contained page per screen under `docs/prototypes/` on `main`, styled with `docs/design-reference/tokens.css`, fake data, 390 px, opened straight in a browser. Made up front, in parallel with the backend work.

### Round 2 of questions turned up nothing further

The orchestrator found no other open point in the spec that would change a ticket. Sections 17.1 to 17.7 of `docs/spec/v0.1.md` close the rest.

## Orchestrator decisions, 2026-12-22 (all cheap to reverse)

### D7. How tickets were split

- One gate per ticket. Where a ticket had a server half and a screen half, the original number keeps the half that other tickets' edges already pointed at, and a new sub-issue of #29 takes the other. Each original carries a comment saying what it keeps. The table is in the #29 comment of 2026-12-22.
- Thin glue procedures stay in screen tickets (#48 Settings, #60 offline shopping, #62 share target). Tables, modules and routes are server tickets.
- Server work no longer waits for screens: #45 dropped its edge to #32 (the auth backend is merged), #46 now waits for #42 and #38 instead of #45, #51 has no blockers, #63 dropped its edge to #48.
- Large tickets were cut to about one builder session: #45 into #87 (storage) and #45 (service); #47 lost the spend guard to #90; #49 lost the Extract audit to #91; #51 lost the compiler to #95; #61 lost the extractor to #102; #50 lost the tags block and routing to #94.
- #79 (web design foundation) is new work the old tickets each assumed: tokens as the app's styles, self-hosted fonts, base components. It blocks every screen.

### D8. Golden pass rule leaves #44 (follows D3)

The golden pass rule in CI is now #105, blocked by #44, #41 and the owner's recording. #44 closes on fixture cassettes, so #45 and everything after it does not wait for the recording. #105 blocks go-live (#64).

### D9. Prototype mechanics (follows D6)

- Six prototype tickets, #81 to #86, grouped by screen family. Each blocks the screen tickets it designs.
- Pages live under `docs/prototypes/v0.1-screens/<name>/` and go to `main` as docs. A prototype lead works in a worktree `.claude/worktrees/p<NN>` on branch `docs/<NN>-proto-<slug>` off `origin/main`; the orchestrator fast-forwards `main` to it. No PR.
- A prototype ticket closes only on the owner's explicit feedback, recorded on the issue. Silence is not approval.
- Prototypes are dispatched early, because the owner's feedback is the slowest step on the screen path.

### D10. No main-into-develop PR this session

The brief asked for a PR merging `main` into `develop` so worktrees see the design docs. On 2026-12-22 `origin/main` is already an ancestor of `origin/develop` and `docs/design-reference/` and `docs/design-handoff/` are on `develop`. The only thing `main` has that `develop` lacks is this run state, which changes every round; a copy on `develop` would go stale and could be read by mistake. Leads get the absolute path to the live copy instead.

### D11. Builder models

Sonnet for well-specified work proved by unit or DB tests; Opus for the engine stages, cross-cutting server work, one-way-door contracts, and everything judged by eye (lead on Opus too for those). No ticket is assigned Fable. The per-ticket table is in `progress.md`.

### D12. Tidying

- Deleted the merged branch `feature/75-release-pr-template` on origin (PR #76 merged).
- Left the local branch `worktree-agent-aa2316198e3b08af7` alone: its commit is not an ancestor of `origin/main`, so deleting it is not provably lossless. Listed in `for-user.md`.
- `.turbo/` is ignored on `develop` already and reaches `main` with the first release; not touched on `main`.
