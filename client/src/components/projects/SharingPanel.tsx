// The part of the Share box that decides who can open a library, laid out like the reference design: an email field, the people with access, then general access as one dropdown with a line under it saying what the choice means. Everyone who may share sees who has access and can add people as viewers or editors (suggested with their photo while typing); people who may only view see the owner, their own access and the general access. The owner and admins can also change roles, remove people and set general access: "Only people invited" or Sync Community (everyone in the organization, view only, listed in Community). Public is no longer offered; a library made public before shows it until the owner moves it.
import { Check, CircleHelp, Eye, Lock, Users, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { listCommunityGroups, updateProject } from "../../api/projects";
import { addPeople, changeRole, getSharing, listMembers, removePerson, updateSharing } from "../../api/sharing";
import type { Person, PersonRef, ProjectSharing, ProjectVisibility, ShareRole } from "../../api/types";
import { useAuth } from "../../context/AuthContext";
import { useDebounced } from "../../hooks/useDebounced";
import { useResource } from "../../hooks/useResource";
import { cn } from "../../lib/cn";
import { Button } from "../ui/Button";
import DropdownSelect from "../ui/DropdownSelect";
import { SelectField } from "../ui/Fields";
import HighlightText from "../ui/HighlightText";
import PersonAvatar from "../ui/PersonAvatar";
import CommunityGroupSelect from "./CommunityGroupSelect";
import { choiceOfGroupId, groupIdOfChoice, isGroupChoiceReady, NEW_GROUP_CHOICE, resolveGroupChoice } from "./communityGroups";

const ROLE_LABELS: Record<ShareRole, string> = { viewer: "Can view", editor: "Can edit" };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ACCESS_ICONS = { private: Lock, organization: Users } as const;
// The name of the organization-wide choice on screen.
export const SYNC_COMMUNITY = "Sync Community";

// Someone picked but not added yet: a colleague from the list, or an email typed in full.
type Picked = { email: string; label: string; picture: string | null; ref: PersonRef };

const nameOf = (person: Person) => person.displayName || person.email;

const roleOptions = (
  <>
    <option value="viewer">{ROLE_LABELS.viewer}</option>
    <option value="editor">{ROLE_LABELS.editor}</option>
  </>
);

// A dropdown that reads as plain text with a chevron, as in the reference design.
const PLAIN_TRIGGER = "shadow-none! inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-sm text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring";
const MENU = "min-w-44 rounded-xl p-1.5 shadow-xl";

// A menu option with an icon on the left and a tick on the right when chosen, as in the reference design.
function MenuOption({ label, icon, chosen, destructive = false }: { label: string; icon?: ReactNode; chosen: boolean; destructive?: boolean }) {
  return (
    <span className={cn("flex flex-1 items-center gap-2.5 py-0.5 pr-1", destructive && "text-destructive")}>
      {icon}
      <span className="flex-1 whitespace-nowrap">{label}</span>
      <Check aria-hidden="true" className={cn("h-4 w-4 shrink-0", chosen ? "opacity-100" : "opacity-0")} />
    </span>
  );
}

// Photo, name and address. `highlight` marks the typed text.
function PersonLine({ person, note, highlight = "" }: { person: Person; note?: string | null; highlight?: string }) {
  const details = [person.email, note].filter(Boolean);
  return (
    <>
      <PersonAvatar name={nameOf(person)} picture={person.picture} className="h-9 w-9" />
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

// Sync Community is view only: a label in place of a role choice.
function OnlyViewLabel() {
  return (
    <span className="inline-flex h-6 items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
      <Eye aria-hidden="true" className="h-3.5 w-3.5" />
      Only view
    </span>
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
  const [helpOpen, setHelpOpen] = useState(false);

  const [text, setText] = useState("");
  const [listOpen, setListOpen] = useState(false);
  const addRef = useRef<HTMLElement | null>(null);
  const [picked, setPicked] = useState<Picked[]>([]);
  const [role, setRole] = useState<ShareRole>("viewer");
  const search = useDebounced(text.trim(), 250);
  const canShare = sharing?.access.canShare === true;
  const members = useResource(canShare ? `members:${search}` : null, () => listMembers(search).then((result) => ({ ...result, forSearch: search })));

  // Sharing with Sync Community from here first asks for the Community group, like the Share with Sync Community box: nothing is saved until a group is picked and Share pressed. Only the owner can pick a group (the server allows no one else to move a library between groups); an admin sharing someone else's library keeps its group.
  const isOwner = sharing?.owner?.id !== undefined && sharing.owner.id === currentUser?.id;
  const [pendingCommunity, setPendingCommunity] = useState(false);
  const [groupChoice, setGroupChoice] = useState("");
  // "+ New group…": the name typed for it, and whether a Sync Community library is being moved into a new group (that waits for Move, like sharing waits for Share).
  const [newGroupName, setNewGroupName] = useState("");
  const [movingToNew, setMovingToNew] = useState(false);
  const showsGroup = sharing?.access.canManage === true && isOwner && (pendingCommunity || sharing.visibility === "organization");
  const community = useResource(showsGroup ? `community-groups:share:${projectId}` : null, listCommunityGroups);

  // A click anywhere outside the email field and its suggestions closes the suggestions; what was typed stays.
  useEffect(() => {
    if (!listOpen) return;
    function onPointerDown(event: MouseEvent) {
      if (!addRef.current?.contains(event.target as Node)) setListOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [listOpen]);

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
    if (await run(() => addPeople(projectId, people.map((item) => item.ref), role), people.length === 1 ? "Person added." : "People added.")) {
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
      <p role="status" className="py-6 text-sm text-muted-foreground">
        Loading who has access…
      </p>
    );
  }

  const canManage = sharing.access.canManage;
  const organization = sharing.organization;
  const searching = members.loading || members.data?.forSearch !== text.trim();
  const notFound = listOpen && typedText !== "" && suggestions.length === 0 && !picked.some((item) => item.email === typedText);
  const AccessIcon = ACCESS_ICONS[sharing.visibility];
  const accessChoices: { value: ProjectVisibility; label: string; description: string }[] = [
    { value: "private", label: "Only people invited", description: "Only the people above can open it. Each one can view it or edit it, as chosen beside their name." },
    // Offered only when the owner belongs to an organization.
    ...(organization || sharing.visibility === "organization"
      ? [{ value: "organization" as const, label: SYNC_COMMUNITY, description: "Everyone in the organization can find it in Community and open it. They can only view it and copy icons; to let someone edit, invite them above as an editor." }]
      : []),
  ];
  // While a Community group is being picked, the dropdown already shows Sync Community.
  const shownAccess: ProjectVisibility = pendingCommunity ? "organization" : sharing.visibility;
  const current = accessChoices.find((choice) => choice.value === shownAccess) ?? accessChoices[0]!;
  const ShownIcon = ACCESS_ICONS[shownAccess];
  const communityGroups = community.loading || community.error ? null : (community.data ?? null);

  async function shareWithCommunity() {
    if (!isGroupChoiceReady(groupChoice, newGroupName)) return;
    const done = await run(async () => {
      const { groupId } = await resolveGroupChoice(groupChoice, newGroupName);
      await updateProject(projectId, { visibility: "organization", groupId });
      return getSharing(projectId);
    }, "Shared with Sync Community.");
    if (done) setPendingCommunity(false);
  }

  function moveToGroup(choice: string) {
    if (choice === NEW_GROUP_CHOICE) {
      setNewGroupName("");
      setMovingToNew(true);
      return;
    }
    setMovingToNew(false);
    void run(async () => {
      await updateProject(projectId, { groupId: groupIdOfChoice(choice) });
      return getSharing(projectId);
    }, "Community group changed.");
  }

  async function moveToNewGroup() {
    if (!isGroupChoiceReady(NEW_GROUP_CHOICE, newGroupName)) return;
    const done = await run(async () => {
      const { groupId } = await resolveGroupChoice(NEW_GROUP_CHOICE, newGroupName);
      await updateProject(projectId, { groupId });
      return getSharing(projectId);
    }, "Moved to the new group.");
    if (done) setMovingToNew(false);
  }

  const waiting = pendingCommunity || movingToNew;
  const adding = picked.length > 0 || text.trim() !== "";

  return (
    <div className="space-y-4" aria-busy={busy || undefined}>
      {canShare && (
        <section ref={addRef} aria-label="Add people">
          <label htmlFor={inputId} className="sr-only">
            Add People
          </label>
          <div className="flex min-h-11 flex-wrap items-center gap-1.5 rounded-xl bg-muted px-3 py-1.5 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring">
            {picked.length > 0 && (
              <ul aria-label="People to add" className="contents">
            {picked.map((item) => (
              <li key={item.email} className="inline-flex max-w-full items-center gap-1 rounded-full bg-background py-0.5 pl-0.5 pr-1.5 text-sm shadow-xs">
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
            <input
              id={inputId}
              type="text"
              value={text}
              autoComplete="off"
              placeholder={picked.length > 0 ? "Add another" : members.data?.organization ? "Name or email" : "Email"}
              aria-describedby={`${inputId}-hint`}
              onFocus={() => setListOpen(true)}
              onChange={(event) => {
                setText(event.target.value);
                setListOpen(true);
              }}
              onKeyDown={onInputKeyDown}
              className="h-8 min-w-32 flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
            />
          </div>
          <p id={`${inputId}-hint`} className="sr-only">
            {members.data?.organization
              ? `Choose from ${members.data.organization.name}, or type the full email of anyone else who has signed in to IconVault. Press Enter to add.`
              : "Type the full email of someone who has signed in to IconVault. Press Enter to add."}
          </p>
          {listOpen && suggestions.length > 0 && (
            <ul aria-label="Suggested people" className="custom-scrollbar mt-1.5 max-h-48 overflow-y-auto rounded-xl border border-border bg-popover p-1 shadow-lg">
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
            <p role="status" className="mt-1.5 rounded-xl border border-border bg-popover px-3 py-2 text-sm text-muted-foreground">
              {searching
                ? "Searching…"
                : members.error
                  ? "Could not load suggestions. You can still type a full email address."
                  : EMAIL.test(typedText)
                    ? "Nobody with this email has signed in to IconVault yet. Ask them to sign in once, then share again."
                    : "No one found. Type their full email address."}
            </p>
          )}
          {adding && (
            <div className="mt-2 flex items-center justify-end gap-2">
              <div className="w-32">
                <SelectField label="Access for new people" hideLabel value={role} onChange={(event) => setRole(event.target.value as ShareRole)}>
                  {roleOptions}
                </SelectField>
              </div>
              <Button variant="primary" size="sm" onClick={() => void submit()} disabled={busy}>
                Invite
              </Button>
            </div>
          )}
        </section>
      )}

      {error && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}

      <section aria-label="People with access">
        <h3 className="sr-only">People With Access</h3>
        <ul className="space-y-1">
          {sharing.owner && (
            <li className="flex items-center gap-3 py-1.5">
              <PersonLine person={sharing.owner} note={sharing.owner.id === currentUser?.id ? "You" : null} />
              <span className="shrink-0 px-2 text-sm text-muted-foreground">Owner</span>
            </li>
          )}
          {sharing.people.map((person) => (
            <li key={person.id} className="flex items-center gap-3 py-1.5">
              <PersonLine person={person} note={person.id === currentUser?.id ? "You" : person.addedBy ? `Added by ${person.addedBy}` : null} />
              {canManage ? (
                <DropdownSelect
                  label={`Access for ${nameOf(person)}`}
                  value={person.role}
                  options={[
                    { value: "viewer", label: ROLE_LABELS.viewer },
                    { value: "editor", label: ROLE_LABELS.editor },
                    { value: "remove", label: "Remove access" },
                  ]}
                  onChange={(next) => {
                    if (next === person.role) return;
                    if (next === "remove") void run(() => removePerson(projectId, person.id), "Access removed.");
                    else void run(() => changeRole(projectId, person.id, next as ShareRole), "Access changed.");
                  }}
                  triggerClassName={PLAIN_TRIGGER}
                  rootClassName="shrink-0"
                  menuClassName={MENU}
                  portalMenu
                  matchTriggerWidth={false}
                  align="end"
                  showSelectedCheck={false}
                  renderOption={(option) => <MenuOption label={option.label} chosen={option.value === person.role} destructive={option.value === "remove"} />}
                >
                  {ROLE_LABELS[person.role]}
                </DropdownSelect>
              ) : (
                <span className="shrink-0 px-2 text-sm text-muted-foreground">{ROLE_LABELS[person.role]}</span>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="General access" className="border-t border-border pt-4">
        <div className="flex items-center gap-1.5">
          <h3 className="text-sm text-muted-foreground">General Access</h3>
          <button
            type="button"
            aria-label="About general access"
            aria-expanded={helpOpen}
            aria-controls={`${inputId}-help`}
            onClick={() => setHelpOpen((value) => !value)}
            className="rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            <CircleHelp aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>
        {helpOpen && (
          <ul id={`${inputId}-help`} className="mt-2 space-y-1 rounded-xl bg-muted px-3 py-2 text-xs text-muted-foreground">
            {accessChoices.map((choice) => (
              <li key={choice.value}>
                <span className="font-medium text-foreground">{choice.label}:</span> {choice.description}
              </li>
            ))}
            <li>Drafts stay closed to everyone but you until they are published.</li>
          </ul>
        )}
        {canManage ? (
          <div className="-ml-2 mt-1.5 flex flex-wrap items-center gap-1">
            <DropdownSelect
              label="Who can open this library"
              value={shownAccess}
              options={accessChoices.map(({ value, label }) => ({ value, label }))}
              onChange={(next) => {
                if (next === "organization" && sharing.visibility !== "organization" && isOwner) {
                  setGroupChoice("");
                  setNewGroupName("");
                  setPendingCommunity(true);
                  return;
                }
                setPendingCommunity(false);
                setMovingToNew(false);
                if (next !== sharing.visibility) void run(() => updateSharing(projectId, { visibility: next as ProjectVisibility }), "General access changed.");
              }}
              triggerClassName={cn(PLAIN_TRIGGER, "h-9 font-medium")}
              menuClassName={MENU}
              portalMenu
              matchTriggerWidth={false}
              showSelectedCheck={false}
              renderOption={(option) => {
                const Icon = ACCESS_ICONS[option.value as ProjectVisibility];
                return <MenuOption label={option.label} icon={<Icon aria-hidden="true" className="h-4 w-4 shrink-0" />} chosen={option.value === shownAccess} />;
              }}
            >
              <ShownIcon aria-hidden="true" className="h-4 w-4 shrink-0" />
              {current.label}
            </DropdownSelect>
            {shownAccess === "organization" && <OnlyViewLabel />}
          </div>
        ) : (
          <p className="mt-2 flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
            <AccessIcon aria-hidden="true" className="h-4 w-4 shrink-0" />
            {current.label}
            {sharing.visibility === "organization" && <OnlyViewLabel />}
          </p>
        )}
        <p id={`${inputId}-access-info`} className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
          {current.description}
        </p>
        {showsGroup && (
          <div className="mt-3 space-y-2.5">
            <CommunityGroupSelect
              value={pendingCommunity ? groupChoice : movingToNew ? NEW_GROUP_CHOICE : choiceOfGroupId(sharing.groupId)}
              onChange={(value) => (pendingCommunity ? setGroupChoice(value) : moveToGroup(value))}
              groups={communityGroups}
              loading={community.loading}
              loadError={!community.loading && community.error !== null}
              disabled={busy}
              currentGroupId={pendingCommunity ? null : sharing.groupId}
              newGroupName={newGroupName}
              onNewGroupName={setNewGroupName}
            />
            {waiting && (
              <div className="flex justify-end gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setPendingCommunity(false);
                    setMovingToNew(false);
                  }}
                  disabled={busy}
                >
                  Cancel
                </Button>
                <Button variant="primary" size="sm" onClick={() => void (pendingCommunity ? shareWithCommunity() : moveToNewGroup())} disabled={!isGroupChoiceReady(pendingCommunity ? groupChoice : NEW_GROUP_CHOICE, newGroupName)} loading={busy}>
                  {pendingCommunity ? "Share" : "Move"}
                </Button>
              </div>
            )}
          </div>
        )}
        {!canShare && (
          <p className="mt-2 text-xs text-muted-foreground">
            Only the owner and editors can add people to this library.
          </p>
        )}
        {canManage && !organization && sharing.visibility !== "organization" && (
          <p className="mt-1.5 text-xs text-muted-foreground">
            To share with an organization, the owner needs to sign in with a work account. If they already use one, they need to sign out and in again once.
          </p>
        )}
      </section>
      <p role="status" aria-live="polite" className="sr-only">
        {status}
      </p>
    </div>
  );
}
