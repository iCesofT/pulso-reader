import { Suspense } from "react";
import { Sidebar } from "@/components/sidebar";
import { SectionHeader } from "@/components/section-header";
import { UnreadTitle } from "@/components/unread-title";

export default function MainLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex">
      <UnreadTitle />
      <Suspense fallback={<div className="w-64 shrink-0 h-screen bg-sidebar" />}><Sidebar /></Suspense>
      <div className="flex-1 h-screen flex flex-col min-w-0">
        <SectionHeader />
        <div className="flex-1 min-h-0 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}
