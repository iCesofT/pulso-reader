"use client";
import type { ReactNode } from "react";

// Enlace al original: clic derecho → menú nativo "abrir en pestaña nueva"; Cmd/Ctrl+clic abre directo.
// Clic normal: no navega, deja que el padre abra el detalle.
export function TitleLink({ url, className, children }: { url: string; className?: string; children: ReactNode }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey) e.stopPropagation();
        else e.preventDefault();
      }}
    >
      {children}
    </a>
  );
}
