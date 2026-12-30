import { Logo } from "@/components/brand/logo";

interface AuthSplitProps {
  /** Where the logo goes. */
  logoHref?: string;
  /** The quiet panel on the right, on wide screens only. */
  aside: React.ReactNode;
  /** The panel is only decoration: hide it from screen readers. */
  asideDecorative?: boolean;
  children: React.ReactNode;
}

/**
 * The split page of log in, sign up and the invite page: the logo and the page's content on the
 * left, a quiet panel on the right. Phones and narrow windows get only the left side.
 */
export function AuthSplit({ logoHref, aside, asideDecorative, children }: AuthSplitProps) {
  return (
    <div className="grid min-h-svh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="flex flex-col gap-10 bg-card px-4 py-8 sm:px-10">
        <Logo href={logoHref} />
        <main className="flex flex-1 items-center justify-center">{children}</main>
      </div>
      <aside className="hidden border-l bg-sidebar lg:block" aria-hidden={asideDecorative || undefined}>
        {aside}
      </aside>
    </div>
  );
}
