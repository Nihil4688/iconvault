// Tests for Community categories (admins only): who can open it, adding, renaming, arranging, and deleting a category, moving its libraries first when it holds any.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as categoriesApi from "../api/categories";
import { ApiError } from "../api/http";
import { ToastProvider } from "../context/ToastContext";
import AdminCategoriesPage from "./AdminCategoriesPage";

const auth = { currentUser: { id: "u0", displayName: "Admin", email: "admin@example.com", role: "admin" } };
vi.mock("../context/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("../api/categories");
const api = vi.mocked(categoriesApi);

const ICONS = { id: "c1", name: "Product icons", projectCount: 3, totalCount: 5 };
const BRAND = { id: "c2", name: "Brand & logos", projectCount: 0, totalCount: 0 };
const SPOT = { id: "c3", name: "Illustrations", projectCount: 1, totalCount: 1 };

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/admin/categories"]}>
      <ToastProvider>
        <Routes>
          <Route path="/dashboard" element={<p>Dashboard</p>} />
          <Route path="/admin/categories" element={<AdminCategoriesPage />} />
        </Routes>
      </ToastProvider>
    </MemoryRouter>,
  );
}

const list = () => screen.findByRole("list", { name: "Community categories" });
const names = async () => within(await list()).getAllByRole("listitem").map((item) => item.querySelector("p")?.textContent);

beforeEach(() => {
  vi.resetAllMocks();
  auth.currentUser.role = "admin";
  api.listCategories.mockResolvedValue([ICONS, BRAND, SPOT]);
});

describe("AdminCategoriesPage", () => {
  it("sends anyone but an admin to the dashboard", async () => {
    auth.currentUser.role = "member";
    renderPage();
    expect(await screen.findByText("Dashboard")).toBeInTheDocument();
    expect(api.listCategories).not.toHaveBeenCalled();
  });

  it("lists the categories in order, with how many libraries each holds", async () => {
    renderPage();
    expect(await names()).toEqual(["Product icons", "Brand & logos", "Illustrations"]);
    expect(screen.getByText("3 libraries in Community · 2 more in drafts or private")).toBeInTheDocument();
    expect(screen.getByText("0 libraries in Community")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Move Product icons up" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move Illustrations down" })).toBeDisabled();
  });

  it("says nobody can share with Sync Community until a category is added", async () => {
    api.listCategories.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText(/Until you add one, nobody can share a library with Sync Community/)).toBeInTheDocument();
  });

  it("adds a category, and shows the server's refusal", async () => {
    api.createCategory.mockRejectedValueOnce(new ApiError('A category named "Product icons" already exists.', 409)).mockResolvedValue({ id: "c4", name: "Flags", projectCount: 0, totalCount: 0 });
    renderPage();
    await list();
    const input = screen.getByLabelText("New category name");
    await userEvent.click(screen.getByRole("button", { name: "Add Category" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a name.");
    expect(api.createCategory).not.toHaveBeenCalled();

    await userEvent.type(input, "product icons");
    await userEvent.click(screen.getByRole("button", { name: "Add Category" }));
    expect(await screen.findByText('A category named "Product icons" already exists.')).toBeInTheDocument();

    await userEvent.clear(input);
    await userEvent.type(input, " Flags ");
    await userEvent.click(screen.getByRole("button", { name: "Add Category" }));
    expect(api.createCategory).toHaveBeenLastCalledWith("Flags");
    await waitFor(() => expect(input).toHaveValue(""));
    expect(api.listCategories).toHaveBeenCalledTimes(2);
  });

  it("renames a category in place, and Escape cancels", async () => {
    api.renameCategory.mockResolvedValue({ ...BRAND, name: "Brands" });
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Rename Brand & logos" }));
    const field = screen.getByLabelText("New name for Brand & logos");
    expect(field).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByLabelText("New name for Brand & logos")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Rename Brand & logos" }));
    await userEvent.clear(screen.getByLabelText("New name for Brand & logos"));
    await userEvent.type(screen.getByLabelText("New name for Brand & logos"), "Brands{Enter}");
    expect(api.renameCategory).toHaveBeenCalledWith("c2", "Brands");
  });

  it("moves a category up or down by saving the whole order", async () => {
    api.reorderCategories.mockResolvedValue([BRAND, ICONS, SPOT]);
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Move Brand & logos up" }));
    expect(api.reorderCategories).toHaveBeenCalledWith(["c2", "c1", "c3"]);
    await userEvent.click(screen.getByRole("button", { name: "Move Product icons down" }));
    expect(api.reorderCategories).toHaveBeenLastCalledWith(["c2", "c1", "c3"]);
  });

  it("deletes an empty category after asking", async () => {
    api.deleteCategory.mockResolvedValue({ deleted: "c2", moved: 0 });
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Delete Brand & logos" }));
    const dialog = screen.getByRole("dialog", { name: "Delete “Brand & logos”?" });
    expect(dialog).toHaveTextContent("It holds no libraries.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete Category" }));
    expect(api.deleteCategory).toHaveBeenCalledWith("c2", undefined);
    expect(await screen.findByText("Deleted “Brand & logos”.")).toBeInTheDocument();
  });

  it("moves a category's libraries to another one before deleting it", async () => {
    api.deleteCategory.mockResolvedValue({ deleted: "c1", moved: 5 });
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Delete Product icons" }));
    const dialog = screen.getByRole("dialog", { name: "Delete “Product icons”?" });
    expect(dialog).toHaveTextContent("It holds 5 libraries.");
    const confirm = within(dialog).getByRole("button", { name: "Move and Delete" });
    expect(confirm).toBeDisabled();
    const target = within(dialog).getByRole("combobox", { name: /^Move its libraries to/ });
    expect(within(target).queryByRole("option", { name: "Product icons" })).not.toBeInTheDocument();
    await userEvent.selectOptions(target, "c3");
    await userEvent.click(confirm);
    expect(api.deleteCategory).toHaveBeenCalledWith("c1", "c3");
    expect(await screen.findByText("Deleted “Product icons”; 5 libraries moved to “Illustrations”.")).toBeInTheDocument();
  });
});
