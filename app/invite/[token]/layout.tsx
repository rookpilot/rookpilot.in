import type { Metadata } from "next";

import { Logo } from "@/components/brand/logo";

export const metadata: Metadata = {
  title: "Your invite",
  // The path holds the invite's token: keep it out of search engines and other sites' logs.
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/** The join page has its own simple frame, like My chores: no sidebar, chat or search. */
export default function InviteLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-svh flex-col bg-background">
      <header className="border-b border-border/60">
        <div className="mx-auto flex h-14 w-full max-w-3xl items-center px-4">
          <Logo className="h-6" />
        </div>
      </header>
      {children}
    </div>
  );
}
