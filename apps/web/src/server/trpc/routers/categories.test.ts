import { describe, it, expect, afterAll } from "vitest";
import { categoriesRouter } from "./categories";
import { db, categories } from "@pulso/db";

describe("categoriesRouter", () => {
  afterAll(async () => {
    await db.delete(categories);
  });

  it("creates and lists a category", async () => {
    const caller = categoriesRouter.createCaller({});
    const created = await caller.create({ name: "Tech News" });
    expect(created.slug).toBe("tech-news");
    const all = await caller.list();
    expect(all.some((c) => c.id === created.id)).toBe(true);
  });

  it("renames a category", async () => {
    const caller = categoriesRouter.createCaller({});
    const created = await caller.create({ name: "Old" });
    const renamed = await caller.rename({ id: created.id, name: "New" });
    expect(renamed.name).toBe("New");
    expect(renamed.slug).toBe("new");
  });

  it("deletes a category", async () => {
    const caller = categoriesRouter.createCaller({});
    const created = await caller.create({ name: "Temp" });
    await caller.delete({ id: created.id });
    const all = await caller.list();
    expect(all.some((c) => c.id === created.id)).toBe(false);
  });
});
