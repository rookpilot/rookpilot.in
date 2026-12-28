import { Button } from "@/components/ui/button";
import type { Person } from "@/lib/domain/chore";
import { cn } from "@/lib/utils";

interface PersonButtonsProps {
  people: Person[];
  /** The button's text after the @, like "Maya" or "Maya (you)". Defaults to the name. */
  label?: (person: Person) => string;
  onPick: (person: Person) => void;
  /** More choices after the people, like "No one". */
  children?: React.ReactNode;
  buttonClassName?: string;
}

/** A list of @name buttons for picking who takes a chore's date. Says so when there's nobody. */
export function PersonButtons({ people, label = (p) => p.name, onPick, children, buttonClassName }: PersonButtonsProps) {
  return (
    <>
      {people.length === 0 && <p className="text-sm text-muted-foreground">Nobody else is in this building yet.</p>}
      <ul className="flex flex-col gap-1">
        {people.map((person) => (
          <li key={person.userId}>
            <Button variant="outline" className={cn("w-full justify-start", buttonClassName)} onClick={() => onPick(person)}>
              @{label(person)}
            </Button>
          </li>
        ))}
        {children}
      </ul>
    </>
  );
}
