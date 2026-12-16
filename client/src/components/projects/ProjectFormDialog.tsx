// Edit a library's details: name, description, prefix, accent colour and who can see it. The type (sprite or font) is chosen once, when it is created (NewLibraryDialog). A server error is shown inside the dialog and nothing closes.
import { Building2, Globe, Lock } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { updateProject } from "../../api/projects";
import type { ProjectDetail, ProjectSummary, ProjectVisibility } from "../../api/types";
import { PROJECT_COLORS, validateProjectForm, type ProjectFormErrors } from "../../lib/projectForm";
import { Button } from "../ui/Button";
import Dialog from "../ui/Dialog";
import DialogFooter from "../ui/DialogFooter";
import { TextAreaField, TextField } from "../ui/Fields";
import { ColorSwatches, RadioCardGroup } from "../ui/RadioCardGroup";

type ProjectFormDialogProps = {
  // The library being edited; null while the dialog is closed.
  project: ProjectSummary | null;
  onClose: () => void;
  onSaved: (project: ProjectDetail) => void;
};

export default function ProjectFormDialog({ project, onClose, onSaved }: ProjectFormDialogProps) {
  return (
    <Dialog open={project !== null} onClose={onClose} dismissOnBackdrop={false} title="Edit library">
      {project && <ProjectForm project={project} onClose={onClose} onSaved={onSaved} />}
    </Dialog>
  );
}

function ProjectForm({ project, onClose, onSaved }: ProjectFormDialogProps & { project: ProjectSummary }) {
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description);
  const [prefix, setPrefix] = useState(project.prefix);
  const [color, setColor] = useState(project.color);
  const [visibility, setVisibility] = useState<ProjectVisibility>(project.visibility);
  const [errors, setErrors] = useState<ProjectFormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fieldGroupId = useId();

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found = validateProjectForm({ name, prefix });
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setBusy(true);
    setServerError(null);
    try {
      const saved = await updateProject(project.id, { name: name.trim(), description: description.trim(), prefix: prefix.trim().toLowerCase(), color, visibility });
      onSaved(saved);
      onClose();
    } catch (err) {
      setServerError(err instanceof Error ? err.message : "Could not save the library.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <TextField
        label="Name"
        placeholder="Enter library name"
        required
        value={name}
        maxLength={100}
        autoComplete="off"
        error={errors.name}
        onChange={(event) => {
          setName(event.target.value);
          if (errors.name) setErrors((current) => ({ ...current, name: undefined }));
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
        onChange={(event) => setPrefix(event.target.value)}
      />
      <ColorSwatches legend="Accent Color" name={`${fieldGroupId}-color`} value={color} onChange={setColor} colors={PROJECT_COLORS} />
      <RadioCardGroup
        legend="Who Can See It"
        name={`${fieldGroupId}-visibility`}
        value={visibility}
        onChange={setVisibility}
        options={[
          { value: "private", label: "Private", description: "Only you and people you share it with.", icon: <Lock aria-hidden="true" className="h-4 w-4" /> },
          { value: "public", label: "Public", description: "Listed in Community. Others can look at it and copy icons. Only you and editors you add can change it.", icon: <Globe aria-hidden="true" className="h-4 w-4" /> },
          ...(project.visibility === "organization" ? [{ value: "organization" as const, label: "Organization", description: "Everyone in the owner's organization.", icon: <Building2 aria-hidden="true" className="h-4 w-4" /> }] : []),
        ]}
      />
      {serverError && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {serverError}
        </p>
      )}
      <DialogFooter>
        <Button variant="secondary" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={busy}>
          Save Changes
        </Button>
      </DialogFooter>
    </form>
  );
}
