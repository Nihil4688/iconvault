// Tests for the project workspace page: loading and failures, the header and section links, the read-only note, folder selection kept in the address, folder actions, dropping icons, and the small-screen folder toggle.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, Link, RouterProvider, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as foldersApi from "../api/folders";
import * as fontsApi from "../api/fonts";
import { ApiError } from "../api/http";
import * as iconsApi from "../api/icons";
import * as projectsApi from "../api/projects";
import * as spritesApi from "../api/sprites";
import { ToastProvider } from "../context/ToastContext";
import { fontAutoBuild } from "../lib/fontAutoBuild";
import { READ_ONLY, makeDetail, makeFolder, makeIcon } from "../test/fixtures";
import ProjectPage from "./ProjectPage";
vi.mock("../context/AuthContext", () => ({ useAuth: () => ({ currentUser: { id: "u1", displayName: "Ada", email: "ada@example.com", role: "user" } }) }));
vi.mock("../api/projects");
vi.mock("../api/folders");
vi.mock("../api/icons");
vi.mock("../api/fonts", () => ({
  buildFont: vi.fn().mockResolvedValue({
    fontName: "Feather",
    prefix: "feather",
    iconCount: 0,
    warnings: [],
    css: "@font-face { font-family: Feather; src: url('Feather.woff2') format('woff2'); }",
    preview: { format: "woff2", base64: "" },
    sizes: { woff2: 1, ttf: 1 },
    codepoints: [],
  }),
  downloadFont: vi.fn(),
  listFontBuilds: vi.fn().mockResolvedValue([]),
}));
vi.mock("../api/sprites", () => ({ listSpriteBuilds: vi.fn().mockResolvedValue([]), uploadSpriteBuild: vi.fn() }));
vi.mock("../lib/fontPreview", () => ({ loadPreviewFont: vi.fn().mockResolvedValue(true), unloadPreviewFont: vi.fn(), nextPreviewFamily: vi.fn(() => "iconfont-preview-test") }));
vi.mock("../lib/fontBuildCache", () => ({ cacheBuild: vi.fn(), peekCachedBuild: vi.fn().mockReturnValue(null), clearCachedBuild: vi.fn() }));
const getProject = vi.mocked(projectsApi.getProject);
const listFolders = vi.mocked(foldersApi.listFolders);

function Where() {
  const location = useLocation();
  return <p data-testid="where">{`${location.pathname}${location.search}`}</p>;
}

function renderPage(path = "/projects/p1") {
  const router = createMemoryRouter([
    { path: "/", element: <p>Dashboard</p> },
    { path: "/projects/:projectId/*", element: <><ProjectPage /><Where /></> },
  ], { initialEntries: [path] });
  return render(<ToastProvider><RouterProvider router={router} /></ToastProvider>);
}

const ui = makeFolder({ id: "ui", name: "UI", iconCount: 2 });
const arrows = makeFolder({ id: "arrows", name: "Arrows", parentId: "ui", iconCount: 1 });

beforeEach(() => {
  vi.resetAllMocks();
  getProject.mockResolvedValue(makeDetail({ id: "p1", name: "Feather", description: "Line icons", iconCount: 7, trashCount: 2, purpose: "font", visibility: "organization", owner: { id: "u1", displayName: "Ada Lovelace" } }));
  listFolders.mockResolvedValue({ folders: [ui, arrows], uncategorizedCount: 4 });
  vi.mocked(iconsApi.listIcons).mockResolvedValue({ icons: [], total: 0, page: 1, limit: 200 });
  // The Sprite and Font tabs read these on mount so the automatic build / history load does not blow up.
  vi.mocked(fontsApi.listFontBuilds).mockResolvedValue([]);
  vi.mocked(spritesApi.listSpriteBuilds).mockResolvedValue([]);
  vi.mocked(fontsApi.buildFont).mockResolvedValue({
    fontName: "Feather",
    prefix: "feather",
    iconCount: 0,
    warnings: [],
    css: "@font-face { font-family: Feather; src: url('Feather.woff2') format('woff2'); }",
    preview: { format: "woff2", base64: "" },
    sizes: { woff2: 1, ttf: 1 },
    codepoints: [],
  });
});

afterEach(() => {
  // Restore the global default set by src/test/setup.ts so the automatic font build does not leak across files.
  fontAutoBuild.enabled = false;
});

describe("loading and failure", () => {
  it("shows a loading state first", () => {
    renderPage();
    expect(screen.getByRole("status", { name: "Loading library" })).toHaveAttribute("aria-busy", "true");
  });

  it("explains a library that does not exist, with a way back", async () => {
    getProject.mockRejectedValue(new ApiError("Library not found.", 404));
    renderPage();
    expect(await screen.findByRole("heading", { name: "Library not found" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to Libraries" })).toHaveAttribute("href", "/dashboard");
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });

  it("offers a retry for other failures", async () => {
    getProject.mockRejectedValueOnce(new ApiError("Could not reach the server."));
    renderPage();
    expect(await screen.findByText("Could not reach the server.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Feather" })).toBeInTheDocument();
  });
});

describe("sprite or font section", () => {
  const sprite = () => getProject.mockResolvedValue(makeDetail({ id: "p1", name: "Feather", purpose: "sprite" }));

  it("a sprite library has a Sprite section and no Font section", async () => {
    sprite();
    renderPage();
    expect(await screen.findByRole("link", { name: "Sprite Builder" })).toHaveAttribute("href", "/projects/p1/sprite");
    expect(screen.queryByRole("link", { name: "Font Builder" })).not.toBeInTheDocument();
  });

  it("sends a sprite library away from /font, and a font library away from /sprite", async () => {
    sprite();
    const first = renderPage("/projects/p1/font");
    await screen.findByRole("heading", { level: 1, name: "Feather" });
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/projects/p1"));
    first.unmount();

    getProject.mockResolvedValue(makeDetail({ id: "p1", name: "Feather", purpose: "font" }));
    renderPage("/projects/p1/sprite");
    await screen.findByRole("heading", { level: 1, name: "Feather" });
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/projects/p1"));
  });
});

describe("moving from one library to another", () => {
  it("never lets the previous library decide what the next one shows", async () => {
    const detail = (id: string, purpose: "sprite" | "font") => makeDetail({ id, name: id === "p1" ? "First" : "Second", purpose });
    let release: (() => void) | undefined;
    getProject.mockImplementation((id: string) => (id === "p1" ? Promise.resolve(detail("p1", "sprite")) : new Promise((resolve) => { release = () => resolve(detail("p2", "font")); })));
    const router = createMemoryRouter([
      { path: "/", element: <p>Dashboard</p> },
      { path: "/projects/:projectId/*", element: <><Link to="/projects/p2/font">Go to the second</Link><ProjectPage /><Where /></> },
    ], { initialEntries: ["/projects/p1"] });
    render(<ToastProvider><RouterProvider router={router} /></ToastProvider>);
    expect(await screen.findByRole("heading", { level: 1, name: "First" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Go to the second" }));
    // While the second project loads, nothing of the first is shown and no redirect happens.
    expect(await screen.findByRole("status", { name: "Loading library" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 1, name: "First" })).not.toBeInTheDocument();
    expect(screen.getByTestId("where").textContent).toBe("/projects/p2/font");
    release?.();
    expect(await screen.findByRole("heading", { level: 1, name: "Second" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Download font" })).toBeInTheDocument();
    expect(screen.getByTestId("where").textContent).toBe("/projects/p2/font");
  });
});

describe("header", () => {
  it("clears new icon badges when switching folders", async () => {
    const added = makeIcon({ id: "new-icon", name: "New icon" });
    window.sessionStorage.setItem("project:p1:newIconIds", JSON.stringify([added.id]));
    // All Icons shows one section per folder, so the icon (in no folder) belongs only to the whole-library and Uncategorized requests.
    vi.mocked(iconsApi.listIcons).mockImplementation(async (_id, params = {}) => (params.folderId === undefined || params.folderId === "root" ? { icons: [added], total: 1, page: 1, limit: 200 } : { icons: [], total: 0, page: 1, limit: 200 }));
    renderPage();

    const icon = await screen.findByRole("button", { name: "Open New icon" });
    expect(within(icon.closest("li")!).getByText("New")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /^Uncategorized/ }));

    await waitFor(() => expect(window.sessionStorage.getItem("project:p1:newIconIds")).toBeNull());
    expect(within(screen.getByRole("button", { name: "Open New icon" }).closest("li")!).queryByText("New")).not.toBeInTheDocument();
  });

  it("clears new icon badges when leaving the Icons tab", async () => {
    window.sessionStorage.setItem("project:p1:newIconIds", JSON.stringify(["new-icon"]));
    vi.mocked(projectsApi.listProjectGroups).mockResolvedValue([]);
    renderPage();

    await screen.findByRole("heading", { level: 1, name: "Feather" });
    await userEvent.click(screen.getByRole("link", { name: "Library Settings" }));

    expect(window.sessionStorage.getItem("project:p1:newIconIds")).toBeNull();
  });

  it("opens the project's dashboard group from the back button", async () => {
    getProject.mockResolvedValue(makeDetail({ id: "p1", name: "Feather", groupId: "design" }));
    window.sessionStorage.setItem("project:p1:newIconIds", JSON.stringify(["new-icon"]));
    const router = createMemoryRouter([
      { path: "/dashboard", element: <><p>Dashboard</p><Where /></> },
      { path: "/projects/:projectId/*", element: <><ProjectPage /><Where /></> },
    ], { initialEntries: ["/dashboard?tab=mine&group=old-group", "/projects/p1"], initialIndex: 1 });
    render(<ToastProvider><RouterProvider router={router} /></ToastProvider>);

    await screen.findByRole("heading", { level: 1, name: "Feather" });
    await userEvent.click(screen.getByRole("button", { name: "Back to dashboard" }));

    expect(await screen.findByText("Dashboard")).toBeInTheDocument();
    expect(screen.getByTestId("where")).toHaveTextContent("/dashboard?tab=mine&group=design");
    expect(window.sessionStorage.getItem("project:p1:newIconIds")).toBeNull();
  });

  it("shows the AI icon for an MCP-created library", async () => {
    getProject.mockResolvedValue(makeDetail({ id: "p1", name: "MCP Library", createdVia: "mcp" }));
    renderPage();

    await screen.findByRole("heading", { level: 1, name: "MCP Library" });
    expect(screen.getByRole("img", { name: "Created with MCP" })).toBeInTheDocument();
  });

  it("shows the library, its badges and owner, and links to each section with counts", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { level: 1, name: "Feather" })).toBeInTheDocument();
    // The prefix and the description are not shown in the project bar area.
    expect(screen.queryByText("Line icons")).not.toBeInTheDocument();
    expect(screen.getByText("Sync Community")).toBeInTheDocument();
    expect(screen.getByText("Font")).toBeInTheDocument();
    expect(screen.queryByText(/^Prefix:/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Font Builder" })).toHaveAttribute("href", "/projects/p1/font");
    expect(screen.queryByRole("link", { name: "Sprite Builder" })).not.toBeInTheDocument();
    expect(screen.queryByText(/^by /)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Home" })).toHaveAttribute("href", "/dashboard");
    expect(within(screen.getByRole("navigation", { name: "Breadcrumb" })).getByText("Feather")).toHaveAttribute("aria-current", "page");
    expect(screen.queryByRole("link", { name: "Libraries" })).not.toBeInTheDocument();

    const nav = screen.getByRole("navigation", { name: "Library Sections" });
    expect(within(nav).getByRole("link", { name: /Icons/ })).toHaveTextContent("7");
    // The Trash tab shows its label alongside the icon and has no count.
    expect(within(nav).getByText("Trash")).not.toHaveClass("sr-only");
    expect(within(nav).queryByRole("link", { name: "Library Settings" })).not.toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: /Icons/ })).toHaveAttribute("aria-current", "page");

    const settingsLink = within(screen.getByRole("banner")).getByRole("link", { name: "Library Settings" });
    expect(settingsLink).toHaveClass("border", "border-border");
    const uploadButton = within(screen.getByRole("banner")).getAllByRole("button", { name: "Upload Icons" })[0];
    expect(settingsLink.compareDocumentPosition(uploadButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("says the library is read-only when the user cannot edit it", async () => {
    getProject.mockResolvedValue(makeDetail({ id: "p1", access: READ_ONLY, owner: { id: "u2", displayName: "Grace" } }));
    renderPage();
    expect(await screen.findByRole("note")).toHaveTextContent(/can view this library but not change it/i);
    expect(screen.queryByRole("button", { name: "New folder" })).not.toBeInTheDocument();
  });

  it("shows no read-only note to someone who can edit", async () => {
    renderPage();
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New folder" })).toBeInTheDocument();
  });

  it("marks a draft library", async () => {
    getProject.mockResolvedValue(makeDetail({ id: "p1", isArchived: true }));
    renderPage();
    expect(await screen.findByText("Draft")).toBeInTheDocument();
  });
});

describe("sections", () => {
  it("keeps the folder panel from scrolling with its fixed footer", async () => {
    renderPage();
    await screen.findByRole("heading", { level: 1 });

    expect(screen.getByRole("complementary", { name: "Folders" })).toHaveClass("min-h-0", "overflow-hidden");
  });

  it("lets the folder sidebar fill the remaining viewport height", async () => {
    renderPage();
    await screen.findByRole("heading", { level: 1 });

    const main = screen.getByRole("main");
    const folderSidebar = screen.getByRole("complementary", { name: "Folders" });

    expect(main).toHaveClass("flex", "min-h-screen", "flex-col");
    expect(folderSidebar.parentElement).toHaveClass("flex-1");
    expect(folderSidebar.parentElement?.parentElement).toHaveClass("flex", "flex-1", "flex-col");
  });

  it("shows the folder tree with the Icons section, and hides it on Trash and Settings", async () => {
    renderPage();
    await screen.findByRole("heading", { level: 1 });
    expect(await screen.findByText("No icons yet.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^UI/ })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("link", { name: /Trash/ }));
    expect(await screen.findByText("The trash is empty.")).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Folders" })).not.toBeInTheDocument();
    expect(screen.getByTestId("where")).toHaveTextContent("/projects/p1/trash");
    expect(screen.getByRole("heading", { name: "Trash" }).closest("section")?.parentElement?.parentElement?.parentElement).toHaveClass("overflow-hidden");

    await userEvent.click(screen.getByRole("link", { name: "Library Settings" }));
    expect(await screen.findByRole("heading", { name: "Danger zone" })).toBeInTheDocument();
  });

  it("sends an unknown section back to the icons", async () => {
    renderPage("/projects/p1/nonsense");
    await screen.findByRole("heading", { level: 1 });
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent(/^\/projects\/p1$/));
    expect(await screen.findByText("No icons yet.")).toBeInTheDocument();
  });
});

describe("icon selection across tabs", () => {
  const threeIcons = () => [
    makeIcon({ id: "a", name: "Alpha", projectId: "p1" }),
    makeIcon({ id: "b", name: "Beta", projectId: "p1" }),
    makeIcon({ id: "c", name: "Gamma", projectId: "p1" }),
  ];

  beforeEach(() => {
    vi.mocked(iconsApi.listIcons).mockImplementation((_id, params = {}) => {
      if (params.trash) return Promise.resolve({ icons: [], total: 0, page: 1, limit: 1000 });
      // The icons live in UI; All Icons shows one section per folder, so the other folders are empty here.
      if (params.folderId !== undefined && params.folderId !== "ui") return Promise.resolve({ icons: [], total: 0, page: 1, limit: 200 });
      return Promise.resolve({ icons: threeIcons(), total: 3, page: 1, limit: 200 });
    });
    vi.mocked(iconsApi.batchOptimizeIcons).mockResolvedValue({ requested: 0, matched: 0, optimized: 0, bytesBefore: 0, bytesAfter: 0, failed: [] });
    vi.mocked(fontsApi.buildFont).mockResolvedValue({
      fontName: "Feather",
      prefix: "feather",
      iconCount: 2,
      warnings: [],
      css: '@font-face { font-family: Feather; src: url("Feather.woff2") format("woff2"); }',
      preview: { format: "woff2", base64: "" },
      sizes: { woff2: 1, ttf: 1 },
      codepoints: [
        { id: "a", name: "Alpha", slug: "alpha", codepoint: "E001", className: "feather-alpha", isNew: false },
        { id: "b", name: "Beta", slug: "beta", codepoint: "E002", className: "feather-beta", isNew: false },
      ],
    });
    vi.mocked(fontsApi.listFontBuilds).mockResolvedValue([]);
    vi.mocked(spritesApi.listSpriteBuilds).mockResolvedValue([]);
    // The Font tab builds automatically once it has the icons and valid settings; turn it on for these tests so the build that consumes the selection actually happens.
    fontAutoBuild.enabled = true;
    fontAutoBuild.delayMs = 30;
  });

  afterEach(() => {
    fontAutoBuild.enabled = false;
  });

  it("opens the new folder after creating it and keeps the selection", async () => {
    getProject.mockResolvedValue(makeDetail({ id: "p1", name: "Feather", purpose: "sprite" }));
    vi.mocked(foldersApi.createFolder).mockResolvedValue({ id: "n1", projectId: "p1", parentId: null, name: "Logos", orderIndex: 2 });
    listFolders
      .mockResolvedValueOnce({ folders: [ui, arrows], uncategorizedCount: 4 })
      .mockResolvedValueOnce({ folders: [ui, arrows, makeFolder({ id: "n1", name: "Logos" })], uncategorizedCount: 4 });
    renderPage();
    await screen.findByRole("button", { name: "Open Alpha" });
    await userEvent.click(screen.getByRole("checkbox", { name: "Select Alpha" }));
    expect(screen.getByText("1 icon selected")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /^New folder$/i }));
    await screen.findByRole("heading", { name: "New Folder" });
    await userEvent.type(screen.getByRole("textbox", { name: /folder/i }), "Logos");
    await userEvent.click(screen.getByRole("button", { name: /^Create folder$/i }));

    await screen.findByText("Created folder “Logos”.");
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("?folder=n1"));
    expect(screen.getByRole("button", { name: /^Logos/ })).toHaveAttribute("aria-current", "true");
    expect(screen.getByText("1 icon selected")).toBeInTheDocument();
  });

  it("clears the All icons selection when switching directly to a folder", async () => {
    getProject.mockResolvedValue(makeDetail({ id: "p1", name: "Feather", purpose: "sprite" }));
    renderPage();
    await screen.findByRole("button", { name: "Open Alpha" });
    await userEvent.click(screen.getByRole("checkbox", { name: "Select Alpha" }));
    expect(screen.getByText("1 icon selected")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /^UI/ }));

    expect(screen.queryByText("1 icon selected")).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Select Alpha" })).not.toBeChecked();
  });

  it("disables selection in All Icons while keeping a folder-origin selection", async () => {
    getProject.mockResolvedValue(makeDetail({ id: "p1", name: "Feather", purpose: "sprite" }));
    renderPage("/projects/p1?folder=ui");
    await screen.findByRole("button", { name: "Open Alpha" });
    await userEvent.click(screen.getByRole("checkbox", { name: "Select Alpha" }));

    await userEvent.click(screen.getByRole("button", { name: /^All Icons/ }));

    const selectAll = screen.getByRole("checkbox", { name: /Select all 3 icons/i });
    const alpha = screen.getByRole("checkbox", { name: "Select Alpha" });
    expect(screen.getByText("1 icon selected")).toBeInTheDocument();
    expect(selectAll).toBeDisabled();
    expect(alpha).toBeDisabled();
    expect(alpha).not.toBeChecked();

    await userEvent.click(screen.getByRole("button", { name: /^UI/ }));
    expect(screen.getByRole("checkbox", { name: "Select Alpha" })).toBeChecked();
  });

  it("keeps a selection when switching between folders", async () => {
    // The same icons are offered in Arrows too, so the selection can be seen there.
    vi.mocked(iconsApi.listIcons).mockImplementation(async (_id, params = {}) => (params.folderId === "ui" || params.folderId === "arrows" || params.folderId === undefined ? { icons: threeIcons(), total: 3, page: 1, limit: 200 } : { icons: [], total: 0, page: 1, limit: 200 }));
    getProject.mockResolvedValue(makeDetail({ id: "p1", name: "Feather", purpose: "sprite" }));
    renderPage("/projects/p1?folder=ui");
    await screen.findByRole("button", { name: "Open Alpha" });
    await userEvent.click(screen.getByRole("checkbox", { name: "Select Alpha" }));

    await userEvent.click(screen.getByRole("button", { name: /^Arrows/ }));

    expect(screen.getByText("1 icon selected")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Select Alpha" })).toBeChecked();
  });

  it("keeps a folder-origin selection when switching through All icons to another folder", async () => {
    // The same icons are offered in Arrows too, so the selection can be seen there.
    vi.mocked(iconsApi.listIcons).mockImplementation(async (_id, params = {}) => (params.folderId === "ui" || params.folderId === "arrows" || params.folderId === undefined ? { icons: threeIcons(), total: 3, page: 1, limit: 200 } : { icons: [], total: 0, page: 1, limit: 200 }));
    getProject.mockResolvedValue(makeDetail({ id: "p1", name: "Feather", purpose: "sprite" }));
    renderPage("/projects/p1?folder=ui");
    await screen.findByRole("button", { name: "Open Alpha" });
    await userEvent.click(screen.getByRole("checkbox", { name: "Select Alpha" }));

    await userEvent.click(screen.getByRole("button", { name: /^All Icons/ }));
    await userEvent.click(screen.getByRole("button", { name: /^Arrows/ }));

    expect(screen.getByText("1 icon selected")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Select Alpha" })).toBeChecked();
  });

  it("opens the destination folder and clears the selection after moving icons", async () => {
    getProject.mockResolvedValue(makeDetail({ id: "p1", name: "Feather", purpose: "sprite" }));
    vi.mocked(iconsApi.batchMoveIcons).mockResolvedValue({ requested: 1, matched: 1 });
    renderPage();
    await screen.findByRole("button", { name: "Open Alpha" });
    await userEvent.click(screen.getByRole("checkbox", { name: "Select Alpha" }));
    await userEvent.click(screen.getByRole("button", { name: "Move" }));

    const dialog = screen.getByRole("dialog", { name: "Move 1 icon" });
    await userEvent.selectOptions(within(dialog).getByLabelText("Move Into"), "ui");
    await userEvent.click(within(dialog).getByRole("button", { name: "Move" }));

    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("?folder=ui"));
    expect(screen.getByRole("button", { name: /^UI/ })).toHaveAttribute("aria-current", "true");
    expect(screen.queryByText("1 icon selected")).not.toBeInTheDocument();
  });

  it("keeps the selection when the user moves between Trash, Library Settings and the Icons tab without building anything", async () => {
    getProject.mockResolvedValue(makeDetail({ id: "p1", name: "Feather", purpose: "sprite" }));
    renderPage();
    await screen.findByRole("button", { name: "Open Alpha" });
    await userEvent.click(screen.getByRole("checkbox", { name: "Select Alpha" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Select Beta" }));
    expect(screen.getByText("2 icons selected")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("link", { name: /Trash/ }));
    expect(await screen.findByText("The trash is empty.")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("link", { name: "Library Settings" }));
    expect(await screen.findByRole("heading", { name: "Danger zone" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("link", { name: /Icons/ }));
    await screen.findByRole("button", { name: "Open Alpha" });
    expect(screen.getByText("2 icons selected")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Select Alpha" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Select Beta" })).toBeChecked();

    // Clear selection removes the bulk bar and unticks the checkboxes.
    await userEvent.click(screen.getByRole("button", { name: "Clear selection" }));
    expect(screen.queryByText("2 icons selected")).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Select Alpha" })).not.toBeChecked();
  });

  it("shows the Icons selection as the Sprite Builder's 'Selected icons' scope", async () => {
    // Sprite project so the Sprite Builder tab is shown.
    getProject.mockResolvedValue(makeDetail({ id: "p1", name: "Feather", purpose: "sprite" }));
    renderPage();
    await screen.findByRole("button", { name: "Open Alpha" });
    await userEvent.click(screen.getByRole("checkbox", { name: "Select Alpha" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Select Beta" }));

    await userEvent.click(screen.getByRole("link", { name: "Sprite Builder" }));
    await screen.findByRole("region", { name: "1. Scope selection" });
    // The sprite builds itself in the browser as soon as it has the icons; the Icons selection drives the "Chosen" set, so the radio and the symbols match.
    expect(screen.getByRole("radio", { name: "Selected icons (2)" })).toBeChecked();
    expect(await screen.findByText("2 symbols")).toBeInTheDocument();
  });

  it("clears the Icons selection once the Sprite Builder finishes its first build from it", async () => {
    getProject.mockResolvedValue(makeDetail({ id: "p1", name: "Feather", purpose: "sprite" }));
    renderPage();
    await screen.findByRole("button", { name: "Open Alpha" });
    await userEvent.click(screen.getByRole("checkbox", { name: "Select Alpha" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Select Beta" }));

    await userEvent.click(screen.getByRole("link", { name: "Sprite Builder" }));
    await screen.findByRole("region", { name: "1. Scope selection" });
    // Wait for the sprite to build with the selection, then come back to Icons.
    await screen.findByText("2 symbols");
    await userEvent.click(screen.getByRole("link", { name: /Icons/ }));
    await screen.findByRole("button", { name: "Open Alpha" });
    // The selection has been consumed by the build: bulk bar gone, checkboxes empty.
    expect(screen.queryByText("2 icons selected")).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Select Alpha" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Select Beta" })).not.toBeChecked();
  });

  it("shows the Icons selection as the Font Builder's 'Selected icons' scope", async () => {
    getProject.mockResolvedValue(makeDetail({ id: "p1", name: "Feather", purpose: "font" }));
    renderPage();
    await screen.findByRole("button", { name: "Open Alpha" });
    await userEvent.click(screen.getByRole("checkbox", { name: "Select Alpha" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Select Beta" }));

    await userEvent.click(screen.getByRole("link", { name: "Font Builder" }));
    await screen.findByRole("region", { name: "1. Scope selection" });
    expect(screen.getByRole("radio", { name: "Selected icons (2)" })).toBeChecked();
  });

  it("automatically builds from the selected folder when entering Font Builder", async () => {
    fontAutoBuild.enabled = true;
    fontAutoBuild.delayMs = 0;
    renderPage();
    await screen.findByRole("heading", { level: 1, name: "Feather" });

    await userEvent.click(screen.getByRole("button", { name: /^UI/ }));
    await userEvent.click(screen.getByRole("link", { name: "Font Builder" }));

    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/projects/p1/font?folder=ui"));
    await waitFor(() =>
      expect(fontsApi.buildFont).toHaveBeenCalledWith(
        "p1",
        expect.objectContaining({ scope: "folder", folderId: "ui" }),
      ),
    );
  });

  it("automatically builds uncategorized icons when entering Font Builder from the library root", async () => {
    fontAutoBuild.enabled = true;
    fontAutoBuild.delayMs = 0;
    renderPage();
    await screen.findByRole("heading", { level: 1, name: "Feather" });

    await userEvent.click(screen.getByRole("button", { name: /^Uncategorized/ }));
    await userEvent.click(screen.getByRole("link", { name: "Font Builder" }));

    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/projects/p1/font?folder=root"));
    await waitFor(() =>
      expect(fontsApi.buildFont).toHaveBeenCalledWith(
        "p1",
        expect.objectContaining({ scope: "folder", folderId: "root" }),
      ),
    );
  });

  it("clears the Icons selection once the Font Builder finishes its first build from it", async () => {
    getProject.mockResolvedValue(makeDetail({ id: "p1", name: "Feather", purpose: "font" }));
    renderPage();
    await screen.findByRole("button", { name: "Open Alpha" });
    await userEvent.click(screen.getByRole("checkbox", { name: "Select Alpha" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Select Beta" }));

    await userEvent.click(screen.getByRole("link", { name: "Font Builder" }));
    await screen.findByRole("region", { name: "1. Scope selection" });
    // The Font tab builds the font automatically once it has the icons and valid settings. Wait for the server build call, then come back to Icons.
    await waitFor(() => expect(fontsApi.buildFont).toHaveBeenCalled());
    await userEvent.click(screen.getByRole("link", { name: /Icons/ }));
    await screen.findByRole("button", { name: "Open Alpha" });
    expect(screen.queryByText("2 icons selected")).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Select Alpha" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Select Beta" })).not.toBeChecked();
  });

  it("clears the Icons selection once Build font is clicked on the bulk bar and the build finishes", async () => {
    getProject.mockResolvedValue(makeDetail({ id: "p1", name: "Feather", purpose: "font" }));
    renderPage();
    await screen.findByRole("button", { name: "Open Alpha" });
    await userEvent.click(screen.getByRole("checkbox", { name: "Select Alpha" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Select Beta" }));

    await userEvent.click(screen.getByRole("button", { name: "Build font" }));
    await waitFor(() => expect(fontsApi.buildFont).toHaveBeenCalled());
    await screen.findByRole("region", { name: "1. Scope selection" });

    await userEvent.click(screen.getByRole("link", { name: /Icons/ }));
    await screen.findByRole("button", { name: "Open Alpha" });
    expect(screen.queryByText("2 icons selected")).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Select Alpha" })).not.toBeChecked();
  });
});

describe("folder selection", () => {
  it("keeps the selected folder in the address and marks it", async () => {
    renderPage();
    await screen.findByRole("heading", { level: 1 });
    expect(screen.getByRole("button", { name: /^All icons/ })).toHaveAttribute("aria-current", "true");

    await userEvent.click(screen.getByRole("button", { name: /^Arrows/ }));
    expect(screen.getByTestId("where")).toHaveTextContent("/projects/p1?folder=arrows");
    expect(screen.getByRole("button", { name: /^Arrows/ })).toHaveAttribute("aria-current", "true");

    await userEvent.click(screen.getByRole("button", { name: /^Uncategorized/ }));
    expect(screen.getByTestId("where")).toHaveTextContent("?folder=root");

    await userEvent.click(screen.getByRole("button", { name: /^All icons/ }));
    expect(screen.getByTestId("where")).toHaveTextContent(/^\/projects\/p1$/);
  });

  it("opens on the folder named in the address, and falls back to all icons for an unknown one", async () => {
    const { unmount } = renderPage("/projects/p1?folder=ui");
    await screen.findByRole("heading", { level: 1 });
    expect(screen.getByRole("button", { name: /^UI/ })).toHaveAttribute("aria-current", "true");
    unmount();

    renderPage("/projects/p1?folder=gone");
    await screen.findByRole("heading", { level: 1 });
    expect(screen.getByRole("button", { name: /^All icons/ })).toHaveAttribute("aria-current", "true");
  });

  it("uses the library's icon count for All icons and the folder list's count for Uncategorized", async () => {
    renderPage();
    await screen.findByRole("heading", { level: 1 });
    expect(screen.getByRole("button", { name: /^All icons/ })).toHaveTextContent("7");
    expect(screen.getByRole("button", { name: /^Uncategorized/ })).toHaveTextContent("4");
  });

  it("has a folder toggle for small screens that names the current folder", async () => {
    renderPage("/projects/p1?folder=arrows");
    await screen.findByRole("heading", { level: 1 });
    const toggle = screen.getByRole("button", { name: /Folder: UI \/ Arrows/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(document.getElementById("folder-panel")).toHaveClass("hidden");
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById("folder-panel")).toHaveClass("block");
  });
});

describe("folder actions", () => {
  it("moves existing Uncategorized icons into a real folder and clears its custom label", async () => {
    const looseIcons = Array.from({ length: 1001 }, (_, index) => makeIcon({ id: `loose-${index + 1}` }));
    const renamedFolder = makeFolder({ id: "loose-folder", name: "Loose icons", iconCount: looseIcons.length });
    getProject
      .mockResolvedValueOnce(makeDetail({ id: "p1", name: "Feather", iconCount: looseIcons.length, uncategorizedName: "Old loose name" }))
      .mockResolvedValue(makeDetail({ id: "p1", name: "Feather", iconCount: looseIcons.length, uncategorizedName: "" }));
    listFolders
      .mockResolvedValueOnce({ folders: [ui], uncategorizedCount: looseIcons.length })
      .mockResolvedValue({ folders: [ui, renamedFolder], uncategorizedCount: 0 });
    vi.mocked(iconsApi.listIcons).mockImplementation(async (_projectId, params = {}) => {
      if (params.folderId !== "root") return { icons: [], total: 0, page: 1, limit: 200 };
      const page = params.page ?? 1;
      const icons = looseIcons.slice((page - 1) * 1000, page * 1000);
      return { icons, total: looseIcons.length, page, limit: 1000 };
    });
    vi.mocked(foldersApi.createFolder).mockResolvedValue({ id: "loose-folder", projectId: "p1", parentId: null, name: "Loose icons", orderIndex: 2 });
    vi.mocked(iconsApi.batchMoveIcons).mockResolvedValue({ requested: 2, matched: 2 });
    vi.mocked(projectsApi.updateProject).mockResolvedValue(makeDetail({ id: "p1", uncategorizedName: "" }));

    renderPage();
    await screen.findByRole("heading", { level: 1, name: "Feather" });
    await userEvent.click(screen.getByRole("button", { name: "Actions for Old loose name" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    const dialog = screen.getByRole("dialog", { name: "Rename Old loose name" });
    const name = within(dialog).getByLabelText(/Folder Name/);
    expect(name).toHaveValue("Old loose name");
    await userEvent.clear(name);
    await userEvent.type(name, "Loose icons");
    await userEvent.click(within(dialog).getByRole("button", { name: "Rename" }));

    const rootListCalls = vi.mocked(iconsApi.listIcons).mock.calls
      .filter(([, params]) => params?.folderId === "root")
      .map(([, params]) => params);
    expect(rootListCalls).toEqual([
      { folderId: "root", limit: 1000, page: 1, svg: false },
      { folderId: "root", limit: 1000, page: 2, svg: false },
    ]);
    expect(foldersApi.createFolder).toHaveBeenCalledWith("p1", { name: "Loose icons", parentId: null });
    expect(iconsApi.batchMoveIcons).toHaveBeenNthCalledWith(1, "p1", looseIcons.slice(0, 1000).map((icon) => icon.id), "loose-folder");
    expect(iconsApi.batchMoveIcons).toHaveBeenNthCalledWith(2, "p1", ["loose-1001"], "loose-folder");
    expect(projectsApi.updateProject).toHaveBeenCalledWith("p1", { uncategorizedName: "" });
    expect(await screen.findByText(/Renamed Uncategorized to “Loose icons”/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("?folder=loose-folder"));
    expect(screen.getByRole("button", { name: /^Loose icons/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Uncategorized/ })).not.toBeInTheDocument();
  });

  it("creates a folder, reloads the list and says so", async () => {
    vi.mocked(foldersApi.createFolder).mockResolvedValue({ id: "n1", projectId: "p1", parentId: null, name: "Logos", orderIndex: 2 });
    renderPage();
    await screen.findByRole("heading", { level: 1 });
    await userEvent.click(screen.getByRole("button", { name: "New folder" }));
    await userEvent.type(screen.getByLabelText("Folder name"), "Logos");
    await userEvent.click(screen.getByRole("button", { name: "Create folder" }));
    expect(foldersApi.createFolder).toHaveBeenCalledWith("p1", { name: "Logos", parentId: null });
    expect(await screen.findByText("Created folder “Logos”.")).toBeInTheDocument();
    await waitFor(() => expect(listFolders).toHaveBeenCalledTimes(2));
  });

  it("deletes the selected folder, goes back to all icons, and reports how many icons moved", async () => {
    vi.mocked(foldersApi.deleteFolder).mockResolvedValue({ deletedFolders: 2, movedIcons: 3 });
    renderPage("/projects/p1?folder=ui");
    await screen.findByRole("heading", { level: 1 });
    await userEvent.click(screen.getByRole("button", { name: "Actions for folder UI" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete folder" }));
    expect(foldersApi.deleteFolder).toHaveBeenCalledWith("ui");
    expect(await screen.findByText("Deleted “UI”. 3 icons moved to Uncategorized.")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent(/^\/projects\/p1$/));
    await waitFor(() => expect(getProject).toHaveBeenCalledTimes(2));
  });

  it("shows a failed rename inside its dialog", async () => {
    vi.mocked(foldersApi.renameFolder).mockRejectedValue(new ApiError('A folder named "Arrows" already exists here.', 409));
    renderPage();
    await screen.findByRole("heading", { level: 1 });
    await userEvent.click(screen.getByRole("button", { name: "Actions for folder UI" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    await userEvent.click(screen.getByRole("button", { name: "Rename" }));
    expect(await screen.findByText('A folder named "Arrows" already exists here.')).toBeInTheDocument();
  });
});

describe("dropping icons on a folder", () => {
  const drop = (name: RegExp, ids: string[]) => {
    const row = screen.getByRole("button", { name }).parentElement as HTMLElement;
    const dataTransfer = { types: ["application/x-svg-icon-ids"], getData: () => JSON.stringify(ids), dropEffect: "" };
    return import("@testing-library/react").then(({ fireEvent }) => fireEvent.drop(row, { dataTransfer }));
  };

  it("moves them and says how many", async () => {
    vi.mocked(iconsApi.batchMoveIcons).mockResolvedValue({ requested: 2, matched: 2 });
    renderPage();
    await screen.findByRole("heading", { level: 1 });
    await drop(/^UI/, ["a", "b"]);
    expect(iconsApi.batchMoveIcons).toHaveBeenCalledWith("p1", ["a", "b"], "ui");
    expect(await screen.findByText("Moved 2 icons.")).toBeInTheDocument();
  });

  it("reports a failure", async () => {
    vi.mocked(iconsApi.batchMoveIcons).mockRejectedValue(new ApiError("You can only change libraries you own.", 403));
    renderPage();
    await screen.findByRole("heading", { level: 1 });
    await drop(/^Uncategorized/, ["a"]);
    expect(iconsApi.batchMoveIcons).toHaveBeenCalledWith("p1", ["a"], null);
    expect(await screen.findByText("You can only change libraries you own.")).toBeInTheDocument();
  });
});

describe("the library name in the bar", () => {
  it("is 16px, cut off with an ellipsis when long, and never pushes the badges onto another row", async () => {
    getProject.mockResolvedValue(makeDetail({ id: "p1", name: "A very long library name that goes on and on and on (Copy)", purpose: "sprite", visibility: "private" }));
    renderPage();
    const heading = await screen.findByRole("heading", { level: 1 });
    expect(heading).toHaveClass("truncate", "min-w-0", "text-base");
    expect(heading).toHaveAttribute("title", "A very long library name that goes on and on and on (Copy)");
    const badges = screen.getByText("Private").closest("div") as HTMLElement;
    expect(badges).toHaveClass("shrink-0", "flex-nowrap");
    expect(heading.parentElement).not.toHaveClass("flex-wrap");
  });
});
