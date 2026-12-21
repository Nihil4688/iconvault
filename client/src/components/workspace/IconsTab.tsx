// The Icons section of a project: browse, search, sort, select, add (upload, paste, copy from another project), open an icon, and act on a selection (move, tag, optimize, download, move to the trash with an Undo). Everything that changes data refreshes the list, the folder counts and the project's totals.
import { Layers, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { buildFont } from "../../api/fonts";
import { batchDeleteIcons, batchMoveIcons, batchOptimizeIcons, batchRestoreIcons, batchTagIcons, downloadIcons, listIcons } from "../../api/icons";
import type { IconItem, ListIconsParams, UploadSummary } from "../../api/types";
import { useToast } from "../../context/ToastContext";
import { useWorkspace } from "../../context/workspaceContext";
import { useIconAppearance } from "../../hooks/useIconAppearance";
import { useDebounced } from "../../hooks/useDebounced";
import { usePersistentChoice } from "../../hooks/usePersistentChoice";
import { useResource } from "../../hooks/useResource";
import { cacheBuild } from "../../lib/fontBuildCache";
import { defaultFontOptions } from "../../lib/fontDefaults";
import { loadPreviewFont, nextPreviewFamily } from "../../lib/fontPreview";
import { pluralize, savingsPercent } from "../../lib/format";
import { buildFolderTree, flattenFolderTree, folderPath } from "../../lib/folderTree";
import { DEFAULT_APPEARANCE } from "../../lib/iconAppearance";
import { clearNewIconBadges, newIconStorageKey, readNewIconIds, writeNewIconIds } from "../../lib/newIconBadges";
import { SURFACES, type Surface } from "../../lib/previewSurface";
import { triggerBrowserDownload } from "../../utils/zipBundle";
import { Button } from "../ui/Button";
import ConfirmDialog from "../ui/ConfirmDialog";
import BulkBar from "./BulkBar";
import FolderIconGroup from "./FolderIconGroup";
import { MoveIconsDialog, TagIconsDialog } from "./BulkDialogs";
import IconCard from "./IconCard";
import IconDrawer from "./IconDrawer";
import IconList from "./IconList";
import MoreMenu from "./MoreMenu";
import SelectAllBar from "./SelectAllBar";
import IconToolbar, { type IconSort, type IconView } from "./IconToolbar";
import UploadDialog from "./UploadDialog";

const SORTS: readonly IconSort[] = ["unicode", "unicode-desc", "newest", "oldest", "name", "name-desc", "largest"];
const VIEWS: readonly IconView[] = ["grid", "list"];
const PAGE = 200;
// The server returns at most this many in one request.
const MAX_SHOWN = 1000;
const EMPTY_ICONS: IconItem[] = [];

type Dialog = "add" | "move" | "tag" | "delete" | null;

export default function IconsTab() {
  const { project, folderList, selectedFolder, selectionOrigin, selectFolder, setSelectionOrigin, refreshProject, refreshFolders, refreshIcons, iconsVersion, actionsSlot, selection } = useWorkspace();
  const { showToast } = useToast();
  const { search: locationSearch } = useLocation();
  const navigate = useNavigate();
  const canEdit = project.access.canEdit;

  const [searchText, setSearchText] = useState("");
  const search = useDebounced(searchText.trim(), 300);
  const [sort, setSort] = usePersistentChoice<IconSort>(project.id, "iconSort", SORTS, "unicode");
  const [view, setView] = usePersistentChoice<IconView>(project.id, "iconView", VIEWS, "grid");
  const [surface, setSurface] = usePersistentChoice<Surface>(project.id, "iconSurface", SURFACES, "theme");
  const appearanceFolderId = selectedFolder === "all" ? undefined : selectedFolder === "root" ? null : selectedFolder;
  const [appearance, setAppearance, appearanceForFolder] = useIconAppearance(project.id, appearanceFolderId);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [building, setBuilding] = useState(false);
  const [selectingAll, setSelectingAll] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());
  const folderRoute = new URLSearchParams(locationSearch).get("folder") ?? "all";
  const newIconKey = newIconStorageKey(project.id);
  const [storedNewIcons, setStoredNewIcons] = useState(() => {
    return { key: newIconKey, ids: readNewIconIds(newIconKey) };
  });
  const previousFolderRoute = useRef(folderRoute);
  const preserveNewBadgesForFolderChange = useRef(false);
  const pendingFocusId = useRef<string | null>(null);
  const focusedIconIds = useRef(new Set<string>());
  const iconElements = useRef(new Map<string, HTMLElement>());
  const iconScrollContainer = useRef<HTMLDivElement>(null);
  const [focusPending, setFocusPending] = useState(false);
  const newIconIds = storedNewIcons.key === newIconKey ? storedNewIcons.ids : readNewIconIds(newIconKey);

  // All Icons in the grid, without a search, is shown folder by folder (see FolderIconGroup): Uncategorized first, then the folders in tree order. Each group loads its own icons. Until the folder counts have arrived there are no groups, so the plain grid shows instead.
  const groups = selectedFolder === "all" && view === "grid" && !search
    ? [
        ...(folderList.uncategorizedCount > 0 ? [{ id: "root", label: project.uncategorizedName || "Uncategorized", count: folderList.uncategorizedCount }] : []),
        ...flattenFolderTree(buildFolderTree(folderList.folders))
          .filter((folder) => folder.iconCount > 0)
          .map((folder) => ({ id: folder.id, label: folderPath(folderList.folders, folder.id), count: folder.iconCount })),
      ]
    : [];
  const grouped = groups.length > 0;
  // "Show more" only lasts while the filters stay the same.
  const filterKey = [project.id, selectedFolder, search, sort, grouped].join("|");
  const [limitState, setLimitState] = useState({ key: "", value: PAGE });
  const limit = limitState.key === filterKey ? limitState.value : PAGE;

  const params: ListIconsParams = {
    sort,
    limit,
    ...(selectedFolder === "all" ? {} : { folderId: selectedFolder, includeSubfolders: false }),
    ...(search ? { search } : {}),
    ...(grouped ? { svg: false } : {}),
  };
  const icons = useResource(`icons:${filterKey}:${limit}:${iconsVersion}`, () => listIcons(project.id, params));
  const shown = icons.data?.icons ?? EMPTY_ICONS;
  const total = icons.data?.total ?? 0;
  const canLoadMore = total > shown.length && shown.length < MAX_SHOWN;
  const pagination = total > shown.length && !canLoadMore ? (
    <div className="mt-4 text-center">
      <p className="text-sm text-muted-foreground">Only the first {MAX_SHOWN} are shown. Use search or folders to narrow it down.</p>
    </div>
  ) : null;

  function loadMoreOnScroll() {
    const container = iconScrollContainer.current;
    if (!container || icons.loading || icons.error || !canLoadMore) return;
    if (container.scrollHeight - container.scrollTop - container.clientHeight > PAGE) return;

    setLimitState((current) => {
      const currentLimit = current.key === filterKey ? current.value : PAGE;
      if (currentLimit >= MAX_SHOWN) return current;
      return { key: filterKey, value: Math.min(currentLimit + PAGE, MAX_SHOWN) };
    });
  }

  const selectionScopeKey = [project.id, selectedFolder, search, iconsVersion].join("|");
  const [allScopeIcons, setAllScopeIcons] = useState<{ key: string; ids: string[] } | null>(null);
  const selectionDisabled = selection.size > 0 && selectionOrigin != null && selectionOrigin !== "all" && selectedFolder === "all";
  const selectedIds = new Set(selectionDisabled ? [] : selection.ids);
  const shownIds = new Set(shown.map((icon) => icon.id));
  const scopeIds = allScopeIcons?.key === selectionScopeKey ? allScopeIcons.ids : [...shownIds];
  const selectedInScope = scopeIds.reduce((count, id) => count + Number(selectedIds.has(id)), 0);
  // Keep selection stable across list refreshes; a completed action or "Clear selection" explicitly consumes it.
  const currentFolderId = selectedFolder === "all" || selectedFolder === "root" ? null : selectedFolder;

  function updateNewIconIds(add: string[] = [], remove: string[] = []) {
    setStoredNewIcons((current) => {
      const ids = new Set(current.key === newIconKey ? current.ids : readNewIconIds(newIconKey));
      add.forEach((id) => ids.add(id));
      remove.forEach((id) => ids.delete(id));
      writeNewIconIds(newIconKey, ids);
      return { key: newIconKey, ids };
    });
  }

  useEffect(() => {
    if (previousFolderRoute.current === folderRoute) return;
    previousFolderRoute.current = folderRoute;
    if (preserveNewBadgesForFolderChange.current) {
      preserveNewBadgesForFolderChange.current = false;
      return;
    }
    const ids = new Set<string>();
    writeNewIconIds(newIconKey, ids);
    setStoredNewIcons({ key: newIconKey, ids });
  }, [folderRoute, newIconKey]);

  function focusIcons(iconsToFocus: IconItem[], { markAsNew = true, openFolder = false } = {}) {
    if (iconsToFocus.length === 0) return;
    if (markAsNew) updateNewIconIds(iconsToFocus.map((icon) => icon.id));
    const target = iconsToFocus[iconsToFocus.length - 1];
    focusedIconIds.current.delete(target.id);
    pendingFocusId.current = target.id;
    setFocusPending(true);
    setSearchText("");
    const changesFolder = (selectedFolder !== "all" && currentFolderId !== target.folderId) || (openFolder && selectedFolder === "all");
    const focusFolder = changesFolder ? target.folderId ?? "root" : selectedFolder;
    const focusFilterKey = [project.id, focusFolder, "", sort, focusFolder === "all" && grouped].join("|");
    const folderIconCount = target.folderId === null
      ? folderList.uncategorizedCount
      : folderList.folders.find((folder) => folder.id === target.folderId)?.iconCount;
    const focusLimit = folderIconCount && folderIconCount > 0 ? folderIconCount : PAGE;
    let revealLimit = Math.min(MAX_SHOWN, Math.max(limit, total + iconsToFocus.length));
    if (changesFolder) revealLimit = Math.min(MAX_SHOWN, focusLimit);
    else if (search || searchText.trim()) revealLimit = MAX_SHOWN;
    setLimitState({ key: focusFilterKey, value: revealLimit });
    if (changesFolder) {
      preserveNewBadgesForFolderChange.current = true;
      selectFolder(target.folderId ?? "root");
    }
  }

  function focusUploadResults(created: IconItem[], replaced: IconItem[]) {
    if (replaced.length > 0) {
      updateNewIconIds(created.map((icon) => icon.id));
      focusIcons(replaced, { markAsNew: false, openFolder: true });
    } else {
      focusIcons(created);
    }
  }

  useEffect(() => {
    const targetId = pendingFocusId.current;
    if (!targetId || icons.loading || searchText.trim() || search) return;
    const element = iconElements.current.get(targetId);
    if (element) {
      if (!focusedIconIds.current.has(targetId)) {
        focusedIconIds.current.add(targetId);
        element.scrollIntoView?.({ behavior: "smooth", block: "center" });
      }
    }
    pendingFocusId.current = null;
    setFocusPending(false);
  }, [icons.loading, search, searchText, shown.length, total]);

  function setSelectedIcons(ids: string[]) {
    if (selectionDisabled) return;
    if (selection.ids.length === 0 && ids.length > 0) setSelectionOrigin?.(selectedFolder);
    else if (ids.length === 0) setSelectionOrigin?.(null);
    selection.set(ids);
  }

  function toggleSelectedIcon(id: string) {
    if (selectionDisabled) return;
    setSelectedIcons(selection.has(id) ? selection.ids.filter((selectedId) => selectedId !== id) : [...selection.ids, id]);
  }

  async function selectAllIcons(checked: boolean) {
    if (selectionDisabled) return;
    if (!checked) {
      const idsToRemove = new Set(scopeIds);
      setSelectedIcons(selection.ids.filter((id) => !idsToRemove.has(id)));
      return;
    }

    setSelectingAll(true);
    try {
      const ids = new Set<string>();
      const pageSize = 1000;
      let page = 1;
      let matchingTotal = 0;
      do {
        const result = await listIcons(project.id, { ...params, page, limit: pageSize, svg: false });
        matchingTotal = result.total;
        result.icons.forEach((icon) => ids.add(icon.id));
        if (result.icons.length === 0 && ids.size < matchingTotal) {
          throw new Error("Could not load every matching icon.");
        }
        page += 1;
      } while (ids.size < matchingTotal);

      const allIds = [...ids];
      setAllScopeIcons({ key: selectionScopeKey, ids: allIds });
      setSelectedIcons([...new Set([...selectedIds, ...allIds])]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not select all icons.", "error");
    } finally {
      setSelectingAll(false);
    }
  }

  const refreshAll = () => {
    refreshIcons();
    refreshFolders();
    refreshProject();
  };

  async function run(action: () => Promise<void>, failure: string) {
    setBusy(true);
    try {
      await action();
      selection.clear();
    } catch (err) {
      showToast(err instanceof Error ? err.message : failure, "error");
    } finally {
      setBusy(false);
    }
  }

  // "Build font" / "Build sprite" on the bulk bar. A sprite project just opens the Sprite page with the selection (the sprite builds in the browser, and the Sprite tab clears the selection when its build is ready). A font project builds the font on the server first from the selection, then clears the selection and opens the Font page with the result already in place; if the build fails the reason is shown here and the selection is left untouched.
  async function buildSelected() {
    const iconIds = selection.ids;
    if (project.purpose !== "font") {
      selection.clear();
      clearNewIconBadges(project.id);
      navigate(`/projects/${project.id}/sprite`, { state: { iconIds } });
      return;
    }
    setBuilding(true);
    try {
      const build = await buildFont(project.id, { scope: "selected", iconIds, ...defaultFontOptions(project) });
      const family = nextPreviewFamily();
      const loaded = await loadPreviewFont(family, build.preview.base64);
      cacheBuild({ projectId: project.id, build, family, loaded });
      // The selection has been consumed by the build: clear it before navigating so the Icons screen does not re-show it.
      selection.clear();
      // New characters were saved on the icons: the totals and lists elsewhere should show them.
      if (canEdit && build.codepoints.some((glyph) => glyph.isNew)) {
        refreshIcons();
        refreshProject();
      }
      clearNewIconBadges(project.id);
      navigate(`/projects/${project.id}/font`, { state: { iconIds, built: true } });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not build the font.", "error");
    } finally {
      setBuilding(false);
    }
  }

  const optimizeSelected = () =>
    run(async () => {
      const result = await batchOptimizeIcons(project.id, selection.ids);
      refreshAll();
      if (result.failed.length > 0) showToast(`${pluralize(result.failed.length, "icon")} could not be optimized.`, "warning");
      else if (result.optimized === 0) showToast("They are already as small as they can be.", "success");
      else showToast(`Optimized ${result.optimized} of ${pluralize(result.matched, "icon")}, ${savingsPercent(result.bytesBefore, result.bytesAfter)}% smaller.`, "success");
    }, "Could not optimize the icons.");

  const downloadSelected = () =>
    run(async () => {
      const { blob, filename } = await downloadIcons(project.id, selection.ids);
      triggerBrowserDownload(blob, filename);
    }, "Could not download the icons.");

  function describeAdded(summary: UploadSummary): string {
    const parts = [summary.created.length > 0 ? `added ${pluralize(summary.created.length, "icon")}` : null, summary.replaced.length > 0 ? `replaced ${pluralize(summary.replaced.length, "icon")}` : null, summary.skipped.length > 0 ? `skipped ${pluralize(summary.skipped.length, "icon")}` : null].filter(Boolean);
    return parts.length > 0 ? `${parts.join(", ")}.`.replace(/^./, (c) => c.toUpperCase()) : "Nothing was added.";
  }

  const allGroupsCollapsed = groups.length > 0 && groups.every((group) => collapsedGroups.has(group.id));

  function toggleGroup(id: string) {
    setCollapsedGroups((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectGroup(ids: string[], checked: boolean) {
    if (checked) setSelectedIcons([...new Set([...selection.ids, ...ids])]);
    else {
      const idsToRemove = new Set(ids);
      setSelectedIcons(selection.ids.filter((id) => !idsToRemove.has(id)));
    }
  }

  function renderIconCard(icon: IconItem) {
    return (
      <IconCard key={icon.id} icon={icon} isNew={newIconIds.has(icon.id)} onElement={(element) => { if (element) iconElements.current.set(icon.id, element); else iconElements.current.delete(icon.id); }} purpose={project.purpose} idPrefix={project.prefix} selected={!selectionDisabled && selection.has(icon.id)} selectionDisabled={selectionDisabled} surface={surface} appearance={appearanceForFolder(icon.folderId)} canDrag={canEdit} dragIds={() => (selection.has(icon.id) ? selection.ids : [icon.id])} onToggle={() => toggleSelectedIcon(icon.id)} onOpen={() => setOpenId(icon.id)} />
    );
  }

  const emptyProject = !icons.loading && total === 0 && !search && selectedFolder === "all";
  const noIconsInScope = project.iconCount === 0 || (!icons.loading && total === 0 && selectedFolder !== "all" && !search);
  const appearanceIsDefault = appearance.size === DEFAULT_APPEARANCE.size && appearance.color === DEFAULT_APPEARANCE.color;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 border-b border-border px-4 py-3 sm:px-6">
      <IconToolbar
        search={searchText}
        searchPlaceholder={project.purpose === "font" ? "Search by Name, Tag or Unicode" : "Search by Name, Tag or ID"}
        onSearch={setSearchText}
        sort={sort}
        onSort={setSort}
        view={view}
        onView={setView}
        appearance={appearance}
        onAppearance={setAppearance}
        appearanceScope={selectedFolder === "all" ? "all" : "folder"}
        actionsHost={actionsSlot}
        canAdd={project.access.canAddIcons}
        onUpload={() => setDialog("add")}
        disabled={noIconsInScope}
      />
      </div>

      <div className="flex min-h-0 flex-1 flex-col py-0 pl-6 pr-0 sm:pl-6">
        {icons.error && !icons.data ? (
          <div role="alert" className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-destructive/40 p-6 text-center">
            <p className="font-medium text-destructive">{icons.error.message}</p>
            <Button className="mt-3" onClick={icons.reload}>
              Try Again
            </Button>
          </div>
        ) : icons.loading && (!icons.data || focusPending) ? (
          <div role="status" aria-busy="true" aria-label="Loading Icons" className="flex min-h-0 flex-1 flex-col">
            <div aria-hidden="true" className="flex shrink-0 items-center justify-between py-2 pr-7">
              <div className="flex items-center gap-2">
                <span className="h-5 w-5 rounded border border-border bg-background" />
                <span className="skeleton-shimmer h-4 w-36 rounded" />
              </div>
              <span className="skeleton-shimmer h-9 w-14 rounded-lg" />
            </div>
            <ul className="grid min-h-0 flex-1 content-start grid-cols-2 gap-3 overflow-hidden sm:grid-cols-3 xl:grid-cols-5">
              {Array.from({ length: 15 }, (_, i) => (
                <li key={i} aria-hidden="true" className="relative flex flex-col rounded-xl border border-border bg-card p-3">
                  <span className="absolute left-2 top-2 h-5 w-5 rounded-md border border-border bg-background" />
                  <div className="skeleton-shimmer min-h-24 rounded-lg" />
                  <div className="mt-2 flex flex-col items-center gap-2">
                    <div className="skeleton-shimmer h-4 w-2/3 rounded" />
                    <div className="skeleton-shimmer h-3 w-1/4 rounded" />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : shown.length === 0 ? (
          <div className="min-h-0 flex-1 overflow-y-auto rounded-2xl border border-dashed border-border p-10 text-center">
            <Layers aria-hidden="true" className="mx-auto h-8 w-8 text-muted-foreground" />
            <p className="mt-2 text-base font-semibold">
              {search ? `No icons match “${search}”.` : emptyProject ? "No icons yet." : selectedFolder === "root" ? "No uncategorized icons." : "This folder is empty."}
            </p>
            <p className="mx-auto mt-1 text-sm text-muted-foreground">{search ? "Try a different search." : selectedFolder === "all" && project.access.canAddIcons ? "Uploads go to Uncategorized unless you choose a folder." : project.access.canAddIcons ? "Upload icons to get started." : "The owner has not added any here yet."}</p>
            {!search && project.access.canAddIcons && (
              <Button variant="primary" className="mt-4" onClick={() => setDialog("add")}>
                Upload Icons
              </Button>
            )}
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            {grouped && (
              <div className="flex shrink-0 flex-wrap items-baseline gap-x-3 gap-y-1 pr-7 pt-4">
                <h2 className="text-xl font-bold tracking-tight">All Icons</h2>
                <p className="text-sm text-muted-foreground">Showing icons from every folder · {pluralize(total, "icon")}</p>
              </div>
            )}
            <div className="flex shrink-0 items-center justify-between py-2 pr-7">
              <SelectAllBar
                total={total}
                selected={selectedInScope}
                disabled={selectionDisabled || selectingAll}
                onSelectAll={(checked) => { void selectAllIcons(checked); }}
              />
              <div className="flex items-center gap-2">
                {grouped && (
                  <button
                    type="button"
                    onClick={() => setCollapsedGroups(allGroupsCollapsed ? new Set() : new Set(groups.map((group) => group.id)))}
                    className="mr-2 rounded-md px-1 text-sm font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    {allGroupsCollapsed ? "Expand all" : "Collapse all"}
                  </button>
                )}
                {!appearanceIsDefault && (
                  <button
                    type="button"
                    aria-label="Reset icon appearance"
                    title={`Reset size and color for ${selectedFolder === "all" ? "all icons" : "this folder"}`}
                    onClick={() => setAppearance(DEFAULT_APPEARANCE)}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-input bg-background text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
                  >
                    <RotateCcw aria-hidden="true" className="h-4 w-4" />
                  </button>
                )}
                <MoreMenu surface={surface} onSurface={setSurface} disabled={noIconsInScope} />
              </div>
            </div>
            {icons.error && icons.data && (
              <div role="alert" className="mx-3 mb-2 flex items-center justify-between gap-3 rounded-lg border border-destructive/40 p-3 text-sm text-destructive">
                <p>{icons.error.message}</p>
                <Button onClick={icons.reload}>Try Again</Button>
              </div>
            )}
            <div className={view === "list" ? "min-h-0 flex-1 pr-3 flex flex-col" : "min-h-0 flex-1"}>
            {grouped ? (
              <div ref={iconScrollContainer} data-testid="icon-scroll-container" className="h-full space-y-4 overflow-y-auto pb-24 pl-1 pr-3 pt-1">
                {groups.map((group) => (
                  <FolderIconGroup
                    key={group.id}
                    projectId={project.id}
                    folderId={group.id}
                    label={group.label}
                    count={group.count}
                    sort={sort}
                    iconsVersion={iconsVersion}
                    collapsed={collapsedGroups.has(group.id)}
                    onToggleCollapsed={() => toggleGroup(group.id)}
                    selectedIds={selectedIds}
                    selectionDisabled={selectionDisabled || selectingAll}
                    onSelectGroup={selectGroup}
                    onError={(message) => showToast(message, "error")}
                    renderIcon={renderIconCard}
                  />
                ))}
              </div>
            ) : view === "grid" ? (
              <div ref={iconScrollContainer} data-testid="icon-scroll-container" onScroll={loadMoreOnScroll} className="h-full overflow-y-auto pb-24 pl-1 pr-3 pt-1">
                <ul className={`grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5 ${icons.loading ? "opacity-60" : ""}`}>
                  {shown.map(renderIconCard)}
                </ul>
                {pagination}
              </div>
            ) : (
              <IconList icons={shown} folders={folderList.folders} purpose={project.purpose} idPrefix={project.prefix} isNew={(id) => newIconIds.has(id)} onIconElement={(id, element) => { if (element) iconElements.current.set(id, element); else iconElements.current.delete(id); }} isSelected={(id) => !selectionDisabled && selection.has(id)} selectionDisabled={selectionDisabled} surface={surface} appearanceForFolder={appearanceForFolder} canDrag={canEdit} dragIds={(id) => (selection.has(id) ? selection.ids : [id])} onToggle={toggleSelectedIcon} onOpen={(icon) => setOpenId(icon.id)} scrollContainerRef={iconScrollContainer} onScroll={loadMoreOnScroll} pagination={pagination} />
            )}
            </div>
          </div>
        )}
      </div>

      {selection.size > 0 && (
        <BulkBar
          count={selection.size}
          canEdit={canEdit}
          canMoveAndTag={selectedFolder !== "all"}
          busy={busy || building}
          generating={building}
          onMove={() => setDialog("move")}
          onTag={() => setDialog("tag")}
          generate={project.purpose}
          onGenerate={buildSelected}
          onOptimize={optimizeSelected}
          onDownload={downloadSelected}
          onDelete={() => setDialog("delete")}
          onClear={selection.clear}
        />
      )}

      <UploadDialog
        open={dialog === "add"}
        projectId={project.id}
        prefix={project.prefix}
        folders={folderList.folders}
        uncategorizedCount={folderList.uncategorizedCount}
        defaultFolderId={currentFolderId}
        onClose={() => setDialog(null)}
        onUploaded={(summary) => {
          focusUploadResults(summary.created, summary.replaced);
          if (summary.created.length + summary.replaced.length > 0) refreshAll();
        }}
        onCopied={(summary) => {
          focusUploadResults(summary.created, summary.replaced);
          refreshAll();
          showToast(describeAdded(summary), summary.created.length + summary.replaced.length > 0 ? "success" : "warning");
        }}
        onPasted={(result) => {
          if (result.outcome === "created") focusIcons([result.icon]);
          else if (result.outcome === "replaced") focusIcons([result.icon], { markAsNew: false, openFolder: true });
          refreshAll();
          if (result.outcome !== "skipped") showToast(`${result.outcome === "created" ? "Added" : "Replaced"} “${result.icon.name}”.`, "success");
        }}
      />
      <MoveIconsDialog
        open={dialog === "move"}
        count={selection.size}
        folders={folderList.folders}
        onClose={() => setDialog(null)}
        onSubmit={async (folderId) => {
          const movedIds = selection.ids;
          const result = await batchMoveIcons(project.id, movedIds, folderId);
          if ((folderId ?? null) !== currentFolderId) {
            updateNewIconIds([], movedIds);
            if (pendingFocusId.current && movedIds.includes(pendingFocusId.current)) pendingFocusId.current = null;
          }
          selection.clear();
          refreshAll();
          selectFolder(folderId ?? "root");
          showToast(`Moved ${pluralize(result.matched, "icon")}.`, "success");
        }}
      />
      <TagIconsDialog
        open={dialog === "tag"}
        count={selection.size}
        onClose={() => setDialog(null)}
        onSubmit={async (tags, mode) => {
          const result = await batchTagIcons(project.id, selection.ids, tags, mode);
          selection.clear();
          refreshAll();
          showToast(`Updated tags on ${pluralize(result.matched, "icon")}.`, "success");
        }}
      />
      <ConfirmDialog
        open={dialog === "delete"}
        title={`Move ${pluralize(selection.size, "icon")} to the Trash?`}
        message="You can restore them from the Trash section."
        confirmLabel="Move to Trash"
        destructive
        onClose={() => setDialog(null)}
        onConfirm={async () => {
          const ids = selection.ids;
          const result = await batchDeleteIcons(project.id, ids);
          updateNewIconIds([], ids);
          if (pendingFocusId.current && ids.includes(pendingFocusId.current)) pendingFocusId.current = null;
          selection.clear();
          refreshAll();
          showToast(`Moved ${pluralize(result.matched, "icon")} to the trash.`, "success", [
            {
              label: "Undo",
              type: "primary",
              onClick: () => {
                batchRestoreIcons(project.id, ids).then(refreshAll, (err: unknown) => showToast(err instanceof Error ? err.message : "Could not restore the icons.", "error"));
              },
            },
          ]);
        }}
      />

      <IconDrawer projectId={project.id} iconId={openId} canEdit={canEdit} folders={folderList.folders} idPrefix={project.prefix} purpose={project.purpose} onClose={() => setOpenId(null)} onChanged={refreshAll} />
    </div>
  );
}
