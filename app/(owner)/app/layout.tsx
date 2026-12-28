import { AppShell } from "@/features/shell/components/app-shell";
import { OwnerGate } from "@/features/shell/components/owner-gate";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <OwnerGate>
      <AppShell>{children}</AppShell>
    </OwnerGate>
  );
}
