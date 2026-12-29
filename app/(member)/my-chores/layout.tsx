/** The member page has its own simple frame: no owner sidebar, chat or search. */
export default function MyChoresLayout({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-svh flex-col bg-background">{children}</div>;
}
