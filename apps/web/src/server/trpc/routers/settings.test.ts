import { describe, it, expect, afterAll } from "vitest";
import { settingsRouter } from "./settings";
import { db, settings } from "@pulso/db";

describe("settingsRouter", () => {
  afterAll(async () => { await db.delete(settings); });

  it("gets defaults then reflects an update", async () => {
    const caller = settingsRouter.createCaller({});
    const initial = await caller.get();
    expect(initial.purge_read_after_hours).toBe("24");

    await caller.update({ key: "purge_read_after_hours", value: "48" });
    const after = await caller.get();
    expect(after.purge_read_after_hours).toBe("48");
  });
});
