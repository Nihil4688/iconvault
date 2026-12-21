// Tests for the home screen (the library manager): where each library is listed, Community navigation, groups, search and filters, creating a library, Publish / Move to Draft in the card menu, sharing, the card menu, icon search, and failures.
import { createEvent, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as foldersApi from "../api/folders";
import { ApiError } from "../api/http";
import * as iconsApi from "../api/icons";
import * as projectsApi from "../api/projects";
import * as sharingApi from "../api/sharing";
import type { ProjectSummary } from "../api/types";
import { ToastProvider } from "../context/ToastContext";
import { makeDetail, makeIcon, makeProject, READ_ONLY, SVG_A } from "../test/fixtures";
import DashboardPage from "./DashboardPage";

vi.mock("../context/AuthContext", () => ({ useAuth: () => ({ currentUser: { id: "u1", displayName: "Ada Lovelace", email: "ada@example.com" } }) }));
vi.mock("../api/projects");
vi.mock("../api/icons");
vi.mock("../api/sharing");
vi.mock("../api/folders");

const api = vi.mocked(projectsApi);
const searchIcons = vi.mocked(iconsApi.searchIcons);

const PRODUCT = { id: "g1", name: "Product UI", projectCount: 1, canManage: true };
const EMPTY_GROUP = { id: "g2", name: "Marketing", projectCount: 0, canManage: true };
const BRAND = { id: "g9", name: "Brand Essentials", projectCount: 1, canManage: false };
const other = (over: Partial<ProjectSummary>) => makeProject({ owner: { id: "u2", displayName: "Priya Nair" }, access: READ_ONLY, sharedCount: null, ...over });

function Where() {
  const location = useLocation();
  return <p data-testid="where">{`${location.pathname}${location.search}`}</p>;
}

function renderPage(path = "/dashboard") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ToastProvider>
        <Routes>
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/projects/:id" element={<p>Library page</p>} />
        </Routes>
        <Where />
      </ToastProvider>
    </MemoryRouter>,
  );
}

const where = () => screen.getByTestId("where").textContent;
const nav = () => screen.getByRole("navigation", { name: "Libraries" });
const category = (name: string) => screen.findByRole("region", { name });
const cardOf = (name: string, within_: HTMLElement) => within(within_).getByRole("link", { name }).closest("li") as HTMLElement;

beforeEach(() => {
  vi.resetAllMocks();
  api.listAllProjects.mockResolvedValue([]);
  api.listProjectGroups.mockResolvedValue([]);
  api.updateProject.mockResolvedValue(makeDetail());
  // The Share box has its own tests; here it stays loading.
  vi.mocked(sharingApi.getSharing).mockReturnValue(new Promise(() => {}));
  searchIcons.mockResolvedValue({ icons: [], total: 0, page: 1, limit: 24 });
});

describe("where libraries are listed", () => {
  it("puts own, shared and Sync Community libraries into their categories, and leaves out other people's private ones", async () => {
    api.listAllProjects.mockResolvedValue([
      makeProject({ name: "Core" }),
      other({ name: "Logos", sharedWithMe: true }),
      other({ name: "Team Set", visibility: "organization" }),
      other({ name: "Outline", visibility: "organization" }),
      // Only admins receive these.
      other({ name: "Secret" }),
    ]);
    renderPage();
    const mine = await category("My libraries");
    expect(within(mine).getByRole("heading", { level: 2, name: "My libraries" })).toBeInTheDocument();
    expect(within(mine).getAllByRole("link").map((link) => link.textContent)).toEqual(["Core"]);
    expect(within(await category("Shared")).getAllByRole("link").map((link) => link.textContent)).toEqual(["Logos"]);
    // Sync Community libraries, and any still public from before, are in Community.
    expect(within(await category("Community")).getAllByRole("link").map((link) => link.textContent).sort()).toEqual(["Outline", "Team Set"]);
    expect(screen.queryByText("Secret")).not.toBeInTheDocument();
    expect(within(nav()).getByRole("button", { name: "Shared 1" })).toBeInTheDocument();
  });

  it("lists a Sync Community library of one's own in My libraries and in Community, but counts it once", async () => {
    api.listAllProjects.mockResolvedValue([makeProject({ name: "Glyphs", visibility: "organization" })]);
    renderPage();
    const mine = await category("My libraries");
    const community = await category("Community");
    // The library appears once in each category; the sidebar also links to it directly.
    expect(within(mine).getAllByRole("link", { name: "Glyphs" })).toHaveLength(1);
    expect(within(community).getAllByRole("link", { name: "Glyphs" })).toHaveLength(1);
    expect(within(cardOf("Glyphs", community)).getByText("My library")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "All 1" })).toBeInTheDocument();
  });

  it("separates the sidebar sections, puts General first, and lists your Community libraries before others", async () => {
    api.listProjectGroups.mockResolvedValue([PRODUCT]);
    api.listAllProjects.mockResolvedValue([
      makeProject({ id: "loose", name: "Loose" }),
      makeProject({ id: "grouped", name: "Grouped", groupId: "g1" }),
      makeProject({ id: "mine-public", name: "Zebra Mine", visibility: "organization" }),
      makeProject({ id: "mine-public-2", name: "Yours Too", visibility: "organization" }),
      other({ id: "team-public", name: "Alpha Team", visibility: "organization" }),
      other({ id: "team-public-2", name: "Beta Team", visibility: "organization" }),
    ]);
    renderPage();

    const sidebar = await screen.findByRole("navigation", { name: "Libraries" });
    const dividers = within(sidebar).getAllByRole("separator");
    expect(dividers).toHaveLength(3);
    expect(dividers[0]?.parentElement?.nextElementSibling).toContainElement(within(sidebar).getByRole("button", { name: /^My libraries/ }));
    expect(dividers[1]?.parentElement?.nextElementSibling).toContainElement(within(sidebar).getByRole("button", { name: /^Shared/ }));
    expect(dividers[2]?.parentElement?.nextElementSibling).toContainElement(within(sidebar).getByRole("button", { name: /^Community/ }));

    const groupButtons = within(sidebar).getAllByRole("button");
    const general = within(sidebar).getByRole("button", { name: "General 3" });
    const productUi = within(sidebar).getByRole("button", { name: "Product UI 1" });
    expect(groupButtons.indexOf(general)).toBeLessThan(groupButtons.indexOf(productUi));

    const communityProjects = within(sidebar).getAllByRole("link");
    expect(communityProjects.map((link) => link.textContent?.trim())).toEqual(["Yours Too", "Zebra Mine", "Alpha Team", "Beta Team"]);
    expect(sidebar.textContent?.indexOf("Owned by me")).toBeLessThan(sidebar.textContent?.indexOf("Yours Too"));
    expect(sidebar.textContent?.indexOf("Zebra Mine")).toBeLessThan(sidebar.textContent?.indexOf("Owned by others"));
    expect(within(sidebar).getByRole("button", { name: "Hide libraries owned by me" })).toHaveAttribute("aria-expanded", "true");
    expect(within(sidebar).getByRole("button", { name: "Hide libraries owned by others" })).toHaveAttribute("aria-expanded", "true");
  });

  it("collapses Community libraries owned by me and others independently", async () => {
    api.listAllProjects.mockResolvedValue([
      makeProject({ id: "mine-public", name: "My library", visibility: "organization" }),
      other({ id: "team-public", name: "Team library", visibility: "organization" }),
    ]);
    renderPage();

    const sidebar = await screen.findByRole("navigation", { name: "Libraries" });
    await userEvent.click(within(sidebar).getByRole("button", { name: "Hide libraries owned by me" }));
    expect(within(sidebar).getByRole("button", { name: "Show libraries owned by me" })).toHaveAttribute("aria-expanded", "false");
    expect(within(sidebar).queryByRole("link", { name: "My library" })).not.toBeInTheDocument();
    expect(within(sidebar).getByRole("link", { name: "Team library" })).toBeInTheDocument();

    await userEvent.click(within(sidebar).getByRole("button", { name: "Hide libraries owned by others" }));
    expect(within(sidebar).getByRole("button", { name: "Show libraries owned by others" })).toHaveAttribute("aria-expanded", "false");
    expect(within(sidebar).getByRole("button", { name: "Show libraries owned by me" })).toBeInTheDocument();
    expect(within(sidebar).queryByRole("link", { name: "Team library" })).not.toBeInTheDocument();
  });

  it("goes to a category and to a group from the sidebar, and keeps the place in the address", async () => {
    api.listProjectGroups.mockResolvedValue([PRODUCT, EMPTY_GROUP]);
    api.listAllProjects.mockResolvedValue([makeProject({ name: "Core", groupId: "g1" }), makeProject({ name: "Loose" }), other({ name: "Outline", visibility: "organization" })]);
    renderPage();
    await userEvent.click(await within(nav()).findByRole("button", { name: "My libraries 2" }));
    await waitFor(() => expect(where()).toBe("/dashboard?tab=mine"));
    expect(screen.getByRole("heading", { level: 1, name: "My libraries" })).toBeInTheDocument();
    const mine = await category("My libraries");
    expect(within(mine).queryByRole("heading", { level: 2, name: "My libraries" })).not.toBeInTheDocument();
    expect(within(mine).getByRole("button", { name: "Product UI 1" })).toBeInTheDocument();
    expect(within(mine).queryByRole("link", { name: "Outline" })).not.toBeInTheDocument();
    await userEvent.click(within(nav()).getByRole("button", { name: "Product UI 1" }));
    expect(where()).toBe("/dashboard?tab=mine&group=g1");
    expect(screen.getByRole("heading", { level: 1, name: "My libraries / Product UI" })).toBeInTheDocument();
    const selectedGroup = await category("My libraries");
    expect(within(selectedGroup).getByRole("link", { name: "Core" })).toBeInTheDocument();
    expect(within(selectedGroup).queryByRole("button", { name: "Product UI 1" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Loose" })).not.toBeInTheDocument();
  });

  it("keeps the results container left-aligned while retaining its maximum width", async () => {
    api.listAllProjects.mockResolvedValue([makeProject({ name: "Core" })]);
    renderPage();
    const results = await category("My libraries");
    const content = results.parentElement?.parentElement?.firstElementChild as HTMLElement;
    expect(content).toHaveClass("max-w-7xl");
    expect(content).not.toHaveClass("mx-auto");
  });

  it("shows the owner's empty groups, but not while a filter is on", async () => {
    api.listProjectGroups.mockResolvedValue([EMPTY_GROUP]);
    renderPage();
    expect(await screen.findByText("Empty group. Drag a library here, or create one and pick this group.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Font 0" }));
    expect(screen.queryByText(/Empty group/)).not.toBeInTheDocument();
  });

  it("names other people's groups in Shared", async () => {
    api.listProjectGroups.mockResolvedValue([BRAND]);
    api.listAllProjects.mockResolvedValue([other({ name: "Logos", groupId: "g9", sharedWithMe: true })]);
    renderPage();
    expect(within(await category("Shared")).getByRole("button", { name: "Brand Essentials 1" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "More options for Brand Essentials" })).not.toBeInTheDocument();
  });

  it("shows seven cards and a tile for the rest, opens the group, and loads more in steps of 24", async () => {
    api.listProjectGroups.mockResolvedValue([PRODUCT]);
    api.listAllProjects.mockResolvedValue(Array.from({ length: 30 }, () => makeProject({ groupId: "g1" })));
    renderPage();
    const mine = await category("My libraries");
    expect(within(mine).getAllByRole("link")).toHaveLength(7);
    expect(within(mine).getByRole("button", { name: /\+23/ })).toBeInTheDocument();
    await userEvent.click(within(mine).getByRole("button", { name: "View all 30 in Product UI" }));
    expect(screen.getAllByRole("link")).toHaveLength(24);
    await userEvent.click(screen.getByRole("button", { name: "Load 6 more" }));
    expect(screen.getAllByRole("link")).toHaveLength(30);
    expect(screen.queryByRole("button", { name: /^Load/ })).not.toBeInTheDocument();
  });

  it("shows the eighth card itself rather than a tile for one", async () => {
    api.listAllProjects.mockResolvedValue(Array.from({ length: 8 }, () => makeProject()));
    renderPage();
    expect(within(await category("My libraries")).getAllByRole("link")).toHaveLength(8);
    expect(screen.queryByRole("button", { name: /View all/ })).not.toBeInTheDocument();
  });

  it("closes and opens a group", async () => {
    api.listAllProjects.mockResolvedValue([makeProject({ name: "Core" })]);
    renderPage();
    const toggle = within(await category("My libraries")).getByRole("button", { name: "General 1" });
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("link", { name: "Core" })).not.toBeInTheDocument();
  });

  it("offers to create the first library when there is none", async () => {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Create a library" }));
    expect(screen.getByRole("dialog", { name: "New library" })).toBeInTheDocument();
  });

  it("shows an error with a retry that loads again", async () => {
    api.listAllProjects.mockRejectedValueOnce(new ApiError("The server is down.", 500));
    renderPage();
    expect(await screen.findByText("The server is down.")).toBeInTheDocument();
    api.listAllProjects.mockResolvedValue([makeProject({ name: "Core" })]);
    await userEvent.click(screen.getByRole("button", { name: "Try Again" }));
    expect(await screen.findByRole("link", { name: "Core" })).toBeInTheDocument();
  });
});

describe("the card", () => {
  it("keeps the community heading on one line beside a compact toolbar", async () => {
    renderPage("/dashboard?tab=community");

    const toolbar = await screen.findByRole("region", { name: "Library filters" });
    const heading = within(toolbar).getByRole("heading", { name: "Community" });
    expect(heading.parentElement).toHaveClass("min-w-[18rem]");
    expect(within(toolbar).getByText("Libraries shared with Sync Community, view only.")).toHaveClass("whitespace-nowrap");
    expect(toolbar).toHaveClass("gap-x-6");

    const controls = within(toolbar).getByRole("group", { name: "Library toolbar controls" });
    expect(controls).toHaveClass("gap-2");
    expect(within(controls).getByRole("searchbox", { name: "Search libraries and icons" }).parentElement).toHaveClass("min-w-52");
  });

  it("keeps New library inside the non-wrapping toolbar controls", async () => {
    renderPage();

    const toolbar = await screen.findByRole("region", { name: "Library filters" });
    const controls = within(toolbar).getByRole("group", { name: "Library toolbar controls" });
    expect(controls).toHaveClass("flex-nowrap");
    expect(within(controls).getByRole("button", { name: "New library" })).toBeInTheDocument();
  });

  it("uses compact search text and aligned count badges in the toolbar", async () => {
    api.listAllProjects.mockResolvedValue([
      makeProject({ id: "sprite", purpose: "sprite" }),
      makeProject({ id: "font", purpose: "font" }),
    ]);
    renderPage();

    const toolbar = await screen.findByRole("region", { name: "Library filters" });
    const controls = within(toolbar).getByRole("group", { name: "Library toolbar controls" });
    expect(within(controls).getByRole("searchbox", { name: "Search libraries and icons" })).toHaveClass("text-xs");
    const filters = within(controls).getByRole("group", { name: "Filter by type" });
    const spriteFilter = within(filters).getByRole("button", { name: "SVG Sprite 1" });
    expect(within(spriteFilter).getByText("1")).toHaveClass("inline-flex", "items-center", "rounded-full");
  });

  it("shows icons, count and who can open it", async () => {
    api.listAllProjects.mockResolvedValue([
      makeProject({ name: "Alone", iconCount: 1, sampleIcons: [{ id: "s1", name: "a", svg: SVG_A }] }),
      makeProject({ name: "Team", sharedCount: 3, purpose: "font", iconCount: 12, description: "Glyphs for the team site" }),
      makeProject({ name: "Org", visibility: "organization" }),
      makeProject({ name: "Draft one", isArchived: true }),
    ]);
    renderPage();
    const mine = await category("My libraries");
    expect(cardOf("Alone", mine)).toHaveTextContent("Updated");
    expect(cardOf("Alone", mine)).not.toHaveTextContent(/\d+ icons?\b/);
    expect(cardOf("Alone", mine)).toHaveTextContent("Only you");
    expect(cardOf("Team", mine)).toHaveTextContent("Glyphs for the team site");
    expect(cardOf("Alone", mine)).toHaveTextContent("No description");
    expect(cardOf("Team", mine)).not.toHaveTextContent("12 glyphs");
    expect(cardOf("Team", mine)).toHaveTextContent("Shared with 3 people");
    expect(cardOf("Team", mine)).toHaveTextContent("Nothing added yet");
    expect(cardOf("Org", mine)).toHaveTextContent("Sync Community · view only");
    expect(within(cardOf("Draft one", mine)).getByText("Draft")).toBeInTheDocument();
    expect(within(cardOf("Draft one", mine)).queryByRole("button", { name: /^Share/ })).not.toBeInTheDocument();
  });

  it("has no Draft / Published switch on the card; Edit in Draft hides a Community library and opens it", async () => {
    api.listAllProjects.mockResolvedValue([makeProject({ id: "p1", name: "Glyphs", visibility: "organization" }), makeProject({ id: "p2", name: "Sketch", isArchived: true })]);
    renderPage("/dashboard?tab=community");
    // A Community library appears once here, with the same actions as its other cards.
    const actions = (await screen.findAllByRole("button", { name: "Actions for Glyphs" }))[0]!;
    expect(screen.queryByRole("group", { name: /^Status of/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Published" })).not.toBeInTheDocument();
    await userEvent.click(actions);
    expect(screen.queryByRole("menuitem", { name: /Publish$/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("menuitem", { name: /Edit in Draft/ }));
    expect(api.updateProject).toHaveBeenCalledWith("p1", { isArchived: true });
    expect(await screen.findByText("“Glyphs” is a draft: hidden from Sync Community until you publish it.")).toBeInTheDocument();
    expect(await screen.findByText("Library page")).toBeInTheDocument();
    expect(where()).toBe("/projects/p1");
  });

  it("opens the Share box from the card", async () => {
    api.listAllProjects.mockResolvedValue([makeProject({ id: "p1", name: "Core" })]);
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Share Core" }));
    expect(screen.getByRole("dialog", { name: "Share library" })).toBeInTheDocument();
    expect(sharingApi.getSharing).toHaveBeenCalledWith("p1");
  });

  it("offers every action on an own library, and only Save as on someone else's", async () => {
    api.listAllProjects.mockResolvedValue([makeProject({ name: "Core" }), makeProject({ name: "Sketch", visibility: "organization", isArchived: true }), other({ name: "Outline", visibility: "organization" })]);
    renderPage();
    const labels = async (name: string) => {
      // A Community library of one's own has two cards on Home (My libraries and Community); their menus are the same.
      await userEvent.click((await screen.findAllByRole("button", { name: `Actions for ${name}` }))[0]!);
      const found = screen.getAllByRole("menuitem").map((item) => item.textContent);
      await userEvent.keyboard("{Escape}");
      return found;
    };
    // A private library has no Draft; a Community one has Edit in Draft, or Publish when it is a draft.
    expect(await labels("Core")).toEqual(["Edit Details", "Save as", "Share with Sync Community", "Delete"]);
    expect(await labels("Sketch")).toEqual(["Edit Details", "Save as", "Publish", "Delete"]);
    expect(await labels("Outline")).toEqual(["Save as"]);
  });

  it("saves a named copy from the card menu and keeps the dialog open when the name is taken", async () => {
    api.listAllProjects.mockResolvedValue([makeProject({ id: "source", name: "Core" })]);
    api.duplicateProject.mockRejectedValueOnce(new ApiError('Project name "Brand New" already exists.', 409)).mockResolvedValue(makeDetail({ id: "copy", name: "Brand New" }));
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: "Actions for Core" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Save as" }));
    const dialog = screen.getByRole("dialog", { name: "Save project as" });
    const name = within(dialog).getByRole("textbox", { name: /^Project name/ });
    expect(name).toHaveValue("Core (Copy)");

    await userEvent.clear(name);
    await userEvent.type(name, "Brand New");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save as" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("already exists");
    expect(dialog).toBeInTheDocument();

    await userEvent.clear(name);
    await userEvent.type(name, "New brand");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save as" }));
    expect(api.duplicateProject).toHaveBeenLastCalledWith("source", "New brand");
    expect(await screen.findByText("Created “Brand New”.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Save project as" })).not.toBeInTheDocument();
  });

  it("shows all Community libraries as standalone cards and tags your own", async () => {
    api.listProjectGroups.mockResolvedValue([BRAND]);
    api.listAllProjects.mockResolvedValue([
      makeProject({ id: "m1", name: "Payment marks", visibility: "organization", groupId: "g9" }),
      makeProject({ id: "m3", name: "Private work" }),
      other({ id: "o1", name: "Logo Kit", visibility: "organization", groupId: "g9" }),
    ]);
    renderPage("/dashboard?tab=community");
    const section = await screen.findByRole("region", { name: "Community" });
    expect(within(section).queryByRole("heading", { level: 3 })).not.toBeInTheDocument();
    expect(within(section).getByRole("button", { name: "Actions for Payment marks" })).toBeInTheDocument();
    expect(within(cardOf("Payment marks", section)).getByText("My library")).toBeInTheDocument();
    expect(within(cardOf("Logo Kit", section)).queryByText("My library")).not.toBeInTheDocument();
    expect(within(section).getByRole("button", { name: "Actions for Logo Kit" })).toBeInTheDocument();
    expect(within(section).queryByRole("button", { name: "Actions for Private work" })).not.toBeInTheDocument();
  });

  it("lists Community libraries directly in the sidebar and opens the selected library", async () => {
    api.listProjectGroups.mockResolvedValue([BRAND]);
    api.listAllProjects.mockResolvedValue([
      makeProject({ id: "m1", name: "Payment marks", visibility: "organization", groupId: "g9" }),
      makeProject({ id: "m2", name: "Arrows", visibility: "organization", isArchived: true }),
      makeProject({ id: "m3", name: "Private work" }),
      other({ id: "o1", name: "Logo Kit", visibility: "organization", groupId: "g9" }),
    ]);
    renderPage();
    const sidebar = await screen.findByRole("navigation", { name: "Libraries" });
    expect(within(sidebar).queryByRole("button", { name: /^My projects/ })).not.toBeInTheDocument();
    // Its group remains available in My libraries; Community itself lists the libraries directly.
    expect(within(sidebar).getByRole("button", { name: "Brand Essentials 1" })).toBeInTheDocument();
    expect(within(sidebar).getByRole("link", { name: "Payment marks" })).toHaveAttribute("href", "/projects/m1");
    expect(within(sidebar).getByRole("link", { name: "Logo Kit" })).toHaveAttribute("href", "/projects/o1");
    expect(within(sidebar).queryByRole("link", { name: "Private work" })).not.toBeInTheDocument();
    await userEvent.click(within(sidebar).getByRole("link", { name: "Logo Kit" }));
    expect(where()).toBe("/projects/o1");
    expect(screen.getByText("Library page")).toBeInTheDocument();
  });

  it("uses a dark blue count badge with white text on the selected category", async () => {
    api.listAllProjects.mockResolvedValue([makeProject({ id: "p1", name: "Core" })]);
    renderPage("/dashboard?tab=mine");

    const mine = await screen.findByRole("button", { name: "My libraries 1" });
    expect(within(mine).getByText("1")).toHaveClass("bg-blue-700", "text-white");
  });

  it("folds a sidebar section's groups away with its arrow, remembers it, and shows each count in a circle", async () => {
    window.localStorage.removeItem("libraryNav:collapsed");
    api.listProjectGroups.mockResolvedValue([{ id: "g1", name: "Brand", projectCount: 1, canManage: true }]);
    api.listAllProjects.mockResolvedValue([makeProject({ id: "p1", name: "Core", groupId: "g1" })]);
    const { unmount } = renderPage();
    const nav = await screen.findByRole("navigation", { name: "Libraries" });
    await within(nav).findByRole("button", { name: /^Brand/ });
    const mine = within(nav).getByRole("button", { name: "My libraries 1" });
    expect(within(mine).getByText("1")).toHaveClass("rounded-full");

    const arrow = within(nav).getByRole("button", { name: "Hide the groups in My libraries" });
    expect(arrow).toHaveAttribute("aria-expanded", "true");
    await userEvent.click(arrow);
    expect(within(nav).queryByRole("button", { name: /^Brand/ })).not.toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: "New group" })).toBeInTheDocument();
    const [homeDivider, mineDivider, sharedDivider] = within(nav).getAllByRole("separator");
    expect(homeDivider.parentElement?.nextElementSibling).toContainElement(within(nav).getByRole("button", { name: /^My libraries/ }));
    expect(mineDivider).toHaveAttribute("aria-orientation", "horizontal");
    expect(mineDivider).toHaveClass("border-t", "border-border");
    expect(mineDivider.parentElement).toContainElement(within(nav).getByRole("button", { name: "New group" }));
    expect(mineDivider.parentElement?.nextElementSibling).toContainElement(within(nav).getByRole("button", { name: /^Shared/ }));
    expect(sharedDivider.parentElement?.nextElementSibling).toContainElement(within(nav).getByRole("button", { name: /^Community/ }));
    expect(within(nav).getByRole("button", { name: "Show the groups in My libraries" })).toHaveAttribute("aria-expanded", "false");
    // Other sections stay open, and the section itself can still be opened.
    expect(within(nav).getByRole("button", { name: "Hide the projects in Community" })).toBeInTheDocument();

    unmount();
    renderPage();
    const again = await screen.findByRole("navigation", { name: "Libraries" });
    await userEvent.click(await within(again).findByRole("button", { name: "Show the groups in My libraries" }));
    expect(await within(again).findByRole("button", { name: /^Brand/ })).toBeInTheDocument();
    window.localStorage.removeItem("libraryNav:collapsed");
  });

  it("shares a library with Sync Community without asking for a Community group", async () => {
    api.listAllProjects.mockResolvedValue([makeProject({ id: "p1", name: "Core" })]);
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Actions for Core" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Share with Sync Community" }));
    expect(screen.queryByRole("combobox", { name: /^Community group/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Share" }));
    expect(api.updateProject).toHaveBeenCalledWith("p1", { visibility: "organization" });
    expect(await screen.findByText("“Core” is now in Sync Community.")).toBeInTheDocument();
  });

  it("does not ask for a group when making a library private", async () => {
    api.listAllProjects.mockResolvedValue([makeProject({ id: "p1", name: "Core", visibility: "organization" })]);
    renderPage();
    // A public library of yours shows under My libraries and Community on Home.
    await userEvent.click((await screen.findAllByRole("button", { name: "Actions for Core" }))[0]!);
    await userEvent.click(screen.getByRole("menuitem", { name: "Make Private" }));
    expect(screen.queryByRole("combobox", { name: /^Community group/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Make Private" }));
    expect(api.updateProject).toHaveBeenCalledWith("p1", { visibility: "private" });
    expect(await screen.findByText("“Core” is now private.")).toBeInTheDocument();
  });

  it("asks before sharing a library with Sync Community, and before deleting it", async () => {
    api.listAllProjects.mockResolvedValue([makeProject({ id: "p1", name: "Core" })]);
    api.deleteProject.mockResolvedValue({ deletedIcons: 0, deletedFolders: 0 });
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Actions for Core" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Share with Sync Community" }));
    expect(api.updateProject).not.toHaveBeenCalled();
    expect(screen.queryByRole("combobox", { name: /^Community group/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Share" }));
    expect(api.updateProject).toHaveBeenCalledWith("p1", { visibility: "organization" });
    expect(await screen.findByText("“Core” is now in Sync Community.")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Actions for Core" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(api.deleteProject).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Delete library" }));
    expect(api.deleteProject).toHaveBeenCalledWith("p1");
  });

  it("edits details without sending the type", async () => {
    api.listAllProjects.mockResolvedValue([makeProject({ id: "p1", name: "Core" })]);
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Actions for Core" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Edit Details" }));
    const dialog = screen.getByRole("dialog", { name: "Edit library" });
    await userEvent.type(within(dialog).getByRole("textbox", { name: /Description/ }), "Main set");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save Changes" }));
    expect(api.updateProject).toHaveBeenCalledWith("p1", { name: "Core", description: "Main set", prefix: "icon", color: "#2563eb", visibility: "private" });
  });
});

describe("search and filters", () => {
  beforeEach(() => {
    api.listAllProjects.mockResolvedValue([makeProject({ name: "Arrows", iconCount: 2, updatedAt: "2026-10-02T00:00:00.000Z" }), makeProject({ name: "Badges", purpose: "font", iconCount: 9, updatedAt: "2026-10-01T00:00:00.000Z" }), makeProject({ name: "Camera", isArchived: true, updatedAt: "2026-10-03T00:00:00.000Z" })]);
  });
  const names = () => screen.queryAllByRole("link").map((link) => link.textContent);

  it("narrows by name while typing, and says when nothing matches", async () => {
    renderPage();
    await screen.findByRole("link", { name: "Arrows" });
    const box = screen.getByRole("searchbox", { name: "Search libraries and icons" });
    await userEvent.type(box, "b");
    expect(names()).toEqual(["Badges"]);
    expect(searchIcons).not.toHaveBeenCalled();
    await userEvent.type(box, "zz");
    expect(await screen.findByText("Nothing matches that search. Try another name.")).toBeInTheDocument();
  });

  it("filters by type and status and sorts, kept in the address", async () => {
    renderPage();
    await screen.findByRole("link", { name: "Arrows" });
    expect(names()).toEqual(["Camera", "Arrows", "Badges"]);
    await userEvent.click(screen.getByRole("button", { name: "Font 1" }));
    expect(names()).toEqual(["Badges"]);
    expect(where()).toBe("/dashboard?type=font");
    await userEvent.click(screen.getByRole("button", { name: "All 3" }));
    await userEvent.click(screen.getByRole("button", { name: /^Status/ }));
    await userEvent.click(screen.getByRole("menuitemradio", { name: "Draft" }));
    expect(names()).toEqual(["Camera"]);
    await userEvent.click(screen.getByRole("button", { name: /^Status/ }));
    await userEvent.click(screen.getByRole("menuitemradio", { name: "Draft and Published" }));
    await userEvent.click(screen.getByRole("button", { name: /^Sort By/ }));
    await userEvent.click(screen.getByRole("menuitemradio", { name: "Icon Count" }));
    expect(names()).toEqual(["Badges", "Arrows", "Camera"]);
    expect(where()).toBe("/dashboard?sort=icons");
  });

  it("also finds icons, which can be copied, and then does not say nothing matches", async () => {
    vi.mocked(foldersApi.listFolders).mockResolvedValue({ folders: [], uncategorizedCount: 0 });
    api.listProjects.mockResolvedValue({ projects: [makeProject({ name: "Arrows" })], total: 1, page: 1, limit: 100 });
    searchIcons.mockResolvedValue({ icons: [{ ...makeIcon({ name: "zebra" }), project: { id: "p9", name: "Animals", prefix: "a", color: "#2563eb", visibility: "organization", purpose: "sprite" } }], total: 1, page: 1, limit: 24 });
    renderPage();
    await userEvent.type(await screen.findByRole("searchbox"), "zebra");
    await userEvent.click(await screen.findByRole("button", { name: "Copy zebra to a Library" }));
    expect(screen.queryByText(/Nothing matches/)).not.toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    // Drafts are offered too: every new library starts as one.
    expect(api.listProjects).toHaveBeenCalledWith(expect.objectContaining({ scope: "mine", status: "all" }));
  });
});

describe("creating a library", () => {
  async function openDialog() {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "New library" }));
    return screen.getByRole("dialog", { name: "New library" });
  }

  it("needs a name, then creates a published private library with its details in the chosen group", async () => {
    api.listProjectGroups.mockResolvedValue([PRODUCT, BRAND]);
    api.createProject.mockResolvedValue(makeDetail({ id: "new1", name: "Checkout icons", groupId: "g1" }));
    const dialog = await openDialog();
    expect(within(dialog).getByRole("button", { name: "Create library" })).toBeDisabled();
    const group = within(dialog).getByRole("combobox", { name: "Group" });
    await waitFor(() => expect(within(group).getAllByRole("option").map((option) => option.textContent)).toEqual(["General", "Product UI"]));
    await userEvent.type(within(dialog).getByRole("textbox", { name: /^Name/ }), " Checkout icons ");
    expect(within(dialog).getByRole("textbox", { name: /^Prefix/ })).toHaveValue("checkout-i");
    await userEvent.type(within(dialog).getByRole("textbox", { name: "Description" }), "Cart and payment");
    await userEvent.click(within(dialog).getByRole("radio", { name: "Purple" }));
    await userEvent.click(within(dialog).getByRole("button", { name: /^Font/ }));
    await userEvent.selectOptions(group, "Product UI");
    await userEvent.click(within(dialog).getByRole("button", { name: "Create library" }));
    expect(api.createProject).toHaveBeenCalledWith({ name: "Checkout icons", description: "Cart and payment", prefix: "checkout-i", color: "#7c3aed", purpose: "font", visibility: "private", groupId: "g1" });
    expect(await screen.findByText("Created “Checkout icons” in “Product UI”.")).toBeInTheDocument();
    await waitFor(() => expect(where()).toBe("/dashboard?tab=mine&group=g1"));
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByText("Library page")).toBeInTheDocument();
  });

  it("starts in the group being looked at, then opens that group and points at the new library", async () => {
    api.listProjectGroups.mockResolvedValue([PRODUCT, BRAND]);
    const made = makeProject({ id: "new2", name: "Payment marks", groupId: "g1", isArchived: true });
    api.listAllProjects.mockResolvedValueOnce([makeProject({ id: "p1", name: "Old one", groupId: "g1" })]).mockResolvedValue([made, makeProject({ id: "p1", name: "Old one", groupId: "g1" })]);
    api.createProject.mockResolvedValue(makeDetail({ id: "new2", name: "Payment marks", groupId: "g1" }));
    renderPage("/dashboard?tab=mine&group=g1&type=font&status=active");
    await userEvent.click(await screen.findByRole("button", { name: "New library" }));
    const dialog = screen.getByRole("dialog", { name: "New library" });
    await waitFor(() => expect(within(dialog).getByRole("combobox", { name: "Group" })).toHaveValue("g1"));
    await userEvent.type(within(dialog).getByRole("textbox", { name: /^Name/ }), "Payment marks");
    await userEvent.click(within(dialog).getByRole("button", { name: "Create library" }));
    expect(api.createProject).toHaveBeenCalledWith(expect.objectContaining({ groupId: "g1" }));
    // Filters that could hide it are cleared.
    await waitFor(() => expect(where()).toBe("/dashboard?tab=mine&group=g1"));
    const card = await screen.findByRole("link", { name: "Payment marks" });
    await waitFor(() => expect(card.closest("li")).toHaveAttribute("aria-current", "true"));
    expect(card.closest("li")).toHaveClass("ring-2");
  });

  it("goes to General after creating a library in no group", async () => {
    api.createProject.mockResolvedValue(makeDetail({ id: "new3", name: "Loose", groupId: null }));
    const dialog = await openDialog();
    await userEvent.type(within(dialog).getByRole("textbox", { name: /^Name/ }), "Loose");
    await userEvent.click(within(dialog).getByRole("button", { name: "Create library" }));
    expect(await screen.findByText("Created “Loose” in General.")).toBeInTheDocument();
    await waitFor(() => expect(where()).toBe("/dashboard?tab=mine&group=general"));
  });

  it("checks the prefix and warns about a name already in use", async () => {
    api.listAllProjects.mockResolvedValue([makeProject({ name: "Core" })]);
    const dialog = await openDialog();
    const name = within(dialog).getByRole("textbox", { name: /^Name/ });
    await userEvent.type(name, "core");
    expect(await within(dialog).findByText("You already have a library called “Core”.")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Create library" })).toBeDisabled();
    await userEvent.type(name, " 2");
    const prefix = within(dialog).getByRole("textbox", { name: /^Prefix/ });
    await userEvent.clear(prefix);
    await userEvent.type(prefix, "Bad prefix!");
    await userEvent.click(within(dialog).getByRole("button", { name: "Create library" }));
    expect(within(dialog).getByText("Use 1 to 20 lowercase letters, digits, - or _.")).toBeInTheDocument();
    expect(api.createProject).not.toHaveBeenCalled();
  });

  it("makes a new group with the + button and picks it", async () => {
    api.createProjectGroup.mockRejectedValueOnce(new ApiError('Group name "Checkout" already exists.', 409)).mockResolvedValue({ id: "g5", name: "Checkout 2", projectCount: 0, canManage: true });
    api.createProject.mockResolvedValue(makeDetail({ name: "Cart" }));
    const dialog = await openDialog();
    await userEvent.type(within(dialog).getByRole("textbox", { name: /^Name/ }), "Cart");
    await userEvent.click(within(dialog).getByRole("button", { name: "New group" }));
    expect(within(dialog).getByRole("button", { name: "Create library" })).toBeDisabled();
    const field = within(dialog).getByRole("textbox", { name: "New group name" });
    await userEvent.type(field, "Checkout{Enter}");
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("already exists");
    await userEvent.type(field, " 2{Enter}");
    await waitFor(() => expect(within(dialog).getByRole("combobox", { name: "Group" })).toHaveValue("g5"));
    expect(within(dialog).queryByRole("textbox", { name: "New group name" })).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Create library" }));
    expect(api.createProject).toHaveBeenCalledWith(expect.objectContaining({ name: "Cart", groupId: "g5" }));
    expect(api.createProjectGroup).toHaveBeenCalledTimes(2);
  });

  it("Escape closes only the new group field", async () => {
    const dialog = await openDialog();
    await userEvent.click(within(dialog).getByRole("button", { name: "New group" }));
    await userEvent.type(within(dialog).getByRole("textbox", { name: "New group name" }), "Temp{Escape}");
    expect(within(dialog).queryByRole("textbox", { name: "New group name" })).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "New library" })).toBeInTheDocument();
    expect(api.createProjectGroup).not.toHaveBeenCalled();
  });
});

describe("groups", () => {
  it("creates a group from a dialog and shows why it was refused", async () => {
    api.createProjectGroup.mockRejectedValueOnce(new ApiError('Group name "Icons" already exists.', 409)).mockResolvedValue({ id: "g5", name: "Icons 2", projectCount: 0, canManage: true });
    renderPage("/dashboard?tab=community");
    await userEvent.click(within(nav()).getByRole("button", { name: "New group" }));
    const dialog = screen.getByRole("dialog", { name: "New group" });
    const field = within(dialog).getByRole("textbox", { name: /^Group name/ });
    expect(within(nav()).queryByRole("textbox", { name: "New group name" })).not.toBeInTheDocument();
    await userEvent.type(field, "Icons");
    await userEvent.click(within(dialog).getByRole("button", { name: "Create group" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("already exists");
    await userEvent.clear(field);
    await userEvent.type(field, "Icons 2");
    await userEvent.click(within(dialog).getByRole("button", { name: "Create group" }));
    expect(api.createProjectGroup).toHaveBeenLastCalledWith("Icons 2");
    expect(await screen.findByText("Created group “Icons 2”.")).toBeInTheDocument();
    await waitFor(() => expect(where()).toBe("/dashboard?tab=mine"));
    expect(screen.queryByRole("dialog", { name: "New group" })).not.toBeInTheDocument();
  });

  it("renames and deletes an own group", async () => {
    api.listProjectGroups.mockResolvedValue([PRODUCT]);
    api.listAllProjects.mockResolvedValue([makeProject({ name: "Core", groupId: "g1" })]);
    api.updateProjectGroup.mockResolvedValue({ ...PRODUCT, name: "Product" });
    api.deleteProjectGroup.mockResolvedValue({ deleted: true });
    renderPage("/dashboard?tab=mine&group=g1");
    await userEvent.click(await screen.findByRole("button", { name: "More options for Product UI" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    const field = screen.getByRole("textbox", { name: /Group name/ });
    await userEvent.clear(field);
    await userEvent.type(field, "Product{Enter}");
    expect(api.updateProjectGroup).toHaveBeenCalledWith("g1", "Product");
    await userEvent.click(await screen.findByRole("button", { name: "More options for Product UI" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(screen.getByText(/1 library will move to General/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Delete group" }));
    expect(api.deleteProjectGroup).toHaveBeenCalledWith("g1");
    await waitFor(() => expect(where()).toBe("/dashboard?tab=mine"));
  });
});

describe("drag and drop", () => {
  // The browser's drag events, with a shared dataTransfer like a real drag.
  function dragTo(source: HTMLElement, target: HTMLElement, { lowerHalf = false } = {}) {
    const dataTransfer = { data: {} as Record<string, string>, setData(type: string, value: string) { this.data[type] = value; }, getData(type: string) { return this.data[type] ?? ""; }, effectAllowed: "", dropEffect: "" };
    vi.spyOn(target, "getBoundingClientRect").mockReturnValue({ top: 100, height: 40, bottom: 140, left: 0, right: 200, width: 200, x: 0, y: 100, toJSON: () => ({}) });
    const clientY = lowerHalf ? 135 : 105;
    // The test DOM leaves clientY out of drag events, so it is set by hand.
    const at = (make: typeof createEvent.dragOver) => {
      const event = make(target, { dataTransfer });
      Object.defineProperty(event, "clientY", { value: clientY });
      fireEvent(target, event);
    };
    fireEvent.dragStart(source, { dataTransfer });
    at(createEvent.dragEnter);
    at(createEvent.dragOver);
    return {
      drop: () => {
        at(createEvent.drop);
        fireEvent.dragEnd(source, { dataTransfer });
      },
    };
  }
  const navRow = (name: string) => within(nav()).getByRole("button", { name: new RegExp(`^${name}`) }).parentElement as HTMLElement;
  const groupSection = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}`), expanded: true }).closest("h3")?.parentElement?.parentElement as HTMLElement;

  it("moves your library into a group dropped on in the sidebar, at once, with Undo", async () => {
    api.listProjectGroups.mockResolvedValue([PRODUCT, EMPTY_GROUP]);
    api.listAllProjects.mockResolvedValue([makeProject({ id: "p1", name: "Core", groupId: "g1" }), makeProject({ id: "p2", name: "Loose" })]);
    renderPage("/dashboard?tab=mine");
    const mine = await category("My libraries");
    const card = cardOf("Core", mine);
    expect(card).toHaveAttribute("draggable", "true");
    const target = navRow("Marketing");
    const drag = dragTo(card, target);
    expect(target).toHaveClass("ring-primary");
    expect(card).toHaveClass("opacity-40");
    drag.drop();

    await waitFor(() => expect(api.updateProject).toHaveBeenCalledWith("p1", { groupId: "g2" }));
    expect(within(groupSection("Marketing")).getByRole("link", { name: "Core" })).toBeInTheDocument();
    expect(await screen.findByText("Moved “Core” to Marketing.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(api.updateProject).toHaveBeenLastCalledWith("p1", { groupId: "g1" }));
  });

  it("moves a library dropped on a group on the page, or on General to take it out of its group", async () => {
    api.listProjectGroups.mockResolvedValue([PRODUCT, EMPTY_GROUP]);
    api.listAllProjects.mockResolvedValue([makeProject({ id: "p1", name: "Core", groupId: "g1" }), makeProject({ id: "p2", name: "Loose" })]);
    renderPage("/dashboard?tab=mine");
    const mine = await category("My libraries");
    dragTo(cardOf("Loose", mine), groupSection("Product UI")).drop();
    await waitFor(() => expect(api.updateProject).toHaveBeenCalledWith("p2", { groupId: "g1" }));
    await screen.findByText("Moved “Loose” to Product UI.");

    // General has no libraries now, so the sidebar offers it as a place to drop only while dragging.
    expect(screen.queryByText("General (no group)")).not.toBeInTheDocument();
    const core = cardOf("Core", mine);
    const dataTransfer = { setData: () => {}, effectAllowed: "", dropEffect: "" };
    fireEvent.dragStart(core, { dataTransfer });
    const general = screen.getByText("General (no group)").closest("div")?.parentElement as HTMLElement;
    fireEvent.dragOver(general, { dataTransfer });
    expect(general).toHaveClass("ring-primary");
    fireEvent.drop(general, { dataTransfer });
    await waitFor(() => expect(api.updateProject).toHaveBeenLastCalledWith("p1", { groupId: null }));
  });

  it("does nothing when a library is dropped on its own group, and puts it back when the server refuses", async () => {
    api.listProjectGroups.mockResolvedValue([PRODUCT, EMPTY_GROUP]);
    api.listAllProjects.mockResolvedValue([makeProject({ id: "p1", name: "Core", groupId: "g1" })]);
    renderPage("/dashboard?tab=mine");
    const mine = await category("My libraries");
    dragTo(cardOf("Core", mine), navRow("Product UI")).drop();
    expect(api.updateProject).not.toHaveBeenCalled();

    api.updateProject.mockRejectedValueOnce(new ApiError("Group not found.", 404));
    dragTo(cardOf("Core", mine), navRow("Marketing")).drop();
    expect(await screen.findByText("Group not found.")).toBeInTheDocument();
    expect(within(groupSection("Product UI")).getByRole("link", { name: "Core" })).toBeInTheDocument();
  });

  it("reorders your groups dragged in the sidebar and saves the order", async () => {
    const third = { id: "g3", name: "Icons", projectCount: 0, canManage: true };
    api.listProjectGroups.mockResolvedValue([PRODUCT, EMPTY_GROUP, third]);
    api.reorderProjectGroups.mockResolvedValue([EMPTY_GROUP, third, PRODUCT]);
    renderPage("/dashboard?tab=mine");
    await category("My libraries");
    const target = navRow("Icons");
    const drag = dragTo(navRow("Product UI"), target, { lowerHalf: true });
    expect(target.className).toContain("after:bg-primary");
    drag.drop();
    await waitFor(() => expect(api.reorderProjectGroups).toHaveBeenCalledWith(["g2", "g3", "g1"]));
    const order = within(nav()).getAllByRole("button", { name: /^(Product UI|Marketing|Icons)/ }).map((button) => button.textContent?.replace(/\d+$/, ""));
    expect(order).toEqual(["Marketing", "Icons", "Product UI"]);
  });

  it("reorders groups from the keyboard with Move up and Move down", async () => {
    api.listProjectGroups.mockResolvedValue([PRODUCT, EMPTY_GROUP]);
    api.reorderProjectGroups.mockResolvedValue([EMPTY_GROUP, PRODUCT]);
    renderPage("/dashboard?tab=mine");
    await userEvent.click(await screen.findByRole("button", { name: "More options for Product UI" }));
    expect(screen.getByRole("menuitem", { name: "Move up" })).toBeDisabled();
    await userEvent.click(screen.getByRole("menuitem", { name: "Move down" }));
    await waitFor(() => expect(api.reorderProjectGroups).toHaveBeenCalledWith(["g2", "g1"]));
  });

  it("puts the order back when the server refuses it", async () => {
    api.listProjectGroups.mockResolvedValue([PRODUCT, EMPTY_GROUP]);
    api.reorderProjectGroups.mockRejectedValue(new ApiError("You can only arrange your own groups.", 400));
    renderPage("/dashboard?tab=mine");
    await category("My libraries");
    const target = navRow("Product UI");
    const drag = dragTo(navRow("Marketing"), target);
    expect(target.className).toContain("before:bg-primary");
    drag.drop();
    await waitFor(() => expect(api.reorderProjectGroups).toHaveBeenCalledWith(["g2", "g1"]));
    expect(await screen.findByText("You can only arrange your own groups.")).toBeInTheDocument();
    const order = within(nav()).getAllByRole("button", { name: /^(Product UI|Marketing)/ }).map((button) => button.textContent?.replace(/\d+$/, ""));
    expect(order).toEqual(["Product UI", "Marketing"]);
  });

  it("only lets you drag your own libraries and groups", async () => {
    api.listProjectGroups.mockResolvedValue([PRODUCT, BRAND]);
    api.listAllProjects.mockResolvedValue([makeProject({ name: "Core", groupId: "g1" }), other({ name: "Brand Icons", groupId: "g9", visibility: "organization" })]);
    renderPage();
    expect(cardOf("Core", await category("My libraries"))).toHaveAttribute("draggable", "true");
    expect(cardOf("Brand Icons", await category("Community"))).not.toHaveAttribute("draggable");
    expect(within(nav()).getByRole("link", { name: "Brand Icons" })).not.toHaveAttribute("draggable");
    expect(within(nav()).queryByRole("button", { name: /^Brand Essentials/ })).not.toBeInTheDocument();
  });
});

describe("importing a library", () => {
  it("creates a library from the chosen ZIP and offers to open it", async () => {
    api.importProject.mockResolvedValue({ project: makeDetail({ id: "imp1", name: "Feather" }), imported: 12, foldersCreated: 2, problems: [] });
    renderPage();
    await userEvent.upload(await screen.findByLabelText("Library Export File"), new File(["zip"], "feather-export.zip", { type: "application/zip" }));
    expect(await screen.findByText("Imported “Feather” with 12 icons.")).toBeInTheDocument();
  });
});
