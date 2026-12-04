-- 0013 touched updated_at to lowercase the ids left in capitals, but its
-- trigger fires only on external_id changes: lowercase them here, so the
-- catch-up's lowercase copy of an event conflicts with them instead of
-- adding a second row.
DELETE FROM "entry" AS u
USING "entry" AS l, "connection" AS c
WHERE c."id" = u."connection_id" AND c."provider" = 'revenuecat'
  AND l."connection_id" = u."connection_id"
  AND l."external_id" <> u."external_id"
  AND l."external_id" = lower(u."external_id");
--> statement-breakpoint
UPDATE "entry" SET "external_id" = lower("external_id"), "updated_at" = now()
WHERE "external_id" <> lower("external_id")
  AND "connection_id" IN (SELECT "id" FROM "connection" WHERE "provider" = 'revenuecat');
