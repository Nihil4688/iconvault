// Asks before a library is shared with Sync Community (everyone in the organization, view only, listed in Community) or made private again. Sharing it also asks for its Community category (set up by admins); there is no General, so one must be picked. A library shared before starts on the category it kept.
import { useState } from "react";
import { listCategories } from "../../api/categories";
import { updateProject } from "../../api/projects";
import type { ProjectSummary } from "../../api/types";
import ConfirmDialog from "../ui/ConfirmDialog";
import { useResource } from "../../hooks/useResource";
import CommunityCategorySelect from "./CommunityCategorySelect";

type VisibilityDialogProps = {
  library: ProjectSummary | null;
  onClose: () => void;
  // Called after the server saved it. `categoryName` is its Community category; only set when it joined Sync Community.
  onChanged: (library: ProjectSummary, visibility: "organization" | "private", categoryName: string | null) => void;
};

export default function VisibilityDialog({ library, onClose, onChanged }: VisibilityDialogProps) {
  // Private libraries join Sync Community; Sync Community ones become private.
  const goingPublic = library !== null && library.visibility === "private";
  const libraryId = library?.id ?? null;
  // Loaded again each time the box opens for making a library public.
  const community = useResource(goingPublic ? `community-categories:${libraryId}` : null, listCategories);
  const loading = community.loading;
  const loadError = !loading && community.error !== null;
  const categories = loading || loadError ? null : (community.data ?? null);
  // The choice belongs to the library it was made for. It starts on the category the library kept, if that still exists, else on nothing.
  const [picks, setPicks] = useState<{ libraryId: string | null; value: string }>({ libraryId: null, value: "" });
  const kept = library?.categoryId && categories?.some((category) => category.id === library.categoryId) ? library.categoryId : "";
  const choice = picks.libraryId === libraryId ? picks.value : kept;

  const name = library?.name ?? "";
  const picked = categories?.find((category) => category.id === choice) ?? null;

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
            <CommunityCategorySelect value={choice} onChange={(value) => setPicks({ libraryId, value })} categories={categories} loading={loading} loadError={loadError} />
          </div>
        ) : (
          <p>
            Are you sure you want to make <span className="font-semibold">“{name}”</span> private? It leaves Community, and only its owner, administrators and the people invited will be able to open it.
          </p>
        )
      }
      confirmLabel={goingPublic ? "Share" : "Make Private"}
      // A Community category must be picked first.
      confirmDisabled={goingPublic && picked === null}
      onClose={onClose}
      onConfirm={async () => {
        if (!library) return;
        if (goingPublic) {
          if (!picked) return;
          await updateProject(library.id, { visibility: "organization", categoryId: picked.id });
          onChanged(library, "organization", picked.name);
        } else {
          await updateProject(library.id, { visibility: "private" });
          onChanged(library, "private", null);
        }
      }}
    />
  );
}
