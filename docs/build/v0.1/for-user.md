# V0.1 build run: for the owner

Things only you can do, in the order they become blockers. Updated every round.

## Waiting on you now

Nothing yet. The first items arrive in round 1.

## Coming, in order

1. **Prototype feedback** (decisions D1, D5, D6). Six sets of standalone pages will land under `docs/prototypes/v0.1-screens/`. Open each in a browser at phone width, then tell the orchestrator what to change or that it is good. Each one gates its screens:
   - #82 recipe view and #81 Type it in and import states: gate #88, the first point the app is usable end to end
   - #84 review and sample-check: gates #92, #50, #93, #94
   - #83 Recipes and filter sheet: gates #52, #53
   - #85 Plan: gates #54, #56, #57
   - #86 Shop: gates #59, #60
2. **Record the Clef cassettes** (decision D3), once #41 has merged and its record script exists. Dev and held-out, against the hosted model, with your Cloudflare credentials. Gates #105 (golden pass rule in CI), which gates go-live. Nothing else waits for it.
3. **Hands-on look** when #88 merges: sign in, type a recipe in, see it. The orchestrator stops and gives you the dev server URL.

## Later, not blocking the build

- Run the provisioning wizard for staging and production (#35 is merged; nothing is provisioned).
- Set `BACKUP_ENABLED` so the nightly backup stops skipping.
- Turn on the deploy jobs.
- #28 iPhone Shortcut device checks (sets the capture CAP, how-to step 4 and the engine budget used by #63 and #104).
- Measure server-fetch reach from the Fly datacentre IP against the seed sites (from #61; needs staging).
- Owner review of suggestions on the real library with `suggest-report` before weights are frozen (#55, spec 17.2).
- #64 go-live, including the library import, the 150-line Extract sample check and `extract-audit`.
- The release PR from `develop` to `main`.

## Housekeeping for you to decide

- Local branch `worktree-agent-aa2316198e3b08af7` ("Seed repo with ideation baseline", 1038a0f) is not contained in `main`. It looks like a leftover, but the orchestrator did not delete it. Delete it with `git branch -D worktree-agent-aa2316198e3b08af7` if you agree.

## Parked tickets

None.
