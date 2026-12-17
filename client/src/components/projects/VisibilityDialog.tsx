// Asks before a library is shared with Sync Community (everyone in the organization, view only, listed in Community) or made private again. Sharing it also asks which Community group it shows in: General (no group) unless one of the groups already in Community is picked, including groups other people made.
import { useState } from "react";
import { listCommunityGroups, updateProject } from "../../api/projects";
import type { ProjectSummary } from "../../api/types";
import ConfirmDialog from "../ui/ConfirmDialog";
import { SelectField } from "../ui/Fields";
import { useResource } from "../../hooks/useResource";

// The dropdown's value for General: no group.
const GENERAL = "";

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
  // The choice belongs to the library it was made for, so the box starts on General each time.
  const [picks, setPicks] = useState<{ libraryId: string | null; value: string }>({ libraryId: null, value: GENERAL });
  const choice = picks.libraryId === libraryId ? picks.value : GENERAL;

  const name = library?.name ?? "";
  const picked = groups?.find((group) => group.id === choice) ?? null;
  const hint = loadError
    ? "Could not load the Community groups. It moves to General; you can try again later."
    : groups && groups.length === 0
      ? "No groups are in Community yet, so it moves to General."
      : "It moves to General unless you pick a group. Groups made by others stay theirs; your library is only shown in them.";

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
            <SelectField label="Community group" hint={hint} value={choice} onChange={(event) => setPicks({ libraryId, value: event.target.value })} disabled={loading}>
              <option value={GENERAL}>{loading ? "Loading groups…" : "General (no group)"}</option>
              {(groups ?? []).map((group) => (
                <option key={group.id} value={group.id}>
                  {group.name} · {group.mine ? "yours" : `by ${group.ownerName}`} · {group.projectCount} {group.projectCount === 1 ? "library" : "libraries"}
                </option>
              ))}
            </SelectField>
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
          await updateProject(library.id, { visibility: "organization", groupId: picked ? picked.id : null });
          onChanged(library, "organization", picked?.name ?? null);
        } else {
          await updateProject(library.id, { visibility: "private" });
          onChanged(library, "private", null);
        }
      }}
    />
  );
}
