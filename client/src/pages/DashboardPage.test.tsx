// Tests for the dashboard: loading and empty states, filters kept in the address, search, create, edit, duplicate, archive, delete, copy, permissions, and failures.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as foldersApi from "../api/folders";
import * as iconsApi from "../api/icons";
import * as projectsApi from "../api/projects";
import { ApiError } from "../api/http";
import { HeaderActionsContext } from "../context/headerActionsContext";
import { ToastProvider } from "../context/ToastContext";
import { READ_ONLY, makeDetail, makeFolder, makeIcon, makeProject } from "../test/fixtures";
import DashboardPage from "./DashboardPage";

vi.mock("../context/AuthContext", () => ({ useAuth: () => ({ currentUser: { id: "u1", displayName: "Ada Lovelace", email: "ada@example.com" } }) }));
vi.mock("../api/projects");
vi.mock("../api/icons");
vi.mock("../api/folders");

const listProjects = vi.mocked(projectsApi.listProjects);
const searchIcons = vi.mocked(iconsApi.searchIcons);

function Where() {
  const location = useLocation();
  return <p data-testid="where">{`${location.pathname}${location.search}`}</p>;
}

function renderPage(path = "/") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ToastProvider>
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/projects/:id" element={<p>Project page</p>} />
        </Routes>
        <Where />
      </ToastProvider>
    </MemoryRouter>,
  );
}

const reply = (projects: ReturnType<typeof makeProject>[]) => ({ projects, total: projects.length, page: 1, limit: 100 });

beforeEach(() => {
  vi.resetAllMocks();
  listProjects.mockResolvedValue(reply([]));
  vi.mocked(projectsApi.listProjectGroups).mockResolvedValue([]);
  searchIcons.mockResolvedValue({ icons: [], total: 0, page: 1, limit: 24 });
});

describe("importing a project", () => {
  const zip = () => new File(["zip"], "feather-export.zip", { type: "application/zip" });

  it("creates a project from the chosen ZIP and offers to open it", async () => {
    vi.mocked(projectsApi.importProject).mockResolvedValue({ project: makeDetail({ id: "imp1", name: "Feather" }), imported: 12, foldersCreated: 2, problems: [] });
    renderPage();
    await userEvent.upload(await screen.findByLabelText("Project export file"), zip());
    expect(projectsApi.importProject).toHaveBeenCalledWith(expect.objectContaining({ name: "feather-export.zip" }));
    expect(await screen.findByText("Imported “Feather” with 12 icons.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByText("Project page")).toBeInTheDocument();
  });

  it("warns when some icons could not be imported", async () => {
    vi.mocked(projectsApi.importProject).mockResolvedValue({ project: makeDetail({ id: "imp2", name: "Partial" }), imported: 1, foldersCreated: 0, problems: [{ file: "icons/bad.svg", message: "Not valid" }] });
    renderPage();
    await userEvent.upload(await screen.findByLabelText("Project export file"), zip());
    expect(await screen.findByText(/1 icon could not be imported\./)).toBeInTheDocument();
  });

  it("shows the reason when the file is refused", async () => {
    vi.mocked(projectsApi.importProject).mockRejectedValue(new ApiError("This archive has no project.json, so it is not a project export.", 400));
    renderPage();
    await userEvent.upload(await screen.findByLabelText("Project export file"), zip());
    expect(await screen.findByText(/no project\.json/)).toBeInTheDocument();
  });
});

describe("listing", () => {
  it("keeps the project filters full-width above the separate workspace and results columns", async () => {
    renderPage();
    await screen.findByText("You have no projects yet.");

    const dashboard = screen.getByRole("main");
    const filters = screen.getByRole("region", { name: "Project filters" });
    const workspace = screen.getByRole("complementary", { name: "Workspace" });
    const results = screen.getByRole("region", { name: "Project Results" });

    expect(dashboard).toHaveClass("fixed", "inset-0", "overflow-hidden");
    expect(filters.parentElement).toBe(dashboard);
    expect(filters.nextElementSibling).toBe(workspace.parentElement);
    expect(workspace.parentElement).toBe(results.parentElement?.parentElement);
  });

  it("shows grouped and ungrouped projects in the workspace navigation", async () => {
    vi.mocked(projectsApi.listProjectGroups).mockResolvedValue([{ id: "g1", name: "Design", projectCount: 1, canManage: true }]);
    listProjects.mockResolvedValue(reply([
      makeProject({ id: "p1", name: "Grouped", groupId: "g1" }),
      makeProject({ id: "p2", name: "Loose" }),
    ]));
    renderPage();

    expect(await screen.findByRole("heading", { name: "Grouped" })).toBeInTheDocument();
    const workspaceNav = within(screen.getByRole("navigation", { name: "Workspace projects" }));
    expect(workspaceNav.getByRole("button", { name: "Show projects in Design" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: /Design/ })).toContainElement(screen.getByRole("heading", { name: "Grouped" }));
    expect(screen.getByRole("region", { name: /Ungrouped/ })).toContainElement(screen.getByRole("heading", { name: "Loose" }));

    await userEvent.click(workspaceNav.getByRole("button", { name: "Show projects in Design" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/?group=g1");
    expect(screen.getByRole("heading", { name: "Grouped" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Loose" })).not.toBeInTheDocument();
  });

  it("shows disabled management options for a public project's group to other users", async () => {
    vi.mocked(projectsApi.listProjectGroups).mockResolvedValue([{ id: "shared", name: "Shared group", projectCount: 1, canManage: false }]);
    listProjects.mockResolvedValue(reply([makeProject({
      id: "public-project",
      name: "Public project",
      groupId: "shared",
      visibility: "public",
      owner: { id: "u2", displayName: "Grace Hopper" },
      access: READ_ONLY,
    })]));
    renderPage();

    expect(await screen.findByRole("heading", { name: "Public project" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: /Shared group/ })).toContainElement(screen.getByRole("heading", { name: "Public project" }));

    const workspaceNav = within(screen.getByRole("navigation", { name: "Workspace projects" }));
    await userEvent.click(workspaceNav.getByRole("button", { name: "More options for Shared group" }));
    const menu = screen.getByRole("menu", { name: "More options for Shared group" });
    expect(within(menu).getByRole("menuitem", { name: "Rename" })).toBeDisabled();
    expect(within(menu).getByRole("menuitem", { name: "Delete" })).toBeDisabled();

    await userEvent.click(workspaceNav.getByRole("button", { name: "Show projects in Shared group" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/?group=shared");
  });

  it("keeps New group fixed below the scrollable workspace list and refreshes the sidebar", async () => {
    let groups: { id: string; name: string; projectCount: number; canManage: boolean }[] = [];
    vi.mocked(projectsApi.listProjectGroups).mockImplementation(async () => groups);
    vi.mocked(projectsApi.createProjectGroup).mockImplementation(async (name) => {
      const created = { id: "new-group", name, projectCount: 0, canManage: true };
      groups = [created];
      return created;
    });
    renderPage();
    await screen.findByText("You have no projects yet.");

    const workspace = screen.getByRole("complementary", { name: "Workspace" });
    const workspaceNav = within(workspace).getByRole("navigation", { name: "Workspace projects" });
    expect(within(workspace).getByRole("button", { name: "Create group" })).toBeInTheDocument();
    const newGroupButton = within(workspace).getByRole("button", { name: "New group" });
    expect(workspaceNav).toHaveClass("min-h-0", "overflow-y-auto");
    expect(workspaceNav.nextElementSibling).toContainElement(newGroupButton);
    expect(newGroupButton.parentElement).toHaveClass("shrink-0");

    await userEvent.click(newGroupButton);
    const dialog = screen.getByRole("dialog", { name: "Create project group" });
    await userEvent.type(within(dialog).getByRole("textbox", { name: /Group name/ }), "Research");
    await userEvent.click(within(dialog).getByRole("button", { name: "Create group" }));

    expect(projectsApi.createProjectGroup).toHaveBeenCalledWith("Research");
    expect(await within(screen.getByRole("navigation", { name: "Workspace projects" })).findByRole("button", { name: "Show projects in Research" })).toBeInTheDocument();
    expect(await screen.findByText("Created group “Research”.")).toBeInTheDocument();
  });

  it("renames a group from its more options menu", async () => {
    vi.mocked(projectsApi.listProjectGroups).mockResolvedValue([{ id: "g1", name: "Design", projectCount: 2, canManage: true }]);
    vi.mocked(projectsApi.updateProjectGroup).mockResolvedValue({ id: "g1", name: "Product Design", projectCount: 2, canManage: true });
    renderPage();

    await userEvent.click((await screen.findAllByRole("button", { name: "More options for Design" }))[0]);
    await userEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    const dialog = screen.getByRole("dialog", { name: "Rename project group" });
    const name = within(dialog).getByRole("textbox", { name: /Group name/ });
    expect(name).toHaveValue("Design");
    await userEvent.clear(name);
    await userEvent.type(name, "Product Design");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save group" }));

    expect(projectsApi.updateProjectGroup).toHaveBeenCalledWith("g1", "Product Design");
    expect(await screen.findByText("Renamed group to “Product Design”.")).toBeInTheDocument();
  });

  it("deletes a group from its more options menu and leaves its projects ungrouped", async () => {
    vi.mocked(projectsApi.listProjectGroups).mockResolvedValue([{ id: "g1", name: "Design", projectCount: 2, canManage: true }]);
    vi.mocked(projectsApi.deleteProjectGroup).mockResolvedValue({ deleted: true });
    renderPage("/?group=g1");

    await userEvent.click((await screen.findAllByRole("button", { name: "More options for Design" }))[0]);
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    const dialog = screen.getByRole("dialog", { name: "Delete project group" });
    expect(within(dialog).getByText(/2 projects will become ungrouped/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete group" }));

    expect(projectsApi.deleteProjectGroup).toHaveBeenCalledWith("g1");
    expect(await screen.findByText("Deleted group “Design”. Its projects are now ungrouped.")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("where")).not.toHaveTextContent("group=g1"));
  });

  it("hides the results scroller while project shimmer placeholders are loading", async () => {
    let finishLoading!: (result: ReturnType<typeof reply>) => void;
    listProjects.mockReturnValue(new Promise<ReturnType<typeof reply>>((resolve) => {
      finishLoading = resolve;
    }));
    renderPage();

    const results = screen.getByRole("region", { name: "Project Results" });
    expect(screen.getByLabelText("Loading Projects")).toBeInTheDocument();
    expect(results).not.toHaveClass("overflow-y-auto");

    finishLoading(reply([]));
    expect(await screen.findByText("You have no projects yet.")).toBeInTheDocument();
    expect(results).toHaveClass("overflow-y-auto");
  });

  it("shows a loading state, then the project cards", async () => {
    listProjects.mockResolvedValue(reply([makeProject({ name: "Feather", description: "Line icons", iconCount: 3, purpose: "font", visibility: "public" })]));
    renderPage();
    expect(screen.getByLabelText("Loading projects")).toHaveAttribute("aria-busy", "true");
    const card = (await screen.findByRole("heading", { name: "Feather" })).closest("li") as HTMLElement;
    expect(within(card).getByText("Line icons")).toBeInTheDocument();
    expect(within(card).getByRole("img", { name: "Public project" })).toBeInTheDocument();
    expect(within(card).getByText("Font")).toBeInTheDocument();
    // The small card leaves out the icon count and the date.
    expect(within(card).queryByText(/3 icons/)).not.toBeInTheDocument();
    expect(within(card).queryByText(/Updated/)).not.toBeInTheDocument();
    expect(within(card).getByText("You")).toBeInTheDocument();
    expect(within(card).getByText(/Created by/)).toBeInTheDocument();
    expect(within(card).getByRole("link", { name: "Feather" })).toHaveAttribute("href", expect.stringMatching(/^\/projects\/p\d+$/));
  });

  it("shows a visibility icon on every project card", async () => {
    listProjects.mockResolvedValue(reply([
      makeProject({ id: "private1", name: "Private Set", visibility: "private" }),
      makeProject({ id: "public1", name: "Public Set", visibility: "public" }),
    ]));
    renderPage();

    const privateCard = (await screen.findByRole("heading", { name: "Private Set" })).closest("li") as HTMLElement;
    const publicCard = (await screen.findByRole("heading", { name: "Public Set" })).closest("li") as HTMLElement;
    expect(within(privateCard).getByRole("img", { name: "Private project" })).toBeInTheDocument();
    expect(within(publicCard).getByRole("img", { name: "Public project" })).toBeInTheDocument();
  });

  it("marks MCP-created projects with an AI icon beside their type badge", async () => {
    listProjects.mockResolvedValue(reply([
      makeProject({ name: "Agent Project", createdVia: "mcp" }),
      makeProject({ name: "Manual Project" }),
    ]));
    renderPage();

    const agentCard = (await screen.findByRole("heading", { name: "Agent Project" })).closest("li") as HTMLElement;
    const manualCard = (await screen.findByRole("heading", { name: "Manual Project" })).closest("li") as HTMLElement;
    expect(within(agentCard).getByRole("img", { name: "Created with MCP" })).toBeInTheDocument();
    expect(within(manualCard).queryByLabelText("Created with MCP")).not.toBeInTheDocument();
  });

  it("keeps the description to one line that is cut off, and the card small, with the sample icons on a row of their own", async () => {
    listProjects.mockResolvedValue(reply([makeProject({ name: "Long", description: "A very long description that would otherwise wrap over several lines of the card" })]));
    renderPage();
    const card = (await screen.findByRole("heading", { name: "Long" })).closest("li") as HTMLElement;
    const text = within(card).getByText(/A very long description/);
    expect(text).toHaveClass("truncate");
    expect(text).toHaveAttribute("title", expect.stringContaining("A very long description"));
    expect(card).toHaveClass("p-3.5");
    expect(within(card).queryByRole("img")).not.toBeInTheDocument();
  });

    it("keeps the sample row in the card's full-width content flow", async () => {
        listProjects.mockResolvedValue(reply([makeProject({
        name: "Wide card",
        visibility: "public",
        sampleIcons: [{ id: "s1", name: "a", svg: "<svg viewBox='0 0 1 1'><path d='M0 0'/></svg>" }],
        })]));
        renderPage();
        const card = (await screen.findByRole("heading", { name: "Wide card" })).closest("li") as HTMLElement;
        const samples = within(card).getByRole("img", { name: "1 Sample Icon" });

        expect(samples.parentElement).toBe(card);
    });

  it("shows monochrome sample icons in white in dark mode while preserving colored icons", async () => {
    listProjects.mockResolvedValue(reply([makeProject({
      name: "Sample colors",
      sampleIcons: [
        { id: "mono", name: "Mono", svg: '<svg viewBox="0 0 1 1"><path fill="#000" d="M0 0"/></svg>' },
        { id: "color", name: "Color", svg: '<svg viewBox="0 0 1 1"><path fill="#f00" d="M0 0"/><path fill="#00f" d="M0 0"/></svg>' },
      ],
    })]));
    renderPage();

    const card = (await screen.findByRole("heading", { name: "Sample colors" })).closest("li") as HTMLElement;
    const samples = within(card).getByRole("img", { name: "2 Sample Icons" });
    const previews = samples.querySelectorAll(":scope > span");

    expect(previews[0]).toHaveClass("dark:text-white");
    expect(previews[0]?.querySelector("path")).toHaveAttribute("fill", "currentColor");
    expect(previews[1]?.querySelectorAll("path")[0]).toHaveAttribute("fill", "#f00");
    expect(previews[1]?.querySelectorAll("path")[1]).toHaveAttribute("fill", "#00f");
  });

  it("names the owner of someone else's project and shows sample icons", async () => {
    listProjects.mockResolvedValue(reply([makeProject({ name: "Shared", owner: { id: "u2", displayName: "Grace Hopper" }, access: READ_ONLY, sampleIcons: [{ id: "s1", name: "a", svg: "<svg viewBox='0 0 1 1'><path d='M0 0'/></svg>" }] })]));
    renderPage();
    const card = (await screen.findByRole("heading", { name: "Shared" })).closest("li") as HTMLElement;
    expect(within(card).getByText("Grace Hopper")).toBeInTheDocument();
    expect(within(card).getByText(/Created by/)).toBeInTheDocument();
    const samples = within(card).getByRole("img", { name: "1 sample icon" });
    expect(samples).toBeInTheDocument();
    // Not in the same row as the badges.
    expect(samples.parentElement).toBe(card);
  });

  it("shows an empty state that offers to create the first project", async () => {
    renderPage();
    expect(await screen.findByText("You have no projects yet.")).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole("button", { name: "New project" })[1] as HTMLElement);
    expect(screen.getByRole("dialog", { name: "New project" })).toBeInTheDocument();
  });

  it("shows an error with a retry that loads again", async () => {
    listProjects.mockRejectedValueOnce(new ApiError("Could not reach the server."));
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not reach the server.");
    listProjects.mockResolvedValue(reply([makeProject({ name: "Back again" })]));
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Back again" })).toBeInTheDocument();
  });

  it("mentions when more projects exist than are shown", async () => {
    listProjects.mockResolvedValue({ ...reply([makeProject()]), total: 150 });
    renderPage();
    expect(await screen.findByText(/Showing the first 1 of 150 projects/)).toBeInTheDocument();
  });
});

describe("filters", () => {
  const show = () => within(screen.getByRole("group", { name: "Show" }));
  const types = () => within(screen.getByRole("group", { name: "Type" }));

  it("asks for everything active, newest activity first, by default", async () => {
    renderPage();
    await screen.findByText("You have no projects yet.");
    expect(listProjects).toHaveBeenCalledWith({ scope: "all", status: "active", sort: "updated", limit: 100 });
  });

  it("reads the filters from the address", async () => {
    renderPage("/?scope=public&type=font&status=archived&sort=name");
    await screen.findByText("No projects match.");
    expect(listProjects).toHaveBeenCalledWith({ scope: "all", status: "archived", sort: "name", limit: 100 });
    expect(show().getByRole("button", { name: /^Public/ })).toHaveAttribute("aria-pressed", "true");
    expect(types().getByRole("button", { name: /^Fonts/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("Status")).toHaveValue("archived");
    expect(screen.getByLabelText("Sort by")).toHaveValue("name");
  });

  it("ignores values it does not know", async () => {
    renderPage("/?scope=everything&sort=random");
    await screen.findByText("You have no projects yet.");
    expect(listProjects).toHaveBeenCalledWith(expect.objectContaining({ scope: "all", sort: "updated" }));
  });

  it("changing a filter updates the address; going back to the default removes it", async () => {
    renderPage();
    await screen.findByText("You have no projects yet.");
    await userEvent.click(show().getByRole("button", { name: /^Private/ }));
    expect(screen.getByTestId("where")).toHaveTextContent("/?scope=private");
    await userEvent.selectOptions(screen.getByLabelText("Sort by"), "name");
    expect(screen.getByTestId("where")).toHaveTextContent("scope=private&sort=name");
    await userEvent.click(types().getByRole("button", { name: /^Sprites/ }));
    expect(screen.getByTestId("where")).toHaveTextContent("scope=private&sort=name&type=sprite");
    await userEvent.click(show().getByRole("button", { name: /^All/ }));
    await userEvent.click(types().getByRole("button", { name: /^All types/ }));
    expect(screen.getByTestId("where")).toHaveTextContent("/?sort=name");
  });

  it("says nothing matches (not 'no projects yet') when filters are on", async () => {
    renderPage("/?scope=private");
    expect(await screen.findByText("No projects match.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New project" })).toBeInTheDocument();
  });

  it("calls the statuses Active, Draft and Both, and sorts from a filter icon", async () => {
    renderPage();
    const status = (await screen.findByLabelText("Status")) as HTMLSelectElement;
    expect([...status.options].map((option) => option.textContent)).toEqual(["Active", "Draft", "Both"]);
    const sort = screen.getByLabelText("Sort by") as HTMLSelectElement;
    expect([...sort.options].map((option) => option.textContent)).toEqual(["Recently updated", "Newest", "Name", "Most icons"]);
    expect(screen.getByTitle("Sort: Recently updated")).toBeInTheDocument();
  });
});

describe("private and public", () => {
  const mix = () =>
    listProjects.mockResolvedValue(
      reply([
        makeProject({ id: "a", name: "Alpha", visibility: "private", purpose: "font" }),
        makeProject({ id: "b", name: "Bravo", visibility: "public", purpose: "sprite" }),
        makeProject({ id: "c", name: "Charlie", visibility: "public", purpose: "font" }),
      ]),
    );

  it("shows counts on the Show and Type pills", async () => {
    mix();
    renderPage();
    await screen.findByRole("heading", { name: "Alpha" });
    const show = within(screen.getByRole("group", { name: "Show" }));
    expect(show.getByRole("button", { name: "All 3" })).toBeInTheDocument();
    expect(show.getByRole("button", { name: "Private 1" })).toBeInTheDocument();
    expect(show.getByRole("button", { name: "Public 2" })).toBeInTheDocument();
    const types = within(screen.getByRole("group", { name: "Type" }));
    expect(types.getByRole("button", { name: "Sprites 1" })).toBeInTheDocument();
    expect(types.getByRole("button", { name: "Fonts 2" })).toBeInTheDocument();
  });

  it("shows grouped-workspace projects together regardless of visibility", async () => {
    mix();
    renderPage();
    await screen.findByRole("heading", { name: "Alpha" });
    const ungrouped = screen.getByRole("region", { name: /Ungrouped/ });
    expect(within(ungrouped).getByRole("heading", { name: "Alpha" })).toBeInTheDocument();
    expect(within(ungrouped).getByRole("heading", { name: "Bravo" })).toBeInTheDocument();
    expect(within(ungrouped).getByRole("heading", { name: "Charlie" })).toBeInTheDocument();
  });

  it("filters by visibility within the workspace section", async () => {
    mix();
    renderPage("/?scope=public");
    await screen.findByRole("heading", { name: "Bravo" });
    expect(screen.queryByRole("heading", { name: "Alpha" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: /Ungrouped/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Charlie" })).toBeInTheDocument();
  });

  it("filters by type on top of private and public", async () => {
    mix();
    renderPage("/?type=font");
    await screen.findByRole("heading", { name: "Alpha" });
    expect(screen.queryByRole("heading", { name: "Bravo" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Charlie" })).toBeInTheDocument();
  });

  it("shows projects in the ungrouped section when they have no group", async () => {
    listProjects.mockResolvedValue(reply([makeProject({ id: "b", name: "Bravo", visibility: "public" })]));
    renderPage();
    await screen.findByRole("heading", { name: "Bravo" });
    expect(screen.getByRole("region", { name: /Ungrouped/ })).toBeInTheDocument();
  });

  it("uses outlined primary hover styling without underline for group navigation", async () => {
    listProjects.mockResolvedValue(reply([makeProject({ id: "loose", name: "Loose" })]));
    renderPage();

    const ungrouped = await screen.findByRole("region", { name: /Ungrouped/ });
    const viewGroupButton = within(ungrouped).getByRole("button", { name: /View group Ungrouped/ });
    expect(viewGroupButton).toHaveClass("hover:bg-primary/10");
    expect(viewGroupButton).not.toHaveClass("hover:underline");
  });

  it("shows four projects per group and uses See all to open the full group", async () => {
    vi.mocked(projectsApi.listProjectGroups).mockResolvedValue([{ id: "g1", name: "Design", projectCount: 5, canManage: true }]);
    listProjects.mockResolvedValue(reply([
      ...Array.from({ length: 6 }, (_, index) => makeProject({ id: `loose-${index}`, name: `Loose Project ${index}` })),
      ...Array.from({ length: 5 }, (_, index) => makeProject({ id: `design-${index}`, name: `Design Project ${index}`, groupId: "g1" })),
    ]));
    renderPage();

    const ungrouped = await screen.findByRole("region", { name: /Ungrouped/ });
    const design = screen.getByRole("region", { name: /Design/ });
    expect(within(ungrouped).getAllByRole("heading", { name: /^Loose Project \d+$/ })).toHaveLength(4);
    expect(within(design).getAllByRole("heading", { name: /^Design Project \d+$/ })).toHaveLength(4);
    expect(screen.queryByRole("button", { name: /Show .* more projects|Show Less Projects/i })).not.toBeInTheDocument();

    await userEvent.click(within(ungrouped).getByRole("button", { name: /See all Ungrouped/ }));
    expect(screen.getByTestId("where")).toHaveTextContent("/?group=ungrouped");
    expect(within(ungrouped).getAllByRole("heading", { name: /^Loose Project \d+$/ })).toHaveLength(6);
  });

  it("keeps group previews at four projects across viewport widths", async () => {
    const originalWidth = window.innerWidth;
    window.innerWidth = 375;
    const projects = Array.from({ length: 13 }, (_, index) => makeProject({ id: `private-${index}`, name: `Private Project ${index}`, visibility: "private" }));
    listProjects.mockResolvedValue(reply(projects));

    try {
      renderPage();
      const privateSection = await screen.findByRole("region", { name: /Ungrouped/ });
      const privateCards = () => within(privateSection).getAllByRole("heading", { name: /^Private Project \d+$/ });
      const viewportWidths = [375, 768, 1024, 1280, 1440];

      for (const width of viewportWidths) {
        window.innerWidth = width;
        fireEvent(window, new Event("resize"));
        await waitFor(() => expect(privateCards()).toHaveLength(4));
        expect(within(privateSection).queryByRole("button", { name: /Show .* more projects|Show Less Projects/i })).not.toBeInTheDocument();
      }
    } finally {
      window.innerWidth = originalWidth;
      fireEvent(window, new Event("resize"));
    }
  });
});

describe("the top bar", () => {
  it("has no visible Projects heading, and puts New project into the top bar when there is one", async () => {
    const slot = document.createElement("div");
    document.body.appendChild(slot);
    render(
      <HeaderActionsContext.Provider value={slot}>
        <MemoryRouter>
          <ToastProvider>
            <DashboardPage />
          </ToastProvider>
        </MemoryRouter>
      </HeaderActionsContext.Provider>,
    );
    await screen.findByText("You have no projects yet.");
    expect(within(slot).getByRole("button", { name: "New project" })).toBeInTheDocument();
    expect(within(slot).queryByRole("button", { name: "Import project" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Projects" })).toHaveClass("sr-only");
    slot.remove();
  });
});

describe("search", () => {
  it("advertises Unicode and icon ID search", async () => {
    renderPage();
    await screen.findByText("You have no projects yet.");
    const search = await screen.findByRole("searchbox", { name: /search projects and icons/i });
    expect(search).toHaveAttribute("placeholder", "Search projects, icons, Unicode or IDs");
  });

  it("searches projects after a short pause and icons from two characters", async () => {
    renderPage();
    await screen.findByText("You have no projects yet.");
    searchIcons.mockResolvedValue({ icons: [{ ...makeIcon({ name: "Arrow Left" }), project: { id: "p9", name: "Feather", prefix: "f", color: "#000000", visibility: "public", purpose: "sprite" } }], total: 1, page: 1, limit: 24 });

    await userEvent.type(screen.getByRole("searchbox", { name: "Search projects and icons" }), "ar");
    await waitFor(() => expect(searchIcons).toHaveBeenCalledWith("ar", { limit: 24 }));
    expect(listProjects).toHaveBeenLastCalledWith(expect.objectContaining({ search: "ar" }));
    expect(await screen.findByRole("heading", { name: "Icons matching “ar”" })).toBeInTheDocument();
    expect(screen.getByText("Arrow Left")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Feather" })).toHaveAttribute("href", "/projects/p9");
    expect(screen.getByRole("status")).toHaveTextContent("1 icon found");
  });

  it("shows each icon's project type badge in the search results", async () => {
    searchIcons.mockResolvedValue({
      icons: [
        { ...makeIcon({ id: "font-icon", name: "Font Icon" }), project: { id: "font-project", name: "Font set", prefix: "font", color: "#000000", visibility: "private", purpose: "font" } },
        { ...makeIcon({ id: "sprite-icon", name: "Sprite Icon" }), project: { id: "sprite-project", name: "Sprite set", prefix: "sprite", color: "#000000", visibility: "public", purpose: "sprite" } },
      ],
      total: 2,
      page: 1,
      limit: 24,
    });
    renderPage();
    await screen.findByText("You have no projects yet.");

    await userEvent.type(screen.getByRole("searchbox", { name: "Search projects and icons" }), "ar");

    expect(await screen.findByText("Font Icon")).toBeInTheDocument();
    expect(screen.getByText("Font")).toBeInTheDocument();
    expect(screen.getByText("Sprite")).toBeInTheDocument();
  });

  it("does not search icons or projects for a single character", async () => {
    renderPage();
    await screen.findByText("You have no projects yet.");
    await userEvent.type(screen.getByRole("searchbox"), "a");
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(listProjects).not.toHaveBeenCalledWith(expect.objectContaining({ search: expect.anything() }));
    expect(searchIcons).not.toHaveBeenCalled();
    expect(screen.queryByRole("heading", { name: /Search results for/ })).not.toBeInTheDocument();
  });

  it("shows a failed icon search without hiding the projects", async () => {
    listProjects.mockResolvedValue(reply([makeProject({ name: "Still here" })]));
    searchIcons.mockRejectedValue(new ApiError("Search is down."));
    renderPage();
    await screen.findByRole("heading", { name: "Still here" });
    await userEvent.type(screen.getByRole("searchbox"), "here");
    expect(await screen.findByText("Search is down.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Still here" })).toBeInTheDocument();
  });

  it("shows a loading indicator, not earlier results, until the search results arrive", async () => {
    let answer!: (value: ReturnType<typeof reply>) => void;
    listProjects.mockImplementation((params) => (params?.search ? new Promise((resolve) => (answer = resolve)) : Promise.resolve(reply([makeProject({ id: "x", name: "Unrelated" })]))));
    renderPage();
    await screen.findByRole("heading", { name: "Unrelated" });
    await userEvent.type(screen.getByRole("searchbox"), "vo");
    // Straight away, while the search waits to be sent, and while its results load: only the indicator.
    expect(screen.getByRole("status")).toHaveTextContent("Loading…");
    expect(screen.queryByRole("heading", { name: "Unrelated" })).not.toBeInTheDocument();
    await waitFor(() => expect(listProjects).toHaveBeenLastCalledWith(expect.objectContaining({ search: "vo" })));
    expect(screen.getByText("Loading…")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Unrelated" })).not.toBeInTheDocument();
    expect(document.getElementById("icon-results-title")).toBeNull();

    answer(reply([makeProject({ id: "v", name: "VoltPay" })]));
    await waitFor(() => expect(document.getElementById("projects-title")).toHaveTextContent("Projects1"));
    expect(screen.queryByText("Loading…")).not.toBeInTheDocument();
  });

  it("shows the loading indicator, not the empty 'no projects' state, while a cleared search reloads", async () => {
    let answer!: (value: ReturnType<typeof reply>) => void;
    listProjects.mockImplementation((params) => (params?.search ? Promise.resolve(reply([makeProject({ id: "v", name: "VoltPay" })])) : new Promise((resolve) => (answer = resolve))));
    renderPage();
    answer(reply([makeProject({ id: "x", name: "Unrelated" })]));
    await screen.findByRole("heading", { name: "Unrelated" });
    await userEvent.type(screen.getByRole("searchbox"), "vo");
    await waitFor(() => expect(document.getElementById("projects-title")).toHaveTextContent("Projects1"));

    await userEvent.clear(screen.getByRole("searchbox"));
    expect(screen.getByText("Loading…")).toBeInTheDocument();
    await waitFor(() => expect(listProjects).toHaveBeenLastCalledWith(expect.not.objectContaining({ search: expect.anything() })));
    expect(screen.getByText("Loading…")).toBeInTheDocument();
    expect(screen.queryByText("You have no projects yet.")).not.toBeInTheDocument();
    expect(screen.queryByText("No projects match.")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "VoltPay" })).not.toBeInTheDocument();

    answer(reply([makeProject({ id: "x", name: "Unrelated" })]));
    expect(await screen.findByRole("heading", { name: "Unrelated" })).toBeInTheDocument();
    expect(screen.queryByText("Loading…")).not.toBeInTheDocument();
  });

  it("does not show the loading indicator for one letter or for filter changes", async () => {
    listProjects.mockResolvedValue(reply([makeProject({ id: "x", name: "Unrelated" })]));
    renderPage();
    await screen.findByRole("heading", { name: "Unrelated" });
    await userEvent.type(screen.getByRole("searchbox"), "v");
    expect(screen.queryByText("Loading…")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Unrelated" })).toBeInTheDocument();
    await userEvent.clear(screen.getByRole("searchbox"));
    await userEvent.click(within(screen.getByRole("group", { name: "Show" })).getByRole("button", { name: /^Private/ }));
    expect(screen.queryByText("Loading…")).not.toBeInTheDocument();
  });

  it("shows one centred message when neither icons nor projects are found", async () => {
    listProjects.mockImplementation(async (params) => (params?.search ? reply([]) : reply([makeProject({ id: "x", name: "Unrelated" })])));
    renderPage();
    await screen.findByRole("heading", { name: "Unrelated" });
    await userEvent.type(screen.getByRole("searchbox"), "aa");
    expect(await screen.findByText("No icons or projects found")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Search results for “aa”" })).toBeInTheDocument();
    expect(screen.queryByText("No icons match")).not.toBeInTheDocument();
    expect(screen.queryByText("No projects match.")).not.toBeInTheDocument();
    expect(document.getElementById("icon-results-title")).toBeNull();
    expect(document.getElementById("projects-title")).toBeNull();

    await userEvent.clear(screen.getByRole("searchbox"));
    expect(await screen.findByRole("heading", { name: "Unrelated" })).toBeInTheDocument();
    expect(screen.queryByText("No icons or projects found")).not.toBeInTheDocument();
  });

  it("keeps the separate sections when only one of them is empty", async () => {
    searchIcons.mockResolvedValue({ icons: [], total: 0, page: 1, limit: 24 });
    listProjects.mockResolvedValue(reply([makeProject({ id: "aa1", name: "Aardvark" })]));
    renderPage();
    await userEvent.type(await screen.findByRole("searchbox"), "aa");
    expect(await screen.findByText("No icons match")).toBeInTheDocument();
    await waitFor(() => expect(document.getElementById("projects-title")).toHaveTextContent("Projects1"));
    expect(screen.queryByText("No icons or projects found")).not.toBeInTheDocument();
  });

  it("shows only projects whose name contains the search, with their count", async () => {
    listProjects.mockImplementation(async (params) =>
      params?.search ? reply([makeProject({ id: "v1", name: "VoltPay Icons" }), makeProject({ id: "v2", name: "Other", description: "volt in the description only" })]) : reply([makeProject({ id: "x", name: "Unrelated" })]),
    );
    renderPage();
    await screen.findByRole("heading", { name: "Unrelated" });
    await userEvent.type(screen.getByRole("searchbox"), "volt");
    await waitFor(() => expect(listProjects).toHaveBeenLastCalledWith(expect.objectContaining({ search: "volt" })));
    await waitFor(() => expect(document.getElementById("projects-title")).toHaveTextContent("Projects1"));
    expect(screen.getAllByRole("link").map((link) => link.textContent)).toContain("VoltPay Icons");
    expect(screen.queryByText("Other")).not.toBeInTheDocument();
    expect(screen.queryByText("Unrelated")).not.toBeInTheDocument();
    expect(document.querySelector("#projects-title ~ * mark")?.textContent).toBe("Volt");
  });
});

describe("creating a project", () => {
  const open = async () => {
    renderPage();
    await screen.findByText("You have no projects yet.");
    await userEvent.click(screen.getAllByRole("button", { name: /New project/i })[0] as HTMLElement);
    return screen.getByRole("dialog", { name: /New project/i });
  };

  it("validates before sending", async () => {
    const dialog = await open();
    await userEvent.click(within(dialog).getByRole("button", { name: /Create project/i }));
    expect(within(dialog).getByText("Enter a name.")).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Name")).toHaveAttribute("aria-invalid", "true");
    expect(projectsApi.createProject).not.toHaveBeenCalled();
  });

  it("suggests a prefix from the name until the prefix is edited by hand", async () => {
    const dialog = await open();
    const name = within(dialog).getByLabelText("Name");
    const prefix = within(dialog).getByLabelText("Prefix");
    await userEvent.type(name, "Feather Core");
    expect(prefix).toHaveValue("feather-co");
    await userEvent.clear(prefix);
    await userEvent.type(prefix, "fc");
    await userEvent.type(name, " Extra");
    expect(prefix).toHaveValue("fc");
  });

  it("creates the project with the chosen options and offers to open it", async () => {
    vi.mocked(projectsApi.createProject).mockResolvedValue(makeDetail({ id: "new1", name: "Feather" }));
    const dialog = await open();
    await userEvent.type(within(dialog).getByLabelText("Name"), "  Feather ");
    await userEvent.type(within(dialog).getByLabelText("Description"), "Line icons");
    await userEvent.click(within(dialog).getByRole("radio", { name: /Icon font/ }));
    await userEvent.click(within(dialog).getByRole("radio", { name: /Public/ }));
    await userEvent.click(within(dialog).getByRole("radio", { name: "Emerald" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Create project" }));

    expect(projectsApi.createProject).toHaveBeenCalledWith({ name: "Feather", description: "Line icons", prefix: "feather", color: "#047857", visibility: "public", purpose: "font" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await screen.findByText("Created “Feather”.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByText("Project page")).toBeInTheDocument();
  });

  it("creates the project in the selected group", async () => {
    vi.mocked(projectsApi.listProjectGroups).mockResolvedValue([
      { id: "g1", name: "Design", projectCount: 0, canManage: true },
      { id: "g2", name: "Someone else's group", projectCount: 1, canManage: false },
    ]);
    vi.mocked(projectsApi.createProject).mockResolvedValue(makeDetail({ id: "new2", name: "Grouped", groupId: "g1" }));
    const dialog = await open();
    expect(within(dialog).queryByRole("option", { name: "Someone else's group" })).not.toBeInTheDocument();
    await userEvent.type(within(dialog).getByRole("textbox", { name: /Name/ }), "Grouped");
    await userEvent.selectOptions(within(dialog).getByRole("combobox", { name: "Group" }), "g1");
    listProjects.mockResolvedValue(reply([makeProject({ id: "new2", name: "Grouped", groupId: "g1" })]));
    await userEvent.click(within(dialog).getByRole("button", { name: /Create project/i }));

    expect(projectsApi.createProject).toHaveBeenCalledWith(expect.objectContaining({ name: "Grouped", groupId: "g1" }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/?group=g1"));
    expect(await screen.findByRole("heading", { name: "Grouped" })).toBeInTheDocument();
    expect(within(screen.getByRole("navigation", { name: "Workspace projects" })).getByRole("button", { name: "Show projects in Design" })).toHaveAttribute("aria-current", "page");
  });

  it("opens the ungrouped section after creating an ungrouped project", async () => {
    vi.mocked(projectsApi.listProjectGroups).mockResolvedValue([{ id: "g1", name: "Design", projectCount: 0, canManage: true }]);
    vi.mocked(projectsApi.createProject).mockResolvedValue(makeDetail({ id: "new3", name: "Loose", groupId: null }));
    const dialog = await open();
    await userEvent.type(within(dialog).getByRole("textbox", { name: /Name/ }), "Loose");
    listProjects.mockResolvedValue(reply([makeProject({ id: "new3", name: "Loose", groupId: null })]));
    await userEvent.click(within(dialog).getByRole("button", { name: /Create project/i }));

    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/?group=ungrouped"));
    expect(await screen.findByRole("heading", { name: "Loose" })).toBeInTheDocument();
    expect(within(screen.getByRole("navigation", { name: "Workspace projects" })).getByRole("button", { name: /Ungrouped/ })).toHaveAttribute("aria-current", "page");
  });

  it("keeps the dialog open and shows the server's message when saving fails", async () => {
    vi.mocked(projectsApi.createProject).mockRejectedValue(new ApiError("Invalid input (prefix): use 1-20 letters"));
    const dialog = await open();
    await userEvent.type(within(dialog).getByLabelText("Name"), "Feather");
    await userEvent.click(within(dialog).getByRole("button", { name: "Create project" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Invalid input (prefix)");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Name")).toHaveValue("Feather");
  });
});

describe("project actions", () => {
  const mine = () => makeProject({ id: "mine1", name: "Mine", description: "d", prefix: "mn", color: "#7c3aed", visibility: "private", purpose: "font" });
  const menuFor = async (name: string) => {
    await userEvent.click(await screen.findByRole("button", { name: `Actions for ${name}` }));
    return screen.getByRole("menu", { name: `Actions for ${name}` });
  };

  it("offers every action on a project you own", async () => {
    listProjects.mockResolvedValue(reply([mine()]));
    renderPage();
    const menu = await menuFor("Mine");
    expect(within(menu).getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Edit Details", "Duplicate", "Make Public", "Mark as Draft", "Delete"]);
    expect(within(menu).queryByRole("menuitem", { name: "Move to group" })).not.toBeInTheDocument();
  });

  it("keeps the more actions button above the stretched project link", async () => {
    listProjects.mockResolvedValue(reply([mine()]));
    renderPage();

    const trigger = await screen.findByRole("button", { name: "Actions for Mine" });
    expect(trigger.parentElement).toHaveClass("relative", "z-10");

    await userEvent.click(trigger);
    expect(screen.getByRole("menu", { name: "Actions for Mine" })).toBeInTheDocument();
  });

  it("offers Share Project only on public projects", async () => {
    listProjects.mockResolvedValue(reply([mine(), makeProject({ id: "pub2", name: "Shared", visibility: "public" })]));
    renderPage();
    expect(within(await menuFor("Mine")).queryByRole("menuitem", { name: "Share Project" })).not.toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(within(await menuFor("Shared")).getByRole("menuitem", { name: "Share Project" })).toBeInTheDocument();
  });

  it("shares a project: shows its link and copies it", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    listProjects.mockResolvedValue(reply([{ ...mine(), visibility: "public" }]));
    renderPage();
    await userEvent.click(within(await menuFor("Mine")).getByRole("menuitem", { name: "Share Project" }));

    const dialog = screen.getByRole("dialog", { name: "Share “Mine”" });
    const link = `${window.location.origin}/projects/mine1`;
    expect(within(dialog).getByLabelText("Project Link")).toHaveValue(link);
    expect(within(dialog).getByLabelText("Project Link")).toHaveAttribute("readonly");
    expect(dialog).toHaveTextContent("Anyone signed in to IconVault can open this link.");

    await userEvent.click(within(dialog).getByRole("button", { name: "Copy Link" }));
    expect(writeText).toHaveBeenCalledWith(link);
    expect(await within(dialog).findByRole("button", { name: "Copied" })).toBeInTheDocument();

    const footer = dialog.querySelector("[data-slot='dialog-footer']") as HTMLElement;
    await userEvent.click(within(footer).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("says anyone signed in can open the link of someone else's public project", async () => {
    listProjects.mockResolvedValue(reply([makeProject({ id: "pub1", name: "Theirs", owner: { id: "u2", displayName: "Grace" }, visibility: "public", access: READ_ONLY })]));
    renderPage();
    await userEvent.click(within(await menuFor("Theirs")).getByRole("menuitem", { name: "Share Project" }));
    const dialog = screen.getByRole("dialog", { name: "Share “Theirs”" });
    expect(within(dialog).getByLabelText("Project Link")).toHaveValue(`${window.location.origin}/projects/pub1`);
    expect(dialog).toHaveTextContent("Anyone signed in to IconVault can open this link.");
  });

  it("does not offer Share Project on a public draft, since only its owner can open it", async () => {
    listProjects.mockResolvedValue(reply([{ ...mine(), visibility: "public", isArchived: true }]));
    renderPage("/?status=archived");
    expect(within(await menuFor("Mine")).queryByRole("menuitem", { name: "Share Project" })).not.toBeInTheDocument();
  });

  it("offers only Duplicate on someone else's public project", async () => {
    listProjects.mockResolvedValue(reply([makeProject({ name: "Theirs", owner: { id: "u2", displayName: "Grace" }, visibility: "public", access: READ_ONLY })]));
    renderPage();
    const menu = await menuFor("Theirs");
    expect(within(menu).getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Duplicate", "Share Project"]);
  });

  it("edits details, with the type locked, and sends no purpose", async () => {
    listProjects.mockResolvedValue(reply([mine()]));
    vi.mocked(projectsApi.updateProject).mockResolvedValue(makeDetail({ name: "Renamed" }));
    renderPage();
    await userEvent.click(within(await menuFor("Mine")).getByRole("menuitem", { name: "Edit details" }));
    const dialog = screen.getByRole("dialog", { name: "Edit project" });
    expect(within(dialog).getByLabelText("Name")).toHaveValue("Mine");
    expect(within(dialog).getByLabelText("Prefix")).toHaveValue("mn");
    expect(within(dialog).getByRole("radio", { name: /Icon font/ })).toBeChecked();
    expect(within(dialog).getByRole("radio", { name: /Icon font/ })).toBeDisabled();
    expect(within(dialog).getByRole("radio", { name: "Purple" })).toBeChecked();

    await userEvent.clear(within(dialog).getByLabelText("Name"));
    await userEvent.type(within(dialog).getByLabelText("Name"), "Renamed");
    expect(within(dialog).getByLabelText("Prefix")).toHaveValue("mn");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(projectsApi.updateProject).toHaveBeenCalledWith("mine1", { name: "Renamed", description: "d", prefix: "mn", color: "#7c3aed", visibility: "private" });
    expect(await screen.findByText("Saved “Renamed”.")).toBeInTheDocument();
  });

  it("duplicates and offers to open the copy", async () => {
    listProjects.mockResolvedValue(reply([mine()]));
    vi.mocked(projectsApi.duplicateProject).mockResolvedValue(makeDetail({ id: "copy1", name: "Mine (Copy)" }));
    renderPage();
    await userEvent.click(within(await menuFor("Mine")).getByRole("menuitem", { name: "Duplicate" }));
    expect(projectsApi.duplicateProject).toHaveBeenCalledWith("mine1");
    expect(await screen.findByText("Created “Mine (Copy)”.")).toBeInTheDocument();
  });

  it("marks a project as a draft and back", async () => {
    listProjects.mockResolvedValue(reply([mine()]));
    vi.mocked(projectsApi.updateProject).mockResolvedValue(makeDetail());
    renderPage();
    await userEvent.click(within(await menuFor("Mine")).getByRole("menuitem", { name: "Mark as draft" }));
    expect(projectsApi.updateProject).toHaveBeenCalledWith("mine1", { isArchived: true });
    expect(await screen.findByText("Marked “Mine” as draft.")).toBeInTheDocument();
  });

  it("offers Unarchive for an archived project and shows an Archived badge", async () => {
    listProjects.mockResolvedValue(reply([{ ...mine(), isArchived: true }]));
    vi.mocked(projectsApi.updateProject).mockResolvedValue(makeDetail());
    renderPage("/?status=archived");
    const card = (await screen.findByRole("heading", { name: "Mine" })).closest("li") as HTMLElement;
    expect(within(card).getByText("Draft")).toBeInTheDocument();
    await userEvent.click(within(await menuFor("Mine")).getByRole("menuitem", { name: "Mark as active" }));
    expect(projectsApi.updateProject).toHaveBeenCalledWith("mine1", { isArchived: false });
  });

  it("asks before deleting and then deletes", async () => {
    listProjects.mockResolvedValue(reply([{ ...mine(), iconCount: 4 }]));
    vi.mocked(projectsApi.deleteProject).mockResolvedValue({ deletedIcons: 4, deletedFolders: 0 });
    renderPage();
    await userEvent.click(within(await menuFor("Mine")).getByRole("menuitem", { name: "Delete" }));
    const dialog = screen.getByRole("dialog", { name: "Delete “Mine”?" });
    expect(dialog).toHaveTextContent("4 icons");
    expect(projectsApi.deleteProject).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete project" }));
    expect(projectsApi.deleteProject).toHaveBeenCalledWith("mine1");
    expect(await screen.findByText("Deleted “Mine”.")).toBeInTheDocument();
  });

  it("reports a failed action with a message", async () => {
    listProjects.mockResolvedValue(reply([mine()]));
    vi.mocked(projectsApi.duplicateProject).mockRejectedValue(new ApiError("Project not found."));
    renderPage();
    await userEvent.click(within(await menuFor("Mine")).getByRole("menuitem", { name: "Duplicate" }));
    expect(await screen.findByText("Project not found.")).toBeInTheDocument();
  });

  it("keeps the delete dialog open and shows the error when deleting fails", async () => {
    listProjects.mockResolvedValue(reply([mine()]));
    vi.mocked(projectsApi.deleteProject).mockRejectedValue(new ApiError("You can only manage projects you own."));
    renderPage();
    await userEvent.click(within(await menuFor("Mine")).getByRole("menuitem", { name: "Delete" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete project" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("You can only manage projects you own.");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});

describe("making a project public or private", () => {
  const menuFor = async (name: string) => {
    await userEvent.click(await screen.findByRole("button", { name: `Actions for ${name}` }));
    return screen.getByRole("menu", { name: `Actions for ${name}` });
  };

  it("shows Make Public on a private project and Make Private on a public one, before Mark as Draft", async () => {
    listProjects.mockResolvedValue(reply([makeProject({ name: "Hidden", visibility: "private" }), makeProject({ name: "Open", visibility: "public" })]));
    renderPage();
    expect(within(await menuFor("Hidden")).getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Edit Details", "Duplicate", "Make Public", "Mark as Draft", "Delete"]);
    await userEvent.keyboard("{Escape}");
    expect(within(await menuFor("Open")).getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Edit Details", "Duplicate", "Share Project", "Make Private", "Mark as Draft", "Delete"]);
  });

  it("offers neither it nor Share Project on a draft, public or private", async () => {
    listProjects.mockResolvedValue(reply([makeProject({ name: "Public Draft", visibility: "public", isArchived: true }), makeProject({ name: "Private Draft", visibility: "private", isArchived: true })]));
    renderPage("/?status=archived");
    expect(within(await menuFor("Public Draft")).getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Edit Details", "Duplicate", "Mark as Active", "Delete"]);
    await userEvent.keyboard("{Escape}");
    expect(within(await menuFor("Private Draft")).getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Edit Details", "Duplicate", "Mark as Active", "Delete"]);
  });

  it("does not offer it on someone else's project you cannot manage", async () => {
    listProjects.mockResolvedValue(reply([makeProject({ name: "Theirs", owner: { id: "u2", displayName: "Grace" }, visibility: "public", access: READ_ONLY })]));
    renderPage();
    const menu = await menuFor("Theirs");
    expect(within(menu).queryByRole("menuitem", { name: "Make Private" })).not.toBeInTheDocument();
  });

  it("offers it on another user's project when you can manage it, as admins can", async () => {
    listProjects.mockResolvedValue(reply([makeProject({ name: "Graces", owner: { id: "u2", displayName: "Grace" }, visibility: "private" })]));
    renderPage();
    expect(within(await menuFor("Graces")).getByRole("menuitem", { name: "Make Public" })).toBeInTheDocument();
  });

  it("asks before making a project public, then changes it", async () => {
    listProjects.mockResolvedValue(reply([makeProject({ id: "v1", name: "Hidden", visibility: "private" })]));
    vi.mocked(projectsApi.updateProject).mockResolvedValue(makeDetail({ id: "v1", visibility: "public" }));
    renderPage();
    await userEvent.click(within(await menuFor("Hidden")).getByRole("menuitem", { name: "Make Public" }));
    const dialog = screen.getByRole("dialog", { name: "Make Project Public" });
    expect(dialog).toHaveTextContent("Are you sure you want to make “Hidden” public?");
    expect(projectsApi.updateProject).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole("button", { name: "Make Public" }));
    expect(projectsApi.updateProject).toHaveBeenCalledWith("v1", { visibility: "public" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    // The toast stays on the page, not inside the dialog that just closed.
    expect(screen.getByText("“Hidden” is now public.").closest("dialog")).toBeNull();
  });

  it("shows a toast after making a project private", async () => {
    listProjects.mockResolvedValue(reply([makeProject({ id: "v4", name: "Open", visibility: "public" })]));
    vi.mocked(projectsApi.updateProject).mockResolvedValue(makeDetail({ id: "v4", visibility: "private" }));
    renderPage();
    await userEvent.click(within(await menuFor("Open")).getByRole("menuitem", { name: "Make Private" }));
    await userEvent.click(within(screen.getByRole("dialog", { name: "Make Project Private" })).getByRole("button", { name: "Make Private" }));
    expect(projectsApi.updateProject).toHaveBeenCalledWith("v4", { visibility: "private" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText("“Open” is now private.").closest("dialog")).toBeNull();
  });

  it("asks before making a project private, and changes nothing on Cancel", async () => {
    listProjects.mockResolvedValue(reply([makeProject({ id: "v2", name: "Open", visibility: "public" })]));
    renderPage();
    await userEvent.click(within(await menuFor("Open")).getByRole("menuitem", { name: "Make Private" }));
    const dialog = screen.getByRole("dialog", { name: "Make Project Private" });
    expect(dialog).toHaveTextContent("Are you sure you want to make “Open” private?");
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(projectsApi.updateProject).not.toHaveBeenCalled();
  });

  it("keeps the dialog open and shows the error when the change fails", async () => {
    listProjects.mockResolvedValue(reply([makeProject({ id: "v3", name: "Open", visibility: "public" })]));
    vi.mocked(projectsApi.updateProject).mockRejectedValue(new ApiError("You can only manage projects you own."));
    renderPage();
    await userEvent.click(within(await menuFor("Open")).getByRole("menuitem", { name: "Make Private" }));
    const dialog = screen.getByRole("dialog", { name: "Make Project Private" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Make Private" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("You can only manage projects you own.");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});

describe("copying a found icon", () => {
  async function openCopy() {
    const found = { ...makeIcon({ id: "ic1", projectId: "src1", name: "Arrow Left" }), project: { id: "src1", name: "Feather", prefix: "f", color: "#000000", visibility: "public" as const, purpose: "sprite" as const } };
    searchIcons.mockResolvedValue({ icons: [found], total: 1, page: 1, limit: 24 });
    listProjects.mockImplementation(async (params) =>
      params?.scope === "mine" ? reply([makeProject({ id: "mineA", name: "Mine A" }), makeProject({ id: "ro", name: "Read only", access: READ_ONLY }), makeProject({ id: "mineB", name: "Mine B" })]) : reply([]),
    );
    vi.mocked(foldersApi.listFolders).mockResolvedValue({ folders: [makeFolder({ id: "fa", name: "UI" }), makeFolder({ id: "fb", name: "Arrows", parentId: "fa" })], uncategorizedCount: 0 });
    renderPage();
    await userEvent.type(await screen.findByRole("searchbox"), "arrow");
    await userEvent.click(await screen.findByRole("button", { name: "Copy Arrow Left to a project" }));
    return screen.getByRole("dialog", { name: "Copy to project" });
  }

  it("offers only projects you can edit, with an indented folder list", async () => {
    const dialog = await openCopy();
    const project = await within(dialog).findByLabelText("Project");
    expect(within(project).getAllByRole("option").map((o) => o.textContent)).toEqual(["Mine A", "Mine B"]);
    expect(project).toHaveValue("mineA");
    await waitFor(() => expect(within(dialog).getByLabelText("Folder")).toHaveTextContent("Arrows"));
    expect(within(within(dialog).getByLabelText("Folder")).getAllByRole("option").map((o) => o.textContent?.trim())).toEqual(["Project root", "UI", "Arrows"]);
  });

  it("copies into the chosen project, folder and strategy", async () => {
    vi.mocked(iconsApi.copyIcons).mockResolvedValue({ created: [makeIcon()], replaced: [], skipped: [], errors: [], foldersCreated: 0 });
    const dialog = await openCopy();
    await userEvent.selectOptions(await within(dialog).findByLabelText("Project"), "mineB");
    await waitFor(() => expect(foldersApi.listFolders).toHaveBeenCalledWith("mineB"));
    await userEvent.selectOptions(await within(dialog).findByLabelText("If an icon with that name exists"), "skip");
    await userEvent.click(within(dialog).getByRole("button", { name: "Copy icon" }));
    expect(iconsApi.copyIcons).toHaveBeenCalledWith("mineB", { sourceProjectId: "src1", iconIds: ["ic1"], folderId: null, strategy: "skip" });
    expect(await screen.findByText("Copied to Mine B.")).toBeInTheDocument();
  });

  it("explains when the icon was skipped, and shows a failure inside the dialog", async () => {
    vi.mocked(iconsApi.copyIcons).mockResolvedValueOnce({ created: [], replaced: [], skipped: [{ name: "Arrow Left", reason: "An icon with that name already exists." }], errors: [], foldersCreated: 0 });
    const dialog = await openCopy();
    await within(dialog).findByLabelText("Project");
    await userEvent.click(within(dialog).getByRole("button", { name: "Copy icon" }));
    expect(await screen.findByText("Skipped: An icon with that name already exists.")).toBeInTheDocument();
  });

  it("shows a server failure inside the dialog", async () => {
    vi.mocked(iconsApi.copyIcons).mockRejectedValue(new ApiError("Project not found."));
    const dialog = await openCopy();
    await within(dialog).findByLabelText("Project");
    await userEvent.click(within(dialog).getByRole("button", { name: "Copy icon" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Project not found.");
  });
});
