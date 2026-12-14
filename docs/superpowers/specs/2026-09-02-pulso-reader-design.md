# Pulso Reader — Diseño

Fecha: 2026-09-02
Estado: Aprobado por usuario, listo para plan de implementación

## 1. Objetivo

Aplicación self-hosted, mono-usuario (sin login), para:

1. Gestionar fuentes RSS (alta/baja/edición/listado/activar-desactivar), organizadas por categorías, con lectura estilo Feedly (sidebar izquierda colapsable fija, listado central con scroll propio, solo no leídas, marcado de leído por click o por scroll).
2. Guardar noticias o páginas sueltas por URL con contenido completo descargado (estilo Karakeep: vista lista o tarjetas con imagen).
3. Buscar sobre noticias no leídas y sobre guardados, vía Meilisearch.
4. Purga automática diaria (configurable) de noticias leídas no guardadas.
5. Punto de extensión opcional para Ollama (análisis/tags de guardados) — no bloquea el MVP.

## 2. Decisiones de alcance (de la fase de preguntas)

- Mono-usuario, sin autenticación.
- Ollama: solo se deja preparada la interfaz (`packages/shared` cliente + `settings.ollama_*`); ninguna función concreta se implementa en el MVP.
- Polling de feeds y purga de leídas: cron interno en un contenedor `worker` separado del `web` (no cron externo, no in-process en Next.js).
- Scraping de guardados (Puppeteer): se extrae contenido principal (readability) a HTML limpio + texto; las imágenes se referencian por su URL remota original, no se descargan a almacenamiento local.
- Marcado de leído por scroll: cuando el artículo sale por la parte superior del viewport (scroll-past), no por tiempo visible.
- Categorías: una única tabla compartida entre fuentes RSS y bookmarks/guardados (sirven como carpetas/tags en ambos).
- Configuración (intervalo de purga, intervalo de polling, ajustes de Ollama): tabla `settings` editable desde una pantalla `/settings`, sin necesidad de reiniciar contenedores.
- UI: Tailwind CSS + shadcn/ui.

## 3. Arquitectura

```
docker-compose.yml
├── web          Next.js (App Router) + tRPC + UI
├── worker       Node, cron interno (node-cron)
├── postgres     datos relacionales
├── meilisearch  búsqueda full-text
└── ollama       opcional (perfil docker-compose separado; o apuntar a instancia externa vía OLLAMA_BASE_URL)
```

Monorepo pnpm workspaces:

```
apps/web/         Next.js: app/, componentes UI, routers tRPC
apps/worker/      jobs: poll-feeds, purge-read, scrape-saved, index-search
packages/db/      schema Drizzle + migraciones (drizzle-kit)
packages/shared/  zod schemas, tipos compartidos, cliente Meilisearch, cliente Ollama
```

`web` y `worker` comparten `packages/db` (mismo schema Drizzle, misma conexión Postgres) y `packages/shared` (tipos, validación).

Separar `web` de `worker` evita que el scraping con Puppeteer (pesado, puede colgar) bloquee el servidor de la aplicación, y da un lugar natural para los procesos en segundo plano que pide el enunciado (purga diaria, polling).

## 4. Modelo de datos (Drizzle / Postgres)

```
categories
  id, name, slug, created_at

feeds
  id, name, url, category_id -> categories, active (bool),
  last_fetched_at, favicon_url, error_count, last_error, created_at

articles                       -- contenido tal cual viene del FEED
  id, feed_id -> feeds (nullable tras baja de fuente si bookmarked),
  guid, link, unique(feed_id, guid),
  title, author, summary_html, published_at, fetched_at,
  read (bool, default false), read_at,
  bookmarked (bool, default false),
  category_id -> categories   -- denormalizado desde feed, para filtrar

bookmarks                      -- contenido COMPLETO descargado (Puppeteer)
  id, source_article_id -> articles (nullable; null si viene de URL suelta),
  url, title, content_html, content_text, excerpt,
  site_name, favicon_url, lead_image_url,
  category_id -> categories (nullable),
  scraped_at, created_at

scrape_jobs                    -- cola simple de trabajos de scraping
  id, url, article_id (nullable), status (pending|done|failed), error, created_at

settings
  key (pk), value, updated_at
  -- keys: purge_read_after_hours, feed_poll_interval_minutes,
  --       ollama_enabled, ollama_base_url, ollama_model
```

Notas de diseño:

- `articles` y `bookmarks` son entidades separadas porque su contenido (resumen del feed vs. contenido completo) y su ciclo de vida (uno se purga, el otro no) son distintos. Guardar un artículo no lo mueve: marca `articles.bookmarked = true` (lo protege de la purga) y crea su fila en `bookmarks` con el contenido completo.
- Dedup de artículos: índice único `(feed_id, guid)`; si el feed no trae `guid`, se usa `link` como `guid`.
- Baja de una fuente: se borran sus `articles` con `bookmarked = false`; los `bookmarked = true` quedan con `feed_id = null` (huérfanos, siguen visibles en Guardados).

## 5. Flujos principales

**Alta de fuente**: formulario (nombre, URL, categoría) → `feeds.create` (tRPC) → valida parseando el RSS → inserta `feeds` → fetch inicial inmediato (worker) → inserta `articles` dedupeados.

**Baja de fuente**: `feeds.delete` → transacción: borra `articles` no guardados de esa fuente, desvincula (`feed_id = null`) los guardados, borra el `feeds`.

**Polling periódico** (worker, intervalo = `settings.feed_poll_interval_minutes`): por cada feed activo, fetch + parse + dedup + insert, try/catch individual (un feed roto no detiene el resto), actualiza `last_fetched_at` / `error_count` / `last_error`.

**Listado de no leídos**: tRPC query `articles.listUnread({categoryId?, feedId?, cursor})`, infinite scroll, `read = false`, orden `published_at desc`. Muestra fuente, título, "hace X" (date-fns).

**Marcar leído**:
- Click en el artículo → abre panel de detalle (renderiza `summary_html` sanitizado) → `articles.markRead` inmediato.
- Scroll-past → `IntersectionObserver` por item; cuando el borde inferior del item cruza por encima del viewport, se marca. Para que sea imperceptible: actualización optimista en cliente (se retira de la lista local sin refetch) + mutations agrupadas (debounce ~2s, una sola llamada tRPC con array de ids), evitando una petición de red por artículo.

**Guardar (bookmark)**: desde listado o detalle → `bookmarks.saveFromArticle(articleId)` o `bookmarks.saveFromUrl(url)` → marca `articles.bookmarked = true` si aplica → inserta `scrape_jobs` → worker Puppeteer procesa (readability → HTML limpio + texto) → inserta `bookmarks` → indexa en Meilisearch.

**Purga diaria** (worker, cron, `settings.purge_read_after_hours`): `DELETE FROM articles WHERE read = true AND bookmarked = false AND read_at < now() - interval`.

**Búsqueda**: `search.query(q, scope: 'unread' | 'saved' | 'all')` → Meilisearch (índices `articles` y `bookmarks` separados) → resuelve ids contra Postgres para render.

**Manejo de errores**: URL de fuente inválida en alta → error en el formulario, no se crea nada. Fallos de polling → se registran en el propio `feeds` (badge de error en sidebar), no interrumpen el resto. Fallos de scrape → `scrape_jobs.status = 'failed'`, reintentable manualmente desde la UI del bookmark.

## 6. UI

- Layout principal: sidebar izquierda fija y colapsable (estado en localStorage) con buscador, contador global de no leídos, categorías expandibles → fuentes (con contador y badge de error), sección "Guardados", accesos a gestión de fuentes/categorías/ajustes.
- Panel central: lista de artículos con scroll propio (la sidebar no se mueve). Click abre detalle (mismo layout de 3 columnas en desktop, overlay en pantallas estrechas), con contenido del feed sanitizado (DOMPurify/rehype-sanitize) y acciones marcar-leído/guardar.
- `/saved`: alterna vista lista / vista tarjetas con imagen (grid), filtro por categoría, buscador propio; abre el contenido completo descargado.
- `/feeds`, `/categories`, `/settings`: CRUD estándar (tabla + diálogo) con shadcn/ui, toggle activo/inactivo en fuentes.
- Stack: Tailwind CSS + shadcn/ui, `date-fns` para fechas relativas. Sin virtualización de listas en el MVP (paginación/infinite-scroll basta; se añade `@tanstack/react-virtual` solo si hiciera falta).

## 7. Testing

- Unit (Vitest): dedup de feeds, cálculo de purga, sanitización de HTML.
- Integración: routers tRPC contra Postgres de test (DB docker efímera), cubriendo CRUD de feeds/categorías, marcar-leído + purga, guardar bookmark.
- Jobs del worker como funciones puras, invocables en test sin depender del cron real.
- E2E (Playwright): opcional, fase posterior — alta de fuente → aparece artículo → marcar leído → guardar → aparece en `/saved`.

## 8. Fuera de alcance (MVP)

- Multi-usuario / autenticación.
- Funciones concretas de Ollama (resumen, tags, búsqueda semántica) — solo la interfaz queda preparada.
- Descarga/almacenamiento local de imágenes de bookmarks.
- Virtualización de listas, notificaciones push, apps móviles nativas.
