CREATE TYPE "public"."discrepancy_status" AS ENUM('open', 'resolved');--> statement-breakpoint
CREATE TABLE "finance_discrepancies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"subject" text NOT NULL,
	"difference_paise" integer NOT NULL,
	"description" text NOT NULL,
	"status" "discrepancy_status" DEFAULT 'open' NOT NULL,
	"assigned_to" uuid,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_by" uuid,
	"resolved_at" timestamp with time zone,
	"resolution" text
);
--> statement-breakpoint
ALTER TABLE "shipments" ADD COLUMN "courier_cost_paise" integer;--> statement-breakpoint
ALTER TABLE "shipments" ADD COLUMN "packaging_cost_paise" integer;--> statement-breakpoint
ALTER TABLE "finance_discrepancies" ADD CONSTRAINT "finance_discrepancies_assigned_to_staff_users_id_fk" FOREIGN KEY ("assigned_to") REFERENCES "public"."staff_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_discrepancies" ADD CONSTRAINT "finance_discrepancies_created_by_staff_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."staff_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_discrepancies" ADD CONSTRAINT "finance_discrepancies_resolved_by_staff_users_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."staff_users"("id") ON DELETE no action ON UPDATE no action;