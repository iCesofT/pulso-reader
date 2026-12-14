import { z } from "zod";

export const categoryInput = z.object({
  name: z.string().min(1).max(100),
});

export const feedInput = z.object({
  name: z.string().min(1).max(200),
  url: z.string().url(),
  categoryId: z.number().int().nullable(),
  language: z.string().min(2).max(10).optional(), // omitted = auto-detect from feed
});

export const languageInput = z.object({
  code: z.string().min(2).max(10),
  name: z.string().min(1).max(100),
});

export const bookmarkFromUrlInput = z.object({
  url: z.string().url(),
  categoryId: z.number().int().nullable().optional(),
  tags: z.array(z.string()).max(20).optional(),
});

export const SETTINGS_DEFAULTS = {
  purge_read_after_hours: "24",
  feed_poll_interval_minutes: "15",
  ollama_enabled: "false",
  // Env override lets compose point at a host Ollama; the DB setting still wins.
  ollama_base_url: process.env.OLLAMA_BASE_URL || "http://ollama:11434",
  ollama_model: "llama3.1",
  ollama_embed_model: "nomic-embed-text-v2-moe",
} as const;

export type SettingsKey = keyof typeof SETTINGS_DEFAULTS;
