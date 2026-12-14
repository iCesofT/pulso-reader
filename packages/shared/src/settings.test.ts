import { describe, it, expect } from "vitest";
import { getSetting } from "./settings";
import { db, settings } from "@pulso/db";
import { eq } from "drizzle-orm";

describe("getSetting", () => {
  it("returns the default when the key is not in the db", async () => {
    // This runs against a shared-but-isolated _test database, not an empty
    // table — another test file (apps/web's settings.test.ts) legitimately
    // writes "48" to this exact key. Delete our own key first so this
    // assertion doesn't depend on exclusive ownership of the settings table.
    await db.delete(settings).where(eq(settings.key, "purge_read_after_hours"));
    const value = await getSetting("purge_read_after_hours");
    expect(value).toBe("24");
  });
});
