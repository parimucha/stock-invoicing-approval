#!/usr/bin/env node
/**
 * Prints a reconciliation + invoicing summary for a built month.
 *
 * Usage: node scripts/summarize-month.js data/<YYYY-MM> [dealWorkedMinutes]
 *
 * Invoicing rule (confirmed by the PM): only JIRA tickets in Done or
 * Verification are invoiced, plus PM items. Anything else should be moved to
 * the next month's deal in Productive before the report is uploaded.
 */
const fs = require("fs");
const path = require("path");

const [dir, dealMinArg] = process.argv.slice(2);
if (!dir) {
  console.error("Usage: node scripts/summarize-month.js data/<YYYY-MM> [dealWorkedMinutes]");
  process.exit(1);
}
const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
const hm = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;

const { entries } = read("raw/productive-entries.json");
const issues = read("raw/jira-issues.json").issues;
const report = read("report.json");
const status = Object.fromEntries(issues.map((i) => [i.key, i.status]));
const month = path.basename(dir);

const total = entries.reduce((a, e) => a + e.time_minutes, 0);
const backdated = entries.filter((e) => !e.date.startsWith(month)).length;
console.log(`Entries: ${entries.length}, ${hm(total)} (${backdated} dated outside ${month})`);
if (dealMinArg !== undefined) {
  const dealMin = Number(dealMinArg);
  console.log(
    total === dealMin
      ? `Reconciles with deal worked_time (${hm(dealMin)}) ✓`
      : `⚠ MISMATCH: entries ${hm(total)} vs deal worked_time ${hm(dealMin)} — re-pull or widen the window`,
  );
}

const keys = new Set(entries.map((e) => e.jira_key).filter(Boolean));
const missing = [...keys].filter((k) => !(k in status));
console.log(`JIRA keys: ${keys.size}, ${missing.length ? `⚠ not found: ${missing.join(", ")}` : "all resolved"}`);
console.log(`Report items: ${report.items.length}`);

const INVOICEABLE = new Set(["Done", "Verification"]);
let inv = 0;
const open = [];
for (const it of report.items) {
  if (!it.jira_key || INVOICEABLE.has(status[it.jira_key])) inv += it.worked_minutes;
  else open.push(it);
}
console.log(`\nInvoiceable (Done/Verification + PM): ${hm(inv)}`);
console.log(`Unfinished (move to next month's deal): ${hm(total - inv)}`);
for (const it of open) {
  console.log(
    `  ${it.jira_key.padEnd(10)} ${hm(it.worked_minutes).padStart(6)}  ${(status[it.jira_key] ?? "?").padEnd(12)} ${(it.summary ?? "").slice(0, 60)}`,
  );
}
