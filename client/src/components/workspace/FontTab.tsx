// The Font section: font-only codepoint edits last for the current visit. Opening it resets the table to uploaded codepoints, then builds the preview and downloads from that mapping.
import { CheckSquare, Copy, Download, Search } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { buildFont, downloadFont } from "../../api/fonts";
import type { BuildFontInput, FontBuildResult, FontCodepoint, FontFormat } from "../../api/types";
import { useToast } from "../../context/ToastContext";
import { useLocation } from "react-router-dom";
import { useWorkspace } from "../../context/workspaceContext";
import { useResource } from "../../hooks/useResource";
import { copyText } from "../../lib/clipboard";
import { codepointSearchTerm } from "../../lib/codepoint";
import { clearCachedBuild, peekCachedBuild } from "../../lib/fontBuildCache";
import { embeddedFontCss } from "../../lib/fontCss";
import { fontAutoBuild } from "../../lib/fontAutoBuild";
import { defaultFontOptions } from "../../lib/fontDefaults";
import { MAX_FONT_ICONS } from "../../lib/fontLimits";
import { loadPreviewFont, nextPreviewFamily, unloadPreviewFont } from "../../lib/fontPreview";
import { buildFolderTree, flattenFolderTree, totalIconCount } from "../../lib/folderTree";
import { loadAllIcons, readBuildSelection } from "../../lib/loadAllIcons";
import { formatBytes, pluralize } from "../../lib/format";
import { triggerBrowserDownload } from "../../utils/zipBundle";
import { Button } from "../ui/Button";
import { TextField } from "../ui/Fields";
import CodepointTable from "./CodepointTable";
import FontHistory from "./FontHistory";
import FolderDropdownSelect from "./FolderDropdownSelect";
import IconChecklistDialog from "./IconChecklistDialog";
import SaveBuildVersionDialog from "./SaveBuildVersionDialog";

const FORMATS: { value: FontFormat; label: string; hint: string }[] = [
  { value: "woff2", label: "WOFF2", hint: "smallest, all modern browsers" },
  { value: "woff", label: "WOFF", hint: "older browsers" },
  { value: "ttf", label: "TTF", hint: "desktop and apps" },
  { value: "eot", label: "EOT", hint: "very old Internet Explorer" },
  { value: "svg", label: "SVG", hint: "legacy SVG font" },
];

// The small uppercase heading of one column.
const columnHeading = "text-xs font-semibold uppercase tracking-wide text-muted-foreground";

export default function FontTab() {
  const { project, folderList, selectedFolder, actionsSlot, selection } = useWorkspace();
  const { showToast } = useToast();
  const canEdit = project.access.canEdit;
  const folderOptions = flattenFolderTree(buildFolderTree(folderList.folders));

  // The selection is shared with the Icons screen: whatever the user ticked there is the starting "Chosen" set on this page. The router state handed over by "Build font" still wins when present, so the navigation never silently changes the selection.
  const handed = readBuildSelection(useLocation().state);
  const handedIds = handed?.iconIds ?? null;
  const [chosen, setChosen] = useState<string[] | null>(handedIds ?? (selection.size > 0 ? selection.ids : null));
  const [choosing, setChoosing] = useState(false);
  const [scopeKind, setScopeKind] = useState<"all" | "folder" | "selected">(
    handedIds || selection.size > 0 ? "selected" : selectedFolder !== "all" ? "folder" : "all",
  );
  const [folderChoice, setFolderChoice] = useState(selectedFolder !== "all" ? selectedFolder : "");
  // The scope the server is asked for: "all", "selected" or a folder id.
  const scope = scopeKind === "folder" ? folderChoice : scopeKind;
  // The same starting settings the Icons screen uses when it builds a font straight from a selection.
  const [defaults] = useState(() => defaultFontOptions(project));
  const availableIcons = useResource(`font-codepoints:${project.id}`, () => loadAllIcons(project.id));
  const [fontName, setFontName] = useState(defaults.fontName);
  const [prefix, setPrefix] = useState(defaults.prefix);
  const [baseClass, setBaseClass] = useState(defaults.baseClass);
  // Bumped when a package was downloaded, so the build history reloads.
  const [historyVersion, setHistoryVersion] = useState(0);
  const [startCodepoint, setStartCodepoint] = useState(defaults.startCodepoint);
  const startCodepointRef = useRef(startCodepoint);
  const [reassignCodepoints, setReassignCodepoints] = useState(false);
  const [formats, setFormats] = useState<FontFormat[]>(defaults.formats);
  const [fontHeight] = useState(String(defaults.fontHeight));
  const [descent] = useState(String(defaults.descent));
  const [normalize] = useState(defaults.normalize);
  const [building, setBuilding] = useState(false);
  const [fontCodepointOverrides, setFontCodepointOverrides] = useState<Record<string, string>>({});
  const [downloading, setDownloading] = useState(false);
  const [saveVersionPromptOpen, setSaveVersionPromptOpen] = useState(false);
  const [downloadAction, setDownloadAction] = useState<"download" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A font that was just built on the Icons screen ("Build font" on the bulk bar) is shown at once, without building it again.
  const [result, setResult] = useState<{ build: FontBuildResult; family: string; loaded: boolean } | null>(() => (handed?.built ? peekCachedBuild(project.id) : null));
  const adopted = handed?.built === true;
  const handoffToastShown = useRef(false);
  useEffect(() => {
    // The page owns the build and its preview font now.
    if (adopted) clearCachedBuild();
    if (adopted && result && !handoffToastShown.current) {
      handoffToastShown.current = true;
      showToast("Font generated successfully.", "success");
    }
  }, [adopted, result, showToast]);
  const [filter, setFilter] = useState("");

  useEffect(() => {
    if (!chosen || !availableIcons.data) return;
    const selectedCodepoints = availableIcons.data
      .filter((icon) => chosen.includes(icon.id) && icon.codepoint)
      .map((icon) => Number.parseInt(icon.codepoint as string, 16))
      .filter((codepoint) => Number.isInteger(codepoint))
      .sort((a, b) => a - b);
    if (selectedCodepoints.length === 0) return;
    const next = selectedCodepoints[0].toString(16).toUpperCase().padStart(4, "0");
    startCodepointRef.current = next;
    setStartCodepoint(next);
    setReassignCodepoints(false);
  }, [chosen, availableIcons.data]);

  // Make sure the preview font of the shown build is registered (a build handed over from the Icons screen registered it there), and take it out again when the build is replaced or the section closes.
  const family = result?.family;
  const previewBase64 = result?.build.preview.base64;
  useEffect(() => {
    if (!family || !previewBase64) return undefined;
    void loadPreviewFont(family, previewBase64);
    return () => unloadPreviewFont(family);
  }, [family, previewBase64]);

  function options(override?: string[], codepointOverrides = fontCodepointOverrides): BuildFontInput | string {
    const picked = override ?? chosen;
    const effectiveScope = override ? "selected" : scopeKind === "folder" && !folderChoice ? "folder-empty" : scope;
    const height = Number(fontHeight);
    const down = Number(descent);
    if (!fontName.trim()) return "Enter a font name.";
    if (formats.length === 0) return "Choose at least one format.";
    if (!/^([a-zA-Z][a-zA-Z0-9_-]*)?$/.test(baseClass.trim())) return "The base class must start with a letter and use only letters, digits, - or _.";
    if (effectiveScope === "folder-empty") return "Choose a folder.";
    if (!/^[0-9a-fA-F]{4}$/.test(startCodepoint.trim())) return "The first character must be 4 hex digits, for example E001.";
    if (!Number.isInteger(height) || height < 300 || height > 2048) return "Font height must be a whole number from 300 to 2048.";
    if (!Number.isInteger(down) || down < -1000 || down > 1000) return "Descent must be a whole number from -1000 to 1000.";
    if (effectiveScope === "selected" && (!picked || picked.length === 0)) return "Choose at least one icon.";
    if (effectiveScope === "selected" && picked && picked.length > MAX_FONT_ICONS) return `A font can hold ${MAX_FONT_ICONS} icons at most. Choose fewer.`;
    return {
      scope: effectiveScope === "all" ? "all" : effectiveScope === "selected" ? "selected" : "folder",
      ...(effectiveScope === "all" ? {} : effectiveScope === "selected" ? { iconIds: picked as string[] } : { folderId: effectiveScope }),
      formats,
      fontName: fontName.trim(),
      prefix: prefix.trim(),
      baseClass: baseClass.trim(),
      startCodepoint: startCodepoint.trim().toUpperCase(),
      ...(reassignCodepoints ? { reassignCodepoints: true } : {}),
      ...(Object.keys(codepointOverrides).length > 0 ? { codepointOverrides: Object.entries(codepointOverrides).map(([iconId, codepoint]) => ({ iconId, codepoint })) } : {}),
      fontHeight: height,
      descent: down,
      normalize,
    };
  }

  // Which settings the shown build was made with, and a counter so only the newest build's answer is used.
  const builtSignature = useRef<string | null>(null);
  const [displayedBuildSignature, setDisplayedBuildSignature] = useState<string | null>(null);
  const buildCount = useRef(0);
  // The Icons tab's selection drives this page's "Selected icons" scope. The first successful build made from that selection consumes it: the Icons screen empties its bulk bar and checkboxes so the user does not have to clear manually. Later option tweaks rebuild the same chosen set without touching the selection again; entering the page with a fresh selection arms it again.
  const selectionConsumed = useRef(false);

  async function runBuild(override?: string[], codepointOverrides = fontCodepointOverrides) {
    const input = options(override, codepointOverrides);
    if (typeof input === "string") return setError(input);
    const builtFromSelection = typeof input !== "string" && input.scope === "selected";
    const mine = ++buildCount.current;
    setBuilding(true);
    setError(null);
    try {
      const built = await buildFont(project.id, input);
      if (mine !== buildCount.current) return;
      const family = nextPreviewFamily();
      const loaded = await loadPreviewFont(family, built.preview.base64);
      if (mine !== buildCount.current) return;
      const completedInput = { ...input };
      if (canEdit && input.reassignCodepoints) delete completedInput.reassignCodepoints;
      builtSignature.current = JSON.stringify(completedInput);
      setDisplayedBuildSignature(builtSignature.current);
      setResult({ build: built, family, loaded });
      setFilter("");
      showToast("Font generated successfully.", "success");
      // The build that just succeeded is the one the Icons selection was used for: clear the selection once.
      if (builtFromSelection && !selectionConsumed.current) {
        selectionConsumed.current = true;
        selection.clear();
      }
      if (input.reassignCodepoints || built.codepoints.some((glyph) => glyph.isNew)) {
        const nextOverrides = { ...codepointOverrides, ...Object.fromEntries(built.codepoints.map((glyph) => [glyph.id, glyph.codepoint])) };
        setFontCodepointOverrides(nextOverrides);
        if (input.reassignCodepoints && startCodepointRef.current === input.startCodepoint) setReassignCodepoints(false);
      }
    } catch (err) {
      if (mine === buildCount.current) setError(err instanceof Error ? err.message : "Could not build the font.");
    } finally {
      if (mine === buildCount.current) setBuilding(false);
    }
  }

  function requestDownload() {
    if (canEdit && project.visibility === "private" && scopeKind === "selected") {
      setSaveVersionPromptOpen(true);
      return;
    }
    void download();
  }

  async function download(saveAsVersion?: boolean) {
    const input = options();
    if (typeof input === "string") return setError(input);
    setDownloading(true);
    setDownloadAction(saveAsVersion ? "save" : "download");
    try {
      const { blob, filename } = saveAsVersion === undefined ? await downloadFont(project.id, input) : await downloadFont(project.id, input, saveAsVersion);
      triggerBrowserDownload(blob, filename);
      // Non-selected editor downloads continue to be saved automatically.
      if (canEdit && (scopeKind !== "selected" || saveAsVersion === true)) setHistoryVersion((value) => value + 1);
      setSaveVersionPromptOpen(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not download the font.", "error");
    } finally {
      setDownloading(false);
      setDownloadAction(null);
    }
  }

  // Saves a font-only character mapping, then rebuilds with the same options so the preview, stylesheet and download all use it.
  async function saveCodepoint(glyph: FontCodepoint, codepoint: string | null) {
    const nextOverrides = { ...fontCodepointOverrides };
    if (codepoint) nextOverrides[glyph.id] = codepoint;
    else delete nextOverrides[glyph.id];
    setFontCodepointOverrides(nextOverrides);
    showToast(codepoint ? `${glyph.name} now uses U+${codepoint}. Rebuilding the font.` : `Cleared the character of ${glyph.name}. Rebuilding the font.`, "success");
    await runBuild(undefined, nextOverrides);
  }

  async function copy(text: string, what: string) {
    const ok = await copyText(text);
    showToast(ok ? `Copied ${what}.` : "Could not copy to the clipboard.", ok ? "success" : "error");
  }

  async function copyEmbeddedCss() {
    if (!built) return;
    try {
      await copy(embeddedFontCss(built.css, built.preview.base64), "the stylesheet");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not prepare the embedded stylesheet.", "error");
    }
  }

  const toggleFormat = (format: FontFormat) => setFormats((current) => (current.includes(format) ? current.filter((f) => f !== format) : [...current, format]));
  const built = result?.build;
  const filterText = filter.trim().toLowerCase();
  const codepointText = codepointSearchTerm(filter).toLowerCase();
  const shown = built ? built.codepoints.filter((glyph) => `${glyph.name} ${glyph.className} ${glyph.codepoint}`.toLowerCase().includes(filterText) || glyph.codepoint.toLowerCase().includes(codepointText)) : [];
  // How many icons the current choice covers, for the sentence in the Icons group.
  const folderNode = folderOptions.find((folder) => folder.id === folderChoice);
  const inScope = scopeKind === "selected" ? (chosen?.length ?? 0) : scopeKind === "all" ? project.iconCount : folderChoice === "root" ? folderList.uncategorizedCount : folderNode ? totalIconCount(folderNode) : 0;

  // The font builds by itself: when the page opens (unless a finished build was handed over) and a moment after any setting changes. Nothing happens while the settings are not valid yet or no icon is covered.
  const planned = options();
  const signature = typeof planned === "string" ? null : JSON.stringify(planned);
  useEffect(() => {
    // A build handed over from the Icons screen was made with these very settings.
    if (adopted && builtSignature.current === null && signature) {
      builtSignature.current = signature;
      setDisplayedBuildSignature(signature);
    }
  }, [adopted, signature]);
  const buildAutomatically = useEffectEvent(() => void runBuild());
  useEffect(() => {
    if (!fontAutoBuild.enabled || !signature || signature === builtSignature.current || inScope === 0) return undefined;
    const timer = window.setTimeout(buildAutomatically, fontAutoBuild.delayMs);
    return () => window.clearTimeout(timer);
  }, [signature, inScope]);
  // The three actions sit in the project bar (like Upload icons on the Icons screen); without a bar they show above the settings.
  const actions = (
    <div role="group" aria-label="Font Actions" className="flex flex-wrap items-center gap-2">
      <Button variant="primary" className="h-9" icon={<Download aria-hidden="true" className="h-4 w-4" />} onClick={requestDownload} loading={downloading} disabled={!result || building || signature !== displayedBuildSignature}>
        Download Font
      </Button>
      <Button className="h-9" icon={<Copy aria-hidden="true" className="h-4 w-4" />} onClick={copyEmbeddedCss} disabled={!built}>
        Copy CSS
      </Button>
    </div>
  );

  return (
    <div>
      {actionsSlot ? (
        createPortal(actions, actionsSlot)
      ) : (
        <div className="mb-4 flex justify-end">{actions}</div>
      )}
      <form onSubmit={(event) => event.preventDefault()} className="space-y-4">
        {error && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}{" "}
            <button
              type="button"
              className="underline"
              onClick={() => void runBuild()}
              disabled={building}
            >
              Try Again
            </button>
          </p>
        )}
        {!canEdit && (
          <p className="text-xs text-muted-foreground">
            You can build and download this font. The characters are not saved
            on the project because you cannot change it.
          </p>
        )}

        <div className="grid gap-4 rounded-2xl border border-border p-4 md:grid-cols-3 md:gap-6">
          <section aria-labelledby="font-scope" className="space-y-4">
            <fieldset>
              <legend id="font-scope" className={columnHeading}>
                1. Scope Selection
              </legend>
              <div className="mt-3 space-y-2 text-sm">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="radio"
                    name="font-scope"
                    checked={scopeKind === "all"}
                    onChange={() => setScopeKind("all")}
                    className="h-4 w-4 accent-primary"
                  />
                  {`Whole project (${pluralize(project.iconCount, "icon")})`}
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="radio"
                    name="font-scope"
                    checked={scopeKind === "folder"}
                    onChange={() => setScopeKind("folder")}
                    className="h-4 w-4 accent-primary"
                  />
                  Selected Folder
                </label>
                {scopeKind === "folder" && (
                  <FolderDropdownSelect id="font-scope-folder" rootLabel={project.uncategorizedName || "Uncategorized (Project Root)"} rootValue="root" showRootOption={folderList.uncategorizedCount > 0} showCounts value={folderChoice} folders={folderList.folders} onChange={setFolderChoice} />
                )}
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="radio"
                    name="font-scope"
                    checked={scopeKind === "selected"}
                    onChange={() => {
                      setScopeKind("selected");
                      // Nothing chosen yet: open the checklist to choose.
                      if (!chosen) setChoosing(true);
                    }}
                    className="h-4 w-4 accent-primary"
                  />
                  {`Selected icons (${chosen?.length ?? 0})`}
                </label>
              </div>
            </fieldset>

            <div className="rounded-xl border border-border bg-muted/40 p-3">
              <div className="flex items-center justify-between text-sm font-semibold">
                <span className="flex items-center gap-1.5">
                  <CheckSquare
                    aria-hidden="true"
                    className="h-4 w-4 text-primary"
                  />
                  Icon checklist
                </span>
                <span
                  className="text-primary"
                  aria-label={`${inScope} of ${project.iconCount} Icons Included`}
                >
                  {inScope} / {project.iconCount}
                </span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Only checked icons will be compiled into the font glyphs and
                CSS.
              </p>
              <Button
                className="mt-2 w-full"
                size="sm"
                onClick={() => setChoosing(true)}
              >
                Review / Edit Checklist
              </Button>
            </div>
          </section>

          <section aria-labelledby="font-css" className="space-y-3">
            <h2 id="font-css" className={columnHeading}>
              2. Font &amp; CSS Settings
            </h2>
            <TextField
              label="Font Name"
              value={fontName}
              maxLength={50}
              autoComplete="off"
              onChange={(event) => setFontName(event.target.value)}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField
                label="Class Prefix"
                value={prefix}
                maxLength={20}
                autoComplete="off"
                hint="Classes look like prefix-name."
                onChange={(event) => setPrefix(event.target.value)}
              />
              <TextField
                label="Base Class"
                value={baseClass}
                maxLength={30}
                autoComplete="off"
                hint='Optional. Then use class="base prefix-name".'
                onChange={(event) => setBaseClass(event.target.value)}
              />
            </div>
          </section>

          {/* <section aria-labelledby="font-metrics" className="space-y-3">
            <h2 id="font-metrics" className={columnHeading}>
              3. Font metrics &amp; normalization
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField label="Font height" value={fontHeight} inputMode="numeric" autoComplete="off" hint="EM, 300 to 2048; 1000 suits most icons." onChange={(event) => setFontHeight(event.target.value)} />
              <TextField label="Descent" value={descent} inputMode="numeric" autoComplete="off" hint="How far glyphs sit below the baseline." onChange={(event) => setDescent(event.target.value)} />
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" checked={normalize} onChange={(event) => setNormalize(event.target.checked)} className="h-4 w-4 accent-[hsl(var(--primary))]" />
              Normalize glyph bounds to height
            </label>
          </section> */}

          <section aria-labelledby="font-metrics" className="space-y-3">
            <h2 id="font-metrics" className={columnHeading}>
              3. Font Export Settings
            </h2>
            <TextField
              label="Unicode Starting Point"
              value={startCodepoint}
              maxLength={4}
              autoComplete="off"
              hint="Controls where icon unicode assignments begin. Recommended range: E000-F8FF."
              onChange={(event) => {
                startCodepointRef.current = event.target.value;
                setStartCodepoint(event.target.value);
                setReassignCodepoints(true);
              }}
            />
            <fieldset>
              <legend id="font-formats" className="text-sm font-semibold">
                Export Formats
              </legend>
              <p className="mt-1 text-xs text-muted-foreground">
                Choose the font file formats to include in the generated
                package.
              </p>

              <div className="mt-3 flex flex-wrap gap-2">
                {FORMATS.map((format) => (
                  <label
                    key={format.value}
                    className="cursor-pointer"
                    title={format.hint}
                  >
                    <input
                      type="checkbox"
                      checked={formats.includes(format.value)}
                      onChange={() => toggleFormat(format.value)}
                      className="peer sr-only"
                    />
                    <span className="inline-flex h-9 items-center rounded-full border border-input bg-background px-4 font-mono text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground peer-checked:border-primary peer-checked:bg-primary/10 peer-checked:text-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring">
                      {format.label}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          </section>
        </div>
      </form>

      {!built && inScope > 0 && (
        <div role="status" aria-busy="true" aria-label="Building the font" className="mt-6 space-y-4">
          <div className="flex items-center gap-2" aria-hidden="true">
            <div className="skeleton-shimmer h-4 w-24 rounded" />
            <div className="skeleton-shimmer h-4 w-20 rounded" />
          </div>

          <section aria-hidden="true" className="rounded-2xl border border-border p-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-2">
                <div className="skeleton-shimmer h-5 w-48 max-w-full rounded" />
                <div className="skeleton-shimmer h-4 w-72 max-w-full rounded" />
              </div>
              <div className="skeleton-shimmer h-9 w-64 max-w-full rounded-lg" />
            </div>
            <div className="mt-3 overflow-hidden rounded-xl border border-border">
              {Array.from({ length: 8 }, (_, index) => (
                <div key={index} className="grid h-12 grid-cols-[minmax(0,1fr)_minmax(7rem,0.25fr)_minmax(0,0.5fr)_auto] items-center gap-3 border-b border-border px-3 last:border-b-0">
                  <div className="skeleton-shimmer h-4 w-2/3 rounded" />
                  <div className="skeleton-shimmer h-4 w-16 rounded" />
                  <div className="skeleton-shimmer h-8 w-20 rounded-lg" />
                  <div className="skeleton-shimmer h-8 w-8 rounded-lg" />
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {built && (
        <section aria-label="Built Font" className="mt-6 space-y-4">
          <p role="status" className="text-sm">
            <span className="font-semibold">
              {pluralize(built.iconCount, "icon")}
            </span>
            <span className="text-muted-foreground">
              {" "}
              in {built.fontName}
              {Object.entries(built.sizes).length > 0
                ? `: ${Object.entries(built.sizes)
                    .map(
                      ([format, size]) =>
                        `${format.toUpperCase()} ${formatBytes(size)}`,
                    )
                    .join(", ")}`
                : ""}
            </span>
          </p>

          {built.warnings.length > 0 && (
            <details className="rounded-lg border border-amber-500/40 bg-muted px-3 py-2 text-sm">
              <summary className="cursor-pointer font-medium">
                {pluralize(built.warnings.length, "icon warning")}: Some Icons
                May Not Convert Cleanly
              </summary>
              <ul className="mt-2 space-y-1">
                {built.warnings.map((warning, index) => (
                  <li key={`${warning.icon}-${index}`}>
                    <span className="font-medium">{warning.icon}:</span>{" "}
                    {warning.message}
                  </li>
                ))}
              </ul>
            </details>
          )}

          {!result?.loaded && (
            <p
              role="note"
              className="rounded-lg border border-border bg-muted px-3 py-2 text-sm text-muted-foreground"
            >
              Your browser could not load the preview font, so only the names
              and characters are shown. The download is not affected.
            </p>
          )}

          <section
            aria-labelledby="font-mapping"
            className="rounded-2xl border border-border p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 id="font-mapping" className="text-base font-semibold">
                  Stable Unicode Codepoints Mapping
                </h3>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  Each icon keeps its character when the font is rebuilt, so CSS
                  you already published keeps working.<br />
                  {canEdit
                    ? " Change a value (E000 to F8FF) and the font is rebuilt with it."
                    : ""}
                </p>
              </div>
              {built.codepoints.length > 10 && (
                <div className="relative min-w-48 max-w-64 flex-1">
                  <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="search"
                    aria-label="Filter Characters"
                    placeholder="Search by Unicode, icon name or class"
                    value={filter}
                    onChange={(event) => setFilter(event.target.value)}
                    className="h-9 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-sm placeholder:text-muted-foreground focus:border-[#1555E0] focus:shadow-[0_0_0_3px_rgba(21,85,224,0.2)] focus:outline-none"
                  />
                </div>
              )}
            </div>
            <div className="mt-3">
              <CodepointTable
                glyphs={shown.slice(0, 300)}
                family={result?.loaded ? result.family : null}
                canEdit={canEdit}
                busy={building || reassignCodepoints}
                onSave={saveCodepoint}
                onCopyClass={(className) => {
                  const classes = built.baseClass
                    ? `${built.baseClass} ${className}`
                    : className;
                  void copy(classes, `the class ${classes}`);
                }}
              />
            </div>
            {shown.length === 0 && (
              <p className="mt-2 text-sm text-muted-foreground">
                No characters match “{filter}”.
              </p>
            )}
            {shown.length > 300 && (
              <p className="mt-2 text-sm text-muted-foreground">
                Showing the first 300 of {shown.length}. Use the filter to find
                others.
              </p>
            )}
          </section>
        </section>
      )}

      <FontHistory
        projectId={project.id}
        canEdit={canEdit}
        version={historyVersion}
      />

      <IconChecklistDialog
        open={choosing}
        mode="font"
        projectId={project.id}
        projectPrefix={project.prefix}
        folders={folderList.folders}
        initialIds={
          scopeKind === "selected" ? chosen : scopeKind === "folder" ? [] : null
        }
        initialFolderId={scopeKind === "folder" ? folderChoice : undefined}
        onClose={() => setChoosing(false)}
        onConfirm={(iconIds) => {
          setChosen(iconIds);
          // Sync the Icons screen's selection so it shows the same chosen icons (and survives a return to the Icons tab).
          selection.set(iconIds);
          setScopeKind("selected");
          setChoosing(false);
        }}
      />
      <SaveBuildVersionDialog
        open={saveVersionPromptOpen}
        kind="Font"
        iconCount={result?.build.iconCount ?? chosen?.length ?? 0}
        busyAction={downloadAction}
        onDownloadOnly={() => void download(false)}
        onSaveVersion={() => void download(true)}
        onClose={() => {
          if (!downloading) setSaveVersionPromptOpen(false);
        }}
      />
    </div>
  );
}
