import { db, categories } from "@pulso/db";
import { slugify } from "./routers/categories";

/** Maps category names (case-insensitive) to ids, creating missing ones. */
export async function categoryIdsByName(names: string[]): Promise<Map<string, number>> {
  const all = await db.select().from(categories);
  const map = new Map(all.map((c) => [c.name.toLowerCase(), c.id]));
  for (const name of new Set(names.filter(Boolean))) {
    if (map.has(name.toLowerCase())) continue;
    const [row] = await db.insert(categories).values({ name, slug: slugify(name) }).onConflictDoNothing().returning();
    if (row) map.set(name.toLowerCase(), row.id);
  }
  return map;
}
