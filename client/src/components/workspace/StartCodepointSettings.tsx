// Font libraries, in Settings: where the library's Unicode values begin. Changing it renumbers every icon from the new start, in its current order, so it asks first. The Font Builder only shows this value.
import { Hash } from "lucide-react";
import { useState, type FormEvent } from "react";
import { setStartCodepoint } from "../../api/projects";
import type { ProjectDetail } from "../../api/types";
import { useToast } from "../../context/ToastContext";
import { pluralize } from "../../lib/format";
import { Button } from "../ui/Button";
import ConfirmDialog from "../ui/ConfirmDialog";
import { TextField } from "../ui/Fields";

const FIRST = 0xe000;
const LAST = 0xf8ff;

// The problem with a typed value, or null when it can be used.
function problemWith(value: string, iconCount: number): string | null {
  if (!/^[0-9A-F]{4}$/.test(value)) return "Use 4 hex digits, for example E001.";
  const start = Number.parseInt(value, 16);
  if (start < FIRST || start > LAST) return "Choose a value from E000 to F8FF (the Private Use Area).";
  if (start + iconCount - 1 > LAST) return `This library has ${pluralize(iconCount, "icon")}, so the values would go past F8FF. Choose ${(LAST - iconCount + 1).toString(16).toUpperCase()} or lower.`;
  return null;
}

type StartCodepointSettingsProps = {
  project: ProjectDetail;
  className: string;
  // After a change: reload the library and its icon list so the new values show everywhere.
  onChanged: () => void;
};

export default function StartCodepointSettings({ project, className, onChanged }: StartCodepointSettingsProps) {
  const { showToast } = useToast();
  const saved = project.startCodepoint || "E001";
  const canManage = project.access.canManage;
  const [value, setValue] = useState(saved);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  // Follow a change made elsewhere (another tab, or this form's own save).
  const [seen, setSeen] = useState(saved);
  if (seen !== saved) {
    setSeen(saved);
    setValue(saved);
  }
  const typed = value.trim().toUpperCase();
  const changed = typed !== saved;

  function review(event: FormEvent) {
    event.preventDefault();
    const problem = problemWith(typed, project.iconCount);
    setError(problem);
    if (!problem) setConfirming(true);
  }

  async function apply() {
    const result = await setStartCodepoint(project.id, typed);
    showToast(`Unicode values now start at ${result.startCodepoint}. ${pluralize(result.renumbered, "icon")} renumbered.`, "success");
    onChanged();
  }

  return (
    <section aria-labelledby="settings-start-codepoint" className={className}>
      <form onSubmit={review} noValidate>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="settings-start-codepoint" className="flex items-center gap-2 text-base font-bold">
              <Hash aria-hidden="true" className="h-4 w-4 text-primary" />
              Unicode Starting Point
            </h2>
            <p className="mt-1 max-w-xl text-sm text-muted-foreground">Where this library's Unicode values begin. Changing it gives every icon a new value from here, in their current order. The Font Builder uses this value.</p>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-start gap-3">
          <div className="w-44">
            <TextField
              label="Starting Point"
              value={value}
              maxLength={4}
              autoComplete="off"
              spellCheck={false}
              disabled={!canManage}
              error={error ?? undefined}
              className="font-mono uppercase"
              onChange={(event) => {
                setValue(event.target.value);
                setError(null);
              }}
            />
          </div>
          {canManage && (
            <Button type="submit" variant="primary" className="mt-6" disabled={!changed}>
              Change Starting Point
            </Button>
          )}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">{canManage ? "4 hex digits from E000 to F8FF. New icons continue after the last value." : "Only the owner can change it."}</p>
      </form>
      <ConfirmDialog
        open={confirming}
        title="Change Unicode Starting Point?"
        size="md"
        confirmLabel="Change and Update Icons"
        onClose={() => setConfirming(false)}
        onConfirm={apply}
        message={
          <div className="space-y-3">
            <p>
              The starting point changes from <span className="font-mono font-semibold">{saved}</span> to <span className="font-mono font-semibold">{typed}</span>.
            </p>
            <p>
              {project.iconCount === 0
                ? "This library has no icons yet, so only new icons are affected."
                : `The Unicode values of the existing icons are updated: they are numbered again from ${typed}, in their current order (${typed}, ${(Number.parseInt(typed, 16) + 1).toString(16).toUpperCase()}, …).`}
            </p>
            {project.iconCount > 0 && <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-amber-800 dark:text-amber-300">Fonts already built and code that uses the old values will no longer match. Build and share the font again after this.</p>}
          </div>
        }
      />
    </section>
  );
}
