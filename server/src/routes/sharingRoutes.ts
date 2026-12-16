// Sharing routes of one project: who has access, adding, changing and removing people, and general access. Mounted at /api/projects after the project router, whose sign-in check already ran.
import { Router } from "express";
import { actorOf, loadProject, parseObjectId } from "../lib/http.js";
import { addPeopleSchema, updateShareSchema, updateSharingSchema } from "../lib/validation.js";
import { requireDb } from "../middleware/requireDb.js";
import { requireUser } from "../middleware/requireUser.js";
import { recordRequestActivity } from "../services/activityLogService.js";
import { addPeople, changeRole, getSharing, removePerson, updateSharing } from "../services/sharingService.js";

const router = Router();
router.use("/:projectId/sharing", requireDb, requireUser);

// Activity entries hold ids, not names: anyone who can view a project can read its activity, but only people who may share it see the names.
const about = (project: { _id: ReturnType<typeof parseObjectId>; name: string }) => ({ entityType: "project", entityId: project._id, entityName: project.name }) as const;

router.get("/:projectId/sharing", async (req, res) => {
  const actor = actorOf(req);
  // Viewers get a short version, without other people (see getSharing).
  res.json(await getSharing(await loadProject(actor, req.params.projectId, "view"), actor));
});

// General access and whether editors may share. Owner or admin only.
router.patch("/:projectId/sharing", async (req, res) => {
  const actor = actorOf(req);
  const input = updateSharingSchema.parse(req.body ?? {});
  const project = await loadProject(actor, req.params.projectId, "manage");
  const before = { visibility: project.visibility, organizationRole: project.organizationRole, allowEditorSharing: project.allowEditorSharing };
  const updated = await updateSharing(project, input);
  const changes = Object.fromEntries((Object.keys(input) as (keyof typeof before)[]).filter((key) => before[key] !== updated[key]).map((key) => [key, { before: before[key], after: updated[key] }]));
  if (Object.keys(changes).length > 0) await recordRequestActivity(req, updated, { ...about(updated), actionDone: "update", changes, details: { changedFields: Object.keys(changes) } });
  res.json(await getSharing(updated, actor));
});

// Adds people. The owner, admins and (when allowed) editors.
router.post("/:projectId/sharing/people", async (req, res) => {
  const actor = actorOf(req);
  const input = addPeopleSchema.parse(req.body ?? {});
  const loaded = await loadProject(actor, req.params.projectId, "share");
  const { project, added } = await addPeople(loaded, input.people, input.role, actor);
  if (added.length > 0) await recordRequestActivity(req, project, { ...about(project), actionDone: "share", details: { affectedCount: added.length, role: input.role, userIds: added.map(String) } });
  res.status(201).json(await getSharing(project, actor));
});

router.patch("/:projectId/sharing/people/:userId", async (req, res) => {
  const actor = actorOf(req);
  const { role } = updateShareSchema.parse(req.body ?? {});
  const loaded = await loadProject(actor, req.params.projectId, "manage");
  const userId = parseObjectId(req.params.userId, "user id");
  const before = loaded.shares.find((share) => String(share.userId) === String(userId))?.role;
  const project = await changeRole(loaded, userId, role);
  if (before !== role) await recordRequestActivity(req, project, { ...about(project), actionDone: "update", changes: { shareRole: { before, after: role } }, details: { userId: String(userId) } });
  res.json(await getSharing(project, actor));
});

router.delete("/:projectId/sharing/people/:userId", async (req, res) => {
  const actor = actorOf(req);
  const loaded = await loadProject(actor, req.params.projectId, "manage");
  const userId = parseObjectId(req.params.userId, "user id");
  const project = await removePerson(loaded, userId);
  await recordRequestActivity(req, project, { ...about(project), actionDone: "unshare", details: { affectedCount: 1, userIds: [String(userId)] } });
  res.json(await getSharing(project, actor));
});

export default router;
