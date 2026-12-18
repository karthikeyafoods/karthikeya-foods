ALTER TABLE "finance_events" ADD COLUMN "category" text;--> statement-breakpoint
ALTER TABLE "finance_events" ADD COLUMN "location_id" uuid;--> statement-breakpoint
ALTER TABLE "finance_events" ADD CONSTRAINT "finance_events_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;