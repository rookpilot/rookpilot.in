import type { Metadata } from "next";
import { Suspense } from "react";

import { PageLoading } from "@/components/page-loading";
import { MyChoresView } from "@/features/chores/components/my-chores-view";

export const metadata: Metadata = { title: "My chores" };

export default function MyChoresPage() {
  // The calendar's view and date come from the URL, which is only known in the browser.
  return (
    <Suspense fallback={<PageLoading label="Loading your chores" />}>
      <MyChoresView />
    </Suspense>
  );
}
