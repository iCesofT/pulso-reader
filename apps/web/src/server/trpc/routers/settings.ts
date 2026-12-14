import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { router, publicProcedure } from "../trpc";
import { getSettingsMap, setSetting } from "@pulso/shared/src/settings";
import { SETTINGS_DEFAULTS } from "@pulso/shared/src/zod-schemas";

const settingsKey = z.enum(Object.keys(SETTINGS_DEFAULTS) as [string, ...string[]]);

// These two keys are read as numbers by apps/worker (purgeRead.ts's threshold
// math, index.ts's cron.schedule interval) with no validation on that side —
// an empty string parses to 0 (arms an immediate delete-everything-read
// purge) and a non-numeric value parses to NaN (throws inside cron.schedule,
// potentially crashing the worker). Reject bad values here instead.
const NUMERIC_KEYS = new Set(["purge_read_after_hours", "feed_poll_interval_minutes"]);

function isPositiveInteger(value: string): boolean {
  return /^\d+$/.test(value) && Number(value) > 0;
}

export const settingsRouter = router({
  get: publicProcedure.query(() => getSettingsMap()),
  update: publicProcedure
    .input(z.object({ key: settingsKey, value: z.string() }))
    .mutation(async ({ input }) => {
      if (NUMERIC_KEYS.has(input.key) && !isPositiveInteger(input.value)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `${input.key} must be a positive integer, got: "${input.value}"`,
        });
      }
      await setSetting(input.key as any, input.value);
      return { key: input.key, value: input.value };
    }),
});
