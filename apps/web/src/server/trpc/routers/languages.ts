import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { router, publicProcedure } from "../trpc";
import { languageInput } from "@pulso/shared/src/zod-schemas";
import { db, languages } from "@pulso/db";
import { eq } from "drizzle-orm";

export const languagesRouter = router({
  list: publicProcedure.query(() => db.select().from(languages).orderBy(languages.name)),

  create: publicProcedure.input(languageInput).mutation(async ({ input }) => {
    const [row] = await db
      .insert(languages)
      .values({ code: input.code, name: input.name })
      .onConflictDoNothing()
      .returning();
    if (!row) {
      throw new TRPCError({ code: "BAD_REQUEST", message: `Language code "${input.code}" already exists` });
    }
    return row;
  }),

  setEnabled: publicProcedure
    .input(z.object({ code: z.string(), enabled: z.boolean() }))
    .mutation(async ({ input }) => {
      const [row] = await db.update(languages).set({ enabled: input.enabled }).where(eq(languages.code, input.code)).returning();
      return row;
    }),
});
