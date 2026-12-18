// Tests for the folder tree: structure and counts, selection, expanding, the folder actions and their dialogs, read-only mode, and dropping icons on folders.
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FolderWithCount } from "../../api/types";
import { DRAG_TYPE } from "../../lib/dragIcons";
import { makeFolder } from "../../test/fixtures";
import FolderTree from "./FolderTree";

const ui = makeFolder({ id: "ui", name: "UI", iconCount: 2 });
const arrows = makeFolder({ id: "arrows", name: "Arrows", parentId: "ui", iconCount: 3 });
const brand = makeFolder({ id: "brand", name: "Brand", orderIndex: 1, iconCount: 1 });

function setup(over: Partial<React.ComponentProps<typeof FolderTree>> = {}) {
  const props = {
    folders: [ui, arrows, brand] as FolderWithCount[],
    uncategorizedCount: 4,
    totalCount: 10,
    selected: "all",
    onSelect: vi.fn(),
    canEdit: true,
    onCreate: vi.fn().mockResolvedValue(undefined),
    onRename: vi.fn().mockResolvedValue(undefined),
    onMove: vi.fn().mockResolvedValue(undefined),
    onDelete: vi.fn().mockResolvedValue(undefined),
    onDropIcons: vi.fn(),
    ...over,
  };
  render(<FolderTree {...props} />);
  return props;
}

const rowOf = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}`) }).parentElement as HTMLElement;
const dragData = (ids: string[]) => ({ types: [DRAG_TYPE], getData: () => JSON.stringify(ids), dropEffect: "" });

beforeEach(() => vi.clearAllMocks());

describe("structure", () => {
  it("lists All Icons, Uncategorized and the categories with counts that include subcategories", () => {
    setup();
    expect(screen.getByRole("navigation", { name: "Folders" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Folders" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New Category" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /All Icons/ })).toHaveTextContent("10");
    expect(screen.getByRole("button", { name: /Uncategorized/ })).toHaveTextContent("4");
    expect(screen.getByRole("button", { name: /^UI/ })).toHaveTextContent("5");
    expect(screen.getByRole("button", { name: /^Arrows/ })).toHaveTextContent("3");
    expect(screen.getByRole("button", { name: /^Brand/ })).toHaveTextContent("1");
  });

  it("aligns All Icons with the category tree and keeps New Category outside the scrolling list", () => {
    setup();
    const navigation = screen.getByRole("navigation", { name: "Folders" });
    const scrollingList = within(navigation).getAllByRole("list")[0];
    const allIconsRow = screen.getByRole("button", { name: /All Icons/ }).closest("div.group");
    const createCategory = screen.getByRole("button", { name: "New Category" });
    const categoryRows = ["All Icons", "Uncategorized", "UI", "Arrows", "Brand"].map((name) =>
      screen.getByRole("button", { name: new RegExp(`^${name}`) }),
    );
    const countClassNames = categoryRows.slice(0, 3).map((row) => row.lastElementChild?.className);
    const nestedCategoryList = screen.getByRole("button", { name: /^UI/ }).closest("li")?.querySelector("ul");

    expect(scrollingList).toHaveClass("overflow-y-auto");
    expect(allIconsRow?.firstElementChild).toHaveClass("h-6", "w-6");
    expect(allIconsRow).toHaveStyle({ paddingLeft: "4px" });
    expect(categoryRows.every((row) => row.classList.contains("min-h-9"))).toBe(true);
    expect(countClassNames[0]).toBe(countClassNames[1]);
    expect(countClassNames[0]).toBe(countClassNames[2]);
    expect(allIconsRow).not.toHaveClass("mb-1");
    expect(nestedCategoryList).toHaveClass("flex", "flex-col", "gap-1");
    expect(createCategory.closest("ul")).toBeNull();
    expect(createCategory.parentElement).toHaveClass("shrink-0");
    expect(createCategory).toHaveClass("w-full", "border-primary", "text-primary");
  });

  it("keeps the fixed create-category button beside the empty state", async () => {
    setup({ folders: [], totalCount: 0, uncategorizedCount: 0 });
    expect(screen.queryByRole("button", { name: /All Icons/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Uncategorized/ })).not.toBeInTheDocument();
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("No categories yet");
    expect(status).toHaveTextContent("Create a category to organize your icons.");
    expect(status.closest("li")).toHaveClass("flex-1", "items-center", "justify-center");
    expect(screen.getAllByRole("button", { name: "New Category" })).toHaveLength(1);
    const createCategory = screen.getByRole("button", { name: "New Category" });
    expect(createCategory.closest("ul")).not.toBeInTheDocument();
    await userEvent.click(createCategory);
    expect(screen.getByRole("dialog", { name: "New Category" })).toBeInTheDocument();
  });

  it("does not show the empty state when icons exist without folders", () => {
    setup({ folders: [], totalCount: 2, uncategorizedCount: 2 });
    expect(screen.queryByText("No categories yet")).not.toBeInTheDocument();
  });

  it("shows All Icons for categorized icons but only shows Uncategorized when it has icons", () => {
    setup({ folders: [makeFolder({ id: "new", name: "new", iconCount: 1 })], totalCount: 1, uncategorizedCount: 0 });
    expect(screen.getByRole("button", { name: /All Icons/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^new/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Uncategorized/ })).not.toBeInTheDocument();
  });

  it("shows a fresh Uncategorized group when root icons arrive beside renamed folders", () => {
    setup({
      folders: [makeFolder({ id: "loose-folder", name: "Loose icons", iconCount: 2 })],
      totalCount: 3,
      uncategorizedCount: 1,
      uncategorizedName: "",
    });
    expect(screen.getByRole("button", { name: /^Loose icons/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Uncategorized/ })).toBeInTheDocument();
  });

  it("marks the selected entry", () => {
    setup({ selected: "arrows" });
    expect(screen.getByRole("button", { name: /^Arrows/ })).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("button", { name: /All Icons/ })).not.toHaveAttribute("aria-current");
  });

  it("reports what was chosen", async () => {
    const { onSelect } = setup();
    await userEvent.click(screen.getByRole("button", { name: /^Arrows/ }));
    await userEvent.click(screen.getByRole("button", { name: /Uncategorized/ }));
    await userEvent.click(screen.getByRole("button", { name: /All Icons/ }));
    expect(vi.mocked(onSelect).mock.calls.map((call) => call[0])).toEqual(["arrows", "root", "all"]);
  });

  it("collapses and expands a category that has subcategories", async () => {
    setup();
    const toggle = screen.getByRole("button", { name: "Collapse UI" });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    await userEvent.click(toggle);
    expect(screen.queryByRole("button", { name: /^Arrows/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Expand UI" })).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(screen.getByRole("button", { name: "Expand UI" }));
    expect(screen.getByRole("button", { name: /^Arrows/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Collapse Brand/ })).not.toBeInTheDocument();
  });
});

describe("folder actions", () => {
  it("creates a root category", async () => {
    const { onCreate } = setup();
    await userEvent.click(screen.getByRole("button", { name: "New Category" }));
    const dialog = screen.getByRole("dialog", { name: "New Category" });
    await userEvent.type(within(dialog).getByLabelText(/Category name/i), "  Logos ");
    await userEvent.click(within(dialog).getByRole("button", { name: "Create Category" }));
    expect(onCreate).toHaveBeenCalledWith(null, "Logos");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("creates a subcategory under a category and hides creation at the maximum depth", async () => {
    const top = makeFolder({ id: "top", name: "Top" });
    const middle = makeFolder({ id: "middle", name: "Middle", parentId: "top" });
    const bottom = makeFolder({ id: "bottom", name: "Bottom", parentId: "middle" });
    const { onCreate } = setup({ folders: [top, middle, bottom], totalCount: 1 });
    await userEvent.click(screen.getByRole("button", { name: "Actions for Folder Middle" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Create New Subcategory" }));
    const dialog = screen.getByRole("dialog", { name: "New Subcategory in “Middle”" });
    await userEvent.type(within(dialog).getByLabelText(/Subcategory name/i), "Dark");
    await userEvent.click(within(dialog).getByRole("button", { name: "Create Subcategory" }));
    expect(onCreate).toHaveBeenCalledWith("middle", "Dark");

    await userEvent.click(screen.getByRole("button", { name: "Actions for Folder Bottom" }));
    expect(screen.queryByRole("menuitem", { name: "Create New Subcategory" })).not.toBeInTheDocument();
  });

  it("refuses an empty name and shows an error from the server inside the dialog", async () => {
    const { onCreate } = setup({ onCreate: vi.fn().mockRejectedValue(new Error('A folder named "Logos" already exists here.')) });
    await userEvent.click(screen.getByRole("button", { name: "New Category" }));
    const dialog = screen.getByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Create Category" }));
    expect(within(dialog).getByText("Enter a name.")).toBeInTheDocument();
    expect(onCreate).not.toHaveBeenCalled();

    await userEvent.type(within(dialog).getByLabelText(/Category name/i), "Logos");
    await userEvent.click(within(dialog).getByRole("button", { name: "Create Category" }));
    expect(await within(dialog).findByText('A folder named "Logos" already exists here.')).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("renames, with the current name filled in", async () => {
    const { onRename } = setup();
    await userEvent.click(screen.getByRole("button", { name: "Actions for Folder Arrows" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    const dialog = screen.getByRole("dialog", { name: "Rename Folder" });
    const input = within(dialog).getByLabelText(/Folder Name/i);
    expect(input).toHaveValue("Arrows");
    await userEvent.clear(input);
    await userEvent.type(input, "Directions");
    await userEvent.click(within(dialog).getByRole("button", { name: "Rename" }));
    expect(onRename).toHaveBeenCalledWith(expect.objectContaining({ id: "arrows" }), "Directions");
  });

  it("moves a category, offering neither itself nor its subcategories as the destination", async () => {
    const { onMove } = setup();
    await userEvent.click(screen.getByRole("button", { name: "Actions for Folder UI" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Move Folder" }));
    const dialog = screen.getByRole("dialog", { name: "Move “UI”" });
    const select = within(dialog).getByLabelText("Move Into");
    expect(within(select).getAllByRole("option").map((o) => o.textContent)).toEqual(["Library Root", "Brand"]);
    await userEvent.selectOptions(select, "brand");
    await userEvent.click(within(dialog).getByRole("button", { name: "Move Folder" }));
    expect(onMove).toHaveBeenCalledWith(expect.objectContaining({ id: "ui" }), "brand");
  });

  it("moves a subcategory to the library root", async () => {
    const { onMove } = setup();
    await userEvent.click(screen.getByRole("button", { name: "Actions for Folder Arrows" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Move Folder" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByLabelText("Move Into")).toHaveValue("ui");
    await userEvent.selectOptions(within(dialog).getByLabelText("Move Into"), "");
    await userEvent.click(within(dialog).getByRole("button", { name: "Move Folder" }));
    expect(onMove).toHaveBeenCalledWith(expect.objectContaining({ id: "arrows" }), null);
  });

  it("asks before deleting and explains what happens to the icons", async () => {
    const { onDelete } = setup();
    await userEvent.click(screen.getByRole("button", { name: "Actions for Folder UI" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    const dialog = screen.getByRole("dialog", { name: "Delete Folder “UI”?" });
    expect(dialog).toHaveTextContent("subcategories will be moved to Trash");
    expect(onDelete).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete Folder" }));
    expect(onDelete).toHaveBeenCalledWith(expect.objectContaining({ id: "ui" }));
  });
});

describe("read-only", () => {
  it("shows no way to change folders", () => {
    setup({ canEdit: false });
    expect(screen.queryByRole("button", { name: "New Category" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Actions for Folder/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^UI/ })).toBeInTheDocument();
  });

  it("does not accept dropped icons", () => {
    const { onDropIcons } = setup({ canEdit: false });
    fireEvent.drop(rowOf("Brand"), { dataTransfer: dragData(["a"]) });
    expect(onDropIcons).not.toHaveBeenCalled();
  });
});

describe("dropping icons", () => {
  it("moves dragged icons into the folder they are dropped on", () => {
    const { onDropIcons } = setup();
    fireEvent.dragOver(rowOf("Brand"), { dataTransfer: dragData(["a", "b"]) });
    fireEvent.drop(rowOf("Brand"), { dataTransfer: dragData(["a", "b"]) });
    expect(onDropIcons).toHaveBeenCalledWith("brand", ["a", "b"]);
  });

  it("moves them to the library root when dropped on Uncategorized", () => {
    const { onDropIcons } = setup();
    fireEvent.drop(rowOf("Uncategorized"), { dataTransfer: dragData(["a"]) });
    expect(onDropIcons).toHaveBeenCalledWith(null, ["a"]);
  });

  it("highlights the target while dragging over it and clears it on leave", () => {
    setup();
    const row = rowOf("Brand");
    fireEvent.dragOver(row, { dataTransfer: dragData(["a"]) });
    expect(row.className).toContain("ring-primary");
    fireEvent.dragLeave(row);
    expect(row.className).not.toContain("ring-primary");
  });

  it("ignores drags that are not icons, and has no drop target on All Icons", () => {
    const { onDropIcons } = setup();
    const foreign = { types: ["text/plain"], getData: () => "hello", dropEffect: "" };
    fireEvent.dragOver(rowOf("Brand"), { dataTransfer: foreign });
    fireEvent.drop(rowOf("Brand"), { dataTransfer: foreign });
    fireEvent.drop(rowOf("All Icons"), { dataTransfer: dragData(["a"]) });
    expect(onDropIcons).not.toHaveBeenCalled();
  });

  it("ignores a drop with unreadable data", () => {
    const { onDropIcons } = setup();
    fireEvent.drop(rowOf("Brand"), { dataTransfer: { types: [DRAG_TYPE], getData: () => "not json", dropEffect: "" } });
    expect(onDropIcons).not.toHaveBeenCalled();
  });
});

describe("the Uncategorized menu", () => {
  it("offers rename and reset-name alongside move-to-trash", async () => {
    setup({ canManage: true, uncategorizedName: "Loose", onRenameUncategorized: vi.fn().mockResolvedValue(undefined), onTrashUncategorized: vi.fn().mockResolvedValue(undefined) });
    expect(screen.getByRole("button", { name: /^Loose/ })).toHaveTextContent("4");
    await userEvent.click(screen.getByRole("button", { name: "Actions for Loose" }));
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Rename", "Reset Name", "Move All to Trash"]);
  });

  it("renames Uncategorized through the folder name dialog", async () => {
    const onRenameUncategorized = vi.fn().mockResolvedValue(undefined);
    setup({ canManage: true, onRenameUncategorized, onTrashUncategorized: vi.fn() });
    await userEvent.click(screen.getByRole("button", { name: "Actions for Uncategorized" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    const dialog = screen.getByRole("dialog", { name: "Rename Uncategorized" });
    const input = within(dialog).getByLabelText(/Folder Name/);
    expect(input).toHaveValue("Uncategorized");
    await userEvent.clear(input);
    await userEvent.type(input, "Loose icons");
    await userEvent.click(within(dialog).getByRole("button", { name: "Rename" }));
    expect(onRenameUncategorized).toHaveBeenCalledWith("Loose icons");
  });

  it("resets the custom name", async () => {
    const onRenameUncategorized = vi.fn().mockResolvedValue(undefined);
    setup({ canManage: true, uncategorizedName: "Loose", onRenameUncategorized, onTrashUncategorized: vi.fn() });
    await userEvent.click(screen.getByRole("button", { name: "Actions for Loose" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Reset Name" }));
    expect(onRenameUncategorized).toHaveBeenCalledWith("");
  });

  it("asks before moving everything to the trash, then does it", async () => {
    const onTrashUncategorized = vi.fn().mockResolvedValue(undefined);
    setup({ onTrashUncategorized });
    await userEvent.click(screen.getByRole("button", { name: "Actions for Uncategorized" }));
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Move All to Trash"]);
    await userEvent.click(screen.getByRole("menuitem", { name: "Move All to Trash" }));
    const dialog = screen.getByRole("dialog", { name: /Move All 4 Icons in “Uncategorized” to the Trash\?/ });
    expect(onTrashUncategorized).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole("button", { name: "Move to Trash" }));
    expect(onTrashUncategorized).toHaveBeenCalledTimes(1);
  });

  it("disables move-to-trash when there is nothing loose", async () => {
    setup({ uncategorizedCount: 0, onTrashUncategorized: vi.fn() });
    await userEvent.click(screen.getByRole("button", { name: "Actions for Uncategorized" }));
    expect(screen.getByRole("menuitem", { name: "Move All to Trash" })).toBeDisabled();
  });

  it("has no menu for people who cannot edit", () => {
    setup({ canEdit: false, onTrashUncategorized: vi.fn() });
    expect(screen.queryByRole("button", { name: "Actions for Uncategorized" })).not.toBeInTheDocument();
  });
});
