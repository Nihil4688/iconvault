// The database side of the "who can see a project" rule in permissions.ts. Every query that lists projects for a user must use this filter; keep the two in step (tests/db/sharing.db.test.ts compares them).
import mongoose from "mongoose";
import type { SignedInActor } from "./http.js";

// Matches exactly the projects canView allows. Admins match everything, drafts included.
export function visibleProjectsFilter(actor: SignedInActor): Record<string, unknown> {
  if (actor.isAdmin) return {};
  const me = new mongoose.Types.ObjectId(actor.id);
  const open: Record<string, unknown>[] = [{ visibility: "public" }, { "shares.userId": me }];
  if (actor.organizationId) open.push({ visibility: "organization", organizationId: new mongoose.Types.ObjectId(actor.organizationId) });
  return { $or: [{ ownerId: me }, { isArchived: { $ne: true }, $or: open }] };
}
