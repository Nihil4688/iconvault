// Community categories: everyone lists them (to pick one when sharing with Sync Community); only admins add, rename, arrange and delete them.
import { http } from "./http";
import type { CommunityCategory } from "./types";

export async function listCategories(): Promise<CommunityCategory[]> {
  const { data } = await http.get<{ categories: CommunityCategory[] }>("/api/community-categories");
  return data.categories;
}

export async function createCategory(name: string): Promise<CommunityCategory> {
  const { data } = await http.post<CommunityCategory>("/api/community-categories", { name });
  return data;
}

export async function renameCategory(id: string, name: string): Promise<CommunityCategory> {
  const { data } = await http.patch<CommunityCategory>(`/api/community-categories/${id}`, { name });
  return data;
}

// Every category id, first to last.
export async function reorderCategories(categoryIds: string[]): Promise<CommunityCategory[]> {
  const { data } = await http.put<{ categories: CommunityCategory[] }>("/api/community-categories/order", { categoryIds });
  return data.categories;
}

// moveTo: where its libraries go; needed when it still holds any.
export async function deleteCategory(id: string, moveTo?: string): Promise<{ deleted: string; moved: number }> {
  const { data } = await http.delete<{ deleted: string; moved: number }>(`/api/community-categories/${id}`, { data: moveTo ? { moveTo } : {} });
  return data;
}
