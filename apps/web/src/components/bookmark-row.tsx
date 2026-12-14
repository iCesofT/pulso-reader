"use client";
import { Bookmark } from "lucide-react";
import { timeAgo } from "@/lib/time-ago";
import { TitleLink } from "./title-link";

export function BookmarkRow({ title, url, siteName, createdAt, onClick }: { title: string; url: string; siteName: string | null; createdAt: Date; onClick: () => void }) {
  return (
    <div role="button" tabIndex={0} onClick={onClick} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onClick(); } }} className="w-full text-left px-4 py-2 border-b hover:bg-accent flex items-center gap-3 cursor-pointer">
      <Bookmark className="size-4 shrink-0 text-muted-foreground" fill="currentColor" />
      <span className="w-32 shrink-0 truncate text-xs text-muted-foreground">{siteName ?? ""}</span>
      <TitleLink url={url} className="flex-1 truncate font-medium">{title}</TitleLink>
      <span className="w-12 shrink-0 text-right text-xs text-muted-foreground">{timeAgo(createdAt)}</span>
    </div>
  );
}
