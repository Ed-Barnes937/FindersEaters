# Finders Eaters

A household recipe, meal-planning and shopping app. Product and design docs live in `docs/` (start with `docs/spec/v0.1.md`); the domain glossary is `CONTEXT.md`.

## Layout

A pnpm + Turborepo monorepo (`docs/adr/0001-stack-and-hosting.md`):

| Path                   | What                                                                                               |
| ---------------------- | -------------------------------------------------------------------------------------------------- |
| `apps/server`          | Fastify server: serves the built web app, `/health`, and later the API                             |
| `apps/web`             | React SPA (Vite, TanStack Router and Query, SCSS modules, Base UI)                                 |
| `apps/web/src/styles/` | `tokens.css`, the app's one set of design tokens (from `docs/design-reference/`)                   |
| `packages/*`           | `engine`, `kb`, `query`, `scale`, `suggest`, `shopping`, `db`, `recipe-documents` (spec section 4) |
| `packages/config`      | Shared TypeScript, ESLint and Prettier config                                                      |
| `scripts`              | Operator scripts: the provisioning wizard, the image smoke test, Fly config check                  |

## Run

Needs Node 24 (`.nvmrc`) and pnpm (`corepack enable` picks the version in `package.json`).

The server needs Postgres: start it with `docker compose up -d --wait` (see Test).

```sh
pnpm install
pnpm build                                   # builds the web app into apps/web/dist
export DATABASE_URL=postgres://postgres:postgres@localhost:5432/finders_eaters
export BETTER_AUTH_SECRET=local-only-secret-at-least-32-characters BETTER_AUTH_URL=http://localhost:8080
DATABASE_URL_DIRECT=$DATABASE_URL node apps/server/src/cli.ts release   # migrate, as a deploy does
pnpm --filter @finders-eaters/server start   # serves it on http://localhost:8080
```

For development, run `pnpm dev` with the same environment: Vite serves the web app with hot reload and proxies `/api` and `/health` to the server on port 8080.

## Deploy

One Docker image, two Fly apps (`fly.toml` production from `main`, `fly.staging.toml` staging from `develop`), deployed by GitHub Actions after the release step. Deploys stay off until the owner provisions and switches them on with the wizard, `scripts/provision.sh staging` then `production` (`docs/runbooks/provisioning.md`; `--dry-run` rehearses it against fakes). Runbook, switch-on checklist and rollback: `docs/runbooks/deploy.md`. Check an image locally with `docker build -t finders-eaters:local . && scripts/image-smoke.sh finders-eaters:local`.

## Test

The database tests need a local Postgres (`pgvector/pgvector:pg17`, the same image CI uses). Start it once with Docker Compose:

```sh
docker compose up -d --wait   # Postgres on localhost:5432, user and password postgres
```

Each test run creates its own throwaway database in it and applies the migrations once; each test runs in a transaction that is rolled back. Tests that need an empty database of their own make one with `createEmptyDatabase`; at the end the run drops every database it made and fails if any is left. Set `DATABASE_URL` to point the tests at another server. Migrations and their rules: `packages/db/migrations/README.md`.

```sh
pnpm lint            # ESLint, every workspace, and shellcheck over scripts/
pnpm typecheck       # tsc, every workspace
pnpm test            # Vitest unit and database tests
pnpm e2e             # Playwright against the production build, 390 px viewport
pnpm format:check    # Prettier
```

Before the first `pnpm e2e`, install the browser once: `pnpm --filter @finders-eaters/web exec playwright install chromium`.

CI (`.github/workflows/ci.yml`) runs all of these on every PR to `develop` and `main`. Retries are 0: a flaky test is a bug to fix, never to re-run.

The golden-set report scores the engine per stage and per field, dev and held-out separately (`--set dev` sends nothing but dev lines, which the Clef canary reuses). `.github/workflows/golden.yml` runs the dev set on PRs touching the engine, the knowledge base or the golden set; the held-out set runs only from the manual `.github/workflows/golden-heldout.yml` workflow (artifact `golden-heldout-report`, the file `canary rebaseline --heldout-report` takes). `--set` defaults to dev; `--set heldout` and `--set all` are refused without `--allow-heldout`, and print a one-line held-out warning. Tune on dev only: held-out misses are counted, never listed.

```sh
pnpm --filter @finders-eaters/engine golden [--set dev|heldout|all] [--allow-heldout] [--json <file>]
```

## PWA and offline

The web app is an installable PWA (`apps/web/manifest.ts`, service worker in `apps/web/src/sw/sw.ts`, queue in `apps/web/src/offline/`). The service worker only runs in the production build. Placeholder icons live in `apps/web/public/icons/` (replace before go-live).

**Manual check: a new service worker waits and activates on next launch, never mid-session** (no automated test: it needs two builds served in turn). The build never calls `skipWaiting()` or `clients.claim()` (`apps/web/e2e/offline.spec.ts` guards that in `sw.js`).

1. `pnpm build`, serve it (see Run), open the app in Chrome and reload once so a worker controls the page. DevTools > Application > Service Workers shows it "activated and is running".
2. Change something in `apps/web/src`, `pnpm build` again, and reload the tab. DevTools shows a second worker "waiting to activate"; the page still runs the old build.
3. Reload as often as you like: it keeps waiting. Close every tab of the app (or, installed, swipe it away) and open it again: the new worker is now active and the new build runs.

Lighthouse installability (DevTools > Lighthouse > PWA, on the production build over `http://localhost` or the staging URL) is a manual check too.

## Branch

Gitflow. `develop` is the default branch and the target for every code PR.

- Cut feature branches from `develop` as `feature/<issue>-<slug>` and open the PR into `develop`.
- Never push code to `main`. Releases go from `develop` to `main` by PR, after the owner's review.
- Docs-only changes may go straight to `main`.
