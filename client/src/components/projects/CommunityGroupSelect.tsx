// The "Community group" dropdown, used when a library is shared with Sync Community (the Share with Sync Community box and the Share box). It has no default: it starts on "Select the group", and General (no group) is one of the choices, next to the groups already in Community. "+ New group…" makes a group of your own: a name box appears under the dropdown, and the group is made when the library is saved.
import type { CommunityGroup } from "../../api/types";
import { SelectField, TextField } from "../ui/Fields";
import { GENERAL_CHOICE, NEW_GROUP_CHOICE } from "./communityGroups";

type CommunityGroupSelectProps = {
  // "" (nothing picked yet), GENERAL_CHOICE, NEW_GROUP_CHOICE, or a group id.
  value: string;
  onChange: (value: string) => void;
  groups: CommunityGroup[] | null;
  loading: boolean;
  loadError: boolean;
  disabled?: boolean;
  // The group the library is in now, when it is not one of `groups` (it is not listed in Community, for example while a draft).
  currentGroupId?: string | null;
  // The name typed for a new group (shown when value is NEW_GROUP_CHOICE).
  newGroupName: string;
  onNewGroupName: (name: string) => void;
};

export default function CommunityGroupSelect({ value, onChange, groups, loading, loadError, disabled = false, currentGroupId = null, newGroupName, onNewGroupName }: CommunityGroupSelectProps) {
  const hint = loadError
    ? "Could not load the Community groups. You can still pick General or make a new group."
    : groups && groups.length === 0
      ? "No groups are in Community yet. Pick General, or make a new group."
      : "Where it shows in Community. Groups made by others stay theirs; your library is only shown in them.";
  const unlisted = currentGroupId !== null && !(groups ?? []).some((group) => group.id === currentGroupId);
  return (
    <div className="space-y-2.5">
      <SelectField label="Community group" hint={hint} value={value} required onChange={(event) => onChange(event.target.value)} disabled={disabled || loading}>
        <option value="" disabled>
          {loading ? "Loading groups…" : "Select the group"}
        </option>
        <option value={GENERAL_CHOICE}>General (no group)</option>
        {unlisted && <option value={currentGroupId}>Its current group</option>}
        {(groups ?? []).map((group) => (
          <option key={group.id} value={group.id}>
            {group.name} · {group.mine ? "yours" : `by ${group.ownerName}`} · {group.projectCount} {group.projectCount === 1 ? "library" : "libraries"}
          </option>
        ))}
        <option value={NEW_GROUP_CHOICE}>+ New group…</option>
      </SelectField>
      {value === NEW_GROUP_CHOICE && (
        <TextField label="New group name" required autoFocus maxLength={50} value={newGroupName} onChange={(event) => onNewGroupName(event.target.value)} disabled={disabled} placeholder="e.g. Payment icons" hint="A group of your own. Others can put their Sync Community libraries in it too." />
      )}
    </div>
  );
}
