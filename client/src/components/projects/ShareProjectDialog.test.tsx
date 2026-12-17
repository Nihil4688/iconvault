// Tests for the Share box: who sees what, adding people from the list and by email, changing and removing access, general access, and failures.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/http";
import * as sharingApi from "../../api/sharing";
import type { ProjectSharing } from "../../api/types";
import { OWN, READ_ONLY, makeProject } from "../../test/fixtures";
import ShareProjectDialog from "./ShareProjectDialog";

vi.mock("../../context/AuthContext", () => ({ useAuth: () => ({ currentUser: { id: "u1", displayName: "Ada", email: "ada@example.com" } }) }));
vi.mock("../../api/sharing");

const person = (id: string, displayName: string) => ({ id, displayName, email: `${displayName.toLowerCase()}@example.com`, picture: null });
const ORG = { id: "o1", name: "example.com" };
const EDITOR = { ...OWN, canManage: false };

function sharing(over: Partial<ProjectSharing> = {}): ProjectSharing {
  return {
    visibility: "private",
    isArchived: false,
    organizationRole: "viewer",
    organization: ORG,
    allowEditorSharing: true,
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

function renderBox(access = OWN, visibility: "private" | "public" = "private") {
  render(<ShareProjectDialog open project={makeProject({ id: "p1", name: "Feather", visibility, access })} onClose={() => {}} onChanged={onChanged} />);
  return screen.getByRole("dialog", { name: "Share library" });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(sharingApi.getSharing).mockResolvedValue(sharing());
  vi.mocked(sharingApi.listMembers).mockResolvedValue({ organization: ORG, members: [person("u2", "Ben"), { ...person("u3", "Cara"), picture: "https://photos.test/cara.png" }], match: null });
});

describe("ShareProjectDialog", () => {
  it("shows people who may only view the same box without the controls, and looks nobody up", async () => {
    vi.mocked(sharingApi.getSharing).mockResolvedValue(sharing({ visibility: "public", organization: null, access: READ_ONLY, owner: { ...person("u9", "Grace"), email: "" }, people: [] }));
    const box = renderBox(READ_ONLY, "public");
    expect(await within(box).findByText("Grace")).toBeInTheDocument();
    expect(box).toHaveTextContent("Only the owner and editors can add people to this library.");
    expect(within(box).queryByRole("combobox")).not.toBeInTheDocument();
    expect(within(box).getByRole("button", { name: "Copy link" })).toHaveAttribute("title", `${window.location.origin}/projects/p1`);
    expect(box).toHaveTextContent("Anyone signed in to IconVault can view this library and copy its icons.");
    expect(within(box).queryByLabelText("Add People")).not.toBeInTheDocument();
    expect(sharingApi.listMembers).not.toHaveBeenCalled();
  });

  it("gives the owner of a public library the full box", async () => {
    vi.mocked(sharingApi.getSharing).mockResolvedValue(sharing({ visibility: "public" }));
    renderBox(OWN, "public");
    expect(await screen.findByLabelText("Add People")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Who can open this library: Public" })).toBeInTheDocument();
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

  it("is view only for a private library: no choice of access, and people can still be removed", async () => {
    vi.mocked(sharingApi.removePerson).mockResolvedValue(sharing({ people: [] }));
    const box = renderBox();
    await userEvent.type(await screen.findByLabelText("Add People"), "zed@other.com");
    expect(within(box).queryByLabelText("Access for new people")).not.toBeInTheDocument();
    expect(within(box).getAllByText("Can view")).toHaveLength(2);
    expect(box).not.toHaveTextContent("Can edit");
    expect(within(box).queryByRole("checkbox")).not.toBeInTheDocument();
    await choose(/^Access for Ben/, "Remove access");
    expect(sharingApi.removePerson).toHaveBeenCalledWith("p1", "u2");
    await waitFor(() => expect(within(box).queryByText("Ben")).not.toBeInTheDocument());
  });

  it("goes back to view only when an editor was chosen before the library became private", async () => {
    vi.mocked(sharingApi.getSharing).mockResolvedValue(sharing({ visibility: "public" }));
    vi.mocked(sharingApi.updateSharing).mockResolvedValue(sharing());
    vi.mocked(sharingApi.addPeople).mockResolvedValue(sharing());
    renderBox(OWN, "public");
    await userEvent.type(await screen.findByLabelText("Add People"), "zed@other.com");
    await userEvent.selectOptions(screen.getByLabelText("Access for new people"), "editor");
    await choose(/^Who can open this library/, "Only people invited");
    await waitFor(() => expect(screen.queryByLabelText("Access for new people")).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole("button", { name: "Invite" }));
    expect(sharingApi.addPeople).toHaveBeenCalledWith("p1", [{ email: "zed@other.com" }], "viewer");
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

  it("shares with the organization and turns editor sharing off", async () => {
    vi.mocked(sharingApi.updateSharing).mockResolvedValue(sharing({ visibility: "organization" }));
    renderBox();
    expect(await screen.findByRole("button", { name: "Who can open this library: Only people invited" })).toBeInTheDocument();
    await choose(/^Who can open this library/, "Everyone at example.com");
    expect(sharingApi.updateSharing).toHaveBeenCalledWith("p1", { visibility: "organization" });
    await screen.findByRole("button", { name: "Who can open this library: Everyone at example.com" });
    await choose(/^Access for the organization/, "Can edit");
    expect(sharingApi.updateSharing).toHaveBeenLastCalledWith("p1", { organizationRole: "editor" });
    await userEvent.click(screen.getByRole("checkbox", { name: /Allow editors/ }));
    expect(sharingApi.updateSharing).toHaveBeenLastCalledWith("p1", { allowEditorSharing: false });
  });

  it("offers no organization when the owner has none, and explains the choices", async () => {
    vi.mocked(sharingApi.getSharing).mockResolvedValue(sharing({ organization: null }));
    renderBox();
    await userEvent.click(await screen.findByRole("button", { name: /^Who can open this library/ }));
    expect(screen.getAllByRole("menuitemradio").map((item) => item.textContent)).toEqual(["Only people invited", "Public"]);
    await userEvent.keyboard("{Escape}");
    await userEvent.click(screen.getByRole("button", { name: "About general access" }));
    expect(screen.getByText(/Listed in Community/)).toBeInTheDocument();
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
