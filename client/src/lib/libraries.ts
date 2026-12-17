// How the home screen sorts libraries: into My libraries, Shared and Community, and into groups inside each. ("Library" is the word on the screen; the code and the server call it a project.)
import type { ProjectGroup, ProjectSummary } from "../api/types";

export const CATEGORIES = ["mine", "shared", "community"] as const;
export type LibraryCategory = (typeof CATEGORIES)[number];
// "all" is Home, which shows the three categories together.
export type LibraryTab = "all" | LibraryCategory;

// The group of libraries that are in no group.
export const GENERAL = "general";

export type LibraryGroup = { id: string; name: string; items: ProjectSummary[]; group: ProjectGroup | null };

// "My projects" in Community: your own Community libraries from every group and General, in one place, so you can find and update what you contributed. It sits above the groups and is not a real group.
export const MY_PROJECTS = "my-projects";

export function myCommunityProjects(projects: ProjectSummary[], userId: string): LibraryGroup {
  return { id: MY_PROJECTS, name: "My projects", items: userId ? projects.filter((project) => isCommunity(project) && project.owner.id === userId) : [], group: null };
}

// Community holds the Sync Community libraries (everyone in the organization). A Community library of one's own is listed twice on purpose: in My libraries and in Community. One also shared by name is in both Shared and Community.
export function isCommunity(project: Pick<ProjectSummary, "visibility">): boolean {
  return project.visibility === "organization";
}

export function inCategory(project: ProjectSummary, category: LibraryCategory, userId: string): boolean {
  const mine = project.owner.id === userId;
  if (category === "mine") return mine;
  if (category === "community") return isCommunity(project);
  return !mine && project.sharedWithMe;
}

// The groups of one category: your own groups first, then other people's, then General. Your own empty groups are kept in My libraries only.
export function groupLibraries(projects: ProjectSummary[], category: LibraryCategory, groups: ProjectGroup[], userId: string): LibraryGroup[] {
  const items = projects.filter((project) => inCategory(project, category, userId));
  const known = new Set(groups.map((group) => group.id));
  const result: LibraryGroup[] = [...groups]
    .sort((a, b) => Number(b.canManage) - Number(a.canManage))
    .map((group) => ({ id: group.id, name: group.name, items: items.filter((project) => project.groupId === group.id), group }))
    .filter((entry) => entry.items.length > 0 || (category === "mine" && entry.group.canManage));
  const loose = items.filter((project) => !project.groupId || !known.has(project.groupId));
  if (loose.length > 0) result.push({ id: GENERAL, name: "General", items: loose, group: null });
  return result;
}

export const SORTS = { updated: "Last Updated", created: "Date Created", name: "Name (A-Z)", icons: "Icon Count" } as const;
export type LibrarySort = keyof typeof SORTS;

export function sortLibraries(projects: ProjectSummary[], sort: LibrarySort): ProjectSummary[] {
  const compare: Record<LibrarySort, (a: ProjectSummary, b: ProjectSummary) => number> = {
    updated: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
    created: (a, b) => b.createdAt.localeCompare(a.createdAt),
    name: (a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }),
    icons: (a, b) => b.iconCount - a.iconCount || a.name.localeCompare(b.name),
  };
  return [...projects].sort(compare[sort]);
}
