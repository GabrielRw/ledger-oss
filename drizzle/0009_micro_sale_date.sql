ALTER TABLE "project" DROP COLUMN "contributions_before_split";--> statement-breakpoint
-- Micro mode counts splits and cards by sale date; declarations, thresholds and the revenue log
-- stay on received in code (receivedBasis). A workspace with closed months keeps counting by
-- received until its owner saves Status again, which pins what those months counted (pinForBasis).
UPDATE "workspace" SET "revenue_basis" = 'earned' WHERE "regime" = 'micro_fr' AND "revenue_basis" = 'cash' AND NOT EXISTS (SELECT 1 FROM "month_close" c WHERE c."workspace_id" = "workspace"."id" AND c."status" = 'closed');
