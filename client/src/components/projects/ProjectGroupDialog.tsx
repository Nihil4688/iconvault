// Renames one of the person's groups. New groups are made in the sidebar (LibraryNav) or in the New library box.
import { useState, type FormEvent } from "react";
import { updateProjectGroup } from "../../api/projects";
import type { ProjectGroup } from "../../api/types";
import { Button } from "../ui/Button";
import Dialog from "../ui/Dialog";
import DialogFooter from "../ui/DialogFooter";
import { TextField } from "../ui/Fields";

type ProjectGroupDialogProps = {
  open: boolean;
  group: ProjectGroup;
  onClose: () => void;
  onSaved: (groupName: string) => void;
};

export default function ProjectGroupDialog({ open, ...rest }: ProjectGroupDialogProps) {
  return (
    <Dialog open={open} onClose={rest.onClose} title="Rename group" description={`Choose a new name for “${rest.group.name}”.`} size="sm">
      <RenameGroupForm {...rest} />
    </Dialog>
  );
}

function RenameGroupForm({ group, onClose, onSaved }: Omit<ProjectGroupDialogProps, "open">) {
  const [name, setName] = useState(group.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const updated = await updateProjectGroup(group.id, name.trim());
      onSaved(updated.name);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not rename the group.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <TextField label="Group name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={50} autoComplete="off" />
      {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
      <DialogFooter>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button type="submit" variant="primary" loading={busy} disabled={!name.trim()}>Save group</Button>
      </DialogFooter>
    </form>
  );
}
