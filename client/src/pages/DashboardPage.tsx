// The signed-in home screen, the library manager: a sidebar (Home, My libraries, Shared, Community and their groups), a bar with the search, type filter and New library, and the libraries as cards in their groups. The place and the filters are kept in the address, so Back works and links can be shared. A search of two or more characters also finds icons across libraries, which can be copied into one of the person's own.
import { ArrowRight, ArrowUpDown, ChevronDown, Folder, Globe, GripVertical, ListFilter, Plus, Search, User, Users, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { flushSync } from "react-dom";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { searchIcons } from "../api/icons";
import { listCategories } from "../api/categories";
import { deleteProject, deleteProjectGroup, duplicateProject, importProject, listAllProjects, listProjectGroups, reorderProjectGroups, updateProject } from "../api/projects";
import type { IconSearchResult, ProjectGroup, ProjectSummary } from "../api/types";
import CopyToProjectDialog from "../components/projects/CopyToProjectDialog";
import LibraryNav from "../components/projects/LibraryNav";
import NewLibraryDialog from "../components/projects/NewLibraryDialog";
import { PurposeBadge } from "../components/projects/ProjectBadges";
import ProjectCard from "../components/projects/ProjectCard";
import ProjectFormDialog from "../components/projects/ProjectFormDialog";
import ProjectGroupDialog from "../components/projects/ProjectGroupDialog";
import ShareProjectDialog from "../components/projects/ShareProjectDialog";
import VisibilityDialog from "../components/projects/VisibilityDialog";
import { dropClass, reorder, useLibraryDrag } from "../components/projects/useLibraryDrag";
import { Button } from "../components/ui/Button";
import ConfirmDialog from "../components/ui/ConfirmDialog";
import DropdownSelect from "../components/ui/DropdownSelect";
import HighlightText from "../components/ui/HighlightText";
import SegmentedGroup from "../components/ui/SegmentedGroup";
import SvgPreview from "../components/ui/SvgPreview";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { useDebounced } from "../hooks/useDebounced";
import { useResource } from "../hooks/useResource";
import { cn } from "../lib/cn";
import { pluralize } from "../lib/format";
import { CATEGORIES, GENERAL, groupLibraries, inCategory, MY_PROJECTS, NO_CATEGORY, myCommunityProjects, SORTS, sortLibraries, type LibraryCategory, type LibraryGroup, type LibrarySort, type LibraryTab } from "../lib/libraries";

// Cards of a group before "View all", and how many more each "Load more" adds once the group is open.
const PREVIEW = 7;
const PAGE = 24;

const HEADINGS: Record<LibraryTab, { title: string; text: string; groupText: string }> = {
  all: { title: "Home", text: "Your libraries, shared ones and the community.", groupText: "" },
  mine: { title: "My libraries", text: "Created by you.", groupText: "A group of your libraries." },
  shared: { title: "Shared", text: "Shared by others.", groupText: "A group shared with you." },
  community: { title: "Community", text: "Libraries shared with Sync Community, view only.", groupText: "A Community category." },
};
const SECTIONS: Record<LibraryCategory, { title: string; text: string; Icon: LucideIcon }> = {
  mine: { title: "My libraries", text: "Created by you.", Icon: User },
  shared: { title: "Shared", text: "Shared with you.", Icon: Users },
  community: { title: "Community", text: "Libraries shared with Sync Community, view only.", Icon: Globe },
};
const EMPTY: Record<LibraryTab, string> = {
  all: "You have no libraries yet. Create one to start collecting icons.",
  mine: "You have no libraries yet. Create one to start collecting icons.",
  shared: "Nothing is shared with you yet.",
  community: "Nothing is shared with Sync Community yet.",
};
const STATUSES = { all: "Draft and Published", active: "Published", archived: "Draft" } as const;
const GRID = "grid grid-cols-[repeat(auto-fill,minmax(228px,1fr))] gap-3";
const iconTrigger = "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

function oneOf<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

// The groups in the order just arranged here (until the server's list catches up); groups not in that order, such as one made since, come first, as the server puts them.
function arrangeGroups(groups: ProjectGroup[], order: string[] | null): ProjectGroup[] {
  if (!order) return groups;
  const rank = (group: ProjectGroup) => (group.canManage ? order.indexOf(group.id) : -1);
  const own = groups.filter((group) => group.canManage);
  const sorted = [...own].sort((a, b) => rank(a) - rank(b));
  let next = 0;
  return groups.map((group) => (group.canManage ? (sorted[next++] as ProjectGroup) : group));
}

// One value for each category.
function perCategory<T>(value: (category: LibraryCategory) => T): Record<LibraryCategory, T> {
  return { mine: value("mine"), shared: value("shared"), community: value("community") };
}

const optionsOf = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }));

export default function DashboardPage() {
  const { currentUser } = useAuth();
  const userId = currentUser?.id ?? "";
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();

  const tab = oneOf<LibraryTab>(params.get("tab"), ["all", ...CATEGORIES], "all");
  const groupId = tab === "all" ? null : params.get("group");
  const type = oneOf(params.get("type"), ["all", "sprite", "font"], "all");
  const status = oneOf(params.get("status"), ["all", "active", "archived"], "all");
  const sort = oneOf(params.get("sort"), Object.keys(SORTS) as LibrarySort[], "updated");

  const [searchText, setSearchText] = useState("");
  const query = searchText.trim();
  const iconQuery = useDebounced(query, 300);

  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<ProjectSummary | null>(null);
  const [renamingGroup, setRenamingGroup] = useState<ProjectGroup | null>(null);
  const [deletingGroup, setDeletingGroup] = useState<ProjectGroup | null>(null);
  const [deleting, setDeleting] = useState<ProjectSummary | null>(null);
  const [sharing, setSharing] = useState<ProjectSummary | null>(null);
  const [changingVisibility, setChangingVisibility] = useState<ProjectSummary | null>(null);
  const [copying, setCopying] = useState<IconSearchResult | null>(null);
  // Both by "category:group".
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [limits, setLimits] = useState<Record<string, number>>({});
  // A library just made here: its group opens and its card is shown with a ring for a few seconds.
  const [fresh, setFresh] = useState<string | null>(null);
  useEffect(() => {
    if (!fresh) return;
    const timer = window.setTimeout(() => setFresh(null), 5000);
    return () => window.clearTimeout(timer);
  }, [fresh]);
  const scroller = useRef<HTMLDivElement | null>(null);

  const projects = useResource("libraries", listAllProjects);
  const projectGroups = useResource("project-groups", listProjectGroups);
  // Community is split by the categories admins set up. Without them (still loading, or failed) its libraries show under "No category".
  const communityCategories = useResource("community-categories", listCategories);
  const shelves = communityCategories.data ?? [];
  // Drag and drop shows its result at once; the server is told in the background and the change is undone if it refuses.
  const [movedLibraries, setMovedLibraries] = useState<Record<string, string | null>>({});
  const [groupOrder, setGroupOrder] = useState<string[] | null>(null);
  const groups = arrangeGroups(projectGroups.data ?? [], groupOrder);
  const iconResults = useResource(iconQuery.length >= 2 ? `icons:${iconQuery}` : null, () => searchIcons(iconQuery, { limit: 24 }));
  const showIcons = query.length >= 2 && iconQuery.length >= 2;
  const iconsFound = showIcons && (iconResults.data?.total ?? 0) > 0;

  function setFilter(name: string, value: string, fallback: string) {
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (value === fallback) next.delete(name);
        else next.set(name, value);
        return next;
      },
      { replace: true },
    );
  }

  // Goes to a category, or to one of its groups.
  function select(nextTab: LibraryTab, nextGroup: string | null) {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      if (nextTab === "all") next.delete("tab");
      else next.set("tab", nextTab);
      if (nextGroup) next.set("group", nextGroup);
      else next.delete("group");
      return next;
    });
    if (scroller.current) scroller.current.scrollTop = 0;
  }

  // Creates a new private library from an export ZIP and says what was left out.
  async function handleImportChosen(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const result = await importProject(file);
      projects.reload();
      const skipped = result.problems.length > 0 ? ` ${pluralize(result.problems.length, "icon")} could not be imported.` : "";
      showToast(`Imported “${result.project.name}” with ${pluralize(result.imported, "icon")}.${skipped}`, result.problems.length > 0 ? "warning" : "success", [{ label: "Open", type: "primary", onClick: () => navigate(`/projects/${result.project.id}`) }]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not import the library.", "error");
    }
  }

  async function handleDuplicate(project: ProjectSummary) {
    try {
      const copy = await duplicateProject(project.id);
      projects.reload();
      showToast(`Created “${copy.name}”.`, "success", [{ label: "Open", type: "primary", onClick: () => navigate(`/projects/${copy.id}`) }]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not duplicate the library.", "error");
    }
  }

  async function handleToggleArchive(project: ProjectSummary) {
    try {
      await updateProject(project.id, { isArchived: !project.isArchived });
      projects.reload();
      if (project.isArchived) {
        showToast(`Published “${project.name}” to Sync Community.`, "success");
      } else {
        // Edit in Draft: hidden from Sync Community, and opened to be changed.
        showToast(`“${project.name}” is a draft: hidden from Sync Community until you publish it.`, "success");
        navigate(`/projects/${project.id}`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not update the library.", "error");
    }
  }

  // Moves one of your libraries into a group (null: General). Undo puts it back. `from` is where it is now; Undo passes it, since this screen may not have caught up yet.
  async function moveLibrary(libraryId: string, nextGroup: string | null, from?: string | null) {
    const library = (projects.data ?? []).find((project) => project.id === libraryId);
    if (!library) return;
    const previous = from !== undefined ? from : libraryId in movedLibraries ? (movedLibraries[libraryId] ?? null) : library.groupId;
    if (previous === nextGroup) return;
    setMovedLibraries((current) => ({ ...current, [libraryId]: nextGroup }));
    try {
      await updateProject(libraryId, { groupId: nextGroup });
      projects.reload();
      projectGroups.reload();
      const where = nextGroup ? groups.find((group) => group.id === nextGroup)?.name ?? "the group" : "General";
      showToast(`Moved “${library.name}” to ${where}.`, "success", [{ label: "Undo", onClick: () => void moveLibrary(libraryId, previous, nextGroup) }]);
    } catch (err) {
      setMovedLibraries((current) => ({ ...current, [libraryId]: previous }));
      showToast(err instanceof Error ? err.message : "Could not move the library.", "error");
    }
  }

  // Saves a new order for your own groups.
  async function arrange(nextIds: string[]) {
    const before = groups.filter((group) => group.canManage).map((group) => group.id);
    if (nextIds.join() === before.join()) return;
    setGroupOrder(nextIds);
    try {
      await reorderProjectGroups(nextIds);
    } catch (err) {
      setGroupOrder(before);
      showToast(err instanceof Error ? err.message : "Could not save the order of the groups.", "error");
    }
  }

  const ownGroupIds = groups.filter((group) => group.canManage).map((group) => group.id);
  const drag = useLibraryDrag({
    onMoveLibrary: (libraryId, nextGroup) => void moveLibrary(libraryId, nextGroup),
    onMoveGroup: (moved, target, place) => void arrange(reorder(ownGroupIds, moved, target, place)),
  });

  // Everything that has a place on this screen. Admins also receive other people's private libraries and drafts; those are in Manage Libraries.
  const libraries = (projects.data ?? [])
    .map((project) => (project.id in movedLibraries ? { ...project, groupId: movedLibraries[project.id] ?? null } : project))
    .filter((project) => CATEGORIES.some((category) => inCategory(project, category, userId)));
  const filtered = query !== "" || type !== "all" || status !== "all";
  const matching = sortLibraries(libraries, sort).filter(
    (project) => project.name.toLowerCase().includes(query.toLowerCase()) && (type === "all" || project.purpose === type) && (status === "all" || project.isArchived === (status === "archived")),
  );
  const navGroups = perCategory((category) => groupLibraries(libraries, category, groups, userId, shelves));
  const counts = perCategory((category) => libraries.filter((project) => inCategory(project, category, userId)).length);
  // "My projects" in Community: only your own Community libraries, as cards under the category each one is in.
  const myProjectsView = tab === "community" && groupId === MY_PROJECTS;
  const myProjectGroups = myProjectsView ? groupLibraries(myCommunityProjects(matching, userId).items, "community", groups, userId, shelves) : [];
  const sections = CATEGORIES.filter((category) => !myProjectsView && (tab === "all" || tab === category))
    .map((category) => ({
      category,
      groups: [
        // Community starts with your own libraries in it, when you have any.
        ...(category === "community" ? [myCommunityProjects(matching, userId)].filter((entry) => entry.items.length > 0) : []),
        ...groupLibraries(matching, category, groups, userId, shelves),
      ].filter((entry) => (groupId === null || entry.id === groupId) && (entry.items.length > 0 || !filtered)),
    }))
    .filter((section) => section.groups.length > 0);

  const heading = HEADINGS[tab];
  const groupTitle = tab !== "all" && groupId ? (navGroups[tab].find((entry) => entry.id === groupId)?.name ?? (groupId === GENERAL ? "General" : groupId === NO_CATEGORY ? "No category" : groupId === MY_PROJECTS && tab === "community" ? "My projects" : null)) : null;
  const ownGroups = groups.filter((group) => group.canManage);
  const loading = (projects.loading && !projects.data) || (projectGroups.loading && !projectGroups.data);

  function renderGroup(category: LibraryCategory, entry: LibraryGroup) {
    const key = `${category}:${entry.id}`;
    const total = entry.items.length;
    const open = !collapsed[key];
    const limit = limits[key] ?? PAGE;
    // One card over the limit is shown as it is, rather than as a tile that stands for a single card.
    const preview = groupId === null && total > PREVIEW + 1;
    const first = groupId === null && !preview ? entry.items : entry.items.slice(0, preview ? PREVIEW : limit);
    // A library just made is always shown, even past the first page.
    const freshItem = fresh ? entry.items.find((project) => project.id === fresh) : undefined;
    const shown = freshItem && !first.includes(freshItem) ? [freshItem, ...first] : first;
    const left = total - shown.length;
    // Your own libraries can be dragged between your groups; your own groups can be dragged to reorder them.
    const droppable = category === "mine";
    const ownGroup = droppable && entry.group?.canManage ? entry.group : null;
    const dropKey = `page:${entry.id}`;
    const dropState = droppable ? drag.stateOf(dropKey) : null;
    return (
      <div
        key={key}
        {...(droppable ? drag.dropTarget(entry.id, dropKey, ownGroup !== null) : {})}
        className={cn(
          "relative space-y-2.5 rounded-xl transition-colors",
          dropState === "library" ? "bg-primary/5 outline-2 outline-offset-4 outline-dashed outline-primary" : dropClass(dropState),
          drag.active?.kind === "group" && drag.active.id === entry.id && "opacity-40",
        )}
      >
        <div className="flex items-center justify-between gap-3">
          <h3 {...(ownGroup ? drag.groupHandle(ownGroup) : {})} title={ownGroup ? "Drag to reorder groups" : undefined} className={cn("group/head flex min-w-0 items-center", ownGroup && "cursor-grab active:cursor-grabbing")}>
            {ownGroup && <GripVertical aria-hidden="true" className="-ml-5 mr-1 h-4 w-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/head:opacity-100" />}
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setCollapsed((previous) => ({ ...previous, [key]: open }))}
              className="-ml-1 flex min-w-0 items-center gap-2 rounded-lg py-1 pl-1 pr-2 text-left hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
            >
              <ChevronDown aria-hidden="true" className={cn("h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform", !open && "-rotate-90")} />
              <Folder aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="truncate text-sm font-semibold">{entry.name}</span>
              <span className="font-mono text-xs text-muted-foreground">{total}</span>
            </button>
          </h3>
          {preview && (
            <button type="button" onClick={() => select(category, entry.id)} className="flex h-7 shrink-0 items-center gap-1 rounded-lg px-2 text-[13px] font-semibold text-primary hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring">
              View all {total}
              <span className="sr-only"> in {entry.name}</span>
              <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        {open && total === 0 && <p className="rounded-lg border border-dashed border-input px-4 py-3.5 text-[13px] text-muted-foreground">Empty group. Drag a library here, or create one and pick this group.</p>}
        {open && total > 0 && (
          <ul className={GRID}>
            {shown.map((project) => (
              <ProjectCard
                key={project.id}
                project={project}
                category={category}
                currentUserId={userId}
                highlight={query}
                dragHandle={category === "mine" && project.owner.id === userId ? drag.libraryHandle(project) : undefined}
                dragging={drag.active?.kind === "library" && drag.active.id === project.id}
                fresh={category === "mine" && project.id === fresh}
                onEdit={setEditing}
                onDuplicate={handleDuplicate}
                onShare={setSharing}
                onToggleArchive={handleToggleArchive}
                onToggleVisibility={setChangingVisibility}
                onDelete={setDeleting}
              />
            ))}
            {preview && (
              <li className="flex">
                <button
                  type="button"
                  onClick={() => select(category, entry.id)}
                  className="flex min-h-30 w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-input px-3 py-2.5 text-center hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <span className="text-xl font-bold tracking-[-0.02em]">+{left}</span>
                  <span className="text-[13px] text-muted-foreground">more in {entry.name}</span>
                  <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-primary">
                    View all
                    <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                  </span>
                </button>
              </li>
            )}
          </ul>
        )}
        {open && !preview && left > 0 && (
          <div className="flex items-center justify-center gap-3 pt-3.5 text-[13px] text-muted-foreground">
            <span>
              Showing <span className="font-mono text-xs">{shown.length}</span> of <span className="font-mono text-xs">{total}</span>
            </span>
            <Button size="sm" onClick={() => setLimits((previous) => ({ ...previous, [key]: limit + PAGE }))}>
              Load {Math.min(PAGE, left)} more
            </Button>
          </div>
        )}
      </div>
    );
  }

  function renderEmpty() {
    if (sections.length > 0 || myProjectsView) return null;
    if (filtered) {
      // Icons may still be found, or were found: then this is not the whole answer.
      if (query.length >= 2 && (iconQuery !== query || iconResults.loading || (iconResults.data?.total ?? 0) > 0)) return null;
      return (
        <div role="status" className="flex flex-col items-center gap-2.5 rounded-xl border border-dashed border-input px-6 py-14 text-center text-sm text-muted-foreground">
          <Search aria-hidden="true" className="h-6 w-6" />
          Nothing matches that search. Try another name.
        </div>
      );
    }
    return (
      <div className="flex flex-col items-center gap-4 rounded-xl border border-dashed border-input px-6 py-14 text-center text-sm text-muted-foreground">
        {groupId ? "This group is empty or no longer exists." : EMPTY[tab]}
        {(tab === "all" || tab === "mine") && (
          <Button variant="primary" onClick={() => setCreating(true)}>
            Create a library
          </Button>
        )}
      </div>
    );
  }

  return (
    <main id="main" tabIndex={-1} className="fixed inset-0 z-0 flex h-dvh flex-col overflow-hidden bg-canvas pt-12 outline-none md:flex-row">
      <LibraryNav
        tab={tab}
        groupId={groupId}
        groups={navGroups}
        counts={counts}
        onSelect={select}
        onGroupCreated={(group) => {
          projectGroups.reload();
          select("mine", null);
          showToast(`Created group “${group.name}”.`, "success");
        }}
        onRenameGroup={setRenamingGroup}
        onDeleteGroup={setDeletingGroup}
        drag={drag}
        userId={userId}
        onMoveGroup={(group, by) => {
          const at = ownGroupIds.indexOf(group.id);
          const target = ownGroupIds[at + by];
          if (target) void arrange(reorder(ownGroupIds, group.id, target, by < 0 ? "before" : "after"));
        }}
      />

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div role="region" aria-label="Library filters" className="flex shrink-0 flex-wrap items-center gap-3 border-b border-border bg-background px-4 py-3 sm:px-6">
          <div className="mr-auto min-w-0">
            {groupTitle && <p className="text-xs font-medium leading-tight text-primary">{heading.title}</p>}
            <h1 className="truncate text-xl font-bold leading-tight tracking-[-0.02em]">{groupTitle ?? heading.title}</h1>
            <p className="text-[13px] leading-snug text-muted-foreground">{myProjectsView ? "Your libraries in Sync Community, under the category each one is in." : groupTitle ? heading.groupText : heading.text}</p>
          </div>
          <div className="relative min-w-45 flex-[1_1_280px] sm:flex-[0_1_280px]">
            <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              placeholder="Search libraries and icons"
              aria-label="Search libraries and icons"
              autoComplete="off"
              className="h-9 w-full rounded-lg border border-input bg-background pl-7.5 pr-3 text-[13px] placeholder:text-muted-foreground focus:outline-2 focus:outline-offset-2 focus:outline-ring"
            />
          </div>
          <SegmentedGroup
            label="Filter by type"
            value={type}
            onChange={(value) => setFilter("type", value, "all")}
            options={[
              { value: "all", label: "All", count: libraries.length },
              { value: "sprite", label: "SVG Sprite", count: libraries.filter((project) => project.purpose === "sprite").length },
              { value: "font", label: "Font", count: libraries.filter((project) => project.purpose === "font").length },
            ]}
          />
          <DropdownSelect
            label="Status"
            value={status}
            onChange={(value) => setFilter("status", value, "all")}
            options={optionsOf(STATUSES)}
            title={`Status: ${STATUSES[status]}`}
            showChevron={false}
            triggerClassName={cn(iconTrigger, status !== "all" && "border-primary bg-primary/10 text-primary")}
          >
            <ListFilter aria-hidden="true" className="h-4 w-4" />
          </DropdownSelect>
          <DropdownSelect label="Sort By" value={sort} onChange={(value) => setFilter("sort", value, "updated")} options={optionsOf(SORTS)} title={`Sort: ${SORTS[sort]}`} showChevron={false} triggerClassName={iconTrigger}>
            <ArrowUpDown aria-hidden="true" className="h-4 w-4" />
          </DropdownSelect>
          <input type="file" accept=".zip,application/zip" aria-label="Library Export File" className="hidden" onChange={handleImportChosen} />
          <Button variant="primary" icon={<Plus aria-hidden="true" className="h-4 w-4" />} onClick={() => setCreating(true)}>
            New library
          </Button>
        </div>

        <div ref={scroller} role="region" aria-label="Library results" className="min-h-0 flex-1 overflow-y-auto px-4 pb-10 pt-5 sm:px-6">
          <div className="mx-auto flex max-w-7xl flex-col gap-5">
            {projects.error && !projects.data ? (
              <div role="alert" className="rounded-xl border border-destructive/40 bg-card p-6 text-center">
                <p className="font-medium text-destructive">{projects.error.message}</p>
                <Button className="mt-3" onClick={projects.reload}>
                  Try Again
                </Button>
              </div>
            ) : loading ? (
              <ul aria-busy="true" aria-label="Loading libraries" className={GRID}>
                {Array.from({ length: 8 }, (_, index) => (
                  <li key={index} aria-hidden="true" className="space-y-2 rounded-xl border border-border bg-card px-3 py-2.5 shadow-sm">
                    <div className="skeleton-shimmer h-5.5 w-20 rounded-full" />
                    <div className="skeleton-shimmer h-10.5 rounded-lg" />
                    <div className="skeleton-shimmer h-4 w-2/3 rounded" />
                    <div className="skeleton-shimmer h-3 w-1/2 rounded" />
                  </li>
                ))}
              </ul>
            ) : (
              <>
                {projectGroups.error && (
                  <p role="alert" className="text-sm text-destructive">
                    Could not load groups.{" "}
                    <button type="button" className="underline" onClick={projectGroups.reload}>
                      Try Again
                    </button>
                  </p>
                )}
                {myProjectsView &&
                  (myProjectGroups.length > 0 ? (
                    myProjectGroups.map((entry) => renderGroup("community", entry))
                  ) : (
                    <p role="status" className="rounded-xl border border-dashed border-input px-6 py-14 text-center text-sm text-muted-foreground">
                      {filtered ? "Nothing matches that search. Try another name." : "You have no libraries in Sync Community yet."}
                    </p>
                  ))}
                {renderEmpty()}
                {sections.map(({ category, groups: entries }) => {
                  const { title, text, Icon } = SECTIONS[category];
                  return (
                    <section key={category} aria-labelledby={`library-${category}`} className="space-y-3.5">
                      <div className="flex items-center gap-2.5 border-b border-border pb-2.5">
                        <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                          <Icon className="h-4 w-4" />
                        </span>
                        <h2 id={`library-${category}`} className="shrink-0 text-[15px] font-semibold tracking-[-0.01em]">
                          {title}
                        </h2>
                        <span className="truncate text-[13px] text-muted-foreground">{text}</span>
                      </div>
                      {entries.map((entry) => renderGroup(category, entry))}
                    </section>
                  );
                })}
                {(iconsFound || (showIcons && iconResults.error)) && (
                  <section aria-labelledby="icon-results-title">
                    <h2 id="icon-results-title" className="flex mb-3 items-center gap-2 text-lg font-semibold">
                      Icons
                      {iconResults.data && <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium">{iconResults.data.total}</span>}
                    </h2>
                    <div role="status" aria-live="polite" className="text-sm text-muted-foreground">
                      {iconResults.error ? <span className="mt-1 block text-destructive">{iconResults.error.message}</span> : iconResults.loading && !iconResults.data ? <span className="mt-1 block">Searching…</span> : <span className="sr-only">{pluralize(iconResults.data?.total ?? 0, "icon")} found</span>}
                    </div>
                    {(iconResults.data?.icons.length ?? 0) > 0 ? (
                      <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {iconResults.data?.icons.map((icon) => (
                          <li key={icon.id} className="flex items-center gap-3 rounded-xl border border-border bg-card p-3">
                            <SvgPreview svg={icon.svg ?? ""} size={36} className="rounded-md bg-muted p-1.5" center />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-semibold">
                                <HighlightText text={icon.name} query={iconQuery} />
                              </p>
                              {icon.project && (
                                <div className="flex min-w-0 items-center gap-2">
                                  <Link to={`/projects/${icon.project.id}`} className="min-w-0 truncate rounded-sm text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring">
                                    {icon.project.name}
                                  </Link>
                                  <PurposeBadge purpose={icon.project.purpose} />
                                </div>
                              )}
                            </div>
                            <Button size="sm" onClick={() => setCopying(icon)} aria-label={`Copy ${icon.name} to a Library`}>
                              Copy
                            </Button>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </section>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      <NewLibraryDialog
        open={creating}
        groups={ownGroups}
        defaultGroupId={ownGroups.find((group) => group.id === groupId)?.id ?? null}
        takenNames={(projects.data ?? []).filter((project) => inCategory(project, "mine", currentUser?.id ?? "")).map((project) => project.name)}
        onClose={() => setCreating(false)}
        onGroupCreated={() => projectGroups.reload()}
        onCreated={(created) => {
          // Close the box first: a message shown while a dialog is open is placed inside it and goes away with it.
          flushSync(() => setCreating(false));
          projects.reload();
          projectGroups.reload();
          // Opens the group it was made in (General when none), with nothing filtered out, and points at the new card.
          const where = created.groupId ?? GENERAL;
          setSearchText("");
          setCollapsed((previous) => ({ ...previous, [`mine:${where}`]: false }));
          setParams((previous) => {
            const next = new URLSearchParams(previous);
            next.set("tab", "mine");
            next.set("group", where);
            next.delete("type");
            next.delete("status");
            return next;
          });
          setFresh(created.id);
          const groupName = created.groupId ? ownGroups.find((group) => group.id === created.groupId)?.name : null;
          showToast(`Created “${created.name}”${groupName ? ` in “${groupName}”` : created.groupId ? "" : " in General"}.`, "success", [{ label: "Open", type: "primary", onClick: () => navigate(`/projects/${created.id}`) }]);
        }}
      />
      <ProjectFormDialog
        project={editing}
        onClose={() => setEditing(null)}
        onSaved={(saved) => {
          projects.reload();
          flushSync(() => setEditing(null));
          showToast(`Saved “${saved.name}”.`, "success");
        }}
      />
      {renamingGroup && (
        <ProjectGroupDialog
          open
          group={renamingGroup}
          onClose={() => setRenamingGroup(null)}
          onSaved={(name) => {
            projectGroups.reload();
            flushSync(() => setRenamingGroup(null));
            showToast(`Renamed group to “${name}”.`, "success");
          }}
        />
      )}
      <ConfirmDialog
        open={deletingGroup !== null}
        title="Delete group"
        message={
          deletingGroup
            ? `${pluralize(deletingGroup.projectCount, "library", "libraries")} will move to General. No libraries will be deleted.`
            : ""
        }
        confirmLabel="Delete group"
        destructive
        onClose={() => setDeletingGroup(null)}
        onConfirm={async () => {
          if (!deletingGroup) return;
          await deleteProjectGroup(deletingGroup.id);
          projects.reload();
          projectGroups.reload();
          if (groupId === deletingGroup.id) select(tab, null);
          showToast(`Deleted group “${deletingGroup.name}”. Its libraries are now in General.`, "success");
        }}
      />
      <ConfirmDialog
        open={deleting !== null}
        title="Delete library"
        size="md"
        message={
          <>
            <div>
              <p className="pb-3">Are you sure you want to permanently delete <span className="font-semibold">“{deleting?.name}”</span>? This action cannot be undone.</p>
              <div>
                <div className="list-disc space-y-1">
                  Deleting this library will permanently remove
                  <span className="font-semibold"> {
                    pluralize(deleting?.iconCount ?? 0, "icon")
                  }</span> and all folders associated with it.
                </div>
              </div>
              <p></p>
            </div>
          </>
        }
        confirmLabel="Delete library"
        destructive
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          await deleteProject(deleting.id);
          projects.reload();
          projectGroups.reload();
          showToast(`Deleted “${deleting.name}”.`, "success");
        }}
      />
      <VisibilityDialog
        library={changingVisibility}
        onClose={() => setChangingVisibility(null)}
        onChanged={(library, visibility, categoryName) => {
          projects.reload();
          communityCategories.reload();
          projectGroups.reload();
          // Close the dialog first: a toast raised while a dialog is open is placed inside it and disappears when the dialog closes.
          flushSync(() => setChangingVisibility(null));
          showToast(visibility === "organization" ? `“${library.name}” is now in Sync Community, in “${categoryName ?? "its category"}”.` : `“${library.name}” is now private.`, "success");
        }}
      />
      {/* The newest copy from the list, so the box follows a change of general access. */}
      <ShareProjectDialog open={sharing !== null} project={projects.data?.find((project) => project.id === sharing?.id) ?? sharing} onClose={() => setSharing(null)} onChanged={projects.reload} />
      <CopyToProjectDialog
        open={copying !== null}
        icon={copying}
        onClose={() => setCopying(null)}
        onCopied={(result, destination) => {
          projects.reload();
          if (result.created.length + result.replaced.length > 0) showToast(`Copied to ${destination}.`, "success");
          else if (result.skipped.length > 0) showToast(`Skipped: ${result.skipped[0]?.reason ?? "already there"}`, "warning");
          else showToast(result.errors[0]?.message ?? "Nothing was copied.", "error");
        }}
      />
    </main>
  );
}
