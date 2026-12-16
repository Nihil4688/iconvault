// The signed-in home screen: every project the user can see, with filters (kept in the address, so Back works and links can be shared), create, edit, duplicate, archive and delete, plus a search that also finds icons across projects and can copy them into one of the user's projects.
import { ArrowUpDown, FolderPlus, Globe, Layers, LayoutGrid, Loader2, Lock, Pencil, Plus, Search, Shapes, Trash2, Type } from "lucide-react";
import { useContext, useState, type ChangeEvent } from "react";
import { createPortal, flushSync } from "react-dom";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { searchIcons } from "../api/icons";
import { deleteProject, deleteProjectGroup, duplicateProject, importProject, listProjectGroups, listProjects, updateProject } from "../api/projects";
import type { IconSearchResult, ListProjectsParams, ProjectGroup, ProjectSummary } from "../api/types";
import CopyToProjectDialog from "../components/projects/CopyToProjectDialog";
import { PurposeBadge } from "../components/projects/ProjectBadges";
import ProjectCard from "../components/projects/ProjectCard";
import ProjectFormDialog from "../components/projects/ProjectFormDialog";
import ProjectGroupDialog from "../components/projects/ProjectGroupDialog";
import ShareProjectDialog from "../components/projects/ShareProjectDialog";
import { Button } from "../components/ui/Button";
import ConfirmDialog from "../components/ui/ConfirmDialog";
import ActionMenu, { type MenuAction } from "../components/ui/ActionMenu";
import DropdownSelect from "../components/ui/DropdownSelect";
import HighlightText from "../components/ui/HighlightText";
import SegmentedGroup from "../components/ui/SegmentedGroup";
import SvgPreview from "../components/ui/SvgPreview";
import { HeaderActionsContext } from "../context/headerActionsContext";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { useDebounced } from "../hooks/useDebounced";
import { useResource } from "../hooks/useResource";
import { cn } from "../lib/cn";
import { pluralize } from "../lib/format";

const SORT_LABELS = { updated: "Last Updated", created: "Date Created", name: "Name (A-Z)", icons: "Icon Count" } as const;
const PROJECTS_PER_GROUP_PREVIEW = 4;

function oneOf<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

type FormState = { mode: "create" } | { mode: "edit"; project: ProjectSummary } | null;
type GroupDialogState = { mode: "create" } | { mode: "rename"; group: ProjectGroup } | null;

export default function DashboardPage() {
  const { currentUser } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();

  // Private / Public are told apart in the page (every project the person can see is loaded once); the old "mine" address value falls back to All.
  const scope = oneOf(params.get("scope"), ["all", "private", "public"], "all");
  const status = oneOf(params.get("status"), ["active", "archived", "all"], "active");
  const purpose = oneOf(params.get("type"), ["all", "sprite", "font"], "all");
  const sort = oneOf(params.get("sort"), ["updated", "created", "name", "icons"], "updated");

  const [searchText, setSearchText] = useState("");
  const search = useDebounced(searchText.trim(), 300);
  // Like the icon search, projects are only searched from two characters.
  const projectSearch = search.length >= 2 ? search : "";

  const [form, setForm] = useState<FormState>(null);
  const [groupDialog, setGroupDialog] = useState<GroupDialogState>(null);
  const [deletingGroup, setDeletingGroup] = useState<ProjectGroup | null>(null);
  const [deleting, setDeleting] = useState<ProjectSummary | null>(null);
  const [sharing, setSharing] = useState<ProjectSummary | null>(null);
  const [changingVisibility, setChangingVisibility] = useState<ProjectSummary | null>(null);
  const [copying, setCopying] = useState<IconSearchResult | null>(null);

  const query: ListProjectsParams = { scope: "all", status, sort, limit: 100, ...(projectSearch ? { search: projectSearch } : {}) };
  // Each reply remembers the search it answers, so a reply for an earlier search is never shown as the result of the current one.
  const projects = useResource(`projects:${JSON.stringify(query)}`, () => listProjects(query).then((result) => ({ ...result, forSearch: projectSearch })));
  const projectGroups = useResource("project-groups", listProjectGroups);
  const groups = projectGroups.data ?? [];
  const iconResults = useResource(search.length >= 2 ? `icons:${search}` : null, () => searchIcons(search, { limit: 24 }));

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

  function groupMenuActions(group: ProjectGroup): MenuAction[] {
    return [
      { label: "Rename", icon: <Pencil aria-hidden="true" className="h-4 w-4" />, onSelect: () => setGroupDialog({ mode: "rename", group }), disabled: !group.canManage },
      { label: "Delete", icon: <Trash2 aria-hidden="true" className="h-4 w-4" />, destructive: true, onSelect: () => setDeletingGroup(group), disabled: !group.canManage },
    ];
  }

  // Creates a new private project from an export ZIP and says what was left out.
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
      showToast(err instanceof Error ? err.message : "Could not import the project.", "error");
    }
  }

  async function handleDuplicate(project: ProjectSummary) {
    try {
      const copy = await duplicateProject(project.id);
      projects.reload();
      showToast(`Created “${copy.name}”.`, "success", [{ label: "Open", type: "primary", onClick: () => navigate(`/projects/${copy.id}`) }]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not duplicate the project.", "error");
    }
  }

  async function handleToggleArchive(project: ProjectSummary) {
    try {
      await updateProject(project.id, { isArchived: !project.isArchived });
      projects.reload();
      showToast(project.isArchived ? `Marked “${project.name}” as active.` : `Marked “${project.name}” as draft.`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not update the project.", "error");
    }
  }

  // The server also matches descriptions, prefixes and owners; the dashboard shows only projects whose name contains the search text.
  const loaded = (projects.data?.projects ?? []).filter((project) => !projectSearch || project.name.toLowerCase().includes(projectSearch.toLowerCase()));
  // The server's total, without the matches hidden above.
  const total = (projects.data?.total ?? 0) - ((projects.data?.projects.length ?? 0) - loaded.length);
  const byType = loaded.filter((project) => purpose === "all" || project.purpose === purpose);
  const byVisibility = loaded.filter((project) => scope === "all" || project.visibility === scope);
  const groupFilter = params.get("group");
  const visibleProjects = byType.filter((project) => scope === "all" || project.visibility === scope);
  const list = groupFilter === "ungrouped"
    ? visibleProjects.filter((project) => !project.groupId)
    : groupFilter
      ? visibleProjects.filter((project) => project.groupId === groupFilter)
      : visibleProjects;
  const knownGroupIds = new Set(groups.map((group) => group.id));
  const workspaceSections = [
    { id: "ungrouped", title: "Ungrouped", items: list.filter((project) => !project.groupId || !knownGroupIds.has(project.groupId)) },
    ...groups.map((group) => ({ id: group.id, title: group.name, items: list.filter((project) => project.groupId === group.id) })),
  ].filter((section) => section.items.length > 0);
  const ungroupedCount = visibleProjects.filter((project) => !project.groupId || !knownGroupIds.has(project.groupId)).length;
  const renderCards = (items: ProjectSummary[]) => (
    <ul className={cn("grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4", projects.loading && "opacity-60")}>
      {items.map((project) => (
        <ProjectCard key={project.id} project={project} currentUserId={currentUser?.id ?? ""} highlight={projectSearch} onEdit={(p) => setForm({ mode: "edit", project: p })} onDuplicate={handleDuplicate} onShare={setSharing} onToggleArchive={handleToggleArchive} onToggleVisibility={setChangingVisibility} onDelete={setDeleting} />
      ))}
    </ul>
  );
  const actionsSlot = useContext(HeaderActionsContext);
  const filtersActive = scope !== "all" || status !== "active" || purpose !== "all" || projectSearch !== "" || groupFilter !== null;
  const headerButtons = (
    <div className="flex flex-wrap items-center gap-2">
      <input type="file" accept=".zip,application/zip" aria-label="Project Export File" className="hidden" onChange={handleImportChosen} />
      <Button variant="primary" className="h-9" icon={<Plus aria-hidden="true" className="h-4 w-4" />} onClick={() => setForm({ mode: "create" })}>
        New Project
      </Button>
    </div>
  );
  const showIcons = search.length >= 2;
  // A search change is in progress: the typed text has not been sent yet, or the results for it have not arrived. Until then the previous results would flash up (or the empty "no projects" state when the search is cleared), so a loading indicator takes their place. One-letter changes do not search, and filter or sort changes keep their usual behaviour.
  const typedSearch = searchText.trim().length >= 2 ? searchText.trim() : "";
  const searching = typedSearch !== projectSearch || (showIcons && iconResults.loading) || (projects.loading && projects.data !== undefined && projects.data.forSearch !== projectSearch);
  const loadingProjectShimmer = (projects.loading && !projects.data) || (projectGroups.loading && !projectGroups.data);
  // Both searches have finished without errors and found nothing: one message replaces the two empty sections.
  const nothingFound = !searching && showIcons && !iconResults.loading && !iconResults.error && iconResults.data?.total === 0 && !projects.loading && !projects.error && list.length === 0;

  return (
    <main id="main" tabIndex={-1} className="fixed inset-0 z-0 flex h-dvh flex-col overflow-hidden pt-14.25 outline-none">
      <h1 className="sr-only">Projects</h1>
      {actionsSlot ? createPortal(headerButtons, actionsSlot) : null}
      {!actionsSlot && <div className="flex justify-end px-4 pt-3 sm:px-6">{headerButtons}</div>}

      <div role="region" aria-label="Project filters" className="flex w-full flex-wrap items-center gap-3 border-b border-border bg-background px-4 py-3 sm:px-6">
        <div className="relative w-64 max-w-full">
          <label htmlFor="dashboard-search" className="sr-only">
            Search Projects and Icons
          </label>
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            id="dashboard-search"
            type="search"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            placeholder="Search projects, icons, Unicode or IDs"
            autoComplete="off"
            className="h-9 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-sm placeholder:text-muted-foreground focus:border-[#1555E0] focus:shadow-[0_0_0_3px_rgba(21,85,224,0.2)] focus:outline-none"
          />
        </div>

        <SegmentedGroup
          label="Show"
          value={scope}
          onChange={(value) => setFilter("scope", value, "all")}
          options={[
            { value: "all", label: "All", count: byType.length },
            { value: "private", label: "Private", count: byType.filter((project) => project.visibility === "private").length, icon: <Lock aria-hidden="true" className="h-3.5 w-3.5" /> },
            { value: "public", label: "Public", count: byType.filter((project) => project.visibility === "public").length, icon: <Globe aria-hidden="true" className="h-3.5 w-3.5" /> },
          ]}
        />
        <SegmentedGroup
          label="Type"
          value={purpose}
          onChange={(value) => setFilter("type", value, "all")}
          options={[
            { value: "all", label: "All Types", count: byVisibility.length},
            { value: "sprite", label: "Sprites", count: byVisibility.filter((project) => project.purpose === "sprite").length, icon: <Shapes aria-hidden="true" className="h-3.5 w-3.5" /> },
            { value: "font", label: "Fonts", count: byVisibility.filter((project) => project.purpose === "font").length, icon: <Type aria-hidden="true" className="h-3.5 w-3.5" /> },
          ]}
        />
        <DropdownSelect
          label="Status"
          value={status}
          onChange={(value) => setFilter("status", value, "active")}
          options={[
            { value: "active", label: "Published" },
            { value: "archived", label: "Draft" },
            { value: "all", label: "Both" },
          ]}
          rootClassName="ml-auto"
          triggerClassName="inline-flex h-9 items-center gap-2 rounded-lg border border-input bg-background pl-3 pr-3 text-sm font-medium transition-colors hover:bg-accent"
        >
          {status === "archived" ? "Draft" : status === "all" ? "Both" : "Published"}
        </DropdownSelect>
        {/* The sort choice is a filter icon; the list of choices opens from it. */}
        <DropdownSelect
          label="Sort By"
          value={sort}
          onChange={(value) => setFilter("sort", value, "updated")}
          options={(Object.keys(SORT_LABELS) as Array<keyof typeof SORT_LABELS>).map((value) => ({ value, label: SORT_LABELS[value] }))}
          title={`Sort: ${SORT_LABELS[sort]}`}
          showChevron={false}
          triggerClassName="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-input bg-background text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <ArrowUpDown aria-hidden="true" className="h-4 w-4" />
        </DropdownSelect>
      </div>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <aside aria-label="Workspace" className="hidden min-h-0 w-56 shrink-0 flex-col border-r border-border bg-background md:flex">
          <div className="flex shrink-0 items-center justify-between pb-2 pl-4 pr-2 pt-4">
            <h2 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Workspace</h2>
            {/* <button type="button" aria-label="Create group" title="Create group" onClick={() => setGroupDialog({ mode: "create" })} className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
              <Plus aria-hidden="true" className="h-4 w-4" />
            </button> */}
          </div>
          <nav aria-label="Workspace projects" className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain px-2 pb-4">
            <button type="button" aria-current={groupFilter === null ? "page" : undefined} onClick={() => setFilter("group", "all", "all")} className={cn("flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs transition-colors", groupFilter === null ? "bg-primary/10 font-semibold text-primary" : "text-foreground hover:bg-accent")}>
              <LayoutGrid aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate">All projects</span>
              <span className="text-[11px] tabular-nums text-muted-foreground">{total}</span>
            </button>
            <button type="button" aria-current={groupFilter === "ungrouped" ? "page" : undefined} onClick={() => setFilter("group", "ungrouped", "all")} className={cn("flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs transition-colors", groupFilter === "ungrouped" ? "bg-primary/10 font-semibold text-primary" : "text-foreground hover:bg-accent")}>
              <Layers aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate">Ungrouped</span>
              <span className="text-[11px] tabular-nums text-muted-foreground">{ungroupedCount}</span>
            </button>
            <hr className="border-border" />
            {groups.map((group) => (
              <div key={group.id} className="flex items-center gap-1">
                <button type="button" aria-label={`Show projects in ${group.name}`} aria-current={groupFilter === group.id ? "page" : undefined} onClick={() => setFilter("group", group.id, "all")} className={cn("flex min-w-0 flex-1 items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs transition-colors", groupFilter === group.id ? "bg-primary/10 font-semibold text-primary" : "text-foreground hover:bg-accent")}>
                  <Layers aria-hidden="true" className="h-4 w-4 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{group.name}</span>
                  <span className="text-[11px] tabular-nums text-muted-foreground">{group.projectCount}</span>
                </button>
                <ActionMenu label={`More options for ${group.name}`} actions={groupMenuActions(group)} className="shrink-0" />
              </div>
            ))}
            {projectGroups.error && (
              <p role="alert" className="px-2.5 pt-2 text-xs text-destructive">
                Could not load groups. <button type="button" className="underline" onClick={projectGroups.reload}>Retry</button>
              </p>
            )}
          </nav>
          <div className="shrink-0 border-t border-border p-3">
            <button type="button" onClick={() => setGroupDialog({ mode: "create" })} className="flex h-9 w-full items-center justify-center gap-2 rounded-md border border-border border-primary px-3 text-xs font-medium text-foreground text-primary hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring">
              <FolderPlus aria-hidden="true" className="h-4 w-4 text-primary" />
              Create New Group
            </button>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <nav aria-label="Workspace groups" className="flex gap-2 overflow-x-auto border-b border-border px-4 py-2 md:hidden">
            <button type="button" aria-pressed={groupFilter === null} onClick={() => setFilter("group", "all", "all")} className="shrink-0 rounded-md px-2.5 py-1.5 text-xs hover:bg-accent">All projects</button>
            <button type="button" aria-pressed={groupFilter === "ungrouped"} onClick={() => setFilter("group", "ungrouped", "all")} className="shrink-0 rounded-md px-2.5 py-1.5 text-xs hover:bg-accent">Ungrouped</button>
            {groups.map((group) => (
              <div key={group.id} className="flex shrink-0 items-center gap-0.5">
                <button type="button" aria-label={`Show projects in ${group.name}`} aria-pressed={groupFilter === group.id} onClick={() => setFilter("group", group.id, "all")} className="rounded-md px-2.5 py-1.5 text-xs hover:bg-accent">{group.name}</button>
                <ActionMenu label={`More options for ${group.name}`} actions={groupMenuActions(group)} />
              </div>
            ))}
            <button type="button" onClick={() => setGroupDialog({ mode: "create" })} className="shrink-0 rounded-md px-2.5 py-1.5 text-xs font-medium text-primary hover:bg-primary/10">
              <FolderPlus aria-hidden="true" className="mr-1 inline h-3.5 w-3.5" />New group
            </button>
          </nav>
          <div role="region" aria-label="Project Results" className={cn("min-h-0 flex-1 p-6", loadingProjectShimmer ? "overflow-hidden" : "overflow-y-auto", (nothingFound || searching) && "flex flex-col")}>
        {searching ? (
          <div role="status" aria-live="polite" className="flex flex-1 flex-col items-center justify-center gap-3 text-muted-foreground">
            <Loader2 aria-hidden="true" className="h-8 w-8 animate-spin text-primary" />
            <span className="text-sm font-medium">Loading…</span>
          </div>
        ) : (
          <>
        {showIcons && (
          <h2 className="mb-4 text-2xl font-semibold">
            Search results for “{search}”
          </h2>
        )}
        {nothingFound ? (
          <div role="status" className="flex flex-1 flex-col items-center justify-center text-center">
            <p className="text-base font-semibold">No icons or projects match</p>
            <p className="mt-1 text-sm text-muted-foreground">Try a different search or filter.</p>
          </div>
        ) : (
          <>
        {showIcons && (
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
                        <HighlightText text={icon.name} query={search} />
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
                    <Button size="sm" onClick={() => setCopying(icon)} aria-label={`Copy ${icon.name} to a Project`}>
                      Copy
                    </Button>
                  </li>
                ))}
              </ul>
            ) : iconResults.data && !iconResults.error && (
             <div className="rounded-2xl border border-dashed border-border p-10 text-center">
              <p className="text-base font-semibold">No icons match</p>
              <p className="mt-1 text-sm text-muted-foreground">Try a different search or filter.</p>
            </div>
            )
          }
          </section>
        )}

        <section aria-labelledby="projects-title" className={showIcons ? "mt-8" : ""}>
          {showIcons && (
            <h2 id="projects-title" className="mb-3 flex items-center gap-2 text-lg font-semibold">
              Projects
              {projects.data && <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium">{list.length}</span>}
            </h2>
          )}
          {!showIcons && (
            <h2 id="projects-title" className="sr-only">
              Project List
            </h2>
          )}

          {projects.error && !projects.data ? (
            <div role="alert" className="rounded-xl border border-destructive/40 bg-card p-6 text-center">
              <p className="font-medium text-destructive">{projects.error.message}</p>
              <Button className="mt-3" onClick={projects.reload}>
                Try Again
              </Button>
            </div>
          ) : loadingProjectShimmer ? (
            <div aria-busy="true" aria-label="Loading Projects" className="space-y-8">
              {["ungrouped", ...groups.map((group) => group.id)].map((section) => (
                <section key={section} aria-hidden="true">
                  {(
                    <div className="mb-3 flex items-center gap-2">
                      <div className="skeleton-shimmer h-4 w-4 rounded" />
                      <div className="skeleton-shimmer h-4 w-20 rounded" />
                      <div className="skeleton-shimmer h-4 w-7 rounded-full" />
                    </div>
                  )}
                  <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
                    {Array.from({ length: PROJECTS_PER_GROUP_PREVIEW }, (_, i) => (
                      <li key={`${section ?? "all"}-${i}`} aria-hidden="true" className="flex flex-col gap-2.5 rounded-xl border border-border bg-card p-3.5 shadow-sm">
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="skeleton-shimmer h-4 w-14 rounded-md" />
                          <div className="skeleton-shimmer h-5 w-5 rounded" />
                        </div>
                        <div className="flex items-center gap-2.5">
                          <div className="skeleton-shimmer h-7 w-7 shrink-0 rounded-lg" />
                          <div className="skeleton-shimmer h-4 flex-1 rounded" />
                        </div>
                        <div className="skeleton-shimmer -mt-1 h-3 w-3/4 rounded" />
                        <div className="skeleton-shimmer min-h-9 rounded-lg" />
                        <div className="skeleton-shimmer h-3 w-1/2 rounded" />
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          ) : list.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border p-10 text-center">
              <p className="text-base font-semibold">{filtersActive ? "No projects match." : "You have no projects yet."}</p>
              <p className="mt-1 text-sm text-muted-foreground">{filtersActive ? "Try a different search or filter." : "Create a project to start collecting icons."}</p>
              {!filtersActive && (
                <Button variant="primary" className="mt-4" onClick={() => setForm({ mode: "create" })}>
                  New Project
                </Button>
              )}
            </div>
          ) : (
            <>
              <div className="space-y-8">
                {workspaceSections.map((section) => (
                  <section key={section.id} aria-labelledby={`workspace-group-${section.id}`}>
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <h3 id={`workspace-group-${section.id}`} className="flex min-w-0 items-center gap-2 text-sm font-bold text-foreground">
                        {section.id === "ungrouped" ? <Layers aria-hidden="true" className="h-4 w-4 shrink-0" /> : <Layers aria-hidden="true" className="h-4 w-4 shrink-0 text-primary" />}
                        <span className="truncate">{section.title}</span>
                        <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium">{section.items.length}</span>
                      </h3>
                      {groupFilter !== section.id && (
                        <button type="button" onClick={() => setFilter("group", section.id, "all")} className="shrink-0 rounded-sm border border-primary py-1 px-1.5 text-xs font-medium text-primary transition-colors hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-ring">
                          View group <span aria-hidden="true">&gt;&gt;</span>
                          <span className="sr-only"> {section.title}</span>
                        </button>
                      )}
                    </div>
                    {renderCards(
                      groupFilter === section.id
                        ? section.items
                        : section.items.slice(0, PROJECTS_PER_GROUP_PREVIEW),
                    )}
                  </section>
                ))}
              </div>
              {groupFilter === null && total > list.length && <p className="mt-4 text-center text-sm text-muted-foreground">Showing the first {list.length} of {total} projects. Use the search to narrow them down.</p>}
            </>
          )}
        </section>
          </>
        )}
          </>
        )}
          </div>
        </div>
      </div>
      <ProjectFormDialog
        open={form !== null}
        mode={form?.mode ?? "create"}
        project={form?.mode === "edit" ? form.project : undefined}
        groups={groups}
        onClose={() => setForm(null)}
        onSaved={(saved) => {
          projects.reload();
          projectGroups.reload();
          if (form?.mode === "create") setFilter("group", saved.groupId ?? "ungrouped", "all");
          showToast(form?.mode === "edit" ? `Saved “${saved.name}”.` : `Created “${saved.name}”.`, "success", form?.mode === "edit" ? undefined : [{ label: "Open", type: "primary", onClick: () => navigate(`/projects/${saved.id}`) }]);
        }}
      />
      {groupDialog?.mode === "create" && (
        <ProjectGroupDialog
          open
          mode="create"
          onClose={() => setGroupDialog(null)}
          onSaved={(name) => {
            projectGroups.reload();
            flushSync(() => setGroupDialog(null));
            showToast(`Created group “${name}”.`, "success");
          }}
        />
      )}
      {groupDialog?.mode === "rename" && (
        <ProjectGroupDialog
          open
          mode="rename"
          group={groupDialog.group}
          onClose={() => setGroupDialog(null)}
          onSaved={(name) => {
            projectGroups.reload();
            flushSync(() => setGroupDialog(null));
            showToast(`Renamed group to “${name}”.`, "success");
          }}
        />
      )}
      <ConfirmDialog
        open={deletingGroup !== null}
        title="Delete project group"
        message={
          deletingGroup
            ? `${pluralize(deletingGroup.projectCount, "project")} will become ungrouped. No projects will be deleted.`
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
          if (groupFilter === deletingGroup.id) setFilter("group", "all", "all");
          showToast(`Deleted group “${deletingGroup.name}”. Its projects are now ungrouped.`, "success");
        }}
      />
      <ConfirmDialog
        open={deleting !== null}
        title="Delete Project"
        size="md"
        message={
          <>
            <div>
              <p className="pb-3">Are you sure you want to permanently delete <span className="font-semibold">“{deleting?.name}”</span>? This action cannot be undone.</p>
              <div>
                <div className="list-disc space-y-1">
                  Deleting this project will permanently remove
                  <span className="font-semibold"> {
                    pluralize(deleting?.iconCount ?? 0, "icon")
                  }</span> and all folders associated with it.
                </div>
              </div>
              <p></p>
            </div>
          </>
        }
        confirmLabel="Delete Project"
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
      <ConfirmDialog
        open={changingVisibility !== null}
        title={changingVisibility?.visibility === "public" ? "Make Project Private" : "Make Project Public"}
        size="md"
        message={
          changingVisibility?.visibility === "public" ? (
            <p>
              Are you sure you want to make <span className="font-semibold">“{changingVisibility?.name}”</span> private? Only project owners and administrators will be able to view and access this project.
            </p>
          ) : (
            <p>
              Are you sure you want to make <span className="font-semibold">“{changingVisibility?.name}”</span> public? Anyone signed in to IconVault can view this project, open it, and copy its icons.
            </p>
          )
        }
        confirmLabel={changingVisibility?.visibility === "public" ? "Make Private" : "Make Public"}
        onClose={() => setChangingVisibility(null)}
        onConfirm={async () => {
          if (!changingVisibility) return;
          const { id, name } = changingVisibility;
          const visibility = changingVisibility.visibility === "public" ? "private" : "public";
          await updateProject(id, { visibility });
          projects.reload();
          // Close the dialog first: a toast raised while a dialog is open is placed inside it and disappears when the dialog closes.
          flushSync(() => setChangingVisibility(null));
          showToast(`“${name}” is now ${visibility}.`, "success");
        }}
      />
      <ShareProjectDialog open={sharing !== null} project={sharing} onClose={() => setSharing(null)} />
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
