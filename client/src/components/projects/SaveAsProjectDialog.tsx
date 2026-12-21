import { useState, type FormEvent } from "react";
import { duplicateProject } from "../../api/projects";
import type { ProjectDetail, ProjectSummary } from "../../api/types";
import { Button } from "../ui/Button";
import Dialog from "../ui/Dialog";
import DialogFooter from "../ui/DialogFooter";
import { TextField } from "../ui/Fields";

type SaveAsProjectDialogProps = {
  project: ProjectSummary | null;
  onClose: () => void;
  onSaved: (project: ProjectDetail) => void;
};

export default function SaveAsProjectDialog({ project, onClose, onSaved }: SaveAsProjectDialogProps) {
  return (
    <Dialog open={project !== null} onClose={onClose} dismissOnBackdrop={false} title="Save project as" description="Choose a name for the new private project.">
      {project && <SaveAsProjectForm key={project.id} project={project} onClose={onClose} onSaved={onSaved} />}
    </Dialog>
  );
}

function SaveAsProjectForm({ project, onClose, onSaved }: SaveAsProjectDialogProps & { project: ProjectSummary }) {
  const [name, setName] = useState(`${project.name} (Copy)`.slice(0, 100));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim() || busy) return;

    setBusy(true);
    setError(null);
    try {
      const saved = await duplicateProject(project.id, name.trim());
      onSaved(saved);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the project.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <TextField label="Project name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={100} autoComplete="off" />
      {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
      <DialogFooter>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button type="submit" variant="primary" loading={busy} disabled={!name.trim()}>Save as</Button>
      </DialogFooter>
    </form>
  );
}
