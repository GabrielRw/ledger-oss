CREATE TYPE "public"."cadence" AS ENUM('monthly', 'yearly');--> statement-breakpoint
CREATE TYPE "public"."shared_allocation" AS ENUM('even', 'by_revenue', 'custom', 'owner_pays');--> statement-breakpoint
CREATE TABLE "expense" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"project_id" uuid,
	"shared" boolean DEFAULT false NOT NULL,
	"allocation" "shared_allocation",
	"allocation_custom" jsonb,
	"date" date NOT NULL,
	"amount" bigint NOT NULL,
	"currency" text NOT NULL,
	"fx_rate" numeric(20, 10),
	"amount_base" bigint NOT NULL,
	"vendor" text NOT NULL,
	"category" text,
	"note" text,
	"paid_by_partner_id" uuid,
	"recurring_id" uuid,
	"receipt_id" uuid,
	"import_ref" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "expense_rule" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"match" text NOT NULL,
	"project_id" uuid,
	"shared" boolean DEFAULT false NOT NULL,
	"category" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "file" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"filename" text NOT NULL,
	"content_type" text NOT NULL,
	"size" integer NOT NULL,
	"data" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "partner" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"email" text,
	"user_id" text,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "recurring_expense" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"project_id" uuid,
	"shared" boolean DEFAULT false NOT NULL,
	"allocation" "shared_allocation",
	"allocation_custom" jsonb,
	"amount" bigint NOT NULL,
	"currency" text NOT NULL,
	"vendor" text NOT NULL,
	"category" text,
	"note" text,
	"paid_by_partner_id" uuid,
	"cadence" "cadence" NOT NULL,
	"amortize" boolean DEFAULT false NOT NULL,
	"start_date" date NOT NULL,
	"next_date" date NOT NULL,
	"end_date" date,
	"posted" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "shared_allocation" "shared_allocation" DEFAULT 'even' NOT NULL;--> statement-breakpoint
ALTER TABLE "expense" ADD CONSTRAINT "expense_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense" ADD CONSTRAINT "expense_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense" ADD CONSTRAINT "expense_paid_by_partner_id_partner_id_fk" FOREIGN KEY ("paid_by_partner_id") REFERENCES "public"."partner"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense" ADD CONSTRAINT "expense_recurring_id_recurring_expense_id_fk" FOREIGN KEY ("recurring_id") REFERENCES "public"."recurring_expense"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense" ADD CONSTRAINT "expense_receipt_id_file_id_fk" FOREIGN KEY ("receipt_id") REFERENCES "public"."file"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_rule" ADD CONSTRAINT "expense_rule_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_rule" ADD CONSTRAINT "expense_rule_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "file" ADD CONSTRAINT "file_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner" ADD CONSTRAINT "partner_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner" ADD CONSTRAINT "partner_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_expense" ADD CONSTRAINT "recurring_expense_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_expense" ADD CONSTRAINT "recurring_expense_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_expense" ADD CONSTRAINT "recurring_expense_paid_by_partner_id_partner_id_fk" FOREIGN KEY ("paid_by_partner_id") REFERENCES "public"."partner"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "expense_workspace_date_idx" ON "expense" USING btree ("workspace_id","date");--> statement-breakpoint
CREATE INDEX "expense_project_date_idx" ON "expense" USING btree ("project_id","date");--> statement-breakpoint
CREATE UNIQUE INDEX "expense_import_ref_idx" ON "expense" USING btree ("workspace_id","import_ref");--> statement-breakpoint
CREATE UNIQUE INDEX "expense_rule_match_idx" ON "expense_rule" USING btree ("workspace_id","match");--> statement-breakpoint
CREATE INDEX "file_workspace_id_idx" ON "file" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "partner_workspace_id_idx" ON "partner" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "recurring_expense_due_idx" ON "recurring_expense" USING btree ("active","next_date");--> statement-breakpoint
-- A converted entry's net is its converted gross less converted fees and taxes, so base amounts add up to the cent.
UPDATE "entry" SET "net_base" = "gross_base" - "fee_base" - "tax_base" WHERE "net_base" <> "gross_base" - "fee_base" - "tax_base";
