// A person's round photo, or their initials on a colour of their own when there is no photo or it cannot be loaded.
import { useState } from "react";
import { cn } from "../../lib/cn";

type PersonAvatarProps = { name: string; picture: string | null; className?: string };

// Dark enough for white text in both themes.
const COLORS = ["#1d4ed8", "#6d28d9", "#be185d", "#b91c1c", "#b45309", "#047857", "#0e7490", "#4d7c0f"];

// The same person always gets the same colour.
function colorOf(name: string): string {
  let sum = 0;
  for (const letter of name.trim().toLowerCase()) sum = (sum * 31 + (letter.codePointAt(0) ?? 0)) % 100_003;
  return COLORS[sum % COLORS.length] as string;
}

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? `${words[0]?.[0] ?? ""}${words[words.length - 1]?.[0] ?? ""}` : name.trim().slice(0, 2)).toUpperCase();
}

export default function PersonAvatar({ name, picture, className }: PersonAvatarProps) {
  // Remembers which picture failed, so a new one gets its own try.
  const [failed, setFailed] = useState<string | null>(null);
  if (picture && picture !== failed) {
    return <img src={picture} alt="" referrerPolicy="no-referrer" onError={() => setFailed(picture)} className={cn("h-8 w-8 shrink-0 rounded-full object-cover", className)} />;
  }
  return (
    <span aria-hidden="true" style={{ backgroundColor: colorOf(name) }} className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white", className)}>
      {initials(name)}
    </span>
  );
}
