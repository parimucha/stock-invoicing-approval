# CLAUDE.md

Monthly Stock invoicing/approval report. Two loosely-coupled pieces sharing one
JSON contract: local ingestion (`scripts/`, run by hand once a month, holds the
credentials) and a hosted Next.js 16 app (`web/`, on Vercel + Vercel Postgres).
See [docs/architecture.md](docs/architecture.md) before changing either side.

## Commands

All app commands run from `web/`:

| | |
|---|---|
| `docker compose up -d` | local Postgres on **5433** (repo root) |
| `npm run dev` | dev server → http://localhost:3000/login |
| `npm test` | vitest |
| `npm run lint` | eslint |
| `npx prisma migrate deploy` / `npm run db:seed` | schema + the three fixed projects |

## Hard constraints

**Never point local dev at the production database.** `web/.env` must use the
Docker Postgres on `localhost:5433`. Production is Vercel Postgres (Neon), which
bills *wall-clock compute*, not queries — a dev server left connected to it burned
an entire month's compute allowance in July 2026. `web/.env.vercel` and
`web/.env.vercel.production` are pulled copies of the deployed environment; they
are references, not something to run against.

**Don't start or "verify" the dev server unprompted.** Building and typechecking is
fine; leaving a dev server running while iterating has twice exhausted this
machine's memory. Ask the human to check the browser instead.

**Productive: use the REST API directly**, not the Productive MCP server. Token and
org id live in the repo-root `.env` (`PRODUCTIVE_API_TOKEN`, `PRODUCTIVE_ORG_ID`).

**Atlassian scoped API tokens must go through `api.atlassian.com`**, not the site
URL — the site URL returns `0` issues silently rather than erroring. Fetch the
cloudId from `/_edge/tenant_info` first, then call
`api.atlassian.com/ex/jira/{cloudId}/…`.

**`web/next.config.ts` carries two traps in comments** — the pinned Turbopack
`root` (any `package.json`/lockfile above `web/` breaks workspace inference —
keep the repo root free of one) and
`serverExternalPackages: ["exceljs"]`. Read the comments before touching it; in
particular do **not** add `outputFileTracingRoot`, which breaks the Vercel build.

## Layout

- `scripts/` — ingestion (Productive + JIRA) → `data/<YYYY-MM>/report.json`
- `web/src/lib/report-schema.ts` — the contract, validated on upload
- `data/` and `web/.vercel/` are gitignored; they hold employee time entries and secrets

## Docs

[development.md](docs/development.md) (setup, env vars) ·
[architecture.md](docs/architecture.md) · [data-model.md](docs/data-model.md) ·
[ingestion.md](docs/ingestion.md) · [deployment.md](docs/deployment.md) ·
[admin-guide.md](docs/admin-guide.md) · [review-guide.md](docs/review-guide.md)
