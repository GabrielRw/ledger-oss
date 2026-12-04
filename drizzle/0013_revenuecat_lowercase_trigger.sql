-- Lowercase every RevenueCat event id as it is written, in the database
-- itself: code from before 0012 (still online while deploys are paused) sends
-- webhook ids in capitals. The BEFORE trigger runs before ON CONFLICT is
-- checked, so a webhook copy of an event the catch-up already stored updates
-- it instead of adding a second row. Then the 0012 cleanup again, for
-- duplicates written since.
CREATE OR REPLACE FUNCTION revenuecat_lowercase_external_id() RETURNS trigger AS $$
BEGIN
  IF NEW."external_id" <> lower(NEW."external_id")
     AND EXISTS (SELECT 1 FROM "connection" c WHERE c."id" = NEW."connection_id" AND c."provider" = 'revenuecat') THEN
    NEW."external_id" := lower(NEW."external_id");
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "entry_revenuecat_lowercase_id" ON "entry";
--> statement-breakpoint
CREATE TRIGGER "entry_revenuecat_lowercase_id" BEFORE INSERT OR UPDATE OF "external_id" ON "entry"
  FOR EACH ROW EXECUTE FUNCTION revenuecat_lowercase_external_id();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "webhook_event_revenuecat_lowercase_id" ON "webhook_event";
--> statement-breakpoint
CREATE TRIGGER "webhook_event_revenuecat_lowercase_id" BEFORE INSERT OR UPDATE OF "external_id" ON "webhook_event"
  FOR EACH ROW EXECUTE FUNCTION revenuecat_lowercase_external_id();
--> statement-breakpoint
DELETE FROM "entry" AS u
USING "entry" AS l, "connection" AS c
WHERE c."id" = u."connection_id" AND c."provider" = 'revenuecat'
  AND l."connection_id" = u."connection_id"
  AND l."external_id" <> u."external_id"
  AND l."external_id" = lower(u."external_id");
--> statement-breakpoint
UPDATE "entry" SET "updated_at" = now()
WHERE "external_id" <> lower("external_id")
  AND "connection_id" IN (SELECT "id" FROM "connection" WHERE "provider" = 'revenuecat');
--> statement-breakpoint
DELETE FROM "webhook_event" AS u
USING "webhook_event" AS l
WHERE u."provider" = 'revenuecat' AND l."connection_id" = u."connection_id"
  AND l."external_id" <> u."external_id" AND l."external_id" = lower(u."external_id");
--> statement-breakpoint
UPDATE "webhook_event" SET "external_id" = lower("external_id")
WHERE "provider" = 'revenuecat' AND "external_id" <> lower("external_id");
