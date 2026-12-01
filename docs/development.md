# Development

Local setup, commands, and project layout.

## Prerequisites

- Docker. That's it: Postgres, migrations and the app all run in containers
  defined in the repo-root `docker-compose.yml`. Nothing runs on the host.
- A Claude Code session with the Atlassian MCP if you're going to run the
  ingestion pipeline (otherwise just the app works fine without it)

## First-time setup

```bash
# 1. App secrets (ADMIN_PASSWORD, SESSION_SECRET, optional JIRA/Productive keys)
cp web/.env.example web/.env        # fill in; DATABASE_URL in it is ignored

# 2. Build and start db → migrate → app
docker compose up -d --build
# http://localhost:3000/login

# 3. Data: either copy the live database (replaces everything local) …
docker compose --profile import run --rm import-prod
#    … or start empty with just the three fixed projects
docker compose run --rm migrate npx tsx prisma/seed.ts
```

| service       | what it is                                                        |
|---------------|-------------------------------------------------------------------|
| `db`          | Postgres 17, `stock_report_db`, also on host port 5433            |
| `migrate`     | one-shot `prisma migrate deploy`; runs before `app` on every `up` |
| `app`         | production build of `web/` (Next standalone), port 3000           |
| `import-prod` | one-shot `pg_dump` from Neon → `pg_restore` into `db` (profile `import`) |

The app's `DATABASE_URL` is set in compose to the `db` service and overrides
`web/.env`, so the containers can never talk to Neon. The only thing that
touches production is `import-prod`: a read-only dump that holds a Neon
connection for a few seconds. It reads `DATABASE_URL_UNPOOLED` from
`web/.env.vercel.production`; if it fails to authenticate, refresh that file
with `vercel env pull web/.env.vercel.production --environment=production`.

After code changes, `docker compose up -d --build` rebuilds and restarts the
app. Logs: `docker compose logs -f app`. Wipe the local database:
`docker compose down -v`.

Images contain no secrets (`web/.dockerignore` excludes every `.env*`,
including `.env.sentry-build-plugin`, so local builds don't upload source
maps). Sentry's DSN is hard-coded in the `sentry.*.config.ts` files, so
errors from the local container still report to the production Sentry
project.

## Environment variables

From `web/.env.example`:

| var                | where used                   | notes                                       |
|--------------------|------------------------------|---------------------------------------------|
| `DATABASE_URL`     | Prisma                       | Postgres connection string                  |
| `DIRECT_URL`       | Prisma (migrations)          | Same as DATABASE_URL when using plain Postgres. Vercel Postgres needs a separate direct URL to bypass the connection pooler during migrations. |
| `ADMIN_PASSWORD`   | `signInAdmin`                | PORTA admin password                        |
| `SESSION_SECRET`   | `signInAdmin` / `isAdmin`    | HMAC-SHA256 key for the session cookie. Any long random string. |
| `JIRA_BASE_URL`    | `JiraLink` rendering + REST  | Optional. e.g. `https://your-org.atlassian.net`. Links JIRA keys in the UI, and base for the "Refresh JIRA statuses" admin button (which routes through `api.atlassian.com/ex/jira/{cloudId}/…`). |
| `JIRA_API_EMAIL`   | Refresh JIRA statuses        | Optional. Atlassian account email paired with the API token. |
| `JIRA_API_TOKEN`   | Refresh JIRA statuses        | Optional. Atlassian API token (from <https://id.atlassian.com/manage-profile/security/api-tokens>). Scoped tokens are fine; needs `read:jira-work` + `read:issue:jira`. |
| `PRODUCTIVE_API_TOKEN` | Refresh lifetime totals  | Optional. Same value as the ingestion `.env`. |
| `PRODUCTIVE_ORG_ID`    | Refresh lifetime totals  | Optional. Same value as the ingestion `.env`. |
| `PRODUCTIVE_STOCK_COMPANY_ID` | Refresh lifetime totals | Optional. Stock's company id in Productive. |

For ingestion scripts (root-level `.env`):

| var                          | notes                                  |
|------------------------------|----------------------------------------|
| `PRODUCTIVE_API_TOKEN`       | Productive REST API token              |
| `PRODUCTIVE_ORG_ID`          | Productive organization id             |
| `PRODUCTIVE_STOCK_COMPANY_ID`| Used by `pull-productive-totals.js`    |

## Useful commands

From the repo root:

```bash
docker compose up -d --build                         # (re)build and start everything
docker compose logs -f app                           # app logs
docker compose run --rm migrate npx prisma studio    # (add -p 5555:5555) DB GUI
docker exec -it stock_report_db psql -U app -d stock_report
docker compose down                                  # stop (keeps data)
docker compose down -v                               # stop and wipe the local DB
```

## Creating a migration

```bash
# edit web/prisma/schema.prisma, then generate the migration into the repo:
docker compose run --rm -v "$PWD/web/prisma:/app/prisma" migrate \
  npx prisma migrate dev --name short_slug
docker compose up -d --build                         # rebuild the app with the new client
```

Commit `prisma/schema.prisma` plus the generated
`prisma/migrations/<ts>_<short_slug>/migration.sql`. Vercel runs
`prisma migrate deploy` automatically on the next build, so the
production DB is updated on deploy — no manual step needed.

See [deployment.md](deployment.md) for details.

## Project layout (web/)

```
web/
├── prisma/
│   ├── schema.prisma
│   ├── seed.ts
│   └── migrations/
├── src/
│   ├── app/
│   │   ├── layout.tsx          root layout, light-mode html
│   │   ├── page.tsx            landing → /admin
│   │   ├── globals.css
│   │   ├── login/
│   │   ├── admin/
│   │   │   ├── layout.tsx      requireAdmin gate
│   │   │   ├── page.tsx        reports list
│   │   │   ├── upload/
│   │   │   └── reports/[id]/
│   │   │       ├── page.tsx
│   │   │       ├── actions.ts  merge / notes / internal / summary / reset
│   │   │       └── AdminItemsTable.tsx
│   │   ├── client/[token]/
│   │   │   └── page.tsx        client dashboard (lists every non-draft report)
│   │   └── review/[token]/
│   │       ├── page.tsx        magic-link landing
│   │       ├── actions.ts      saveItem / signOff / reopenReview
│   │       ├── ReviewItems.tsx client wrapper with filter/sort + invoice overview
│   │       └── ItemCard.tsx
│   ├── components/
│   │   ├── ApprovalBreakdownBar.tsx  stacked bar of approved/pending/rejected/internal
│   │   ├── BudgetBar.tsx
│   │   ├── ConfirmForm.tsx
│   │   ├── HelpButton.tsx
│   │   ├── ItemBreakdownCard.tsx     shared pending/rejected detail card
│   │   ├── JiraLink.tsx
│   │   ├── JiraStatusBadge.tsx       shared status pill used on both sides
│   │   ├── PendingButton.tsx
│   │   └── PmShareIndicator.tsx
│   └── lib/
│       ├── prisma.ts           singleton client
│       ├── auth.ts             cookie + requireAdmin + magic token
│       ├── jira.ts             base URL + REST client (cloudId-routed)
│       ├── productive.ts       REST client for lifetime totals refresh
│       ├── format.ts           minutes/seconds → hours formatting
│       └── report-schema.ts    JSON upload validator
├── next.config.ts
├── package.json
└── vercel.json
```

## Conventions

- Server actions live alongside the route that owns them (e.g.
  `admin/reports/[id]/actions.ts`). Each admin action starts with
  `await requireAdmin()`.
- Shared UI goes under `src/components/`. Everything non-trivial that's
  reused across routes.
- Prisma is reached only through the singleton in `src/lib/prisma.ts`.
- Prefer server components; reach for `"use client"` only when there's
  state or an event handler that actually needs the client.

## Testing

There's no test suite. Changes are verified by running the app against a
seeded local DB and exercising the flow. For UI-affecting changes on a
real month's data, reset the report with the admin "Reset report" button
after each run.

## Local dev gotcha: tailwindcss / speed-insights resolve errors

When the repo root has its own `package.json` + `node_modules` (the MCP
server lives there), Next 16 / Turbopack and Tailwind v4 mis-infer the
workspace root and walk up from `web/` into the parent's `node_modules`
— where neither `tailwindcss` nor `@vercel/speed-insights/next` exist.
Workarounds already wired in:

- Root `package.json` has `tailwindcss` as a devDep, so the package is
  resolvable from the parent dir.
- `web/postcss.config.mjs` pins `base` to `web/` explicitly.
- `web/src/app/globals.css` uses `@import "tailwindcss" source("../..")`
  to pin Tailwind v4's class scanner to `web/`.
- `web/src/app/layout.tsx` loads `@vercel/speed-insights/next` via a
  dynamic import gated on `process.env.VERCEL`, so locally it's never
  required.
- `web/next.config.ts` pins `turbopack.root` to `web/` (via
  `import.meta.url`). Do **not** also set `outputFileTracingRoot` — that
  breaks the Vercel build adapter.
