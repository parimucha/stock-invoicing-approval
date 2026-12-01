---
name: stock-monthly-report
description: Build the monthly Stock invoicing report (Productive time entries + JIRA → data/<YYYY-MM>/report.json) and tell the user which unfinished tickets to move before invoicing. Use when the user asks to pull, build, rebuild or check a month's Stock report, e.g. "pull november data", "build the december report", "re-pull after I moved entries".
argument-hint: "<YYYY-MM> [dealId]"
---

# Stock monthly report build

Full runbook: [scripts/README.md](../../../scripts/README.md). This skill wraps
steps 1–5 in a single command and leaves step 6 (upload) to the user.

## 1. Pick the month

Take `YYYY-MM` from the arguments. If none was given, use the previous calendar
month. A month should only be pulled after it has closed, because entries keep
arriving until then. If the user asks for the current month, warn them that
the data will be incomplete.

## 2. Run the build

```bash
scripts/build-month.sh <YYYY-MM> [dealId]
```

Run it with `dangerouslyDisableSandbox: true`. Inside the Claude Code sandbox,
Node's `fetch` fails with `ENOTFOUND` even when `allowed_domains` lists the
hosts. The script:

- finds the deal whose start date is `<YYYY-MM>-01` (for company 1055199). Pass
  `dealId` to override this; the script stops if it finds zero or several deals.
- moves any earlier build to `data/<YYYY-MM>/prev-<today>/`. Nothing is
  overwritten.
- pulls the entries over a wide date window. Entries that were moved between
  deals keep their original dates.
- pulls the JIRA issues and the lifetime totals, then builds `report.json`.
- prints a summary from `scripts/summarize-month.js`.

## 3. Report to the user

Give the user these points from the summary:

- **Reconciliation:** whether the entry minutes match the deal's `worked_time`.
  If they don't, say so first.
- Number of entries and how many are back-dated, number of JIRA keys, and any
  keys that weren't found.
- **Invoicing split:** only tickets in **Done** or **Verification**, plus PM
  items, are invoiced. List the unfinished tickets with their hours. The user
  normally moves those entries to the next month's deal in Productive and then
  asks for a rebuild. Rebuilding means running this skill again.

Don't move entries in Productive yourself unless the user asks.

## 4. Stop before upload

Uploading happens in the browser at `/admin/upload` on the hosted app, and the
user does it. Re-uploading a report that already has review edits wipes those
edits. Don't start a dev server to check anything (see CLAUDE.md).

## 5. Afterwards

Update the `stock-monthly-deal-ids` memory with the month's deal id and its
build numbers: entries, total hours, and the invoiceable vs unfinished split.
