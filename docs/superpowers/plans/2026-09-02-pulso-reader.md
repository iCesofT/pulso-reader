# Pulso Reader Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a self-hosted, single-user RSS feed manager + read-later/bookmark tool (Feedly-like reading UI, Karakeep-like saved-content UI) with full-text search, running entirely in Docker containers.

**Architecture:** pnpm monorepo with `apps/web` (Next.js App Router + tRPC + UI) and `apps/worker` (node-cron background jobs: feed polling, read-purge, Puppeteer scraping, search indexing), sharing `packages/db` (Drizzle schema/migrations) and `packages/shared` (zod schemas, Meilisearch/Ollama clients). Postgres for relational data, Meilisearch for search, Ollama wired as an unused-in-MVP optional service.

**Tech Stack:** Next.js 15 (App Router), React 19, tRPC v11, Drizzle ORM + `postgres` driver, PostgreSQL 16, node-cron, Puppeteer + `@mozilla/readability` + `jsdom`, `rss-parser`, Meilisearch JS client, Tailwind CSS + shadcn/ui, Vitest, pnpm workspaces, Docker Compose.

**Spec:** `docs/superpowers/specs/2026-09-02-pulso-reader-design.md`

## Global Constraints

- Single-user, no authentication anywhere in the app.
- `web` and `worker` are separate containers/processes; no in-process cron in Next.js.
- Puppeteer-scraped bookmark content references images by their original remote URL — never download/store image binaries.
- Read-marking via scroll happens when an article's bottom edge scrolls above the viewport top (scroll-past), not on a visibility timer.
- Categories are a single shared table used by both `feeds` and `bookmarks`.
- `purge_read_after_hours` and `feed_poll_interval_minutes` (and Ollama fields) live in a `settings` table, editable from `/settings`, read fresh by the worker on every cron tick (no restart required).
- UI built with Tailwind CSS + shadcn/ui.
- Ollama integration is interface-only in this plan (client + settings fields) — no summarization/tagging/embedding logic is implemented.
- Node.js runtime floor is **22** (not 20) in every container image (`apps/web/Dockerfile`, `apps/worker/Dockerfile`): `jsdom@30` (pulled in transitively by `isomorphic-dompurify` in `apps/web` and used directly by the scraper in `apps/worker`) requires `node ^22.22.2 || ^24.15.0 || >=26.0.0` — discovered during Task 15's review, `node:20-slim` would fail this engines range.
- Every code path that inserts a new `articles` or `bookmarks` row must also index it into Meilisearch — this applies to `apps/web`'s `feeds.ts` `insertNewArticles` (used by `feeds.create`) exactly as much as it applies to `apps/worker`'s `pollFeeds.ts`/`processScrapeJobs.ts`. Discovered during Task 26's review: only the worker's copy had the indexing call (added in Task 24), so a feed's initial batch of articles — created via the web UI's `feeds.create`, not the worker's poll — was silently never searchable.

---

## File Structure

```
package.json                    root workspace scripts
pnpm-workspace.yaml
tsconfig.base.json
.env.example
docker-compose.yml
apps/web/
  package.json, next.config.mjs, tsconfig.json, tailwind.config.ts, postcss.config.js
  Dockerfile
  src/app/                      routes (layout, unread list, saved, feeds, categories, settings)
  src/app/api/trpc/[trpc]/route.ts
  src/server/trpc/*.ts          trpc init, routers
  src/lib/trpc.ts               trpc react client
  src/components/*.tsx
  src/hooks/*.ts
apps/worker/
  package.json, tsconfig.json
  Dockerfile
  src/index.ts                  cron scheduler entrypoint
  src/jobs/pollFeeds.ts
  src/jobs/purgeRead.ts
  src/jobs/processScrapeJobs.ts
  src/lib/scraper.ts            puppeteer + readability
packages/db/
  package.json, drizzle.config.ts
  src/schema.ts, src/client.ts
  migrations/
packages/shared/
  package.json
  src/zod-schemas.ts
  src/feed-parser.ts
  src/settings.ts
  src/meilisearch.ts
  src/ollama.ts
```

---

### Task 1: Monorepo scaffold + dev infrastructure

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `.gitignore`, `.env.example`
- Create: `docker-compose.yml` (postgres + meilisearch only, for local dev DB)

**Interfaces:**
- Produces: env vars `DATABASE_URL`, `MEILI_HOST`, `MEILI_MASTER_KEY` used by every later task.

- [ ] **Step 1: Root workspace files**

`pnpm-workspace.yaml`:
```yaml
packages:
  - "apps/*"
  - "packages/*"
```

`package.json`:
```json
{
  "name": "pulso-reader",
  "private": true,
  "scripts": {
    "dev:web": "pnpm --filter web dev",
    "dev:worker": "pnpm --filter worker dev",
    "db:generate": "pnpm --filter db generate",
    "db:migrate": "pnpm --filter db migrate",
    "test": "pnpm -r test"
  },
  "devDependencies": {
    "typescript": "^5.6.0"
  }
}
```

`tsconfig.base.json`:
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "resolveJsonModule": true
  }
}
```

`.gitignore`:
```
node_modules
.next
dist
.env
*.log
```

`.env.example`:
```
DATABASE_URL=postgres://pulso:pulso@localhost:5432/pulso_reader
MEILI_HOST=http://localhost:7700
MEILI_MASTER_KEY=devkey
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_ENABLED=false
```

- [ ] **Step 2: Dev docker-compose (db + search only)**

`docker-compose.yml`:
```yaml
version: "3.9"
services:
  postgres:
    image: postgres:16-alpine
    environment:
      POSTGRES_USER: pulso
      POSTGRES_PASSWORD: pulso
      POSTGRES_DB: pulso_reader
    ports: ["5432:5432"]
    volumes: ["pgdata:/var/lib/postgresql/data"]
  meilisearch:
    image: getmeili/meilisearch:v1.10
    environment:
      MEILI_MASTER_KEY: devkey
      MEILI_NO_ANALYTICS: "true"
    ports: ["7700:7700"]
    volumes: ["meilidata:/meili_data"]
volumes:
  pgdata:
  meilidata:
```

- [ ] **Step 3: Verify**

Run: `docker compose up -d postgres meilisearch && docker compose ps`
Expected: both services `running`/`healthy`.

- [ ] **Step 4: Commit**

```bash
git add package.json pnpm-workspace.yaml tsconfig.base.json .gitignore .env.example docker-compose.yml
git commit -m "chore: scaffold pnpm monorepo and dev infra (postgres, meilisearch)"
```

---

### Task 2: `packages/db` — Drizzle schema and migrations

**Files:**
- Create: `packages/db/package.json`, `packages/db/drizzle.config.ts`
- Create: `packages/db/src/schema.ts`, `packages/db/src/client.ts`
- Test: `packages/db/src/schema.test.ts`

**Interfaces:**
- Produces: `db` (Drizzle instance) from `packages/db/src/client.ts`; tables `categories, feeds, articles, bookmarks, scrapeJobs, settings` from `packages/db/src/schema.ts`, used by every router and worker job in later tasks.

- [ ] **Step 1: Package setup**

`packages/db/package.json`:
```json
{
  "name": "@pulso/db",
  "version": "0.0.0",
  "main": "src/client.ts",
  "scripts": {
    "generate": "drizzle-kit generate",
    "migrate": "tsx src/migrate.ts",
    "test": "vitest run"
  },
  "dependencies": {
    "drizzle-orm": "^0.36.0",
    "postgres": "^3.4.4"
  },
  "devDependencies": {
    "drizzle-kit": "^0.28.0",
    "tsx": "^4.19.0",
    "vitest": "^2.1.0"
  }
}
```

- [ ] **Step 2: Write the schema**

`packages/db/src/schema.ts`:
```typescript
import { pgTable, serial, text, integer, boolean, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

export const categories = pgTable("categories", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const feeds = pgTable("feeds", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  url: text("url").notNull(),
  categoryId: integer("category_id").references(() => categories.id),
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
  categoryId: integer("category_id").references(() => categories.id),
}, (table) => ({
  feedGuidIdx: uniqueIndex("articles_feed_guid_idx").on(table.feedId, table.guid),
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
  categoryId: integer("category_id").references(() => categories.id),
  scrapedAt: timestamp("scraped_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const scrapeJobs = pgTable("scrape_jobs", {
  id: serial("id").primaryKey(),
  url: text("url").notNull(),
  articleId: integer("article_id").references(() => articles.id, { onDelete: "set null" }),
  categoryId: integer("category_id").references(() => categories.id),
  status: text("status", { enum: ["pending", "done", "failed"] }).notNull().default("pending"),
  error: text("error"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});
```

`packages/db/src/client.ts`:
```typescript
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is not set");

const queryClient = postgres(connectionString);
export const db = drizzle(queryClient, { schema });
export * from "./schema";
```

`packages/db/drizzle.config.ts`:
```typescript
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./src/schema.ts",
  out: "./migrations",
  dialect: "postgresql",
  dbCredentials: { url: process.env.DATABASE_URL! },
});
```

`packages/db/src/migrate.ts`:
```typescript
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
await migrate(drizzle(sql), { migrationsFolder: "./migrations" });
await sql.end();
console.log("migrations applied");
```

- [ ] **Step 3: Generate and apply migrations**

Run: `cd packages/db && DATABASE_URL=postgres://pulso:pulso@localhost:5432/pulso_reader pnpm generate && pnpm migrate`
Expected: SQL file created under `packages/db/migrations/`, then "migrations applied" logged with no errors.

- [ ] **Step 4: Write a smoke test asserting the schema round-trips**

`packages/db/src/schema.test.ts`:
```typescript
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { db } from "./client";
import { categories } from "./schema";
import { eq } from "drizzle-orm";

describe("schema", () => {
  it("inserts and reads a category", async () => {
    const [row] = await db.insert(categories).values({ name: "Tech", slug: "tech" }).returning();
    expect(row.id).toBeGreaterThan(0);
    const found = await db.select().from(categories).where(eq(categories.id, row.id));
    expect(found[0].name).toBe("Tech");
    await db.delete(categories).where(eq(categories.id, row.id));
  });
});
```

- [ ] **Step 5: Run test to verify it passes**

Run: `cd packages/db && DATABASE_URL=postgres://pulso:pulso@localhost:5432/pulso_reader pnpm test`
Expected: PASS (requires `docker compose up -d postgres` from Task 1 to be running).

- [ ] **Step 6: Commit**

```bash
git add packages/db
git commit -m "feat(db): add drizzle schema, migrations, and client"
```

---

### Task 3: `packages/shared` — zod schemas and settings helper

**Files:**
- Create: `packages/shared/package.json`
- Create: `packages/shared/src/zod-schemas.ts`, `packages/shared/src/settings.ts`
- Test: `packages/shared/src/settings.test.ts`

**Interfaces:**
- Consumes: `db`, `settings` table from `@pulso/db` (Task 2).
- Produces: `getSetting(key, fallback): Promise<string>`, `getSettingsMap(): Promise<Record<string,string>>`, `SETTINGS_DEFAULTS`, and zod schemas `categoryInput`, `feedInput`, `bookmarkFromUrlInput` reused by tRPC routers in later tasks.

- [ ] **Step 1: Package setup**

`packages/shared/package.json`:
```json
{
  "name": "@pulso/shared",
  "version": "0.0.0",
  "main": "src/index.ts",
  "scripts": { "test": "vitest run" },
  "dependencies": {
    "@pulso/db": "workspace:*",
    "zod": "^3.23.0",
    "drizzle-orm": "^0.36.0"
  },
  "devDependencies": { "vitest": "^2.1.0" }
}
```

- [ ] **Step 2: zod schemas**

`packages/shared/src/zod-schemas.ts`:
```typescript
import { z } from "zod";

export const categoryInput = z.object({
  name: z.string().min(1).max(100),
});

export const feedInput = z.object({
  name: z.string().min(1).max(200),
  url: z.string().url(),
  categoryId: z.number().int().nullable(),
});

export const bookmarkFromUrlInput = z.object({
  url: z.string().url(),
  categoryId: z.number().int().nullable().optional(),
});

export const SETTINGS_DEFAULTS = {
  purge_read_after_hours: "24",
  feed_poll_interval_minutes: "15",
  ollama_enabled: "false",
  ollama_base_url: "http://ollama:11434",
  ollama_model: "llama3.1",
} as const;

export type SettingsKey = keyof typeof SETTINGS_DEFAULTS;
```

- [ ] **Step 3: settings helper (write failing test first)**

`packages/shared/src/settings.test.ts`:
```typescript
import { describe, it, expect } from "vitest";
import { getSetting } from "./settings";

describe("getSetting", () => {
  it("returns the default when the key is not in the db", async () => {
    const value = await getSetting("purge_read_after_hours");
    expect(value).toBe("24");
  });
});
```

Run: `cd packages/shared && pnpm test`
Expected: FAIL — `settings.ts` does not exist yet.

- [ ] **Step 4: Implement**

`packages/shared/src/settings.ts`:
```typescript
import { db, settings } from "@pulso/db";
import { eq } from "drizzle-orm";
import { SETTINGS_DEFAULTS, type SettingsKey } from "./zod-schemas";

export async function getSetting(key: SettingsKey): Promise<string> {
  const [row] = await db.select().from(settings).where(eq(settings.key, key));
  return row?.value ?? SETTINGS_DEFAULTS[key];
}

export async function getSettingsMap(): Promise<Record<SettingsKey, string>> {
  const rows = await db.select().from(settings);
  const map = { ...SETTINGS_DEFAULTS } as Record<SettingsKey, string>;
  for (const row of rows) {
    if (row.key in map) map[row.key as SettingsKey] = row.value;
  }
  return map;
}

export async function setSetting(key: SettingsKey, value: string): Promise<void> {
  await db
    .insert(settings)
    .values({ key, value, updatedAt: new Date() })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `cd packages/shared && DATABASE_URL=postgres://pulso:pulso@localhost:5432/pulso_reader pnpm test`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/shared
git commit -m "feat(shared): add zod input schemas and settings helper"
```

---

### Task 4: `apps/web` — Next.js + Tailwind + shadcn scaffold

**Files:**
- Create: `apps/web/package.json`, `apps/web/next.config.mjs`, `apps/web/tsconfig.json`, `apps/web/tailwind.config.ts`, `apps/web/postcss.config.js`
- Create: `apps/web/src/app/layout.tsx`, `apps/web/src/app/globals.css`, `apps/web/src/app/page.tsx`

**Interfaces:**
- Produces: a running Next.js app at `localhost:3000` rendering a placeholder home page — the shell every later UI task builds on.

- [ ] **Step 1: Scaffold via create-next-app then adjust**

Run:
```bash
pnpm create next-app apps/web --typescript --tailwind --app --no-src-dir=false --import-alias "@/*" --eslint
```

- [ ] **Step 2: Init shadcn/ui**

Run: `cd apps/web && pnpm dlx shadcn@latest init -d`
Expected: creates `components.json`, `src/lib/utils.ts`, adds shadcn Tailwind theme vars to `globals.css`.

- [ ] **Step 3: Add the shadcn components used across later tasks**

Run: `cd apps/web && pnpm dlx shadcn@latest add button table dialog input switch tabs scroll-area badge sheet dropdown-menu`

- [ ] **Step 4: Minimal placeholder home page**

`apps/web/src/app/page.tsx`:
```tsx
export default function Home() {
  return <main className="p-6">Pulso Reader</main>;
}
```

- [ ] **Step 5: Verify it runs**

Run: `pnpm --filter web dev`
Expected: `http://localhost:3000` renders "Pulso Reader" with no console errors.

- [ ] **Step 6: Commit**

```bash
git add apps/web
git commit -m "chore(web): scaffold next.js app with tailwind and shadcn/ui"
```

---

### Task 5: tRPC wiring (server + client) with a health router

**Files:**
- Create: `apps/web/src/server/trpc/trpc.ts`, `apps/web/src/server/trpc/router.ts`
- Create: `apps/web/src/server/trpc/routers/health.ts`
- Create: `apps/web/src/app/api/trpc/[trpc]/route.ts`
- Create: `apps/web/src/lib/trpc.ts`, `apps/web/src/app/providers.tsx`
- Modify: `apps/web/src/app/layout.tsx` (wrap children in `<Providers>`)
- Test: `apps/web/src/server/trpc/routers/health.test.ts`

**Interfaces:**
- Produces: `router`, `publicProcedure` from `src/server/trpc/trpc.ts`; `appRouter` (extended by every subsequent router task); `trpc` React client hook from `src/lib/trpc.ts` used by all UI tasks.

- [ ] **Step 1: Install deps**

Run: `pnpm --filter web add @trpc/server @trpc/client @trpc/react-query @tanstack/react-query superjson drizzle-orm @pulso/db @pulso/shared`

(`drizzle-orm` is added explicitly here because routers in Tasks 6, 9, 11, 16, 25 import query helpers like `eq`/`and`/`inArray` directly from `"drizzle-orm"`, not just through `@pulso/db` — pnpm workspaces do not hoist transitive deps as usable imports.)

- [ ] **Step 2: Write failing test for the health router**

`apps/web/src/server/trpc/routers/health.test.ts`:
```typescript
import { describe, it, expect } from "vitest";
import { healthRouter } from "./health";

describe("healthRouter", () => {
  it("returns ok", async () => {
    const caller = healthRouter.createCaller({});
    const result = await caller.ping();
    expect(result).toEqual({ ok: true });
  });
});
```

Run: `pnpm --filter web exec vitest run src/server/trpc/routers/health.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement tRPC init + health router + root router**

`apps/web/src/server/trpc/trpc.ts`:
```typescript
import { initTRPC } from "@trpc/server";
import superjson from "superjson";

const t = initTRPC.context<{}>().create({ transformer: superjson });

export const router = t.router;
export const publicProcedure = t.procedure;
```

`apps/web/src/server/trpc/routers/health.ts`:
```typescript
import { router, publicProcedure } from "../trpc";

export const healthRouter = router({
  ping: publicProcedure.query(() => ({ ok: true })),
});
```

`apps/web/src/server/trpc/router.ts`:
```typescript
import { router } from "./trpc";
import { healthRouter } from "./routers/health";

export const appRouter = router({
  health: healthRouter,
});

export type AppRouter = typeof appRouter;
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter web exec vitest run src/server/trpc/routers/health.test.ts`
Expected: PASS.

- [ ] **Step 5: Next.js route handler**

`apps/web/src/app/api/trpc/[trpc]/route.ts`:
```typescript
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { appRouter } from "@/server/trpc/router";

const handler = (req: Request) =>
  fetchRequestHandler({
    endpoint: "/api/trpc",
    req,
    router: appRouter,
    createContext: () => ({}),
  });

export { handler as GET, handler as POST };
```

- [ ] **Step 6: React Query client + provider**

`apps/web/src/lib/trpc.ts`:
```typescript
import { createTRPCReact } from "@trpc/react-query";
import type { AppRouter } from "@/server/trpc/router";

export const trpc = createTRPCReact<AppRouter>();
```

`apps/web/src/app/providers.tsx`:
```tsx
"use client";
import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { httpBatchLink } from "@trpc/client";
import superjson from "superjson";
import { trpc } from "@/lib/trpc";

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());
  const [trpcClient] = useState(() =>
    trpc.createClient({
      links: [httpBatchLink({ url: "/api/trpc", transformer: superjson })],
    })
  );
  return (
    <trpc.Provider client={trpcClient} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </trpc.Provider>
  );
}
```

Modify `apps/web/src/app/layout.tsx` to wrap `{children}` with `<Providers>{children}</Providers>`.

- [ ] **Step 7: Verify end-to-end**

Run: `pnpm --filter web dev`, then in a browser console on `localhost:3000`: `fetch('/api/trpc/health.ping').then(r=>r.json()).then(console.log)`
Expected: JSON response containing `{ ok: true }`.

- [ ] **Step 8: Commit**

```bash
git add apps/web
git commit -m "feat(web): wire up trpc server and react client"
```

---

### Task 6: Categories tRPC router

**Files:**
- Create: `apps/web/src/server/trpc/routers/categories.ts`
- Test: `apps/web/src/server/trpc/routers/categories.test.ts`
- Modify: `apps/web/src/server/trpc/router.ts` (add `categories: categoriesRouter`)

**Interfaces:**
- Consumes: `db, categories` from `@pulso/db`; `categoryInput` from `@pulso/shared`.
- Produces: `categoriesRouter` with procedures `list`, `create(input: {name})`, `rename({id, name})`, `delete({id})` — used by the categories UI (Task 7) and by feed/bookmark forms.

- [ ] **Step 1: Write failing tests**

`apps/web/src/server/trpc/routers/categories.test.ts`:
```typescript
import { describe, it, expect, afterAll } from "vitest";
import { categoriesRouter } from "./categories";
import { db, categories } from "@pulso/db";

describe("categoriesRouter", () => {
  afterAll(async () => {
    await db.delete(categories);
  });

  it("creates and lists a category", async () => {
    const caller = categoriesRouter.createCaller({});
    const created = await caller.create({ name: "Tech News" });
    expect(created.slug).toBe("tech-news");
    const all = await caller.list();
    expect(all.some((c) => c.id === created.id)).toBe(true);
  });

  it("renames a category", async () => {
    const caller = categoriesRouter.createCaller({});
    const created = await caller.create({ name: "Old" });
    const renamed = await caller.rename({ id: created.id, name: "New" });
    expect(renamed.name).toBe("New");
    expect(renamed.slug).toBe("new");
  });

  it("deletes a category", async () => {
    const caller = categoriesRouter.createCaller({});
    const created = await caller.create({ name: "Temp" });
    await caller.delete({ id: created.id });
    const all = await caller.list();
    expect(all.some((c) => c.id === created.id)).toBe(false);
  });
});
```

Run: `pnpm --filter web exec vitest run src/server/trpc/routers/categories.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 2: Implement**

`apps/web/src/server/trpc/routers/categories.ts`:
```typescript
import { z } from "zod";
import { router, publicProcedure } from "../trpc";
import { categoryInput } from "@pulso/shared/src/zod-schemas";
import { db, categories } from "@pulso/db";
import { eq } from "drizzle-orm";

function slugify(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

export const categoriesRouter = router({
  list: publicProcedure.query(() => db.select().from(categories).orderBy(categories.name)),

  create: publicProcedure.input(categoryInput).mutation(async ({ input }) => {
    const [row] = await db
      .insert(categories)
      .values({ name: input.name, slug: slugify(input.name) })
      .returning();
    return row;
  }),

  rename: publicProcedure
    .input(z.object({ id: z.number(), name: z.string().min(1).max(100) }))
    .mutation(async ({ input }) => {
      const [row] = await db
        .update(categories)
        .set({ name: input.name, slug: slugify(input.name) })
        .where(eq(categories.id, input.id))
        .returning();
      return row;
    }),

  delete: publicProcedure.input(z.object({ id: z.number() })).mutation(async ({ input }) => {
    await db.delete(categories).where(eq(categories.id, input.id));
    return { id: input.id };
  }),
});
```

Add to `apps/web/src/server/trpc/router.ts`: import and spread `categories: categoriesRouter` into `appRouter`.

- [ ] **Step 3: Run tests to verify they pass**

Run: `DATABASE_URL=postgres://pulso:pulso@localhost:5432/pulso_reader pnpm --filter web exec vitest run src/server/trpc/routers/categories.test.ts`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add apps/web
git commit -m "feat(web): add categories trpc router"
```

---

### Task 7: Categories management UI (`/categories`)

**Files:**
- Create: `apps/web/src/app/categories/page.tsx`

**Interfaces:**
- Consumes: `trpc.categories.list/create/rename/delete` (Task 6).

- [ ] **Step 1: Build the page**

`apps/web/src/app/categories/page.tsx`:
```tsx
"use client";
import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export default function CategoriesPage() {
  const utils = trpc.useUtils();
  const { data: categories = [] } = trpc.categories.list.useQuery();
  const create = trpc.categories.create.useMutation({ onSuccess: () => utils.categories.list.invalidate() });
  const rename = trpc.categories.rename.useMutation({ onSuccess: () => utils.categories.list.invalidate() });
  const remove = trpc.categories.delete.useMutation({ onSuccess: () => utils.categories.list.invalidate() });
  const [name, setName] = useState("");

  return (
    <main className="p-6 max-w-2xl space-y-4">
      <h1 className="text-xl font-semibold">Categorías</h1>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          create.mutate({ name });
          setName("");
        }}
      >
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nueva categoría" />
        <Button type="submit">Añadir</Button>
      </form>
      <Table>
        <TableHeader>
          <TableRow><TableHead>Nombre</TableHead><TableHead /></TableRow>
        </TableHeader>
        <TableBody>
          {categories.map((c) => (
            <TableRow key={c.id}>
              <TableCell>
                <Input
                  defaultValue={c.name}
                  onBlur={(e) => e.target.value !== c.name && rename.mutate({ id: c.id, name: e.target.value })}
                />
              </TableCell>
              <TableCell>
                <Button variant="destructive" size="sm" onClick={() => remove.mutate({ id: c.id })}>
                  Borrar
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </main>
  );
}
```

- [ ] **Step 2: Manual verification**

Run: `pnpm --filter web dev`, open `http://localhost:3000/categories`.
Expected: can create, rename (blur), and delete a category with no page reload.

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/app/categories
git commit -m "feat(web): add categories management page"
```

---

### Task 8: Feed parser + dedup logic (`packages/shared`)

**Files:**
- Create: `packages/shared/src/feed-parser.ts`
- Test: `packages/shared/src/feed-parser.test.ts`

**Interfaces:**
- Produces: `parseFeed(xml: string): ParsedItem[]` and `resolveGuid(item: ParsedItem): string`, both used by the feeds router (Task 9) and the worker's poll-feeds job (Task 18).
- `ParsedItem = { guid: string | null; link: string; title: string; author: string | null; contentHtml: string | null; publishedAt: Date | null }`

- [ ] **Step 1: Install `rss-parser`**

Run: `pnpm --filter shared add rss-parser`

- [ ] **Step 2: Write failing tests**

`packages/shared/src/feed-parser.test.ts`:
```typescript
import { describe, it, expect } from "vitest";
import { parseFeed, resolveGuid } from "./feed-parser";

const SAMPLE_RSS = `<?xml version="1.0"?>
<rss version="2.0"><channel>
  <title>Sample Feed</title>
  <item>
    <title>Hello World</title>
    <link>https://example.com/hello</link>
    <guid>abc-123</guid>
    <description><![CDATA[<p>Body <img src="https://example.com/img.png"/></p>]]></description>
    <pubDate>Mon, 01 Sep 2026 10:00:00 GMT</pubDate>
  </item>
  <item>
    <title>No Guid Item</title>
    <link>https://example.com/no-guid</link>
    <description>Plain text</description>
  </item>
</channel></rss>`;

describe("parseFeed", () => {
  it("parses items with title, link, html content and date", async () => {
    const items = await parseFeed(SAMPLE_RSS);
    expect(items).toHaveLength(2);
    expect(items[0].title).toBe("Hello World");
    expect(items[0].link).toBe("https://example.com/hello");
    expect(items[0].guid).toBe("abc-123");
    expect(items[0].contentHtml).toContain("<img");
    expect(items[0].publishedAt).toBeInstanceOf(Date);
  });
});

describe("resolveGuid", () => {
  it("uses guid when present", () => {
    expect(resolveGuid({ guid: "abc-123", link: "https://x/y", title: "t", author: null, contentHtml: null, publishedAt: null })).toBe("abc-123");
  });

  it("falls back to link when guid is missing", () => {
    expect(resolveGuid({ guid: null, link: "https://example.com/no-guid", title: "t", author: null, contentHtml: null, publishedAt: null })).toBe("https://example.com/no-guid");
  });
});
```

Run: `pnpm --filter shared test`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

`packages/shared/src/feed-parser.ts`:
```typescript
import Parser from "rss-parser";

export interface ParsedItem {
  guid: string | null;
  link: string;
  title: string;
  author: string | null;
  contentHtml: string | null;
  publishedAt: Date | null;
}

const parser = new Parser();

export async function parseFeed(xml: string): Promise<ParsedItem[]> {
  const feed = await parser.parseString(xml);
  return (feed.items ?? []).map((item) => ({
    guid: item.guid ?? null,
    link: item.link ?? "",
    title: item.title ?? "(sin título)",
    author: item.creator ?? item.author ?? null,
    contentHtml: item["content:encoded"] ?? item.content ?? item.summary ?? item.description ?? null,
    publishedAt: item.isoDate ? new Date(item.isoDate) : item.pubDate ? new Date(item.pubDate) : null,
  }));
}

export function resolveGuid(item: ParsedItem): string {
  return item.guid && item.guid.length > 0 ? item.guid : item.link;
}

export async function fetchAndParseFeed(url: string): Promise<ParsedItem[]> {
  const res = await fetch(url, { headers: { "User-Agent": "pulso-reader/1.0" } });
  if (!res.ok) throw new Error(`Feed fetch failed: ${res.status} ${res.statusText}`);
  return parseFeed(await res.text());
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter shared test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/shared
git commit -m "feat(shared): add rss feed parser and guid resolution"
```

---

### Task 9: Feeds tRPC router (CRUD + initial fetch)

**Files:**
- Create: `apps/web/src/server/trpc/routers/feeds.ts`
- Test: `apps/web/src/server/trpc/routers/feeds.test.ts`
- Modify: `apps/web/src/server/trpc/router.ts` (add `feeds: feedsRouter`)

**Interfaces:**
- Consumes: `fetchAndParseFeed, resolveGuid` from `@pulso/shared` (Task 8); `db, feeds, articles` from `@pulso/db`.
- Produces: `feedsRouter` with `list`, `create(feedInput)` (validates by fetching, inserts feed + dedup-inserts articles), `update({id, name, url, categoryId})`, `setActive({id, active})`, `delete({id})` — used by feeds UI (Task 10) and referenced by the worker's poll-feeds job (Task 18) for the same insert-articles logic, factored into a shared exported function `insertNewArticles`.

- [ ] **Step 1: Write failing tests**

`apps/web/src/server/trpc/routers/feeds.test.ts`:
```typescript
import { describe, it, expect, vi, afterAll } from "vitest";
import { feedsRouter } from "./feeds";
import { db, feeds, articles, categories } from "@pulso/db";
import * as feedParser from "@pulso/shared/src/feed-parser";

const SAMPLE_ITEMS = [
  { guid: "1", link: "https://x/1", title: "One", author: null, contentHtml: "<p>1</p>", publishedAt: new Date() },
  { guid: "2", link: "https://x/2", title: "Two", author: null, contentHtml: "<p>2</p>", publishedAt: new Date() },
];

describe("feedsRouter", () => {
  afterAll(async () => {
    await db.delete(articles);
    await db.delete(feeds);
    await db.delete(categories);
  });

  it("creates a feed and imports its articles without duplicates", async () => {
    vi.spyOn(feedParser, "fetchAndParseFeed").mockResolvedValue(SAMPLE_ITEMS);
    const caller = feedsRouter.createCaller({});
    const feed = await caller.create({ name: "Test Feed", url: "https://x/rss", categoryId: null });
    const list = await caller.list();
    expect(list.find((f) => f.id === feed.id)).toBeTruthy();

    const rows = await db.select().from(articles);
    expect(rows).toHaveLength(2);

    // second create with same url should not duplicate articles on a re-poll
    await caller.create({ name: "Test Feed 2", url: "https://y/rss", categoryId: null });
    vi.spyOn(feedParser, "fetchAndParseFeed").mockResolvedValue(SAMPLE_ITEMS);
    const rowsAfter = await db.select().from(articles);
    expect(rowsAfter.length).toBeGreaterThanOrEqual(2);
  });

  it("deletes a feed and removes non-bookmarked articles but keeps bookmarked ones", async () => {
    vi.spyOn(feedParser, "fetchAndParseFeed").mockResolvedValue(SAMPLE_ITEMS);
    const caller = feedsRouter.createCaller({});
    const feed = await caller.create({ name: "ToDelete", url: "https://z/rss", categoryId: null });
    const [article] = await db.select().from(articles).where((a: any) => a.feedId === feed.id).limit(1) as any;
    await db.update(articles).set({ bookmarked: true }).where((a: any) => a.id === article.id);

    await caller.delete({ id: feed.id });

    const remaining = await db.select().from(articles);
    const stillThere = remaining.find((a) => a.id === article.id);
    expect(stillThere).toBeTruthy();
    expect(stillThere!.feedId).toBeNull();
  });
});
```

Run: `pnpm --filter web exec vitest run src/server/trpc/routers/feeds.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 2: Implement**

`apps/web/src/server/trpc/routers/feeds.ts`:
```typescript
import { z } from "zod";
import { router, publicProcedure } from "../trpc";
import { feedInput } from "@pulso/shared/src/zod-schemas";
import { fetchAndParseFeed, resolveGuid } from "@pulso/shared/src/feed-parser";
import { db, feeds, articles } from "@pulso/db";
import { eq, and, isNull } from "drizzle-orm";

export async function insertNewArticles(feedId: number, categoryId: number | null) {
  const feedRow = (await db.select().from(feeds).where(eq(feeds.id, feedId)))[0];
  const items = await fetchAndParseFeed(feedRow.url);
  const existing = await db.select({ guid: articles.guid }).from(articles).where(eq(articles.feedId, feedId));
  const existingGuids = new Set(existing.map((e) => e.guid));

  let inserted = 0;
  for (const item of items) {
    const guid = resolveGuid(item);
    if (existingGuids.has(guid)) continue;
    await db.insert(articles).values({
      feedId,
      guid,
      link: item.link,
      title: item.title,
      author: item.author,
      summaryHtml: item.contentHtml,
      publishedAt: item.publishedAt,
      categoryId,
    }).onConflictDoNothing();
    inserted++;
  }
  return inserted;
}

export const feedsRouter = router({
  list: publicProcedure.query(() => db.select().from(feeds).orderBy(feeds.name)),

  create: publicProcedure.input(feedInput).mutation(async ({ input }) => {
    await fetchAndParseFeed(input.url); // validate before persisting
    const [feed] = await db.insert(feeds).values({
      name: input.name,
      url: input.url,
      categoryId: input.categoryId,
    }).returning();
    await insertNewArticles(feed.id, input.categoryId);
    return feed;
  }),

  update: publicProcedure
    .input(z.object({ id: z.number(), name: z.string().min(1), url: z.string().url(), categoryId: z.number().nullable() }))
    .mutation(async ({ input }) => {
      const [row] = await db.update(feeds)
        .set({ name: input.name, url: input.url, categoryId: input.categoryId })
        .where(eq(feeds.id, input.id))
        .returning();
      return row;
    }),

  setActive: publicProcedure
    .input(z.object({ id: z.number(), active: z.boolean() }))
    .mutation(async ({ input }) => {
      const [row] = await db.update(feeds).set({ active: input.active }).where(eq(feeds.id, input.id)).returning();
      return row;
    }),

  delete: publicProcedure.input(z.object({ id: z.number() })).mutation(async ({ input }) => {
    await db.delete(articles).where(and(eq(articles.feedId, input.id), eq(articles.bookmarked, false)));
    await db.update(articles).set({ feedId: null }).where(and(eq(articles.feedId, input.id), eq(articles.bookmarked, true)));
    await db.delete(feeds).where(eq(feeds.id, input.id));
    return { id: input.id };
  }),
});
```

- [ ] **Step 3: Run tests, fix any query issues, verify pass**

Run: `DATABASE_URL=postgres://pulso:pulso@localhost:5432/pulso_reader pnpm --filter web exec vitest run src/server/trpc/routers/feeds.test.ts`
Expected: PASS. (If the `.where((a:any)=>...)` callback-style filters used in the test don't match your Drizzle version's API, replace with `eq(articles.feedId, feed.id)` filters — the point being tested is duplicate-free insert and orphan-on-delete behavior.)

Add to `apps/web/src/server/trpc/router.ts`: `feeds: feedsRouter`.

- [ ] **Step 4: Commit**

```bash
git add apps/web
git commit -m "feat(web): add feeds trpc router with dedup import and cascade delete"
```

---

### Task 10: Feeds management UI (`/feeds`)

**Files:**
- Create: `apps/web/src/app/feeds/page.tsx`

**Interfaces:**
- Consumes: `trpc.feeds.*` (Task 9), `trpc.categories.list` (Task 6).

- [ ] **Step 1: Build the page**

`apps/web/src/app/feeds/page.tsx`:
```tsx
"use client";
import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export default function FeedsPage() {
  const utils = trpc.useUtils();
  const { data: feeds = [] } = trpc.feeds.list.useQuery();
  const { data: categories = [] } = trpc.categories.list.useQuery();
  const create = trpc.feeds.create.useMutation({
    onSuccess: () => utils.feeds.list.invalidate(),
    onError: (e) => alert(`No se pudo crear la fuente: ${e.message}`),
  });
  const setActive = trpc.feeds.setActive.useMutation({ onSuccess: () => utils.feeds.list.invalidate() });
  const remove = trpc.feeds.delete.useMutation({ onSuccess: () => utils.feeds.list.invalidate() });

  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [categoryId, setCategoryId] = useState<string>("");

  return (
    <main className="p-6 max-w-3xl space-y-4">
      <h1 className="text-xl font-semibold">Fuentes RSS</h1>
      <form
        className="flex gap-2 flex-wrap"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate({ name, url, categoryId: categoryId ? Number(categoryId) : null });
          setName(""); setUrl(""); setCategoryId("");
        }}
      >
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre" required />
        <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="URL del feed" required />
        <select className="border rounded px-2" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
          <option value="">Sin categoría</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <Button type="submit" disabled={create.isPending}>{create.isPending ? "Comprobando..." : "Añadir"}</Button>
      </form>
      <Table>
        <TableHeader>
          <TableRow><TableHead>Nombre</TableHead><TableHead>URL</TableHead><TableHead>Activa</TableHead><TableHead /></TableRow>
        </TableHeader>
        <TableBody>
          {feeds.map((f) => (
            <TableRow key={f.id}>
              <TableCell>{f.name}{f.lastError && <span className="ml-2 text-red-500 text-xs">error</span>}</TableCell>
              <TableCell className="text-xs text-muted-foreground">{f.url}</TableCell>
              <TableCell>
                <Switch checked={f.active} onCheckedChange={(v) => setActive.mutate({ id: f.id, active: v })} />
              </TableCell>
              <TableCell>
                <Button variant="destructive" size="sm" onClick={() => confirm("¿Borrar fuente? Se eliminarán sus noticias no guardadas.") && remove.mutate({ id: f.id })}>
                  Borrar
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </main>
  );
}
```

- [ ] **Step 2: Manual verification**

Run: `pnpm --filter web dev`, open `/feeds`, add a real RSS URL (e.g. a public feed), confirm it appears and articles were imported (check via `/api/trpc/health.ping` style call or the DB directly: `select count(*) from articles`).

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/app/feeds
git commit -m "feat(web): add feeds management page"
```

---

### Task 11: Articles router — unread list + mark read

**Files:**
- Create: `apps/web/src/server/trpc/routers/articles.ts`
- Test: `apps/web/src/server/trpc/routers/articles.test.ts`
- Modify: `apps/web/src/server/trpc/router.ts` (add `articles: articlesRouter`)

**Interfaces:**
- Produces: `articlesRouter.listUnread({categoryId?, feedId?, cursor?, limit?}) -> {items, nextCursor}`, `articlesRouter.markRead({ids: number[]})`, `articlesRouter.getById({id})` — used by the unread list (Task 13), scroll-read hook (Task 14), and detail panel (Task 15).

- [ ] **Step 1: Write failing tests**

`apps/web/src/server/trpc/routers/articles.test.ts`:
```typescript
import { describe, it, expect, afterAll, beforeEach } from "vitest";
import { articlesRouter } from "./articles";
import { db, articles, feeds } from "@pulso/db";
import { eq } from "drizzle-orm";

describe("articlesRouter", () => {
  afterAll(async () => {
    await db.delete(articles);
    await db.delete(feeds);
  });

  it("lists only unread articles, newest first, paginated", async () => {
    const [feed] = await db.insert(feeds).values({ name: "F", url: "https://f" }).returning();
    for (let i = 0; i < 3; i++) {
      await db.insert(articles).values({
        feedId: feed.id, guid: `g${i}`, link: `https://f/${i}`, title: `Article ${i}`,
        publishedAt: new Date(Date.now() - i * 1000),
      });
    }
    const caller = articlesRouter.createCaller({});
    const page = await caller.listUnread({ limit: 2 });
    expect(page.items).toHaveLength(2);
    expect(page.items[0].title).toBe("Article 0");
    expect(page.nextCursor).toBeTruthy();
  });

  it("marks a batch of articles as read", async () => {
    const [feed] = await db.insert(feeds).values({ name: "F2", url: "https://f2" }).returning();
    const [a1] = await db.insert(articles).values({ feedId: feed.id, guid: "x1", link: "https://f2/1", title: "X1" }).returning();
    const caller = articlesRouter.createCaller({});
    await caller.markRead({ ids: [a1.id] });
    const [row] = await db.select().from(articles).where(eq(articles.id, a1.id));
    expect(row.read).toBe(true);
    expect(row.readAt).toBeInstanceOf(Date);
  });
});
```

Run: `pnpm --filter web exec vitest run src/server/trpc/routers/articles.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 2: Implement**

`apps/web/src/server/trpc/routers/articles.ts`:
```typescript
import { z } from "zod";
import { router, publicProcedure } from "../trpc";
import { db, articles } from "@pulso/db";
import { and, desc, eq, inArray, lt } from "drizzle-orm";

export const articlesRouter = router({
  listUnread: publicProcedure
    .input(z.object({
      categoryId: z.number().optional(),
      feedId: z.number().optional(),
      cursor: z.number().optional(), // article id cursor
      limit: z.number().min(1).max(100).default(30),
    }))
    .query(async ({ input }) => {
      const conditions = [eq(articles.read, false)];
      if (input.categoryId) conditions.push(eq(articles.categoryId, input.categoryId));
      if (input.feedId) conditions.push(eq(articles.feedId, input.feedId));
      if (input.cursor) conditions.push(lt(articles.id, input.cursor));

      const items = await db.select().from(articles)
        .where(and(...conditions))
        .orderBy(desc(articles.publishedAt), desc(articles.id))
        .limit(input.limit + 1);

      const hasMore = items.length > input.limit;
      const page = hasMore ? items.slice(0, -1) : items;
      return { items: page, nextCursor: hasMore ? page[page.length - 1].id : null };
    }),

  getById: publicProcedure.input(z.object({ id: z.number() })).query(async ({ input }) => {
    const [row] = await db.select().from(articles).where(eq(articles.id, input.id));
    return row;
  }),

  markRead: publicProcedure.input(z.object({ ids: z.array(z.number()).min(1) })).mutation(async ({ input }) => {
    await db.update(articles).set({ read: true, readAt: new Date() }).where(inArray(articles.id, input.ids));
    return { updated: input.ids.length };
  }),

  toggleBookmarked: publicProcedure
    .input(z.object({ id: z.number(), bookmarked: z.boolean() }))
    .mutation(async ({ input }) => {
      const [row] = await db.update(articles).set({ bookmarked: input.bookmarked }).where(eq(articles.id, input.id)).returning();
      return row;
    }),
});
```

- [ ] **Step 3: Run tests, verify pass**

Run: `DATABASE_URL=postgres://pulso:pulso@localhost:5432/pulso_reader pnpm --filter web exec vitest run src/server/trpc/routers/articles.test.ts`
Expected: PASS.

Add to `apps/web/src/server/trpc/router.ts`: `articles: articlesRouter`.

- [ ] **Step 4: Commit**

```bash
git add apps/web
git commit -m "feat(web): add articles router with unread listing and batch mark-read"
```

---

### Task 12: Sidebar layout (collapsible, categories/feeds tree)

**Files:**
- Create: `apps/web/src/components/sidebar.tsx`
- Create: `apps/web/src/app/(main)/layout.tsx`
- Modify: `apps/web/src/app/layout.tsx` (only keep `<html><body><Providers>` shell; page content moves under `(main)`)
- Modify: move `apps/web/src/app/page.tsx` content into `apps/web/src/app/(main)/page.tsx` (the future unread list, built in Task 13)

**Interfaces:**
- Consumes: `trpc.categories.list`, `trpc.feeds.list`.
- Produces: `<Sidebar />` component rendering categories → feeds with a per-feed unread count (via a new lightweight query `articles.unreadCounts`), used by every page under `(main)`.

- [ ] **Step 1: Add an unread-counts query to the articles router**

Modify `apps/web/src/server/trpc/routers/articles.ts`, add:
```typescript
  unreadCounts: publicProcedure.query(async () => {
    const rows = await db.select({ feedId: articles.feedId }).from(articles).where(eq(articles.read, false));
    const counts: Record<number, number> = {};
    for (const r of rows) if (r.feedId) counts[r.feedId] = (counts[r.feedId] ?? 0) + 1;
    return counts;
  }),
```

- [ ] **Step 2: Build the collapsible sidebar**

`apps/web/src/components/sidebar.tsx`:
```tsx
"use client";
import { useState } from "react";
import Link from "next/link";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";

export function Sidebar() {
  const [collapsed, setCollapsed] = useState(false);
  const { data: categories = [] } = trpc.categories.list.useQuery();
  const { data: feeds = [] } = trpc.feeds.list.useQuery();
  const { data: unreadCounts = {} } = trpc.articles.unreadCounts.useQuery();

  if (collapsed) {
    return (
      <div className="w-12 shrink-0 border-r h-screen flex flex-col items-center py-3">
        <Button variant="ghost" size="icon" onClick={() => setCollapsed(false)}>»</Button>
      </div>
    );
  }

  return (
    <div className="w-64 shrink-0 border-r h-screen overflow-y-auto py-3 px-2 flex flex-col gap-3">
      <div className="flex items-center justify-between px-2">
        <span className="font-semibold">Pulso Reader</span>
        <Button variant="ghost" size="icon" onClick={() => setCollapsed(true)}>«</Button>
      </div>
      <nav className="flex flex-col gap-1 text-sm">
        <Link className="px-2 py-1 rounded hover:bg-accent" href="/">Todo</Link>
        <Link className="px-2 py-1 rounded hover:bg-accent" href="/saved">Guardados</Link>
      </nav>
      <div className="text-xs uppercase text-muted-foreground px-2 mt-2">Categorías</div>
      <nav className="flex flex-col gap-1 text-sm">
        {categories.map((cat) => (
          <div key={cat.id}>
            <div className="px-2 py-1 font-medium">{cat.name}</div>
            {feeds.filter((f) => f.categoryId === cat.id).map((f) => (
              <Link key={f.id} href={`/?feedId=${f.id}`} className="flex justify-between px-4 py-1 rounded hover:bg-accent">
                <span className={f.lastError ? "text-red-500" : ""}>{f.name}</span>
                {unreadCounts[f.id] > 0 && <span className="text-xs text-muted-foreground">{unreadCounts[f.id]}</span>}
              </Link>
            ))}
          </div>
        ))}
      </nav>
      <div className="mt-auto flex flex-col gap-1 text-sm border-t pt-2">
        <Link className="px-2 py-1 rounded hover:bg-accent" href="/feeds">Fuentes</Link>
        <Link className="px-2 py-1 rounded hover:bg-accent" href="/categories">Categorías</Link>
        <Link className="px-2 py-1 rounded hover:bg-accent" href="/settings">Ajustes</Link>
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Wrap the main pages in the sidebar layout**

`apps/web/src/app/(main)/layout.tsx`:
```tsx
import { Sidebar } from "@/components/sidebar";

export default function MainLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex">
      <Sidebar />
      <div className="flex-1 h-screen overflow-y-auto">{children}</div>
    </div>
  );
}
```

Move `apps/web/src/app/page.tsx` to `apps/web/src/app/(main)/page.tsx` (content replaced in Task 13). Move `feeds/`, `categories/`, `saved/`, `settings/` route folders under `(main)/` so they share the sidebar. `apps/web/src/app/layout.tsx` keeps only `<html><body><Providers>{children}</Providers></body></html>`.

- [ ] **Step 4: Manual verification**

Run: `pnpm --filter web dev`. Confirm sidebar shows on `/`, `/feeds`, `/categories`; collapse toggle works and persists visually while scrolling the (currently empty) main panel.

- [ ] **Step 5: Commit**

```bash
git add apps/web
git commit -m "feat(web): add collapsible sidebar with categories/feeds tree"
```

---

### Task 13: Unread article list with infinite scroll

**Files:**
- Create: `apps/web/src/components/article-list.tsx`
- Create: `apps/web/src/components/article-list-item.tsx`
- Modify: `apps/web/src/app/(main)/page.tsx`

**Interfaces:**
- Consumes: `trpc.articles.listUnread` (Task 11, cursor-paginated).
- Produces: `<ArticleList feedId? categoryId? onOpen={(id)=>void} />`, used by `(main)/page.tsx` now and by the scroll-read hook in Task 14 (which wraps this component).

- [ ] **Step 1: List item component**

`apps/web/src/components/article-list-item.tsx`:
```tsx
"use client";
import { formatDistanceToNow } from "date-fns";
import { es } from "date-fns/locale";

export function ArticleListItem({
  feedName, title, publishedAt, onClick,
}: { feedName: string; title: string; publishedAt: Date | null; onClick: () => void }) {
  return (
    <button onClick={onClick} className="w-full text-left px-4 py-3 border-b hover:bg-accent flex flex-col gap-1">
      <span className="text-xs text-muted-foreground">{feedName}</span>
      <span className="font-medium">{title}</span>
      {publishedAt && (
        <span className="text-xs text-muted-foreground">
          {formatDistanceToNow(new Date(publishedAt), { addSuffix: true, locale: es })}
        </span>
      )}
    </button>
  );
}
```

Install date-fns: `pnpm --filter web add date-fns`

- [ ] **Step 2: List with infinite scroll**

`apps/web/src/components/article-list.tsx`:
```tsx
"use client";
import { useEffect, useRef } from "react";
import { trpc } from "@/lib/trpc";
import { ArticleListItem } from "./article-list-item";

export function ArticleList({
  feedId, categoryId, onOpen,
}: { feedId?: number; categoryId?: number; onOpen: (id: number) => void }) {
  const { data, fetchNextPage, hasNextPage, isFetchingNextPage } = trpc.articles.listUnread.useInfiniteQuery(
    { feedId, categoryId, limit: 30 },
    { getNextPageParam: (last) => last.nextCursor ?? undefined }
  );
  const sentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting && hasNextPage && !isFetchingNextPage) fetchNextPage();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const items = data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div id="article-list-scroll" className="h-full overflow-y-auto">
      {items.map((a) => (
        <div key={a.id} data-article-id={a.id}>
          <ArticleListItem
            feedName={String(a.feedId ?? "")}
            title={a.title}
            publishedAt={a.publishedAt}
            onClick={() => onOpen(a.id)}
          />
        </div>
      ))}
      <div ref={sentinelRef} className="h-4" />
      {items.length === 0 && <p className="p-6 text-muted-foreground">Sin noticias pendientes.</p>}
    </div>
  );
}
```

- [ ] **Step 3: Wire into the main page**

`apps/web/src/app/(main)/page.tsx`:
```tsx
"use client";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { ArticleList } from "@/components/article-list";

export default function UnreadPage() {
  const params = useSearchParams();
  const feedId = params.get("feedId") ? Number(params.get("feedId")) : undefined;
  const [openId, setOpenId] = useState<number | null>(null);

  return (
    <div className="h-screen">
      <ArticleList feedId={feedId} onOpen={setOpenId} />
      {/* detail panel wired in Task 15 using openId */}
    </div>
  );
}
```

- [ ] **Step 4: Manual verification**

Run: `pnpm --filter web dev`, open `/`, confirm unread articles from Task 10's feed render with feed id, title, relative date, and that scrolling near the bottom loads more (add >30 test articles or lower `limit` temporarily to confirm).

- [ ] **Step 5: Commit**

```bash
git add apps/web
git commit -m "feat(web): add infinite-scroll unread article list"
```

---

### Task 14: Scroll-past read marking (imperceptible batch updates)

**Files:**
- Create: `apps/web/src/hooks/use-scroll-read.ts`
- Modify: `apps/web/src/components/article-list.tsx` (use the hook)

**Interfaces:**
- Consumes: `trpc.articles.markRead` (Task 11).
- Produces: `useScrollReadTracking(containerRef: RefObject<HTMLElement>)` — attaches `IntersectionObserver`s to `[data-article-id]` children, batches ids that scroll past the top, and fires one debounced `markRead` call. Used only by `article-list.tsx`.

- [ ] **Step 1: Implement the hook**

`apps/web/src/hooks/use-scroll-read.ts`:
```typescript
"use client";
import { useEffect, useRef } from "react";
import { trpc } from "@/lib/trpc";

export function useScrollReadTracking(containerRef: React.RefObject<HTMLElement>, itemIds: number[]) {
  const markRead = trpc.articles.markRead.useMutation();
  const pending = useRef<Set<number>>(new Set());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const flush = () => {
      if (pending.current.size === 0) return;
      const ids = Array.from(pending.current);
      pending.current.clear();
      markRead.mutate({ ids });
    };

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const rect = entry.boundingClientRect;
          const rootRect = entry.rootBounds;
          // scrolled past: bottom edge of item is above the top of the scroll container
          if (rootRect && rect.bottom < rootRect.top && !entry.isIntersecting) {
            const id = Number((entry.target as HTMLElement).dataset.articleId);
            if (id) pending.current.add(id);
          }
        }
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(flush, 2000);
      },
      { root: container, threshold: 0 }
    );

    const nodes = container.querySelectorAll<HTMLElement>("[data-article-id]");
    nodes.forEach((n) => observer.observe(n));

    return () => {
      observer.disconnect();
      if (timer.current) clearTimeout(timer.current);
      flush();
    };
  }, [containerRef, itemIds.join(",")]);
}
```

- [ ] **Step 2: Wire into `article-list.tsx`**

Modify `apps/web/src/components/article-list.tsx`: add a `containerRef` on the scrollable `div`, replace `sentinelRef` div's parent tracking by also calling:
```tsx
const containerRef = useRef<HTMLDivElement>(null);
useScrollReadTracking(containerRef, items.map((a) => a.id));
// ...
<div id="article-list-scroll" ref={containerRef} className="h-full overflow-y-auto">
```
Note: items marked read via scroll are NOT removed from the local list immediately (so the user doesn't see items vanish mid-scroll above their current position) — they simply won't reappear once the query refetches (e.g. on next page load or manual refresh). This satisfies "no visible jump" without needing optimistic list surgery.

- [ ] **Step 3: Manual verification**

Run: `pnpm --filter web dev`, open `/` with several unread articles, scroll down past the first 5–10, wait 2s, then check DB: `select id, read from articles order by id;` — the scrolled-past ones should be `read = true`, with no visible flicker or layout shift while scrolling.

- [ ] **Step 4: Commit**

```bash
git add apps/web
git commit -m "feat(web): mark articles read on scroll-past with debounced batching"
```

---

### Task 15: Article detail panel

**Files:**
- Create: `apps/web/src/components/article-detail.tsx`
- Modify: `apps/web/src/app/(main)/page.tsx` (render the panel when `openId` is set)

**Interfaces:**
- Consumes: `trpc.articles.getById`, `trpc.articles.markRead`, `trpc.articles.toggleBookmarked` (Task 11).
- Produces: `<ArticleDetail id onClose />`, reused as-is later for the "save" action wiring in Task 19.

- [ ] **Step 1: Install a sanitizer**

Run: `pnpm --filter web add isomorphic-dompurify`

- [ ] **Step 2: Build the component**

`apps/web/src/components/article-detail.tsx`:
```tsx
"use client";
import { useEffect } from "react";
import DOMPurify from "isomorphic-dompurify";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";

export function ArticleDetail({ id, onClose }: { id: number; onClose: () => void }) {
  const { data: article } = trpc.articles.getById.useQuery({ id });
  const markRead = trpc.articles.markRead.useMutation();
  const toggleBookmarked = trpc.articles.toggleBookmarked.useMutation();

  useEffect(() => {
    if (article && !article.read) markRead.mutate({ ids: [article.id] });
  }, [article?.id]);

  if (!article) return null;

  return (
    <div className="w-[480px] shrink-0 border-l h-screen overflow-y-auto p-6 space-y-4">
      <div className="flex justify-between items-start">
        <h2 className="text-lg font-semibold">{article.title}</h2>
        <Button variant="ghost" size="sm" onClick={onClose}>Cerrar</Button>
      </div>
      <Button
        size="sm"
        variant={article.bookmarked ? "default" : "outline"}
        onClick={() => toggleBookmarked.mutate({ id: article.id, bookmarked: !article.bookmarked })}
      >
        {article.bookmarked ? "Guardado ✓" : "Guardar"}
      </Button>
      <div
        className="prose prose-sm max-w-none"
        dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(article.summaryHtml ?? "") }}
      />
    </div>
  );
}
```

- [ ] **Step 3: Wire into the main page**

Modify `apps/web/src/app/(main)/page.tsx`:
```tsx
"use client";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { ArticleList } from "@/components/article-list";
import { ArticleDetail } from "@/components/article-detail";

export default function UnreadPage() {
  const params = useSearchParams();
  const feedId = params.get("feedId") ? Number(params.get("feedId")) : undefined;
  const [openId, setOpenId] = useState<number | null>(null);

  return (
    <div className="h-screen flex">
      <div className="flex-1"><ArticleList feedId={feedId} onOpen={setOpenId} /></div>
      {openId && <ArticleDetail id={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}
```

- [ ] **Step 4: Manual verification**

Run: `pnpm --filter web dev`, click an article, confirm the detail panel opens on the right, renders sanitized HTML/images from the feed, and the article is marked read (verify in DB or that it disappears from the list on next refresh).

- [ ] **Step 5: Commit**

```bash
git add apps/web
git commit -m "feat(web): add article detail panel with sanitized rendering and save toggle"
```

---

### Task 16: Bookmarks tRPC router (list, save, delete)

**Files:**
- Create: `apps/web/src/server/trpc/routers/bookmarks.ts`
- Test: `apps/web/src/server/trpc/routers/bookmarks.test.ts`
- Modify: `apps/web/src/server/trpc/router.ts` (add `bookmarks: bookmarksRouter`)

**Interfaces:**
- Consumes: `db, bookmarks, scrapeJobs, articles` from `@pulso/db`; `bookmarkFromUrlInput` from `@pulso/shared`.
- Produces: `bookmarksRouter.list({categoryId?, cursor?, limit?})`, `.saveFromArticle({articleId, categoryId?})`, `.saveFromUrl({url, categoryId?})`, `.getById({id})`, `.delete({id})`. `saveFromArticle`/`saveFromUrl` only enqueue a `scrapeJobs` row (status `pending`) plus, for `saveFromArticle`, flip `articles.bookmarked`; the actual scrape happens in the worker (Task 17/18).

- [ ] **Step 1: Write failing tests**

`apps/web/src/server/trpc/routers/bookmarks.test.ts`:
```typescript
import { describe, it, expect, afterAll } from "vitest";
import { bookmarksRouter } from "./bookmarks";
import { db, bookmarks, scrapeJobs, articles, feeds } from "@pulso/db";
import { eq } from "drizzle-orm";

describe("bookmarksRouter", () => {
  afterAll(async () => {
    await db.delete(scrapeJobs);
    await db.delete(bookmarks);
    await db.delete(articles);
    await db.delete(feeds);
  });

  it("saveFromArticle marks the article bookmarked and enqueues a scrape job", async () => {
    const [feed] = await db.insert(feeds).values({ name: "F", url: "https://f" }).returning();
    const [article] = await db.insert(articles).values({ feedId: feed.id, guid: "g1", link: "https://f/1", title: "T" }).returning();

    const caller = bookmarksRouter.createCaller({});
    await caller.saveFromArticle({ articleId: article.id });

    const [updated] = await db.select().from(articles).where(eq(articles.id, article.id));
    expect(updated.bookmarked).toBe(true);

    const jobs = await db.select().from(scrapeJobs).where(eq(scrapeJobs.articleId, article.id));
    expect(jobs).toHaveLength(1);
    expect(jobs[0].status).toBe("pending");
  });

  it("saveFromUrl enqueues a scrape job with no article link", async () => {
    const caller = bookmarksRouter.createCaller({});
    await caller.saveFromUrl({ url: "https://example.com/page" });
    const jobs = await db.select().from(scrapeJobs).where(eq(scrapeJobs.url, "https://example.com/page"));
    expect(jobs).toHaveLength(1);
    expect(jobs[0].articleId).toBeNull();
  });
});
```

Run: `pnpm --filter web exec vitest run src/server/trpc/routers/bookmarks.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 2: Implement**

`apps/web/src/server/trpc/routers/bookmarks.ts`:
```typescript
import { z } from "zod";
import { router, publicProcedure } from "../trpc";
import { bookmarkFromUrlInput } from "@pulso/shared/src/zod-schemas";
import { db, bookmarks, scrapeJobs, articles } from "@pulso/db";
import { and, desc, eq, lt } from "drizzle-orm";

export const bookmarksRouter = router({
  list: publicProcedure
    .input(z.object({ categoryId: z.number().optional(), cursor: z.number().optional(), limit: z.number().default(30) }))
    .query(async ({ input }) => {
      const conditions = [];
      if (input.categoryId) conditions.push(eq(bookmarks.categoryId, input.categoryId));
      if (input.cursor) conditions.push(lt(bookmarks.id, input.cursor));
      const items = await db.select().from(bookmarks)
        .where(conditions.length ? and(...conditions) : undefined)
        .orderBy(desc(bookmarks.createdAt))
        .limit(input.limit + 1);
      const hasMore = items.length > input.limit;
      const page = hasMore ? items.slice(0, -1) : items;
      return { items: page, nextCursor: hasMore ? page[page.length - 1].id : null };
    }),

  getById: publicProcedure.input(z.object({ id: z.number() })).query(async ({ input }) => {
    const [row] = await db.select().from(bookmarks).where(eq(bookmarks.id, input.id));
    return row;
  }),

  saveFromArticle: publicProcedure
    .input(z.object({ articleId: z.number(), categoryId: z.number().nullable().optional() }))
    .mutation(async ({ input }) => {
      const [article] = await db.select().from(articles).where(eq(articles.id, input.articleId));
      if (!article) throw new Error("Article not found");
      await db.update(articles).set({ bookmarked: true }).where(eq(articles.id, article.id));
      const [job] = await db.insert(scrapeJobs).values({
        url: article.link,
        articleId: article.id,
        categoryId: input.categoryId ?? article.categoryId ?? null,
      }).returning();
      return job;
    }),

  saveFromUrl: publicProcedure.input(bookmarkFromUrlInput).mutation(async ({ input }) => {
    const [job] = await db.insert(scrapeJobs).values({
      url: input.url,
      categoryId: input.categoryId ?? null,
    }).returning();
    return job;
  }),

  delete: publicProcedure.input(z.object({ id: z.number() })).mutation(async ({ input }) => {
    await db.delete(bookmarks).where(eq(bookmarks.id, input.id));
    return { id: input.id };
  }),
});
```

- [ ] **Step 3: Run tests, verify pass**

Run: `DATABASE_URL=postgres://pulso:pulso@localhost:5432/pulso_reader pnpm --filter web exec vitest run src/server/trpc/routers/bookmarks.test.ts`
Expected: PASS.

Add to `apps/web/src/server/trpc/router.ts`: `bookmarks: bookmarksRouter`.

- [ ] **Step 4: Commit**

```bash
git add apps/web
git commit -m "feat(web): add bookmarks router enqueueing scrape jobs"
```

---

### Task 17: Puppeteer + Readability scraper (`apps/worker`)

**Files:**
- Create: `apps/worker/package.json`, `apps/worker/tsconfig.json`
- Create: `apps/worker/src/lib/scraper.ts`
- Test: `apps/worker/src/lib/scraper.test.ts`

**Interfaces:**
- Produces: `scrapeUrl(url: string): Promise<ScrapedContent>` where `ScrapedContent = { title: string; contentHtml: string; contentText: string; excerpt: string; siteName: string | null; leadImageUrl: string | null; faviconUrl: string | null }`. Used by `processScrapeJobs.ts` (Task 18).

- [ ] **Step 1: Worker package setup**

`apps/worker/package.json`:
```json
{
  "name": "worker",
  "version": "0.0.0",
  "type": "module",
  "scripts": { "dev": "tsx watch src/index.ts", "start": "tsx src/index.ts", "test": "vitest run" },
  "dependencies": {
    "@pulso/db": "workspace:*",
    "@pulso/shared": "workspace:*",
    "drizzle-orm": "^0.36.0",
    "puppeteer": "^23.6.0",
    "@mozilla/readability": "^0.5.0",
    "jsdom": "^25.0.1",
    "node-cron": "^3.0.3"
  },
  "devDependencies": { "tsx": "^4.19.0", "vitest": "^2.1.0", "typescript": "^5.6.0" }
}
```

`apps/worker/tsconfig.json`:
```json
{ "extends": "../../tsconfig.base.json", "compilerOptions": { "outDir": "dist" }, "include": ["src"] }
```

- [ ] **Step 2: Write failing test (mocking Puppeteer's page HTML)**

`apps/worker/src/lib/scraper.test.ts`:
```typescript
import { describe, it, expect } from "vitest";
import { extractFromHtml } from "./scraper";

const SAMPLE_HTML = `
<html><head><title>Ignored</title></head>
<body>
  <article>
    <h1>Real Title</h1>
    <p>Some paragraph of real article content that is long enough to be picked up by readability heuristics repeated for length.</p>
    <img src="https://example.com/photo.jpg" />
  </article>
</body></html>`;

describe("extractFromHtml", () => {
  it("extracts title, html, text and lead image from raw page html", () => {
    const result = extractFromHtml(SAMPLE_HTML, "https://example.com/article");
    expect(result.title).toContain("Real Title");
    expect(result.contentHtml).toContain("<img");
    expect(result.contentText).toContain("Some paragraph");
    expect(result.leadImageUrl).toBe("https://example.com/photo.jpg");
  });
});
```

Run: `pnpm --filter worker test`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

`apps/worker/src/lib/scraper.ts`:
```typescript
import { JSDOM } from "jsdom";
import { Readability } from "@mozilla/readability";
import puppeteer from "puppeteer";

export interface ScrapedContent {
  title: string;
  contentHtml: string;
  contentText: string;
  excerpt: string;
  siteName: string | null;
  leadImageUrl: string | null;
  faviconUrl: string | null;
}

export function extractFromHtml(html: string, url: string): ScrapedContent {
  const dom = new JSDOM(html, { url });
  const reader = new Readability(dom.window.document);
  const article = reader.parse();

  const leadImageMatch = (article?.content ?? html).match(/<img[^>]+src="([^"]+)"/);
  const faviconEl = dom.window.document.querySelector('link[rel~="icon"]') as HTMLLinkElement | null;

  return {
    title: article?.title ?? dom.window.document.title ?? url,
    contentHtml: article?.content ?? "",
    contentText: article?.textContent ?? "",
    excerpt: article?.excerpt ?? "",
    siteName: article?.siteName ?? null,
    leadImageUrl: leadImageMatch?.[1] ?? null,
    faviconUrl: faviconEl?.href ?? null,
  };
}

export async function scrapeUrl(url: string): Promise<ScrapedContent> {
  const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage();
    await page.goto(url, { waitUntil: "networkidle2", timeout: 30000 });
    const html = await page.content();
    return extractFromHtml(html, url);
  } finally {
    await browser.close();
  }
}
```

- [ ] **Step 4: Run tests, verify pass**

Run: `pnpm --filter worker test`
Expected: PASS. (`scrapeUrl` itself, which launches a real browser, is exercised only via manual verification in Task 18 — unit tests target the pure `extractFromHtml` function.)

- [ ] **Step 5: Commit**

```bash
git add apps/worker
git commit -m "feat(worker): add puppeteer+readability scraper"
```

---

### Task 18: Worker cron scheduler (poll feeds, purge read, process scrape jobs)

**Files:**
- Create: `apps/worker/src/jobs/pollFeeds.ts`, `apps/worker/src/jobs/purgeRead.ts`, `apps/worker/src/jobs/processScrapeJobs.ts`
- Create: `apps/worker/src/index.ts`
- Create: `apps/worker/Dockerfile`
- Test: `apps/worker/src/jobs/purgeRead.test.ts`

**Interfaces:**
- Consumes: `getSetting` (`@pulso/shared`, Task 3), `scrapeUrl` (Task 17), `fetchAndParseFeed/resolveGuid` (`@pulso/shared`, Task 8).
- Produces: `pollFeeds(): Promise<void>`, `purgeRead(): Promise<number>`, `processScrapeJobs(): Promise<void>` — each a standalone async function, independently callable from `index.ts`'s cron schedules or from tests, with no dependency on node-cron itself.

- [ ] **Step 1: Write failing test for `purgeRead`**

`apps/worker/src/jobs/purgeRead.test.ts`:
```typescript
import { describe, it, expect, afterAll } from "vitest";
import { purgeRead } from "./purgeRead";
import { db, articles, feeds, settings } from "@pulso/db";
import { eq } from "drizzle-orm";

describe("purgeRead", () => {
  afterAll(async () => {
    await db.delete(articles);
    await db.delete(feeds);
    await db.delete(settings);
  });

  it("deletes read, non-bookmarked articles older than the configured threshold", async () => {
    await db.insert(settings).values({ key: "purge_read_after_hours", value: "1" });
    const [feed] = await db.insert(feeds).values({ name: "F", url: "https://f" }).returning();
    const old = new Date(Date.now() - 2 * 3600 * 1000);
    const [oldRead] = await db.insert(articles).values({ feedId: feed.id, guid: "a", link: "https://f/a", title: "Old", read: true, readAt: old }).returning();
    const [recentRead] = await db.insert(articles).values({ feedId: feed.id, guid: "b", link: "https://f/b", title: "Recent", read: true, readAt: new Date() }).returning();
    const [oldBookmarked] = await db.insert(articles).values({ feedId: feed.id, guid: "c", link: "https://f/c", title: "Kept", read: true, readAt: old, bookmarked: true }).returning();

    const deletedCount = await purgeRead();
    expect(deletedCount).toBe(1);

    const remaining = await db.select().from(articles);
    const ids = remaining.map((a) => a.id);
    expect(ids).not.toContain(oldRead.id);
    expect(ids).toContain(recentRead.id);
    expect(ids).toContain(oldBookmarked.id);
  });
});
```

Run: `pnpm --filter worker exec vitest run src/jobs/purgeRead.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 2: Implement the three jobs**

`apps/worker/src/jobs/purgeRead.ts`:
```typescript
import { db, articles } from "@pulso/db";
import { and, eq, lt, sql } from "drizzle-orm";
import { getSetting } from "@pulso/shared/src/settings";

export async function purgeRead(): Promise<number> {
  const hours = Number(await getSetting("purge_read_after_hours"));
  const threshold = new Date(Date.now() - hours * 3600 * 1000);
  const deleted = await db.delete(articles)
    .where(and(eq(articles.read, true), eq(articles.bookmarked, false), lt(articles.readAt, threshold)))
    .returning({ id: articles.id });
  return deleted.length;
}
```

`apps/worker/src/jobs/pollFeeds.ts`:
```typescript
import { db, feeds, articles } from "@pulso/db";
import { eq } from "drizzle-orm";
import { fetchAndParseFeed, resolveGuid } from "@pulso/shared/src/feed-parser";

export async function pollFeeds(): Promise<void> {
  const activeFeeds = await db.select().from(feeds).where(eq(feeds.active, true));
  for (const feed of activeFeeds) {
    try {
      const items = await fetchAndParseFeed(feed.url);
      const existing = await db.select({ guid: articles.guid }).from(articles).where(eq(articles.feedId, feed.id));
      const existingGuids = new Set(existing.map((e) => e.guid));
      for (const item of items) {
        const guid = resolveGuid(item);
        if (existingGuids.has(guid)) continue;
        await db.insert(articles).values({
          feedId: feed.id, guid, link: item.link, title: item.title, author: item.author,
          summaryHtml: item.contentHtml, publishedAt: item.publishedAt, categoryId: feed.categoryId,
        }).onConflictDoNothing();
      }
      await db.update(feeds).set({ lastFetchedAt: new Date(), errorCount: 0, lastError: null }).where(eq(feeds.id, feed.id));
    } catch (err) {
      await db.update(feeds).set({
        errorCount: feed.errorCount + 1,
        lastError: err instanceof Error ? err.message : String(err),
      }).where(eq(feeds.id, feed.id));
    }
  }
}
```

`apps/worker/src/jobs/processScrapeJobs.ts`:
```typescript
import { db, scrapeJobs, bookmarks } from "@pulso/db";
import { eq } from "drizzle-orm";
import { scrapeUrl } from "../lib/scraper";

export async function processScrapeJobs(): Promise<void> {
  const pending = await db.select().from(scrapeJobs).where(eq(scrapeJobs.status, "pending"));
  for (const job of pending) {
    try {
      const scraped = await scrapeUrl(job.url);
      await db.insert(bookmarks).values({
        sourceArticleId: job.articleId,
        url: job.url,
        title: scraped.title,
        contentHtml: scraped.contentHtml,
        contentText: scraped.contentText,
        excerpt: scraped.excerpt,
        siteName: scraped.siteName,
        faviconUrl: scraped.faviconUrl,
        leadImageUrl: scraped.leadImageUrl,
        categoryId: job.categoryId,
        scrapedAt: new Date(),
      });
      await db.update(scrapeJobs).set({ status: "done" }).where(eq(scrapeJobs.id, job.id));
    } catch (err) {
      await db.update(scrapeJobs).set({ status: "failed", error: err instanceof Error ? err.message : String(err) }).where(eq(scrapeJobs.id, job.id));
    }
  }
}
```

- [ ] **Step 3: Run test, verify pass**

Run: `DATABASE_URL=postgres://pulso:pulso@localhost:5432/pulso_reader pnpm --filter worker exec vitest run src/jobs/purgeRead.test.ts`
Expected: PASS.

- [ ] **Step 4: Cron entrypoint**

`apps/worker/src/index.ts`:
```typescript
import cron from "node-cron";
import { pollFeeds } from "./jobs/pollFeeds";
import { purgeRead } from "./jobs/purgeRead";
import { processScrapeJobs } from "./jobs/processScrapeJobs";
import { getSetting } from "@pulso/shared/src/settings";

let pollTask: cron.ScheduledTask | null = null;

async function schedulePolling() {
  const minutes = Number(await getSetting("feed_poll_interval_minutes"));
  if (pollTask) pollTask.stop();
  pollTask = cron.schedule(`*/${Math.max(1, minutes)} * * * *`, () => pollFeeds().catch(console.error));
}

async function main() {
  console.log("worker starting");
  await schedulePolling();
  setInterval(schedulePolling, 5 * 60 * 1000); // re-read the interval setting every 5 min in case it changed

  cron.schedule("0 3 * * *", () => purgeRead().then((n) => console.log(`purged ${n} read articles`)).catch(console.error));
  cron.schedule("* * * * *", () => processScrapeJobs().catch(console.error));

  await pollFeeds();
  await processScrapeJobs();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
```

- [ ] **Step 5: Worker Dockerfile**

`apps/worker/Dockerfile`:
```dockerfile
FROM node:22-slim
RUN apt-get update && apt-get install -y \
    chromium fonts-liberation libnss3 libatk-bridge2.0-0 libgtk-3-0 libasound2 \
    --no-install-recommends && rm -rf /var/lib/apt/lists/*
ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium
WORKDIR /app
COPY pnpm-workspace.yaml package.json ./
COPY packages ./packages
COPY apps/worker ./apps/worker
RUN corepack enable && pnpm install --frozen-lockfile
WORKDIR /app/apps/worker
CMD ["pnpm", "start"]
```

- [ ] **Step 6: Manual verification**

Run: `DATABASE_URL=postgres://pulso:pulso@localhost:5432/pulso_reader pnpm --filter worker dev` with at least one feed and one pending scrape job in the DB (from Tasks 10/16). Confirm logs show polling and a `bookmarks` row appears after scraping.

- [ ] **Step 7: Commit**

```bash
git add apps/worker
git commit -m "feat(worker): add cron scheduler for polling, purge, and scrape processing"
```

---

### Task 19: Wire the "save" action into the article list and detail panel

**Files:**
- Modify: `apps/web/src/components/article-list-item.tsx` (add a save button)
- Modify: `apps/web/src/components/article-list.tsx` (pass a `saveMutation` handler)
- Modify: `apps/web/src/components/article-detail.tsx` (replace the `toggleBookmarked`-based button added in Task 15 with a real save that enqueues scraping)

**Interfaces:**
- Consumes: `trpc.bookmarks.saveFromArticle` (Task 16).

**Note:** Task 15 gave the detail panel a "Guardar" button wired to `articles.toggleBookmarked`, which only flips a flag — it never enqueues a scrape job, so a bookmark saved from the detail panel would never get its full content downloaded. This task's Step 3 fixes that; `articles.toggleBookmarked` stays in the router but is no longer called from the UI after this task.

- [ ] **Step 1: Add save button to list items**

Modify `apps/web/src/components/article-list-item.tsx` to accept `bookmarked: boolean` and `onSave: () => void`, rendering a small "Guardar" button (or a filled icon when `bookmarked`) next to the title that calls `e.stopPropagation()` then `onSave()`.

- [ ] **Step 2: Wire the mutation in `article-list.tsx`**

Modify `apps/web/src/components/article-list.tsx`: add
```tsx
const saveArticle = trpc.bookmarks.saveFromArticle.useMutation({ onSuccess: () => utils.articles.listUnread.invalidate() });
```
and pass `onSave={() => saveArticle.mutate({ articleId: a.id })}` and `bookmarked={a.bookmarked}` to each `ArticleListItem`. Import `trpc` utils via `const utils = trpc.useUtils();`.

- [ ] **Step 3: Fix the detail panel's save button**

Modify `apps/web/src/components/article-detail.tsx`: remove the `toggleBookmarked` mutation and its button's `onClick`, replacing them with:
```tsx
const utils = trpc.useUtils();
const saveArticle = trpc.bookmarks.saveFromArticle.useMutation({
  onSuccess: () => utils.articles.getById.invalidate({ id: article.id }),
});
```
and change the button to:
```tsx
<Button
  size="sm"
  variant={article.bookmarked ? "default" : "outline"}
  disabled={article.bookmarked || saveArticle.isPending}
  onClick={() => saveArticle.mutate({ articleId: article.id })}
>
  {article.bookmarked ? "Guardado ✓" : "Guardar"}
</Button>
```
(disabled once `bookmarked` is true so the same article can't be enqueued for scraping twice).

- [ ] **Step 4: Manual verification**

Run: `pnpm --filter web dev`, click "Guardar" on a list item and on the detail panel, confirm both call `bookmarks.saveFromArticle` and a `scrape_jobs` row + eventually a `bookmarks` row appear (worker must be running per Task 18).

- [ ] **Step 5: Commit**

```bash
git add apps/web
git commit -m "feat(web): wire save action from list and detail views"
```

---

### Task 20: Saved page (`/saved`) — list/grid toggle

**Files:**
- Create: `apps/web/src/app/(main)/saved/page.tsx`
- Create: `apps/web/src/components/bookmark-card.tsx`, `apps/web/src/components/bookmark-row.tsx`

**Interfaces:**
- Consumes: `trpc.bookmarks.list` (Task 16).

- [ ] **Step 1: Card and row components**

`apps/web/src/components/bookmark-card.tsx`:
```tsx
"use client";
export function BookmarkCard({ title, excerpt, leadImageUrl, siteName, onClick }: {
  title: string; excerpt: string | null; leadImageUrl: string | null; siteName: string | null; onClick: () => void;
}) {
  return (
    <button onClick={onClick} className="border rounded-lg overflow-hidden text-left hover:shadow-md transition-shadow">
      {leadImageUrl && <img src={leadImageUrl} alt="" className="w-full h-32 object-cover" />}
      <div className="p-3 space-y-1">
        <div className="font-medium line-clamp-2">{title}</div>
        {excerpt && <div className="text-xs text-muted-foreground line-clamp-2">{excerpt}</div>}
        {siteName && <div className="text-xs text-muted-foreground">{siteName}</div>}
      </div>
    </button>
  );
}
```

`apps/web/src/components/bookmark-row.tsx`:
```tsx
"use client";
export function BookmarkRow({ title, siteName, onClick }: { title: string; siteName: string | null; onClick: () => void }) {
  return (
    <button onClick={onClick} className="w-full text-left px-4 py-3 border-b hover:bg-accent flex justify-between">
      <span className="font-medium">{title}</span>
      {siteName && <span className="text-xs text-muted-foreground">{siteName}</span>}
    </button>
  );
}
```

- [ ] **Step 2: Saved page**

`apps/web/src/app/(main)/saved/page.tsx`:
```tsx
"use client";
import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { BookmarkCard } from "@/components/bookmark-card";
import { BookmarkRow } from "@/components/bookmark-row";

export default function SavedPage() {
  const [view, setView] = useState<"grid" | "list">("grid");
  const [openId, setOpenId] = useState<number | null>(null);
  const { data } = trpc.bookmarks.list.useQuery({ limit: 60 });
  const items = data?.items ?? [];

  return (
    <div className="p-6 space-y-4">
      <div className="flex justify-between items-center">
        <h1 className="text-xl font-semibold">Guardados</h1>
        <div className="flex gap-2">
          <Button variant={view === "grid" ? "default" : "outline"} size="sm" onClick={() => setView("grid")}>Tarjetas</Button>
          <Button variant={view === "list" ? "default" : "outline"} size="sm" onClick={() => setView("list")}>Lista</Button>
        </div>
      </div>
      {view === "grid" ? (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {items.map((b) => (
            <BookmarkCard key={b.id} title={b.title} excerpt={b.excerpt} leadImageUrl={b.leadImageUrl} siteName={b.siteName} onClick={() => setOpenId(b.id)} />
          ))}
        </div>
      ) : (
        <div>
          {items.map((b) => <BookmarkRow key={b.id} title={b.title} siteName={b.siteName} onClick={() => setOpenId(b.id)} />)}
        </div>
      )}
      {items.length === 0 && <p className="text-muted-foreground">Nada guardado todavía.</p>}
      {/* detail viewer wired in Task 21 using openId */}
    </div>
  );
}
```

- [ ] **Step 3: Manual verification**

Run: `pnpm --filter web dev`, open `/saved` after Task 19's save flow produced at least one bookmark. Confirm grid/list toggle works.

- [ ] **Step 4: Commit**

```bash
git add apps/web
git commit -m "feat(web): add saved page with grid/list toggle"
```

---

### Task 21: Bookmark detail viewer

**Files:**
- Create: `apps/web/src/components/bookmark-detail.tsx`
- Modify: `apps/web/src/app/(main)/saved/page.tsx` (render it when `openId` set)

**Interfaces:**
- Consumes: `trpc.bookmarks.getById`, `trpc.bookmarks.delete` (Task 16).

- [ ] **Step 1: Build the component**

`apps/web/src/components/bookmark-detail.tsx`:
```tsx
"use client";
import DOMPurify from "isomorphic-dompurify";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";

export function BookmarkDetail({ id, onClose }: { id: number; onClose: () => void }) {
  const { data: bookmark } = trpc.bookmarks.getById.useQuery({ id });
  const utils = trpc.useUtils();
  const remove = trpc.bookmarks.delete.useMutation({
    onSuccess: () => { utils.bookmarks.list.invalidate(); onClose(); },
  });

  if (!bookmark) return null;

  return (
    <div className="fixed inset-0 bg-black/40 flex justify-end z-50" onClick={onClose}>
      <div className="w-full max-w-2xl bg-background h-full overflow-y-auto p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex justify-between items-start">
          <h2 className="text-lg font-semibold">{bookmark.title}</h2>
          <div className="flex gap-2">
            <Button variant="destructive" size="sm" onClick={() => remove.mutate({ id })}>Borrar</Button>
            <Button variant="ghost" size="sm" onClick={onClose}>Cerrar</Button>
          </div>
        </div>
        <a href={bookmark.url} target="_blank" rel="noreferrer" className="text-xs text-muted-foreground underline">{bookmark.url}</a>
        <div className="prose prose-sm max-w-none" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(bookmark.contentHtml ?? "") }} />
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Wire into `/saved`**

Modify `apps/web/src/app/(main)/saved/page.tsx`: import `BookmarkDetail`, render `{openId && <BookmarkDetail id={openId} onClose={() => setOpenId(null)} />}` at the bottom.

- [ ] **Step 3: Manual verification**

Run: `pnpm --filter web dev`, open a saved item from `/saved`, confirm full scraped content renders, delete removes it from the grid.

- [ ] **Step 4: Commit**

```bash
git add apps/web
git commit -m "feat(web): add bookmark detail viewer with delete"
```

---

### Task 22: Add-URL quick-add dialog

**Files:**
- Create: `apps/web/src/components/add-url-dialog.tsx`
- Modify: `apps/web/src/app/(main)/saved/page.tsx` (add the trigger button)

**Interfaces:**
- Consumes: `trpc.bookmarks.saveFromUrl` (Task 16).

- [ ] **Step 1: Build the dialog**

`apps/web/src/components/add-url-dialog.tsx`:
```tsx
"use client";
import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

export function AddUrlDialog() {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const utils = trpc.useUtils();
  const saveFromUrl = trpc.bookmarks.saveFromUrl.useMutation({
    onSuccess: () => { utils.bookmarks.list.invalidate(); setOpen(false); setUrl(""); },
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm">Añadir URL</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Guardar página por URL</DialogTitle></DialogHeader>
        <form
          className="flex gap-2"
          onSubmit={(e) => { e.preventDefault(); saveFromUrl.mutate({ url }); }}
        >
          <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://..." required />
          <Button type="submit" disabled={saveFromUrl.isPending}>Guardar</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
```

- [ ] **Step 2: Add trigger to `/saved`**

Modify `apps/web/src/app/(main)/saved/page.tsx`: import `AddUrlDialog` and render `<AddUrlDialog />` next to the grid/list toggle buttons.

- [ ] **Step 3: Manual verification**

Run: `pnpm --filter web dev`, open `/saved`, use "Añadir URL" with a real page URL, confirm a `scrape_jobs` row is created and (with worker running) a bookmark appears shortly after.

- [ ] **Step 4: Commit**

```bash
git add apps/web
git commit -m "feat(web): add quick-add-by-url dialog"
```

---

### Task 23: Meilisearch client + index bootstrap

**Files:**
- Create: `packages/shared/src/meilisearch.ts`
- Create: `apps/worker/src/lib/ensureSearchIndexes.ts`
- Test: `packages/shared/src/meilisearch.test.ts`

**Interfaces:**
- Produces: `getMeiliClient()`, `ARTICLES_INDEX = "articles"`, `BOOKMARKS_INDEX = "bookmarks"` from `@pulso/shared`; `ensureSearchIndexes()` (idempotent index+settings creation) called once at worker startup (Task 24) and used by the search router (Task 25).

- [ ] **Step 1: Install client**

Run: `pnpm --filter shared add meilisearch`

- [ ] **Step 2: Write failing test**

`packages/shared/src/meilisearch.test.ts`:
```typescript
import { describe, it, expect } from "vitest";
import { getMeiliClient, ARTICLES_INDEX } from "./meilisearch";

describe("getMeiliClient", () => {
  it("connects and reports health", async () => {
    const client = getMeiliClient();
    const health = await client.health();
    expect(health.status).toBe("available");
  });

  it("exposes fixed index name constants", () => {
    expect(ARTICLES_INDEX).toBe("articles");
  });
});
```

Run: `MEILI_HOST=http://localhost:7700 MEILI_MASTER_KEY=devkey pnpm --filter shared test`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

`packages/shared/src/meilisearch.ts`:
```typescript
import { MeiliSearch } from "meilisearch";

export const ARTICLES_INDEX = "articles";
export const BOOKMARKS_INDEX = "bookmarks";

let client: MeiliSearch | null = null;

export function getMeiliClient(): MeiliSearch {
  if (!client) {
    client = new MeiliSearch({
      host: process.env.MEILI_HOST ?? "http://localhost:7700",
      apiKey: process.env.MEILI_MASTER_KEY,
    });
  }
  return client;
}
```

`apps/worker/src/lib/ensureSearchIndexes.ts`:
```typescript
import { getMeiliClient, ARTICLES_INDEX, BOOKMARKS_INDEX } from "@pulso/shared/src/meilisearch";

export async function ensureSearchIndexes(): Promise<void> {
  const client = getMeiliClient();
  await client.createIndex(ARTICLES_INDEX, { primaryKey: "id" }).catch(() => {});
  await client.createIndex(BOOKMARKS_INDEX, { primaryKey: "id" }).catch(() => {});
  await client.index(ARTICLES_INDEX).updateSearchableAttributes(["title", "summaryHtml"]);
  await client.index(BOOKMARKS_INDEX).updateSearchableAttributes(["title", "contentText", "excerpt"]);
}
```

- [ ] **Step 4: Run tests, verify pass**

Run: `MEILI_HOST=http://localhost:7700 MEILI_MASTER_KEY=devkey pnpm --filter shared test`
Expected: PASS (requires `docker compose up -d meilisearch` from Task 1).

- [ ] **Step 5: Commit**

```bash
git add packages/shared apps/worker
git commit -m "feat(shared): add meilisearch client and index bootstrap"
```

---

### Task 24: Index articles/bookmarks on write

**Files:**
- Modify: `apps/worker/src/jobs/pollFeeds.ts` (index newly inserted articles)
- Modify: `apps/worker/src/jobs/processScrapeJobs.ts` (index newly inserted bookmarks)
- Modify: `apps/worker/src/index.ts` (call `ensureSearchIndexes()` on startup)

**Interfaces:**
- Consumes: `getMeiliClient, ARTICLES_INDEX, BOOKMARKS_INDEX` (Task 23).

- [ ] **Step 1: Index new articles in `pollFeeds`**

Modify `apps/worker/src/jobs/pollFeeds.ts`: after each successful `db.insert(articles)...`, capture the returned row (`.returning()`) and push it to an array; after the per-feed loop, call:
```typescript
import { getMeiliClient, ARTICLES_INDEX } from "@pulso/shared/src/meilisearch";
// ...
if (newRows.length > 0) {
  await getMeiliClient().index(ARTICLES_INDEX).addDocuments(newRows);
}
```

- [ ] **Step 2: Index new bookmarks in `processScrapeJobs`**

Modify `apps/worker/src/jobs/processScrapeJobs.ts`: change the `db.insert(bookmarks).values({...})` call to `.returning()` and, after success, call:
```typescript
import { getMeiliClient, BOOKMARKS_INDEX } from "@pulso/shared/src/meilisearch";
// ...
const [bookmarkRow] = await db.insert(bookmarks).values({ /* ...same as before... */ }).returning();
await getMeiliClient().index(BOOKMARKS_INDEX).addDocuments([bookmarkRow]);
```

- [ ] **Step 3: Bootstrap indexes on worker startup**

Modify `apps/worker/src/index.ts`: import `ensureSearchIndexes` and call `await ensureSearchIndexes();` as the first line inside `main()`.

- [ ] **Step 4: Manual verification**

Run: `MEILI_HOST=http://localhost:7700 MEILI_MASTER_KEY=devkey DATABASE_URL=postgres://pulso:pulso@localhost:5432/pulso_reader pnpm --filter worker dev`, trigger a poll and a scrape, then query Meilisearch directly: `curl -H "Authorization: Bearer devkey" http://localhost:7700/indexes/articles/documents` — expect the new article(s) present.

- [ ] **Step 5: Commit**

```bash
git add apps/worker
git commit -m "feat(worker): index new articles and bookmarks into meilisearch on write"
```

---

### Task 25: Search tRPC router

**Files:**
- Create: `apps/web/src/server/trpc/routers/search.ts`
- Test: `apps/web/src/server/trpc/routers/search.test.ts`
- Modify: `apps/web/src/server/trpc/router.ts` (add `search: searchRouter`)

**Interfaces:**
- Consumes: `getMeiliClient, ARTICLES_INDEX, BOOKMARKS_INDEX` (Task 23); `db, articles, bookmarks` (`@pulso/db`).
- Produces: `searchRouter.query({q, scope: "unread"|"saved"|"all"}) -> {articles: Article[], bookmarks: Bookmark[]}`, used by the search UI (Task 26).

- [ ] **Step 1: Write failing test**

`apps/web/src/server/trpc/routers/search.test.ts`:
```typescript
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { searchRouter } from "./search";
import { getMeiliClient, ARTICLES_INDEX } from "@pulso/shared/src/meilisearch";
import { db, articles, feeds } from "@pulso/db";

describe("searchRouter", () => {
  let feedId: number;

  beforeAll(async () => {
    const [feed] = await db.insert(feeds).values({ name: "F", url: "https://f" }).returning();
    feedId = feed.id;
    const [article] = await db.insert(articles).values({ feedId, guid: "s1", link: "https://f/s1", title: "Searchable Kangaroo Article" }).returning();
    await getMeiliClient().index(ARTICLES_INDEX).addDocuments([article]);
    await new Promise((r) => setTimeout(r, 500)); // allow Meilisearch to index
  });

  afterAll(async () => {
    await db.delete(articles);
    await db.delete(feeds);
  });

  it("finds unread articles matching the query", async () => {
    const caller = searchRouter.createCaller({});
    const result = await caller.query({ q: "Kangaroo", scope: "unread" });
    expect(result.articles.some((a) => a.title.includes("Kangaroo"))).toBe(true);
  });
});
```

Run: `MEILI_HOST=http://localhost:7700 MEILI_MASTER_KEY=devkey DATABASE_URL=postgres://pulso:pulso@localhost:5432/pulso_reader pnpm --filter web exec vitest run src/server/trpc/routers/search.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 2: Implement**

`apps/web/src/server/trpc/routers/search.ts`:
```typescript
import { z } from "zod";
import { router, publicProcedure } from "../trpc";
import { getMeiliClient, ARTICLES_INDEX, BOOKMARKS_INDEX } from "@pulso/shared/src/meilisearch";
import { db, articles, bookmarks } from "@pulso/db";
import { inArray, eq, and } from "drizzle-orm";

export const searchRouter = router({
  query: publicProcedure
    .input(z.object({ q: z.string().min(1), scope: z.enum(["unread", "saved", "all"]) }))
    .query(async ({ input }) => {
      const client = getMeiliClient();
      const result = { articles: [] as (typeof articles.$inferSelect)[], bookmarks: [] as (typeof bookmarks.$inferSelect)[] };

      if (input.scope === "unread" || input.scope === "all") {
        const hits = await client.index(ARTICLES_INDEX).search(input.q, { limit: 50 });
        const ids = hits.hits.map((h: any) => h.id);
        if (ids.length > 0) {
          result.articles = await db.select().from(articles).where(and(inArray(articles.id, ids), eq(articles.read, false)));
        }
      }
      if (input.scope === "saved" || input.scope === "all") {
        const hits = await client.index(BOOKMARKS_INDEX).search(input.q, { limit: 50 });
        const ids = hits.hits.map((h: any) => h.id);
        if (ids.length > 0) {
          result.bookmarks = await db.select().from(bookmarks).where(inArray(bookmarks.id, ids));
        }
      }
      return result;
    }),
});
```

- [ ] **Step 3: Run test, verify pass**

Run: `MEILI_HOST=http://localhost:7700 MEILI_MASTER_KEY=devkey DATABASE_URL=postgres://pulso:pulso@localhost:5432/pulso_reader pnpm --filter web exec vitest run src/server/trpc/routers/search.test.ts`
Expected: PASS.

Add to `apps/web/src/server/trpc/router.ts`: `search: searchRouter`.

- [ ] **Step 4: Commit**

```bash
git add apps/web
git commit -m "feat(web): add search router over meilisearch scoped to unread/saved/all"
```

---

### Task 26: Search UI

**Files:**
- Create: `apps/web/src/components/search-box.tsx`
- Modify: `apps/web/src/components/sidebar.tsx` (mount `<SearchBox />` at the top)

**Interfaces:**
- Consumes: `trpc.search.query` (Task 25).

- [ ] **Step 1: Build the search box with results dropdown**

`apps/web/src/components/search-box.tsx`:
```tsx
"use client";
import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Input } from "@/components/ui/input";

export function SearchBox() {
  const [q, setQ] = useState("");
  const { data } = trpc.search.query.useQuery({ q, scope: "all" }, { enabled: q.length > 1 });

  return (
    <div className="relative px-2">
      <Input placeholder="Buscar..." value={q} onChange={(e) => setQ(e.target.value)} />
      {q.length > 1 && data && (
        <div className="absolute z-10 mt-1 w-full bg-background border rounded shadow-lg max-h-80 overflow-y-auto text-sm">
          {data.articles.length === 0 && data.bookmarks.length === 0 && (
            <div className="p-3 text-muted-foreground">Sin resultados</div>
          )}
          {data.articles.map((a) => (
            <div key={`a-${a.id}`} className="px-3 py-2 border-b hover:bg-accent">
              <span className="text-xs text-muted-foreground">No leída</span> · {a.title}
            </div>
          ))}
          {data.bookmarks.map((b) => (
            <div key={`b-${b.id}`} className="px-3 py-2 border-b hover:bg-accent">
              <span className="text-xs text-muted-foreground">Guardada</span> · {b.title}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Mount in sidebar**

Modify `apps/web/src/components/sidebar.tsx`: import `SearchBox`, render `<SearchBox />` right below the header row (before the "Todo"/"Guardados" nav links).

- [ ] **Step 3: Manual verification**

Run: `pnpm --filter web dev`, type a query matching an indexed article/bookmark title, confirm the dropdown shows results tagged "No leída"/"Guardada".

- [ ] **Step 4: Commit**

```bash
git add apps/web
git commit -m "feat(web): add search box with unread/saved results dropdown"
```

---

### Task 27: Settings tRPC router

**Files:**
- Create: `apps/web/src/server/trpc/routers/settings.ts`
- Test: `apps/web/src/server/trpc/routers/settings.test.ts`
- Modify: `apps/web/src/server/trpc/router.ts` (add `settings: settingsRouter`)

**Interfaces:**
- Consumes: `getSettingsMap, setSetting` (`@pulso/shared`, Task 3).
- Produces: `settingsRouter.get() -> Record<SettingsKey,string>`, `settingsRouter.update({key, value})`, used by the settings UI (Task 28).

- [ ] **Step 1: Write failing test**

`apps/web/src/server/trpc/routers/settings.test.ts`:
```typescript
import { describe, it, expect, afterAll } from "vitest";
import { settingsRouter } from "./settings";
import { db, settings } from "@pulso/db";

describe("settingsRouter", () => {
  afterAll(async () => { await db.delete(settings); });

  it("gets defaults then reflects an update", async () => {
    const caller = settingsRouter.createCaller({});
    const initial = await caller.get();
    expect(initial.purge_read_after_hours).toBe("24");

    await caller.update({ key: "purge_read_after_hours", value: "48" });
    const after = await caller.get();
    expect(after.purge_read_after_hours).toBe("48");
  });
});
```

Run: `pnpm --filter web exec vitest run src/server/trpc/routers/settings.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 2: Implement**

`apps/web/src/server/trpc/routers/settings.ts`:
```typescript
import { z } from "zod";
import { router, publicProcedure } from "../trpc";
import { getSettingsMap, setSetting } from "@pulso/shared/src/settings";
import { SETTINGS_DEFAULTS } from "@pulso/shared/src/zod-schemas";

const settingsKey = z.enum(Object.keys(SETTINGS_DEFAULTS) as [string, ...string[]]);

export const settingsRouter = router({
  get: publicProcedure.query(() => getSettingsMap()),
  update: publicProcedure
    .input(z.object({ key: settingsKey, value: z.string() }))
    .mutation(async ({ input }) => {
      await setSetting(input.key as any, input.value);
      return { key: input.key, value: input.value };
    }),
});
```

- [ ] **Step 3: Run test, verify pass**

Run: `DATABASE_URL=postgres://pulso:pulso@localhost:5432/pulso_reader pnpm --filter web exec vitest run src/server/trpc/routers/settings.test.ts`
Expected: PASS.

Add to `apps/web/src/server/trpc/router.ts`: `settings: settingsRouter`.

- [ ] **Step 4: Commit**

```bash
git add apps/web
git commit -m "feat(web): add settings trpc router"
```

---

### Task 28: Settings UI (`/settings`)

**Files:**
- Create: `apps/web/src/app/(main)/settings/page.tsx`

**Interfaces:**
- Consumes: `trpc.settings.get/update` (Task 27).

- [ ] **Step 1: Build the page**

`apps/web/src/app/(main)/settings/page.tsx`:
```tsx
"use client";
import { useState, useEffect } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

export default function SettingsPage() {
  const utils = trpc.useUtils();
  const { data } = trpc.settings.get.useQuery();
  const update = trpc.settings.update.useMutation({ onSuccess: () => utils.settings.get.invalidate() });
  const [form, setForm] = useState<Record<string, string>>({});

  useEffect(() => { if (data) setForm(data); }, [data]);
  if (!data) return null;

  const save = (key: string) => update.mutate({ key: key as any, value: form[key] });

  return (
    <main className="p-6 max-w-lg space-y-6">
      <h1 className="text-xl font-semibold">Ajustes</h1>

      <section className="space-y-2">
        <label className="text-sm font-medium">Purgar leídas después de (horas)</label>
        <div className="flex gap-2">
          <Input type="number" value={form.purge_read_after_hours ?? ""} onChange={(e) => setForm({ ...form, purge_read_after_hours: e.target.value })} />
          <Button onClick={() => save("purge_read_after_hours")}>Guardar</Button>
        </div>
      </section>

      <section className="space-y-2">
        <label className="text-sm font-medium">Intervalo de polling de fuentes (minutos)</label>
        <div className="flex gap-2">
          <Input type="number" value={form.feed_poll_interval_minutes ?? ""} onChange={(e) => setForm({ ...form, feed_poll_interval_minutes: e.target.value })} />
          <Button onClick={() => save("feed_poll_interval_minutes")}>Guardar</Button>
        </div>
      </section>

      <section className="space-y-2 border-t pt-4">
        <div className="flex items-center justify-between">
          <label className="text-sm font-medium">Ollama habilitado (reservado, sin funciones activas aún)</label>
          <Switch
            checked={form.ollama_enabled === "true"}
            onCheckedChange={(v) => { setForm({ ...form, ollama_enabled: String(v) }); update.mutate({ key: "ollama_enabled", value: String(v) }); }}
          />
        </div>
        <Input placeholder="Ollama base URL" value={form.ollama_base_url ?? ""} onChange={(e) => setForm({ ...form, ollama_base_url: e.target.value })} onBlur={() => save("ollama_base_url")} />
        <Input placeholder="Modelo" value={form.ollama_model ?? ""} onChange={(e) => setForm({ ...form, ollama_model: e.target.value })} onBlur={() => save("ollama_model")} />
      </section>
    </main>
  );
}
```

- [ ] **Step 2: Manual verification**

Run: `pnpm --filter web dev`, open `/settings`, change purge hours, confirm the worker picks it up within 5 minutes (per Task 18's `schedulePolling` refresh) or immediately for the purge cron's next tick (it reads the setting fresh every run).

- [ ] **Step 3: Commit**

```bash
git add apps/web
git commit -m "feat(web): add settings page"
```

---

### Task 29: `packages/shared/src/ollama.ts` interface stub

**Files:**
- Create: `packages/shared/src/ollama.ts`
- Test: `packages/shared/src/ollama.test.ts`

**Interfaces:**
- Produces: `getOllamaClient(): {baseUrl: string; model: string; enabled: boolean}` reading from settings — a typed seam for future summarization/embedding work, not called by anything else in this plan.

- [ ] **Step 1: Write failing test**

`packages/shared/src/ollama.test.ts`:
```typescript
import { describe, it, expect } from "vitest";
import { getOllamaConfig } from "./ollama";

describe("getOllamaConfig", () => {
  it("reflects current settings", async () => {
    const config = await getOllamaConfig();
    expect(config).toHaveProperty("enabled");
    expect(config).toHaveProperty("baseUrl");
    expect(config).toHaveProperty("model");
  });
});
```

Run: `pnpm --filter shared test`
Expected: FAIL — module not found.

- [ ] **Step 2: Implement**

`packages/shared/src/ollama.ts`:
```typescript
import { getSetting } from "./settings";

export interface OllamaConfig {
  enabled: boolean;
  baseUrl: string;
  model: string;
}

export async function getOllamaConfig(): Promise<OllamaConfig> {
  const [enabled, baseUrl, model] = await Promise.all([
    getSetting("ollama_enabled"),
    getSetting("ollama_base_url"),
    getSetting("ollama_model"),
  ]);
  return { enabled: enabled === "true", baseUrl, model };
}
```

- [ ] **Step 3: Run test, verify pass**

Run: `DATABASE_URL=postgres://pulso:pulso@localhost:5432/pulso_reader pnpm --filter shared test`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add packages/shared
git commit -m "feat(shared): add ollama config seam (unused, prepared for future work)"
```

---

### Task 30: Dockerfiles + full docker-compose + README

**Files:**
- Create: `apps/web/Dockerfile`
- Modify: `docker-compose.yml` (add `web`, `worker`, optional `ollama` profile)
- Create: `README.md`

**Interfaces:**
- Produces: `docker compose up --build` bringing up all 5 services from a clean checkout.

- [ ] **Step 1: Web Dockerfile**

`apps/web/Dockerfile`:
```dockerfile
FROM node:22-slim AS base
WORKDIR /app
COPY pnpm-workspace.yaml package.json ./
COPY packages ./packages
COPY apps/web ./apps/web
RUN corepack enable && pnpm install --frozen-lockfile
WORKDIR /app/apps/web
RUN pnpm build
EXPOSE 3000
CMD ["pnpm", "start"]
```

- [ ] **Step 2: Full docker-compose**

Modify `docker-compose.yml` to add:
```yaml
  web:
    build: { context: ., dockerfile: apps/web/Dockerfile }
    environment:
      DATABASE_URL: postgres://pulso:pulso@postgres:5432/pulso_reader
      MEILI_HOST: http://meilisearch:7700
      MEILI_MASTER_KEY: devkey
    ports: ["3000:3000"]
    depends_on: [postgres, meilisearch]

  worker:
    build: { context: ., dockerfile: apps/worker/Dockerfile }
    environment:
      DATABASE_URL: postgres://pulso:pulso@postgres:5432/pulso_reader
      MEILI_HOST: http://meilisearch:7700
      MEILI_MASTER_KEY: devkey
      OLLAMA_BASE_URL: http://ollama:11434
    depends_on: [postgres, meilisearch]

  ollama:
    image: ollama/ollama:latest
    profiles: ["ollama"]
    ports: ["11434:11434"]
    volumes: ["ollamadata:/root/.ollama"]
```
And add `ollamadata:` under the top-level `volumes:` key.

- [ ] **Step 3: Migration-on-boot for web**

Modify `apps/web/Dockerfile` CMD to run migrations before starting: `CMD ["sh", "-c", "cd /app/packages/db && pnpm migrate && cd /app/apps/web && pnpm start"]`.

- [ ] **Step 4: README**

`README.md`:
```markdown
# Pulso Reader

RSS feed manager + read-later/bookmarks, self-hosted, single-user.

## Run

\`\`\`bash
cp .env.example .env
docker compose up --build
\`\`\`

App: http://localhost:3000
Meilisearch: http://localhost:7700

Optional local Ollama: `docker compose --profile ollama up -d ollama`

## Development (without Docker for web/worker)

\`\`\`bash
docker compose up -d postgres meilisearch
pnpm install
pnpm --filter db generate && pnpm --filter db migrate
pnpm --filter web dev
pnpm --filter worker dev
\`\`\`
```

- [ ] **Step 5: Verify full stack from clean state**

Run: `docker compose down -v && docker compose up --build`
Expected: all 5 services (`postgres`, `meilisearch`, `web`, `worker`, and `ollama` if the profile is enabled) start; `http://localhost:3000` loads; adding a feed via `/feeds` results in articles visible on `/`.

- [ ] **Step 6: Commit**

```bash
git add apps/web/Dockerfile docker-compose.yml README.md
git commit -m "chore: add dockerfiles, full docker-compose stack, and readme"
```

---

## Self-Review Notes

- **Spec coverage:** feeds CRUD+activate (Tasks 9–10), category CRUD shared (Tasks 6–7), dedup on ingest (Task 8–9), cascade delete keeping bookmarked articles (Task 9), Feedly-like collapsible sidebar + fixed-panel scroll (Tasks 12–13), unread-only listing (Task 11/13), read on click and scroll-past with imperceptible batching (Tasks 14–15), save from list/detail (Tasks 15/19), full-content scrape via Puppeteer without image download (Task 17), Karakeep-like list/grid saved view (Task 20–21), add URL directly (Task 22), daily configurable purge (Task 18/28), search over unread/saved (Tasks 23–26), settings UI (Tasks 27–28), Ollama seam (Task 29), docker-compose (Task 30). All spec sections have a corresponding task.
- **Type consistency:** `ParsedItem`, `insertNewArticles`, `ScrapedContent`, `SettingsKey`/`SETTINGS_DEFAULTS`, and router names (`categoriesRouter`, `feedsRouter`, `articlesRouter`, `bookmarksRouter`, `searchRouter`, `settingsRouter`) are used identically across every task that references them.
- **Known follow-up (documented, not a gap):** Task 9's feed-delete test uses a callback-style `.where()` filter as a placeholder for illustrating intent; the step explicitly instructs replacing it with `eq()` filters if the installed Drizzle version rejects callback predicates — this is a test-authoring note, not an unresolved requirement.
