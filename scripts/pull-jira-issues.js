#!/usr/bin/env node
/**
 * Pulls JIRA metadata for a list of issue keys and writes the
 * `raw/jira-issues.json` dump consumed by build-report.js (step 3 of the
 * monthly runbook).
 *
 * This is the non-MCP path: it talks to the JIRA REST API directly with the
 * credentials in .env, so the ingestion works without the Atlassian MCP being
 * connected. Same auth route as scripts/check-jira-api.js — scoped API tokens
 * must go through api.atlassian.com/ex/jira/{cloudId}/...
 *
 * Usage:
 *   node scripts/pull-jira-issues.js <outFile> KEY1 KEY2 ...
 *   node scripts/pull-jira-issues.js <outFile> --from-entries <entriesFile>
 *
 * Env:
 *   JIRA_BASE_URL, JIRA_API_EMAIL, JIRA_API_TOKEN (loaded from .env)
 */

const fs = require("node:fs");
const path = require("node:path");

function loadEnv() {
  const envPath = path.join(__dirname, "..", ".env");
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
    const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
    if (m) process.env[m[1]] = m[2].replace(/^"|"$/g, "");
  }
}
loadEnv();

const baseUrl = (process.env.JIRA_BASE_URL || "").trim().replace(/\/+$/, "");
const email = (process.env.JIRA_API_EMAIL || "").trim();
const token = (process.env.JIRA_API_TOKEN || "").trim();

if (!baseUrl || !email || !token) {
  console.error("Missing JIRA_BASE_URL, JIRA_API_EMAIL, or JIRA_API_TOKEN in .env");
  process.exit(1);
}
const authHeader = "Basic " + Buffer.from(`${email}:${token}`).toString("base64");

const BATCH_SIZE = 10;

async function resolveCloudId() {
  const res = await fetch(`${baseUrl}/_edge/tenant_info`);
  if (!res.ok) throw new Error(`tenant_info: HTTP ${res.status} ${res.statusText}`);
  return (await res.json()).cloudId;
}

async function fetchBatch(apiBase, keys) {
  const res = await fetch(`${apiBase}/rest/api/3/search/jql`, {
    method: "POST",
    headers: {
      Authorization: authHeader,
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      jql: `key in (${keys.join(",")})`,
      fields: ["summary", "status", "issuetype", "labels", "parent", "timeoriginalestimate"],
      maxResults: 100,
    }),
  });
  if (!res.ok) {
    throw new Error(`search/jql: HTTP ${res.status} ${res.statusText}: ${await res.text()}`);
  }
  return (await res.json()).issues ?? [];
}

function shape(issue) {
  const f = issue.fields ?? {};
  return {
    key: issue.key,
    summary: f.summary ?? null,
    status: f.status?.name ?? null,
    issuetype: f.issuetype?.name ?? null,
    labels: f.labels ?? [],
    parent_key: f.parent?.key ?? null,
    parent_summary: f.parent?.fields?.summary ?? null,
    estimate_seconds: f.timeoriginalestimate ?? null,
  };
}

async function main() {
  const [, , outFile, ...rest] = process.argv;
  if (!outFile || rest.length === 0) {
    console.error("Usage: pull-jira-issues.js <outFile> KEY1 KEY2 ...");
    console.error("       pull-jira-issues.js <outFile> --from-entries <entriesFile>");
    process.exit(1);
  }

  let keys;
  if (rest[0] === "--from-entries") {
    const entriesFile = rest[1];
    if (!entriesFile) throw new Error("--from-entries needs a file path");
    const dump = JSON.parse(fs.readFileSync(entriesFile, "utf8"));
    keys = [...new Set(dump.entries.map((e) => e.jira_key).filter(Boolean))].sort();
  } else {
    keys = [...new Set(rest)].sort();
  }
  if (keys.length === 0) throw new Error("No JIRA keys to fetch");

  const cloudId = await resolveCloudId();
  const apiBase = `https://api.atlassian.com/ex/jira/${cloudId}`;

  const issues = [];
  for (let i = 0; i < keys.length; i += BATCH_SIZE) {
    const batch = keys.slice(i, i + BATCH_SIZE);
    const found = await fetchBatch(apiBase, batch);
    for (const issue of found) issues.push(shape(issue));
    console.log(`  batch ${i / BATCH_SIZE + 1}: ${batch.length} requested, ${found.length} returned`);
  }

  issues.sort((a, b) => a.key.localeCompare(b.key));
  const missing = keys.filter((k) => !issues.some((i) => i.key === k));
  if (missing.length > 0) {
    console.warn(`⚠ not found in JIRA: ${missing.join(", ")}`);
  }

  fs.writeFileSync(outFile, JSON.stringify({ issues }, null, 2));
  console.log(`Wrote ${issues.length}/${keys.length} issues to ${outFile}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
