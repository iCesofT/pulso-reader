import { Meilisearch } from "meilisearch";

export const ARTICLES_INDEX = "articles";
export const BOOKMARKS_INDEX = "bookmarks";

let client: Meilisearch | null = null;

export function getMeiliClient(): Meilisearch {
  if (!client) {
    client = new Meilisearch({
      host: process.env.MEILI_HOST ?? "http://localhost:7700",
      apiKey: process.env.MEILI_MASTER_KEY,
    });
  }
  return client;
}
