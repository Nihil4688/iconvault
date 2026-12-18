// Projects API: list, create, read, update, delete, duplicate, export and import. All calls need a signed-in user.
import { http } from "./http";
import { filenameFromDisposition } from "./icons";
import type { CommunityGroup, CreateProjectInput, DownloadedFile, ListProjectsParams, ProjectDetail, ProjectGroup, ProjectImportResult, ProjectList, ProjectSummary, UpdateProjectInput } from "./types";

export async function listProjects(params: ListProjectsParams = {}): Promise<ProjectList> {
  const { data } = await http.get<ProjectList>("/api/projects", { params });
  return data;
}

// Every project the person can see, drafts included, newest activity first.
export async function listAllProjects(): Promise<ProjectSummary[]> {
  const all: ProjectSummary[] = [];
  for (let page = 1; ; page += 1) {
    const { projects, total } = await listProjects({ status: "all", page, limit: 100 });
    all.push(...projects);
    if (projects.length === 0 || all.length >= total) return all;
  }
}

// Saves the order of your own groups, first to last, and returns the groups in their new order.
export async function reorderProjectGroups(groupIds: string[]): Promise<ProjectGroup[]> {
  const { data } = await http.put<{ groups: ProjectGroup[] }>("/api/projects/groups/order", { groupIds });
  return data.groups;
}

export async function listCommunityGroups(): Promise<CommunityGroup[]> {
  const { data } = await http.get<{ groups: CommunityGroup[] }>("/api/projects/groups/community");
  return data.groups;
}

export async function listProjectGroups(): Promise<ProjectGroup[]> {
  const { data } = await http.get<{ groups: ProjectGroup[] }>("/api/projects/groups");
  return data.groups;
}

export async function createProjectGroup(name: string): Promise<ProjectGroup> {
  const { data } = await http.post<ProjectGroup>("/api/projects/groups", { name });
  return data;
}

export async function updateProjectGroup(groupId: string, name: string): Promise<ProjectGroup> {
  const { data } = await http.patch<ProjectGroup>(`/api/projects/groups/${encodeURIComponent(groupId)}`, { name });
  return data;
}

export async function deleteProjectGroup(groupId: string): Promise<{ deleted: boolean }> {
  const { data } = await http.delete<{ deleted: boolean }>(`/api/projects/groups/${encodeURIComponent(groupId)}`);
  return data;
}

export async function createProject(input: CreateProjectInput): Promise<ProjectDetail> {
  const { data } = await http.post<ProjectDetail>("/api/projects", input);
  return data;
}

export async function getProject(projectId: string): Promise<ProjectDetail> {
  const { data } = await http.get<ProjectDetail>(`/api/projects/${encodeURIComponent(projectId)}`);
  return data;
}

// Font libraries: where the Unicode values begin. Every icon is renumbered from it, in its current order.
export async function setStartCodepoint(projectId: string, startCodepoint: string): Promise<{ startCodepoint: string; renumbered: number }> {
  const { data } = await http.put<{ startCodepoint: string; renumbered: number }>(`/api/projects/${encodeURIComponent(projectId)}/start-codepoint`, { startCodepoint });
  return data;
}

export async function updateProject(projectId: string, input: UpdateProjectInput): Promise<ProjectDetail> {
  const { data } = await http.patch<ProjectDetail>(`/api/projects/${encodeURIComponent(projectId)}`, input);
  return data;
}

// Deletes the project with all its folders, icons and versions.
export async function deleteProject(projectId: string): Promise<{ deletedIcons: number; deletedFolders: number }> {
  const { data } = await http.delete<{ deletedIcons: number; deletedFolders: number }>(`/api/projects/${encodeURIComponent(projectId)}`);
  return data;
}

// Copies a project you can see into a new private project you own.
export async function duplicateProject(projectId: string): Promise<ProjectDetail> {
  const { data } = await http.post<ProjectDetail>(`/api/projects/${encodeURIComponent(projectId)}/duplicate`);
  return data;
}

// The whole project as one ZIP (settings, folders, icons). Hand the result to triggerBrowserDownload (utils/zipBundle.ts).
export async function exportProject(projectId: string): Promise<DownloadedFile> {
  const response = await http.get<Blob>(`/api/projects/${encodeURIComponent(projectId)}/export`, { responseType: "blob" });
  return { blob: response.data, filename: filenameFromDisposition(response.headers["content-disposition"], "project-export.zip") };
}

// Creates a new private project from an export ZIP.
export async function importProject(file: File): Promise<ProjectImportResult> {
  const form = new FormData();
  form.append("file", file);
  const { data } = await http.post<ProjectImportResult>("/api/projects/import", form);
  return data;
}
