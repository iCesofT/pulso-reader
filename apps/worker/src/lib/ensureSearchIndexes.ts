import { getMeiliClient, ARTICLES_INDEX, BOOKMARKS_INDEX } from "@pulso/shared/src/meilisearch";

export async function ensureSearchIndexes(): Promise<void> {
  const client = getMeiliClient();
  await client.createIndex(ARTICLES_INDEX, { primaryKey: "id" }).catch(() => {});
  await client.createIndex(BOOKMARKS_INDEX, { primaryKey: "id" }).catch(() => {});
  await client.index(ARTICLES_INDEX).updateSearchableAttributes(["title", "summaryHtml"]);
  await client.index(BOOKMARKS_INDEX).updateSearchableAttributes(["title", "contentText", "excerpt", "tags"]);
  await client.index(BOOKMARKS_INDEX).updateFilterableAttributes(["tags"]);
}
