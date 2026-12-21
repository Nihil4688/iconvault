// Asks before a library is shared with Sync Community (everyone in the organization, view only, listed in Community) or made private again.
import { updateProject } from "../../api/projects";
import type { ProjectSummary } from "../../api/types";
import ConfirmDialog from "../ui/ConfirmDialog";

type VisibilityDialogProps = {
  library: ProjectSummary | null;
  onClose: () => void;
  onChanged: (library: ProjectSummary, visibility: "organization" | "private") => void;
};

export default function VisibilityDialog({ library, onClose, onChanged }: VisibilityDialogProps) {
  // Private libraries join Sync Community; Sync Community ones become private.
  const goingPublic = library !== null && library.visibility === "private";
  const name = library?.name ?? "";

  return (
    <ConfirmDialog
      open={library !== null}
      title={goingPublic ? "Share with Sync Community" : "Make library private"}
      size="md"
      message={
        goingPublic ? (
          <div className="space-y-4">
            <p>
              Share <span className="font-semibold">“{name}”</span> with Sync Community? Everyone in the organization can find it in Community and open it. They can only view it and copy icons; people you invited as editors can still edit.
            </p>
          </div>
        ) : (
          <p>
            Are you sure you want to make <span className="font-semibold">“{name}”</span> private? It leaves Community, and only its owner, administrators and the people invited will be able to open it.
          </p>
        )
      }
      confirmLabel={goingPublic ? "Share" : "Make Private"}
      onClose={onClose}
      onConfirm={async () => {
        if (!library) return;
        if (goingPublic) {
          await updateProject(library.id, { visibility: "organization" });
          onChanged(library, "organization");
        } else {
          await updateProject(library.id, { visibility: "private" });
          onChanged(library, "private");
        }
      }}
    />
  );
}
