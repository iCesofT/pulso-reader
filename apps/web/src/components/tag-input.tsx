"use client";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";

export function TagInput({ value, onChange, suggestions = [] }: {
  value: string[]; onChange: (tags: string[]) => void; suggestions?: string[];
}) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const t = draft.trim();
    if (t) onChange([...value, t]);
    setDraft("");
  };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1">
        {value.map((t) => (
          <Badge key={t} variant="secondary">
            {t}
            <button type="button" aria-label={`Quitar ${t}`} onClick={() => onChange(value.filter((v) => v !== t))}>×</button>
          </Badge>
        ))}
      </div>
      <Input
        value={draft}
        list="tag-suggestions"
        placeholder="Añadir tag (Enter)"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(); } }}
        onBlur={add}
      />
      <datalist id="tag-suggestions">{suggestions.map((s) => <option key={s} value={s} />)}</datalist>
    </div>
  );
}
