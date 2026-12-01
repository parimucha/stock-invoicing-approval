# Monthly ingestion runbook

End-to-end procedure for generating the `report.json` uploaded to the web app.
Runs **locally**, once per month. Every step is a script in this repo; the
Atlassian MCP is only a fallback for step 3.

## Prerequisites

1. `.env` at repo root with:
   ```
   PRODUCTIVE_API_TOKEN=...
   PRODUCTIVE_ORG_ID=...
   PRODUCTIVE_STOCK_COMPANY_ID=1055199   # used by step 4 (lifetime totals)

   JIRA_BASE_URL=https://<site>.atlassian.net   # used by step 3
   JIRA_API_EMAIL=...
   JIRA_API_TOKEN=...
   ```
   `PRODUCTIVE_STOCK_COMPANY_ID` is optional — step 4 also takes the company
   id as an explicit argument, which is the fallback when it isn't set.
2. Node 20+ (scripts are plain CommonJS, no install step).
3. Optional: Claude Code with the **Atlassian MCP** connected — only needed
   for the step-3 fallback path. The scripted path uses the `JIRA_*`
   credentials above and needs no MCP.

## Inputs you need each month

- **Productive deal ID** for the stock.cz monthly budget — e.g. `3624023` for
  March 2026, `4013762` for July 2026, `4108862` for August 2026. Find it in
  Productive (Budgets → open the month → URL or deal picker), or list them all:

  ```bash
  curl -s -H "X-Auth-Token: $PRODUCTIVE_API_TOKEN" \
       -H "X-Organization-Id: $PRODUCTIVE_ORG_ID" \
       "https://api.productive.io/api/v2/deals?filter%5Bcompany_id%5D=1055199&page%5Bsize%5D=100&sort=-date" \
    | node -e "for (const d of JSON.parse(require('fs').readFileSync(0)).data) \
               console.log(d.id, d.attributes.date, '→', d.attributes.end_date, '| worked:', d.attributes.worked_time)"
  ```

  Beware: every month's deal is named just `stock.cz_design&development` — the
  `(YYYY/MM)` suffix used throughout this runbook is **our** label, not part of
  the Productive record. Only `date` / `end_date` distinguish the months, so
  confirm the id before pulling:

  ```bash
  curl -s -H "X-Auth-Token: $PRODUCTIVE_API_TOKEN" \
       -H "X-Organization-Id: $PRODUCTIVE_ORG_ID" \
       "https://api.productive.io/api/v2/deals/<dealId>" \
    | node -e "const d=JSON.parse(require('fs').readFileSync(0)).data.attributes; \
               console.log(d.name, d.date, '→', d.end_date, '| worked:', d.worked_time)"
  ```

  The `worked_time` it prints is the reconciliation target for step 1.
- **Period** — `YYYY-MM-01` through the last day of the month. Used only for the
  report's display window in step 5; the step-1 entry pull uses a wide date
  window instead (see step 1).
- **Budget name** — purely for audit on the report (`stock.cz_design&development (2026/MM)`).

## Steps

### 1. Pull Productive time entries

```bash
mkdir -p data/<YYYY-MM>/raw
node scripts/pull-productive-entries.js <dealId> 2025-01-01 2026-12-31 data/<YYYY-MM>/raw/productive-entries.json
```

**Use a wide date window, not the invoice month.** The `<after>`/`<before>`
arguments filter by each entry's own *date*, not by the deal. Time entries are
routinely moved between monthly budgets in Productive and keep their original
date — so an entry sitting on May's deal can be dated in March. Bounding the
pull to `YYYY-MM-01`…`YYYY-MM-LL` silently drops those moved entries and the
report under-counts. A wide window (e.g. `2025-01-01`…`2026-12-31`) captures
every entry on the deal regardless of date; the deal id is what scopes it to
this month's budget. The report's *display* period stays the invoice month —
that's set separately in step 5, independent of this pull.

This paginates through every time entry on the deal in that window, flattens
relationships, and resolves each entry's JIRA key from the native
`jira_issue_id` field, falling back to a regex over the note text. Each entry
carries a `jira_key_source` tag (`productive_field` / `note_regex`) so the
recovery path is auditable.

Sanity check: the script prints `Wrote N entries`. Confirm the **summed worked
time matches the deal's total in Productive** (Budgets → open the month) — this
is the reliable reconciliation, not the entry count. If they differ, an entry
is dated outside your window (widen it) or was added/removed in Productive
since the last pull. Known-good runs: May 2026 = 130 entries / 95:53;
July 2026 = 90 entries / 76:20; August 2026 = 83 entries / 50:35
(after 2026-09-02 cleanups moved 34:55 — incl. all of PCM2-324 — to the
September deal).

Don't run this before the month is closed out — a pull taken mid-month goes
stale as entries land. July was first pulled on the 29th at 95 entries and
gained 6 more before month end.

Entries also move *between* deals after month end. The July deal read
101 entries / 84:05 on Aug 4, but by Sep 1 eleven `PCM2-104` entries (7:45,
dated Mar–Jun) had been moved onto the August deal, leaving July at 90 / 76:20.
Always re-pull right before uploading and compare against the deal's *current*
`worked_time` rather than an earlier run.

### 2. Collect the distinct JIRA keys

```bash
node -e "const x=require('./data/<YYYY-MM>/raw/productive-entries.json'); const s=new Set(x.entries.map(e=>e.jira_key).filter(Boolean)); console.log([...s].sort().join('\n'))"
```

This is a read-out for eyeballing the month's spread. Step 3 derives the same
list itself via `--from-entries`, so you don't need to save it.

### 3. Pull JIRA metadata

```bash
node scripts/pull-jira-issues.js data/<YYYY-MM>/raw/jira-issues.json \
  --from-entries data/<YYYY-MM>/raw/productive-entries.json
```

Reads the distinct `jira_key` values out of step 1's dump, fetches each
issue's `summary`, `status`, `issuetype`, `labels`, parent key + summary, and
`timeoriginalestimate`, and writes `raw/jira-issues.json`. Batched JQL
(`key in (K1, K2, …)`) in groups of 10 — the tested sweet spot.

You can also pass keys explicitly instead of deriving them:

```bash
node scripts/pull-jira-issues.js data/<YYYY-MM>/raw/jira-issues.json PCM2-73 PCM2-104
```

Auth goes through `https://api.atlassian.com/ex/jira/{cloudId}/…`, with the
`cloudId` resolved from `JIRA_BASE_URL/_edge/tenant_info` at startup. **Scoped
API tokens silently return zero issues against the site URL** — no 401, no
error — which is why the indirection exists. Same route as
[`check-jira-api.js`](check-jira-api.js), so a green run there means this works
too.

The script prints `N requested, M returned` per batch and warns
`⚠ not found in JIRA: …` for any key it couldn't resolve (typo in a Productive
note, deleted issue). Those keys still reach step 5, which warns again and
falls back to a minimal record.

#### Fallback: Atlassian MCP

If the `JIRA_*` credentials are unavailable, the same dump can be produced by
hand with Claude Code + the Atlassian MCP. Run a prompt like:

> For each of these JIRA keys: `<paste sorted list>`, fetch from Atlassian MCP
> the `summary`, `status`, `issuetype`, `labels`, `parent.key`,
> `parent.fields.summary`, and `timeoriginalestimate`. Use batched JQL (`key in
> (K1, K2, …)`) in groups of ~10 keys. Write the result to
> `data/<YYYY-MM>/raw/jira-issues.json` in this exact shape:
>
> ```json
> {"issues":[
>   {"key":"...", "summary":"...", "status":"...", "issuetype":"...",
>    "labels":[...], "parent_key":"...", "parent_summary":"...",
>    "estimate_seconds": 14400}
> ]}
> ```
>
> `estimate_seconds` is `timeoriginalestimate` as-is — JIRA already returns it
> in seconds (or `null` if unset). Use `null` for any missing string field.

Paste the sorted key list from step 2. Batching keeps each MCP call responsive;
`key in (...)` with ~10 keys per batch is the tested sweet spot.

### 4. Pull lifetime totals per JIRA key (optional but recommended)

```bash
node scripts/pull-productive-totals.js --before <YYYY-MM-LL> data/<YYYY-MM>/raw/productive-totals.json
```

Pulls every Productive time entry for Stock's company (`PRODUCTIVE_STOCK_COMPANY_ID`)
dated on or before `--before` (inclusive — use the report's period end),
groups by JIRA key, and writes a `{ totals: { KEY: minutes } }` JSON.
Without `--before`, time logged after the month leaks into that month's
totals; the script warns when it's missing. This becomes the "h logged in total" reference shown next to each JIRA item's
monthly worked time on the review page — useful for tickets that span more
than one invoiced month. You can override the company id by passing it
explicitly: `node scripts/pull-productive-totals.js 1055199 path/to/out.json`.

Skipping this step is fine — `build-report.js` warns and the report still
builds; the lifetime column just stays empty.

### 5. Build the upload-ready report

```bash
node scripts/build-report.js data/<YYYY-MM> <YYYY-MM-01> <YYYY-MM-LL> "stock.cz_design&development (YYYY/MM)"
```

Writes `data/<YYYY-MM>/report.json`. The script:

- Groups entries by `jira_key` (JIRA items) or by normalized Productive note
  (PM items — no JIRA link).
- Applies the project-mapping rules: `SAPS-*` → Unassigned (reviewer picks
  SAP Spirit - DE / BTP MD Clarity); parent
  `PCM2-91` → Czech Pimcore, `PCM2-92` → French Pimcore, `PCM2-229` →
  German Pimcore, `PCM2-187` → Slovak Pimcore; label `CZ` / `France` /
  `GER` / `SK` as a fallback. Other parents / labels (General, etc.) stay
  Unassigned.
- Sums worked minutes, emits `suggested_projects`, and sorts items by worked
  time descending.
- If `raw/productive-totals.json` exists (step 4), copies the lifetime
  minutes for each JIRA key into `total_worked_minutes` per item.

Warnings (`⚠ JIRA key XXX appears in Productive but wasn't pulled from JIRA`)
mean the key is missing from step 3 — re-run the JIRA pull and include it.

### 6. Upload

- Bring up the web app locally (or use the hosted one).
- Open `/admin/upload`, paste or attach `data/<YYYY-MM>/report.json`, submit.
- Copy the magic link from the report detail page, send to Stock.

## File layout per month

```
data/<YYYY-MM>/
  raw/
    productive-entries.json    # step 1
    jira-issues.json           # step 3
    productive-totals.json     # step 4 (optional: lifetime minutes per JIRA key)
                               #   (step 2 produces no file — it's a read-out)
  report.json                  # step 5, uploaded in step 6
```

Raw dumps stay on disk for audit; the upload only uses `report.json`.

## Backfilling lifetime totals on existing reports

A re-upload via `/admin/upload` deletes and recreates the report — which
wipes every admin and reviewer edit (manual additions, merges, PORTA
notes, internal flags, project assignments, approvals, comments,
report status). To add `totalWorkedMinutes` to a report that already
has edits on it, do **not** re-upload. Run the backfill instead:

```bash
# 1. Generate (or refresh) the totals dump.
node scripts/pull-productive-totals.js --before <YYYY-MM-LL> data/<YYYY-MM>/raw/productive-totals.json

# 2. Apply it. Connects to whichever DATABASE_URL Prisma sees — for prod,
#    `vercel env pull` from web/ first.
cd web
npx tsx prisma/backfill-totals.ts ../data/<YYYY-MM>/raw/productive-totals.json
```

Useful flags:

- `--label 2026-03` — only update items in that month's report.
- `--dry-run` — preview the changes without writing.

The script only touches `ReportItem.totalWorkedMinutes` on JIRA-linked
rows; everything else is left alone. Re-running with newer totals is
fine — same JIRA keys overwrite with the latest number.

## Known edge cases

- **Entry with no JIRA key and no note** falls into a `(person, service)`
  bucket — rare, but possible. Review shows up as an Unassigned PM item.
- **Key in the note but not a real JIRA issue** (typo) → step 3 omits it and
  warns `⚠ not found in JIRA: …`; step 5 warns again and uses a minimal
  fallback record. Fix in Productive and re-run, or leave it and let Stock
  reassign manually.
- **Budget name with ampersand** must be quoted on the shell (`"… & …"`).
