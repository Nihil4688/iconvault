// People to choose from when sharing: the signed-in user's own organization and people they already share projects with. Mounted at /api/members.
import { Router } from "express";
import { ForbiddenError } from "../lib/errors.js";
import { actorOf } from "../lib/http.js";
import { listMembersQuerySchema } from "../lib/validation.js";
import { requireDb } from "../middleware/requireDb.js";
import { requireUser } from "../middleware/requireUser.js";
import { listMembers } from "../services/sharingService.js";

const router = Router();
// A leaked API token must not hand out a list of colleagues.
router.use(requireDb, requireUser, (req, _res, next) => {
  if (req.authMethod === "token") throw new ForbiddenError("The member list is only available in a signed-in browser session.");
  next();
});

router.get("/", async (req, res) => {
  res.json(await listMembers(actorOf(req), listMembersQuerySchema.parse(req.query).search));
});

export default router;
