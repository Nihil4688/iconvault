// Tests for the Unicode Starting Point section of a font library's Settings: checking the value, the confirmation before every icon is renumbered, and read-only for others.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as projectsApi from "../../api/projects";
import type { ProjectDetail } from "../../api/types";
import { ToastProvider } from "../../context/ToastContext";
import { READ_ONLY, makeDetail } from "../../test/fixtures";
import StartCodepointSettings from "./StartCodepointSettings";

vi.mock("../../api/projects");
const setStart = vi.mocked(projectsApi.setStartCodepoint);

function setup(project: ProjectDetail = makeDetail({ id: "p1", purpose: "font", iconCount: 12, startCodepoint: "E001" })) {
  const onChanged = vi.fn();
  const view = render(
    <ToastProvider>
      <StartCodepointSettings project={project} className="" onChanged={onChanged} />
    </ToastProvider>,
  );
  return { onChanged, rerender: (next: ProjectDetail) => view.rerender(<ToastProvider><StartCodepointSettings project={next} className="" onChanged={onChanged} /></ToastProvider>) };
}
const field = () => screen.getByRole("textbox", { name: "Starting Point" });
const change = () => screen.getByRole("button", { name: "Change Starting Point" });

beforeEach(() => vi.resetAllMocks());

describe("Unicode Starting Point in Settings", () => {
  it("shows the saved value and only offers the change once it differs", async () => {
    setup();
    expect(field()).toHaveValue("E001");
    expect(change()).toBeDisabled();
    await userEvent.clear(field());
    await userEvent.type(field(), "e101");
    expect(change()).toBeEnabled();
  });

  it("asks first, saying the existing icons' values are updated, and changes nothing on Cancel", async () => {
    setup();
    await userEvent.clear(field());
    await userEvent.type(field(), "e101");
    await userEvent.click(change());
    const dialog = screen.getByRole("dialog", { name: "Change Unicode Starting Point?" });
    expect(dialog).toHaveTextContent("The starting point changes from E001 to E101.");
    expect(dialog).toHaveTextContent("The Unicode values of the existing icons are updated: they are numbered again from E101, in their current order (E101, E102, …).");
    expect(dialog).toHaveTextContent("Fonts already built and code that uses the old values will no longer match.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(setStart).not.toHaveBeenCalled();
  });

  it("applies the change only after confirming, then reloads and says how many icons changed", async () => {
    setStart.mockResolvedValue({ startCodepoint: "E101", renumbered: 12 });
    const { onChanged } = setup();
    await userEvent.clear(field());
    await userEvent.type(field(), "e101");
    await userEvent.click(change());
    await userEvent.click(within(screen.getByRole("dialog", { name: "Change Unicode Starting Point?" })).getByRole("button", { name: "Change and Update Icons" }));
    await waitFor(() => expect(setStart).toHaveBeenCalledWith("p1", "E101"));
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Unicode values now start at E101. 12 icons renumbered.")).toBeInTheDocument();
  });

  it("keeps the dialog open with the reason when the server refuses", async () => {
    setStart.mockRejectedValue(new Error("No room."));
    const { onChanged } = setup();
    await userEvent.clear(field());
    await userEvent.type(field(), "E101");
    await userEvent.click(change());
    const dialog = screen.getByRole("dialog", { name: "Change Unicode Starting Point?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Change and Update Icons" }));
    expect(await within(dialog).findByText("No room.")).toBeInTheDocument();
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("explains a value it cannot use, without asking", async () => {
    setup();
    await userEvent.clear(field());
    await userEvent.type(field(), "D000");
    await userEvent.click(change());
    expect(screen.getByText("Choose a value from E000 to F8FF (the Private Use Area).")).toBeInTheDocument();
    await userEvent.clear(field());
    await userEvent.type(field(), "F8FA");
    await userEvent.click(change());
    expect(screen.getByText("This library has 12 icons, so the values would go past F8FF. Choose F8F4 or lower.")).toBeInTheDocument();
    await userEvent.clear(field());
    await userEvent.type(field(), "E0");
    await userEvent.click(change());
    expect(screen.getByText("Use 4 hex digits, for example E001.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("says nothing changes for existing icons in an empty library", async () => {
    setup(makeDetail({ id: "p1", purpose: "font", iconCount: 0, startCodepoint: "E001" }));
    await userEvent.clear(field());
    await userEvent.type(field(), "E500");
    await userEvent.click(change());
    expect(screen.getByRole("dialog", { name: "Change Unicode Starting Point?" })).toHaveTextContent("This library has no icons yet, so only new icons are affected.");
  });

  it("follows a value saved elsewhere", () => {
    const { rerender } = setup();
    rerender(makeDetail({ id: "p1", purpose: "font", iconCount: 12, startCodepoint: "E300" }));
    expect(field()).toHaveValue("E300");
  });

  it("is read only for people who cannot manage the library", () => {
    setup(makeDetail({ id: "p1", purpose: "font", iconCount: 3, access: READ_ONLY }));
    expect(field()).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Change Starting Point" })).not.toBeInTheDocument();
    expect(screen.getByText("Only the owner can change it.")).toBeInTheDocument();
  });
});
