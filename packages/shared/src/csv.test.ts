import { describe, it, expect } from "vitest";
import { toCsv, parseCsv } from "./csv";

describe("csv", () => {
  it("round-trips commas, quotes and newlines", () => {
    const csv = toCsv(["a", "b"], [['x,"y"', "l1\nl2"], [null, 3]]);
    expect(parseCsv(csv)).toEqual([{ a: 'x,"y"', b: "l1\nl2" }, { a: "", b: "3" }]);
  });
  it("handles BOM, CRLF and blank lines", () => {
    expect(parseCsv("﻿Name,URL\r\nfoo,http://x\r\n\r\n")).toEqual([{ name: "foo", url: "http://x" }]);
  });
});
