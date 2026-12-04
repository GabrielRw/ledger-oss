-- RevenueCat webhooks send event ids in capitals, its customer-events API in
-- lowercase: a sale that came both ways was stored twice. Keep one copy (the
-- lowercase one), then store every RevenueCat id lowercase.
DELETE FROM "entry" AS u
USING "entry" AS l, "connection" AS c
WHERE c."id" = u."connection_id" AND c."provider" = 'revenuecat'
  AND l."connection_id" = u."connection_id"
  AND l."external_id" <> u."external_id"
  AND l."external_id" = lower(u."external_id");
--> statement-breakpoint
UPDATE "entry" AS e SET "external_id" = lower(e."external_id"), "updated_at" = now()
FROM "connection" AS c
WHERE c."id" = e."connection_id" AND c."provider" = 'revenuecat' AND e."external_id" <> lower(e."external_id");
--> statement-breakpoint
DELETE FROM "webhook_event" AS u
USING "webhook_event" AS l
WHERE u."provider" = 'revenuecat' AND l."connection_id" = u."connection_id"
  AND l."external_id" <> u."external_id" AND l."external_id" = lower(u."external_id");
--> statement-breakpoint
UPDATE "webhook_event" SET "external_id" = lower("external_id")
WHERE "provider" = 'revenuecat' AND "external_id" <> lower("external_id");
