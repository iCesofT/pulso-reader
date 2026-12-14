# Tags en bookmarks — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Etiquetar bookmarks con tags libres (sugeridos por Ollama o manuales) y filtrar/buscar por ellos.

**Architecture:** Columna `text[]` en `bookmarks` (y en `scrape_jobs` para llevar los tags manuales hasta el worker). Un normalizador compartido garantiza minúsculas, sin duplicados y máximo de longitud. El worker mezcla tags manuales con los sugeridos por Ollama tras scrapear. Meilisearch indexa `tags` como buscable y filtrable.

**Tech Stack:** Drizzle + Postgres, tRPC, Next.js, Meilisearch, Ollama (`/api/generate`), vitest.

**Spec:** `docs/superpowers/specs/2026-11-24-bookmark-tags-design.md`

## Global Constraints

- Tags solo en `bookmarks`; no tocar artículos ni categorías.
- Tags normalizados: `trim` + minúsculas, sin vacíos ni duplicados, máximo 40 caracteres cada uno.
- El LLM aplica como máximo 5 tags. Los manuales no tienen ese tope.
- Un fallo de Ollama, o `ollama_enabled !== "true"`, nunca impide guardar el bookmark.
- Tests con vitest; las pruebas de DB usan la DB `pulso_reader_test` (ver scripts `test` de cada paquete).
- UI en español, componentes existentes (`Input`, `Button`, `Badge` de `components/ui`).

## Review Focus

- Tag con mayúsculas, espacios o duplicado (`" IA "`, `"ia"`): se guarda una sola vez como `"ia"`.
- Tag vacío o solo espacios: se descarta.
- Ollama devuelve texto no JSON o un JSON que no es lista de strings: resultado `[]`, sin excepción.
- Ollama devuelve más de 5 tags: se aplican 5.
- Tag con coma o caracteres raros en CSV: sobrevive al export/import (el CSV usa `;` como separador interno de tags; ver Task 4).

---

### Task 1: Esquema, migración y normalizador

**Files:**
- Modify: `packages/db/src/schema.ts` (tablas `bookmarks` y `scrapeJobs`)
- Create: `packages/db/migrations/0005_*.sql` (generada por drizzle-kit)
- Create: `packages/shared/src/tags.ts`
- Test: `packages/shared/src/tags.test.ts`

**Interfaces:**
- Produces: `normalizeTags(tags: string[], max?: number): string[]` en `@pulso/shared/src/tags`; columnas `bookmarks.tags` y `scrapeJobs.tags` (`string[]`, default `[]`, not null).

- [ ] **Step 1: Test `tags.test.ts`** con estos casos:
  - `normalizeTags([" IA ", "ia", "", "  ", "Herramientas"])` → `["ia", "herramientas"]`
  - `normalizeTags(["a","b","c"], 2)` → `["a","b"]`
  - un tag de 60 caracteres se recorta a 40.
- [ ] **Step 2:** `pnpm --filter @pulso/shared test -- tags` → FAIL (módulo inexistente).
- [ ] **Step 3: Implementar `normalizeTags`** en `packages/shared/src/tags.ts`: trim, lowercase, `slice(0, 40)`, descartar vacíos, deduplicar conservando orden, `slice(0, max)` si hay `max`.
- [ ] **Step 4:** el mismo comando → PASS.
- [ ] **Step 5: Esquema.** Añadir `tags: text("tags").array().notNull().default(sql\`'{}'::text[]\`)` a `bookmarks` y a `scrapeJobs`, más `index("bookmarks_tags_idx").using("gin", table.tags)` en `bookmarks` (pasar de objeto a callback de tabla como ya hace `articles`).
- [ ] **Step 6:** `pnpm --filter @pulso/db generate`, revisar que el SQL añade las dos columnas y el índice GIN, y `pnpm --filter @pulso/db migrate` contra la DB de test y la de desarrollo.
- [ ] **Step 7: Commit** `feat(tags): bookmarks.tags column, normalizeTags`.

### Task 2: Sugerencia de tags con Ollama

**Files:**
- Modify: `packages/shared/src/ollama.ts`
- Test: `packages/shared/src/ollama.test.ts`

**Interfaces:**
- Consumes: `normalizeTags` (Task 1), `getOllamaConfig()` existente.
- Produces: `suggestTags(input: { title: string; text: string; existing: string[] }): Promise<string[]>` en `@pulso/shared/src/ollama`. Devuelve `[]` si Ollama está deshabilitado o falla; nunca lanza.

- [ ] **Step 1: Tests** (mockeando `globalThis.fetch` con `vi.spyOn`, y `getSetting` vía settings de test):
  - con `ollama_enabled=true` y respuesta `{ response: "{\"tags\":[\"IA\",\"devops\"]}" }` devuelve `["ia","devops"]`.
  - respuesta con 8 tags → devuelve 5.
  - `response` = `"no es json"` → `[]`.
  - `fetch` rechaza → `[]`.
  - `ollama_enabled=false` → `[]` y `fetch` no se llama.
- [ ] **Step 2:** `pnpm --filter @pulso/shared test -- ollama` → FAIL.
- [ ] **Step 3: Implementar `suggestTags`.** POST a `${baseUrl}/api/generate` con `{ model, prompt, format: "json", stream: false }` y timeout con `AbortSignal.timeout(30_000)`. El prompt (en español) pide de 3 a 5 tags cortos en minúsculas, respuesta `{"tags": [...]}`, indica reutilizar `existing` cuando encajen y usa `title` más los primeros 2000 caracteres de `text`. Parsear con `JSON.parse` dentro de try/catch, validar `Array.isArray(tags)` de strings, aplicar `normalizeTags(tags, 5)`. Cualquier error → `console.error` y `[]`.
- [ ] **Step 4:** mismo comando → PASS.
- [ ] **Step 5: Commit** `feat(tags): suggestTags via Ollama`.

### Task 3: Worker y Meilisearch

**Files:**
- Modify: `apps/worker/src/jobs/processScrapeJobs.ts`
- Modify: `apps/worker/src/lib/ensureSearchIndexes.ts`
- Test: `apps/worker/src/jobs/processScrapeJobs.test.ts` (nuevo)

**Interfaces:**
- Consumes: `suggestTags`, `normalizeTags`, columna `scrapeJobs.tags`.
- Produces: bookmarks creados con `tags = normalizeTags([...job.tags, ...suggested])`; índice Meilisearch con `tags` buscable y filtrable.

- [ ] **Step 1: Test** (mock de `../lib/scraper` y de `@pulso/shared/src/ollama` con `vi.mock`, mock de `getMeiliClient`): un `scrape_job` con `tags: ["Herramientas"]` y `suggestTags` devolviendo `["ia","herramientas"]` produce un bookmark con `tags = ["herramientas","ia"]`. Segundo caso: `suggestTags` devuelve `[]` y el bookmark se guarda con los tags del job. Limpiar `bookmarks` y `scrape_jobs` en `afterAll`.
- [ ] **Step 2:** `pnpm --filter worker test -- processScrapeJobs` → FAIL.
- [ ] **Step 3: Modificar `processScrapeJobs`.** Antes de insertar, obtener `existing` con `select distinct unnest(tags)` sobre `bookmarks` (SQL crudo con `sql` de drizzle), llamar `suggestTags({ title: scraped.title, text: scraped.contentText, existing })`, e insertar `tags: normalizeTags([...job.tags, ...suggested])`. Tras insertar, el `addDocuments([bookmarkRow])` ya incluye `tags`.
- [ ] **Step 4: `ensureSearchIndexes`.** Añadir `"tags"` a `updateSearchableAttributes` de bookmarks y `await client.index(BOOKMARKS_INDEX).updateFilterableAttributes(["tags"])`.
- [ ] **Step 5:** test → PASS. Commit `feat(tags): worker applies LLM + manual tags, index tags`.

### Task 4: API tRPC

**Files:**
- Modify: `packages/shared/src/zod-schemas.ts` (`bookmarkFromUrlInput` añade `tags: z.array(z.string()).max(20).optional()`)
- Modify: `apps/web/src/server/trpc/routers/bookmarks.ts`
- Modify: `apps/web/src/server/trpc/routers/search.ts`
- Test: `apps/web/src/server/trpc/routers/bookmarks.test.ts` (nuevo)

**Interfaces:**
- Consumes: `normalizeTags`.
- Produces, en `bookmarksRouter`:
  - `list` acepta `tag?: string` y filtra con `sql\`${bookmarks.tags} @> ARRAY[${tag}]::text[]\``.
  - `listTags(): Promise<string[]>` (distintos ordenados alfabéticamente, de la DB).
  - `setTags({ id: number, tags: string[] }): Promise<{ id: number; tags: string[] }>`: normaliza, actualiza en DB y reindexa el documento en Meilisearch (fallo de Meilisearch solo se registra, como en `delete`).
  - `saveFromUrl` guarda `tags: normalizeTags(input.tags ?? [])` en `scrape_jobs`.
  - `exportCsv` añade columna `tags` (tags unidos con `;`); `importCsv` lee `r.tags` (separado por `;`) y lo pasa a `scrape_jobs.tags`.
- `search.query`: sin cambios de firma; los tags ya son buscables por Meilisearch (Task 3).

- [ ] **Step 1: Tests** con `bookmarksRouter.createCaller({})` (estilo de `languages.test.ts`), insertando bookmarks directamente con `db`:
  - `setTags({id, tags:[" IA ","ia","Herramientas"]})` devuelve `["ia","herramientas"]`.
  - `list({ tag: "ia" })` devuelve solo los bookmarks con ese tag.
  - `listTags()` devuelve los tags distintos y ordenados.
  - `saveFromUrl({ url, tags: ["Tools"] })` crea un `scrape_job` con `tags = ["tools"]`.
  - `exportCsv` incluye la cabecera `tags` y `ia;herramientas` en la fila; `importCsv` con columna `tags` crea el job con ambos tags.
  - Limpiar tablas en `afterAll`.
- [ ] **Step 2:** `pnpm --filter web test -- bookmarks` → FAIL.
- [ ] **Step 3:** implementar los cambios de la lista Interfaces.
- [ ] **Step 4:** test → PASS. Commit `feat(tags): bookmark tags API (list filter, listTags, setTags, csv)`.

### Task 5: UI

**Files:**
- Create: `apps/web/src/components/tag-input.tsx`
- Modify: `apps/web/src/components/add-url-dialog.tsx`
- Modify: `apps/web/src/components/bookmark-detail.tsx`
- Modify: `apps/web/src/app/(main)/saved/page.tsx`
- Modify: `apps/web/src/components/bookmark-card.tsx` (mostrar chips con `Badge`)

**Interfaces:**
- Consumes: `bookmarks.setTags`, `bookmarks.listTags`, `bookmarks.list({ tag })`, `saveFromUrl({ tags })`.
- Produces: `TagInput({ value: string[]; onChange: (tags: string[]) => void; suggestions?: string[] })`: chips con botón de quitar, campo de texto que añade con Enter o coma, `datalist` con `suggestions`.

- [ ] **Step 1: `TagInput`** como se describe. Sin lógica de normalización propia: el servidor normaliza.
- [ ] **Step 2: `AddUrlDialog`:** estado `tags`, `TagInput` bajo la URL (suggestions = `listTags`), enviar `{ url, tags }` y limpiar al terminar.
- [ ] **Step 3: `BookmarkDetail`:** `TagInput` bajo la URL; `onChange` llama `setTags.mutate({ id, tags })` y, en `onSuccess`, invalida `bookmarks.getById`, `bookmarks.list` y `bookmarks.listTags`.
- [ ] **Step 4: `saved/page.tsx`:** `select` "Todos los tags" junto al de categorías, poblado con `listTags`, que pasa `tag` a `bookmarks.list`.
- [ ] **Step 5: `BookmarkCard`:** prop opcional `tags?: string[]` renderizada como `Badge`s pequeños; la página la pasa desde `b.tags`.
- [ ] **Step 6: Verificar a mano** con `pnpm dev`: añadir una URL con tag "herramientas", ver el tag tras el scrape (y los sugeridos si Ollama está activo), filtrar por él, buscar "herramientas" en el cuadro de búsqueda con ámbito guardados y ver el resultado. Ejecutar `pnpm -r test` y `pnpm --filter web exec tsc --noEmit`.
- [ ] **Step 7: Commit** `feat(tags): tag UI (add dialog, detail editor, filter, chips)`.

## Auto-revisión

- Cobertura del diseño: columna + GIN (T1), LLM con tags existentes y tope 5 (T2/T3), fallo de Ollama inocuo (T2), edición al añadir y en detalle (T5), Meilisearch buscable/filtrable (T3), filtro (T4/T5), CSV opcional (T4).
- Desviación del diseño: la lista de tags para el filtro sale de una consulta a la DB (`listTags`), no de las facetas de Meilisearch. Es una consulta de una línea, no depende de que Meilisearch esté arriba y da el mismo resultado.
- Los bookmarks existentes no tienen tags, así que no hace falta reindexar documentos. Meilisearch reindexa por sí solo al cambiar los atributos buscables.
