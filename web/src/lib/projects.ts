import { prisma } from "@/lib/prisma";

/**
 * Projects to offer on a given report: every active project, plus any retired
 * project the report already references (via an assignment or an ingest-time
 * suggestion). Retired projects are kept in the DB so older reports keep
 * rendering their buckets; they just aren't offered on reports that never
 * used them.
 */
export async function projectsForReport(reportId: number) {
  const items = await prisma.reportItem.findMany({
    where: { reportId },
    select: { suggestedProjects: true, assignments: { select: { projectId: true } } },
  });
  const referenced = new Set<string>();
  for (const it of items) {
    for (const a of it.assignments) referenced.add(a.projectId);
    const suggested = it.suggestedProjects;
    if (Array.isArray(suggested)) {
      for (const s of suggested) if (typeof s === "string") referenced.add(s);
    }
  }
  return prisma.project.findMany({
    where: { OR: [{ active: true }, { id: { in: [...referenced] } }] },
    orderBy: { sortOrder: "asc" },
  });
}

/** Throws unless every id names an active project, or one already on the report. */
export async function assertAssignableProjects(reportId: number, projectIds: string[]) {
  if (projectIds.length === 0) return;
  const allowed = new Set((await projectsForReport(reportId)).map((p) => p.id));
  const bad = projectIds.filter((id) => !allowed.has(id));
  if (bad.length > 0) {
    throw new Error(`Unknown or retired project id submitted: ${bad.join(", ")}.`);
  }
}
