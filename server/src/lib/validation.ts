// Request body schemas (zod) for projects, folders and icons. A failed parse throws a ZodError, which the error handler turns into a 400. Unknown keys are rejected so a typo or a forbidden field (such as changing a project's purpose) never passes silently.
import { z } from "zod";
import { isFontCodepoint } from "./codepoint.js";

export const objectId = z.string().regex(/^[a-f\d]{24}$/i, "must be a valid id");

const projectName = z.string().trim().min(1, "is required").max(100);
const projectGroupName = z.string().trim().min(1, "is required").max(50);
const description = z.string().trim().max(500);
const prefix = z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{1,20}$/, "use 1-20 letters, digits, - or _");
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, "must look like #3b82f6");
const tag = z.string().trim().toLowerCase().min(1).max(40);
const tags = z.array(tag).max(50);
export const codepointSchema = z
  .string()
  .trim()
  .regex(/^[0-9a-fA-F]{4}$/, "must be 4 hex digits")
  .refine(isFontCodepoint, "must be between E000 and F8FF (the Private Use Area)")
  .transform((value) => value.toUpperCase());
const nullableId = objectId.nullable();

export const PURPOSES = ["sprite", "font"] as const;
// General access choices: "Only people invited" (private) or Sync Community (the owner's organization, view only).
export const VISIBILITIES = ["organization", "private"] as const;
export const GENERAL_ACCESS = VISIBILITIES;
export const SHARE_ROLES = ["viewer", "editor"] as const;
export const DUPLICATE_STRATEGIES = ["rename", "replace", "skip"] as const;

export const createProjectSchema = z
  .object({
    name: projectName,
    description: description.default(""),
    prefix: prefix.default("icon"),
    color: color.default("#3b82f6"),
    purpose: z.enum(PURPOSES).default("sprite"),
    visibility: z.enum(VISIBILITIES).default("private"),
    groupId: nullableId.optional(),
    // The Community category; required when the library is shared with Sync Community.
    categoryId: nullableId.optional(),
    // true starts the project as a draft.
    isArchived: z.boolean().optional(),
  })
  .strict();

export const createProjectGroupSchema = z.object({ name: projectGroupName }).strict();
export const updateProjectGroupSchema = z.object({ name: projectGroupName }).strict();
// The user's own groups in the order they want them, first to last.
export const reorderProjectGroupsSchema = z.object({ groupIds: z.array(objectId).max(500) }).strict();

// Community categories (admins only).
const categoryName = z.string().trim().min(1, "Enter a name.").max(50, "Use at most 50 characters.");
export const createCategorySchema = z.object({ name: categoryName }).strict();
export const updateCategorySchema = z.object({ name: categoryName }).strict();
export const reorderCategoriesSchema = z.object({ categoryIds: z.array(objectId).max(500) }).strict();
// Where its libraries go; needed when the category still holds any.
export const deleteCategorySchema = z.object({ moveTo: objectId.optional() }).strict();

// A font library's Unicode starting point, changed from Settings (this renumbers the icons).
export const startCodepointSchema = z
  .object({
    startCodepoint: z
      .string()
      .trim()
      .transform((value) => value.toUpperCase())
      .pipe(z.string().regex(/^[0-9A-F]{4}$/, "use 4 hex digits, for example E001")),
  })
  .strict();

// Purpose is deliberately absent: it cannot change after creation.
export const updateProjectSchema = z
  .object({
    name: projectName,
    description,
    prefix,
    color,
    visibility: z.enum(GENERAL_ACCESS),
    isArchived: z.boolean(),
    groupId: nullableId,
    categoryId: nullableId,
    // The sidebar's name for icons in no folder; empty goes back to "Uncategorized".
    uncategorizedName: z.string().trim().max(40),
  })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, "provide at least one field to change");

const shareRole = z.enum(SHARE_ROLES);
// People are chosen from the member list (userId) or typed in full (email).
export const addPeopleSchema = z
  .object({
    people: z.array(z.union([z.object({ userId: objectId }).strict(), z.object({ email: z.string().trim().toLowerCase().email("must be a full email address").max(320) }).strict()])).min(1).max(50),
    role: shareRole.default("viewer"),
  })
  .strict();
export const updateShareSchema = z.object({ role: shareRole }).strict();
export const updateSharingSchema = z
  // Sync Community is view only, so "viewer" is the only organization role accepted.
  .object({ visibility: z.enum(GENERAL_ACCESS), organizationRole: z.literal("viewer", { error: "Sync Community is view only." }) })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, "provide at least one field to change");
// A small JPEG or PNG as a data URL. The first bytes are checked too, so nothing else can be stored under an image's name.
export const pictureSchema = z
  .object({
    picture: z
      .string()
      .max(40_000, "must be a small image (30 KB at most)")
      .regex(/^data:image\/(?:jpeg;base64,\/9j\/|png;base64,iVBORw0KGgo)[A-Za-z0-9+/]+={0,2}$/, "must be a JPEG or PNG image"),
  })
  .strict();
export const listMembersQuerySchema = z.object({ search: z.string().trim().max(100).optional() });

export const createFolderSchema = z
  .object({
    name: projectName,
    parentId: nullableId.default(null),
  })
  .strict();

export const renameFolderSchema = z.object({ name: projectName }).strict();

export const moveFolderSchema = z
  .object({
    parentId: nullableId,
    orderIndex: z.number().int().min(0).optional(),
  })
  .strict();

export const updateIconSchema = z
  .object({
    name: projectName,
    folderId: nullableId,
    tags,
    codepoint: codepointSchema.nullable(),
    rawSvg: z.string().min(1).max(1_000_000),
  })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, "provide at least one field to change");

const iconIds = z.array(objectId).min(1, "select at least one icon").max(1000, "at most 1000 icons at a time");

export const batchMoveSchema = z.object({ iconIds, folderId: nullableId }).strict();
export const batchTagSchema = z
  .object({ iconIds, tags: tags.min(1), mode: z.enum(["add", "remove", "set"]).default("add") })
  .strict();
export const batchDeleteSchema = z.object({ iconIds, permanent: z.boolean().default(false) }).strict();

export type CreateProjectInput = z.infer<typeof createProjectSchema>;
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;
export type CreateFolderInput = z.infer<typeof createFolderSchema>;
export type UpdateIconInput = z.infer<typeof updateIconSchema>;

// Query string of the project list. Values arrive as strings, so numbers are coerced.
export const listProjectsQuerySchema = z.object({
  scope: z.enum(["all", "mine", "public", "shared"]).default("all"),
  status: z.enum(["active", "archived", "all"]).default("active"),
  purpose: z.enum(["all", ...PURPOSES]).default("all"),
  // Only the projects of this owner (the admin screens use it to show one user's projects).
  owner: objectId.optional(),
  search: z.string().trim().max(100).optional(),
  sort: z.enum(["updated", "created", "name", "icons"]).default("updated"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export type ListProjectsQuery = z.infer<typeof listProjectsQuerySchema>;

// ---- Icon routes ----

const strategy = z.enum(DUPLICATE_STRATEGIES);
// Query strings and form fields carry booleans as text.
const textBool = z.enum(["true", "false"]).transform((value) => value === "true");
const flexibleBool = z.union([z.boolean(), textBool]);

export const iconIdsSchema = z.object({ iconIds }).strict();

// The names of files about to be uploaded (or pasted), to find the ones the library already has.
export const existingIconsSchema = z
  .object({
    names: z.array(z.string().min(1).max(300)).min(1).max(5000),
  })
  .strict();

export const pasteIconSchema = z
  .object({
    rawSvg: z.string().min(1, "paste some SVG code").max(1_000_000),
    name: projectName.default("Pasted icon"),
    folderId: nullableId.default(null),
    optimize: z.boolean().default(true),
    tags: tags.default([]),
    strategy: strategy.default("rename"),
  })
  .strict();

export const copyIconsSchema = z
  .object({
    sourceProjectId: objectId,
    iconIds,
    folderId: nullableId.default(null),
    strategy: strategy.default("rename"),
    optimize: z.boolean().default(false),
  })
  .strict();

export const listIconsQuerySchema = z.object({
  folderId: z.union([objectId, z.literal("root")]).optional(),
  includeSubfolders: textBool.default(false),
  search: z.string().trim().max(100).optional(),
  tag: z.string().trim().max(40).optional(),
  trash: textBool.default(false),
  sort: z.enum(["unicode", "unicode-desc", "newest", "oldest", "name", "name-desc", "largest", "deleted"]).default("newest"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(1000).default(200),
  svg: textBool.default(true),
});

export const iconSearchQuerySchema = z.object({
  q: z.string().trim().min(1, "type something to search for").max(100),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

const uploadFieldsSchema = z.object({
  folderId: nullableId.default(null),
  strategy: strategy.default("rename"),
  optimize: flexibleBool.default(true),
  tags: tags.default([]),
  codepoints: z.array(codepointSchema.nullable()).max(200).optional(),
});

// Multipart forms send everything as text, so `tags` may be a JSON array or a comma-separated list, and an empty folderId means the project root.
export function parseUploadFields(body: Record<string, unknown> | undefined) {
  const raw = body ?? {};
  let tagList: unknown = raw.tags;
  let codepoints: unknown = raw.codepoints;
  if (typeof raw.tags === "string") {
    const text = raw.tags.trim();
    if (text.startsWith("[")) {
      try {
        tagList = JSON.parse(text);
      } catch {
        throw new z.ZodError([{ code: "custom", path: ["tags"], message: "must be a JSON array or a comma-separated list", input: raw.tags }]);
      }
    } else {
      tagList = text === "" ? [] : text.split(",");
    }
  }
  if (typeof raw.codepoints === "string") {
    try {
      codepoints = JSON.parse(raw.codepoints);
    } catch {
      throw new z.ZodError([{ code: "custom", path: ["codepoints"], message: "must be a JSON array", input: raw.codepoints }]);
    }
  }
  return uploadFieldsSchema.parse({
    folderId: raw.folderId === "" || raw.folderId === "root" ? null : raw.folderId,
    strategy: raw.strategy,
    optimize: raw.optimize,
    tags: tagList,
    codepoints,
  });
}

export type ListIconsQuery = z.infer<typeof listIconsQuerySchema>;

export const listUsersQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  // Only people who sign in with this provider.
  provider: z.enum(["all", "google", "microsoft"]).default("all"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;

export const deleteUserSchema = z.object({ transferTo: objectId.optional() }).strict();
// The facts sent with a sprite ZIP that is kept in the history (multipart text fields, so they arrive as strings).
export const spriteBuildFieldsSchema = z.object({
  mode: z.enum(["symbol", "stack", "css"]),
  iconCount: z.coerce.number().int().min(0).max(100000),
  scope: z.enum(["all", "folder", "selected"]).default("all"),
  fingerprint: z.string().trim().min(1).max(128).optional(),
  saveAsVersion: z.enum(["true", "false"]).transform((value) => value === "true").optional(),
});

export const transferProjectSchema = z.object({ userId: objectId }).strict();
// Several projects at once (the Manage projects screen): at most 100 per request.
export const bulkTransferSchema = z.object({ projectIds: z.array(objectId).min(1).max(100), userId: objectId }).strict();
export const bulkDeleteProjectsSchema = z.object({ projectIds: z.array(objectId).min(1).max(100) }).strict();

// ---- Icon fonts ----

export const FONT_FORMATS = ["woff2", "woff", "ttf", "eot", "svg"] as const;
export const MAX_FONT_ICONS = 5000;

const buildFontOptionsSchema = z.object({
    scope: z.enum(["all", "folder", "selected"]).default("all"),
    folderId: z.union([objectId, z.literal("root")]).optional(),
    iconIds: z.array(objectId).min(1).max(MAX_FONT_ICONS).optional(),
    formats: z.array(z.enum(FONT_FORMATS)).min(1, "choose at least one format").default(["woff2", "woff", "ttf"]),
    fontName: z.string().trim().min(1, "is required").max(50).default("IconFont"),
    prefix: z.string().trim().max(20).regex(/^[a-zA-Z0-9_-]*$/, "use letters, digits, - or _").default("icon"),
    // Optional shared class: with it the stylesheet needs class="base prefix-name"; without it any element whose class starts with the prefix works.
    baseClass: z.string().trim().max(30).regex(/^([a-zA-Z][a-zA-Z0-9_-]*)?$/, "start with a letter, then letters, digits, - or _").default(""),
    startCodepoint: z
      .string()
      .trim()
      .regex(/^[0-9a-fA-F]{4}$/, "must be 4 hex digits")
      .refine((value) => parseInt(value, 16) >= 0xe000 && parseInt(value, 16) <= 0xf8ff, "must be between E000 and F8FF")
      .transform((value) => value.toUpperCase())
      .default("E001"),
    reassignCodepoints: z.boolean().default(false),
    codepointOverrides: z.array(z.object({ iconId: objectId, codepoint: codepointSchema }).strict()).max(MAX_FONT_ICONS).optional(),
    fontHeight: z.number().int().min(300).max(2048).default(1000),
    descent: z.number().int().min(-1000).max(1000).default(0),
    normalize: z.boolean().default(true),
  })
  .strict();

function refineBuildFontScope(value: z.infer<typeof buildFontOptionsSchema>, ctx: z.RefinementCtx) {
  if (value.scope === "folder" && !value.folderId) ctx.addIssue({ code: "custom", path: ["folderId"], message: "choose a folder" });
  if (value.scope === "selected" && !value.iconIds) ctx.addIssue({ code: "custom", path: ["iconIds"], message: "choose at least one icon" });
}

export const buildFontSchema = buildFontOptionsSchema.superRefine(refineBuildFontScope);
export const buildFontDownloadSchema = buildFontOptionsSchema.extend({ saveAsVersion: z.boolean().optional() }).strict().superRefine(refineBuildFontScope);
export type BuildFontInput = z.infer<typeof buildFontSchema>;
