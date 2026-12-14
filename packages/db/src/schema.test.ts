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
