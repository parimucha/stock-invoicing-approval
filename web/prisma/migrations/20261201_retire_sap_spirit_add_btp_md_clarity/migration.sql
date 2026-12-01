-- Retired projects stay in the table so older reports keep their assignments;
-- the app just stops offering them for new work.
ALTER TABLE "Project" ADD COLUMN "active" BOOLEAN NOT NULL DEFAULT true;

UPDATE "Project" SET "active" = false
WHERE "id" IN ('sap_spirit', 'sap_spirit_cz', 'sap_spirit_sk', 'sap_spirit_fr');

INSERT INTO "Project" ("id", "name", "sortOrder", "active")
VALUES ('btp_md_clarity', 'BTP MD Clarity', 10, true)
ON CONFLICT ("id") DO NOTHING;
