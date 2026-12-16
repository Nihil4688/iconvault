// The New library box: a name, the type (fixed once created) and a group, which can be a new one. A library starts as a private draft; its description, prefix and colour get defaults and are changed later in Edit Details. A server error is shown inside the box and nothing closes.
import { Info, LayoutGrid, Type } from "lucide-react";
import { useState, type FormEvent } from "react";
import { createProject, createProjectGroup } from "../../api/projects";
import type { ProjectDetail, ProjectGroup, ProjectPurpose } from "../../api/types";
import { cn } from "../../lib/cn";
import { PROJECT_COLORS, suggestPrefix } from "../../lib/projectForm";
import { Button } from "../ui/Button";
import Dialog from "../ui/Dialog";
import DialogFooter from "../ui/DialogFooter";

const TYPES = [
  { value: "sprite", label: "SVG Sprite", hint: "Separate SVG icons in one sprite.", Icon: LayoutGrid, tone: "bg-sprite-soft text-sprite-strong" },
  { value: "font", label: "Font", hint: "Glyphs packaged as an icon font.", Icon: Type, tone: "bg-font-soft text-font-strong" },
] as const;

const NONE = "";
const NEW = "new";
const inputClass = "h-10 w-full rounded-lg border border-input bg-background px-3 text-sm placeholder:text-muted-foreground focus:outline-2 focus:outline-offset-2 focus:outline-ring";

// `groups`: the person's own groups. `defaultGroupId`: the group they are looking at, if it is one of them.
type NewLibraryDialogProps = {
  open: boolean;
  groups: ProjectGroup[];
  defaultGroupId: string | null;
  onClose: () => void;
  // Called with the new library; the parent closes the box.
  onCreated: (project: ProjectDetail) => void;
};

export default function NewLibraryDialog({ open, onClose, ...rest }: NewLibraryDialogProps) {
  return (
    <Dialog open={open} onClose={onClose} title="New library" description="Name it, pick a type and choose a group.">
      <NewLibraryForm onClose={onClose} {...rest} />
    </Dialog>
  );
}

function NewLibraryForm({ groups, defaultGroupId, onClose, onCreated }: Omit<NewLibraryDialogProps, "open">) {
  const [name, setName] = useState("");
  const [purpose, setPurpose] = useState<ProjectPurpose>("sprite");
  const [group, setGroup] = useState<string>(defaultGroupId ?? NONE);
  const [groupName, setGroupName] = useState("");
  // A group made by an attempt whose library then failed, so trying again does not make it twice.
  const [madeGroup, setMadeGroup] = useState<ProjectGroup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const incomplete = !name.trim() || (group === NEW && !groupName.trim());

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (incomplete || busy) return;
    setBusy(true);
    setError(null);
    try {
      let groupId = group;
      if (group === NEW) {
        const made = madeGroup?.name === groupName.trim() ? madeGroup : await createProjectGroup(groupName.trim());
        setMadeGroup(made);
        groupId = made.id;
      }
      const created = await createProject({
        name: name.trim(),
        prefix: suggestPrefix(name),
        color: PROJECT_COLORS[0]?.value ?? "#2563eb",
        purpose,
        visibility: "private",
        isArchived: true,
        ...(groupId ? { groupId } : {}),
      });
      onCreated(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the library.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <div>
        <label htmlFor="library-name" className="mb-2 block text-sm font-medium">
          Name
        </label>
        <input id="library-name" value={name} maxLength={100} autoComplete="off" placeholder="e.g. Checkout icons" onChange={(event) => setName(event.target.value)} className={inputClass} />
      </div>

      <fieldset>
        <legend className="mb-2 text-sm font-medium">Type</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {TYPES.map(({ value, label, hint, Icon, tone }) => (
            <button
              key={value}
              type="button"
              aria-pressed={purpose === value}
              onClick={() => setPurpose(value)}
              className={cn("rounded-xl border p-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring", purpose === value ? "border-primary bg-primary/10" : "border-border bg-background hover:bg-accent")}
            >
              <span className="flex items-center gap-2.5 text-sm font-semibold">
                <span className={cn("flex h-8 w-8 items-center justify-center rounded-lg", tone)}>
                  <Icon aria-hidden="true" className="h-4.5 w-4.5" />
                </span>
                {label}
              </span>
              <span className="mt-2 block text-[13px] leading-snug text-muted-foreground">{hint}</span>
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-2 text-sm font-medium">Group</legend>
        <div className="flex flex-wrap gap-2">
          {[{ id: NONE, name: "General" }, ...groups, { id: NEW, name: "New group" }].map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={group === item.id}
              onClick={() => setGroup(item.id)}
              className={cn("h-9 max-w-full truncate rounded-lg border px-3.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring", group === item.id ? "border-primary bg-primary/10 text-primary" : "border-border bg-background hover:bg-accent")}
            >
              {item.name}
            </button>
          ))}
        </div>
        {group === NEW && <input aria-label="New group name" placeholder="New group name" value={groupName} maxLength={50} autoComplete="off" autoFocus onChange={(event) => setGroupName(event.target.value)} className={cn(inputClass, "mt-2")} />}
      </fieldset>

      <p className="flex items-center gap-2.5 rounded-lg bg-primary/10 px-3 py-2.5 text-[13px]">
        <Info aria-hidden="true" className="h-4 w-4 shrink-0 text-primary" />
        Starts as a draft. Publish it when it is ready.
      </p>
      {error && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={busy} disabled={incomplete}>
          Create library
        </Button>
      </DialogFooter>
    </form>
  );
}
