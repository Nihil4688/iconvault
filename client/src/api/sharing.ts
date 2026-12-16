// Sharing API: who can open a project, adding and removing people, general access, and the colleagues to choose from.
import { http } from "./http";
import type { MemberList, PersonRef, ProjectSharing, ShareRole, UpdateSharingInput } from "./types";

const base = (projectId: string) => `/api/projects/${encodeURIComponent(projectId)}/sharing`;

export async function getSharing(projectId: string): Promise<ProjectSharing> {
  const { data } = await http.get<ProjectSharing>(base(projectId));
  return data;
}

// General access and whether editors may share. Owner or admin only.
export async function updateSharing(projectId: string, input: UpdateSharingInput): Promise<ProjectSharing> {
  const { data } = await http.patch<ProjectSharing>(base(projectId), input);
  return data;
}

export async function addPeople(projectId: string, people: PersonRef[], role: ShareRole): Promise<ProjectSharing> {
  const { data } = await http.post<ProjectSharing>(`${base(projectId)}/people`, { people, role });
  return data;
}

export async function changeRole(projectId: string, userId: string, role: ShareRole): Promise<ProjectSharing> {
  const { data } = await http.patch<ProjectSharing>(`${base(projectId)}/people/${encodeURIComponent(userId)}`, { role });
  return data;
}

export async function removePerson(projectId: string, userId: string): Promise<ProjectSharing> {
  const { data } = await http.delete<ProjectSharing>(`${base(projectId)}/people/${encodeURIComponent(userId)}`);
  return data;
}

// People to suggest: the user's own organization and people they already share projects with (50 at most; search to narrow it), plus the owner of a full email address.
export async function listMembers(search: string): Promise<MemberList> {
  const { data } = await http.get<MemberList>("/api/members", { params: search ? { search } : {} });
  return data;
}
