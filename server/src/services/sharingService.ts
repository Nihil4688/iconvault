// Sharing a project: who has access, adding and removing people, general access, and the member list to choose from.
import mongoose, { type HydratedDocument, type Types } from "mongoose";
import type { z } from "zod";
import { isSingleTenantMicrosoft } from "../lib/admins.js";
import { BadRequestError, ConflictError, NotFoundError } from "../lib/errors.js";
import { escapeRegExp, type SignedInActor } from "../lib/http.js";
import { allowsEditors, canShare, describeAccess, type ShareRole } from "../lib/permissions.js";
import type { addPeopleSchema, updateSharingSchema } from "../lib/validation.js";
import Organization from "../models/Organization.js";
import Project, { MAX_SHARES, type ProjectDoc } from "../models/Project.js";
import User from "../models/User.js";
import { withPictures } from "./microsoftPhotos.js";
import { onlyMicrosoftTenant, organizationName } from "./organizationService.js";
import { setGeneralAccess } from "./projectService.js";

type Id = Types.ObjectId;
type ProjectDocument = HydratedDocument<ProjectDoc>;
type PersonRef = z.infer<typeof addPeopleSchema>["people"][number];

export type Person = { id: string; displayName: string; email: string; picture: string | null };

// provider and providerId are for looking up a missing photo; they are never sent out.
const PERSON_FIELDS = { displayName: 1, email: 1, picture: 1, provider: 1, providerId: 1 } as const;
const toPerson = (user: { _id: Id; displayName: string; email: string; picture?: string | null }): Person => ({
  id: String(user._id),
  displayName: user.displayName,
  email: user.email,
  picture: user.picture ?? null,
});

// Everything the Share box shows. People who may only view get the owner's name and their own access: no email addresses and nobody else's name.
export async function getSharing(project: ProjectDocument, actor: SignedInActor) {
  const ids = [project.ownerId, ...project.shares.flatMap((share) => [share.userId, share.addedBy])];
  const users = await withPictures(await User.find({ _id: { $in: ids } }).select({ ...PERSON_FIELDS, organizationId: 1 }).lean());
  const byId = new Map(users.map((user) => [String(user._id), user]));
  const owner = byId.get(String(project.ownerId));
  const organization = owner?.organizationId ? await Organization.findById(owner.organizationId).lean() : null;
  const full = canShare(actor, project);
  return {
    // Anything but Sync Community counts as private (see serialize in projectService).
    visibility: project.visibility === "organization" ? ("organization" as const) : ("private" as const),
    isArchived: project.isArchived,
    organizationRole: project.organizationRole,
    // The group the library is in (null: General), so the Share box can show and change its Community group.
    groupId: project.groupId ? String(project.groupId) : null,
    // The owner's organization: the one "organization" access would open the project to. Null when the owner has none.
    organization: organization ? { id: String(organization._id), name: organizationName(organization) } : null,
    owner: owner ? { ...toPerson(owner), ...(full ? {} : { email: "" }) } : null,
    // People whose account no longer exists are left out.
    people: project.shares.flatMap((share) => {
      const user = byId.get(String(share.userId));
      if (!user || (!full && String(user._id) !== actor.id)) return [];
      return [{ ...toPerson(user), role: allowsEditors(project) ? share.role : "viewer", addedBy: full ? (byId.get(String(share.addedBy))?.displayName ?? null) : null, addedAt: share.addedAt }];
    }),
    access: describeAccess(actor, project),
  };
}

// The people the actor may pick by name: colleagues, and people they already share a project with. Matches nobody else.
async function knownPeopleFilter(actor: SignedInActor): Promise<{ filter: Record<string, unknown>; organization: { id: string; name: string } | null }> {
  const me = new mongoose.Types.ObjectId(actor.id);
  const known: Record<string, unknown>[] = [];

  // People whose names and addresses the actor already sees in a Share box.
  const projects = await Project.find({ $or: [{ ownerId: me }, { shares: { $elemMatch: { userId: me, role: "editor" } } }] })
    .select({ ownerId: 1, shares: 1, visibility: 1, isArchived: 1, organizationId: 1, organizationRole: 1 })
    .sort({ updatedAt: -1 })
    .limit(200)
    .lean();
  // As a plain user: being an admin does not make someone a contact.
  const contacts = projects.filter((project) => canShare({ ...actor, isAdmin: false }, project)).flatMap((project) => [project.ownerId, ...(project.shares ?? []).map((share) => share.userId)]);
  if (contacts.length > 0) known.push({ _id: { $in: contacts } });

  const organization = actor.organizationId ? await Organization.findById(actor.organizationId).lean() : null;
  if (organization) {
    known.push({ organizationId: organization._id });
    // Colleagues who have not been back since organizations were added. The address has to match as well, so someone who signed in under an earlier setup is not taken for a colleague.
    if (organization.provider === "microsoft" && organization.externalId === onlyMicrosoftTenant()) {
      const self = await User.findById(me).select({ email: 1 }).lean();
      const domain = self?.email.split("@")[1];
      if (domain) known.push({ provider: "microsoft", organizationId: null, email: new RegExp(`@${escapeRegExp(domain)}$`) });
    }
  }
  return {
    filter: known.length > 0 ? { $or: known } : { _id: { $in: [] } },
    organization: organization ? { id: String(organization._id), name: organizationName(organization) } : null,
  };
}

// The account behind a full email address. Only addresses the sign-in provider vouches for, so nobody can claim someone else's address and receive their access.
async function findByEmail(email: string, actor: SignedInActor) {
  const users = await User.find({ email }).select({ ...PERSON_FIELDS, organizationId: 1, emailVerified: 1 }).sort({ lastLoginAt: -1 }).lean();
  const trusted = users.filter((user) => (user.provider === "microsoft" ? isSingleTenantMicrosoft() : user.emailVerified === true));
  return trusted.find((user) => user.organizationId != null && String(user.organizationId) === actor.organizationId) ?? trusted[0] ?? null;
}

// Finds the account for one entry. A user id is only accepted for someone the member list would show, so ids cannot be used to look people up.
async function resolvePerson(ref: PersonRef, actor: SignedInActor): Promise<Id> {
  if ("userId" in ref) {
    const allowed = actor.isAdmin ? {} : (await knownPeopleFilter(actor)).filter;
    const user = await User.findOne({ $and: [{ _id: new mongoose.Types.ObjectId(ref.userId) }, allowed] }).select({ _id: 1 }).lean();
    if (!user) throw new NotFoundError("That person is not in your organization. Add them by their email address.");
    return user._id;
  }
  const match = await findByEmail(ref.email, actor);
  if (!match) throw new NotFoundError(`Nobody with the email ${ref.email} has signed in to IconVault yet. Ask them to sign in once, then share again.`);
  return match._id;
}

async function reload(projectId: Id): Promise<ProjectDocument> {
  const project = await Project.findById(projectId);
  if (!project) throw new NotFoundError("Project not found.");
  return project;
}

function assertRoleAllowed(project: ProjectDocument, role: ShareRole): void {
  if (role === "editor" && !allowsEditors(project)) throw new BadRequestError("People can only view a private library.");
}

// Adds people with one role. Someone who already has access is left as they are, so an editor can never lower another person's role this way. All entries are checked before anyone is added.
export async function addPeople(project: ProjectDocument, refs: PersonRef[], role: ShareRole, actor: SignedInActor): Promise<{ project: ProjectDocument; added: Id[] }> {
  assertRoleAllowed(project, role);
  const ids = new Map<string, Id>();
  for (const ref of refs) {
    const id = await resolvePerson(ref, actor);
    if (String(id) === String(project.ownerId)) {
      if (refs.length === 1) throw new BadRequestError("That person owns this project.");
      continue;
    }
    ids.set(String(id), id);
  }
  const present = new Set(project.shares.map((share) => String(share.userId)));
  const fresh = [...ids.values()].filter((id) => !present.has(String(id)));
  if (fresh.length === 0) throw new ConflictError(ids.size === 1 ? "That person already has access. Change their access in the list." : "These people already have access.");
  if (project.shares.length + fresh.length > MAX_SHARES) throw new BadRequestError(`A project can be shared with ${MAX_SHARES} people at most.`);

  const added: Id[] = [];
  for (const userId of fresh) {
    // The conditions are part of the update, so two requests at once cannot add someone twice, exceed the limit, or add a person who just became the owner.
    const result = await Project.updateOne(
      { _id: project._id, ownerId: { $ne: userId }, "shares.userId": { $ne: userId }, [`shares.${MAX_SHARES - 1}`]: { $exists: false } },
      { $push: { shares: { userId, role, addedBy: new mongoose.Types.ObjectId(actor.id), addedAt: new Date() } } },
      { timestamps: false },
    );
    if (result.modifiedCount > 0) added.push(userId);
  }
  return { project: await reload(project._id), added };
}

export async function changeRole(project: ProjectDocument, userId: Id, role: ShareRole): Promise<ProjectDocument> {
  assertRoleAllowed(project, role);
  const result = await Project.updateOne({ _id: project._id, "shares.userId": userId }, { $set: { "shares.$.role": role } }, { timestamps: false });
  if (result.matchedCount === 0) throw new NotFoundError("That person does not have access to this project.");
  return reload(project._id);
}

export async function removePerson(project: ProjectDocument, userId: Id): Promise<ProjectDocument> {
  const result = await Project.updateOne({ _id: project._id, "shares.userId": userId }, { $pull: { shares: { userId } } }, { timestamps: false });
  if (result.matchedCount === 0) throw new NotFoundError("That person does not have access to this project.");
  return reload(project._id);
}

export async function updateSharing(project: ProjectDocument, input: z.infer<typeof updateSharingSchema>): Promise<ProjectDocument> {
  if (input.visibility !== undefined) await setGeneralAccess(project, input.visibility);
  if (input.organizationRole !== undefined) project.organizationRole = input.organizationRole;
  await project.save();
  return project;
}

// Suggestions for the Share box, by name. `match` is the account behind a full email address typed as the search, when the list does not hold it already; sharing with that address would reveal the same.
export async function listMembers(actor: SignedInActor, search: string | undefined) {
  const { filter, organization } = await knownPeopleFilter(actor);
  const and: Record<string, unknown>[] = [filter, { _id: { $ne: new mongoose.Types.ObjectId(actor.id) } }];
  if (search) {
    const pattern = new RegExp(escapeRegExp(search), "i");
    and.push({ $or: [{ displayName: pattern }, { email: pattern }] });
  }
  const users = await User.find({ $and: and }).select(PERSON_FIELDS).sort({ displayName: 1, _id: 1 }).limit(50).lean();
  const exact = search?.includes("@") ? await findByEmail(search.toLowerCase(), actor) : null;
  const extra = exact && String(exact._id) !== actor.id && !users.some((user) => String(user._id) === String(exact._id)) ? [exact] : [];
  const people = (await withPictures<(typeof users)[number]>([...users, ...extra])).map(toPerson);
  return { organization, members: people.slice(0, users.length), match: people[users.length] ?? null };
}
