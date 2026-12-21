// Project operations: list (with the icon counts and sample icons the dashboard shows), detail, create, update, delete with cascade, and duplicate.
import mongoose, { type HydratedDocument, type Types } from "mongoose";
import { escapeRegExp, type SignedInActor } from "../lib/http.js";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "../lib/errors.js";
import { isFontCodepoint } from "../lib/codepoint.js";
import { canView, describeAccess, type AccessFlags } from "../lib/permissions.js";
import { visibleProjectsFilter } from "../lib/projectVisibility.js";
import type { CreateProjectInput, ListProjectsQuery, UpdateProjectInput } from "../lib/validation.js";
import ActivityLog from "../models/ActivityLog.js";
import Folder from "../models/Folder.js";
import Icon from "../models/Icon.js";
import Project, { type ProjectDoc } from "../models/Project.js";
import ProjectGroup from "../models/ProjectGroup.js";
import User from "../models/User.js";
import { assertProjectRoom } from "../lib/quotas.js";
import { deleteIconsAndVersions } from "./cascade.js";
import { assertFolderHierarchyWithinLimit } from "./folderService.js";
import { deleteFontBuilds } from "./fontHistory.js";
import { deleteSpriteBuilds } from "./spriteHistory.js";

type Id = Types.ObjectId;

// Community is the libraries shared with Sync Community.
const isCommunity = (visibility: string) => visibility === "organization";
type ProjectLike = Pick<
  HydratedDocument<ProjectDoc>,
  "_id" | "ownerId" | "groupId" | "name" | "description" | "prefix" | "color" | "purpose" | "visibility" | "organizationId" | "organizationRole" | "shares" | "createdVia" | "isArchived" | "uncategorizedName" | "startCodepoint" | "createdAt" | "updatedAt"
>;

export type SampleIcon = { id: string; name: string; svg: string };

export type ProjectSummary = {
  id: string;
  groupId: string | null;
  name: string;
  description: string;
  prefix: string;
  color: string;
  purpose: "sprite" | "font";
  // Where the library's Unicode values begin, e.g. "E001".
  startCodepoint: string;
  visibility: "organization" | "private";
  // True when the signed-in user was added to the project by name.
  sharedWithMe: boolean;
  // How many people were added by name; null for readers who may not see who has access.
  sharedCount: number | null;
  createdVia: "manual" | "mcp";
  isArchived: boolean;
  uncategorizedName: string;
  createdAt: Date;
  updatedAt: Date;
  owner: { id: string; displayName: string; email?: string };
  iconCount: number;
  sampleIcons: SampleIcon[];
  access: AccessFlags;
};

// Maps owner ids to a public summary. Emails are only shown to admins, and to people looking at their own projects.
async function ownerSummaries(ids: Id[], actor: SignedInActor) {
  const unique = [...new Map(ids.map((id) => [String(id), id])).values()];
  const users = await User.find({ _id: { $in: unique } }).select({ displayName: 1, email: 1 }).lean();
  return new Map(
    users.map((user) => {
      const showEmail = actor.isAdmin || String(user._id) === actor.id;
      const owner: { id: string; displayName: string; email?: string } = {
        id: String(user._id),
        displayName: user.displayName,
      };
      if (showEmail) owner.email = user.email;
      return [String(user._id), owner] as const;
    }),
  );
}

function serialize(
  project: ProjectLike,
  actor: SignedInActor,
  owner: ProjectSummary["owner"] | undefined,
  iconCount: number,
  sampleIcons: SampleIcon[],
): ProjectSummary {
  // Documents written before sharing existed lack the newer fields, so every one gets its default here.
  const accessInfo = {
    ownerId: project.ownerId,
    // Anything but Sync Community counts as private, so a value left from older versions (such as "public") never reaches the screen.
    visibility: project.visibility === "organization" ? ("organization" as const) : ("private" as const),
    isArchived: project.isArchived ?? false,
    organizationId: project.organizationId ?? null,
    organizationRole: project.organizationRole ?? "viewer",
    shares: project.shares ?? [],
  };

  const access = describeAccess(actor, accessInfo);
  return {
    id: String(project._id),
    groupId: canView(actor, accessInfo) && project.groupId ? String(project.groupId) : null,
    name: project.name,
    description: project.description ?? "",
    prefix: project.prefix ?? "icon",
    color: project.color ?? "#3b82f6",
    purpose: project.purpose ?? "sprite",
    startCodepoint: project.startCodepoint ?? "E001",
    visibility: accessInfo.visibility,
    sharedWithMe: accessInfo.shares.some((share) => String(share.userId) === actor.id),
    sharedCount: access.canShare ? accessInfo.shares.length : null,
    createdVia: project.createdVia ?? "manual",
    isArchived: project.isArchived ?? false,
    uncategorizedName: project.uncategorizedName ?? "",
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    owner: owner ?? { id: String(project.ownerId), displayName: "Unknown user" },
    iconCount,
    sampleIcons,
    access,
  };
}

// Active icon counts and up to five sample icons for each project, in one aggregation.
async function countsAndSamples(projectIds: Id[]) {
  const rows = await Icon.aggregate<{ _id: Id; iconCount: number; samples: SampleIcon[] }>([
    { $match: { projectId: { $in: projectIds }, deletedAt: null } },
    {
      $group: {
        _id: "$projectId",
        iconCount: { $sum: 1 },
        samples: {
          $topN: {
            output: { id: { $toString: "$_id" }, name: "$name", svg: "$svg" },
            sortBy: { createdAt: 1, _id: 1 },
            n: 5,
          },
        },
      },
    },
  ]);
  return new Map(rows.map((row) => [String(row._id), row]));
}

export async function listProjects(actor: SignedInActor, query: ListProjectsQuery) {
  const mine = new mongoose.Types.ObjectId(actor.id);
  const filter: Record<string, unknown> = {};
  const and: Record<string, unknown>[] = [];

  and.push(visibleProjectsFilter(actor));
  if (query.scope === "mine") and.push({ ownerId: mine });
  // Community: Sync Community libraries (the organization's), plus any made public before Sync Community replaced it.
  if (query.scope === "public") and.push({ visibility: "organization" });
  if (query.scope === "shared") and.push({ "shares.userId": mine });
  if (query.status !== "all") and.push({ isArchived: query.status === "archived" });
  if (query.purpose !== "all") and.push({ purpose: query.purpose });
  if (query.owner) and.push({ ownerId: new mongoose.Types.ObjectId(query.owner) });
  if (query.search) {
    const pattern = new RegExp(escapeRegExp(query.search), "i");
    const fields: Record<string, unknown>[] = [{ name: pattern }, { description: pattern }, { prefix: pattern }];
    // Admins also find projects by their owner's name or email.
    if (actor.isAdmin) {
      const owners = await User.find({ $or: [{ displayName: pattern }, { email: pattern }] }, { _id: 1 }).limit(200).lean();
      if (owners.length > 0) fields.push({ ownerId: { $in: owners.map((owner) => owner._id) } });
    }
    and.push({ $or: fields });
  }
  if (and.length > 0) filter.$and = and;

  const projects = await Project.find(filter).limit(1000).lean();
  const legacyProjectIds = projects.filter((project) => !project.createdVia).map((project) => project._id);
  const legacyMcpProjectIds = legacyProjectIds.length
    ? ActivityLog.distinct("projectId", {
        projectId: { $in: legacyProjectIds },
        actionDone: { $in: ["create", "import", "duplicate"] },
        entityType: "project",
        "details.source": "mcp",
      })
    : Promise.resolve([]);
  const [owners, stats, legacyMcpIds] = await Promise.all([
    ownerSummaries(projects.map((p) => p.ownerId), actor),
    countsAndSamples(projects.map((p) => p._id)),
    legacyMcpProjectIds,
  ]);
  const legacyMcpIdSet = new Set(legacyMcpIds.map(String));

  const items = projects.map((project) => {
    const stat = stats.get(String(project._id));
    const summary = serialize(project, actor, owners.get(String(project.ownerId)), stat?.iconCount ?? 0, stat?.samples ?? []);
    if (legacyMcpIdSet.has(summary.id)) summary.createdVia = "mcp";
    return summary;
  });

  items.sort((a, b) => {
    switch (query.sort) {
      case "name":
        return a.name.localeCompare(b.name, "en", { sensitivity: "base" });
      case "icons":
        return b.iconCount - a.iconCount || a.name.localeCompare(b.name);
      case "created":
        return b.createdAt.getTime() - a.createdAt.getTime();
      default:
        return b.updatedAt.getTime() - a.updatedAt.getTime();
    }
  });

  const start = (query.page - 1) * query.limit;
  return { projects: items.slice(start, start + query.limit), total: items.length, page: query.page, limit: query.limit };
}

export async function listProjectGroups(actor: SignedInActor) {
  const ownerId = new mongoose.Types.ObjectId(actor.id);
  // Groups of other people show up when they hold a project this user can see.
  const visible = visibleProjectsFilter(actor);
  const visibleGroupIds = actor.isAdmin ? [] : await Project.distinct("groupId", { ...visible, groupId: { $ne: null } });
  const groupFilter = actor.isAdmin
    ? {}
    : { $or: [{ ownerId }, { _id: { $in: visibleGroupIds } }] };
  // Arranged groups in their order; ones never arranged (position null) sort first, newest first.
  const groups = await ProjectGroup.find(groupFilter).sort({ position: 1, updatedAt: -1, createdAt: -1, _id: -1 }).lean();
  const groupIds = groups.map((group) => group._id);
  const projectFilter: Record<string, unknown> = { ...visible, groupId: { $in: groupIds } };
  const counts = groupIds.length
    ? await Project.aggregate<{ _id: Id; count: number }>([
        { $match: projectFilter },
        { $group: { _id: "$groupId", count: { $sum: 1 } } },
      ])
    : [];
  const countById = new Map(counts.map((row) => [String(row._id), row.count]));
  return groups.map((group) => ({
    id: String(group._id),
    name: group.name,
    projectCount: countById.get(String(group._id)) ?? 0,
    canManage: String(group.ownerId) === actor.id,
  }));
}

// A Community group holds at least one Community library (Sync Community, or public from before) that is not archived. Anyone may put their own Community library in one, even a group someone else made.
const COMMUNITY_LIBRARY = { visibility: "organization" as const, isArchived: { $ne: true } };

async function isCommunityGroup(groupId: Id | string): Promise<boolean> {
  return Boolean(await Project.exists({ ...COMMUNITY_LIBRARY, groupId: new mongoose.Types.ObjectId(String(groupId)) }));
}

// The groups shown in this person's Community, by name, with who made them and how many Community libraries each holds.
export async function listCommunityGroups(actor: SignedInActor) {
  const counts = await Project.aggregate<{ _id: Id; count: number }>([
    { $match: { $and: [COMMUNITY_LIBRARY, visibleProjectsFilter(actor), { groupId: { $ne: null } }] } },
    { $group: { _id: "$groupId", count: { $sum: 1 } } },
  ]);
  if (counts.length === 0) return [];
  const countById = new Map(counts.map((row) => [String(row._id), row.count]));
  const groups = await ProjectGroup.find({ _id: { $in: counts.map((row) => row._id) } }).select({ name: 1, ownerId: 1 }).lean();
  const owners = await User.find({ _id: { $in: groups.map((group) => group.ownerId) } }).select({ displayName: 1 }).lean();
  const ownerName = new Map(owners.map((owner) => [String(owner._id), owner.displayName]));
  return groups
    .map((group) => ({
      id: String(group._id),
      name: group.name,
      ownerName: ownerName.get(String(group.ownerId)) ?? "Someone",
      projectCount: countById.get(String(group._id)) ?? 0,
      mine: String(group.ownerId) === actor.id,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }) || a.ownerName.localeCompare(b.ownerName));
}

// Saves the order of the user's own groups, first to last. Every id must be one of their groups, each once.
export async function reorderProjectGroups(actor: SignedInActor, groupIds: string[]) {
  const ownerId = new mongoose.Types.ObjectId(actor.id);
  if (new Set(groupIds).size !== groupIds.length) throw new BadRequestError("Each group can be listed once.");
  const ids = groupIds.map((id) => new mongoose.Types.ObjectId(id));
  const owned = await ProjectGroup.countDocuments({ _id: { $in: ids }, ownerId });
  if (owned !== ids.length) throw new BadRequestError("You can only arrange your own groups.");
  if (ids.length > 0) {
    await ProjectGroup.bulkWrite(ids.map((_id, position) => ({ updateOne: { filter: { _id, ownerId }, update: { $set: { position } }, timestamps: false } })));
  }
  return listProjectGroups(actor);
}

export async function createProjectGroup(actor: SignedInActor, name: string) {
  const ownerId = new mongoose.Types.ObjectId(actor.id);
  const nameKey = name.toLowerCase();
  const existing = await ProjectGroup.findOne({ nameKey }).select({ name: 1 }).lean();
  if (existing) throw new ConflictError(`Group name "${existing.name}" already exists.`);
  const group = await ProjectGroup.create({ ownerId, name, nameKey });
  return { id: String(group._id), name: group.name, projectCount: 0, canManage: true };
}

export async function updateProjectGroup(actor: SignedInActor, groupId: Id, name: string) {
  const ownerId = new mongoose.Types.ObjectId(actor.id);
  const group = await ProjectGroup.findOne({ _id: groupId, ownerId });
  if (!group) throw new NotFoundError("Project group not found.");

  const nameKey = name.toLowerCase();
  const duplicate = await ProjectGroup.findOne({ _id: { $ne: group._id }, nameKey }).select({ name: 1 }).lean();
  if (duplicate) throw new ConflictError(`Group name "${duplicate.name}" already exists.`);

  group.name = name;
  group.nameKey = nameKey;
  await group.save();
  const projectCount = await Project.countDocuments({ ownerId, groupId: group._id });
  return { id: String(group._id), name: group.name, projectCount, canManage: true };
}

export async function deleteProjectGroup(actor: SignedInActor, groupId: Id) {
  const ownerId = new mongoose.Types.ObjectId(actor.id);
  const group = await ProjectGroup.findOne({ _id: groupId, ownerId }).select({ _id: 1 }).lean();
  if (!group) throw new NotFoundError("Project group not found.");

  // Every library in it goes to General, including other people's public libraries that joined it in Community.
  await Project.updateMany({ groupId: group._id }, { $set: { groupId: null } });
  await ProjectGroup.deleteOne({ _id: group._id, ownerId });
  return { deleted: true };
}

export async function getProjectDetail(project: HydratedDocument<ProjectDoc>, actor: SignedInActor) {
  const [owners, stats, folderCount, trashCount, legacyMcpActivity] = await Promise.all([
    ownerSummaries([project.ownerId], actor),
    countsAndSamples([project._id]),
    Folder.countDocuments({ projectId: project._id }),
    Icon.countDocuments({ projectId: project._id, deletedAt: { $ne: null } }),
    project.createdVia
      ? Promise.resolve(null)
      : ActivityLog.exists({
          projectId: project._id,
          actionDone: { $in: ["create", "import", "duplicate"] },
          entityType: "project",
          "details.source": "mcp",
        }),
  ]);
  const stat = stats.get(String(project._id));
  const summary = serialize(project, actor, owners.get(String(project.ownerId)), stat?.iconCount ?? 0, stat?.samples ?? []);
  if (!project.createdVia && legacyMcpActivity) summary.createdVia = "mcp";
  return {
    ...summary,
    folderCount,
    trashCount,
  };
}

export async function createProject(actor: SignedInActor, input: CreateProjectInput, createdVia: "manual" | "mcp" = "manual") {
  await assertProjectRoom(actor.id);
  if (input.groupId && !(await ProjectGroup.exists({ _id: input.groupId, ownerId: actor.id }))) {
    throw new BadRequestError("Group does not exist.");
  }
  const name = input.name.trim();
  const duplicate = await Project.findOne({ ownerId: new mongoose.Types.ObjectId(actor.id), name: new RegExp(`^${escapeRegExp(name)}$`, "i") }).select({ name: 1 }).lean();
  if (duplicate) {
    throw new ConflictError(`Project name "${duplicate.name}" already exists.`);
  }
  const { groupId, isArchived = false, visibility = "private", ...projectInput } = input;
  if (isArchived && !isCommunity(visibility)) throw new BadRequestError(ONLY_COMMUNITY_DRAFTS);
  const project = new Project({
    ...projectInput,
    isArchived,
    ...(groupId !== undefined ? { groupId: groupId ? new mongoose.Types.ObjectId(groupId) : null } : {}),
    createdVia,
    ownerId: new mongoose.Types.ObjectId(actor.id),
  });
  // Sync Community needs the owner's organization.
  await setGeneralAccess(project, visibility);
  await project.save();
  return getProjectDetail(project, actor);
}

// Sets who can open the project besides the people it is shared with. "organization" always means the owner's organization, whoever makes the change. Does not save.
export async function setGeneralAccess(project: HydratedDocument<ProjectDoc>, visibility: ProjectSummary["visibility"]): Promise<void> {
  if (visibility === "organization") {
    const owner = await User.findById(project.ownerId).select({ organizationId: 1 }).lean();
    if (!owner?.organizationId) throw new BadRequestError("The project's owner does not belong to an organization, so it cannot be shared with one.");
    project.organizationId = owner.organizationId;
  } else {
    project.organizationId = null;
  }
  project.visibility = visibility;
}

// Draft only means something in Community: it hides the library from everyone else while its owner changes it. A private library is only seen by its owner anyway, so it is never a draft.
const ONLY_COMMUNITY_DRAFTS = "Only a Sync Community library can be a draft.";

export async function updateProject(project: HydratedDocument<ProjectDoc>, input: UpdateProjectInput, actor: SignedInActor) {
  const nextVisibility = input.visibility ?? project.visibility;
  if (input.isArchived === true && !isCommunity(nextVisibility)) throw new BadRequestError(ONLY_COMMUNITY_DRAFTS);
  if (input.groupId !== undefined) {
    if (String(project.ownerId) !== actor.id) {
      throw new ForbiddenError("Only the project owner can change its group.");
    }
    if (input.groupId && !(await ProjectGroup.exists({ _id: input.groupId, ownerId: actor.id }))) {
      // Someone else's group: only a Community library may join it, and only once the group is in Community.
      const goingPublic = isCommunity(input.visibility ?? project.visibility) && !(input.isArchived ?? project.isArchived);
      if (!(await ProjectGroup.exists({ _id: input.groupId })) || !(await isCommunityGroup(input.groupId))) {
        throw new BadRequestError("Group does not exist.");
      }
      if (!goingPublic) throw new BadRequestError("Only a Sync Community library can join a group someone else made.");
    }
  }
  // A library that leaves Community leaves a group someone else made: that group's owner could no longer see it.
  const stopsPublic = (input.visibility !== undefined && !isCommunity(input.visibility)) || input.isArchived === true;
  if (stopsPublic && input.groupId === undefined && project.groupId && !(await ProjectGroup.exists({ _id: project.groupId, ownerId: project.ownerId }))) {
    project.groupId = null;
  }
  if (input.name !== undefined) {
    const name = input.name.trim();
    const duplicate = await Project.findOne({ ownerId: project.ownerId, _id: { $ne: project._id }, name: new RegExp(`^${escapeRegExp(name)}$`, "i") }).select({ name: 1 }).lean();
    if (duplicate) {
      throw new ConflictError(`Project name "${duplicate.name}" already exists.`);
    }
  }
  if (input.visibility !== undefined && input.visibility !== project.visibility) await setGeneralAccess(project, input.visibility);
  for (const [key, value] of Object.entries(input)) {
    if (value !== undefined && key !== "visibility") project.set(key, value);
  }
  // Going private ends a draft: there is nothing left to hide it from.
  if (!isCommunity(nextVisibility)) project.isArchived = false;
  await project.save();
  return getProjectDetail(project, actor);
}

// Deletes the project with all its icons, versions and folders. The project itself goes last.
export async function deleteProject(project: HydratedDocument<ProjectDoc>) {
  const deletedIcons = await deleteIconsAndVersions({ projectId: project._id });
  const folders = await Folder.deleteMany({ projectId: project._id });
  await deleteFontBuilds(project._id);
  await deleteSpriteBuilds(project._id);
  await Project.deleteOne({ _id: project._id });
  return { deletedIcons, deletedFolders: folders.deletedCount };
}

// Copies a project the actor can view into a new private project they own: folders (parents first) and active icons. Versions, the trash and build history are not copied.
export async function duplicateProject(source: HydratedDocument<ProjectDoc>, actor: SignedInActor, createdVia: "manual" | "mcp" = "manual", requestedName?: string) {
  await assertFolderHierarchyWithinLimit(source._id);
  await assertProjectRoom(actor.id);
  const name = requestedName ?? `${source.name} (Copy)`.slice(0, 100);
  if (requestedName !== undefined) {
    const duplicate = await Project.findOne({ ownerId: new mongoose.Types.ObjectId(actor.id), name: new RegExp(`^${escapeRegExp(name)}$`, "i") }).select({ name: 1 }).lean();
    if (duplicate) throw new ConflictError(`Project name "${duplicate.name}" already exists.`);
  }
  const copy = await Project.create({
    ownerId: new mongoose.Types.ObjectId(actor.id),
    name,
    description: source.description ?? "",
    prefix: source.prefix ?? "icon",
    color: source.color ?? "#3b82f6",
    purpose: source.purpose ?? "sprite",
    visibility: "private",
    createdVia,
    startCodepoint: source.startCodepoint ?? "E001",
    ...(source.uploadCodepointHighWatermark != null ? { uploadCodepointHighWatermark: source.uploadCodepointHighWatermark } : {}),
  });

  try {
    // Folders: create parents before children, whatever order they are stored in.
    const folders = await Folder.find({ projectId: source._id }).lean();
    const idMap = new Map<string, Id>();
    let pending = folders;
    while (pending.length > 0) {
      const ready = pending.filter((f) => !f.parentId || idMap.has(String(f.parentId)));
      if (ready.length === 0) break; // orphaned folders (should not happen); their icons go to the root
      for (const folder of ready) {
        const created = await Folder.create({
          projectId: copy._id,
          parentId: folder.parentId ? (idMap.get(String(folder.parentId)) ?? null) : null,
          name: folder.name,
          orderIndex: folder.orderIndex,
        });
        idMap.set(String(folder._id), created._id);
      }
      const done = new Set(ready.map((f) => String(f._id)));
      pending = pending.filter((f) => !done.has(String(f._id)));
    }

    // Icons, in batches.
    const icons = await Icon.find({ projectId: source._id, deletedAt: null }).sort({ createdAt: 1, _id: 1 }).lean();
    for (let i = 0; i < icons.length; i += 200) {
      await Icon.insertMany(
        icons.slice(i, i + 200).map((icon) => ({
          projectId: copy._id,
          folderId: icon.folderId ? (idMap.get(String(icon.folderId)) ?? null) : null,
          name: icon.name,
          slug: icon.slug,
          svg: icon.svg,
          tags: icon.tags,
          byteSize: icon.byteSize,
          originalByteSize: icon.originalByteSize,
          codepoint: icon.codepoint ?? null,
          width: icon.width,
          height: icon.height,
          viewBox: icon.viewBox,
          hasStroke: icon.hasStroke,
          hasGradient: icon.hasGradient,
          hasText: icon.hasText,
        })),
      );
    }
    if (source.uploadCodepointHighWatermark == null) {
      const lastAssigned = [...icons].reverse().find((icon) => icon.codepoint && isFontCodepoint(icon.codepoint))?.codepoint;
      if (lastAssigned) {
        copy.uploadCodepointHighWatermark = Number.parseInt(lastAssigned, 16);
        await copy.save();
      }
    }
  } catch (err) {
    // Do not leave a half-copied project behind.
    await deleteProject(copy);
    throw err;
  }

  return getProjectDetail(copy, actor);
}
