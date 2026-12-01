# Data model

All persistent state lives in six tables defined in
[`web/prisma/schema.prisma`](../web/prisma/schema.prisma).

## Entities

### `Client` (tenant)

One row per client tenant. Seeded by
[`web/prisma/seed.ts`](../web/prisma/seed.ts) with a single "Stock"
row whose `magicToken` (192 random bits, base64url) backs the
`/client/<token>` dashboard listing every non-draft report. The
token is generated on first seed and preserved on re-runs — to
rotate, delete the row by hand.

Reports aren't currently linked to a specific client (no `clientId`
column on `Report`), so the dashboard returns every non-draft report
regardless. The table is shaped to allow per-client filtering later
without a schema rewrite.

### `Project` (lookup)

Fixed list, seeded by [`web/prisma/seed.ts`](../web/prisma/seed.ts):

| id               | name                 | active |
|------------------|----------------------|--------|
| `czech_pimcore`  | Czech Pimcore        | yes    |
| `french_pimcore` | French Pimcore       | yes    |
| `german_pimcore` | German Pimcore       | yes    |
| `slovak_pimcore` | Slovak Pimcore       | yes    |
| `sap_spirit`     | SAP Spirit - general | no     |
| `sap_spirit_cz`  | SAP Spirit - CZ      | no     |
| `sap_spirit_sk`  | SAP Spirit - SK      | no     |
| `sap_spirit_fr`  | SAP Spirit - FR      | no     |
| `sap_spirit_de`  | SAP Spirit - DE      | yes    |
| `btp_md_clarity` | BTP MD Clarity       | yes    |

`active = false` retires a project without deleting it: older reports still
reference it, so it keeps rendering (and stays assignable) on any report that
already uses it, but it is not offered on other reports and is stripped from
ingest suggestions on upload. See [`web/src/lib/projects.ts`](../web/src/lib/projects.ts).
`SAPS-*` tickets arrive Unassigned and the reviewer picks a bucket.

Never created through the UI. To add or retire a project, add a migration and
mirror it in the seed.

### `Report`

One row per month. Uniquely keyed by `label` (e.g. `2026-03`).

Key columns:

| column                 | notes                                              |
|------------------------|----------------------------------------------------|
| `label`                | `YYYY-MM`, unique                                  |
| `periodStart/End`      | DATE columns                                       |
| `productiveBudgetName` | audit only, surfaces in the admin header           |
| `status`               | enum: `draft` → `sent` → `under_review` → `approved` / `rejected` |
| `magicToken`           | 192-bit base64url, unique index                    |
| `reviewerNote`         | optional overall note Stock can leave              |
| `sentAt / reviewedAt`  | lifecycle timestamps                               |

### `ReportItem`

One row per reviewable line. Either JIRA-linked (`source = jira`) or
project-management (`source = project_management`, no JIRA key).

| column             | notes                                                 |
|--------------------|-------------------------------------------------------|
| `summary`          | for JIRA items the JIRA summary; for PM items synthesized from Productive notes. Editable (PM only) via admin. |
| `workedMinutes`    | sum of Productive time entries in this bucket (the invoiced month) |
| `totalWorkedMinutes` | lifetime minutes on this JIRA key across all Stock deals, counting entries dated on or before the report's `periodEnd`. Reference only — not used for invoicing. Set at ingest from `pull-productive-totals.js --before <periodEnd>`, or by the admin "Refresh lifetime totals" button; nullable for PM items, manually-added items, and reports built before the totals pull existed. Reports pulled before 2026-12 have no cut-off until refreshed. |
| `estimatedSeconds` | JIRA `timeoriginalestimate` (ingest); the admin "Refresh JIRA statuses & estimates" button updates it, falling back to `aggregatetimeoriginalestimate` for parents without their own estimate. Nullable |
| `jiraIssuetype / Status / Labels` | cached JIRA metadata from ingest time  |
| `parentKey / parentSummary`       | JIRA parent, for context and mapping   |
| `pmNotes`          | concatenated raw Productive note text for PM items    |
| `portaNotes`       | admin-authored context, shown to reviewer read-only   |
| `internal`         | if true, hidden from the reviewer entirely            |
| `suggestedProjects`| ingest-time project ids; used by "Reset" to restore  |
| `approval`         | enum: `pending` / `approved` / `rejected`            |
| `reviewerComment`  | per-item note from Stock                              |

"Previously invoiced" minutes per JIRA key (the grey segment on the review
card) are not stored: they are computed on page load from approved,
non-internal items on earlier reports whose status is `approved`, one
report per month (see
`web/src/lib/invoiced-history.ts`).

### `ProjectAssignment`

Many-to-many between items and projects. Composite primary key
`(itemId, projectId)`. Edited through the review UI; "Reset report"
rebuilds this table from `suggestedProjects`.

### `Client`

One row per client tenant. Backs the per-client dashboard at
`/client/<magicToken>` that lists every non-draft report with status
and totals.

| column       | notes                                                       |
|--------------|-------------------------------------------------------------|
| `id`         | cuid                                                        |
| `name`       | unique, human-readable                                      |
| `magicToken` | 192-bit base64url, unique index                             |
| `createdAt`  | timestamp                                                   |

Reports aren't linked to a specific client yet — the dashboard
surfaces every non-draft `Report` regardless of which client opened
it. Wire a `clientId` foreign key onto `Report` if/when a second
client needs scoped access.

The seed creates one row (`Stock`) on first run and **never rotates
the token across re-seeds** (the URL goes out once; a re-run should
not invalidate it). Delete the row to force a fresh token.

## Report lifecycle

```
                         ┌──────────┐
                         │  draft   │◀────────────────┐
                         └────┬─────┘                 │
                              │ mark as sent          │
                              ▼                       │
                         ┌──────────┐                 │
                         │   sent   │                 │ reopen as draft
                         └────┬─────┘                 │ (admin)
                              │ reviewer opens link   │
                              ▼                       │
                         ┌──────────┐                 │
                ┌───────▶│ under_   │─────────────────┤
reopen for      │        │ review   │                 │
review (Stock)  │        └────┬─────┘                 │
                │             │                       │
                │      ┌──────┴──────┐                │
                │      ▼             ▼                │
                │ ┌────────┐   ┌──────────┐           │
                └─│approved│   │ rejected │───────────┘
                  └────────┘   └──────────┘
```

- **Admin edits** (summary, PORTA notes, merge, internal, reset) require
  `status === "draft"`. Use "Reopen as draft" to unlock a later-stage
  report.
- **Reviewer edits** (approval, comment, project assignment, overall note)
  require `status` ∈ `{sent, under_review}`.
- First visit to the magic link when `status = sent` bumps it to
  `under_review` (see `web/src/app/review/[token]/page.tsx`).
- Sign-off moves to `approved` / `rejected` and locks both sides. Either
  party can reopen to `under_review` (Stock) or `draft` (PORTA).

## Invariants worth remembering

- A PM item can be **merged into** any JIRA or PM item in the same report.
  The source row is deleted; its minutes are added to the target;
  `pmNotes` are concatenated.
- Items marked `internal = true` are excluded server-side from the review
  page query and from both invoice previews client-side.
- Only items with `approval = "approved"` count toward the invoice total,
  per-project buckets, and PM share. Pending and rejected are surfaced
  separately and excluded from the math. Internal still wins over
  approval state (internal-and-rejected counts as internal) so the
  categorization stays non-overlapping.
- Project assignments are truncated and rebuilt on each reviewer save of
  an item — the simplest way to keep "tick = on" / "untick = off" honest.
- The admin "Project group" action (`updateItemGroup`) writes both
  `suggestedProjects` and `ProjectAssignment` in one transaction. Earlier
  drafts wrote only the suggestion, which left items visually under a
  group while contributing zero to that group's bucket — the bug that
  produced the orphan invoice rows in early reports.
- Server gate: `saveItem` rejects `approval = "approved"` with zero
  `projectIds`. The client UI also disables the Approved radio in that
  case, but the server is the authoritative check.

## Migrations

Migrations live in `web/prisma/migrations/`. Since the initial schema
(`20260417155426_init`):

| migration                                       | what                                                |
|-------------------------------------------------|-----------------------------------------------------|
| `20260419120000_add_porta_notes`                | `ReportItem.portaNotes` (nullable TEXT)             |
| `20260419130000_add_internal_flag`              | `ReportItem.internal` (BOOL, default false)         |
| `20260504_add_german_pimcore_project`           | seeds the German Pimcore project row                |
| `20260504_add_hourly_rate`                      | `Report.hourlyRateCzk` (nullable INT)               |
| `20260507_add_slovak_and_sap_spirit_variants`   | seeds Slovak Pimcore + four country SAP Spirit rows |
| `20260507_add_total_worked_minutes`             | `ReportItem.totalWorkedMinutes` (nullable INT)      |
| `20260518_add_client_table`                     | `Client` (id, name, magicToken, createdAt); seeded with one "Stock" row |
| `20260518_add_client_table`                     | new `Client` table (id, name, magicToken, createdAt) |
| `20261201_retire_sap_spirit_add_btp_md_clarity` | `Project.active`; retires four SAP Spirit rows, adds BTP MD Clarity |

Vercel runs `prisma migrate deploy` as part of every `build` — see
[deployment.md](deployment.md).
