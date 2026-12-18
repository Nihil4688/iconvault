// Community categories, mounted at /api/community-categories. Everyone signed in can list them (to pick one when sharing with Sync Community); only admins add, rename, arrange and delete them.
import { Router } from "express";
import { parseObjectId } from "../lib/http.js";
import { createCategorySchema, deleteCategorySchema, reorderCategoriesSchema, updateCategorySchema } from "../lib/validation.js";
import { requireAdmin } from "../middleware/requireAdmin.js";
import { requireDb } from "../middleware/requireDb.js";
import { requireUser } from "../middleware/requireUser.js";
import { createCategory, deleteCategory, listCategories, renameCategory, reorderCategories } from "../services/communityCategoryService.js";

const router = Router();
router.use(requireDb, requireUser);

router.get("/", async (_req, res) => {
  res.json({ categories: await listCategories() });
});

router.post("/", requireAdmin, async (req, res) => {
  const { name } = createCategorySchema.parse(req.body ?? {});
  res.status(201).json(await createCategory(name));
});

// The ids first to last; every category once.
router.put("/order", requireAdmin, async (req, res) => {
  const { categoryIds } = reorderCategoriesSchema.parse(req.body ?? {});
  res.json({ categories: await reorderCategories(categoryIds) });
});

router.patch("/:categoryId", requireAdmin, async (req, res) => {
  const { name } = updateCategorySchema.parse(req.body ?? {});
  res.json(await renameCategory(parseObjectId(req.params.categoryId, "category id"), name));
});

// Body: { moveTo?: categoryId }, needed when the category still holds libraries.
router.delete("/:categoryId", requireAdmin, async (req, res) => {
  const { moveTo } = deleteCategorySchema.parse(req.body ?? {});
  res.json(await deleteCategory(parseObjectId(req.params.categoryId, "category id"), moveTo));
});

export default router;
