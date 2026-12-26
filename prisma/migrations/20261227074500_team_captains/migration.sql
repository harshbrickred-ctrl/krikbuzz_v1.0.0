-- AlterTable
ALTER TABLE "teams" ADD COLUMN "captain_id" UUID;
ALTER TABLE "teams" ADD COLUMN "vice_captain_id" UUID;

-- Backfill existing squads: batting order 1 as captain, batting order 2 as vice-captain
UPDATE "teams" AS t
SET "captain_id" = p."id"
FROM "players" AS p
WHERE p."team_id" = t."id" AND p."batting_order" = 1;

UPDATE "teams" AS t
SET "vice_captain_id" = p."id"
FROM "players" AS p
WHERE p."team_id" = t."id" AND p."batting_order" = 2;

-- CreateIndex
CREATE UNIQUE INDEX "teams_captain_id_key" ON "teams"("captain_id");
CREATE UNIQUE INDEX "teams_vice_captain_id_key" ON "teams"("vice_captain_id");

-- AddForeignKey
ALTER TABLE "teams" ADD CONSTRAINT "teams_captain_id_fkey" FOREIGN KEY ("captain_id") REFERENCES "players"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "teams" ADD CONSTRAINT "teams_vice_captain_id_fkey" FOREIGN KEY ("vice_captain_id") REFERENCES "players"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Captain and vice-captain must be different players when both are set
ALTER TABLE "teams" ADD CONSTRAINT "teams_captain_vice_captain_distinct"
CHECK ("captain_id" IS NULL OR "vice_captain_id" IS NULL OR "captain_id" <> "vice_captain_id");
