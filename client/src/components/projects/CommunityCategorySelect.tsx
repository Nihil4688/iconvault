// The "Community category" dropdown, used when a library is shared with Sync Community (the Share with Sync Community box and the Share box). Admins set up the categories; there is no General, so a category must be picked. It starts on "Select a category" unless the library already has one (kept from when it was last shared).
import type { CommunityCategory } from "../../api/types";
import { SelectField } from "../ui/Fields";

type CommunityCategorySelectProps = {
  // "" (nothing picked yet) or a category id.
  value: string;
  onChange: (value: string) => void;
  categories: CommunityCategory[] | null;
  loading: boolean;
  loadError: boolean;
  disabled?: boolean;
};

export default function CommunityCategorySelect({ value, onChange, categories, loading, loadError, disabled = false }: CommunityCategorySelectProps) {
  const none = !loading && !loadError && categories !== null && categories.length === 0;
  const hint = loadError
    ? "Could not load the Community categories. Close this and try again."
    : none
      ? "There are no Community categories yet, so it cannot be shared with Sync Community. Ask an admin to add one."
      : "Where it shows in Community.";
  return (
    <SelectField label="Community category" hint={hint} value={value} required onChange={(event) => onChange(event.target.value)} disabled={disabled || loading || none || loadError}>
      <option value="" disabled>
        {loading ? "Loading categories…" : "Select a category"}
      </option>
      {(categories ?? []).map((category) => (
        <option key={category.id} value={category.id}>
          {category.name} · {category.projectCount} {category.projectCount === 1 ? "library" : "libraries"}
        </option>
      ))}
    </SelectField>
  );
}
