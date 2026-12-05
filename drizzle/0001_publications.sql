CREATE TYPE "public"."publication_target" AS ENUM('product', 'price');--> statement-breakpoint
CREATE TABLE "publications" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"target" "publication_target" NOT NULL,
	"entity_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"published_by" uuid NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	"rolled_back_at" timestamp with time zone,
	"rolled_back_by" uuid,
	"rollback_reason" text
);
--> statement-breakpoint
ALTER TABLE "publications" ADD CONSTRAINT "publications_published_by_staff_users_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."staff_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publications" ADD CONSTRAINT "publications_rolled_back_by_staff_users_id_fk" FOREIGN KEY ("rolled_back_by") REFERENCES "public"."staff_users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "publications_entity_idx" ON "publications" USING btree ("target","entity_id","id");