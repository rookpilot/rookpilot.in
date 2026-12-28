import { Skeleton } from "@/components/ui/skeleton";

/** A plain full-height placeholder while we find out which screen to show. */
export function PageLoading({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex min-h-svh flex-1 flex-col gap-4 bg-background p-4 sm:p-8" aria-busy="true" role="status">
      <span className="sr-only">{label}</span>
      <Skeleton className="h-7 w-32" />
      <Skeleton className="h-9 w-64 max-w-full" />
      <Skeleton className="h-40 w-full max-w-3xl rounded-xl" />
    </div>
  );
}
