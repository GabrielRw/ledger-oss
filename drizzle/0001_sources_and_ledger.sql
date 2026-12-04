CREATE TYPE "public"."activity" AS ENUM('services_bnc', 'services_bic', 'sales_bic');--> statement-breakpoint
CREATE TYPE "public"."auth_kind" AS ENUM('key', 'oauth');--> statement-breakpoint
CREATE TYPE "public"."connection_status" AS ENUM('connected', 'syncing', 'error', 'expired');--> statement-breakpoint
CREATE TYPE "public"."entry_status" AS ENUM('succeeded', 'refunded', 'disputed', 'pending', 'failed');--> statement-breakpoint
CREATE TYPE "public"."entry_type" AS ENUM('sale', 'renewal', 'refund', 'dispute', 'dispute_won', 'fee', 'adjustment');--> statement-breakpoint
CREATE TYPE "public"."loss_rule" AS ENUM('carry_forward', 'share_losses', 'owner_absorbs');--> statement-breakpoint
CREATE TYPE "public"."provider" AS ENUM('stripe', 'revenuecat');--> statement-breakpoint
CREATE TYPE "public"."source_kind" AS ENUM('stripe_account', 'stripe_product', 'rc_project', 'rc_app');--> statement-breakpoint
CREATE TYPE "public"."stripe_sales_from" AS ENUM('stripe', 'revenuecat');--> statement-breakpoint
CREATE TYPE "public"."sync_kind" AS ENUM('backfill', 'reconcile');--> statement-breakpoint
CREATE TYPE "public"."sync_status" AS ENUM('queued', 'running', 'done', 'failed');--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"actor_user_id" text,
	"action" text NOT NULL,
	"target" text NOT NULL,
	"before" jsonb,
	"after" jsonb,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "connection" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"provider" "provider" NOT NULL,
	"external_account_id" text NOT NULL,
	"label" text NOT NULL,
	"auth" "auth_kind" NOT NULL,
	"token_enc" text NOT NULL,
	"webhook_secret_enc" text,
	"webhook_auth_enc" text,
	"webhook_external_id" text,
	"status" "connection_status" DEFAULT 'syncing' NOT NULL,
	"status_message" text,
	"last_synced_at" timestamp with time zone,
	"livemode" boolean DEFAULT true NOT NULL,
	"metrics" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "entry" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"source_id" uuid,
	"project_id" uuid,
	"external_id" text NOT NULL,
	"related_external_id" text,
	"type" "entry_type" NOT NULL,
	"status" "entry_status" NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone,
	"currency" text NOT NULL,
	"gross" bigint NOT NULL,
	"fee" bigint DEFAULT 0 NOT NULL,
	"tax" bigint DEFAULT 0 NOT NULL,
	"net" bigint NOT NULL,
	"fx_rate" numeric(20, 10),
	"gross_base" bigint NOT NULL,
	"fee_base" bigint DEFAULT 0 NOT NULL,
	"tax_base" bigint DEFAULT 0 NOT NULL,
	"net_base" bigint NOT NULL,
	"original_currency" text,
	"original_gross" bigint,
	"description" text,
	"customer" text,
	"product_id" text,
	"store" text,
	"environment" text,
	"note" text,
	"raw" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fx_rate" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"date" date NOT NULL,
	"base" text NOT NULL,
	"quote" text NOT NULL,
	"rate" numeric(20, 10) NOT NULL,
	"rate_date" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"icon" text,
	"start_date" date NOT NULL,
	"activity" "activity",
	"loss_rule" "loss_rule" DEFAULT 'carry_forward' NOT NULL,
	"reimburse_first" boolean DEFAULT false NOT NULL,
	"contributions_before_split" boolean DEFAULT true NOT NULL,
	"stripe_sales_from" "stripe_sales_from" DEFAULT 'stripe' NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "source" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"kind" "source_kind" NOT NULL,
	"external_id" text NOT NULL,
	"name" text NOT NULL,
	"project_id" uuid,
	"details" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "subscription" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"source_id" uuid,
	"project_id" uuid,
	"external_id" text NOT NULL,
	"status" text NOT NULL,
	"currency" text NOT NULL,
	"amount" bigint NOT NULL,
	"interval" text NOT NULL,
	"interval_count" integer DEFAULT 1 NOT NULL,
	"mrr" bigint NOT NULL,
	"customer" text,
	"product_id" text,
	"current_period_end" timestamp with time zone,
	"canceled_at" timestamp with time zone,
	"raw" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sync_run" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"connection_id" uuid NOT NULL,
	"kind" "sync_kind" NOT NULL,
	"status" "sync_status" DEFAULT 'queued' NOT NULL,
	"progress" jsonb,
	"error" text,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "webhook_event" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"connection_id" uuid NOT NULL,
	"provider" "provider" NOT NULL,
	"external_id" text NOT NULL,
	"type" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	"outcome" text,
	"error" text,
	"payload" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_actor_user_id_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connection" ADD CONSTRAINT "connection_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entry" ADD CONSTRAINT "entry_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entry" ADD CONSTRAINT "entry_connection_id_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connection"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entry" ADD CONSTRAINT "entry_source_id_source_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."source"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entry" ADD CONSTRAINT "entry_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source" ADD CONSTRAINT "source_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source" ADD CONSTRAINT "source_connection_id_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connection"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source" ADD CONSTRAINT "source_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_connection_id_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connection"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_source_id_source_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."source"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_run" ADD CONSTRAINT "sync_run_connection_id_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connection"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_event" ADD CONSTRAINT "webhook_event_connection_id_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connection"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_log_workspace_at_idx" ON "audit_log" USING btree ("workspace_id","at");--> statement-breakpoint
CREATE UNIQUE INDEX "connection_workspace_provider_account_idx" ON "connection" USING btree ("workspace_id","provider","external_account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "entry_connection_external_idx" ON "entry" USING btree ("connection_id","external_id");--> statement-breakpoint
CREATE INDEX "entry_workspace_occurred_idx" ON "entry" USING btree ("workspace_id","occurred_at");--> statement-breakpoint
CREATE INDEX "entry_project_occurred_idx" ON "entry" USING btree ("project_id","occurred_at");--> statement-breakpoint
CREATE INDEX "entry_related_idx" ON "entry" USING btree ("connection_id","related_external_id");--> statement-breakpoint
CREATE UNIQUE INDEX "fx_rate_date_pair_idx" ON "fx_rate" USING btree ("date","base","quote");--> statement-breakpoint
CREATE INDEX "project_workspace_id_idx" ON "project" USING btree ("workspace_id");--> statement-breakpoint
CREATE UNIQUE INDEX "source_connection_kind_external_idx" ON "source" USING btree ("connection_id","kind","external_id");--> statement-breakpoint
CREATE INDEX "source_project_id_idx" ON "source" USING btree ("project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "subscription_connection_external_idx" ON "subscription" USING btree ("connection_id","external_id");--> statement-breakpoint
CREATE INDEX "sync_run_connection_idx" ON "sync_run" USING btree ("connection_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "webhook_event_connection_external_idx" ON "webhook_event" USING btree ("connection_id","external_id");