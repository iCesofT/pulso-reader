"use client";
import { Bookmark, Clock, Eye, EyeOff } from "lucide-react";
import { timeAgo } from "@/lib/time-ago";
import { TitleLink } from "./title-link";

export function ArticleListItem({
  feedName, title, url, publishedAt, bookmarked, readLater, read, isSaving, onClick, onToggleRead, onSave, onToggleReadLater,
}: {
  feedName: string;
  title: string;
  url: string;
  publishedAt: Date | null;
  bookmarked: boolean;
  readLater: boolean;
  read?: boolean;
  isSaving?: boolean;
  onClick: () => void;
  onSave: () => void;
  onToggleReadLater: () => void;
  onToggleRead?: () => void;
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onClick();
        }
      }}
      className={`w-full text-left px-4 py-2 border-b hover:bg-accent flex items-center gap-3 cursor-pointer ${read ? "text-muted-foreground" : ""}`}
    >
      <button
        type="button"
        aria-label={bookmarked ? "Quitar de guardados" : "Guardar"}
        disabled={isSaving}
        onClick={(e) => {
          e.stopPropagation();
          onSave();
        }}
        className="shrink-0 text-muted-foreground hover:text-foreground"
      >
        <Bookmark className="size-4" fill={bookmarked ? "currentColor" : "none"} />
      </button>
      <button
        type="button"
        aria-label={readLater ? "Quitar de leer después" : "Leer después"}
        onClick={(e) => {
          e.stopPropagation();
          onToggleReadLater();
        }}
        className="shrink-0 text-muted-foreground hover:text-foreground"
      >
        <Clock className={readLater ? "size-4 text-[var(--ambar)]" : "size-4"} />
      </button>
      <span className="w-32 shrink-0 truncate text-xs text-muted-foreground">{feedName}</span>
      <TitleLink url={url} className={`flex-1 truncate text-sm ${read ? "text-muted-foreground" : "font-medium"}`}>{title}</TitleLink>
      {onToggleRead && (
        <button
          type="button"
          aria-label={read ? "Marcar como no leída" : "Marcar como leída"}
          onClick={(e) => {
            e.stopPropagation();
            onToggleRead();
          }}
          className="shrink-0 text-muted-foreground hover:text-foreground"
        >
          {read ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      )}
      <span className="w-12 shrink-0 text-right text-xs text-muted-foreground">
        {publishedAt ? timeAgo(publishedAt) : ""}
      </span>
    </div>
  );
}
