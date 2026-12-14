"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { trpc } from "@/lib/trpc";

const BASE_TITLE = "Pulso Reader";

// Keeps the browser tab title in sync with the total number of unread articles,
// e.g. "(12) Pulso Reader". Polls in the background so new articles fetched by
// the worker show up even while the tab isn't focused.
export function UnreadTitle() {
  const pathname = usePathname();
  const { data: unreadCounts } = trpc.articles.unreadCounts.useQuery(undefined, {
    refetchInterval: 60_000,
    refetchIntervalInBackground: true,
  });
  const total = unreadCounts ? Object.values(unreadCounts).reduce((s, n) => s + n, 0) : 0;

  // pathname is a dependency because Next.js resets document.title from metadata on navigation.
  useEffect(() => {
    document.title = total > 0 ? `(${total}) ${BASE_TITLE}` : BASE_TITLE;
  }, [total, pathname]);

  useEffect(() => () => { document.title = BASE_TITLE; }, []);

  return null;
}
