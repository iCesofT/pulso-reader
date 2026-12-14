CREATE TABLE IF NOT EXISTS "languages" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
INSERT INTO "languages" ("code", "name", "enabled") VALUES
	('en', 'English', true),
	('es', 'Español', true)
ON CONFLICT ("code") DO NOTHING;
--> statement-breakpoint
ALTER TABLE "feeds" ADD COLUMN "language" text DEFAULT 'es' NOT NULL;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "feeds" ADD CONSTRAINT "feeds_language_languages_code_fk" FOREIGN KEY ("language") REFERENCES "public"."languages"("code") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
