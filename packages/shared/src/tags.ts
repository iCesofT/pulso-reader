export function normalizeTags(tags: string[], max?: number): string[] {
  const out = [...new Set(tags.map((t) => t.trim().toLowerCase().slice(0, 40)).filter(Boolean))];
  return max === undefined ? out : out.slice(0, max);
}
