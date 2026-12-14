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
