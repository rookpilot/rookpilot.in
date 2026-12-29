"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { PageLoading } from "@/components/page-loading";
import { ownerAppArrival, ownerRoles } from "@/features/chores/routes";
import { useAppData, useAppDataFailed } from "@/lib/data/store";

/**
 * Holds the owner app back until the person's buildings are loaded, so someone who is only a
 * member goes to their chores without seeing owner screens first. Uses the owner store's own
 * load, so it adds no request. Navigation only: the access rules are what keep data private.
 */
export function OwnerGate({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const data = useAppData();
  const failed = useAppDataFailed();
  const arrival = ownerAppArrival(ownerRoles(data, failed));
  const redirect = "redirect" in arrival ? arrival.redirect : null;

  useEffect(() => {
    if (redirect) router.replace(redirect);
  }, [redirect, router]);

  return arrival.show ? children : <PageLoading />;
}
