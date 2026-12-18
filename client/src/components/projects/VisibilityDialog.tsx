// Asks before a library is shared with Sync Community (everyone in the organization, view only, listed in Community) or made private again. Sharing it also asks which Community group it shows in; nothing is picked at first, and General (no group) is one of the choices next to the groups already in Community, including groups other people made, or "+ New group…" to make one of your own.
import { useState } from "react";
import { listCommunityGroups, updateProject } from "../../api/projects";
import type { ProjectSummary } from "../../api/types";
import ConfirmDialog from "../ui/ConfirmDialog";
import { useResource } from "../../hooks/useResource";
import CommunityGroupSelect from "./CommunityGroupSelect";
import { isGroupChoiceReady, resolveGroupChoice } from "./communityGroups";

type VisibilityDialogProps = {
  library: ProjectSummary | null;
  onClose: () => void;
  // Called after the server saved it. `groupName` is the Community group it joined, or null for General; only set when it joined Sync Community.
  onChanged: (library: ProjectSummary, visibility: "organization" | "private", groupName: string | null) => void;
};

export default function VisibilityDialog({ library, onClose, onChanged }: VisibilityDialogProps) {
  // Private libraries join Sync Community; Sync Community ones become private.
  const goingPublic = library !== null && library.visibility === "private";
  const libraryId = library?.id ?? null;
  // Loaded again each time the box opens for making a library public.
  const community = useResource(goingPublic ? `community-groups:${libraryId}` : null, listCommunityGroups);
  const loading = community.loading;
  const loadError = !loading && community.error !== null;
  const groups = loading || loadError ? null : (community.data ?? null);
  // The choice belongs to the library it was made for, so the box starts with nothing picked each time.
  const [picks, setPicks] = useState<{ libraryId: string | null; value: string; newName: string }>({ libraryId: null, value: "", newName: "" });
  const choice = picks.libraryId === libraryId ? picks.value : "";
  const newName = picks.libraryId === libraryId ? picks.newName : "";

  const name = library?.name ?? "";
  const picked = groups?.find((group) => group.id === choice) ?? null;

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
            <CommunityGroupSelect value={choice} onChange={(value) => setPicks({ libraryId, value, newName })} groups={groups} loading={loading} loadError={loadError} newGroupName={newName} onNewGroupName={(name) => setPicks({ libraryId, value: choice, newName: name })} />
          </div>
        ) : (
          <p>
            Are you sure you want to make <span className="font-semibold">“{name}”</span> private? It leaves Community, and only its owner, administrators and the people invited will be able to open it.
          </p>
        )
      }
      confirmLabel={goingPublic ? "Share" : "Make Private"}
      // A Community group must be picked first (General is one of the choices), and a new group needs a name.
      confirmDisabled={goingPublic && !isGroupChoiceReady(choice, newName)}
      onClose={onClose}
      onConfirm={async () => {
        if (!library) return;
        if (goingPublic) {
          if (!isGroupChoiceReady(choice, newName)) return;
          // A new group is made first; if its name is taken, the box shows why and nothing is shared.
          const { groupId, groupName } = await resolveGroupChoice(choice, newName);
          await updateProject(library.id, { visibility: "organization", groupId });
          onChanged(library, "organization", groupName ?? picked?.name ?? null);
        } else {
          await updateProject(library.id, { visibility: "private" });
          onChanged(library, "private", null);
        }
      }}
    />
  );
}
