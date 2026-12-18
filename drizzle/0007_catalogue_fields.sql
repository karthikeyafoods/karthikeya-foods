CREATE TABLE "app_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "categories" (
	"code" text PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"name_te" text,
	"description" text,
	"parent_code" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "categories_slug_unique" UNIQUE("slug"),
	CONSTRAINT "category_code_format" CHECK ("categories"."code" ~ '^[a-z][a-z0-9_]{1,30}$'),
	CONSTRAINT "category_slug_format" CHECK ("categories"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
	CONSTRAINT "category_not_own_parent" CHECK ("categories"."parent_code" is null or "categories"."parent_code" <> "categories"."code")
);
--> statement-breakpoint
ALTER TABLE "products" ALTER COLUMN "category" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "price_revisions" ADD COLUMN "distributor_rate_paise" integer;--> statement-breakpoint
ALTER TABLE "price_revisions" ADD COLUMN "minimum_price_paise" integer;--> statement-breakpoint
ALTER TABLE "product_revisions" ADD COLUMN "name_te" text;--> statement-breakpoint
ALTER TABLE "product_revisions" ADD COLUMN "description_te" text;--> statement-breakpoint
ALTER TABLE "product_revisions" ADD COLUMN "ingredients_te" text;--> statement-breakpoint
ALTER TABLE "product_revisions" ADD COLUMN "veg_type" text;--> statement-breakpoint
ALTER TABLE "product_revisions" ADD COLUMN "nutrition" jsonb;--> statement-breakpoint
ALTER TABLE "product_revisions" ADD COLUMN "usage" text;--> statement-breakpoint
ALTER TABLE "product_revisions" ADD COLUMN "usage_te" text;--> statement-breakpoint
ALTER TABLE "product_revisions" ADD COLUMN "shelf_life_days" integer;--> statement-breakpoint
ALTER TABLE "product_revisions" ADD COLUMN "manufacturing" text;--> statement-breakpoint
ALTER TABLE "product_revisions" ADD COLUMN "images" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "product_revisions" ADD COLUMN "label_images" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "category_code" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "featured" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "bestseller" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "available_online" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "available_in_store" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "variants" ADD COLUMN "label" text;--> statement-breakpoint
ALTER TABLE "variants" ADD COLUMN "barcode" text;--> statement-breakpoint
ALTER TABLE "variants" ADD COLUMN "available_online" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "variants" ADD COLUMN "available_in_store" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "variants" ADD COLUMN "min_stock_alert" integer;--> statement-breakpoint
ALTER TABLE "app_settings" ADD CONSTRAINT "app_settings_updated_by_staff_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."staff_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_parent_code_categories_code_fk" FOREIGN KEY ("parent_code") REFERENCES "public"."categories"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_created_by_staff_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."staff_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_category_code_categories_code_fk" FOREIGN KEY ("category_code") REFERENCES "public"."categories"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "variants" ADD CONSTRAINT "variants_barcode_unique" UNIQUE("barcode");--> statement-breakpoint
ALTER TABLE "price_revisions" ADD CONSTRAINT "price_private_nonnegative" CHECK (coalesce("price_revisions"."distributor_rate_paise", 0) >= 0 and coalesce("price_revisions"."minimum_price_paise", 0) >= 0);--> statement-breakpoint
ALTER TABLE "variants" ADD CONSTRAINT "variant_barcode_format" CHECK ("variants"."barcode" is null or "variants"."barcode" ~ '^[0-9A-Za-z-]{4,32}$');--> statement-breakpoint
ALTER TABLE "variants" ADD CONSTRAINT "variant_min_stock_nonnegative" CHECK ("variants"."min_stock_alert" is null or "variants"."min_stock_alert" >= 0);--> statement-breakpoint
-- Categories that existed as fixed values, plus the owner's two new ones.
-- Masalas and Combo Packs have no customer text yet; the owner adds it.
INSERT INTO "categories" ("code", "slug", "name", "description", "sort_order") VALUES
  ('podi', 'podis', 'Podis', 'Andhra spice powders for hot rice, ghee, idli and dosa.', 10),
  ('pickle', 'pickles', 'Pickles', 'Andhra pachadi and uragaya, made in small batches.', 20),
  ('masala', 'masalas', 'Masalas', NULL, 30),
  ('combo', 'combo-packs', 'Combo Packs', NULL, 40)
ON CONFLICT ("code") DO NOTHING;--> statement-breakpoint
UPDATE "products" SET "category_code" = "category"::text WHERE "category_code" IS NULL AND "category" IS NOT NULL;--> statement-breakpoint
-- Default retailer margin: 25% of MRP (2500 basis points). The owner can change it.
INSERT INTO "app_settings" ("key", "value") VALUES ('retailer_margin_bp', '2500'::jsonb) ON CONFLICT ("key") DO NOTHING;
