"use client";

import { Building2, LogOut, Menu } from "lucide-react";
import Link from "next/link";

import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAccount, useSignOut } from "@/features/auth/hooks/use-account";
import { useChoreEmails } from "@/features/settings/hooks/use-chore-emails";
import { HOME_PATH, MY_CHORES_PATH } from "@/lib/supabase/routes";

import { ChoreEmailsMenuItem } from "./chore-emails-menu-item";

/**
 * The member page's header: the logo, and a menu with who's signed in, the chore emails switch,
 * a way back to their buildings, and Log out.
 */
export function MyChoresHeader({ ownsBuilding }: { ownsBuilding: boolean }) {
  const account = useAccount();
  const signOut = useSignOut();
  const choreEmails = useChoreEmails();
  const who = account?.name || account?.email || "";

  return (
    <header className="sticky top-0 z-30 border-b border-border/60 bg-background/80 backdrop-blur-md">
      <div className="mx-auto flex h-14 w-full max-w-3xl items-center justify-between gap-2 px-4">
        <Logo href={MY_CHORES_PATH} className="h-6" />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-lg" aria-label="Menu">
              <Menu />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-72 max-w-[calc(100vw-2rem)]">
            {who && <DropdownMenuLabel className="truncate">{who}</DropdownMenuLabel>}
            {who && <DropdownMenuSeparator />}
            <ChoreEmailsMenuItem on={choreEmails.on} save={(on) => void choreEmails.save(on)} />
            <DropdownMenuSeparator />
            {ownsBuilding && (
              <DropdownMenuItem asChild className="min-h-11 sm:min-h-8">
                <Link href={HOME_PATH}>
                  <Building2 />
                  Manage my buildings
                </Link>
              </DropdownMenuItem>
            )}
            <DropdownMenuItem className="min-h-11 sm:min-h-8" onSelect={() => void signOut()}>
              <LogOut />
              Log out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
