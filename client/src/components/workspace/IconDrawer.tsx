// The panel that opens when an icon is clicked. Preview at the icon's folder-specific size and colour on the background chosen in the toolbar; quick actions (copy as SVG, React or Vue, download, optimize); and the editable details (name, folder, tags, codepoint). People who cannot edit the project see everything read-only.
import { ChevronDown, Copy, Download, Repeat2, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { deleteIcon, downloadIcon, getIcon, restoreIcon, updateIcon } from "../../api/icons";
import type { FolderWithCount, IconDetail, ProjectPurpose } from "../../api/types";
import { useToast } from "../../context/ToastContext";
import { useIconAppearance } from "../../hooks/useIconAppearance";
import { useResource } from "../../hooks/useResource";
import { usePersistentChoice } from "../../hooks/usePersistentChoice";
import { cn } from "../../lib/cn";
import { copyText } from "../../lib/clipboard";
import { codepointProblem } from "../../lib/codepoint";
import { formatBytes, formatDate, formatRelative } from "../../lib/format";
import { iconWarnings } from "../../lib/iconInfo";
import { SURFACES, surfaceClass, surfaceStyle } from "../../lib/previewSurface";
import { readFileText } from "../../lib/readFile";
import { toReactComponent, toVueComponent } from "../../lib/svgSnippets";
import { parseTags } from "../../lib/upload";
import { triggerBrowserDownload } from "../../utils/zipBundle";
import { Button } from "../ui/Button";
import Dialog from "../ui/Dialog";
import { TextField } from "../ui/Fields";
import SvgPreview from "../ui/SvgPreview";
import FolderDropdownSelect from "./FolderDropdownSelect";

type ToastMessage = {
  id: string;
  message: string;
  type: "success" | "error" | "warning";
};


type IconDrawerProps = {
  projectId?: string;
  // The icon to show, or null when the drawer is closed.
  iconId: string | null;
  canEdit: boolean;
  folders: FolderWithCount[];
  // Used to show the icon's id as it will appear in a sprite or font, for example "feather-arrow-left".
  idPrefix: string;
  purpose?: ProjectPurpose;
  onClose: () => void;
  // Something changed (edit, optimize, restore, trash): refresh the lists behind the drawer.
  onChanged: () => void;
};

export default function IconDrawer({ iconId, onClose, ...rest }: IconDrawerProps) {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  let toastCounter = useRef(0);

  const showDrawerToast = (message: string, type: "success" | "error" | "warning" = "success") => {
    const id = `drawer-toast-${++toastCounter.current}`;
    setToasts((current) => [...current, { id, message, type }]);
    const timer = setTimeout(() => {
      setToasts((current) => current.filter((t) => t.id !== id));
      timers.current.delete(id);
    }, 3000);
    timers.current.set(id, timer);
  };

  const dismissDrawerToast = (id: string) => {
    setToasts((current) => current.filter((t) => t.id !== id));
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
  };

  const [footer, setFooter] = useState<ReactNode>(null);

  return (
    <Dialog open={iconId !== null} onClose={onClose} title="Icon Details" placement="drawer" size="sm" footer={footer}>
      {iconId && <DrawerBody key={iconId} iconId={iconId} onClose={onClose} showDrawerToast={showDrawerToast} setFooter={setFooter} {...rest} />}
      <DrawerToastViewport toasts={toasts} onDismiss={dismissDrawerToast} />
    </Dialog>
  );
}

function DrawerBody({ iconId, onClose, showDrawerToast, setFooter, ...rest }: Omit<IconDrawerProps, "iconId"> & { iconId: string; showDrawerToast: (message: string, type: "success" | "error" | "warning") => void; setFooter: (footer: ReactNode) => void }) {
  const icon = useResource(`icon:${iconId}`, () => getIcon(iconId));

  if (icon.error && !icon.data) {
    return (
      <div role="alert" className="space-y-3">
        <p className="text-sm font-medium text-destructive">{icon.error.message}</p>
        <Button onClick={icon.reload}>Try Again</Button>
      </div>
    );
  }
  if (!icon.data) {
    return <IconDrawerSkeleton canEdit={rest.canEdit} purpose={rest.purpose ?? "font"} />;
  }
  // Keyed so the forms start fresh from the saved values after every reload.
  return <IconPanel key={`${icon.data.id}:${icon.data.updatedAt}`} icon={icon.data} reload={icon.reload} onClose={onClose} showDrawerToast={showDrawerToast} setFooter={setFooter} {...rest} />;
}

// The placeholders shown while the icon is being fetched. They copy the shape of the real panel - title, id, preview, facts, actions and the fields - so the drawer does not jump when the icon arrives. Every block keeps the size of the thing it stands in for.
function IconDrawerSkeleton({ canEdit, purpose }: { canEdit: boolean; purpose: ProjectPurpose }) {
  return (
    <div role="status" aria-busy="true" aria-label="Loading Icon" className="space-y-5">
      <div>
        <div className="skeleton-shimmer h-7 w-44 rounded-md" />
        <div className="skeleton-shimmer mt-0.5 h-4 w-52 rounded" />
      </div>

      <div className="grid grid-cols-[270px_1fr] gap-6">
        <div className="flex min-h-44 items-center justify-center rounded-xl border border-border p-6">
          <div className="skeleton-shimmer h-10 w-10 rounded-lg" />
        </div>

        <div className="grid grid-cols-[repeat(4, auto)] gap-y-2 text-sm">
          {[0, 1, 2, 3].map((index) => (
            <div key={index}>
              <div className="skeleton-shimmer h-5 w-16 rounded" />
              <div className="skeleton-shimmer mt-1 h-3 w-20 rounded" />
            </div>
          ))}
        </div>
      </div>


      <div className="flex flex-wrap items-center gap-2">
        <div className="skeleton-shimmer h-9 w-24 rounded-lg" />
        <div className="skeleton-shimmer h-9 w-32 rounded-lg" />
        {canEdit && <div className="skeleton-shimmer h-9 w-28 rounded-lg" />}
      </div>

      <div className="space-y-4">
        <SkeletonField width="w-full" />
        <SkeletonField width="w-full" />
        <SkeletonField width="w-full" hint />
        {purpose === "font" && <SkeletonField width="w-full" hint />}
        {canEdit && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
            <div className="skeleton-shimmer h-4 w-28 rounded" />
            <div className="flex gap-2">
              <div className="skeleton-shimmer h-9 w-20 rounded-lg" />
              <div className="skeleton-shimmer h-9 w-32 rounded-lg" />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// A label and a field, with the label and the hint as bars in place of the words.
function SkeletonField({ width, hint }: { width: string; hint?: boolean }) {
  return (
    <div>
      <div className="skeleton-shimmer mb-1.5 h-4 w-24 rounded" aria-hidden="true" />
      <div className={cn("skeleton-shimmer h-9 rounded-lg", width)} />
      {hint && <div className="skeleton-shimmer mt-1 h-3 w-48 rounded" />}
    </div>
  );
}

type PanelProps = Omit<IconDrawerProps, "iconId"> & { icon: IconDetail; reload: () => void; showDrawerToast: (message: string, type: "success" | "error" | "warning") => void; setFooter: (footer: ReactNode) => void };

function IconPanel({ projectId, icon, reload, canEdit, folders, idPrefix, purpose = "font", onClose, onChanged, showDrawerToast, setFooter }: PanelProps) {
  const { showToast } = useToast();
  const [surface] = usePersistentChoice(projectId ?? "unknown", "iconSurface", SURFACES, "theme");
  const [appearance] = useIconAppearance(projectId ?? "unknown", icon.folderId);
  const size = appearance.size;
  const [busy, setBusy] = useState<string | null>(null);
  const replacementInput = useRef<HTMLInputElement | null>(null);
  const [pendingSvg, setPendingSvg] = useState<string | null>(null);
  const warnings = iconWarnings(icon);

  async function copy(label: string, make: () => string) {
    try {
      const ok = await copyText(make());
      const message = ok ? `Copied ${label}.` : "Could not copy to the clipboard.";
      const type = ok ? "success" : "error";
      showDrawerToast(message, type);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not copy.";
      showDrawerToast(message, "error");
    }
  }

  async function act<T>(name: string, run: () => Promise<T>, then: (result: T) => void) {
    setBusy(name);
    try {
      then(await run());
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Something went wrong.", "error");
    } finally {
      setBusy(null);
    }
  }

  // const optimize = () =>
  //   act("optimize", () => optimizeIcon(icon.id), (result) => {
  //     showToast(result.changed ? `Optimized: ${formatBytes(result.before)} to ${formatBytes(result.after)} (${result.savingsPercent}% smaller). The old version is kept.` : "Already as small as it can be.", "success");
  //     if (result.changed) {
  //       reload();
  //       onChanged();
  //     }
  //   });

  const download = () =>
    act("download", () => downloadIcon(icon.id), ({ blob, filename }) => triggerBrowserDownload(blob, filename));

  async function replaceFromFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    if (!/\.svg$/i.test(file.name)) {
      showToast("Choose an SVG file ending in .svg.", "error");
      return;
    }

    setBusy("replace");
    try {
      const rawSvg = await readFileText(file);
      if (!rawSvg.trim()) throw new Error("The SVG file is empty.");
      if (rawSvg === icon.svg) {
        setPendingSvg(null);
        showToast("The selected SVG is already the current design.", "warning");
      } else {
        setPendingSvg(rawSvg);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not read the replacement SVG.", "error");
    } finally {
      setBusy(null);
    }
  }

  const trash = () =>
    act("trash", () => deleteIcon(icon.id), () => {
      onChanged();
      onClose();
      showToast(`Moved “${icon.name}” to the trash.`, "success", [
        {
          label: "Undo",
          type: "primary",
          onClick: () => {
            restoreIcon(icon.id).then(onChanged, (err: unknown) => showToast(err instanceof Error ? err.message : "Could not restore the icon.", "error"));
          },
        },
      ]);
    });

  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-xl font-semibold">{icon.name}</h3>
        <p className="mt-0.5 font-mono text-xs text-muted-foreground">{`${idPrefix}-${icon.slug}`}</p>
      </div>
      
      <div className="grid grid-cols-[270px_1fr] gap-6">
        <section aria-label="Preview" className="relative">
          <div className={cn("flex min-h-44 items-center justify-center rounded-xl border border-border p-6", surfaceClass(surface))} style={surfaceStyle(surface)}>
            <SvgPreview svg={pendingSvg ?? icon.svg} size={size} color={appearance.color} label={`${icon.name} at ${size} Pixels`} canBeColorized={icon.canBeColorized} />
          </div>
          {canEdit && (
            <>
              <input ref={replacementInput} type="file" accept=".svg,image/svg+xml" aria-label="Replace icon SVG" tabIndex={-1} className="sr-only" onChange={replaceFromFile} />
              <Button
                size="sm"
                variant="secondary"
                icon={<Repeat2 aria-hidden="true" className="h-4 w-4" />}
                loading={busy === "replace"}
                disabled={busy !== null}
                className="absolute right-3 top-3  gap-1 px-2 text-xs"
                onClick={() => replacementInput.current?.click()}
              >
              </Button>
            </>
          )}
        </section>

      <dl aria-label="Icon facts" className="grid grid-rows-[repeat(4,auto)] gap-y-2 text-sm">
        <Fact label="Canvas" value={`${icon.width} × ${icon.height}`} />
        <Fact label="Size" value={formatBytes(icon.byteSize)} />
        <Fact label="Added on" value={formatDate(icon.createdAt)} />
        <Fact label="Last updated" value={formatRelative(icon.updatedAt)} />
      </dl>
      </div>
      

      <section aria-label="Actions" className="flex flex-wrap items-center gap-2">
        <CopySplitButton
          onCopySvg={() => copy("the SVG", () => icon.svg)}
          onCopyReact={() => copy("the React component", () => toReactComponent(icon.svg, icon.name))}
          onCopyVue={() => copy("the Vue component", () => toVueComponent(icon.svg))}
        />
        <Button variant="secondary" icon={<Download aria-hidden="true" className="h-4 w-4" />} loading={busy === "download"} disabled={busy !== null} onClick={download}>
          Download
        </Button>
        {/* {canEdit && (
          <Button variant="secondary" icon={<Sparkles aria-hidden="true" className="h-4 w-4" />} loading={busy === "optimize"} disabled={busy !== null} onClick={optimize}>
            Optimize
          </Button>
        )} */}
      </section>

      {warnings.length > 0 && (
        <p role="note" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
          <strong>{warnings.join(", ")}:</strong> this icon will not convert cleanly to an icon font until it is turned into filled outlines.
        </p>
      )}

      <DetailsTab icon={icon} canEdit={canEdit} folders={folders} purpose={purpose} pendingSvg={pendingSvg} onSaved={() => { setPendingSvg(null); reload(); onChanged(); }} onTrash={trash} busyAction={busy !== null} onClose={onClose} setFooter={setFooter} />
    </div>
  );
}

function DetailsTab({ icon, canEdit, folders, purpose, pendingSvg, onSaved, onTrash, busyAction, onClose, setFooter }: { icon: IconDetail; canEdit: boolean; folders: FolderWithCount[]; purpose: ProjectPurpose; pendingSvg: string | null; onSaved: () => void; onTrash: () => void; busyAction: boolean; onClose: () => void; setFooter: (footer: ReactNode) => void }) {
  const { showToast } = useToast();
  const [name, setName] = useState(icon.name);
  const [folderId, setFolderId] = useState(icon.folderId ?? "");
  const [tagText, setTagText] = useState(icon.tags.join(", "));
  const [codepoint, setCodepoint] = useState(icon.codepoint ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const problem = purpose === "font" ? codepointProblem(codepoint) : null;

  // function reset() {
  //   setName(icon.name);
  //   setFolderId(icon.folderId ?? "");
  //   setTagText(icon.tags.join(", "));
  //   setCodepoint(icon.codepoint ?? "");
  //   setError(null);
  // }

  const patch = {
    ...(name.trim() !== icon.name ? { name: name.trim() } : {}),
    ...((folderId || null) !== icon.folderId ? { folderId: folderId || null } : {}),
    ...(parseTags(tagText).join(",") !== icon.tags.join(",") ? { tags: parseTags(tagText) } : {}),
    ...(purpose === "font" && (codepoint.trim().toUpperCase() || null) !== icon.codepoint ? { codepoint: codepoint.trim().toUpperCase() || null } : {}),
    ...(pendingSvg !== null && pendingSvg !== icon.svg ? { rawSvg: pendingSvg } : {}),
  };
  const changed = Object.keys(patch).length > 0;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      setError("Enter a name.");
      return;
    }
    if (problem || !changed) return;
    setBusy(true);
    setError(null);
    try {
      await updateIcon(icon.id, patch);
      showToast("Saved.", "success");
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  const submitRef = useRef(submit);
  const trashRef = useRef(onTrash);
  const closeRef = useRef(onClose);
  useEffect(() => {
    submitRef.current = submit;
    trashRef.current = onTrash;
    closeRef.current = onClose;
  });

  // Update footer whenever canEdit or relevant state changes
  useEffect(() => {
    if (!canEdit) {
      setFooter(null);
      return;
    }

    setFooter(
      <div className="justify-between flex flex-wrap items-center gap-2 w-full">
        <button type="button" disabled={busyAction} onClick={() => trashRef.current()} className="inline-flex items-center gap-1.5 text-sm font-medium text-destructive transition-colors hover:opacity-80 disabled:pointer-events-none disabled:opacity-50">
          <Trash2 aria-hidden="true" className="h-4 w-4" />
          Move to Trash
        </button>
        <div className="flex gap-2">
          <Button type="button" variant="secondary" onClick={() => closeRef.current()}>
            Cancel
          </Button>
          <Button type="button" variant="primary" loading={busy} disabled={!changed || problem !== null} onClick={(event) => submitRef.current(event)}>
            Save Changes
          </Button>
        </div>
      </div>
    );
  }, [canEdit, changed, problem, busy, busyAction, setFooter]);

  return (
    <div className="space-y-4">
      <div className="space-y-4">
        <TextField label="Name" value={name} maxLength={100} autoComplete="off" disabled={!canEdit} onChange={(event) => setName(event.target.value)} hint="Changing the name also changes the icon's id." />
        <FolderDropdownSelect label="Folder" value={folderId} folders={folders} onChange={setFolderId} disabled={!canEdit} />
        <TextField label="Tags" value={tagText} autoComplete="off" disabled={!canEdit} hint="Separated by commas." onChange={(event) => setTagText(event.target.value)} />
        {purpose === "font" && <TextField label="Font Codepoint" value={codepoint} autoComplete="off" spellCheck={false} maxLength={4} disabled={!canEdit} className="font-mono" hint="Optional: 4 hex digits from E000 to F8FF, for example E001. Kept the same every time a font is built." error={problem ?? undefined} onChange={(event) => setCodepoint(event.target.value)} />}
        {error && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

// One Canvas / Size / Added / Updated fact in the stats row.
function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-foreground">{value}</span>
      <span className="text-xs text-muted-foreground">{label}</span>
    </div>
  );
}

// A split button: the main part copies the SVG; the chevron opens a small menu to copy the React or Vue component instead.
function CopySplitButton({ onCopySvg, onCopyReact, onCopyVue }: { onCopySvg: () => void; onCopyReact: () => void; onCopyVue: () => void }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  function choose(run: () => void) {
    setOpen(false);
    run();
  }

  return (
    <div ref={rootRef} className="relative inline-flex">
      <Button variant="primary" className="rounded-r-none" icon={<Copy aria-hidden="true" className="h-4 w-4" />} onClick={onCopySvg}>
        Copy
      </Button>
      <Button
        variant="primary"
        aria-label="More copy options"
        aria-haspopup="menu"
        aria-expanded={open}
        className="-ml-px rounded-l-none border-l border-white/80 px-2"
        onClick={() => setOpen((value) => !value)}
      >
        <ChevronDown aria-hidden="true" className="h-4 w-4" />
      </Button>
      {open && (
        <div role="menu" aria-label="Copy as" className="absolute left-0 top-full z-30 mt-1 min-w-40 rounded-xl border border-border bg-popover p-1 text-popover-foreground shadow-lg">
          <button type="button" role="menuitem" className="flex w-full items-center rounded-lg px-2.5 py-2 text-left text-sm transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none" onClick={() => choose(onCopySvg)}>
            Copy SVG
          </button>
          <button type="button" role="menuitem" className="flex w-full items-center rounded-lg px-2.5 py-2 text-left text-sm transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none" onClick={() => choose(onCopyReact)}>
            Copy React
          </button>
          <button type="button" role="menuitem" className="flex w-full items-center rounded-lg px-2.5 py-2 text-left text-sm transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none" onClick={() => choose(onCopyVue)}>
            Copy Vue
          </button>
        </div>
      )}
    </div>
  );
}

// Toast viewport that renders inside the dialog to appear above it
function DrawerToastViewport({ toasts }: { toasts: ToastMessage[]; onDismiss: (id: string) => void }) {
  if (toasts.length === 0) return null;

  const typeConfig: Record<ToastMessage["type"], { bg: string; iconPath: string }> = {
    success: { bg: "bg-emerald-500", iconPath: "M5 13l4 4L19 7" },
    error: { bg: "bg-rose-500", iconPath: "M6 18L18 6M6 6l12 12" },
    warning: { bg: "bg-amber-500", iconPath: "M12 9v2m0 4h.01M12 3l9.5 16.5H2.5L12 3z" },
  };

  return (
    <div className="fixed top-5 right-5 flex flex-col gap-3 pointer-events-none">
      {toasts.map((toast) => {
        const cfg = typeConfig[toast.type];
        return (
          <div
            key={toast.id}
            role={toast.type === "success" ? "status" : "alert"}
            aria-live="polite"
            className={`${cfg.bg} text-white px-5 py-3.5 rounded-xl shadow-lg flex items-center min-w-65 max-w-md pointer-events-auto animate-slide-in`}
          >
            <svg
              className="w-5 h-5 shrink-0 mr-3"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2.5}
            >
              <path strokeLinecap="round" strokeLinejoin="round" d={cfg.iconPath} />
            </svg>
            <span className="text-sm font-medium leading-snug flex-1 min-w-0" title={toast.message}>
              {toast.message}
            </span>
          </div>
        );
      })}
    </div>
  );
}
