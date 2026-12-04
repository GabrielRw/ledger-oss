CREATE TYPE "public"."store_amount" AS ENUM('proceeds', 'price');--> statement-breakpoint
CREATE TYPE "public"."stripe_received" AS ENUM('charge', 'payout');--> statement-breakpoint
CREATE TYPE "public"."tax_kind" AS ENUM('contribution', 'versement_liberatoire', 'cfp', 'acre', 'revenue_cap', 'vat_threshold');--> statement-breakpoint
CREATE TABLE "declaration" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"period" text NOT NULL,
	"due_on" date NOT NULL,
	"lines" jsonb NOT NULL,
	"declared_at" timestamp with time zone NOT NULL,
	"paid" bigint NOT NULL,
	"declared_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "store_payment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"store" text NOT NULL,
	"period" text NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"expected_on" date NOT NULL,
	"expected_amount" bigint NOT NULL,
	"received_on" date,
	"received_amount" bigint,
	"received_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tax_rate" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"kind" "tax_kind" NOT NULL,
	"scope" text NOT NULL,
	"value" text NOT NULL,
	"valid_from" date NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "entry" ADD COLUMN "payment_id" uuid;--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "activity" "activity" DEFAULT 'services_bnc' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "versement_liberatoire" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "acre_until" date;--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "store_amount" "store_amount" DEFAULT 'proceeds' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "stripe_received" "stripe_received" DEFAULT 'charge' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "rates_confirmed_year" integer;--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "alerts_sent" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "declaration" ADD CONSTRAINT "declaration_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "declaration" ADD CONSTRAINT "declaration_declared_by_user_id_fk" FOREIGN KEY ("declared_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_payment" ADD CONSTRAINT "store_payment_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_payment" ADD CONSTRAINT "store_payment_received_by_user_id_fk" FOREIGN KEY ("received_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tax_rate" ADD CONSTRAINT "tax_rate_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tax_rate" ADD CONSTRAINT "tax_rate_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "declaration_period_idx" ON "declaration" USING btree ("workspace_id","period");--> statement-breakpoint
CREATE UNIQUE INDEX "store_payment_idx" ON "store_payment" USING btree ("workspace_id","store","period");--> statement-breakpoint
CREATE UNIQUE INDEX "tax_rate_idx" ON "tax_rate" USING btree ("workspace_id","kind","scope","valid_from");