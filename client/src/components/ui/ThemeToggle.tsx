// Three-way colour theme switch: light, follow the system, dark. Each option is a real button with a text label for screen readers; the selected one is marked with aria-pressed.
import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import { useTheme } from "../../hooks/useTheme";
import { cn } from "../../lib/cn";
import { THEME_PREFERENCES, type ThemePreference } from "../../lib/theme";

const OPTIONS: Record<ThemePreference, { label: string; Icon: LucideIcon }> = {
  light: { label: "Light", Icon: Sun },
  system: { label: "System", Icon: Monitor },
  dark: { label: "Dark", Icon: Moon },
};

export default function ThemeToggle({ className }: { className?: string }) {
  const { preference, setPreference } = useTheme();

  return (
    <div role="group" aria-label="Color Theme" className={cn("inline-flex h-8 items-center gap-0.5 rounded-lg border border-border bg-muted p-0.5", className)}>
      {THEME_PREFERENCES.map((value) => {
        const { label, Icon } = OPTIONS[value];
        const selected = preference === value;
        return (
          <button
            key={value}
            type="button"
            aria-pressed={selected}
            title={`${label} Theme`}
            onClick={() => setPreference(value)}
            className={cn(
              "inline-flex h-6.5 w-6.5 items-center justify-center rounded-md text-muted-foreground transition-colors",
              "hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
              selected && "bg-background text-foreground shadow-sm",
            )}
          >
            <Icon aria-hidden="true" className="h-3.5 w-3.5" />
            <span className="sr-only">{label}</span>
          </button>
        );
      })}
    </div>
  );
}
