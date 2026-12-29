import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { initials } from "@/lib/domain/contact";

/** Someone's initials in a circle. Decorative: their name is always written next to it. */
export function PersonAvatar({ name, size = "default" }: { name: string; size?: "default" | "lg" }) {
  return (
    <Avatar size={size} aria-hidden="true">
      <AvatarFallback className="bg-primary-soft font-semibold text-primary">{initials(name) || "?"}</AvatarFallback>
    </Avatar>
  );
}
