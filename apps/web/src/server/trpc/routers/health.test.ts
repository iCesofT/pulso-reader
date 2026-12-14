import { describe, it, expect } from "vitest";
import { healthRouter } from "./health";

describe("healthRouter", () => {
  it("returns ok", async () => {
    const caller = healthRouter.createCaller({});
    const result = await caller.ping();
    expect(result).toEqual({ ok: true });
  });
});
