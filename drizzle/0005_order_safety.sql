ALTER TABLE "jobs" ADD COLUMN "locked_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "job_id" bigint;--> statement-breakpoint
ALTER TABLE "refunds" ADD COLUMN "submit_claimed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_job_id_unique" UNIQUE("job_id");