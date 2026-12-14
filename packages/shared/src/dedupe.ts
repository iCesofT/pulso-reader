export const normTitle = (t: string) => t.trim().toLowerCase().replace(/\s+/g, " ");

/** Same news = same link or same normalized title, across any feed. */
export function makeSeen(rows: { link: string; title: string }[]) {
  const links = new Set(rows.map((r) => r.link));
  const titles = new Set(rows.map((r) => normTitle(r.title)));
  return {
    has: (i: { link: string; title: string }) => links.has(i.link) || titles.has(normTitle(i.title)),
    add: (i: { link: string; title: string }) => { links.add(i.link); titles.add(normTitle(i.title)); },
  };
}
