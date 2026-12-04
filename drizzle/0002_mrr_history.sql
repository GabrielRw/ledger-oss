ALTER TABLE "entry" ADD COLUMN "period_start" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "entry" ADD COLUMN "period_end" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "subscription" ADD COLUMN "started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "subscription" ADD COLUMN "trial_end" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "subscription" ADD COLUMN "ended_at" timestamp with time zone;--> statement-breakpoint
-- Backfill from the provider payloads already stored in `raw`.
UPDATE "entry" AS e SET
  "period_start" = to_timestamp((e."raw"->>'purchased_at_ms')::numeric / 1000),
  "period_end" = to_timestamp((e."raw"->>'expiration_at_ms')::numeric / 1000)
FROM "connection" AS c
WHERE c."id" = e."connection_id"
  AND c."provider" = 'revenuecat'
  AND e."type" IN ('sale', 'renewal')
  AND jsonb_typeof(e."raw"->'purchased_at_ms') = 'number'
  AND jsonb_typeof(e."raw"->'expiration_at_ms') = 'number';--> statement-breakpoint
UPDATE "subscription" SET
  "started_at" = CASE
    WHEN jsonb_typeof("raw"->'start_date') = 'number' THEN to_timestamp(("raw"->>'start_date')::numeric)
    WHEN jsonb_typeof("raw"->'created') = 'number' THEN to_timestamp(("raw"->>'created')::numeric)
  END,
  "trial_end" = CASE WHEN jsonb_typeof("raw"->'trial_end') = 'number' THEN to_timestamp(("raw"->>'trial_end')::numeric) END,
  "ended_at" = CASE WHEN jsonb_typeof("raw"->'ended_at') = 'number' THEN to_timestamp(("raw"->>'ended_at')::numeric) END;
