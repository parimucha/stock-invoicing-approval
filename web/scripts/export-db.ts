/**
 * Read-only export of the whole reporting database for local analysis.
 * Dumps every table to JSON under ../data/neon-export/ (gitignored), plus a
 * flat report-items CSV joining report label and project assignments.
 *
 * READ-ONLY: this script never writes to the database it connects to.
 * Keep the connection short — on Neon, wall-clock compute is billed; this
 * script connects, runs a handful of findMany calls, and disconnects.
 *
 * Usage (run from web/):
 *   DATABASE_URL="<neon-url>" DIRECT_URL="<neon-url>" npx tsx scripts/export-db.ts
 */
import { PrismaClient } from "@prisma/client";
import fs from "node:fs";
import path from "node:path";

const prisma = new PrismaClient();

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

async function main() {
  const outDir = path.resolve(process.cwd(), "../data/neon-export");
  fs.mkdirSync(outDir, { recursive: true });

  const [projects, clients, presets, reports, items, assignments] =
    await Promise.all([
      prisma.project.findMany({ orderBy: { sortOrder: "asc" } }),
      prisma.client.findMany(),
      prisma.exportPreset.findMany(),
      prisma.report.findMany({ orderBy: { label: "asc" } }),
      prisma.reportItem.findMany({ orderBy: [{ reportId: "asc" }, { id: "asc" }] }),
      prisma.projectAssignment.findMany(),
    ]);
  await prisma.$disconnect(); // disconnect before the (local) file writes

  const dump: Record<string, unknown[]> = {
    projects,
    clients,
    exportPresets: presets,
    reports,
    reportItems: items,
    projectAssignments: assignments,
  };
  for (const [name, rows] of Object.entries(dump)) {
    fs.writeFileSync(path.join(outDir, `${name}.json`), JSON.stringify(rows, null, 2));
    console.log(`${name}: ${rows.length} rows`);
  }

  // Flat CSV: one row per report item with label + assigned project ids.
  const labelByReport = new Map(reports.map((r) => [r.id, r.label]));
  const projectsByItem = new Map<number, string[]>();
  for (const a of assignments) {
    const list = projectsByItem.get(a.itemId) ?? [];
    list.push(a.projectId);
    projectsByItem.set(a.itemId, list);
  }
  const cols = [
    "report_label", "item_id", "source", "jira_key", "summary",
    "worked_minutes", "total_worked_minutes", "jira_status", "parent_key",
    "suggested_projects", "assigned_projects", "approval", "internal",
    "reviewer_comment", "porta_notes",
  ];
  const lines = [cols.join(",")];
  for (const it of items) {
    lines.push(
      [
        labelByReport.get(it.reportId), it.id, it.source, it.jiraKey, it.summary,
        it.workedMinutes, it.totalWorkedMinutes, it.jiraStatus, it.parentKey,
        (it.suggestedProjects as string[] | null)?.join(";"),
        projectsByItem.get(it.id)?.sort().join(";"),
        it.approval, it.internal, it.reviewerComment, it.portaNotes,
      ].map(csvCell).join(","),
    );
  }
  fs.writeFileSync(path.join(outDir, "report_items_flat.csv"), lines.join("\n"));
  console.log(`\nWrote ${outDir}`);
}

main().catch((e) => {
  console.error("Export failed:", e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
