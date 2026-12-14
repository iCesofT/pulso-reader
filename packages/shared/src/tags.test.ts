import { describe, it, expect } from "vitest";
import { normalizeTags } from "./tags";

describe("normalizeTags", () => {
  it("trims, lowercases, drops empties and duplicates", () => {
    expect(normalizeTags([" IA ", "ia", "", "  ", "Herramientas"])).toEqual(["ia", "herramientas"]);
  });
  it("caps the count when max is given", () => {
    expect(normalizeTags(["a", "b", "c"], 2)).toEqual(["a", "b"]);
  });
  it("truncates tags to 40 chars", () => {
    expect(normalizeTags(["x".repeat(60)])[0]).toHaveLength(40);
  });
});
