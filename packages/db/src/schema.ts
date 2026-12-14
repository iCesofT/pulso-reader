import { pgTable, serial, text, integer, boolean, timestamp, uniqueIndex, index, vector } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const categories = pgTable("categories", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const languages = pgTable("languages", {
  code: text("code").primaryKey(),
  name: text("name").notNull(),
  enabled: boolean("enabled").notNull().default(true),
});

export const feeds = pgTable("feeds", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  url: text("url").notNull(),
  categoryId: integer("category_id").references(() => categories.id, { onDelete: "set null" }),
  language: text("language").notNull().default("es").references(() => languages.code),
  active: boolean("active").notNull().default(true),
  lastFetchedAt: timestamp("last_fetched_at"),
  faviconUrl: text("favicon_url"),
  errorCount: integer("error_count").notNull().default(0),
  lastError: text("last_error"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const articles = pgTable("articles", {
  id: serial("id").primaryKey(),
  feedId: integer("feed_id").references(() => feeds.id, { onDelete: "set null" }),
  guid: text("guid").notNull(),
  link: text("link").notNull(),
  title: text("title").notNull(),
  author: text("author"),
  summaryHtml: text("summary_html"),
  publishedAt: timestamp("published_at"),
  fetchedAt: timestamp("fetched_at").notNull().defaultNow(),
  read: boolean("read").notNull().default(false),
  readAt: timestamp("read_at"),
  bookmarked: boolean("bookmarked").notNull().default(false),
  readLaterAt: timestamp("read_later_at"),
  categoryId: integer("category_id").references(() => categories.id, { onDelete: "set null" }),
  // null = not embedded yet (worker's embedPending fills it). 768 = embeddinggemma / nomic-embed-text*.
  embedding: vector("embedding", { dimensions: 768 }),
}, (table) => ({
  feedGuidIdx: uniqueIndex("articles_feed_guid_idx").on(table.feedId, table.guid),
  embeddingIdx: index("articles_embedding_idx").using("hnsw", table.embedding.op("vector_cosine_ops")),
}));

export const bookmarks = pgTable("bookmarks", {
  id: serial("id").primaryKey(),
  sourceArticleId: integer("source_article_id").references(() => articles.id, { onDelete: "set null" }),
  url: text("url").notNull(),
  title: text("title").notNull(),
  contentHtml: text("content_html"),
  contentText: text("content_text"),
  excerpt: text("excerpt"),
  siteName: text("site_name"),
  faviconUrl: text("favicon_url"),
  leadImageUrl: text("lead_image_url"),
  categoryId: integer("category_id").references(() => categories.id, { onDelete: "set null" }),
  tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
  scrapedAt: timestamp("scraped_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  embedding: vector("embedding", { dimensions: 768 }),
}, (table) => ({
  tagsIdx: index("bookmarks_tags_idx").using("gin", table.tags),
  embeddingIdx: index("bookmarks_embedding_idx").using("hnsw", table.embedding.op("vector_cosine_ops")),
}));

export const scrapeJobs = pgTable("scrape_jobs", {
  id: serial("id").primaryKey(),
  url: text("url").notNull(),
  articleId: integer("article_id").references(() => articles.id, { onDelete: "set null" }),
  categoryId: integer("category_id").references(() => categories.id, { onDelete: "set null" }),
  tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
  status: text("status", { enum: ["pending", "done", "failed"] }).notNull().default("pending"),
  error: text("error"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// Standalone URLs queued to read later (not feed articles, not scraped bookmarks).
export const readLaterLinks = pgTable("read_later_links", {
  id: serial("id").primaryKey(),
  url: text("url").notNull().unique(),
  title: text("title"),
  // True while `title` is only a URL-derived guess (the page blocked the web
  // app's plain fetch); the worker retries it with a real browser.
  titlePending: boolean("title_pending").notNull().default(false),
  titleAttempts: integer("title_attempts").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});
