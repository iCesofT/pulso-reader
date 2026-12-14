import { describe, it, expect, afterAll } from "vitest";
import { languagesRouter } from "./languages";
import { db, languages } from "@pulso/db";
import { eq } from "drizzle-orm";

describe("languagesRouter", () => {
  afterAll(async () => {
    await db.delete(languages).where(eq(languages.code, "fr"));
  });

  it("lists the seeded default languages, enabled", async () => {
    const caller = languagesRouter.createCaller({});
    const all = await caller.list();
    const codes = all.filter((l) => l.enabled).map((l) => l.code);
    expect(codes).toContain("en");
    expect(codes).toContain("es");
  });

  it("creates a new language and toggles it", async () => {
    const caller = languagesRouter.createCaller({});
    const created = await caller.create({ code: "fr", name: "Français" });
    expect(created.enabled).toBe(true);

    const disabled = await caller.setEnabled({ code: "fr", enabled: false });
    expect(disabled!.enabled).toBe(false);
  });

  it("rejects creating a language with a code that already exists", async () => {
    const caller = languagesRouter.createCaller({});
    await expect(caller.create({ code: "en", name: "Duplicate" })).rejects.toThrow();
  });
});
