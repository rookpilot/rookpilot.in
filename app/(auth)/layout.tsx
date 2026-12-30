import { AuthShowcase } from "@/features/auth/components/auth-showcase";
import { AuthSplit } from "@/features/auth/components/auth-split";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthSplit logoHref="/signup" aside={<AuthShowcase />}>
      {children}
    </AuthSplit>
  );
}
