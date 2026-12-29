import Link from "next/link";

/** An underlined link inside a line of text, tall enough to tap easily (44px). */
export function TextLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="-my-3 inline-flex min-h-11 items-center rounded-sm font-semibold text-foreground underline underline-offset-4 outline-none hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {children}
    </Link>
  );
}
