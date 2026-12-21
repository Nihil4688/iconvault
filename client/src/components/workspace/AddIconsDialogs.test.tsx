// Tests for the dialogs that add icons: upload (files, drag and drop, batching, results, failures), paste, and copying from another project.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { strToU8, zipSync } from "fflate";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/http";
import * as fontsApi from "../../api/fonts";
import * as foldersApi from "../../api/folders";
import * as iconsApi from "../../api/icons";
import * as projectsApi from "../../api/projects";
import type { FontImportResult, UploadSummary } from "../../api/types";
import { readFileText } from "../../lib/readFile";
import { buildSprite } from "../../lib/spriteBuild";
import { READ_ONLY, makeFolder, makeIcon, makeProject } from "../../test/fixtures";
import CopyFromProjectDialog from "./CopyFromProjectDialog";
import UploadDialog from "./UploadDialog";

vi.mock("../../api/icons");
vi.mock("../../api/folders");
vi.mock("../../api/fonts");
vi.mock("../../api/projects");

const uploadIcons = vi.mocked(iconsApi.uploadIcons);
const pasteIcon = vi.mocked(iconsApi.pasteIcon);
const importFont = vi.mocked(fontsApi.importFont);

const summary = (over: Partial<UploadSummary> = {}): UploadSummary => ({ created: [], replaced: [], skipped: [], errors: [], foldersCreated: 0, ...over });
const svgFile = (name: string, text = "<svg/>") => new File([text], name, { type: "image/svg+xml", lastModified: Math.random() });

const folders = [makeFolder({ id: "ui", name: "UI" }), makeFolder({ id: "ar", name: "Arrows", parentId: "ui" })];

beforeEach(() => {
  vi.resetAllMocks();
  // The "From another project" tab mounts as soon as the dialog opens so it can load in the background, so every test needs these to resolve. Individual tests override them as needed.
  vi.mocked(projectsApi.listProjects).mockResolvedValue({ projects: [], total: 0, page: 1, limit: 100 });
  vi.mocked(iconsApi.listIcons).mockResolvedValue({ icons: [], total: 0, page: 1, limit: 200 });
  vi.mocked(foldersApi.listFolders).mockResolvedValue({ folders: [], uncategorizedCount: 0 });
  vi.mocked(iconsApi.findExistingIcons).mockResolvedValue({ total: 0, matches: [] });
});

describe("UploadDialog: names the library already has", () => {
  const findExisting = () => vi.mocked(iconsApi.findExistingIcons);
  const clash = (name: string, iconName = name) => ({ name, icon: { id: `id-${iconName}`, name: iconName, slug: iconName.toLowerCase(), svg: "<svg viewBox=\"0 0 24 24\"/>", canBeColorized: true, createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" } });
  function setup() {
    const props = { open: true, projectId: "p1", prefix: "fth", folders, uncategorizedCount: 0, defaultFolderId: null, onClose: vi.fn(), onUploaded: vi.fn(), onCopied: vi.fn(), onPasted: vi.fn() };
    render(<UploadDialog {...props} />);
    return props;
  }
  const input = () => screen.getByTestId("file-input") as HTMLInputElement;
  async function chooseStrategy(label: string) {
    await userEvent.click(screen.getByRole("button", { name: /If an Icon with That Name Exists:/i }));
    await userEvent.click(within(screen.getByRole("menu", { name: "If an Icon with That Name Exists" })).getByRole("menuitemradio", { name: label }));
  }

  it("lists the icons that exist and uploads nothing until the user says yes", async () => {
    findExisting().mockResolvedValue({ total: 2, matches: [clash("home", "Home"), clash("star", "Star")] });
    uploadIcons.mockResolvedValue(summary({ created: [makeIcon(), makeIcon(), makeIcon()] }));
    setup();
    await userEvent.upload(input(), [svgFile("home.svg"), svgFile("star.svg"), svgFile("new.svg")]);
    await userEvent.click(screen.getByRole("button", { name: "Add 3 files" }));

    const confirm = await screen.findByRole("dialog", { name: "Confirm Duplicate Icons" });
    expect(findExisting()).toHaveBeenCalledWith("p1", ["home.svg", "star.svg", "new.svg"]);
    expect(confirm).toHaveTextContent("This library already has 2 icons with the same names.");
    expect(confirm).toHaveTextContent("You chose Keep Both.");
    const rows = within(within(confirm).getByRole("list", { name: "Icons that already exist" })).getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual([expect.stringContaining("Home"), expect.stringContaining("Star")]);
    expect(uploadIcons).not.toHaveBeenCalled();

    await userEvent.click(within(confirm).getByRole("button", { name: "No" }));
    expect(screen.queryByRole("dialog", { name: "Confirm Duplicate Icons" })).not.toBeInTheDocument();
    expect(uploadIcons).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Add 3 files" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Add 3 files" }));
    await userEvent.click(await screen.findByRole("button", { name: "Yes, Keep Both" }));
    expect(await screen.findByText("Added 3 icons.")).toBeInTheDocument();
    expect(uploadIcons).toHaveBeenCalledTimes(1);
    expect(uploadIcons.mock.calls[0]?.[2]).toMatchObject({ strategy: "rename" });
  });

  it("names the chosen action and says how many others are still added when skipping", async () => {
    findExisting().mockResolvedValue({ total: 1, matches: [clash("home", "Home")] });
    uploadIcons.mockResolvedValue(summary({ created: [makeIcon()] }));
    setup();
    await userEvent.upload(input(), [svgFile("home.svg"), svgFile("a.svg"), svgFile("b.svg")]);
    await chooseStrategy("Skip");
    await userEvent.click(screen.getByRole("button", { name: "Add 3 files" }));
    const confirm = await screen.findByRole("dialog", { name: "Confirm Duplicate Icons" });
    expect(confirm).toHaveTextContent("This library already has an icon with the same name.");
    expect(confirm).toHaveTextContent("You chose Skip.");
    expect(confirm).toHaveTextContent("The other 2 icons are still added.");
    await userEvent.click(within(confirm).getByRole("button", { name: "Yes, Skip Them" }));
    await waitFor(() => expect(uploadIcons).toHaveBeenCalledTimes(1));
    expect(uploadIcons.mock.calls[0]?.[2]).toMatchObject({ strategy: "skip" });
  });

  it("goes straight on when nothing clashes, and checks the SVGs inside a ZIP", async () => {
    uploadIcons.mockResolvedValue(summary({ created: [makeIcon()] }));
    setup();
    const zip = new File([zipSync({ "UI/arrow.svg": strToU8("<svg/>"), "__MACOSX/UI/._arrow.svg": strToU8("x"), "readme.txt": strToU8("hi") })], "set.zip", { type: "application/zip" });
    await userEvent.upload(input(), [zip]);
    await userEvent.click(screen.getByRole("button", { name: "Add 1 file" }));
    await waitFor(() => expect(uploadIcons).toHaveBeenCalledTimes(1));
    expect(findExisting()).toHaveBeenCalledWith("p1", ["arrow.svg"]);
    expect(screen.queryByRole("dialog", { name: "Confirm Duplicate Icons" })).not.toBeInTheDocument();
  });

  it("asks before pasting over a name that exists, with the chosen action", async () => {
    findExisting().mockResolvedValue({ total: 1, matches: [clash("Logo")] });
    pasteIcon.mockResolvedValue({ outcome: "replaced", icon: makeIcon({ name: "Logo" }) } as never);
    const props = setup();
    await userEvent.click(screen.getByRole("tab", { name: "Paste SVG Code" }));
    await userEvent.type(screen.getByLabelText(/^Name/), "Logo");
    fireEvent.change(screen.getByRole("textbox", { name: /SVG Code/ }), { target: { value: "<svg xmlns=\"http://www.w3.org/2000/svg\"><path d=\"M0 0h1\"/></svg>" } });
    await chooseStrategy("Replace It (the Old One Is Kept as a Version)");
    await userEvent.click(screen.getByRole("button", { name: "Add Icon" }));
    const confirm = await screen.findByRole("dialog", { name: "Confirm Duplicate Icons" });
    expect(confirm).toHaveTextContent("You chose Replace It.");
    expect(pasteIcon).not.toHaveBeenCalled();
    await userEvent.click(within(confirm).getByRole("button", { name: "Yes, Replace" }));
    await waitFor(() => expect(pasteIcon).toHaveBeenCalledTimes(1));
    expect(pasteIcon.mock.calls[0]?.[1]).toMatchObject({ name: "Logo", strategy: "replace" });
    expect(findExisting()).toHaveBeenCalledWith("p1", ["Logo"]);
    await waitFor(() => expect(props.onPasted).toHaveBeenCalled());
  });

  it("says so and uploads nothing when the check fails", async () => {
    findExisting().mockRejectedValue(new Error("Network down."));
    setup();
    await userEvent.upload(input(), [svgFile("home.svg")]);
    await userEvent.click(screen.getByRole("button", { name: "Add 1 file" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not check for icons with the same names. Network down.");
    expect(uploadIcons).not.toHaveBeenCalled();
  });
});

describe("UploadDialog: files", () => {
  function setup(over: Partial<React.ComponentProps<typeof UploadDialog>> = {}) {
    const props = { open: true, projectId: "p1", prefix: "fth", folders, defaultFolderId: null, onClose: vi.fn(), onUploaded: vi.fn(), onCopied: vi.fn(), onPasted: vi.fn(), ...over, uncategorizedCount: over.uncategorizedCount ?? 0 };
    render(<UploadDialog {...props} />);
    return props;
  }
  const input = () => screen.getByTestId("file-input") as HTMLInputElement;
  function selectFilesOneAtATime(files: File[]) {
    for (const file of files) fireEvent.change(input(), { target: { files: [file] } });
  }

  it("starts on the files tab with nothing to upload", () => {
    setup();
    expect(screen.getByRole("dialog", { name: "Add icons" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Upload files" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: "Add files" })).toBeDisabled();
  });

  it("scrolls upload content without moving the dialog header, tabs, or footer", async () => {
    setup();

    const dialog = screen.getByRole("dialog", { name: /Add Icons/i });
    const content = dialog.querySelector('[data-slot="dialog-content"]');
    const form = content?.querySelector("form");
    const footer = dialog.querySelector('[data-slot="dialog-footer"]');

    expect(form).toHaveClass("min-h-0", "flex-1", "overflow-y-auto");
    expect(content?.querySelector('[role="tablist"]')).not.toBeNull();
    expect(dialog.querySelector('[data-slot="dialog-header"]')).not.toContainElement(form ?? null);
    expect(footer).not.toContainElement(form ?? null);

    await userEvent.click(screen.getByRole("tab", { name: "Paste SVG Code" }));
    expect(content?.querySelector("form")).toHaveClass("min-h-0", "flex-1", "overflow-y-auto");
  });

  it("hides the root folder option when Uncategorized is absent from the sidebar", async () => {
    setup();

    await userEvent.click(screen.getByRole("button", { name: "Folder: Uncategorized (Library Root)" }));

    expect(screen.queryByRole("menuitemradio", { name: "Uncategorized (Library Root)" })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitemradio", { name: "UI" })).toBeInTheDocument();
  });

  it("hides the root destination option in the copy tab when Uncategorized is absent", async () => {
    vi.mocked(projectsApi.listProjects).mockResolvedValue({ projects: [makeProject({ id: "p1" }), makeProject({ id: "s1" })], total: 2, page: 1, limit: 100 });
    vi.mocked(iconsApi.listIcons).mockResolvedValue({ icons: [makeIcon({ id: "source-icon", name: "Arrow" })], total: 1, page: 1, limit: 200 });
    setup({ initialTab: "copy" });

    await userEvent.click(screen.getByRole("button", { name: "Folder: Uncategorized (Library Root)" }));

    expect(screen.queryByRole("menuitemradio", { name: "Uncategorized (Library Root)" })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitemradio", { name: "UI" })).toBeInTheDocument();
  });

  it("keeps every add flow in tabs inside the Add icons dialog", async () => {
    vi.mocked(projectsApi.listProjects).mockResolvedValue({ projects: [makeProject({ id: "p1" }), makeProject({ id: "s1", name: "Feather" })], total: 2, page: 1, limit: 100 });
    vi.mocked(iconsApi.listIcons).mockResolvedValue({ icons: [makeIcon({ id: "source-icon", name: "Arrow" })], total: 1, page: 1, limit: 200 });
    setup();

    for (const tab of ["Paste SVG code", "From Another Library"]) {
      await userEvent.click(screen.getByRole("tab", { name: tab }));
      expect(screen.getByRole("dialog", { name: "Add icons" })).toBeInTheDocument();
      expect(screen.queryByRole("dialog", { name: "Import a sprite" })).not.toBeInTheDocument();
      expect(screen.queryByRole("dialog", { name: "Import a font" })).not.toBeInTheDocument();
    }

    expect(screen.queryByRole("tab", { name: "Import Icon Font" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Import SVG Sprite" })).not.toBeInTheDocument();
    expect(await screen.findByRole("combobox", { name: "Copy From" })).toBeInTheDocument();
    expect(await screen.findByRole("checkbox", { name: "Arrow" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Upload files" }));
    expect((screen.getByTestId("file-input") as HTMLInputElement).accept).toContain(".ttf");
  });

  it("copies selected icons through the integrated library tab", async () => {
    vi.mocked(projectsApi.listProjects).mockResolvedValue({ projects: [makeProject({ id: "p1" }), makeProject({ id: "s1", name: "Feather" })], total: 2, page: 1, limit: 100 });
    vi.mocked(iconsApi.listIcons).mockResolvedValue({ icons: [makeIcon({ id: "source-icon", name: "Arrow" })], total: 1, page: 1, limit: 200 });
    vi.mocked(iconsApi.copyIcons).mockResolvedValue(summary({ created: [makeIcon({ name: "Arrow" })] }));
    const props = setup({ initialTab: "copy" });

    await userEvent.click(await screen.findByRole("checkbox", { name: "Arrow" }));
    await userEvent.click(screen.getByRole("button", { name: "Copy 1 icon" }));

    expect(iconsApi.copyIcons).toHaveBeenCalledWith("p1", { sourceProjectId: "s1", iconIds: ["source-icon"], folderId: null, strategy: "rename" });
    await waitFor(() => expect(props.onCopied).toHaveBeenCalledWith(expect.objectContaining({ created: expect.any(Array) })));
    expect(props.onClose).toHaveBeenCalled();
  });

  it("accepts SVG sprites and icon fonts in the upload file picker and imports both", async () => {
    const spriteXml = buildSprite([{ name: "Home", slug: "home", svg: '<svg viewBox="0 0 24 24"><path d="M1 1"/></svg>' }], "fth").xml;
    const imported: FontImportResult = { dryRun: false, kind: "truetype", total: 1, importable: 1, truncated: false, limit: 2000, sample: [{ name: "star", codepoint: "E001" }], created: [makeIcon({ name: "Star" })], replaced: [], skipped: [], errors: [], codepointsKept: 1, codepointsDropped: 0 };
    importFont.mockResolvedValueOnce(imported);
    uploadIcons.mockResolvedValue(summary({ created: [makeIcon({ name: "Home" })] }));
    setup();

    const input = screen.getByTestId("file-input") as HTMLInputElement;
    expect(input.accept).toContain(".ttf");
    await userEvent.upload(input, new File([spriteXml], "icons.svg", { type: "image/svg+xml" }));
    await userEvent.upload(input, new File(["font"], "icons.ttf", { type: "font/ttf" }));
    await userEvent.click(screen.getByRole("button", { name: "Add 2 files" }));

    expect(await screen.findByText("Added 2 icons.")).toBeInTheDocument();
    expect(uploadIcons).toHaveBeenCalledWith("p1", [expect.objectContaining({ name: "home.svg" })], { folderId: null, strategy: "rename", optimize: false, tags: [] });
    expect(importFont).toHaveBeenCalledTimes(1);
    expect(importFont).toHaveBeenCalledWith("p1", expect.objectContaining({ name: "icons.ttf" }), null, { folderId: null, strategy: "rename", optimize: false, privateUseOnly: true });
  });

  it("allows multiple SVGs in one selection", async () => {
    setup();

    await userEvent.upload(input(), [svgFile("arrow.svg"), svgFile("home.svg")]);

    expect(screen.getByText("arrow.svg")).toBeInTheDocument();
    expect(screen.getByText("home.svg")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add 2 files" })).toBeEnabled();
  });

  it("rejects a selection with multiple supported files when any is not an SVG", async () => {
    setup();

    await userEvent.upload(input(), [
      svgFile("arrow.svg"),
      new File(["font"], "icons.ttf", { type: "font/ttf" }),
      new File(["archive"], "icons.zip", { type: "application/zip" }),
    ]);

    const dropzone = screen.getByText("Choose files or drag & drop them here").parentElement;
    const error = screen.getByRole("alert");
    expect(error).toHaveTextContent("Select a single file to upload.");
    expect(dropzone?.nextElementSibling).toBe(error);
    expect(screen.queryByRole("list", { name: "Files to add" })).not.toBeInTheDocument();
  });

  it("allows only one non-SVG file in the staged selection", async () => {
    setup();

    await userEvent.upload(input(), new File(["first archive"], "icons.zip", { type: "application/zip" }));
    await userEvent.upload(input(), new File(["second archive"], "more-icons.zip", { type: "application/zip" }));

    expect(screen.getByRole("alert")).toHaveTextContent("Select a single file to upload.");
    expect(screen.getByText("icons.zip")).toBeInTheDocument();
    expect(screen.queryByText("more-icons.zip")).not.toBeInTheDocument();
  });

  it("converts uploaded METROP icon libraries to SVGs for the normal upload flow", async () => {
    uploadIcons.mockResolvedValue(summary({ created: [makeIcon(), makeIcon()] }));
    setup();

    const input = screen.getByTestId("file-input") as HTMLInputElement;
    expect(input.accept).toContain(".metrop");
    await userEvent.upload(input, new File(['<IconProject><Icon Name="Arrow Left" ASCIIValue="e009" Data="M1 2L3 4z" /><Icon Name="Home" ASCIIValue="e008" Data="M0 0L2 2z" /></IconProject>'], "icons.metrop"));
    await userEvent.click(screen.getByRole("button", { name: "Add 1 file" }));

    expect(await screen.findByText("Added 2 icons.")).toBeInTheDocument();
    const uploadedFiles = uploadIcons.mock.calls[0][1] as File[];
    expect(uploadedFiles.map((file) => file.name)).toEqual(["Arrow Left.svg", "Home.svg"]);
    expect(uploadIcons.mock.calls[0][2]).toMatchObject({ codepoints: ["E009", "E008"] });
    expect(await readFileText(uploadedFiles[0])).toContain('<path d="M1 2L3 4z"');
  });

  it("lists chosen files, reports unsupported ones, and lets a file be removed", async () => {
    setup();
    // The picker normally hides other types, but files can also be dragged in, so the code must refuse them itself.
    await userEvent.setup({ applyAccept: false }).upload(input(), [svgFile("a.svg"), svgFile("b.svg"), new File(["x"], "notes.txt")]);
    const list = screen.getByRole("list", { name: "Files to add" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByRole("list", { name: "Files not accepted" })).toHaveTextContent("notes.txt: Only .svg, .zip, .metrop, .ttf, .otf, .woff, and .woff2 files can be added.");
    expect(screen.getByRole("button", { name: "Add 2 files" })).toBeEnabled();

    await userEvent.click(screen.getByRole("button", { name: "Remove a.svg" }));
    expect(within(screen.getByRole("list", { name: "Files to add" })).getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Add 1 file" })).toBeEnabled();
  });

  it("accepts files dropped on the drop area", () => {
    setup();
    const zone = screen.getByText("Choose files or drag & drop them here").parentElement as HTMLElement;
    fireEvent.dragOver(zone, { dataTransfer: { files: [] } });
    fireEvent.drop(zone, { dataTransfer: { files: [svgFile("dropped.svg")] } });
    expect(screen.getByText("dropped.svg")).toBeInTheDocument();
  });

  it("accepts dropped sprite and icon-font files individually", () => {
    setup();
    const zone = screen.getByText("Choose files or drag & drop them here").parentElement as HTMLElement;
    fireEvent.drop(zone, { dataTransfer: { files: [svgFile("sprite.svg")] } });
    fireEvent.drop(zone, { dataTransfer: { files: [new File(["font"], "icons.woff2")] } });
    expect(screen.getByText("sprite.svg")).toBeInTheDocument();
    expect(screen.getByText("icons.woff2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add 2 files" })).toBeEnabled();
  });

  it("uploads with the chosen options and then shows the result", async () => {
    uploadIcons.mockResolvedValue(summary({ created: [makeIcon(), makeIcon()], replaced: [makeIcon()], skipped: [{ name: "Old", reason: "An icon with that name already exists." }], foldersCreated: 2 }));
    const props = setup({ defaultFolderId: "ui", uncategorizedCount: 1 });
    await userEvent.upload(input(), [svgFile("a.svg"), svgFile("b.svg")]);
    const folderPicker = screen.getByRole("button", { name: "Folder: UI" });
    let triggerRect = { x: 180, y: 500, top: 500, right: 620, bottom: 536, left: 180, width: 440, height: 36, toJSON: () => ({}) };
    vi.spyOn(folderPicker, "getBoundingClientRect").mockImplementation(() => triggerRect);
    await userEvent.click(folderPicker);
    const folderMenu = screen.getByRole("menu", { name: "Folder" });
    expect(folderMenu.parentElement).toBe(screen.getByRole("dialog", { name: /Add Icons/i }));
    expect(folderMenu).toHaveStyle({ position: "fixed", top: "540px" });
    expect(folderMenu).toHaveStyle({ maxHeight: "220px" });
    triggerRect = { ...triggerRect, top: 320, y: 320, bottom: 356 };
    fireEvent.scroll(screen.getByRole("dialog", { name: /Add Icons/i }).querySelector('[data-slot="dialog-content"]') as HTMLElement);
    expect(folderMenu).toHaveStyle({ top: "360px" });
    const selectedFolder = within(folderMenu).getByRole("menuitemradio", { name: "UI" });
    expect(selectedFolder).toHaveAttribute("aria-checked", "true");
    expect(selectedFolder).toHaveClass("bg-accent");
    expect(selectedFolder).toHaveClass("hover:bg-accent");
    expect(selectedFolder.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(within(folderMenu).getByRole("menuitemradio", { name: "Uncategorized (Library Root)" }).querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    const subfolder = within(folderMenu).getByRole("menuitemradio", { name: "Arrows" });
    expect(subfolder.querySelector(".folder-option-row")).toHaveStyle({ paddingLeft: "18px" });
    expect(subfolder.querySelector(".folder-tree-connector-above")).toBeInTheDocument();
    expect(subfolder.querySelector(".folder-tree-connector-above")).toHaveStyle({ left: "18px" });
    expect(subfolder.querySelector(".folder-tree-connector-elbow")).toBeInTheDocument();
    await userEvent.click(within(folderMenu).getByRole("menuitemradio", { name: "Arrows" }));
    const strategyPicker = screen.getByRole("button", { name: /If an Icon with That Name Exists:/i });
    expect(strategyPicker.querySelector(".lucide-chevron-down")).toBeInTheDocument();
    let strategyRect = { x: 180, y: 500, top: 500, right: 620, bottom: 536, left: 180, width: 440, height: 36, toJSON: () => ({}) };
    vi.spyOn(strategyPicker, "getBoundingClientRect").mockImplementation(() => strategyRect);
    await userEvent.click(strategyPicker);
    const strategyMenu = screen.getByRole("menu", { name: "If an Icon with That Name Exists" });
    const dialog = screen.getByRole("dialog", { name: /Add Icons/i });
    expect(strategyMenu.parentElement).toBe(dialog);
    expect(strategyMenu).toHaveStyle({ position: "fixed", top: "540px", left: "180px", width: "440px", maxHeight: "220px" });
    strategyRect = { ...strategyRect, y: 320, top: 320, bottom: 356 };
    fireEvent.scroll(dialog.querySelector('[data-slot="dialog-content"]') as HTMLElement);
    expect(strategyMenu).toHaveStyle({ top: "360px" });
    const selectedStrategy = within(strategyMenu).getByRole("menuitemradio", { name: "Keep Both (Add a Number)" });
    expect(selectedStrategy).toHaveAttribute("aria-checked", "true");
    expect(selectedStrategy).toHaveClass("bg-accent");
    expect(selectedStrategy.querySelector("svg")).not.toBeInTheDocument();
    await userEvent.click(within(strategyMenu).getByRole("menuitemradio", { name: "Skip" }));
    await userEvent.click(screen.getByLabelText(/Optimize to Make the Files Smaller/i));
    await userEvent.type(screen.getByLabelText("Tags"), "UI, Nav");
    await userEvent.click(screen.getByRole("button", { name: "Add 2 files" }));

    expect(await screen.findByText("Added 2 icons.")).toBeInTheDocument();
    expect(uploadIcons).toHaveBeenCalledTimes(1);
    const [projectId, sent, options] = uploadIcons.mock.calls[0] as [string, File[], object];
    expect(projectId).toBe("p1");
    expect(sent.map((f) => f.name)).toEqual(["a.svg", "b.svg"]);
    expect(options).toEqual({ folderId: "ar", strategy: "skip", optimize: true, tags: ["ui", "nav"] });

    const result = await screen.findByRole("status");
    expect(result).toHaveTextContent("Added 2 icons.");
    expect(result).toHaveTextContent("1 icon replaced.");
    expect(result).toHaveTextContent("1 icon skipped.");
    expect(result).toHaveTextContent("2 folders created from the ZIP.");
    expect(screen.getByText("Old: An icon with that name already exists.")).toBeInTheDocument();
    expect(props.onUploaded).toHaveBeenCalledTimes(1);
  });

  it("starts subfolder highlights after the connected L-shaped tree elbow", async () => {
    setup({
      defaultFolderId: "ar",
      folders: [...folders, makeFolder({ id: "ar2", name: "Chevrons", parentId: "ui" }), makeFolder({ id: "nested", name: "Nested", parentId: "ar" })],
    });
    await userEvent.click(screen.getByRole("button", { name: /Folder:/ }));

    const folderMenu = screen.getByRole("menu", { name: "Folder" });
    const firstSibling = within(folderMenu).getByRole("menuitemradio", { name: "Arrows" });
    const secondSibling = within(folderMenu).getByRole("menuitemradio", { name: "Chevrons" });
    const nestedFolder = within(folderMenu).getByRole("menuitemradio", { name: "Nested" });
    expect(firstSibling.querySelector(".folder-option-highlight")).toHaveClass("group-hover/option:bg-accent");
    expect(firstSibling.querySelector(".folder-option-highlight")).toHaveStyle({ left: "30px" });
    expect(firstSibling.querySelector(".folder-option-highlight")).toHaveClass("bg-accent");
    expect(firstSibling).not.toHaveClass("bg-accent");
    expect(firstSibling.querySelector(".folder-tree-connector-below")).toBeInTheDocument();
    expect(secondSibling.querySelector(".folder-tree-connector-above")).toBeInTheDocument();
    expect(nestedFolder.querySelector(".folder-option-row")).toHaveStyle({ paddingLeft: "48px" });
    expect(nestedFolder.querySelector(".folder-tree-connector-above")).toHaveStyle({ left: "48px" });
  });

  it("shows every file that could not be added, with the reason", async () => {
    uploadIcons.mockResolvedValue(summary({ created: [makeIcon()], errors: [{ file: "broken.svg", message: "Invalid SVG: the markup could not be parsed." }, { file: "UI/x.svg", message: "Larger than 1 MB." }] }));
    setup();
    await userEvent.upload(input(), svgFile("a.svg"));
    await userEvent.click(screen.getByRole("button", { name: /^Add 1 file/ }));
    const section = await screen.findByRole("region", { name: "Files that could not be added" });
    expect(within(section).getByText("broken.svg")).toBeInTheDocument();
    expect(within(section).getByText("Invalid SVG: the markup could not be parsed.")).toBeInTheDocument();
    expect(within(section).getByText("UI/x.svg")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("2 files could not be added.");
  });

  it("says plainly when nothing new was added", async () => {
    uploadIcons.mockResolvedValue(summary({ skipped: [{ name: "a", reason: "An icon with that name already exists." }] }));
    setup();
    await userEvent.upload(input(), svgFile("a.svg"));
    await userEvent.click(screen.getByRole("button", { name: /^Add 1 file/ }));
    expect(await screen.findByText("Nothing new was added.")).toBeInTheDocument();
  });

  it("sends a large selection in server-sized batches and combines the results", async () => {
    uploadIcons.mockImplementation(async (_id, files) => summary({ created: files.map((f) => makeIcon({ name: f.name })), foldersCreated: 1 }));
    const props = setup();
    await selectFilesOneAtATime(Array.from({ length: 250 }, (_, i) => new File(["zip"], `pack${i}.zip`)));
    await userEvent.click(screen.getByRole("button", { name: "Add 250 files" }));
    expect(await screen.findByText("Added 250 icons.")).toBeInTheDocument();
    expect(uploadIcons.mock.calls.map((call) => (call[1] as File[]).length)).toEqual([200, 50]);
    expect(screen.getByRole("status")).toHaveTextContent("2 folders created");
    expect(props.onUploaded).toHaveBeenCalledWith(expect.objectContaining({ foldersCreated: 2 }));
  });

  it("keeps what was uploaded and says what was not when a later batch fails", async () => {
    uploadIcons.mockResolvedValueOnce(summary({ created: Array.from({ length: 200 }, () => makeIcon()) })).mockRejectedValue(new ApiError("The server answered 500.", 500));
    const props = setup();
    await selectFilesOneAtATime(Array.from({ length: 250 }, (_, i) => new File(["zip"], `pack${i}.zip`)));
    await userEvent.click(screen.getByRole("button", { name: "Add 250 files" }));
    expect(await screen.findByText("Added 200 icons.")).toBeInTheDocument();
    expect(screen.getByText("The rest of the files")).toBeInTheDocument();
    expect(screen.getByText("The server answered 500.")).toBeInTheDocument();
    expect(props.onUploaded).toHaveBeenCalledWith(expect.objectContaining({ created: expect.any(Array) }));
  });

  it("keeps the selection and shows the error when the first request fails, so it can be retried", async () => {
    uploadIcons.mockRejectedValueOnce(new ApiError("Could not reach the server.")).mockResolvedValue(summary({ created: [makeIcon()] }));
    const props = setup();
    await userEvent.upload(input(), svgFile("a.svg"));
    await userEvent.click(screen.getByRole("button", { name: "Add 1 file" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not reach the server.");
    expect(props.onUploaded).not.toHaveBeenCalled();
    expect(screen.getByText("a.svg")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add 1 file" }));
    expect(await screen.findByText("Added 1 icon.")).toBeInTheDocument();
  });
});

describe("UploadDialog: paste", () => {
  const pasteNameField = () => screen.getByRole("textbox", { name: /^Name/ });
  const pasteCodeField = () => screen.getByRole("textbox", { name: /^SVG Code/ });
  const addPasteButton = () => screen.getByRole("button", { name: /^Add (?:\d+ )?icons?$/i });

  async function openPaste(over: Partial<React.ComponentProps<typeof UploadDialog>> = {}) {
    const props = { open: true, projectId: "p1", prefix: "fth", folders, defaultFolderId: "ar", onClose: vi.fn(), onUploaded: vi.fn(), onPasted: vi.fn(), ...over, uncategorizedCount: over.uncategorizedCount ?? 0 };
    render(<UploadDialog {...props} />);
    await userEvent.click(screen.getByRole("tab", { name: "Paste SVG Code" }));
    return props;
  }

  it("shows SVG guidance in an info tooltip beside the field label", async () => {
    await openPaste();
    const code = pasteCodeField();
    const label = screen.getByText("SVG Code", { selector: "label" });
    const infoButton = screen.getByRole("button", { name: "SVG Code information" });
    const tooltip = screen.getByRole("tooltip");

    expect(label.parentElement).toContainElement(infoButton);
    expect(tooltip).toHaveTextContent("Paste one or more complete SVG elements.");
    expect(infoButton).toHaveAttribute("aria-describedby", tooltip.id);
    expect(code.getAttribute("aria-describedby")).toContain(tooltip.id);
    expect(screen.queryByText("Paste one or more complete SVG elements.", { selector: "p" })).toBeNull();
  });

  it("needs some code first", async () => {
    await openPaste();
    await userEvent.click(addPasteButton());
    expect(screen.getByText("Paste the SVG code for the icon.")).toBeInTheDocument();
    expect(pasteIcon).not.toHaveBeenCalled();
  });

  it("validates the name and SVG code inline, then clears the error as the user types", async () => {
    const props = { open: true, projectId: "p1", prefix: "fth", folders, uncategorizedCount: 0, defaultFolderId: "ar", onClose: vi.fn(), onUploaded: vi.fn(), onPasted: vi.fn() };
    render(<UploadDialog {...props} />);
    await userEvent.click(screen.getByRole("tab", { name: "Paste SVG Code" }));

    // Submitting empty shows a message under each required field and never calls the API.
    await userEvent.click(addPasteButton());
    expect(screen.getByText("Enter a name for the icon.")).toBeInTheDocument();
    expect(screen.getByText("Paste the SVG code for the icon.")).toBeInTheDocument();
    expect(pasteIcon).not.toHaveBeenCalled();

    const name = pasteNameField();
    const code = pasteCodeField();
    expect(name).toHaveAttribute("aria-invalid", "true");
    expect(code).toHaveAttribute("aria-invalid", "true");

    // Non-SVG content is rejected with a tailored message.
    await userEvent.type(name, "Arrow");
    expect(screen.queryByText("Enter a name for the icon.")).toBeNull();
    fireEvent.change(code, { target: { value: "just some text" } });
    await userEvent.click(addPasteButton());
    expect(screen.getByText(/does not look like SVG code/i)).toBeInTheDocument();
    expect(pasteIcon).not.toHaveBeenCalled();

    // Multiple complete SVG roots are accepted for bulk upload.
    fireEvent.change(code, { target: { value: "<svg></svg><svg></svg>" } });
    expect(screen.queryByText(/more than one/i)).toBeNull();

    // Valid markup clears the error.
    fireEvent.change(code, { target: { value: "<svg viewBox='0 0 1 1'></svg>" } });
    expect(screen.queryByText(/does not look like SVG code/i)).toBeNull();
    expect(screen.queryByText(/more than one/i)).toBeNull();
    expect(code).not.toHaveAttribute("aria-invalid");
  });

  it("adds the icon with the chosen options, tells the owner, and closes", async () => {
    pasteIcon.mockResolvedValue({ outcome: "created", icon: { ...makeIcon({ name: "Arrow" }), svg: "<svg/>" } });
    const props = await openPaste();
    await userEvent.type(pasteNameField(), "Arrow");
    fireEvent.change(pasteCodeField(), { target: { value: "<svg viewBox='0 0 1 1'/>" } });
    await userEvent.type(screen.getByLabelText("Tags"), "shape");
    await userEvent.click(addPasteButton());
    expect(pasteIcon).toHaveBeenCalledWith("p1", { rawSvg: "<svg viewBox='0 0 1 1'/>", name: "Arrow", folderId: "ar", optimize: false, tags: ["shape"], strategy: "rename" });
    await waitFor(() => expect(props.onClose).toHaveBeenCalled());
    expect(props.onPasted).toHaveBeenCalledWith(expect.objectContaining({ outcome: "created" }));
  });

  it("uploads multiple pasted SVGs, using titles for names and the entered name as a fallback", async () => {
    const uploaded = summary({ created: [makeIcon({ name: "Arrow" }), makeIcon({ name: "Pasted icon 2" })] });
    uploadIcons.mockResolvedValue(uploaded);
    const props = await openPaste();
    await userEvent.type(screen.getByRole("textbox", { name: /^Name/ }), "Pasted icon");
    fireEvent.change(screen.getByRole("textbox", { name: /^SVG Code/ }), {
      target: { value: "<svg><title>Arrow</title><path d='M1 1'/></svg>\n<svg><path d='M2 2'/></svg>" },
    });
    await userEvent.type(screen.getByLabelText("Tags"), "shape");
    await userEvent.click(addPasteButton());

    await waitFor(() => expect(uploadIcons).toHaveBeenCalledTimes(1));
    const [projectId, files, options] = uploadIcons.mock.calls[0]!;
    expect(projectId).toBe("p1");
    expect(files.map((file) => file.name)).toEqual(["Arrow.svg", "Pasted icon 2.svg"]);
    const markup = await Promise.all(files.map(readFileText));
    expect(markup[0]).toContain("<title>Arrow</title>");
    expect(markup[0]).toContain('d="M1 1"');
    expect(markup[1]).toContain('d="M2 2"');
    expect(options).toEqual({ folderId: "ar", strategy: "rename", optimize: false, tags: ["shape"] });
    expect(await screen.findByText("Added 2 icons.")).toBeInTheDocument();
    expect(props.onUploaded).toHaveBeenCalledWith(uploaded);
    expect(props.onPasted).not.toHaveBeenCalled();
  });

  it("falls back to a default name", async () => {
    pasteIcon.mockResolvedValue({ outcome: "created", icon: { ...makeIcon(), svg: "<svg/>" } });
    await openPaste();
    fireEvent.change(pasteCodeField(), { target: { value: "<svg/>" } });
    await userEvent.click(addPasteButton());
    expect(pasteIcon).toHaveBeenCalledWith("p1", expect.objectContaining({ name: "Pasted icon" }));
  });

  it("explains a skipped icon without closing", async () => {
    pasteIcon.mockResolvedValue({ outcome: "skipped", reason: "An icon with that name already exists." });
    const props = await openPaste();
    fireEvent.change(pasteCodeField(), { target: { value: "<svg/>" } });
    await userEvent.click(screen.getByRole("button", { name: /If an Icon with That Name Exists/ }));
    await userEvent.click(screen.getByRole("menuitemradio", { name: "Skip" }));
    await userEvent.click(addPasteButton());
    expect(await screen.findByRole("status")).toHaveTextContent("An icon with that name already exists.");
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it("shows the server's message when the SVG is refused", async () => {
    pasteIcon.mockRejectedValue(new ApiError("Invalid SVG: XML entities are not permitted.", 400));
    const props = await openPaste();
    fireEvent.change(pasteCodeField(), { target: { value: "<svg/>" } });
    await userEvent.click(addPasteButton());
    expect(await screen.findByText("Invalid SVG: XML entities are not permitted.")).toBeInTheDocument();
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it("shows a refused SVG message below the SVG Code field, not at the foot of the form", async () => {
    pasteIcon.mockRejectedValue(new ApiError("Invalid SVG: the markup could not be parsed.", 400));
    const props = { open: true, projectId: "p1", prefix: "fth", folders, uncategorizedCount: 0, defaultFolderId: "ar", onClose: vi.fn(), onUploaded: vi.fn(), onPasted: vi.fn() };
    render(<UploadDialog {...props} />);
    await userEvent.click(screen.getByRole("tab", { name: "Paste SVG Code" }));

    await userEvent.type(pasteNameField(), "Arrow");
    const code = pasteCodeField();
    fireEvent.change(code, { target: { value: "<svg></svg>" } });
    await userEvent.click(addPasteButton());

    const message = await screen.findByText("Invalid SVG: the markup could not be parsed.");
    expect(message).toBeInTheDocument();
    // The message is wired to the SVG Code field, so it reads out right below that input.
    expect(code).toHaveAttribute("aria-invalid", "true");
    expect(code.getAttribute("aria-describedby")).toContain(message.id);
    expect(props.onClose).not.toHaveBeenCalled();
  });
});

describe("CopyFromProjectDialog", () => {
  const sources = [makeProject({ id: "p1", name: "This one" }), makeProject({ id: "s1", name: "Feather" }), makeProject({ id: "s2", name: "Shared", owner: { id: "u2", displayName: "Grace" }, access: READ_ONLY })];

  function setup(over: Partial<React.ComponentProps<typeof CopyFromProjectDialog>> = {}) {
    vi.mocked(projectsApi.listProjects).mockResolvedValue({ projects: sources, total: 3, page: 1, limit: 100 });
    vi.mocked(iconsApi.listIcons).mockImplementation(async (projectId) => ({ icons: projectId === "s1" ? [makeIcon({ id: "a", name: "Arrow" }), makeIcon({ id: "b", name: "Bell" })] : [makeIcon({ id: "c", name: "Cloud" })], total: 2, page: 1, limit: 200 }));
    const props = { open: true, targetProjectId: "p1", targetFolders: folders, defaultFolderId: null, onClose: vi.fn(), onCopied: vi.fn(), ...over };
    render(<CopyFromProjectDialog {...props} />);
    return props;
  }

  it("offers the other libraries and loads the first one's icons", async () => {
    setup();
    expect(await screen.findByRole("button", { name: "Folder: All icons" })).toBeInTheDocument();
    const sourcePicker = await screen.findByRole("button", { name: "Copy From: Feather 0 icons" });
    await userEvent.click(sourcePicker);
    const sourceMenu = screen.getByRole("menu", { name: "Copy From" });
    expect(within(sourceMenu).getAllByRole("menuitemradio").map((option) => option.textContent?.trim())).toEqual(["Feather0 icons", "Shared0 icons"]);
    expect(await screen.findByRole("checkbox", { name: "Arrow" })).not.toHaveClass("sr-only");
    expect(screen.queryByRole("button", { name: /Grid view|List view/i })).not.toBeInTheDocument();
    expect(foldersApi.listFolders).toHaveBeenCalledWith("s1");
    expect(iconsApi.listIcons).toHaveBeenCalledWith("s1", { sort: "name", limit: 1000 });
  });

  it("filters source icons by the selected folder and defaults back to all icons for another library", async () => {
    vi.mocked(foldersApi.listFolders).mockResolvedValue({
      folders: [makeFolder({ id: "source-folder", projectId: "s1", name: "Source folder", iconCount: 1 })],
      uncategorizedCount: 0,
    });
    vi.mocked(iconsApi.listIcons).mockResolvedValue({ icons: [makeIcon({ id: "source-icon", name: "Arrow" })], total: 1, page: 1, limit: 1000 });
    setup();

    await screen.findByRole("checkbox", { name: "Arrow" });
    await userEvent.click(screen.getByRole("button", { name: "Folder: All icons" }));
    await userEvent.click(within(screen.getByRole("menu", { name: "Folder" })).getByRole("menuitemradio", { name: "Source folder" }));
    await waitFor(() => expect(iconsApi.listIcons).toHaveBeenLastCalledWith("s1", { sort: "name", limit: 1000, folderId: "source-folder" }));

    await userEvent.click(screen.getByRole("button", { name: "Copy From: Feather 0 icons" }));
    await userEvent.click(within(screen.getByRole("menu", { name: "Copy From" })).getByRole("menuitemradio", { name: "Shared 0 icons" }));
    expect(await screen.findByRole("button", { name: "Folder: All icons" })).toBeInTheDocument();
    await waitFor(() => expect(iconsApi.listIcons).toHaveBeenLastCalledWith("s2", { sort: "name", limit: 1000 }));
  });

  it("shows all 602 icons in the source library and lets Select All pick them", async () => {
    const allIcons = Array.from({ length: 602 }, (_, i) => makeIcon({ id: `icon-${i}`, name: `Icon ${i}` }));
    vi.mocked(projectsApi.listProjects).mockResolvedValue({ projects: sources, total: 3, page: 1, limit: 100 });
    vi.mocked(iconsApi.listIcons).mockImplementation(async (_projectId, params) => ({
      icons: params?.limit === 1000 ? allIcons : allIcons.slice(0, 200),
      total: allIcons.length,
      page: 1,
      limit: params?.limit ?? 200,
    }));
    render(<CopyFromProjectDialog open targetProjectId="p1" targetFolders={folders} defaultFolderId={null} onClose={vi.fn()} onCopied={vi.fn()} />);

    expect(await screen.findByRole("checkbox", { name: "Icon 601" })).toBeInTheDocument();
    expect(iconsApi.listIcons).toHaveBeenCalledWith("s1", { sort: "name", limit: 1000 });
    await userEvent.click(screen.getByRole("checkbox", { name: "Select all icons" }));

    expect(screen.getByText("602 icons selected")).toBeInTheDocument();
  });

  it("copies the ticked icons into the chosen folder", async () => {
    vi.mocked(iconsApi.copyIcons).mockResolvedValue(summary({ created: [makeIcon()] }));
    const props = setup();
    await userEvent.click(await screen.findByRole("checkbox", { name: "Arrow" }));
    expect(screen.getByRole("button", { name: "Copy 1 icon" })).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: "Folder: Uncategorized (Library Root)" }));
    await userEvent.click(within(screen.getByRole("menu", { name: "Folder" })).getByRole("menuitemradio", { name: "Arrows" }));
    await userEvent.click(screen.getByRole("button", { name: /If an Icon with That Name Exists:/i }));
    await userEvent.click(within(screen.getByRole("menu", { name: "If an Icon with That Name Exists" })).getByRole("menuitemradio", { name: "Replace It (the Old One Is Kept as a Version)" }));
    await userEvent.click(screen.getByRole("button", { name: "Copy 1 icon" }));
    expect(iconsApi.copyIcons).toHaveBeenCalledWith("p1", { sourceProjectId: "s1", iconIds: ["a"], folderId: "ar", strategy: "replace" });
    await waitFor(() => expect(props.onClose).toHaveBeenCalled());
    expect(props.onCopied).toHaveBeenCalledWith(expect.objectContaining({ created: expect.any(Array) }));
  });

  it("selects all and clears", async () => {
    setup();
    const selectAll = await screen.findByRole("checkbox", { name: "Select all icons" });
    expect(selectAll).not.toBeChecked();
    expect(screen.queryByRole("button", { name: "Clear selection" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: "Arrow" }));
    expect(selectAll).toHaveProperty("indeterminate", true);
    expect(screen.getByRole("button", { name: "Clear selection" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear selection" }));
    expect(selectAll).not.toHaveProperty("indeterminate", true);
    await userEvent.click(selectAll);
    expect(screen.getByText("2 icons selected")).toBeInTheDocument();
    expect(selectAll).toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "Clear selection" }));
    expect(screen.getByText("0 icons selected")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy icons" })).toBeDisabled();
  });

  it("keeps selections across search filters and adds visible icons without clearing hidden selections", async () => {
    const sourceIcons = [makeIcon({ id: "a", name: "Arrow" }), makeIcon({ id: "b", name: "Bell" })];
    setup();
    vi.mocked(iconsApi.listIcons).mockImplementation(async (_projectId, params) => {
      const icons = params?.search
        ? sourceIcons.filter((icon) => icon.name.toLowerCase().includes(params.search!.toLowerCase()))
        : sourceIcons;
      return { icons, total: icons.length, page: 1, limit: 1000 };
    });

    await userEvent.click(await screen.findByRole("checkbox", { name: "Arrow" }));
    const search = screen.getByRole("searchbox", { name: "Search Icons" });
    await userEvent.type(search, "Bell");
    await waitFor(() => expect(iconsApi.listIcons).toHaveBeenLastCalledWith("s1", { sort: "name", limit: 1000, search: "Bell" }));

    await waitFor(() => expect(screen.queryByRole("checkbox", { name: "Arrow" })).not.toBeInTheDocument());
    expect(screen.getByText("1 selected")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: "Select all icons" }));
    expect(screen.getByText("2 selected")).toBeInTheDocument();

    await userEvent.clear(search);
    expect(await screen.findByRole("checkbox", { name: "Arrow" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Bell" })).toBeChecked();
  });

  it("forgets ticks when another library is chosen", async () => {
    setup();
    await userEvent.click(await screen.findByRole("checkbox", { name: "Arrow" }));
    await userEvent.click(screen.getByRole("button", { name: "Copy From: Feather (yours) (0 icons)" }));
    await userEvent.click(within(screen.getByRole("menu", { name: "Copy From" })).getByRole("menuitemradio", { name: "Shared (by Grace)" }));
    expect(await screen.findByRole("checkbox", { name: "Cloud" })).not.toBeChecked();
    expect(screen.getByText("0 icons selected")).toBeInTheDocument();
  });

  it("searches the source library's icons", async () => {
    setup();
    await screen.findByRole("checkbox", { name: "Arrow" });
    await userEvent.type(screen.getByRole("searchbox", { name: "Search Icons" }), "bel");
    await waitFor(() => expect(iconsApi.listIcons).toHaveBeenLastCalledWith("s1", { sort: "name", limit: 1000, search: "bel" }));
  });

  it("shows a failed copy inside the dialog", async () => {
    vi.mocked(iconsApi.copyIcons).mockRejectedValue(new ApiError("You can only change libraries you own.", 403));
    const props = setup();
    await userEvent.click(await screen.findByRole("checkbox", { name: "Arrow" }));
    await userEvent.click(screen.getByRole("button", { name: "Copy 1 icon" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("You can only change libraries you own.");
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it("says so when there is no other library", async () => {
    vi.mocked(projectsApi.listProjects).mockResolvedValue({ projects: [sources[0] as ReturnType<typeof makeProject>], total: 1, page: 1, limit: 100 });
    render(<CopyFromProjectDialog open targetProjectId="p1" targetFolders={[]} defaultFolderId={null} onClose={vi.fn()} onCopied={vi.fn()} />);
    expect(await screen.findByText("There is no other library to copy from yet.")).toBeInTheDocument();
  });
});
