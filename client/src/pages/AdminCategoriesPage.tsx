// Community categories (admins only): the shelves every Sync Community library is filed under. Add, rename, move up or down, and delete; a category that still holds libraries moves them to another one first. Anyone else is sent to the dashboard.
import { ArrowDown, ArrowUp, Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Navigate } from "react-router-dom";
import { createCategory, deleteCategory, listCategories, renameCategory, reorderCategories } from "../api/categories";
import type { CommunityCategory } from "../api/types";
import AdminCrumb from "../components/admin/AdminCrumb";
import AdminTabs from "../components/admin/AdminTabs";
import { Button } from "../components/ui/Button";
import ConfirmDialog from "../components/ui/ConfirmDialog";
import { SelectField } from "../components/ui/Fields";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { useResource } from "../hooks/useResource";
import { pluralize } from "../lib/format";

const INPUT = "h-9 w-full rounded-lg border border-input bg-background px-3 text-sm placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring";
const ICON_BUTTON = "inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-40";

const messageOf = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong.");

export default function AdminCategoriesPage() {
  const { currentUser } = useAuth();
  const { showToast } = useToast();
  const isAdmin = currentUser?.role === "admin";
  const categories = useResource(isAdmin ? "admin-categories" : null, listCategories);
  const [newName, setNewName] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<{ id: string; name: string; error: string | null } | null>(null);
  const [moving, setMoving] = useState(false);
  const [deleting, setDeleting] = useState<CommunityCategory | null>(null);
  const [moveTo, setMoveTo] = useState("");

  if (!isAdmin) return <Navigate to="/dashboard" replace />;

  const rows = categories.data ?? [];

  async function add(event: FormEvent) {
    event.preventDefault();
    const name = newName.trim();
    if (!name) return setAddError("Enter a name.");
    setAdding(true);
    setAddError(null);
    try {
      await createCategory(name);
      setNewName("");
      categories.reload();
      showToast(`Added “${name}”.`, "success");
    } catch (err) {
      setAddError(messageOf(err));
    } finally {
      setAdding(false);
    }
  }

  async function saveName(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    const name = editing.name.trim();
    if (!name) return setEditing({ ...editing, error: "Enter a name." });
    try {
      await renameCategory(editing.id, name);
      setEditing(null);
      categories.reload();
      showToast("Category renamed.", "success");
    } catch (err) {
      setEditing({ ...editing, error: messageOf(err) });
    }
  }

  async function move(index: number, by: -1 | 1) {
    const ids = rows.map((row) => row.id);
    const [id] = ids.splice(index, 1);
    ids.splice(index + by, 0, id!);
    setMoving(true);
    try {
      await reorderCategories(ids);
      categories.reload();
    } catch (err) {
      showToast(messageOf(err), "error");
    } finally {
      setMoving(false);
    }
  }

  const others = deleting ? rows.filter((row) => row.id !== deleting.id) : [];
  const needsMove = (deleting?.totalCount ?? 0) > 0;

  return (
    <main id="main" tabIndex={-1} className="mx-auto max-w-6xl px-4 pb-16 pt-[calc(48px+2rem)] outline-none">
      <AdminCrumb page="Community categories" />
      <h1 className="mt-1 text-2xl font-bold tracking-tight">Community categories</h1>
      <p className="mt-1 max-w-2xl text-sm text-muted-foreground">Every library shared with Sync Community is filed under one of these. People pick one when they share; only admins can add, rename, arrange or delete them.</p>
      <AdminTabs />

      <form onSubmit={add} className="mt-6 flex max-w-xl items-start gap-2" noValidate>
        <div className="flex-1">
          <label htmlFor="new-category" className="sr-only">
            New category name
          </label>
          <input id="new-category" value={newName} maxLength={50} onChange={(event) => setNewName(event.target.value)} placeholder="New category, e.g. Product icons" autoComplete="off" aria-invalid={addError ? true : undefined} aria-describedby={addError ? "new-category-error" : undefined} className={INPUT} />
          {addError && (
            <p id="new-category-error" role="alert" className="mt-1 text-xs text-destructive">
              {addError}
            </p>
          )}
        </div>
        <Button type="submit" loading={adding} icon={<Plus aria-hidden="true" className="h-4 w-4" />}>
          Add Category
        </Button>
      </form>

      {categories.error && !categories.data ? (
        <div role="alert" className="mt-4 max-w-3xl rounded-xl border border-destructive/40 p-6 text-center">
          <p className="font-medium text-destructive">{categories.error.message}</p>
          <Button className="mt-3" onClick={categories.reload}>
            Try Again
          </Button>
        </div>
      ) : !categories.data ? (
        <div aria-busy="true" aria-label="Loading categories" className="mt-4 h-40 max-w-3xl animate-pulse rounded-xl bg-muted" />
      ) : rows.length === 0 ? (
        <p className="mt-6 max-w-3xl rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">No categories yet. Until you add one, nobody can share a library with Sync Community.</p>
      ) : (
        <ul aria-label="Community categories" className={`mt-4 max-w-3xl divide-y divide-border rounded-xl border border-border ${categories.loading || moving ? "opacity-60" : ""}`}>
          {rows.map((category, index) => (
            <li key={category.id} className="flex items-center gap-3 px-3 py-2">
              {editing?.id === category.id ? (
                <form onSubmit={saveName} className="flex flex-1 items-start gap-2" noValidate>
                  <div className="flex-1">
                    <label htmlFor={`rename-${category.id}`} className="sr-only">
                      New name for {category.name}
                    </label>
                    <input id={`rename-${category.id}`} autoFocus value={editing.name} maxLength={50} onChange={(event) => setEditing({ ...editing, name: event.target.value, error: null })} onKeyDown={(event) => event.key === "Escape" && setEditing(null)} aria-invalid={editing.error ? true : undefined} className={INPUT} />
                    {editing.error && (
                      <p role="alert" className="mt-1 text-xs text-destructive">
                        {editing.error}
                      </p>
                    )}
                  </div>
                  <button type="submit" aria-label="Save name" className={ICON_BUTTON}>
                    <Check aria-hidden="true" className="h-4 w-4" />
                  </button>
                  <button type="button" aria-label="Cancel renaming" onClick={() => setEditing(null)} className={ICON_BUTTON}>
                    <X aria-hidden="true" className="h-4 w-4" />
                  </button>
                </form>
              ) : (
                <>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{category.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {pluralize(category.projectCount, "library", "libraries")} in Community
                      {category.totalCount > category.projectCount ? ` · ${category.totalCount - category.projectCount} more in drafts or private` : ""}
                    </p>
                  </div>
                  <button type="button" aria-label={`Move ${category.name} up`} disabled={index === 0 || moving} onClick={() => void move(index, -1)} className={ICON_BUTTON}>
                    <ArrowUp aria-hidden="true" className="h-4 w-4" />
                  </button>
                  <button type="button" aria-label={`Move ${category.name} down`} disabled={index === rows.length - 1 || moving} onClick={() => void move(index, 1)} className={ICON_BUTTON}>
                    <ArrowDown aria-hidden="true" className="h-4 w-4" />
                  </button>
                  <button type="button" aria-label={`Rename ${category.name}`} onClick={() => setEditing({ id: category.id, name: category.name, error: null })} className={ICON_BUTTON}>
                    <Pencil aria-hidden="true" className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${category.name}`}
                    onClick={() => {
                      setMoveTo("");
                      setDeleting(category);
                    }}
                    className={`${ICON_BUTTON} hover:text-destructive`}
                  >
                    <Trash2 aria-hidden="true" className="h-4 w-4" />
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={deleting !== null}
        title={`Delete “${deleting?.name ?? ""}”?`}
        destructive
        confirmLabel={needsMove ? "Move and Delete" : "Delete Category"}
        confirmDisabled={needsMove && moveTo === ""}
        message={
          needsMove ? (
            others.length === 0 ? (
              <p>It holds {pluralize(deleting?.totalCount ?? 0, "library", "libraries")}, and there is no other category to move them to. Add another category first.</p>
            ) : (
              <div className="space-y-3">
                <p>It holds {pluralize(deleting?.totalCount ?? 0, "library", "libraries")}. Pick where they go; then it is deleted.</p>
                <SelectField label="Move its libraries to" required value={moveTo} onChange={(event) => setMoveTo(event.target.value)}>
                  <option value="" disabled>
                    Select a category
                  </option>
                  {others.map((other) => (
                    <option key={other.id} value={other.id}>
                      {other.name}
                    </option>
                  ))}
                </SelectField>
              </div>
            )
          ) : (
            <p>It holds no libraries. This cannot be undone.</p>
          )
        }
        onConfirm={async () => {
          if (!deleting) return;
          const result = await deleteCategory(deleting.id, needsMove ? moveTo : undefined);
          categories.reload();
          const target = others.find((other) => other.id === moveTo)?.name;
          showToast(result.moved > 0 && target ? `Deleted “${deleting.name}”; ${pluralize(result.moved, "library", "libraries")} moved to “${target}”.` : `Deleted “${deleting.name}”.`, "success");
        }}
        onClose={() => setDeleting(null)}
      />
    </main>
  );
}
