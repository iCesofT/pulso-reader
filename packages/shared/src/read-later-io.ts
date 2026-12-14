// Export/import format for the "Leer después" list.

export interface ReadLaterItem {
  url: string;
  title?: string | null;
  addedAt?: string | null; // ISO date
}

export interface ReadLaterExport {
  format: "pulso-reader/read-later";
  version: 1;
  exportedAt: string;
  items: ReadLaterItem[];
}

export const READ_LATER_FORMAT = "pulso-reader/read-later" as const;

const isHttpUrl = (s: string) => {
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
};

/**
 * Parses an import file. Accepts:
 * - this app's JSON export ({ items: [{ url, title?, addedAt? }] }),
 * - a JSON array of URLs or of { url, title? } objects,
 * - any other text (plain list, Markdown, HTML bookmarks...): every http(s) URL found in it.
 * Non-http(s) entries are dropped; duplicates are kept (the server dedupes by URL key).
 */
export function parseReadLaterImport(text: string): ReadLaterItem[] {
  const trimmed = text.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const data: unknown = JSON.parse(trimmed);
      const list = Array.isArray(data) ? data : (data as { items?: unknown })?.items;
      if (Array.isArray(list)) return list.flatMap(toItem);
    } catch {
      // not JSON: fall back to URL scanning
    }
  }
  const urls = trimmed.match(/https?:\/\/[^\s"'<>`]+/g) ?? [];
  return urls.map((u) => u.replace(/[).,;:!?\]]+$/, "")).filter(isHttpUrl).map((url) => ({ url }));
}

function toItem(entry: unknown): ReadLaterItem[] {
  if (typeof entry === "string") return isHttpUrl(entry.trim()) ? [{ url: entry.trim() }] : [];
  if (!entry || typeof entry !== "object") return [];
  const { url, title, addedAt } = entry as Record<string, unknown>;
  if (typeof url !== "string" || !isHttpUrl(url.trim())) return [];
  return [{
    url: url.trim(),
    title: typeof title === "string" && title.trim() ? title.trim() : null,
    addedAt: typeof addedAt === "string" && !Number.isNaN(Date.parse(addedAt)) ? addedAt : null,
  }];
}
