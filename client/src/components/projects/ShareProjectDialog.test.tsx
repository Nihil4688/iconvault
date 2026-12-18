// Tests for the Share box: who sees what, adding people from the list and by email, changing and removing access, general access, and failures.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/http";
import * as projectsApi from "../../api/projects";
import * as sharingApi from "../../api/sharing";
import type { ProjectSharing } from "../../api/types";
import { OWN, READ_ONLY, makeProject } from "../../test/fixtures";
import ShareProjectDialog from "./ShareProjectDialog";

vi.mock("../../context/AuthContext", () => ({ useAuth: () => ({ currentUser: { id: "u1", displayName: "Ada", email: "ada@example.com" } }) }));
vi.mock("../../api/sharing");
vi.mock("../../api/projects");

const person = (id: string, displayName: string) => ({ id, displayName, email: `${displayName.toLowerCase()}@example.com`, picture: null });
const ORG = { id: "o1", name: "example.com" };
const EDITOR = { ...OWN, canManage: false };

function sharing(over: Partial<ProjectSharing> = {}): ProjectSharing {
  return {
    visibility: "private",
    isArchived: false,
    organizationRole: "viewer",
    groupId: null,
    organization: ORG,
    owner: person("u1", "Ada"),
    people: [{ ...person("u2", "Ben"), role: "viewer", addedBy: "Ada", addedAt: "2026-12-01T00:00:00.000Z" }],
    access: OWN,
    ...over,
  };
}

const onChanged = vi.fn();
// Opens one of the dropdowns and picks an option.
async function choose(button: RegExp, option: string) {
  await userEvent.click(screen.getByRole("button", { name: button }));
  await userEvent.click(await screen.findByRole("menuitemradio", { name: option }));
}

function renderBox(access = OWN, visibility: "private" | "organization" = "private") {
  render(<ShareProjectDialog open project={makeProject({ id: "p1", name: "Feather", visibility, access })} onClose={() => {}} onChanged={onChanged} />);
  return screen.getByRole("dialog", { name: "Share library" });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(sharingApi.getSharing).mockResolvedValue(sharing());
  vi.mocked(projectsApi.listCommunityGroups).mockResolvedValue([]);
  vi.mocked(sharingApi.listMembers).mockResolvedValue({ organization: ORG, members: [person("u2", "Ben"), { ...person("u3", "Cara"), picture: "https://photos.test/cara.png" }], match: null });
});

describe("ShareProjectDialog", () => {
  it("shows people who may only view the same box without the controls, and looks nobody up", async () => {
    vi.mocked(sharingApi.getSharing).mockResolvedValue(sharing({ visibility: "organization", access: READ_ONLY, owner: { ...person("u9", "Grace"), email: "" }, people: [] }));
    const box = renderBox(READ_ONLY, "organization");
    expect(await within(box).findByText("Grace")).toBeInTheDocument();
    expect(box).toHaveTextContent("Only the owner and editors can add people to this library.");
    expect(within(box).queryByRole("combobox")).not.toBeInTheDocument();
    expect(within(box).getByRole("button", { name: "Copy link" })).toHaveAttribute("title", `${window.location.origin}/projects/p1`);
    expect(box).toHaveTextContent("Sync Community");
    expect(within(box).getByText("Only view")).toBeInTheDocument();
    expect(box).toHaveTextContent("They can only view it and copy icons");
    expect(within(box).queryByLabelText("Add People")).not.toBeInTheDocument();
    expect(sharingApi.listMembers).not.toHaveBeenCalled();
  });

  it("suggests people with their photo while typing, and Enter picks the first", async () => {
    renderBox();
    const input = await screen.findByLabelText("Add People");
    await userEvent.type(input, "ca");
    const list = await screen.findByRole("list", { name: "Suggested people" });
    expect(within(list).getAllByRole("button")).toHaveLength(1);
    const photo = list.querySelector("img") as HTMLImageElement;
    expect(photo).toHaveAttribute("src", "https://photos.test/cara.png");
    fireEvent.error(photo);
    expect(within(list).getByText("CA", { selector: "[aria-hidden]" })).toBeInTheDocument();
    await userEvent.keyboard("{Enter}");
    expect(within(screen.getByRole("list", { name: "People to add" })).getByText("Cara")).toBeInTheDocument();
  });

  it("finds someone outside the organization by full email, and says when nobody matches", async () => {
    vi.mocked(sharingApi.listMembers).mockImplementation(async (search) => ({ organization: ORG, members: [], match: search === "zed@other.com" ? { ...person("u7", "Zed"), email: "zed@other.com" } : null }));
    vi.mocked(sharingApi.addPeople).mockResolvedValue(sharing());
    renderBox();
    const input = await screen.findByLabelText("Add People");
    await userEvent.type(input, "ze");
    expect(await screen.findByText("No one found. Type their full email address.")).toBeInTheDocument();
    await userEvent.type(input, "d@other.com");
    await userEvent.click(await screen.findByRole("button", { name: /Zed/ }));
    await userEvent.click(screen.getByRole("button", { name: "Invite" }));
    expect(sharingApi.addPeople).toHaveBeenCalledWith("p1", [{ email: "zed@other.com" }], "viewer");
  });

  it("lets people invited to a private library view or edit it, and still be removed", async () => {
    vi.mocked(sharingApi.removePerson).mockResolvedValue(sharing({ people: [] }));
    vi.mocked(sharingApi.addPeople).mockResolvedValue(sharing());
    const box = renderBox();
    expect(await within(box).findByText(/Only the people above can open it\. Each one can view it or edit it/)).toBeInTheDocument();
    await userEvent.type(await screen.findByLabelText("Add People"), "zed@other.com");
    await userEvent.selectOptions(within(box).getByLabelText("Access for new people"), "editor");
    await userEvent.click(screen.getByRole("button", { name: "Invite" }));
    expect(sharingApi.addPeople).toHaveBeenCalledWith("p1", [{ email: "zed@other.com" }], "editor");
    expect(within(box).queryByRole("checkbox")).not.toBeInTheDocument();
    await userEvent.click(within(box).getByRole("button", { name: /^Access for Ben/ }));
    expect(screen.getAllByRole("menuitemradio").map((item) => item.textContent)).toEqual(["Can view", "Can edit", "Remove access"]);
    await userEvent.click(screen.getByRole("menuitemradio", { name: "Remove access" }));
    expect(sharingApi.removePerson).toHaveBeenCalledWith("p1", "u2");
    await waitFor(() => expect(within(box).queryByText("Ben")).not.toBeInTheDocument());
  });

  it("closes the suggestions on a click outside the email field, keeping what was typed", async () => {
    const box = renderBox();
    const input = await screen.findByLabelText("Add People");
    await userEvent.type(input, "ca");
    expect(await screen.findByRole("list", { name: "Suggested people" })).toBeInTheDocument();
    await userEvent.click(within(box).getByRole("heading", { name: "General Access" }));
    expect(screen.queryByRole("list", { name: "Suggested people" })).not.toBeInTheDocument();
    expect(input).toHaveValue("ca");
    await userEvent.click(input);
    expect(await screen.findByRole("list", { name: "Suggested people" })).toBeInTheDocument();
  });

  it("adds a colleague picked from the list as an editor", async () => {
    vi.mocked(sharingApi.getSharing).mockResolvedValue(sharing({ visibility: "organization" }));
    vi.mocked(sharingApi.addPeople).mockResolvedValue(sharing({ visibility: "organization", people: [{ ...person("u3", "Cara"), role: "editor", addedBy: "Ada", addedAt: "2026-12-01T00:00:00.000Z" }] }));
    renderBox();
    await userEvent.click(await screen.findByLabelText("Add People"));
    const list = await screen.findByRole("list", { name: "Suggested people" });
    expect(within(list).getByRole("button", { name: /Ben.*Already has access/ })).toBeDisabled();
    await userEvent.click(within(list).getByRole("button", { name: /Cara/ }));
    await userEvent.selectOptions(screen.getByLabelText("Access for new people"), "editor");
    await userEvent.click(screen.getByRole("button", { name: "Invite" }));
    expect(sharingApi.addPeople).toHaveBeenCalledWith("p1", [{ userId: "u3" }], "editor");
    expect(await screen.findByRole("button", { name: "Access for Cara: Can edit" })).toBeInTheDocument();
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("adds someone by full email, and refuses half an email", async () => {
    vi.mocked(sharingApi.addPeople).mockResolvedValue(sharing());
    renderBox();
    const input = await screen.findByLabelText("Add People");
    await userEvent.type(input, "zed");
    await userEvent.click(screen.getByRole("button", { name: "Invite" }));
    expect(screen.getByRole("alert")).toHaveTextContent("type their full email address");
    expect(sharingApi.addPeople).not.toHaveBeenCalled();
    await userEvent.type(input, "@Other.com");
    await userEvent.click(screen.getByRole("button", { name: "Invite" }));
    expect(sharingApi.addPeople).toHaveBeenCalledWith("p1", [{ email: "zed@other.com" }], "viewer");
    await waitFor(() => expect(input).toHaveValue(""));
  });

  it("keeps the typed email and shows the reason when adding fails", async () => {
    vi.mocked(sharingApi.addPeople).mockRejectedValue(new ApiError("Nobody with that email has signed in.", 404));
    renderBox();
    const input = await screen.findByLabelText("Add People");
    await userEvent.type(input, "zed@other.com");
    await userEvent.click(screen.getByRole("button", { name: "Invite" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nobody with that email has signed in.");
    expect(input).toHaveValue("zed@other.com");
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("changes and removes access", async () => {
    vi.mocked(sharingApi.getSharing).mockResolvedValue(sharing({ visibility: "organization" }));
    vi.mocked(sharingApi.changeRole).mockResolvedValue(sharing({ visibility: "organization" }));
    vi.mocked(sharingApi.removePerson).mockResolvedValue(sharing({ visibility: "organization", people: [] }));
    renderBox();
    await screen.findByRole("button", { name: /^Access for Ben/ });
    await choose(/^Access for Ben/, "Can edit");
    expect(sharingApi.changeRole).toHaveBeenCalledWith("p1", "u2", "editor");
    await choose(/^Access for Ben/, "Remove access");
    expect(sharingApi.removePerson).toHaveBeenCalledWith("p1", "u2");
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Access for Ben/ })).not.toBeInTheDocument());
  });

  it("shares with Sync Community, which is view only, once a Community group is picked", async () => {
    vi.mocked(projectsApi.listCommunityGroups).mockResolvedValue([{ id: "g9", name: "Brand Essentials", ownerName: "Grace", projectCount: 2, mine: false }]);
    vi.mocked(projectsApi.updateProject).mockResolvedValue({} as never);
    renderBox();
    expect(await screen.findByRole("button", { name: "Who can open this library: Only people invited" })).toBeInTheDocument();
    await choose(/^Who can open this library/, "Sync Community");
    // Nothing is saved yet: the group comes first, with no default.
    expect(sharingApi.updateSharing).not.toHaveBeenCalled();
    expect(projectsApi.updateProject).not.toHaveBeenCalled();
    const field = await screen.findByRole("combobox", { name: /^Community group/ });
    await waitFor(() => expect(field).toBeEnabled());
    expect(field).toHaveValue("");
    expect(screen.getByRole("option", { name: "Select the group" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Share" })).toBeDisabled();
    vi.mocked(sharingApi.getSharing).mockResolvedValue(sharing({ visibility: "organization", groupId: "g9" }));
    await userEvent.selectOptions(field, "g9");
    await userEvent.click(screen.getByRole("button", { name: "Share" }));
    expect(projectsApi.updateProject).toHaveBeenCalledWith("p1", { visibility: "organization", groupId: "g9" });
    await screen.findByText("Shared with Sync Community.");
    expect(screen.queryByRole("button", { name: "Share" })).not.toBeInTheDocument();
    // Once shared, the same dropdown shows its group and moves it.
    expect(screen.getByRole("combobox", { name: /^Community group/ })).toHaveValue("g9");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: /^Community group/ }), "general");
    expect(projectsApi.updateProject).toHaveBeenLastCalledWith("p1", { groupId: null });
    await screen.findByRole("button", { name: "Who can open this library: Sync Community" });
    expect(screen.queryByRole("button", { name: /^Access for the organization/ })).not.toBeInTheDocument();
    expect(screen.getByText("Only view")).toBeInTheDocument();
    expect(screen.getByText(/Everyone in the organization can find it in Community/)).toBeInTheDocument();
    expect(screen.queryByText(/Allow editors/)).not.toBeInTheDocument();
  });

  it("shares into a new group of your own, and moves a Sync Community library into another new one", async () => {
    vi.mocked(projectsApi.updateProject).mockResolvedValue({} as never);
    vi.mocked(projectsApi.createProjectGroup).mockResolvedValueOnce({ id: "g5", name: "Payment icons", projectCount: 0, canManage: true }).mockResolvedValueOnce({ id: "g6", name: "Flags", projectCount: 0, canManage: true });
    renderBox();
    await screen.findByRole("button", { name: "Who can open this library: Only people invited" });
    await choose(/^Who can open this library/, "Sync Community");
    const field = await screen.findByRole("combobox", { name: /^Community group/ });
    await waitFor(() => expect(field).toBeEnabled());
    await userEvent.selectOptions(field, "new-group");
    expect(screen.getByRole("button", { name: "Share" })).toBeDisabled();
    await userEvent.type(screen.getByRole("textbox", { name: /^New group name/ }), "Payment icons");
    vi.mocked(sharingApi.getSharing).mockResolvedValue(sharing({ visibility: "organization", groupId: "g5" }));
    await userEvent.click(screen.getByRole("button", { name: "Share" }));
    expect(projectsApi.createProjectGroup).toHaveBeenCalledWith("Payment icons");
    expect(projectsApi.updateProject).toHaveBeenCalledWith("p1", { visibility: "organization", groupId: "g5" });
    await screen.findByText("Shared with Sync Community.");

    // Already shared: picking "+ New group…" waits for a name and Move.
    await userEvent.selectOptions(screen.getByRole("combobox", { name: /^Community group/ }), "new-group");
    expect(projectsApi.updateProject).toHaveBeenCalledTimes(1);
    await userEvent.type(screen.getByRole("textbox", { name: /^New group name/ }), "Flags");
    vi.mocked(sharingApi.getSharing).mockResolvedValue(sharing({ visibility: "organization", groupId: "g6" }));
    await userEvent.click(screen.getByRole("button", { name: "Move" }));
    expect(projectsApi.updateProject).toHaveBeenLastCalledWith("p1", { groupId: "g6" });
    await screen.findByText("Moved to the new group.");
    expect(screen.queryByRole("button", { name: "Move" })).not.toBeInTheDocument();
  });

  it("goes back to Only people invited when picking a Community group is cancelled", async () => {
    vi.mocked(projectsApi.listCommunityGroups).mockResolvedValue([]);
    renderBox();
    await screen.findByRole("button", { name: "Who can open this library: Only people invited" });
    await choose(/^Who can open this library/, "Sync Community");
    await screen.findByRole("combobox", { name: /^Community group/ });
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("combobox", { name: /^Community group/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Who can open this library: Only people invited" })).toBeInTheDocument();
    expect(projectsApi.updateProject).not.toHaveBeenCalled();
  });

  it("offers no Sync Community when the owner has no organization, and explains the choices", async () => {
    vi.mocked(sharingApi.getSharing).mockResolvedValue(sharing({ organization: null }));
    renderBox();
    await userEvent.click(await screen.findByRole("button", { name: /^Who can open this library/ }));
    expect(screen.getAllByRole("menuitemradio").map((item) => item.textContent)).toEqual(["Only people invited"]);
    await userEvent.keyboard("{Escape}");
    await userEvent.click(screen.getByRole("button", { name: "About general access" }));
    expect(screen.getByText("Only people invited:")).toBeInTheDocument();
  });

  it("lets an editor add people but change nothing else", async () => {
    vi.mocked(sharingApi.getSharing).mockResolvedValue(sharing({ visibility: "organization", access: EDITOR }));
    renderBox(EDITOR);
    expect(await screen.findByLabelText("Add People")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Access for Ben/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Who can open this library/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });
});
