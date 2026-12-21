// The folder list beside a project's icons: All icons, Uncategorized and nested folders with counts. Renaming Uncategorized turns its current icons into a real folder, leaving root uploads for a fresh Uncategorized group.
import { ChevronDown, ChevronRight, Folder, FolderPlus, Inbox, Layers, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useState } from "react";
import type { FolderWithCount } from "../../api/types";
import type { FolderSelection } from "../../context/workspaceContext";
import { cn } from "../../lib/cn";
import { getDraggedIcons, hasDraggedIcons } from "../../lib/dragIcons";
import { buildFolderTree, totalIconCount, type FolderNode } from "../../lib/folderTree";
import ActionMenu, { type MenuAction } from "../ui/ActionMenu";
import ConfirmDialog from "../ui/ConfirmDialog";
import { FolderNameDialog } from "./FolderDialogs";

type FolderTreeProps = {
  folders: FolderWithCount[];
  uncategorizedCount: number;
  // What the icons in no folder are called here; empty means "Uncategorized".
  uncategorizedName?: string;
  // Only the owner (or an admin) may reset the group's custom name.
  canManage?: boolean;
  onRenameUncategorized?: (name: string) => Promise<void>;
  onTrashUncategorized?: () => Promise<void>;
  totalCount: number;
  selected: FolderSelection;
  onSelect: (selection: FolderSelection) => void;
  canEdit: boolean;
  onCreate: (parentId: string | null, name: string) => Promise<void>;
  onRename: (folder: FolderWithCount, name: string) => Promise<void>;
  onDelete: (folder: FolderWithCount) => Promise<void>;
  onDropIcons: (folderId: string | null, iconIds: string[]) => void;
};

type DialogState =
  | { kind: "create" }
  | { kind: "rename"; folder: FolderWithCount }
  | { kind: "renameLoose" }
  | { kind: "delete"; folder: FolderWithCount }
  | { kind: "trashLoose" }
  | null;

const rowBase = "group flex items-center gap-1 rounded-lg pr-1 transition-colors";
const buttonBase = "flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-lg py-1.5 pr-2 text-left text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";

export default function FolderTree({ folders, uncategorizedCount, uncategorizedName = "", canManage = false, onRenameUncategorized, onTrashUncategorized, totalCount, selected, onSelect, canEdit, onCreate, onRename, onDelete, onDropIcons }: FolderTreeProps) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<DialogState>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  // Folder nesting is disabled; normalize legacy nested data to root folders in the UI.
  const tree = buildFolderTree(folders.map((folder) => ({ ...folder, parentId: null })));

  function toggle(id: string) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function dropHandlers(key: string, folderId: string | null) {
    if (!canEdit) return {};
    return {
      onDragOver: (event: React.DragEvent) => {
        if (!hasDraggedIcons(event.dataTransfer)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setDropTarget(key);
      },
      onDragLeave: () => setDropTarget((current) => (current === key ? null : current)),
      onDrop: (event: React.DragEvent) => {
        setDropTarget(null);
        const ids = getDraggedIcons(event.dataTransfer);
        if (ids.length === 0) return;
        event.preventDefault();
        onDropIcons(folderId, ids);
      },
    };
  }

  function renderNode(node: FolderNode) {
    const isSelected = selected === node.id;
    const hasChildren = node.children.length > 0;
    const open = !collapsed.has(node.id);
    const actions: MenuAction[] = [];
    actions.push(
      { label: "Rename", icon: <Pencil aria-hidden="true" className="h-4 w-4" />, onSelect: () => setDialog({ kind: "rename", folder: node }) },
      { label: "Delete", icon: <Trash2 aria-hidden="true" className="h-4 w-4" />, onSelect: () => setDialog({ kind: "delete", folder: node }), destructive: true },
    );
    return (
      <li key={node.id}>
        <div className={cn(rowBase, isSelected ? "bg-primary/10 text-primary" : "hover:bg-accent/60", dropTarget === node.id && "bg-primary/10 ring-2 ring-primary")} style={{ paddingLeft: `${node.depth * 16 + 4}px` }} {...dropHandlers(node.id, node.id)}>
          {hasChildren ? (
            <button type="button" onClick={() => toggle(node.id)} aria-expanded={open} aria-label={`${open ? "Collapse" : "Expand"} ${node.name}`} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
              {open ? <ChevronDown aria-hidden="true" className="h-4 w-4" /> : <ChevronRight aria-hidden="true" className="h-4 w-4" />}
            </button>
          ) : (
            <span className="h-6 w-6 shrink-0" aria-hidden="true" />
          )}
          <button type="button" onClick={() => onSelect(node.id)} aria-current={isSelected ? "true" : undefined} className={cn(buttonBase, isSelected ? "font-semibold" : "text-foreground")}>
            <Folder aria-hidden="true" className={cn("h-4 w-4 shrink-0", isSelected ? "text-primary" : "text-muted-foreground")} />
            <span title={node.name} className="truncate">
              {node.name}
            </span>
            <span className="ml-auto shrink-0 text-xs text-muted-foreground">{totalIconCount(node)}</span>
          </button>
          {canEdit ? <ActionMenu label={`Actions for Folder ${node.name}`} actions={actions} /> : <span className="h-7 w-7 shrink-0" aria-hidden="true" />}
        </div>
        {hasChildren && open && <ul className="flex flex-col gap-1">{node.children.map(renderNode)}</ul>}
      </li>
    );
  }

  const looseLabel = uncategorizedName || "Uncategorized";
  const looseActions: MenuAction[] = [];
  if (canManage && onRenameUncategorized) {
    looseActions.push({ label: "Rename", icon: <Pencil aria-hidden="true" className="h-4 w-4" />, onSelect: () => setDialog({ kind: "renameLoose" }) });
    if (uncategorizedName) looseActions.push({ label: "Reset Name", icon: <RotateCcw aria-hidden="true" className="h-4 w-4" />, onSelect: () => void onRenameUncategorized("") });
  }
  if (canEdit && onTrashUncategorized) {
    looseActions.push({ label: "Move All to Trash", icon: <Trash2 aria-hidden="true" className="h-4 w-4" />, onSelect: () => setDialog({ kind: "trashLoose" }), destructive: true, disabled: uncategorizedCount === 0 });
  }
  const allSelected = selected === "all";
  const rootSelected = selected === "root";
  const showAllIcons = totalCount > 0;
  const showUncategorized = uncategorizedCount > 0;
  const showEmptyState = folders.length === 0 && totalCount === 0 && uncategorizedCount === 0;
  const createCategory = canEdit && (
    <li>
      <div className={cn(rowBase, "hover:bg-accent/60")} style={{ paddingLeft: 4 }}>
        <span className="h-6 w-6 shrink-0" aria-hidden="true" />
        <button type="button" className={cn(buttonBase, "text-foreground")} onClick={() => setDialog({ kind: "create" })}>
          <Plus aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span>New Category</span>
        </button>
      </div>
    </li>
  );

  return (
    <nav aria-label="Folders" className="flex min-h-0 flex-1 flex-col">
      <h2 className="sr-only">Folders</h2>
      <ul className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3 pb-4 pt-3 scrollbar-thin">
        {showEmptyState ? (
          <>
            <li className="flex flex-1 flex-col items-center justify-center px-4 pb-4">
              <div role="status" className="flex flex-col items-center text-center">
                <FolderPlus aria-hidden="true" className="mb-3 h-8 w-8 text-muted-foreground" />
                <p className="text-sm font-medium text-foreground">No categories yet</p>
                <p className="mt-1 text-xs text-muted-foreground">Create a category to organize your icons.</p>
              </div>
            </li>
            {createCategory}
          </>
        ) : (
          <>
            {showAllIcons && (
              <li>
                <div className={cn(rowBase, allSelected ? "bg-primary/10 text-primary" : "hover:bg-accent/60")} style={{ paddingLeft: 4 }}>
                  <button type="button" onClick={() => onSelect("all")} aria-current={allSelected ? "true" : undefined} className={cn(buttonBase, "font-semibold", !allSelected && "text-foreground")}>
                    <Layers aria-hidden="true" className={cn("h-4 w-4 shrink-0", allSelected ? "text-primary" : "text-muted-foreground")} />
                    <span className="truncate">All Icons</span>
                    <span className="ml-auto shrink-0 text-xs text-muted-foreground">{totalCount}</span>
                  </button>
                </div>
              </li>
            )}
            <li className="relative">
              {showAllIcons && <span aria-hidden="true" className="folder-tree-connector absolute bottom-0 left-3 top-0 border-l border-border" />}
              <ul className="flex flex-col gap-1">
                {showUncategorized && (
                  <li>
                    <div className={cn(rowBase, rootSelected ? "bg-primary/10 text-primary" : "hover:bg-accent/60", dropTarget === "root" && "bg-primary/10 ring-2 ring-primary")} style={{ paddingLeft: 4 }} {...dropHandlers("root", null)}>
                      <span className="h-6 w-6 shrink-0" aria-hidden="true" />
                      <button type="button" onClick={() => onSelect("root")} aria-current={rootSelected ? "true" : undefined} className={cn(buttonBase, rootSelected && "font-semibold")}>
                        <Inbox aria-hidden="true" className={cn("h-4 w-4 shrink-0", rootSelected ? "text-primary" : "text-muted-foreground")} />
                        <span className="truncate">{looseLabel}</span>
                        <span className="ml-auto shrink-0 text-xs text-muted-foreground">{uncategorizedCount}</span>
                      </button>
                      {looseActions.length > 0 ? <ActionMenu label={`Actions for ${looseLabel}`} actions={looseActions} /> : <span className="h-7 w-7 shrink-0" aria-hidden="true" />}
                    </div>
                  </li>
                )}
                {tree.map(renderNode)}
                {createCategory}
              </ul>
            </li>
          </>
        )}
      </ul>

      <FolderNameDialog
        open={dialog?.kind === "create"}
        title="New Category"
        submitLabel="Create Category"
        nameLabel="Category name"
        onClose={() => setDialog(null)}
        onSubmit={(name) => onCreate(null, name)}
      />
      <FolderNameDialog
        open={dialog?.kind === "rename"}
        title="Rename Folder"
        submitLabel="Rename"
        initialName={dialog?.kind === "rename" ? dialog.folder.name : ""}
        onClose={() => setDialog(null)}
        onSubmit={(name) => (dialog?.kind === "rename" ? onRename(dialog.folder, name) : Promise.resolve())}
      />
      <FolderNameDialog
        open={dialog?.kind === "renameLoose"}
        title={`Rename ${looseLabel}`}
        submitLabel="Rename"
        initialName={looseLabel}
        onClose={() => setDialog(null)}
        onSubmit={(name) => (dialog?.kind === "renameLoose" && onRenameUncategorized ? onRenameUncategorized(name) : Promise.resolve())}
      />
      <ConfirmDialog
        open={dialog?.kind === "trashLoose"}
        title={`Move All ${uncategorizedCount === 1 ? "1 icon" : `${uncategorizedCount} Icons`} in “${looseLabel}” to the Trash?`}
        message="Icons inside folders won't be affected. You can restore moved icons from Trash anytime."
        confirmLabel="Move to Trash"
        destructive
        onClose={() => setDialog(null)}
        onConfirm={() => (onTrashUncategorized ? onTrashUncategorized() : undefined)}
      />
      <ConfirmDialog
        open={dialog?.kind === "delete"}
        title={`Delete Folder “${dialog?.kind === "delete" ? dialog.folder.name : ""}”?`}
        message="All icons in this category and its subcategories will be moved to Trash. Are you sure you want to delete this category? "
        confirmLabel="Delete Folder"
        destructive
        onClose={() => setDialog(null)}
        onConfirm={() => (dialog?.kind === "delete" ? onDelete(dialog.folder) : undefined)}
      />
    </nav>
  );
}
