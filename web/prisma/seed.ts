import { PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";

const prisma = new PrismaClient();

// Single seeded client. magicToken is generated on first seed only and
// kept across re-seeds — the URL goes to the customer once, so we never
// want a re-run to invalidate it. To rotate, delete the row first.
const clients = [{ name: "Stock" }];

const projects = [
  { id: "czech_pimcore", name: "Czech Pimcore", sortOrder: 1, active: true },
  { id: "french_pimcore", name: "French Pimcore", sortOrder: 2, active: true },
  { id: "german_pimcore", name: "German Pimcore", sortOrder: 3, active: true },
  { id: "slovak_pimcore", name: "Slovak Pimcore", sortOrder: 4, active: true },
  // Retired 2026-12: kept so older reports that reference them still render.
  { id: "sap_spirit", name: "SAP Spirit - general", sortOrder: 5, active: false },
  { id: "sap_spirit_cz", name: "SAP Spirit - CZ", sortOrder: 6, active: false },
  { id: "sap_spirit_sk", name: "SAP Spirit - SK", sortOrder: 7, active: false },
  { id: "sap_spirit_fr", name: "SAP Spirit - FR", sortOrder: 8, active: false },
  { id: "sap_spirit_de", name: "SAP Spirit - DE", sortOrder: 9, active: true },
  { id: "btp_md_clarity", name: "BTP MD Clarity", sortOrder: 10, active: true },
];

function newMagicToken(): string {
  return randomBytes(24).toString("base64url");
}

async function main() {
  for (const p of projects) {
    await prisma.project.upsert({
      where: { id: p.id },
      update: { name: p.name, sortOrder: p.sortOrder, active: p.active },
      create: p,
    });
  }
  console.log(`Seeded ${projects.length} projects.`);

  for (const c of clients) {
    const existing = await prisma.client.findUnique({ where: { name: c.name } });
    if (existing) {
      console.log(`Client "${c.name}" already exists; dashboard URL unchanged.`);
      continue;
    }
    const created = await prisma.client.create({
      data: { name: c.name, magicToken: newMagicToken() },
    });
    console.log(`Created client "${c.name}" with dashboard token: ${created.magicToken}`);
  }
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
