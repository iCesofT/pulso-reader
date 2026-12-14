"use client";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArticleList } from "@/components/article-list";
import { ArticleDetail } from "@/components/article-detail";

function UnreadPageContent() {
  const params = useSearchParams();
  const feedId = params.get("feedId") ? Number(params.get("feedId")) : undefined;
  const categoryId = params.get("categoryId") ? Number(params.get("categoryId")) : undefined;
  const [openId, setOpenId] = useState<number | null>(null);

  // Supports deep-linking straight to an article from search results
  // (/?articleId=123) — ArticleDetail fetches by id independently of
  // ArticleList, so this works even if the article isn't in the currently
  // filtered/loaded list.
  useEffect(() => {
    const articleId = params.get("articleId");
    if (articleId) setOpenId(Number(articleId));
  }, [params]);

  return (
    <div className="h-full flex">
      <div className="flex-1"><ArticleList key={`${feedId ?? ''}-${categoryId ?? ''}`} categoryId={categoryId} feedId={feedId} onOpen={setOpenId} /></div>
      {openId && <ArticleDetail id={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}

export default function UnreadPage() {
  return (
    <Suspense fallback={null}>
      <UnreadPageContent />
    </Suspense>
  );
}
