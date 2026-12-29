import type { Metadata } from "next";
import { Suspense } from "react";

import { ChoresSkeleton, ChoresView } from "@/features/chores/components/chores-view";

export const metadata: Metadata = { title: "Chores" };

export default function ChoresPage() {
  // The view and date come from the URL, which is only known in the browser.
  return (
    <Suspense fallback={<ChoresSkeleton />}>
      <ChoresView />
    </Suspense>
  );
}
