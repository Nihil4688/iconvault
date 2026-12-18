// A project is a workspace that owns folders and icons. It replaces the old "bundle" as the unit users organize, share and build from.
import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

export const PROJECT_PURPOSES = ["sprite", "font"] as const;
export const PROJECT_VISIBILITIES = ["organization", "private"] as const;
export const SHARE_ROLES = ["viewer", "editor"] as const;
// Most people one project can be shared with.
export const MAX_SHARES = 200;
export const PROJECT_CREATION_SOURCES = ["manual", "mcp"] as const;

const shareSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    role: { type: String, enum: SHARE_ROLES, required: true },
    addedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    addedAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

export const projectSchema = new Schema(
  {
    // The user who created the project. Who else can open or change it is decided in lib/permissions.ts.
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    groupId: {
      type: Schema.Types.ObjectId,
      ref: "ProjectGroup",
      default: null,
      index: true,
    },
    // The Community category it is filed under (see CommunityCategory). Required to share it with Sync Community; kept when it goes private again, for next time.
    categoryId: {
      type: Schema.Types.ObjectId,
      ref: "CommunityCategory",
      default: null,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 100,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },
    // Lower-case prefix used for generated icon ids and CSS classes, e.g. "feather".
    prefix: {
      type: String,
      trim: true,
      lowercase: true,
      match: /^[a-z0-9_-]{1,20}$/,
      default: "icon",
    },
    // Accent colour shown on the project card, as #rrggbb.
    color: {
      type: String,
      match: /^#[0-9a-fA-F]{6}$/,
      default: "#3b82f6",
    },
    // Chosen at creation and fixed afterwards: decides whether the Sprite or Font tab is shown.
    purpose: {
      type: String,
      enum: PROJECT_PURPOSES,
      default: "sprite",
    },
    // General access of an active project: private (only the people in `shares`), organization (also everyone in organizationId, with organizationRole) or public (any signed-in user can view and copy icons). Drafts remain owner/admin-only.
    visibility: {
      type: String,
      enum: PROJECT_VISIBILITIES,
      default: "private",
    },
    // The owner's organization at the moment general access was set to it.
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      default: null,
    },
    organizationRole: {
      type: String,
      enum: SHARE_ROLES,
      default: "viewer",
    },
    // People the project was shared with one by one. The owner is never in here.
    shares: {
      type: [shareSchema],
      default: [],
    },
    createdVia: {
      type: String,
      enum: PROJECT_CREATION_SOURCES,
      default: "manual",
      immutable: true,
    },
    // What the sidebar calls the icons that are in no folder. Empty means "Uncategorized".
    uncategorizedName: {
      type: String,
      trim: true,
      maxlength: 40,
      default: "",
    },
    // How many font packages were ever kept for this project. Each kept build gets the next number as its version, and numbers are never reused (not after deleting or the 20 build limit).
    fontBuildCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    // Where this library's Unicode values begin (4 upper-case hex digits in E000 to F8FF). Uploads to a new library start here; changing it in Settings renumbers every icon from it.
    startCodepoint: {
      type: String,
      uppercase: true,
      match: /^[0-9A-F]{4}$/,
      default: "E001",
    },
    // Highest codepoint assigned automatically during upload. Manual edits do not affect the next upload value. One below the start (so DFFF at most) when a library starting at E000 has no icons yet.
    uploadCodepointHighWatermark: {
      type: Number,
      min: 0xdfff,
      max: 0xf8ff,
    },
    // Like fontBuildCount, for the Sprite Builder's kept ZIPs.
    spriteBuildCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    isArchived: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
    collection: "projects",
  },
);

// "My projects" list, newest activity first.
projectSchema.index({ ownerId: 1, updatedAt: -1 });
// Public project discovery and global icon search scope.
projectSchema.index({ visibility: 1, isArchived: 1 });

// "Shared with me" and organization projects.
projectSchema.index({ "shares.userId": 1 });
projectSchema.index({ organizationId: 1, visibility: 1 });

export type ProjectDoc = InferSchemaType<typeof projectSchema>;
export type ProjectModel = Model<ProjectDoc>;

const Project: ProjectModel =
  (mongoose.models.Project as ProjectModel | undefined) ??
  mongoose.model<ProjectDoc>("Project", projectSchema);

export default Project;
