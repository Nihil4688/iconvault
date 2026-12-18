// Values of the Community group dropdown (CommunityGroupSelect).
import { createProjectGroup } from "../../api/projects";

// The choice for General: no group.
export const GENERAL_CHOICE = "general";
// The choice that makes a new group of your own, named in the box under the dropdown.
export const NEW_GROUP_CHOICE = "new-group";

// The group id to save for a choice: null for General.
export function groupIdOfChoice(choice: string): string | null {
  return choice === GENERAL_CHOICE ? null : choice;
}

// The dropdown's value for a library already in a group (General when it has none).
export function choiceOfGroupId(groupId: string | null): string {
  return groupId ?? GENERAL_CHOICE;
}

// Whether a choice is complete: something picked, and a name typed for a new group.
export function isGroupChoiceReady(choice: string, newGroupName: string): boolean {
  return choice !== "" && (choice !== NEW_GROUP_CHOICE || newGroupName.trim() !== "");
}

// The group id to save, making the new group first when that was the choice. The server refuses a name already used by anyone.
export async function resolveGroupChoice(choice: string, newGroupName: string): Promise<{ groupId: string | null; groupName: string | null }> {
  if (choice !== NEW_GROUP_CHOICE) return { groupId: groupIdOfChoice(choice), groupName: null };
  const group = await createProjectGroup(newGroupName.trim());
  return { groupId: group.id, groupName: group.name };
}
