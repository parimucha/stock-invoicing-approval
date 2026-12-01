/**
 * One-off recovery helper. Reads a report (with items, assignments, and the
 * projects they reference) from whatever database DATABASE_URL points at, and
 * writes it as a backup-format JSON file — the same shape the admin "Download
 * backup" button produces. Point DATABASE_URL at a Neon *branch* (e.g. the
 * pre-overwrite "restore" branch), generate the file, then upload it through
 * production's /admin/upload "Restore from backup" to put the report back.
 *
 * READ-ONLY: this script never writes to the database it connects to.
 *
 * Usage (run from web/):
 *   # list reports on the connected DB so you can pick one
 *   DATABASE_URL="<restore-branch-connection-string>" npx tsx scripts/recover-report.ts --list
 *
 *   # extract one report by id or label
 *   DATABASE_URL="<restore-branch-connection-string>" npx tsx scripts/recover-report.ts 23
 *   DATABASE_URL="<restore-branch-connection-string>" npx tsx scripts/recover-report.ts 2026-03
 */
import { PrismaClient } from "@prisma/client";
import { serializeBackup } from "../src/lib/report-backup";
import fs from "node:fs";
import path from "node:path";

const prisma = new PrismaClient();
const arg = process.argv[2];

async function main() {
  if (!arg || arg === "--list") {
    const reports = await prisma.report.findMany({
      orderBy: { label: "asc" },
      select: { id: true, label: true, status: true, _count: { select: { items: true } } },
    });
    console.log("Reports on the connected database:");
    for (const r of reports) {
      console.log(`  id=${r.id}\tlabel=${r.label}\tstatus=${r.status}\titems=${r._count.items}`);
    }
    console.log("\nRe-run with a report id or label to extract it.");
    return;
  }

  const where = /^\d+$/.test(arg) ? { id: Number(arg) } : { label: arg };
  const report = await prisma.report.findUnique({
    where,
    include: { items: { include: { assignments: true } } },
  });
  if (!report) {
    console.error(`No report found for ${JSON.stringify(where)}.`);
    process.exitCode = 1;
    return;
  }

  const projectIds = new Set<string>();
  for (const it of report.items) {
    for (const p of (it.suggestedProjects as string[] | null) ?? []) projectIds.add(p);
    for (const a of it.assignments) projectIds.add(a.projectId);
  }
  const projects = await prisma.project.findMany({
    where: { id: { in: [...projectIds] } },
    orderBy: { sortOrder: "asc" },
  });

  const backup = serializeBackup({ report, projects }, new Date().toISOString());

  // data/ is gitignored — keeps the (sensitive) report data out of version
  // control. Resolved relative to web/ (run this script from there).
  const outDir = path.resolve(process.cwd(), "../data/recovered");
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, `recovered-${report.label}.json`);
  fs.writeFileSync(outFile, JSON.stringify(backup, null, 2));

  console.log(`Wrote ${outFile}`);
  console.log(
    `  report id=${report.id} label=${report.label} status=${report.status} ` +
      `items=${report.items.length} projects=${projects.length}`,
  );
}

main()
  .catch((e) => {
    console.error("Recovery failed:", e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
