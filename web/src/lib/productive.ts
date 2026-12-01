/**
 * Minimal Productive API client for the "refresh lifetime totals" admin
 * action.
 *
 * Lifetime = every Stock time entry dated on or before the report's period
 * end, summed per JIRA key. The cap keeps a past report's numbers stable:
 * work logged in later months doesn't leak into an older report when it is
 * refreshed.
 *
 * JIRA-key resolution matches scripts/pull-productive-totals.js exactly
 * (native `jira_issue_id` field, else a regex over the note text). That
 * can't be filtered server-side, so this pulls the company's entries up to
 * the cut-off (~3k entries, ~15 pages) and aggregates locally.
 */

const BASE_URL = "https://api.productive.io/api/v2";
const PAGE_SIZE = 200;
const CONCURRENCY = 6;

type Env = {
  token: string;
  orgId: string;
  companyId: string;
};

export type ProductiveEntryAttributes = {
  time?: number | null;
  note?: string | null;
  jira_issue_id?: string | null;
};

type Page = {
  data: Array<{ attributes: ProductiveEntryAttributes }>;
  meta: { total_pages: number; total_count: number };
};

function readEnv(): Env {
  const token = process.env.PRODUCTIVE_API_TOKEN;
  const orgId = process.env.PRODUCTIVE_ORG_ID;
  const companyId = process.env.PRODUCTIVE_STOCK_COMPANY_ID;
  if (!token || !orgId || !companyId) {
    throw new Error(
      "Productive credentials are not configured. Set PRODUCTIVE_API_TOKEN, " +
        "PRODUCTIVE_ORG_ID, and PRODUCTIVE_STOCK_COMPANY_ID in the environment.",
    );
  }
  return { token, orgId, companyId };
}

const JIRA_KEY_RE = /\b([A-Z][A-Z0-9]+-\d+)\b/g;

function stripHtml(html: string | null | undefined): string {
  if (!html) return "";
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

/** Same resolution as the ingestion scripts: native field, else note regex. */
export function jiraKeysFromEntry(attr: ProductiveEntryAttributes): string[] {
  if (attr.jira_issue_id) return [attr.jira_issue_id];
  const text = stripHtml(attr.note);
  if (!text) return [];
  return [...new Set([...text.matchAll(JIRA_KEY_RE)].map((m) => m[1]))];
}

/**
 * Sums minutes per JIRA key. An entry whose note names several keys is split
 * evenly between them. Rounded to whole minutes at the end.
 */
export function sumMinutesByJiraKey(entries: ProductiveEntryAttributes[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const a of entries) {
    const minutes = Number(a.time ?? 0);
    if (!minutes) continue;
    const keys = jiraKeysFromEntry(a);
    if (keys.length === 0) continue;
    const share = minutes / keys.length;
    for (const k of keys) totals.set(k, (totals.get(k) ?? 0) + share);
  }
  for (const [k, v] of totals) totals.set(k, Math.round(v));
  return totals;
}

async function fetchPage(env: Env, before: string, page: number): Promise<Page> {
  const url = new URL(`${BASE_URL}/time_entries`);
  url.searchParams.set("filter[company_id]", env.companyId);
  // Inclusive: entries dated on `before` are included.
  url.searchParams.set("filter[before]", before);
  url.searchParams.set("fields[time_entries]", "time,note,jira_issue_id");
  url.searchParams.set("page[number]", String(page));
  url.searchParams.set("page[size]", String(PAGE_SIZE));

  const res = await fetch(url, {
    headers: {
      "X-Auth-Token": env.token,
      "X-Organization-Id": env.orgId,
      "Content-Type": "application/vnd.api+json",
    },
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Productive ${res.status} ${res.statusText}: ${await res.text()}`);
  }
  return res.json() as Promise<Page>;
}

/**
 * Returns lifetime worked-minutes per requested JIRA key for Stock's company,
 * counting entries dated on or before `before` (YYYY-MM-DD). Requested keys
 * with no entries come back as 0 — "we asked Productive and found nothing".
 */
export async function fetchLifetimeMinutesForKeys(
  jiraKeys: string[],
  before: string,
): Promise<Map<string, number>> {
  const env = readEnv();
  const wanted = [...new Set(jiraKeys)].filter(Boolean);
  if (wanted.length === 0) return new Map();

  const first = await fetchPage(env, before, 1);
  const entries = first.data.map((e) => e.attributes);

  const remaining = Array.from({ length: Math.max(0, first.meta.total_pages - 1) }, (_, i) => i + 2);
  const workers = Array.from({ length: Math.min(CONCURRENCY, remaining.length) }, async () => {
    while (remaining.length > 0) {
      const page = remaining.shift();
      if (page == null) break;
      const body = await fetchPage(env, before, page);
      for (const e of body.data) entries.push(e.attributes);
    }
  });
  await Promise.all(workers);

  const totals = sumMinutesByJiraKey(entries);
  const result = new Map<string, number>();
  for (const k of wanted) result.set(k, totals.get(k) ?? 0);
  return result;
}
