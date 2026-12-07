import { useState, type FormEvent } from "react";
import { createProjectGroup, updateProjectGroup } from "../../api/projects";
import type { ProjectGroup } from "../../api/types";
import { Button } from "../ui/Button";
import Dialog from "../ui/Dialog";
import DialogFooter from "../ui/DialogFooter";
import { TextField } from "../ui/Fields";

type BaseProps = {
  open: boolean;
  onClose: () => void;
  onSaved: (groupName: string) => void;
};

type CreateProps = BaseProps & { mode: "create" };
type RenameProps = BaseProps & { mode: "rename"; group: ProjectGroup };
type ProjectGroupDialogProps = CreateProps | RenameProps;
type GroupFormCallbacks = Pick<BaseProps, "onClose" | "onSaved">;

export default function ProjectGroupDialog(props: ProjectGroupDialogProps) {
  const creating = props.mode === "create";
  return (
    <Dialog
      open={props.open}
      onClose={props.onClose}
      title={creating ? "Create project group" : "Rename project group"}
      description={creating ? "Groups keep related projects together in your workspace." : `Choose a new name for “${props.group.name}”.`}
      size="sm"
    >
      {creating ? (
        <CreateGroupForm onClose={props.onClose} onSaved={props.onSaved} />
      ) : (
        <RenameGroupForm group={props.group} onClose={props.onClose} onSaved={props.onSaved} />
      )}
    </Dialog>
  );
}

function CreateGroupForm({ onClose, onSaved }: GroupFormCallbacks) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const group = await createProjectGroup(name.trim());
      onSaved(group.name);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the group.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <TextField label="Group name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={50} autoComplete="off" placeholder="e.g. Brand refresh" />
      {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
      <DialogFooter>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button type="submit" variant="primary" loading={busy} disabled={!name.trim()}>Create group</Button>
      </DialogFooter>
    </form>
  );
}

function RenameGroupForm({ group, onClose, onSaved }: GroupFormCallbacks & { group: ProjectGroup }) {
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

