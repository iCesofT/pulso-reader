import { z } from "zod";
import { router, publicProcedure } from "../trpc";
import { categoryInput } from "@pulso/shared/src/zod-schemas";
import { db, categories } from "@pulso/db";
import { eq } from "drizzle-orm";

export function slugify(name: string): string {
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
