CREATE TYPE "public"."location_kind" AS ENUM('warehouse', 'kitchen', 'store', 'online', 'wholesale');--> statement-breakpoint
CREATE TABLE "billing_counters" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"location_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "counter_code_format" CHECK ("billing_counters"."code" ~ '^[A-Z0-9][A-Z0-9-]{0,9}$')
);
--> statement-breakpoint
CREATE TABLE "locations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"kind" "location_kind" NOT NULL,
	"address_line1" text,
	"address_line2" text,
	"city" text,
	"state" text,
	"pin" text,
	"phone" text,
	"email" text,
	"gstin" text,
	"invoice_prefix" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "locations_code_unique" UNIQUE("code"),
	CONSTRAINT "location_code_format" CHECK ("locations"."code" ~ '^[A-Z0-9][A-Z0-9-]{1,19}$'),
	CONSTRAINT "location_pin_format" CHECK ("locations"."pin" is null or "locations"."pin" ~ '^[0-9]{6}$'),
	CONSTRAINT "location_invoice_prefix_format" CHECK ("locations"."invoice_prefix" is null or "locations"."invoice_prefix" ~ '^[A-Z0-9][A-Z0-9/-]{0,11}$')
);
--> statement-breakpoint
CREATE TABLE "role_permissions" (
	"role_key" text NOT NULL,
	"permission" text NOT NULL,
	"granted_by" uuid,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "role_permissions_role_key_permission_pk" PRIMARY KEY("role_key","permission")
);
--> statement-breakpoint
CREATE TABLE "roles" (
	"key" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"location_scope" text DEFAULT 'all' NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "role_key_format" CHECK ("roles"."key" ~ '^[a-z][a-z0-9_]{1,39}$'),
	CONSTRAINT "role_location_scope" CHECK ("roles"."location_scope" in ('all', 'assigned'))
);
--> statement-breakpoint
CREATE TABLE "staff_locations" (
	"staff_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"assigned_by" uuid,
	"assigned_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_locations_staff_id_location_id_pk" PRIMARY KEY("staff_id","location_id")
);
--> statement-breakpoint
ALTER TABLE "staff_users" ALTER COLUMN "role" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "audit_events" ADD COLUMN "actor_role_key" text;--> statement-breakpoint
ALTER TABLE "audit_events" ADD COLUMN "location_id" uuid;--> statement-breakpoint
ALTER TABLE "staff_users" ADD COLUMN "role_key" text;--> statement-breakpoint
ALTER TABLE "staff_users" ADD COLUMN "phone" text;--> statement-breakpoint
ALTER TABLE "billing_counters" ADD CONSTRAINT "billing_counters_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_created_by_staff_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."staff_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_key_roles_key_fk" FOREIGN KEY ("role_key") REFERENCES "public"."roles"("key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_locations" ADD CONSTRAINT "staff_locations_staff_id_staff_users_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_locations" ADD CONSTRAINT "staff_locations_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_locations" ADD CONSTRAINT "staff_locations_assigned_by_staff_users_id_fk" FOREIGN KEY ("assigned_by") REFERENCES "public"."staff_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "billing_counter_code_idx" ON "billing_counters" USING btree ("location_id","code");--> statement-breakpoint
ALTER TABLE "staff_users" ADD CONSTRAINT "staff_users_role_key_roles_key_fk" FOREIGN KEY ("role_key") REFERENCES "public"."roles"("key") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
-- Default roles and their starting permissions (src/lib/roles.ts). Edited later in Staff → Roles.
INSERT INTO "roles" ("key", "name", "description", "location_scope", "is_default") VALUES
  ('super_admin', 'Super Admin / Owner', 'Everything, including ownership, roles and protected settings.', 'all', true),
  ('admin', 'Admin', 'All business management. Cannot change ownership or become Super Admin.', 'all', true),
  ('store_manager', 'Store Manager', 'Runs assigned stores: billing, stock, store orders and store summaries.', 'assigned', true),
  ('cashier', 'Billing Executive / Cashier', 'Bills at an assigned counter. No costs, profits, price changes or exports.', 'assigned', true),
  ('inventory', 'Inventory Executive', 'Inward stock, counts, batches, expiry and approved transfers.', 'assigned', true),
  ('production', 'Production Executive', 'Production batches, raw materials, consumption, wastage and finished goods.', 'assigned', true),
  ('accountant', 'Accountant / Finance', 'Finance, expenses, reconciliation, tax reports and financial exports.', 'all', true),
  ('fulfilment', 'Packing and Fulfilment', 'Picking, packing, dispatch and returns.', 'all', true),
  ('marketing', 'Marketing Executive', 'Offers, product content and aggregate reports.', 'all', true),
  ('auditor', 'Read-only Auditor', 'Reads the modules granted to it. Changes nothing.', 'all', true)
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "role_permissions" ("role_key", "permission") VALUES
  ('super_admin', 'catalogue.view'),
  ('super_admin', 'catalogue.edit_content'),
  ('super_admin', 'catalogue.publish'),
  ('super_admin', 'catalogue.edit_prices'),
  ('super_admin', 'catalogue.view_private_prices'),
  ('super_admin', 'catalogue.export_prices'),
  ('super_admin', 'catalogue.import'),
  ('super_admin', 'costs.view'),
  ('super_admin', 'orders.view'),
  ('super_admin', 'orders.import'),
  ('super_admin', 'orders.cancel'),
  ('super_admin', 'fulfilment.dispatch'),
  ('super_admin', 'refunds.approve'),
  ('super_admin', 'customers.view'),
  ('super_admin', 'inventory.manage'),
  ('super_admin', 'stock.transfer'),
  ('super_admin', 'stock.transfer_approve'),
  ('super_admin', 'production.manage'),
  ('super_admin', 'production.recipes'),
  ('super_admin', 'production.approve'),
  ('super_admin', 'purchases.manage'),
  ('super_admin', 'wholesale.manage'),
  ('super_admin', 'pos.bill'),
  ('super_admin', 'pos.discount'),
  ('super_admin', 'pos.manage'),
  ('super_admin', 'delivery.manage'),
  ('super_admin', 'offers.manage'),
  ('super_admin', 'offers.approve'),
  ('super_admin', 'finance.manage'),
  ('super_admin', 'marketing.spend'),
  ('super_admin', 'profit.view'),
  ('super_admin', 'reports.full'),
  ('super_admin', 'reports.aggregate'),
  ('super_admin', 'website.manage'),
  ('super_admin', 'locations.view'),
  ('super_admin', 'locations.manage'),
  ('super_admin', 'staff.manage'),
  ('super_admin', 'roles.manage'),
  ('super_admin', 'audit.view'),
  ('super_admin', 'settings.manage'),
  ('super_admin', 'backup.view'),
  ('admin', 'catalogue.view'),
  ('admin', 'catalogue.edit_content'),
  ('admin', 'catalogue.publish'),
  ('admin', 'catalogue.edit_prices'),
  ('admin', 'catalogue.view_private_prices'),
  ('admin', 'catalogue.export_prices'),
  ('admin', 'catalogue.import'),
  ('admin', 'costs.view'),
  ('admin', 'orders.view'),
  ('admin', 'orders.import'),
  ('admin', 'orders.cancel'),
  ('admin', 'fulfilment.dispatch'),
  ('admin', 'refunds.approve'),
  ('admin', 'customers.view'),
  ('admin', 'inventory.manage'),
  ('admin', 'stock.transfer'),
  ('admin', 'stock.transfer_approve'),
  ('admin', 'production.manage'),
  ('admin', 'production.recipes'),
  ('admin', 'production.approve'),
  ('admin', 'purchases.manage'),
  ('admin', 'wholesale.manage'),
  ('admin', 'pos.bill'),
  ('admin', 'pos.discount'),
  ('admin', 'pos.manage'),
  ('admin', 'delivery.manage'),
  ('admin', 'offers.manage'),
  ('admin', 'offers.approve'),
  ('admin', 'finance.manage'),
  ('admin', 'marketing.spend'),
  ('admin', 'profit.view'),
  ('admin', 'reports.full'),
  ('admin', 'reports.aggregate'),
  ('admin', 'website.manage'),
  ('admin', 'locations.view'),
  ('admin', 'locations.manage'),
  ('admin', 'staff.manage'),
  ('admin', 'roles.manage'),
  ('admin', 'audit.view'),
  ('admin', 'settings.manage'),
  ('admin', 'backup.view'),
  ('store_manager', 'catalogue.view'),
  ('store_manager', 'orders.view'),
  ('store_manager', 'customers.view'),
  ('store_manager', 'inventory.manage'),
  ('store_manager', 'stock.transfer'),
  ('store_manager', 'pos.bill'),
  ('store_manager', 'pos.discount'),
  ('store_manager', 'pos.manage'),
  ('store_manager', 'reports.aggregate'),
  ('store_manager', 'locations.view'),
  ('cashier', 'catalogue.view'),
  ('cashier', 'pos.bill'),
  ('cashier', 'pos.discount'),
  ('inventory', 'catalogue.view'),
  ('inventory', 'inventory.manage'),
  ('inventory', 'stock.transfer'),
  ('inventory', 'locations.view'),
  ('production', 'catalogue.view'),
  ('production', 'production.manage'),
  ('production', 'locations.view'),
  ('accountant', 'catalogue.view'),
  ('accountant', 'catalogue.view_private_prices'),
  ('accountant', 'catalogue.export_prices'),
  ('accountant', 'catalogue.edit_prices'),
  ('accountant', 'catalogue.import'),
  ('accountant', 'costs.view'),
  ('accountant', 'profit.view'),
  ('accountant', 'orders.view'),
  ('accountant', 'orders.import'),
  ('accountant', 'customers.view'),
  ('accountant', 'finance.manage'),
  ('accountant', 'marketing.spend'),
  ('accountant', 'reports.full'),
  ('accountant', 'reports.aggregate'),
  ('accountant', 'purchases.manage'),
  ('accountant', 'wholesale.manage'),
  ('accountant', 'locations.view'),
  ('fulfilment', 'catalogue.view'),
  ('fulfilment', 'orders.view'),
  ('fulfilment', 'orders.import'),
  ('fulfilment', 'inventory.manage'),
  ('fulfilment', 'fulfilment.dispatch'),
  ('marketing', 'catalogue.view'),
  ('marketing', 'catalogue.edit_content'),
  ('marketing', 'offers.manage'),
  ('marketing', 'marketing.spend'),
  ('marketing', 'reports.aggregate'),
  ('marketing', 'website.manage'),
  ('auditor', 'catalogue.view'),
  ('auditor', 'orders.view'),
  ('auditor', 'reports.aggregate'),
  ('auditor', 'audit.view'),
  ('auditor', 'locations.view')
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- Existing staff keep their access: each legacy role maps to its new role.
UPDATE "staff_users" SET "role_key" = CASE "role"
  WHEN 'owner' THEN 'super_admin'
  WHEN 'finance' THEN 'accountant'
  WHEN 'fulfilment' THEN 'fulfilment'
  WHEN 'marketing' THEN 'marketing'
END WHERE "role_key" IS NULL;
