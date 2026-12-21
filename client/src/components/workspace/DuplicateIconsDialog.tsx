// Shown before an upload or paste when some names are already in the library: lists those icons next to the new files and asks the user to confirm the chosen "If an icon with that name exists" action. It only asks; the upload itself is unchanged.
import { AlertTriangle, ArrowRight, FileUp } from "lucide-react";
import type { DuplicateStrategy, ExistingIcons } from "../../api/types";
import { formatRelative, pluralize } from "../../lib/format";
import { Button } from "../ui/Button";
import Dialog from "../ui/Dialog";
import SvgPreview from "../ui/SvgPreview";

type DuplicateIconsDialogProps = {
  open: boolean;
  existing: ExistingIcons | null;
  strategy: DuplicateStrategy;
  // How many icons the upload holds in all, so "Skip" can say how many are still added. Null when it is not known (a ZIP or font).
  uploadCount?: number | null;
  onConfirm: () => void;
  onClose: () => void;
};

const ACTIONS: Record<DuplicateStrategy, { name: string; confirm: string; explain: (count: number) => string }> = {
  rename: {
    name: "Keep Both",
    confirm: "Yes, Keep Both",
    explain: (count) => `The new ${count === 1 ? "icon is" : "icons are"} added with a number after the name (for example “home-1”). Nothing in the library changes.`,
  },
  replace: {
    name: "Replace It",
    confirm: "Yes, Replace",
    explain: (count) => `The new ${count === 1 ? "icon replaces the one" : "icons replace the ones"} below. The old artwork is kept as a version, so it can be restored.`,
  },
  skip: {
    name: "Skip",
    confirm: "Yes, Skip Them",
    explain: (count) => `${count === 1 ? "This icon is" : "These icons are"} not uploaded; the library keeps ${count === 1 ? "its own" : "its own ones"}.`,
  },
};

export default function DuplicateIconsDialog({ open, existing, strategy, uploadCount = null, onConfirm, onClose }: DuplicateIconsDialogProps) {
  const total = existing?.total ?? 0;
  const action = ACTIONS[strategy];
  const others = uploadCount === null ? null : Math.max(uploadCount - total, 0);
  const hidden = total - (existing?.matches.length ?? 0);

  return (
    <Dialog
      open={open && existing !== null}
      onClose={onClose}
      title="Confirm Duplicate Icons"
      size="md"
      dismissOnBackdrop={false}
      autoFocusField={false}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            No
          </Button>
          <Button variant="primary" onClick={onConfirm} autoFocus>
            {action.confirm}
          </Button>
        </>
      }
    >
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400">
          <AlertTriangle className="h-5 w-5" />
        </span>
        <div className="min-w-0 space-y-2 text-sm">
          <p className="font-medium text-foreground">
            This library already has {total === 1 ? "an icon" : pluralize(total, "icon")} with the same name{total === 1 ? "" : "s"}.
          </p>
          <p className="text-muted-foreground">
            You chose <span className="font-semibold text-foreground">{action.name}</span>. {action.explain(total)}
            {strategy === "skip" && others !== null && others > 0 ? ` The other ${pluralize(others, "icon")} ${others === 1 ? "is" : "are"} still added.` : ""}
          </p>
        </div>
      </div>

      <div className="mt-4">
        <div aria-hidden="true" className="grid grid-cols-[minmax(0,1fr)_1rem_minmax(0,1fr)] gap-3 px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          <span>In the library</span>
          <span />
          <span>Uploading</span>
        </div>
        <ul aria-label="Icons that already exist" className="max-h-72 divide-y divide-border overflow-y-auto rounded-xl border border-border">
          {existing?.matches.map(({ name, icon }) => (
            <li key={icon.id} className="grid grid-cols-[minmax(0,1fr)_1rem_minmax(0,1fr)] items-center gap-3 px-3 py-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-muted">
                  <SvgPreview svg={icon.svg} size={22} canBeColorized={icon.canBeColorized} />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-foreground" title={icon.name}>
                    {icon.name}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">Updated {formatRelative(icon.updatedAt)}</span>
                </span>
              </div>
              <ArrowRight aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
              <div className="flex min-w-0 items-center gap-2.5">
                <span aria-hidden="true" className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-dashed border-input text-muted-foreground">
                  <FileUp className="h-4 w-4" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-foreground" title={name}>
                    {name}
                  </span>
                  <span className="block text-xs text-muted-foreground">New file</span>
                </span>
              </div>
            </li>
          ))}
        </ul>
        {hidden > 0 && <p className="mt-2 text-xs text-muted-foreground">And {pluralize(hidden, "more icon")}.</p>}
      </div>
      <p className="mt-4 text-sm font-medium text-foreground">Do you still want to continue?</p>
    </Dialog>
  );
}
