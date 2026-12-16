// Who may do what with a project. Pure functions: pass the signed-in actor (or null) and the project, get a yes/no. Sign-in is required for everything, so a missing actor is always denied.
//
// Rules:
//   admin            everything, on every project
//   owner            everything, on their own projects
//   editor           an active project shared with them as editor: view it and change its content; share it when the project allows that
//   viewer           an active project shared with them as viewer, or a public one: view it and copy icons out of it
//   anyone else      nothing (drafts are only for the owner and admins)
//   not signed in    nothing
//
// Someone becomes editor or viewer by being added to the project, or through general access for the owner's organization. The higher of the two counts.
// A private project is view only for everyone it is shared with: there are no editors until it is opened to the organization or made public.
// The same visibility rule exists as a database filter in projectVisibility.ts.

export type Actor = { id: string; isAdmin: boolean; organizationId?: string | null } | null | undefined;

export type ShareRole = "viewer" | "editor";

export type ProjectAccessInfo = {
  ownerId: unknown;
  visibility: "public" | "organization" | "private";
  isArchived?: boolean;
  organizationId?: unknown;
  organizationRole?: ShareRole | null;
  shares?: readonly { userId: unknown; role: ShareRole }[] | null;
  allowEditorSharing?: boolean | null;
};

export type AccessFlags = {
  canView: boolean;
  canCopyFrom: boolean;
  canEdit: boolean;
  canAddIcons: boolean;
  canShare: boolean;
  canManage: boolean;
};

// Whether editors may add people, for every project whose owner has not chosen. Set to false to let only owners and admins share.
export const EDITORS_CAN_SHARE_BY_DEFAULT = true;

export function editorsCanShare(project: Pick<ProjectAccessInfo, "allowEditorSharing">): boolean {
  return project.allowEditorSharing ?? EDITORS_CAN_SHARE_BY_DEFAULT;
}

function isOwner(actor: NonNullable<Actor>, project: ProjectAccessInfo): boolean {
  return project.ownerId != null && String(project.ownerId) === String(actor.id);
}

// Whether people can be editors of this project. A role saved earlier is kept, and counts again when the project stops being private.
export function allowsEditors(project: Pick<ProjectAccessInfo, "visibility">): boolean {
  return project.visibility !== "private";
}

// The role sharing gives the actor; null when the project is not open to them. Owners and admins are handled by the callers.
function sharedRole(actor: NonNullable<Actor>, project: ProjectAccessInfo): ShareRole | null {
  if (project.isArchived === true) return null;
  const roles: ShareRole[] = [];
  const share = project.shares?.find((item) => String(item.userId) === String(actor.id));
  if (share) roles.push(share.role);
  if (project.visibility === "organization" && actor.organizationId && project.organizationId != null && String(project.organizationId) === String(actor.organizationId)) {
    roles.push(project.organizationRole ?? "viewer");
  }
  if (project.visibility === "public") roles.push("viewer");
  if (roles.includes("editor") && allowsEditors(project)) return "editor";
  return roles.length > 0 ? "viewer" : null;
}

// Open the project, list its folders and icons, preview and download.
export function canView(actor: Actor, project: ProjectAccessInfo | null | undefined): boolean {
  if (!actor || !project) return false;
  return canManage(actor, project) || sharedRole(actor, project) !== null;
}

// Copy icons from this project into another one the actor can write to.
export function canCopyFrom(actor: Actor, project: ProjectAccessInfo | null | undefined): boolean {
  return canView(actor, project);
}

// Change the project's content: add, edit, move and delete icons and folders, build and delete builds.
export function canEdit(actor: Actor, project: ProjectAccessInfo | null | undefined): boolean {
  if (!actor || !project) return false;
  return canManage(actor, project) || sharedRole(actor, project) === "editor";
}

// Add people to the project and see who has access. Changing or removing people and general access need canManage.
export function canShare(actor: Actor, project: ProjectAccessInfo | null | undefined): boolean {
  if (!actor || !project) return false;
  return canManage(actor, project) || (canEdit(actor, project) && editorsCanShare(project));
}

// Change the project itself: rename, general access, archive, delete, transfer.
export function canManage(actor: Actor, project: ProjectAccessInfo | null | undefined): boolean {
  if (!actor || !project) return false;
  return actor.isAdmin || isOwner(actor, project);
}

// Everything the interface needs to decide which controls to show. Adding icons needs the same right as editing.
export function describeAccess(actor: Actor, project: ProjectAccessInfo | null | undefined): AccessFlags {
  const edit = canEdit(actor, project);
  return {
    canView: canView(actor, project),
    canCopyFrom: canCopyFrom(actor, project),
    canEdit: edit,
    canAddIcons: edit,
    canShare: canShare(actor, project),
    canManage: canManage(actor, project),
  };
}
