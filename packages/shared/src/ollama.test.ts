import { describe, it, expect } from "vitest";
import { getOllamaConfig } from "./ollama";

describe("getOllamaConfig", () => {
  it("reflects current settings", async () => {
    const config = await getOllamaConfig();
    expect(config).toHaveProperty("enabled");
    expect(config).toHaveProperty("baseUrl");
    expect(config).toHaveProperty("model");
  });
});

import { vi, afterEach } from "vitest";
import { suggestTags } from "./ollama";
import { setSetting } from "./settings";

describe("suggestTags", () => {
  const input = { title: "T", text: "texto", existing: ["ia"] };
  const reply = (response: string) =>
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ response })));

  afterEach(async () => {
    vi.restoreAllMocks();
    await setSetting("ollama_enabled", "false");
  });

  it("returns normalized tags when enabled", async () => {
    await setSetting("ollama_enabled", "true");
    reply('{"tags":["IA","devops"]}');
    expect(await suggestTags(input)).toEqual(["ia", "devops"]);
  });

  it("caps at 5 tags", async () => {
    await setSetting("ollama_enabled", "true");
    reply('{"tags":["a","b","c","d","e","f","g","h"]}');
    expect(await suggestTags(input)).toHaveLength(5);
  });

  it("returns [] on non-JSON response", async () => {
    await setSetting("ollama_enabled", "true");
    reply("no es json");
    expect(await suggestTags(input)).toEqual([]);
  });

  it("returns [] when fetch rejects", async () => {
    await setSetting("ollama_enabled", "true");
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("down"));
    expect(await suggestTags(input)).toEqual([]);
  });

  it("returns [] and does not call fetch when disabled", async () => {
    await setSetting("ollama_enabled", "false");
    const spy = reply('{"tags":["x"]}');
    expect(await suggestTags(input)).toEqual([]);
    expect(spy).not.toHaveBeenCalled();
  });
});
