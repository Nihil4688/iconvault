// Values of the Community group dropdown (CommunityGroupSelect).

// The choice for General: no group.
export const GENERAL_CHOICE = "general";

// The group id to save for a choice: null for General.
export function groupIdOfChoice(choice: string): string | null {
  return choice === GENERAL_CHOICE ? null : choice;
}

// The dropdown's value for a library already in a group (General when it has none).
export function choiceOfGroupId(groupId: string | null): string {
  return groupId ?? GENERAL_CHOICE;
}
