// The part of the Share box that decides who can open a project, the same for private, organization and public projects. Everyone who may share sees who has access and can add people as viewers or editors (suggested with their photo while typing); people who may only view see the owner, their own access and the general access. A private library is view only for everyone added, so it shows "Can view" instead of a choice. The owner and admins can also change roles, remove people and set general access (only these people, the owner's organization, or everyone).
import { Building2, Globe, Lock, X } from "lucide-react";
import { useId, useState, type KeyboardEvent } from "react";
import { addPeople, changeRole, getSharing, listMembers, removePerson, updateSharing } from "../../api/sharing";
import type { Person, PersonRef, ProjectSharing, ProjectVisibility, ShareRole } from "../../api/types";
import { useAuth } from "../../context/AuthContext";
import { useDebounced } from "../../hooks/useDebounced";
import { useResource } from "../../hooks/useResource";
import { cn } from "../../lib/cn";
import { Button } from "../ui/Button";
import { SelectField } from "../ui/Fields";
import HighlightText from "../ui/HighlightText";
import PersonAvatar from "../ui/PersonAvatar";

const ROLE_LABELS: Record<ShareRole, string> = { viewer: "Can view", editor: "Can edit" };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ACCESS_ICONS = { private: Lock, organization: Building2, public: Globe } as const;

// Someone picked but not added yet: a colleague from the list, or an email typed in full.
type Picked = { email: string; label: string; picture: string | null; ref: PersonRef };

const nameOf = (person: Person) => person.displayName || person.email;

const roleOptions = (
  <>
    <option value="viewer">{ROLE_LABELS.viewer}</option>
    <option value="editor">{ROLE_LABELS.editor}</option>
  </>
);

// Photo, name and address. `highlight` marks the typed text.
function PersonLine({ person, note, highlight = "" }: { person: Person; note?: string | null; highlight?: string }) {
  const details = [person.email, note].filter(Boolean);
  return (
    <>
      <PersonAvatar name={nameOf(person)} picture={person.picture} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-foreground">
          <HighlightText text={nameOf(person)} query={highlight} />
        </span>
        {details.length > 0 && (
          <span className="block truncate text-xs text-muted-foreground" title={details.join(" · ")}>
            {person.email && <HighlightText text={person.email} query={highlight} />}
            {person.email && note ? " · " : ""}
            {note}
          </span>
        )}
      </span>
    </>
  );
}

export default function SharingPanel({ projectId, onChanged }: { projectId: string; onChanged?: (() => void) | undefined }) {
  const { currentUser } = useAuth();
  const inputId = useId();
  const loaded = useResource(`sharing:${projectId}`, () => getSharing(projectId));
  // Every change answers with the new state, which replaces what was loaded.
  const [changed, setChanged] = useState<ProjectSharing | null>(null);
  const sharing = changed ?? loaded.data;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");

  const [text, setText] = useState("");
  const [listOpen, setListOpen] = useState(false);
  const [picked, setPicked] = useState<Picked[]>([]);
  const [role, setRole] = useState<ShareRole>("viewer");
  const search = useDebounced(text.trim(), 250);
  const canShare = sharing?.access.canShare === true;
  const members = useResource(canShare ? `members:${search}` : null, () => listMembers(search).then((result) => ({ ...result, forSearch: search })));

  async function run(action: () => Promise<ProjectSharing>, done: string): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    setError(null);
    setStatus("");
    try {
      setChanged(await action());
      setStatus(done);
      onChanged?.();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not change who has access.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  function pick(next: Picked) {
    setPicked((previous) => (previous.some((item) => item.email === next.email) ? previous : [...previous, next]));
    setText("");
    setError(null);
  }

  // The typed text as a person; null when it is not a full email address.
  function typedPerson(): Picked | null {
    const email = text.trim().toLowerCase();
    return EMAIL.test(email) ? { email, label: email, picture: null, ref: { email } } : null;
  }

  async function submit() {
    const typed = typedPerson();
    if (text.trim() && !typed) {
      setError("Choose someone from the list, or type their full email address.");
      return;
    }
    const people = typed && !picked.some((item) => item.email === typed.email) ? [...picked, typed] : picked;
    if (people.length === 0) return;
    if (await run(() => addPeople(projectId, people.map((item) => item.ref), sharing?.visibility === "private" ? "viewer" : role), people.length === 1 ? "Person added." : "People added.")) {
      setPicked([]);
      setText("");
      setListOpen(false);
    }
  }

  const typedText = text.trim().toLowerCase();
  const withAccess = new Set([sharing?.owner?.id, ...(sharing?.people ?? []).map((person) => person.id)]);
  // Narrowed here as well, so the list follows every key while the next reply is on its way.
  const suggestions = [...(members.data?.members ?? []), ...(members.data?.match ? [members.data.match] : [])].filter(
    (person) => (person.displayName.toLowerCase().includes(typedText) || person.email.toLowerCase().includes(typedText)) && !picked.some((item) => item.email === person.email.toLowerCase()),
  );
  const matchId = members.data?.match?.id;

  function pickPerson(person: Person) {
    const email = person.email.toLowerCase();
    // Someone found by their address only can be added by it only.
    pick({ email, label: nameOf(person), picture: person.picture, ref: person.id === matchId ? { email } : { userId: person.id } });
  }

  function onInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      const first = typedText ? suggestions.find((person) => !withAccess.has(person.id)) : undefined;
      const typed = typedPerson();
      if (first) pickPerson(first);
      else if (typed) pick(typed);
      else void submit();
    } else if (event.key === "Escape" && listOpen) {
      // Close the list first; the next Escape closes the dialog.
      event.preventDefault();
      event.stopPropagation();
      setListOpen(false);
    } else if (event.key === "Backspace" && text === "") {
      setPicked((previous) => previous.slice(0, -1));
    }
  }

  if (!sharing) {
    return loaded.error ? (
      <div role="alert" className="text-sm">
        <p className="font-medium text-destructive">{loaded.error.message}</p>
        <Button size="sm" className="mt-2" onClick={loaded.reload}>
          Try Again
        </Button>
      </div>
    ) : (
      <p role="status" className="text-sm text-muted-foreground">
        Loading who has access…
      </p>
    );
  }

  const canManage = sharing.access.canManage;
  // The server applies the same rule (allowsEditors in permissions.ts).
  const viewOnly = sharing.visibility === "private";
  const organization = sharing.organization;
  const searching = members.loading || members.data?.forSearch !== text.trim();
  const notFound = listOpen && typedText !== "" && suggestions.length === 0 && !picked.some((item) => item.email === typedText);
  const AccessIcon = ACCESS_ICONS[sharing.visibility];
  const organizationLabel = organization?.name ?? "the owner's organization";
  const accessChoices: { value: ProjectVisibility; label: string; description: string }[] = [
    { value: "private", label: "Only people with access", description: "Just the people listed above can open it. They can view, not edit." },
    // Offered only when the owner belongs to an organization.
    ...(organization || sharing.visibility === "organization"
      ? [{ value: "organization" as const, label: `Everyone at ${organizationLabel}`, description: `Anyone who signs in with a ${organizationLabel} account can open it.` }]
      : []),
    { value: "public", label: "Public", description: "Listed in Community. Anyone signed in to IconVault can view it and copy icons." },
  ];
  const accessText = {
    private: canShare ? "Only the people above can open this library." : "Only people it is shared with can open this library.",
    organization: `Everyone at ${organizationLabel} can ${sharing.organizationRole === "editor" ? "view and edit" : "view"} this library.`,
    public: "Anyone signed in to IconVault can view this library and copy its icons.",
  }[sharing.visibility];

  return (
    <div className="space-y-5" aria-busy={busy || undefined}>
      {canShare ? (
        <section aria-label="Add people">
          <label htmlFor={inputId} className="mb-1.5 block text-sm font-medium text-foreground">
            Add People
          </label>
          {picked.length > 0 && (
            <ul aria-label="People to add" className="mb-2 flex flex-wrap gap-1.5">
              {picked.map((item) => (
                <li key={item.email} className="inline-flex max-w-full items-center gap-1 rounded-full border border-border bg-muted py-0.5 pl-0.5 pr-1.5 text-sm">
                  <PersonAvatar name={item.label} picture={item.picture} className="h-6 w-6 text-[10px]" />
                  <span className="truncate">{item.label}</span>
                  <button
                    type="button"
                    aria-label={`Do not add ${item.label}`}
                    onClick={() => setPicked((previous) => previous.filter((other) => other.email !== item.email))}
                    className="rounded p-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <X aria-hidden="true" className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-start gap-2">
            <input
              id={inputId}
              type="text"
              value={text}
              autoComplete="off"
              placeholder={members.data?.organization ? "Name or email" : "Full email address"}
              aria-describedby={`${inputId}-hint`}
              onFocus={() => setListOpen(true)}
              onChange={(event) => {
                setText(event.target.value);
                setListOpen(true);
              }}
              onKeyDown={onInputKeyDown}
              className="h-9 min-w-48 flex-1 rounded-lg border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-2 focus:outline-offset-2 focus:outline-ring"
            />
            {viewOnly ? (
              <span className="flex h-9 items-center px-2 text-sm text-muted-foreground">{ROLE_LABELS.viewer}</span>
            ) : (
              <div className="w-32">
                <SelectField label="Access for new people" hideLabel value={role} onChange={(event) => setRole(event.target.value as ShareRole)}>
                  {roleOptions}
                </SelectField>
              </div>
            )}
            <Button variant="primary" onClick={() => void submit()} disabled={busy || (picked.length === 0 && text.trim() === "")}>
              Add
            </Button>
          </div>
          {listOpen && suggestions.length > 0 && (
            <ul aria-label="Suggested people" className="custom-scrollbar mt-2 max-h-48 overflow-y-auto rounded-lg border border-border bg-popover p-1">
              {suggestions.map((person) => {
                const has = withAccess.has(person.id);
                return (
                  <li key={person.id}>
                    <button
                      type="button"
                      disabled={has}
                      onClick={() => pickPerson(person)}
                      className="flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none disabled:opacity-60 disabled:hover:bg-transparent"
                    >
                      <PersonLine person={person} note={has ? "Already has access" : null} highlight={text.trim()} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {notFound && (
            <p role="status" className="mt-2 rounded-lg border border-border bg-popover px-3 py-2 text-sm text-muted-foreground">
              {searching
                ? "Searching…"
                : members.error
                  ? "Could not load suggestions. You can still type a full email address."
                  : EMAIL.test(typedText)
                    ? "Nobody with this email has signed in to IconVault yet. Ask them to sign in once, then share again."
                    : "No one found. Type their full email address."}
            </p>
          )}
          <p id={`${inputId}-hint`} className="mt-1.5 text-xs text-muted-foreground">
            {members.data?.organization
              ? `Choose from ${members.data.organization.name}, or type the full email of anyone else who has signed in to IconVault.`
              : "Type the full email of someone who has signed in to IconVault. People you already share with are suggested."}
          </p>
        </section>
      ) : (
        <p role="note" className="rounded-lg border border-border bg-muted px-3 py-2 text-sm text-muted-foreground">
          {sharing.allowEditorSharing && !viewOnly ? "Only the owner and editors can add people to this library." : "Only the owner can add people to this library."}
        </p>
      )}

      {error && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}

      <section aria-label="People with access">
        <h3 className="mb-2 text-sm font-medium text-foreground">People With Access</h3>
        <ul className="space-y-2">
          {sharing.owner && (
            <li className="flex items-center gap-3">
              <PersonLine person={sharing.owner} note={sharing.owner.id === currentUser?.id ? "You" : null} />
              <span className="px-3 text-sm text-muted-foreground">Owner</span>
            </li>
          )}
          {sharing.people.map((person) => (
            <li key={person.id} className="flex items-center gap-3">
              <PersonLine person={person} note={person.id === currentUser?.id ? "You" : person.addedBy ? `Added by ${person.addedBy}` : null} />
              {canManage && viewOnly ? (
                <span className="flex shrink-0 items-center gap-1 text-sm text-muted-foreground">
                  {ROLE_LABELS.viewer}
                  <button
                    type="button"
                    aria-label={`Remove access for ${nameOf(person)}`}
                    title="Remove access"
                    disabled={busy}
                    onClick={() => void run(() => removePerson(projectId, person.id), "Access removed.")}
                    className="rounded-lg p-2 hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60"
                  >
                    <X aria-hidden="true" className="h-4 w-4" />
                  </button>
                </span>
              ) : canManage ? (
                <div className="w-40 shrink-0">
                  <SelectField
                    label={`Access for ${nameOf(person)}`}
                    hideLabel
                    value={person.role}
                    onChange={(event) => {
                      const next = event.target.value;
                      if (next === "remove") void run(() => removePerson(projectId, person.id), "Access removed.");
                      else void run(() => changeRole(projectId, person.id, next as ShareRole), "Access changed.");
                    }}
                  >
                    {roleOptions}
                    <option value="remove">Remove access</option>
                  </SelectField>
                </div>
              ) : (
                <span className="px-3 text-sm text-muted-foreground">{ROLE_LABELS[person.role]}</span>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="General access">
        <h3 className="mb-2 text-sm font-medium text-foreground">General Access</h3>
        {canManage ? (
          <div role="radiogroup" aria-label="Who can open this library" className="overflow-hidden rounded-xl border border-border">
            {accessChoices.map(({ value, label, description }) => {
              const Icon = ACCESS_ICONS[value];
              const current = sharing.visibility === value;
              return (
                <div key={value} className={cn("flex items-center gap-2 border-border pr-3 not-last:border-b", current ? "bg-primary/10" : "hover:bg-accent")}>
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 p-3 has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-ring">
                    <input
                      type="radio"
                      name={`${inputId}-access`}
                      value={value}
                      checked={current}
                      onChange={() => void run(() => updateSharing(projectId, { visibility: value }), "General access changed.")}
                      className="h-4 w-4 shrink-0 accent-primary focus-visible:outline-none"
                    />
                    <span aria-hidden="true" className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", current ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-foreground">{label}</span>
                      <span className="block text-xs text-muted-foreground">{description}</span>
                    </span>
                  </label>
                  {value === "organization" && current && (
                    <div className="w-32 shrink-0">
                      <SelectField
                        label="Access for the organization"
                        hideLabel
                        value={sharing.organizationRole}
                        onChange={(event) => void run(() => updateSharing(projectId, { organizationRole: event.target.value as ShareRole }), "General access changed.")}
                      >
                        {roleOptions}
                      </SelectField>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="flex items-start gap-2 text-xs text-muted-foreground">
            <AccessIcon aria-hidden="true" className="mt-px h-3.5 w-3.5 shrink-0" />
            {accessText}
          </p>
        )}
        {canManage && !organization && sharing.visibility !== "organization" && (
          <p className="mt-1.5 text-xs text-muted-foreground">
            To share with an organization, the owner needs to sign in with a work account. If they already use one, they need to sign out and in again once.
          </p>
        )}
      </section>

      {canManage && !viewOnly && (
        <label className="flex items-start gap-2.5 text-sm text-foreground">
          <input
            type="checkbox"
            checked={sharing.allowEditorSharing}
            onChange={(event) => {
              const allowEditorSharing = event.target.checked;
              void run(() => updateSharing(projectId, { allowEditorSharing }), "Saved.");
            }}
            className="mt-0.5 h-4 w-4 accent-primary"
          />
          <span>
            Allow editors to share this library
            <span className="block text-xs text-muted-foreground">Editors can add people, but never remove them or change their access.</span>
          </span>
        </label>
      )}
      <p role="status" aria-live="polite" className="sr-only">
        {status}
      </p>
    </div>
  );
}
