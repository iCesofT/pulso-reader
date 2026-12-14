CREATE EXTENSION IF NOT EXISTS vector;--> statement-breakpoint
ALTER TABLE "articles" ADD COLUMN "embedding" vector(768);--> statement-breakpoint
ALTER TABLE "bookmarks" ADD COLUMN "embedding" vector(768);--> statement-breakpoint
CREATE INDEX "articles_embedding_idx" ON "articles" USING hnsw ("embedding" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX "bookmarks_embedding_idx" ON "bookmarks" USING hnsw ("embedding" vector_cosine_ops);