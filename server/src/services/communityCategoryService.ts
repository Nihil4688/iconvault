// Community categories: the fixed shelves Sync Community libraries are filed under. Everyone signed in can list them; only admins add, rename, arrange and delete them (the routes check that). A category that still holds libraries is deleted only after they are moved to another one.
import mongoose, { type Types } from "mongoose";
import { BadRequestError, ConflictError, NotFoundError } from "../lib/errors.js";
import CommunityCategory from "../models/CommunityCategory.js";
import Project from "../models/Project.js";

type Id = Types.ObjectId;

export type CommunityCategorySummary = {
  id: string;
  name: string;
  // Libraries filed under it that are in Community now (shared with Sync Community and not a draft).
  projectCount: number;
  // Every library filed under it, drafts and private ones included: these move when it is deleted.
  totalCount: number;
};

export async function listCategories(): Promise<CommunityCategorySummary[]> {
  const categories = await CommunityCategory.find().sort({ position: 1, nameKey: 1 }).lean();
  if (categories.length === 0) return [];
  const rows = await Project.aggregate<{ _id: Id; total: number; live: number }>([
    { $match: { categoryId: { $in: categories.map((category) => category._id) } } },
    {
      $group: {
        _id: "$categoryId",
        total: { $sum: 1 },
        live: { $sum: { $cond: [{ $and: [{ $eq: ["$visibility", "organization"] }, { $ne: ["$isArchived", true] }] }, 1, 0] } },
      },
    },
  ]);
  const counts = new Map(rows.map((row) => [String(row._id), row]));
  return categories.map((category) => ({
    id: String(category._id),
    name: category.name,
    projectCount: counts.get(String(category._id))?.live ?? 0,
    totalCount: counts.get(String(category._id))?.total ?? 0,
  }));
}

async function findCategory(id: string | Id) {
  const category = await CommunityCategory.findById(id);
  if (!category) throw new NotFoundError("Community category not found.");
  return category;
}

async function assertNameFree(name: string, except?: Id) {
  const duplicate = await CommunityCategory.findOne({ nameKey: name.toLowerCase(), ...(except ? { _id: { $ne: except } } : {}) }).select({ name: 1 }).lean();
  if (duplicate) throw new ConflictError(`A category named "${duplicate.name}" already exists.`);
}

// New categories go last.
export async function createCategory(name: string): Promise<CommunityCategorySummary> {
  await assertNameFree(name);
  const last = await CommunityCategory.findOne().sort({ position: -1 }).select({ position: 1 }).lean();
  const category = await CommunityCategory.create({ name, nameKey: name.toLowerCase(), position: last ? (last.position ?? 0) + 1 : 0 });
  return { id: String(category._id), name: category.name, projectCount: 0, totalCount: 0 };
}

export async function renameCategory(id: Id, name: string) {
  const category = await findCategory(id);
  await assertNameFree(name, category._id);
  category.name = name;
  category.nameKey = name.toLowerCase();
  await category.save();
  return (await listCategories()).find((item) => item.id === String(category._id))!;
}

// Saves the order admins dragged them into: every category, each once.
export async function reorderCategories(categoryIds: string[]) {
  if (new Set(categoryIds).size !== categoryIds.length) throw new BadRequestError("Each category can be listed once.");
  const total = await CommunityCategory.countDocuments();
  const ids = categoryIds.map((id) => new mongoose.Types.ObjectId(id));
  const found = await CommunityCategory.countDocuments({ _id: { $in: ids } });
  if (found !== ids.length || ids.length !== total) throw new BadRequestError("List every category once, in the new order.");
  if (ids.length > 0) await CommunityCategory.bulkWrite(ids.map((_id, position) => ({ updateOne: { filter: { _id }, update: { $set: { position } } } })));
  return listCategories();
}

// Moves its libraries to `moveTo` first when it holds any; refuses without one.
export async function deleteCategory(id: Id, moveTo?: string) {
  const category = await findCategory(id);
  const holding = await Project.countDocuments({ categoryId: category._id });
  let moved = 0;
  if (holding > 0) {
    if (!moveTo) throw new BadRequestError(`This category holds ${holding} ${holding === 1 ? "library" : "libraries"}. Pick another category to move ${holding === 1 ? "it" : "them"} to first.`);
    if (moveTo === String(category._id)) throw new BadRequestError("Pick a different category to move the libraries to.");
    const target = await findCategory(moveTo);
    moved = (await Project.updateMany({ categoryId: category._id }, { $set: { categoryId: target._id } })).modifiedCount;
  }
  await CommunityCategory.deleteOne({ _id: category._id });
  return { deleted: String(category._id), moved };
}

// For the library rules: is this an existing category?
export async function categoryExists(id: string | Id): Promise<boolean> {
  return Boolean(await CommunityCategory.exists({ _id: id }));
}
