// The home screen's sidebar: Home, My libraries, Shared and Community, each with its groups and how many libraries they hold. New group opens a small field in place, and your own groups have a menu to rename or delete them. On narrow screens the same choices are a row above the list.
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Folder, FolderInput, LayoutGrid, Layers, Link2, Pencil, Plus, Trash2, Users, type LucideIcon } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { createProjectGroup } from "../../api/projects";
import type { ProjectGroup } from "../../api/types";
import { cn } from "../../lib/cn";
import { GENERAL, type LibraryCategory, type LibraryGroup, type LibraryTab } from "../../lib/libraries";
import ActionMenu from "../ui/ActionMenu";
import { dropClass, type LibraryDrag } from "./useLibraryDrag";

const TABS: { id: LibraryTab; label: string; Icon: LucideIcon }[] = [
  { id: "all", label: "Home", Icon: LayoutGrid },
  { id: "mine", label: "My libraries", Icon: Layers },
  { id: "shared", label: "Shared", Icon: Link2 },
  { id: "community", label: "Community", Icon: Users },
];

const rowClass = (on: boolean, child = false) =>
  cn(
    "flex w-full items-center gap-2.5 rounded-lg text-left transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
    child ? "py-1.25 pl-7 pr-2.5 text-[13px]" : "px-2.5 py-1.75 text-sm",
    on ? "bg-primary/10 font-semibold text-primary" : cn("text-foreground hover:bg-accent", !child && "font-medium"),
  );
const countClass = "font-mono text-[11px] font-normal text-muted-foreground";
// Each section's count sits in a coloured circle beside its name, in the colours of the access badges: blue for yours, violet for shared, green for public.
const SECTION_COUNT: Record<LibraryCategory, string> = {
  mine: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  shared: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  community: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
};

// The sections whose groups are folded away, remembered in this browser.
const COLLAPSED_KEY = "libraryNav:collapsed";
const CATEGORY_IDS: readonly LibraryCategory[] = ["mine", "shared", "community"];

// Whether "My projects" under Community is open, remembered in this browser. Closed unless opened.
const MY_PROJECTS_KEY = "libraryNav:myProjectsOpen";

function useMyProjectsOpen(): [boolean, () => void] {
  const [open, setOpen] = useState(() => {
    try {
      return window.localStorage.getItem(MY_PROJECTS_KEY) === "1";
    } catch {
      return false;
    }
  });
  function toggle() {
    setOpen((current) => {
      try {
        window.localStorage.setItem(MY_PROJECTS_KEY, current ? "0" : "1");
      } catch {
        // Still applies until the page is closed.
      }
      return !current;
    });
  }
  return [open, toggle];
}

function useCollapsedSections(): [Set<LibraryCategory>, (id: LibraryCategory) => void] {
  const [collapsed, setCollapsed] = useState<Set<LibraryCategory>>(() => {
    try {
      const saved: unknown = JSON.parse(window.localStorage.getItem(COLLAPSED_KEY) ?? "[]");
      return new Set(Array.isArray(saved) ? CATEGORY_IDS.filter((id) => saved.includes(id)) : []);
    } catch {
      return new Set();
    }
  });
  function toggle(id: LibraryCategory) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        window.localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next]));
      } catch {
        // Still folded until the page is closed.
      }
      return next;
    });
  }
  return [collapsed, toggle];
}


type LibraryNavProps = {
  tab: LibraryTab;
  // The chosen group; null for the whole category.
  groupId: string | null;
  groups: Record<LibraryCategory, LibraryGroup[]>;
  counts: Record<LibraryCategory, number>;
  onSelect: (tab: LibraryTab, groupId: string | null) => void;
  onGroupCreated: (group: ProjectGroup) => void;
  onRenameGroup: (group: ProjectGroup) => void;
  onDeleteGroup: (group: ProjectGroup) => void;
  // Drag and drop for your own libraries and groups, and the keyboard way to reorder groups (-1 up, 1 down).
  drag?: LibraryDrag;
  onMoveGroup?: (group: ProjectGroup, by: -1 | 1) => void;
  // The signed-in person: their own Community libraries are listed under "My projects".
  userId?: string;
};

function NewGroup({ onCreated }: { onCreated: (group: ProjectGroup) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function close() {
    setOpen(false);
    setName("");
    setError(null);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const group = await createProjectGroup(name.trim());
      close();
      onCreated(group);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the group.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={cn(rowClass(false, true), "font-medium text-muted-foreground")}>
        <Plus aria-hidden="true" className="h-3.5 w-3.5" />
        New group
      </button>
    );
  }
  return (
    <form onSubmit={submit} className="py-1 pl-7">
      <div className="flex items-center gap-1.5">
        <input
          autoFocus
          aria-label="New group name"
          placeholder="Group name"
          value={name}
          maxLength={50}
          autoComplete="off"
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") close();
          }}
          className="h-7 min-w-0 flex-1 rounded-lg border border-input bg-background px-2 text-[13px] placeholder:text-muted-foreground focus:outline-2 focus:outline-offset-1 focus:outline-ring"
        />
        <button type="submit" disabled={busy} className="h-7 rounded-lg bg-primary px-2.5 text-[13px] font-semibold text-primary-foreground shadow-sm hover:brightness-93 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50">
          Add
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-1 text-xs text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}

export default function LibraryNav({ tab, groupId, groups, counts, onSelect, onGroupCreated, onRenameGroup, onDeleteGroup, drag, onMoveGroup, userId }: LibraryNavProps) {
  const ownIds = groups.mine.flatMap((entry) => (entry.group?.canManage ? [entry.id] : []));
  // While one of your libraries in a group is dragged, General is a place to drop it even when it has no libraries yet.
  const [collapsed, toggleSection] = useCollapsedSections();
  const [myProjectsOpen, toggleMyProjects] = useMyProjectsOpen();
  // Your own libraries in Community, from all its groups and General, by name.
  const myCommunity = userId
    ? groups.community
        .flatMap((entry) => entry.items)
        .filter((project) => project.owner.id === userId)
        .sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }))
    : [];
  const showGeneralDrop = drag?.active?.kind === "library" && drag.active.groupId !== null && !groups.mine.some((entry) => entry.id === GENERAL);
  return (
    <>
      <nav aria-label="Libraries" className="custom-scrollbar hidden w-62 shrink-0 space-y-0.5 overflow-y-auto border-r border-border bg-background px-2 py-3 md:block">
        {TABS.map(({ id, label, Icon }) => (
          <div key={id} className="space-y-px">
            {id === "all" ? (
              <button type="button" aria-current={tab === id && groupId === null ? "page" : undefined} onClick={() => onSelect(id, null)} className={rowClass(tab === id && groupId === null)}>
                <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
                <span className="min-w-0 flex-1 truncate">{label}</span>
              </button>
            ) : (
              <div className="relative">
                <button type="button" aria-current={tab === id && groupId === null ? "page" : undefined} onClick={() => onSelect(id, null)} className={cn(rowClass(tab === id && groupId === null), "pr-9")}>
                  <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
                  <span className="min-w-0 truncate">{label}</span>
                  <span className={cn("inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 font-mono text-[11px] font-semibold leading-none", SECTION_COUNT[id])}>{counts[id]}</span>
                </button>
                <button
                  type="button"
                  aria-expanded={!collapsed.has(id)}
                  aria-label={`${collapsed.has(id) ? "Show" : "Hide"} the groups in ${label}`}
                  title={collapsed.has(id) ? "Show groups" : "Hide groups"}
                  onClick={() => toggleSection(id)}
                  className="absolute inset-y-0 right-1 my-auto flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <ChevronDown aria-hidden="true" className={cn("h-4 w-4 transition-transform duration-150", collapsed.has(id) && "-rotate-90")} />
                </button>
              </div>
            )}
            {id === "community" && !collapsed.has(id) && myCommunity.length > 0 && (
              // Your own libraries in Community, in one list, so you can find and update your work.
              <div>
                <button type="button" aria-expanded={myProjectsOpen} onClick={toggleMyProjects} className={rowClass(false, true)}>
                  <ChevronRight aria-hidden="true" className={cn("h-3.5 w-3.5 shrink-0 transition-transform duration-150", myProjectsOpen && "rotate-90")} />
                  <span className="min-w-0 flex-1 truncate">My projects</span>
                  <span className={countClass}>{myCommunity.length}</span>
                </button>
                {myProjectsOpen && (
                  <ul aria-label="My projects" className="space-y-px">
                    {myCommunity.map((project) => (
                      <li key={project.id}>
                        <Link to={`/projects/${project.id}`} title={project.name} className={cn(rowClass(false, true), "pl-13 truncate")}>
                          <span className="min-w-0 flex-1 truncate">{project.name}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {id !== "all" &&
              !collapsed.has(id) &&
              groups[id].map((entry) => {
                const on = tab === id && groupId === entry.id;
                const own = id === "mine" && entry.group?.canManage ? entry.group : null;
                const at = own ? ownIds.indexOf(own.id) : -1;
                const dropKey = `nav:${entry.id}`;
                return (
                  <div
                    key={entry.id}
                    {...(id === "mine" && drag ? drag.dropTarget(entry.id, dropKey, own !== null) : {})}
                    {...(own && drag ? drag.groupHandle(own) : {})}
                    className={cn("group/row relative", drag?.active?.kind === "group" && drag.active.id === entry.id && "opacity-40", id === "mine" && drag && dropClass(drag.stateOf(dropKey)))}
                  >
                    <button type="button" aria-current={on ? "page" : undefined} onClick={() => onSelect(id, entry.id)} className={rowClass(on, true)}>
                      <Folder aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                      <span className="min-w-0 flex-1 truncate" title={entry.name}>
                        {entry.name}
                      </span>
                      <span className={cn(countClass, own && "group-focus-within/row:opacity-0 group-hover/row:opacity-0")}>{entry.items.length}</span>
                    </button>
                    {own && (
                      // Takes the place of the count while the row is pointed at or has the keyboard focus.
                      <div className="absolute inset-y-0 right-0.5 flex items-center opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100">
                        <ActionMenu
                          label={`More options for ${entry.name}`}
                          actions={[
                            { label: "Rename", icon: <Pencil aria-hidden="true" className="h-4 w-4" />, onSelect: () => onRenameGroup(own) },
                            ...(onMoveGroup && ownIds.length > 1
                              ? [
                                  { label: "Move up", icon: <ArrowUp aria-hidden="true" className="h-4 w-4" />, disabled: at <= 0, onSelect: () => onMoveGroup(own, -1) },
                                  { label: "Move down", icon: <ArrowDown aria-hidden="true" className="h-4 w-4" />, disabled: at === ownIds.length - 1, onSelect: () => onMoveGroup(own, 1) },
                                ]
                              : []),
                            { label: "Delete", icon: <Trash2 aria-hidden="true" className="h-4 w-4" />, destructive: true, onSelect: () => onDeleteGroup(own) },
                          ]}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            {id === "mine" && !collapsed.has(id) && showGeneralDrop && drag && (
              <div {...drag.dropTarget(GENERAL, "nav:general-drop")} className={cn("relative", dropClass(drag.stateOf("nav:general-drop")))}>
                <div className={cn(rowClass(false, true), "border border-dashed border-input text-muted-foreground")}>
                  <FolderInput aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">General (no group)</span>
                </div>
              </div>
            )}
            {id === "mine" && !collapsed.has(id) && <NewGroup onCreated={onGroupCreated} />}
          </div>
        ))}
      </nav>

      <nav aria-label="Libraries (compact)" className="flex shrink-0 gap-1 overflow-x-auto border-b border-border bg-background px-4 py-2 md:hidden">
        {TABS.map(({ id, label }) => (
          <button key={id} type="button" aria-current={tab === id && groupId === null ? "page" : undefined} onClick={() => onSelect(id, null)} className={cn(rowClass(tab === id && groupId === null), "w-auto shrink-0 text-[13px]")}>
            {label}
          </button>
        ))}
        {tab !== "all" &&
          groups[tab].map((entry) => (
            <button key={entry.id} type="button" aria-current={groupId === entry.id ? "page" : undefined} onClick={() => onSelect(tab, entry.id)} className={cn(rowClass(groupId === entry.id), "w-auto shrink-0 text-[13px]")}>
              <Folder aria-hidden="true" className="h-3.5 w-3.5" />
              {entry.name}
            </button>
          ))}
      </nav>
    </>
  );
}
