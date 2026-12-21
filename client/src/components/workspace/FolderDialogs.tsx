// Dialogs for folder actions: name a new or renamed folder, and choose a new parent when moving one.
import { useState, type FormEvent } from "react";
import { Button } from "../ui/Button";
import Dialog from "../ui/Dialog";
import DialogFooter from "../ui/DialogFooter";
import { TextField } from "../ui/Fields";

type FolderNameDialogProps = {
  open: boolean;
  title: string;
  submitLabel: string;
  nameLabel?: string;
  initialName?: string;
  onClose: () => void;
  onSubmit: (name: string) => Promise<void>;
};

export function FolderNameDialog({ open, title, submitLabel, nameLabel = "Folder Name", initialName = "", onClose, onSubmit }: FolderNameDialogProps) {
  return (
    <Dialog open={open} onClose={onClose} title={title} size="sm">
      <NameForm submitLabel={submitLabel} nameLabel={nameLabel} initialName={initialName} onClose={onClose} onSubmit={onSubmit} />
    </Dialog>
  );
}

function NameForm({ submitLabel, nameLabel = "Folder Name", initialName, onClose, onSubmit }: Pick<FolderNameDialogProps, "submitLabel" | "nameLabel" | "onClose" | "onSubmit"> & { initialName: string }) {
  const [name, setName] = useState(initialName);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Enter a name.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit(trimmed);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the folder.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      <TextField label={nameLabel} value={name} autoFocus maxLength={100} required autoComplete="off" error={error ?? undefined} onChange={(event) => setName(event.target.value)} />
      <DialogFooter>
        <Button variant="secondary" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={busy}>
          {submitLabel}
        </Button>
      </DialogFooter>
    </form>
  );
}

