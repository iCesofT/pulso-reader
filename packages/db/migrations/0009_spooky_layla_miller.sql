ALTER TABLE "read_later_links" ADD COLUMN "title_pending" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "read_later_links" ADD COLUMN "title_attempts" integer DEFAULT 0 NOT NULL;