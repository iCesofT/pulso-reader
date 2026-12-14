// Tracking params that don't change which page a URL points to.
const TRACKING = /^(utm_.+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid|ref_src|_ga|_hsenc|_hsmkt)$/i;

/**
 * Comparison key for "is this the same page?": ignores scheme (http/https),
 * "www.", case of the host, default ports, #fragment, trailing slash,
 * tracking params and query-param order. Not meant to be stored or fetched.
 */
export function urlKey(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return raw.trim();
  }
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  const port = u.port && u.port !== "80" && u.port !== "443" ? `:${u.port}` : "";
  const path = u.pathname.replace(/\/+$/, "");
  const params = [...u.searchParams].filter(([k]) => !TRACKING.test(k)).sort(([a], [b]) => a.localeCompare(b));
  const query = params.length ? `?${new URLSearchParams(params).toString()}` : "";
  return `${host}${port}${path}${query}`;
}
