import { getSetting } from "./settings";
import { normalizeTags } from "./tags";

export interface OllamaConfig {
  enabled: boolean;
  baseUrl: string;
  model: string;
}

export async function getOllamaConfig(): Promise<OllamaConfig> {
  const [enabled, baseUrl, model] = await Promise.all([
    getSetting("ollama_enabled"),
    getSetting("ollama_base_url"),
    getSetting("ollama_model"),
  ]);
  return { enabled: enabled === "true", baseUrl, model };
}

export async function suggestTags(input: { title: string; text: string; existing: string[] }): Promise<string[]> {
  try {
    const cfg = await getOllamaConfig();
    if (!cfg.enabled) return [];
    const prompt =
      `Propón de 3 a 5 tags cortos, en minúsculas, para clasificar esta página. ` +
      `Reutiliza estos tags existentes cuando encajen: ${input.existing.join(", ") || "(ninguno)"}.\n` +
      `Responde solo JSON con la forma {"tags": ["..."]}.\n\n` +
      `Título: ${input.title}\nContenido: ${input.text.slice(0, 2000)}`;
    const res = await fetch(`${cfg.baseUrl}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: cfg.model, prompt, format: "json", stream: false }),
      signal: AbortSignal.timeout(30_000),
    });
    const { response } = await res.json();
    const { tags } = JSON.parse(response);
    if (!Array.isArray(tags) || !tags.every((t) => typeof t === "string")) return [];
    return normalizeTags(tags, 5);
  } catch (err) {
    console.error("suggestTags failed:", err);
    return [];
  }
}
