// The actions menu of a library, shared by its card and the My projects table: Edit Details, Duplicate, who can open it, Edit in Draft / Publish for Community libraries, and Delete.
import { Archive, ArchiveRestore, Copy, Lock, Pencil, Trash2, Users } from "lucide-react";
import type { ProjectSummary } from "../../api/types";
import { isCommunity } from "../../lib/libraries";
import type { MenuAction } from "../ui/ActionMenu";

export type ProjectCardActions = {
  onEdit: (project: ProjectSummary) => void;
  onDuplicate: (project: ProjectSummary) => void;
  onShare: (project: ProjectSummary) => void;
  onToggleArchive: (project: ProjectSummary) => void;
  onToggleVisibility: (project: ProjectSummary) => void;
  onDelete: (project: ProjectSummary) => void;
};

export function libraryActions(project: ProjectSummary, { onEdit, onDuplicate, onToggleArchive, onToggleVisibility, onDelete }: ProjectCardActions): MenuAction[] {
  const actions: MenuAction[] = [{ label: "Duplicate", icon: <Copy aria-hidden="true" className="h-4 w-4" />, onSelect: () => onDuplicate(project) }];
  // The owner manages their own libraries; admins manage everyone's, so they get this on every card.
  if (project.access.canManage) {
    actions.unshift({ label: "Edit Details", icon: <Pencil aria-hidden="true" className="h-4 w-4" />, onSelect: () => onEdit(project) });
    // Who can open a draft is changed once it is published.
    if (!project.isArchived) {
      actions.push(
        project.visibility !== "private"
          ? { label: "Make Private", icon: <Lock aria-hidden="true" className="h-4 w-4" />, onSelect: () => onToggleVisibility(project) }
          : { label: "Share with Sync Community", icon: <Users aria-hidden="true" className="h-4 w-4" />, onSelect: () => onToggleVisibility(project) },
      );
    }
    // Draft is for Community only: "Edit" takes a library out of Sync Community while it is changed, "Publish" puts it back. A private library is only seen by its owner, so it has neither.
    if (isCommunity(project)) {
      actions.push(
        project.isArchived
          ? { label: "Publish", icon: <ArchiveRestore aria-hidden="true" className="h-4 w-4" />, onSelect: () => onToggleArchive(project) }
          : { label: "Edit in Draft", icon: <Archive aria-hidden="true" className="h-4 w-4" />, onSelect: () => onToggleArchive(project) },
      );
    }
    actions.push(
      { label: "Delete", icon: <Trash2 aria-hidden="true" className="h-4 w-4" />, onSelect: () => onDelete(project), destructive: true },
    );
  }
  return actions;
}
