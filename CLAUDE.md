# CLAUDE.md

Monthly Stock invoicing/approval report. Two loosely-coupled pieces sharing one
JSON contract: local ingestion (`scripts/`, run by hand once a month, holds the
credentials) and a hosted Next.js 16 app (`web/`, on Vercel + Vercel Postgres).
See [docs/architecture.md](docs/architecture.md) before changing either side.

## Commands

Local runs are Docker-only, from the repo root (details in
[development.md](docs/development.md)):

| | |
|---|---|
| `docker compose up -d --build` | db → migrate → app on http://localhost:3000/login |
| `docker compose --profile import run --rm import-prod` | replace local data with a copy of production |
| `docker compose run --rm migrate npx tsx prisma/seed.ts` | seed the three fixed projects (empty DB only) |
| `docker compose logs -f app` / `docker compose down [-v]` | logs / stop (`-v` wipes the DB) |

## Hard constraints

**Never point the local app at the production database.** Compose pins the app's
`DATABASE_URL` to the `db` container; keep it that way. Production is Vercel
Postgres (Neon), which bills *wall-clock compute*, not queries — a dev server
left connected to it burned an entire month's compute allowance in July 2026.
The only sanctioned contact with Neon is the one-shot read-only `import-prod`
(plus the nightly `db-backup` GitHub workflow, which runs on GitHub, not here).
`web/.env.vercel` and `web/.env.vercel.production` are pulled copies of the
deployed environment; they are references, not something to run against.

**Don't start or "verify" the app unprompted.** Building images and typechecking
is fine; leaving servers running while iterating has twice exhausted this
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
