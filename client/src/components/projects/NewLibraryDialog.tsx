// The New library box: name, description, prefix, accent colour, type (fixed once created) and group. The group is picked from a dropdown; the + button next to it makes a new group straight away and picks it. A library starts as a private draft. A server error is shown inside the box and nothing closes.
import { Check, Info, LayoutGrid, Plus, Type, X } from "lucide-react";
import { useId, useState, type FormEvent, type KeyboardEvent } from "react";
import { createProject, createProjectGroup } from "../../api/projects";
import type { ProjectDetail, ProjectGroup, ProjectPurpose } from "../../api/types";
import { cn } from "../../lib/cn";
import { PROJECT_COLORS, suggestPrefix, validateProjectForm, type ProjectFormErrors } from "../../lib/projectForm";
import { Button, IconButton } from "../ui/Button";
import Dialog from "../ui/Dialog";
import DialogFooter from "../ui/DialogFooter";
import { SelectField, TextAreaField, TextField } from "../ui/Fields";
import { ColorSwatches } from "../ui/RadioCardGroup";

const TYPES = [
  { value: "sprite", label: "SVG Sprite", hint: "Separate SVG icons in one sprite.", Icon: LayoutGrid, tone: "bg-sprite-soft text-sprite-strong" },
  { value: "font", label: "Font", hint: "Glyphs packaged as an icon font.", Icon: Type, tone: "bg-font-soft text-font-strong" },
] as const;

// The value of "General" in the group dropdown: no group.
const NONE = "";

// `groups`: the person's own groups. `defaultGroupId`: the group they are looking at, if it is one of them. `takenNames`: the names of their own libraries, to warn about a name they already use.
type NewLibraryDialogProps = {
  open: boolean;
  groups: ProjectGroup[];
  defaultGroupId: string | null;
  takenNames?: string[];
  onClose: () => void;
  // Called with the new library; the parent closes the box.
  onCreated: (project: ProjectDetail) => void;
  // Called after the + button made a group, so the screen behind can show it.
  onGroupCreated?: (group: ProjectGroup) => void;
};

export default function NewLibraryDialog({ open, onClose, ...rest }: NewLibraryDialogProps) {
  return (
    <Dialog open={open} onClose={onClose} dismissOnBackdrop={false} title="New library" description="Name it, pick a type and choose a group.">
      <NewLibraryForm onClose={onClose} {...rest} />
    </Dialog>
  );
}

function NewLibraryForm({ groups, defaultGroupId, takenNames = [], onClose, onCreated, onGroupCreated }: Omit<NewLibraryDialogProps, "open">) {
  const formId = useId();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [prefix, setPrefix] = useState("icon");
  // The prefix follows the name until it is changed by hand.
  const [prefixEdited, setPrefixEdited] = useState(false);
  const [color, setColor] = useState(PROJECT_COLORS[0]?.value ?? "#2563eb");
  const [purpose, setPurpose] = useState<ProjectPurpose>("sprite");
  const [group, setGroup] = useState<string>(defaultGroupId ?? NONE);
  // Groups made with the + button, shown before the screen behind has reloaded its list.
  const [madeGroups, setMadeGroups] = useState<ProjectGroup[]>([]);
  const [addingGroup, setAddingGroup] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [groupBusy, setGroupBusy] = useState(false);
  const [groupError, setGroupError] = useState<string | null>(null);
  const [errors, setErrors] = useState<ProjectFormErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const allGroups = [...groups, ...madeGroups.filter((made) => !groups.some((item) => item.id === made.id))];
  const wanted = name.trim().toLocaleLowerCase();
  const taken = wanted ? takenNames.find((existing) => existing.trim().toLocaleLowerCase() === wanted) : undefined;
  const nameError = errors.name ?? (taken ? `You already have a library called “${taken}”.` : undefined);

  function closeGroupInput() {
    setAddingGroup(false);
    setGroupName("");
    setGroupError(null);
  }

  async function addGroup() {
    const wantedGroup = groupName.trim();
    if (!wantedGroup || groupBusy) return;
    // A group with this name already exists: pick it instead of making another.
    const existing = allGroups.find((item) => item.name.trim().toLocaleLowerCase() === wantedGroup.toLocaleLowerCase());
    if (existing) {
      setGroup(existing.id);
      closeGroupInput();
      return;
    }
    setGroupBusy(true);
    setGroupError(null);
    try {
      const made = await createProjectGroup(wantedGroup);
      setMadeGroups((previous) => [...previous, made]);
      setGroup(made.id);
      closeGroupInput();
      onGroupCreated?.(made);
    } catch (err) {
      setGroupError(err instanceof Error ? err.message : "Could not create the group.");
    } finally {
      setGroupBusy(false);
    }
  }

  function onGroupKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      // Adds the group instead of sending the whole form.
      event.preventDefault();
      void addGroup();
    } else if (event.key === "Escape") {
      // Closes the group field only, not the box.
      event.preventDefault();
      event.stopPropagation();
      closeGroupInput();
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const found = validateProjectForm({ name, prefix });
    setErrors(found);
    if (Object.keys(found).length > 0 || taken) return;
    setBusy(true);
    setError(null);
    try {
      const created = await createProject({
        name: name.trim(),
        description: description.trim(),
        prefix: prefix.trim().toLowerCase(),
        color,
        purpose,
        visibility: "private",
        isArchived: true,
        ...(group ? { groupId: group } : {}),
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
      <TextField
        label="Name"
        required
        placeholder="e.g. Checkout icons"
        value={name}
        maxLength={100}
        autoComplete="off"
        error={nameError}
        onChange={(event) => {
          setName(event.target.value);
          if (errors.name) setErrors((current) => ({ ...current, name: undefined }));
          if (!prefixEdited) setPrefix(suggestPrefix(event.target.value));
        }}
      />
      <TextAreaField label="Description" value={description} maxLength={500} placeholder="Add a short description (optional)" onChange={(event) => setDescription(event.target.value)} />
      <TextField
        label="Prefix"
        required
        placeholder="e.g. feather"
        value={prefix}
        maxLength={20}
        autoComplete="off"
        spellCheck={false}
        hint="Used in icon ids and CSS classes, for example feather-arrow-left."
        error={errors.prefix}
        onChange={(event) => {
          setPrefix(event.target.value);
          setPrefixEdited(true);
          if (errors.prefix) setErrors((current) => ({ ...current, prefix: undefined }));
        }}
      />
      <ColorSwatches legend="Accent Color" name={`${formId}-color`} value={color} onChange={setColor} colors={PROJECT_COLORS} />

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

      <div>
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <SelectField label="Group" value={group} onChange={(event) => setGroup(event.target.value)} disabled={addingGroup}>
              <option value={NONE}>General</option>
              {allGroups.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </SelectField>
          </div>
          <IconButton label="New group" variant="secondary" aria-expanded={addingGroup} onClick={() => (addingGroup ? closeGroupInput() : setAddingGroup(true))} className="shrink-0">
            <Plus aria-hidden="true" className="h-4.5 w-4.5" />
          </IconButton>
        </div>
        {addingGroup && (
          <div className="mt-2 flex items-center gap-2">
            <input
              aria-label="New group name"
              placeholder="New group name"
              value={groupName}
              maxLength={50}
              autoComplete="off"
              autoFocus
              aria-invalid={groupError ? true : undefined}
              onChange={(event) => {
                setGroupName(event.target.value);
                setGroupError(null);
              }}
              onKeyDown={onGroupKeyDown}
              className="h-9 min-w-0 flex-1 rounded-lg border border-input bg-background px-3 text-sm placeholder:text-muted-foreground focus:outline-2 focus:outline-offset-2 focus:outline-ring"
            />
            <Button size="sm" variant="primary" icon={<Check aria-hidden="true" className="h-4 w-4" />} loading={groupBusy} disabled={!groupName.trim()} onClick={() => void addGroup()}>
              Add group
            </Button>
            <IconButton label="Cancel new group" onClick={closeGroupInput} disabled={groupBusy}>
              <X aria-hidden="true" className="h-4 w-4" />
            </IconButton>
          </div>
        )}
        {groupError && (
          <p role="alert" className="mt-1 text-xs font-medium text-destructive">
            {groupError}
          </p>
        )}
      </div>

      <p className="flex items-center gap-2.5 rounded-lg bg-primary/10 px-3 py-2.5 text-[13px]">
        <Info aria-hidden="true" className="h-4 w-4 shrink-0 text-primary" />
        Starts as a private draft. Publish it when it is ready, then share it.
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
        <Button type="submit" variant="primary" loading={busy} disabled={!name.trim() || Boolean(taken) || addingGroup}>
          Create library
        </Button>
      </DialogFooter>
    </form>
  );
}
