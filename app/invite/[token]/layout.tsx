import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Your invite",
  // The path holds the invite's token: keep it out of search engines and other sites' logs.
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/** The join page has its own frame, like My chores: no sidebar, chat or search. It draws it itself. */
export default function InviteLayout({ children }: { children: React.ReactNode }) {
  return children;
}
