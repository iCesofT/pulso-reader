CREATE TABLE "read_later_links" (
	"id" serial PRIMARY KEY NOT NULL,
	"url" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "read_later_links_url_unique" UNIQUE("url")
);
