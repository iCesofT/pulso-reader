# Tags en bookmarks — diseño corto

## Intención
Poder etiquetar las páginas que se añaden directamente (bookmarks) con tags libres, por ejemplo "herramientas", y buscar/filtrar por ellos. Las categorías siguen siendo solo para las fuentes RSS. Un tag "herramientas" agrupa enlaces a software que conviene tener en cuenta.

## Objetivos
- Varios tags por bookmark.
- Tags sugeridos automáticamente por Ollama al guardar la página.
- Edición manual de tags: al añadir la URL y en el detalle del bookmark.
- Filtro por tag en la lista de guardados, y búsqueda en Meilisearch que también cubra los tags.

## No objetivos
- Tags en artículos de feeds.
- Pantalla de gestión, renombrado o fusión de tags.
- Cambiar el comportamiento de las categorías.

## Antiobjetivos
- Que un fallo de Ollama o su ausencia impida guardar un bookmark.
- Tags duplicados por variantes ("herramienta", "herramientas", "tools").

## Enfoques considerados
- A. Tablas `tags` + `bookmark_tags`: permite gestionar tags, pero cuesta más migración y código. Descartado por ahora.
- B. Columna `tags text[]` en `bookmarks`: elegido. Una migración de una columna, filtro simple. Renombrar un tag exige un `UPDATE` masivo, aceptable en uso personal. Migrar a A después no pierde datos.
- C. Solo manual: no cubre la detección automática.

## Diseño (decisiones del usuario)
- `bookmarks.tags text[] not null default '{}'` con índice GIN.
- El tag se guarda normalizado: minúsculas y sin espacios sobrantes.
- Tras scrapear, el worker llama a Ollama para pedir de 3 a 5 tags y les pasa la lista de tags ya existentes para que los reutilice. Los aplica sin confirmación.
- Si Ollama falla o no está configurado, el bookmark se guarda sin tags y el error se registra.
- Los tags se editan en el detalle del bookmark y se pueden fijar al añadir la URL.
- `tags` se añade como atributo filtrable en Meilisearch. La lista de tags para el filtro sale de las facetas de Meilisearch.

## Decisiones mías (a revisar)
- Normalización de tags a minúsculas.
- Máximo de 5 tags aplicados por el LLM.
- El filtro por tag convive con el de categoría en la lista de guardados.

## Para quien lo construya
- Modelo, prompt y timeout de Ollama: reutilizar `getOllamaConfig` de `packages/shared`.
- Forma exacta de la UI del editor de tags.
- Si `saveFromUrl` y `importCsv` aceptan tags o solo la edición posterior (propuesta: `saveFromUrl` sí, CSV con columna opcional `tags`).
- Reindexar los bookmarks existentes en Meilisearch tras añadir el atributo filtrable.
