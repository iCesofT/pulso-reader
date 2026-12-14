// Abreviatura compacta: min, h, d, s (semanas), m (meses), a (años).
export function timeAgo(date: Date | string | number): string {
  const min = Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / 60000));
  if (min < 60) return `${min}min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d`;
  if (d < 30) return `${Math.floor(d / 7)}s`;
  if (d < 365) return `${Math.floor(d / 30)}m`;
  return `${Math.floor(d / 365)}a`;
}
