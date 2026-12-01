import { prisma } from "@/lib/prisma";

type ApprovedReport = { id: number; periodStart: Date; reviewedAt: Date | null };

/**
 * One approved report per calendar month. Duplicate reports for the same period exist
 * (e.g. "2026-03" plus a renamed copy of the same deal), and
 * summing both would double-count that month. The most recently reviewed
 * report wins; ties fall back to the higher id.
 */
export function onePerPeriod(reports: ApprovedReport[]): number[] {
  const byPeriod = new Map<string, ApprovedReport>();
  for (const r of reports) {
    // Month (YYYY-MM), not the exact start date, so copies starting on a
    // different day of the same month still collapse into one.
    const k = r.periodStart.toISOString().slice(0, 7);
    const cur = byPeriod.get(k);
    const rank = (x: ApprovedReport) => [x.reviewedAt?.getTime() ?? 0, x.id] as const;
    if (!cur) {
      byPeriod.set(k, r);
      continue;
    }
    const [ra, ia] = rank(r);
    const [rb, ib] = rank(cur);
    if (ra > rb || (ra === rb && ia > ib)) byPeriod.set(k, r);
  }
  return [...byPeriod.values()].map((r) => r.id);
}

/**
 * Minutes already invoiced per JIRA key before the given report: approved,
 * client-visible items on earlier reports the client signed off as approved
 * (one report per month, see onePerPeriod).
 *
 * Only covers months that went through this app. Keys with nothing invoiced
 * earlier are absent from the result (treat as 0).
 */
export async function previouslyInvoicedMinutesByKey(report: {
  id: number;
  periodStart: Date;
  jiraKeys: string[];
}): Promise<Record<string, number>> {
  const keys = [...new Set(report.jiraKeys.filter(Boolean))];
  if (keys.length === 0) return {};

  const earlier = await prisma.report.findMany({
    where: {
      id: { not: report.id },
      status: "approved",
      periodStart: { lt: report.periodStart },
    },
    select: { id: true, periodStart: true, reviewedAt: true },
  });
  const reportIds = onePerPeriod(earlier);
  if (reportIds.length === 0) return {};

  const rows = await prisma.reportItem.groupBy({
    by: ["jiraKey"],
    where: {
      reportId: { in: reportIds },
      jiraKey: { in: keys },
      approval: "approved",
      internal: false,
    },
    _sum: { workedMinutes: true },
  });

  const out: Record<string, number> = {};
  for (const r of rows) {
    if (r.jiraKey && r._sum.workedMinutes) out[r.jiraKey] = r._sum.workedMinutes;
  }
  return out;
}
