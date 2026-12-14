"use client";
import { Badge } from "@/components/ui/badge";
import { TitleLink } from "./title-link";
export function BookmarkCard({ title, url, excerpt, leadImageUrl, siteName, tags = [], onClick }: {
  title: string; url: string; excerpt: string | null; leadImageUrl: string | null; siteName: string | null; tags?: string[]; onClick: () => void;
}) {
  return (
    <div role="button" tabIndex={0} onClick={onClick} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onClick(); } }} className="border rounded-lg overflow-hidden text-left hover:shadow-md transition-shadow cursor-pointer">
      {leadImageUrl && <img src={leadImageUrl} alt="" className="w-full h-32 object-cover" />}
      <div className="p-3 space-y-1">
        <TitleLink url={url} className="block font-medium line-clamp-2">{title}</TitleLink>
        {excerpt && <div className="text-xs text-muted-foreground line-clamp-2">{excerpt}</div>}
        {siteName && <div className="text-xs text-muted-foreground">{siteName}</div>}
        {tags.length > 0 && <div className="flex flex-wrap gap-1">{tags.map((t) => <Badge key={t} variant="secondary">{t}</Badge>)}</div>}
      </div>
    </div>
  );
}
