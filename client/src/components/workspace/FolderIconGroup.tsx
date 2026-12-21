// One folder's section in the All Icons grid: a header that collapses it, shows the icon count and can select every icon in the folder, then that folder's icons. Icons load only while the section is open, a page at a time.
import { ChevronDown, ChevronRight, Folder, Inbox } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { listIcons } from "../../api/icons";
import type { IconItem, ListIconsParams } from "../../api/types";
import { useResource } from "../../hooks/useResource";
import { Button } from "../ui/Button";

const PAGE = 200;
// The server returns at most this many in one request.
const MAX_SHOWN = 1000;

type FolderIconGroupProps = {
  projectId: string;
  // A folder id, or "root" for the icons in no folder.
  folderId: string;
  label: string;
  count: number;
  sort: NonNullable<ListIconsParams["sort"]>;
  iconsVersion: number;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  selectedIds: Set<string>;
  selectionDisabled: boolean;
  onSelectGroup: (ids: string[], checked: boolean) => void;
  onError: (message: string) => void;
  renderIcon: (icon: IconItem) => ReactNode;
};

export default function FolderIconGroup({ projectId, folderId, label, count, sort, iconsVersion, collapsed, onToggleCollapsed, selectedIds, selectionDisabled, onSelectGroup, onError, renderIcon }: FolderIconGroupProps) {
  const [limit, setLimit] = useState(PAGE);
  const [allIds, setAllIds] = useState<{ version: number; ids: string[] } | null>(null);
  const [selecting, setSelecting] = useState(false);
  const checkboxRef = useRef<HTMLInputElement | null>(null);
  const icons = useResource(collapsed ? null : `group:${projectId}:${folderId}:${sort}:${limit}:${iconsVersion}`, () => listIcons(projectId, { folderId, includeSubfolders: false, sort, limit }));
  const shown = icons.data?.icons ?? [];
  const total = icons.data?.total ?? count;

  // Every id in the folder is known once it was fetched for "Select group", or once the whole folder is on screen.
  const knownIds = allIds?.version === iconsVersion ? allIds.ids : icons.data && shown.length >= total ? shown.map((icon) => icon.id) : null;
  const selectedHere = knownIds ? knownIds.filter((id) => selectedIds.has(id)).length : shown.filter((icon) => selectedIds.has(icon.id)).length;
  const allSelected = knownIds !== null && knownIds.length > 0 && selectedHere === knownIds.length;
  const someSelected = selectedHere > 0 && !allSelected;

  // "Indeterminate" is a property of the element, not an attribute. Set before paint so it never lags behind the checkbox.
  useLayoutEffect(() => {
    if (checkboxRef.current) checkboxRef.current.indeterminate = someSelected;
  }, [someSelected]);

  async function selectGroup(checked: boolean) {
    if (knownIds) {
      onSelectGroup(knownIds, checked);
      return;
    }
    setSelecting(true);
    try {
      const ids: string[] = [];
      for (let page = 1; ; page += 1) {
        const result = await listIcons(projectId, { folderId, includeSubfolders: false, page, limit: 1000, svg: false });
        ids.push(...result.icons.map((icon) => icon.id));
        if (ids.length >= result.total || result.icons.length === 0) break;
      }
      setAllIds({ version: iconsVersion, ids });
      onSelectGroup(ids, checked);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not select the icons in this folder.");
    } finally {
      setSelecting(false);
    }
  }

  const FolderIcon = folderId === "root" ? Inbox : Folder;
  const regionId = `folder-group-${folderId}`;
  const headingId = `${regionId}-heading`;

  return (
    <section aria-labelledby={headingId}>
      {/* The whole header toggles the section for a pointer; the chevron button is the keyboard and screen reader control (its click bubbles up to here). */}
      <div onClick={onToggleCollapsed} className="flex cursor-pointer items-center gap-3 rounded-xl border border-border bg-muted/40 px-4 py-2.5">
        <button
          type="button"
          aria-label={`${collapsed ? "Expand" : "Collapse"} ${label}`}
          aria-expanded={!collapsed}
          aria-controls={regionId}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
        >
          {collapsed ? <ChevronRight aria-hidden="true" className="h-4 w-4" /> : <ChevronDown aria-hidden="true" className="h-4 w-4" />}
        </button>
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <FolderIcon aria-hidden="true" className="h-5 w-5 shrink-0 text-muted-foreground" />
          <h3 id={headingId} title={label} className="truncate text-base font-semibold">{label}</h3>
          <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
            {count}
            <span className="sr-only"> icons</span>
          </span>
        </div>
        {!collapsed && (
          <label onClick={(event) => event.stopPropagation()} className={`inline-flex shrink-0 items-center gap-2 text-sm text-muted-foreground ${selectionDisabled || selecting ? "!cursor-not-allowed opacity-70" : "cursor-pointer"}`}>
            <input
              ref={checkboxRef}
              type="checkbox"
              checked={allSelected}
              disabled={selectionDisabled || selecting || count === 0}
              onChange={(event) => { void selectGroup(event.target.checked); }}
              aria-label={`Select all icons in ${label}`}
              className="h-4 w-4 accent-primary"
            />
            Select group
          </label>
        )}
      </div>
      {!collapsed && (
        <div id={regionId} className="pt-3">
          {icons.error && !icons.data ? (
            <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-destructive/40 p-3 text-sm text-destructive">
              <p>{icons.error.message}</p>
              <Button onClick={icons.reload}>Try Again</Button>
            </div>
          ) : !icons.data ? (
            <div role="status" aria-busy="true" aria-label={`Loading ${label}`} className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
              {Array.from({ length: Math.min(Math.max(count, 1), 5) }, (_, i) => (
                <div key={i} aria-hidden="true" className="flex flex-col rounded-xl border border-border bg-card p-3">
                  <div className="skeleton-shimmer min-h-24 rounded-lg" />
                  <div className="mt-2 flex flex-col items-center gap-2">
                    <div className="skeleton-shimmer h-4 w-2/3 rounded" />
                    <div className="skeleton-shimmer h-3 w-1/4 rounded" />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <>
              <ul className={`grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5 ${icons.loading ? "opacity-60" : ""}`}>{shown.map(renderIcon)}</ul>
              {total > shown.length && (
                <div className="mt-3 text-center">
                  {limit < MAX_SHOWN ? (
                    <Button loading={icons.loading} onClick={() => setLimit((value) => Math.min(value + PAGE, MAX_SHOWN))}>
                      Show {Math.min(PAGE, total - shown.length, MAX_SHOWN - limit)} more
                    </Button>
                  ) : (
                    <p className="text-sm text-muted-foreground">Only the first {MAX_SHOWN} are shown. Open the folder or search to see the rest.</p>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
