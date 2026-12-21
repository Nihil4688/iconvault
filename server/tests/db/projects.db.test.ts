// HTTP tests for projects and folders against a throwaway database: permissions for every kind of user, validation, counts, cascade delete, duplicate, and folder rules.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import mongoose from "mongoose";
import Icon from "../../src/models/Icon.js";
import IconVersion from "../../src/models/IconVersion.js";
import Folder from "../../src/models/Folder.js";
import Organization from "../../src/models/Organization.js";
import Project from "../../src/models/Project.js";
import ProjectGroup from "../../src/models/ProjectGroup.js";
import { SVG, hasDatabase, startHarness, type TestUser } from "./harness.js";

describe("projects and folders (HTTP, throwaway database)", { skip: hasDatabase ? false : "MONGODB_URI is not set" }, () => {
  let h: Awaited<ReturnType<typeof startHarness>>;
  let owner: TestUser;
  let other: TestUser;
  let admin: TestUser;

  before(async () => {
    h = await startHarness();
    owner = await h.makeUser("owner");
    other = await h.makeUser("other");
    admin = await h.makeUser("admin", { admin: true });
  });
  after(() => h?.stop());

  const makeProject = async (token: string, body: Record<string, unknown> = {}) => {
    const r = await h.call(token, "POST", "/api/projects", { name: "Project", ...body });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return r.body;
  };
  const addIcon = (projectId: string, slug: string, over: Record<string, unknown> = {}) =>
    Icon.create({ projectId: new mongoose.Types.ObjectId(projectId), name: slug, slug, svg: SVG(), byteSize: 60, ...over });

  describe("sign-in and validation", () => {
    it("needs a signed-in user for everything", async () => {
      assert.equal((await h.call(null, "GET", "/api/projects")).status, 401);
      assert.equal((await h.call(null, "GET", "/api/projects/groups")).status, 401);
      assert.equal((await h.call(null, "POST", "/api/projects/groups", { name: "no session" })).status, 401);
      assert.equal((await h.call(null, "POST", "/api/projects", { name: "x" })).status, 401);
      assert.equal((await h.call("not-a-token", "GET", "/api/projects")).status, 401);
      const p = await makeProject(owner.token);
      assert.equal((await h.call(null, "GET", `/api/projects/${p.id}`)).status, 401);
      assert.equal((await h.call(null, "GET", `/api/projects/${p.id}/folders`)).status, 401);
      assert.equal((await h.call(null, "DELETE", `/api/folders/${p.id}`)).status, 401);
    });

    it("creates with defaults and reports access", async () => {
      const p = await makeProject(owner.token, { name: "  Feather  " });
      assert.equal(p.name, "Feather");
      assert.equal(p.purpose, "sprite");
      assert.equal(p.visibility, "private");
      assert.equal(p.iconCount, 0);
      assert.equal(p.owner.id, owner.id);
      assert.deepEqual(p.access, { canView: true, canCopyFrom: true, canEdit: true, canAddIcons: true, canShare: true, canManage: true });
    });

    it("rejects bad input with 400 and a readable message", async () => {
      for (const body of [{}, { name: "" }, { name: "x", color: "red" }, { name: "x", purpose: "video" }, { name: "x", ownerId: other.id }, { name: "x", prefix: "a b" }]) {
        const r = await h.call(owner.token, "POST", "/api/projects", body);
        assert.equal(r.status, 400, JSON.stringify(body));
        assert.equal(typeof r.body.error, "string");
      }
    });

    it("rejects malformed ids and malformed JSON", async () => {
      assert.equal((await h.call(owner.token, "GET", "/api/projects/not-an-id")).status, 400);
      const res = await fetch(`${h.baseUrl}/api/projects`, { method: "POST", headers: { Authorization: `Bearer ${owner.token}`, "Content-Type": "application/json" }, body: "{oops" });
      assert.equal(res.status, 400);
    });

    it("returns 404 for a project that does not exist", async () => {
      const r = await h.call(owner.token, "GET", `/api/projects/${new mongoose.Types.ObjectId()}`);
      assert.equal(r.status, 404);
    });
  });

  describe("visibility and permissions", () => {
    let pub: any;
    let priv: any;
    before(async () => {
      pub = await makeProject(owner.token, { name: "Public one", visibility: "organization" });
      priv = await makeProject(owner.token, { name: "Private one", visibility: "private" });
    });

    it("lets another user see a public project, read-only", async () => {
      const r = await h.call(other.token, "GET", `/api/projects/${pub.id}`);
      assert.equal(r.status, 200);
      assert.deepEqual(r.body.access, { canView: true, canCopyFrom: true, canEdit: false, canAddIcons: false, canShare: false, canManage: false });
      assert.equal(r.body.owner.email, undefined, "other users do not see the owner's email");
    });

    it("hides a private project from others as if it did not exist", async () => {
      assert.equal((await h.call(other.token, "GET", `/api/projects/${priv.id}`)).status, 404);
      assert.equal((await h.call(other.token, "GET", `/api/projects/${priv.id}/folders`)).status, 404);
      assert.equal((await h.call(other.token, "PATCH", `/api/projects/${priv.id}`, { name: "x" })).status, 404);
    });

    it("hides a public draft from other users but keeps it visible to its owner and admins", async () => {
      const draft = await makeProject(owner.token, { name: "Public draft", visibility: "organization" });
      assert.equal((await h.call(owner.token, "PATCH", `/api/projects/${draft.id}`, { isArchived: true })).status, 200);

      assert.equal((await h.call(other.token, "GET", `/api/projects/${draft.id}`)).status, 404);
      assert.equal((await h.call(owner.token, "GET", `/api/projects/${draft.id}`)).status, 200);
      assert.equal((await h.call(admin.token, "GET", `/api/projects/${draft.id}`)).status, 200);
    });

    it("lets an admin see and manage everything and see owner emails", async () => {
      const r = await h.call(admin.token, "GET", `/api/projects/${priv.id}`);
      assert.equal(r.status, 200);
      assert.equal(r.body.access.canManage, true);
      assert.equal(r.body.owner.email, owner.email);
    });

    it("forbids others from changing or deleting a public project", async () => {
      assert.equal((await h.call(other.token, "PATCH", `/api/projects/${pub.id}`, { name: "hacked" })).status, 403);
      assert.equal((await h.call(other.token, "DELETE", `/api/projects/${pub.id}`)).status, 403);
      assert.equal((await h.call(other.token, "POST", `/api/projects/${pub.id}/folders`, { name: "x" })).status, 403);
      const still = await h.call(owner.token, "GET", `/api/projects/${pub.id}`);
      assert.equal(still.body.name, "Public one");
    });

    it("lets the owner update, change visibility and archive, but never the purpose", async () => {
      const p = await makeProject(owner.token, { name: "Editable" });
      // Public is not a choice.
      assert.equal((await h.call(owner.token, "PATCH", `/api/projects/${p.id}`, { visibility: "public" })).status, 400);
      let r = await h.call(owner.token, "PATCH", `/api/projects/${p.id}`, { name: "Renamed", visibility: "private", color: "#10b981" });
      assert.equal(r.status, 200);
      assert.equal(r.body.name, "Renamed");
      assert.equal(r.body.visibility, "private");
      assert.equal(r.body.color, "#10b981");
      assert.equal((await h.call(owner.token, "PATCH", `/api/projects/${p.id}`, { purpose: "font" })).status, 400);
      assert.equal((await h.call(owner.token, "PATCH", `/api/projects/${p.id}`, {})).status, 400);
      // A private library is never a draft; only a Community one is.
      r = await h.call(owner.token, "PATCH", `/api/projects/${p.id}`, { isArchived: true });
      assert.equal(r.status, 400);
      assert.equal(r.body.error, "Only a Sync Community library can be a draft.");
      assert.equal((await h.call(owner.token, "POST", "/api/projects", { name: "Private draft", isArchived: true })).status, 400);
      await h.makeCommunity(p.id);
      r = await h.call(owner.token, "PATCH", `/api/projects/${p.id}`, { isArchived: true });
      assert.equal(r.body.isArchived, true);
      // Making it private ends the draft.
      r = await h.call(owner.token, "PATCH", `/api/projects/${p.id}`, { visibility: "private" });
      assert.equal(r.body.isArchived, false);
    });
  });

  describe("listing", () => {
    let mineP: any, minePriv: any, theirsPub: any, theirsPriv: any, theirsDraft: any;
    before(async () => {
      const lister = await h.makeUser("lister");
      mineP = await makeProject(lister.token, { name: "Zeta mine public", visibility: "organization", prefix: "zeta" });
      minePriv = await makeProject(lister.token, { name: "Alpha mine private", purpose: "font" });
      theirsPub = await makeProject(owner.token, { name: "Theirs public", visibility: "organization" });
      theirsPriv = await makeProject(owner.token, { name: "Theirs private" });
      theirsDraft = await makeProject(owner.token, { name: "Theirs draft", visibility: "organization" });
      await h.call(owner.token, "PATCH", `/api/projects/${theirsDraft.id}`, { isArchived: true });
      (globalThis as any).__lister = lister;
    });
    const lister = () => (globalThis as any).__lister as TestUser;
    const names = (r: any) => r.body.projects.map((p: any) => p.name);

    it("shows a user their own projects plus public ones, never other people's private ones", async () => {
      const r = await h.call(lister().token, "GET", "/api/projects?limit=100");
      assert.equal(r.status, 200);
      const n = names(r);
      assert.ok(n.includes("Zeta mine public") && n.includes("Alpha mine private") && n.includes("Theirs public"));
      assert.ok(!n.includes("Theirs private") && !n.includes("Theirs draft"));
    });

    it("keeps a public draft visible in archived listings only to its owner and admins", async () => {
      assert.ok(!names(await h.call(lister().token, "GET", "/api/projects?status=all&limit=100")).includes("Theirs draft"));
      assert.ok(names(await h.call(owner.token, "GET", "/api/projects?scope=mine&status=archived&limit=100")).includes("Theirs draft"));
      assert.ok(names(await h.call(admin.token, "GET", "/api/projects?status=archived&limit=100")).includes("Theirs draft"));
    });

    it("shows an admin everything", async () => {
      const n = names(await h.call(admin.token, "GET", "/api/projects?limit=100"));
      assert.ok(n.includes("Theirs private") && n.includes("Alpha mine private"));
    });

    it("filters by scope, purpose and search", async () => {
      assert.deepEqual(names(await h.call(lister().token, "GET", "/api/projects?scope=mine&sort=name")), ["Alpha mine private", "Zeta mine public"]);
      const pubOnly = names(await h.call(lister().token, "GET", "/api/projects?scope=public&limit=100"));
      assert.ok(pubOnly.includes("Theirs public") && !pubOnly.includes("Alpha mine private"));
      assert.deepEqual(names(await h.call(lister().token, "GET", "/api/projects?scope=mine&purpose=font")), ["Alpha mine private"]);
      assert.deepEqual(names(await h.call(lister().token, "GET", "/api/projects?scope=mine&search=ZETA")), ["Zeta mine public"]);
      assert.deepEqual(names(await h.call(lister().token, "GET", "/api/projects?scope=mine&search=a.b")), [], "search text is not treated as a pattern");
    });

    it("hides archived projects unless asked", async () => {
      await h.makeCommunity(minePriv.id);
      await h.call(lister().token, "PATCH", `/api/projects/${minePriv.id}`, { isArchived: true });
      assert.deepEqual(names(await h.call(lister().token, "GET", "/api/projects?scope=mine")), ["Zeta mine public"]);
      assert.deepEqual(names(await h.call(lister().token, "GET", "/api/projects?scope=mine&status=archived")), ["Alpha mine private"]);
      assert.equal(names(await h.call(lister().token, "GET", "/api/projects?scope=mine&status=all")).length, 2);
    });

    it("counts active icons only, sorts by icon count, and returns up to 5 sample icons", async () => {
      for (const slug of ["a", "b", "c", "d", "e", "f", "g"]) await addIcon(mineP.id, slug);
      await addIcon(mineP.id, "trashed", { deletedAt: new Date() });
      const r = await h.call(lister().token, "GET", "/api/projects?scope=mine&status=all&sort=icons");
      assert.equal(r.body.projects[0].name, "Zeta mine public");
      assert.equal(r.body.projects[0].iconCount, 7, "trashed icons are not counted");
      assert.equal(r.body.projects[0].sampleIcons.length, 5);
      assert.match(r.body.projects[0].sampleIcons[0].svg, /^<svg/);
      assert.equal(r.body.projects[1].iconCount, 0);
    });

    it("lists projects with large icon sets without exceeding MongoDB's aggregation sort memory limit", async () => {
      const project = await makeProject(owner.token, { name: "Large sample sort regression", visibility: "organization" });
      const svg = SVG(" ".repeat(900_000));
      const projectObjectId = new mongoose.Types.ObjectId(project.id);
      await Icon.insertMany(
        Array.from({ length: 40 }, (_, index) => ({
          projectId: projectObjectId,
          name: `sample-${String(index).padStart(2, "0")}`,
          slug: `large-sample-${String(index).padStart(2, "0")}`,
          svg,
          byteSize: svg.length,
          createdAt: new Date(Date.UTC(2020, 0, 1) + index * 1000),
          updatedAt: new Date(Date.UTC(2020, 0, 1) + index * 1000),
        })),
      );

      const response = await h.call(lister().token, "GET", "/api/projects?scope=public&search=Large%20sample%20sort%20regression");
      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal(response.body.projects[0].iconCount, 40);
      assert.deepEqual(
        response.body.projects[0].sampleIcons.map((icon: { name: string }) => icon.name),
        ["sample-00", "sample-01", "sample-02", "sample-03", "sample-04"],
      );
    });

    it("pages results", async () => {
      const r = await h.call(lister().token, "GET", "/api/projects?scope=mine&status=all&sort=name&limit=1&page=2");
      assert.equal(r.body.total, 2);
      assert.equal(r.body.projects.length, 1);
      assert.equal(r.body.projects[0].name, "Zeta mine public");
    });

    it("refuses nonsense query values", async () => {
      assert.equal((await h.call(owner.token, "GET", "/api/projects?sort=random")).status, 400);
      assert.equal((await h.call(owner.token, "GET", "/api/projects?limit=0")).status, 400);
    });
  });

  describe("project groups", () => {
    it("keeps the order the owner arranges, puts groups made later first, and moves libraries between groups", async () => {
      const arranger = await h.makeUser("arranger");
      const make = async (name: string) => (await h.call(arranger.token, "POST", "/api/projects/groups", { name })).body.id as string;
      const [a, b, c] = [await make("Arrange A"), await make("Arrange B"), await make("Arrange C")];
      const names = async () => (await h.call(arranger.token, "GET", "/api/projects/groups")).body.groups.map((group: { name: string }) => group.name);
      assert.deepEqual(await names(), ["Arrange C", "Arrange B", "Arrange A"]);

      const r = await h.call(arranger.token, "PUT", "/api/projects/groups/order", { groupIds: [b, a, c] });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.deepEqual(r.body.groups.map((group: { name: string }) => group.name), ["Arrange B", "Arrange A", "Arrange C"]);
      assert.equal((await h.call(arranger.token, "PATCH", `/api/projects/groups/${c}`, { name: "Arrange C2" })).status, 200);
      await make("Arrange D");
      assert.deepEqual(await names(), ["Arrange D", "Arrange B", "Arrange A", "Arrange C2"]);

      const library = (await h.call(arranger.token, "POST", "/api/projects", { name: "Movable", groupId: a })).body;
      const moved = await h.call(arranger.token, "PATCH", `/api/projects/${library.id}`, { groupId: b });
      assert.equal(moved.status, 200, JSON.stringify(moved.body));
      assert.equal(moved.body.groupId, b);
      assert.equal((await h.call(arranger.token, "PATCH", `/api/projects/${library.id}`, { groupId: null })).body.groupId, null);
    });

    it("lets a Sync Community library join a group that is already in Community, even someone else's", async () => {
      const org = String((await Organization.create({ provider: "microsoft", externalId: "tenant-community", name: "sync.test" }))._id);
      const curator = await h.makeUser("curator", { organizationId: org });
      const joiner = await h.makeUser("joiner", { organizationId: org });
      const groupOf = async (token: string, name: string) => (await h.call(token, "POST", "/api/projects/groups", { name })).body.id as string;
      const curated = await groupOf(curator.token, "Curated Community Set");
      const hidden = await groupOf(curator.token, "Curator private set");
      const made = await h.call(curator.token, "POST", "/api/projects", { name: "Curated community", groupId: curated, visibility: "organization" });
      assert.equal(made.status, 201, JSON.stringify(made.body));
      await h.call(curator.token, "POST", "/api/projects", { name: "Curated private", groupId: hidden });

      const listed = await h.call(joiner.token, "GET", "/api/projects/groups/community");
      assert.equal(listed.status, 200, JSON.stringify(listed.body));
      const entry = listed.body.groups.find((group: { id: string }) => group.id === curated);
      assert.ok(entry, "the Community group is listed");
      assert.equal(entry.name, "Curated Community Set");
      assert.equal(entry.projectCount, 1);
      assert.equal(entry.mine, false);
      assert.equal(entry.ownerName, "curator");
      assert.ok(!listed.body.groups.some((group: { id: string }) => group.id === hidden), "a group with no Community library is not listed");
      // Someone outside the organization does not see it.
      assert.ok(!(await h.call(other.token, "GET", "/api/projects/groups/community")).body.groups.some((group: { id: string }) => group.id === curated));

      const library = (await h.call(joiner.token, "POST", "/api/projects", { name: "Joiner set" })).body;
      // Private libraries cannot join, and neither can a group that is not in Community.
      assert.equal((await h.call(joiner.token, "PATCH", `/api/projects/${library.id}`, { groupId: curated })).status, 400);
      assert.equal((await h.call(joiner.token, "PATCH", `/api/projects/${library.id}`, { visibility: "organization", groupId: hidden })).status, 400);

      const joined = await h.call(joiner.token, "PATCH", `/api/projects/${library.id}`, { visibility: "organization", groupId: curated });
      assert.equal(joined.status, 200, JSON.stringify(joined.body));
      assert.equal(joined.body.groupId, curated);
      assert.equal(joined.body.visibility, "organization");
      const after = (await h.call(joiner.token, "GET", "/api/projects/groups/community")).body.groups.find((group: { id: string }) => group.id === curated);
      assert.equal(after.projectCount, 2);
      const community = (await h.call(joiner.token, "GET", "/api/projects?scope=public&limit=100")).body.projects.map((p: { name: string }) => p.name);
      assert.ok(community.includes("Curated community") && community.includes("Joiner set"));

      // Made private again, it leaves the other person's group.
      const back = await h.call(joiner.token, "PATCH", `/api/projects/${library.id}`, { visibility: "private" });
      assert.equal(back.status, 200, JSON.stringify(back.body));
      assert.equal(back.body.groupId, null);

      // When the group's owner deletes it, other people's libraries in it go to General too.
      await h.call(joiner.token, "PATCH", `/api/projects/${library.id}`, { visibility: "organization", groupId: curated });
      assert.equal((await h.call(curator.token, "DELETE", `/api/projects/groups/${curated}`)).status, 200);
      assert.equal((await h.call(joiner.token, "GET", `/api/projects/${library.id}`)).body.groupId, null);
    });

    it("only lets people arrange their own groups, each once", async () => {
      const keeper = await h.makeUser("keeper");
      const mine = (await h.call(keeper.token, "POST", "/api/projects/groups", { name: "Keeper only order" })).body.id;
      assert.equal((await h.call(null, "PUT", "/api/projects/groups/order", { groupIds: [mine] })).status, 401);
      assert.equal((await h.call(other.token, "PUT", "/api/projects/groups/order", { groupIds: [mine] })).status, 400);
      assert.equal((await h.call(keeper.token, "PUT", "/api/projects/groups/order", { groupIds: [mine, mine] })).status, 400);
      assert.equal((await h.call(keeper.token, "PUT", "/api/projects/groups/order", { groupIds: ["nope"] })).status, 400);
    });

    it("sorts groups by most recently added or updated, independent of their names", async () => {
      const older = await h.call(owner.token, "POST", "/api/projects/groups", { name: "Alpha group" });
      const newer = await h.call(owner.token, "POST", "/api/projects/groups", { name: "Zulu group" });
      assert.equal(older.status, 201);
      assert.equal(newer.status, 201);

      await Promise.all([
        ProjectGroup.updateOne({ _id: older.body.id }, { $set: { createdAt: new Date(1), updatedAt: new Date(1) } }, { timestamps: false }),
        ProjectGroup.updateOne({ _id: newer.body.id }, { $set: { createdAt: new Date(2), updatedAt: new Date(2) } }, { timestamps: false }),
      ]);

      const groupIds = async () => {
        const response = await h.call(owner.token, "GET", "/api/projects/groups");
        assert.equal(response.status, 200);
        return response.body.groups
          .filter((group: { id: string }) => [older.body.id, newer.body.id].includes(group.id))
          .map((group: { id: string }) => group.id);
      };

      assert.deepEqual(await groupIds(), [newer.body.id, older.body.id]);

      const updated = await h.call(owner.token, "PATCH", `/api/projects/groups/${older.body.id}`, { name: "Zzz updated group" });
      assert.equal(updated.status, 200);
      assert.deepEqual(await groupIds(), [older.body.id, newer.body.id]);
    });

    it("keeps groups owner-scoped and validates project assignments", async () => {
      const created = await h.call(owner.token, "POST", "/api/projects/groups", { name: "  Design  " });
      assert.equal(created.status, 201);
      assert.equal(created.body.name, "Design");

      const project = await makeProject(owner.token, { name: "Grouped", visibility: "organization", groupId: created.body.id });
      assert.equal(project.groupId, created.body.id);
      assert.deepEqual((await h.call(owner.token, "GET", "/api/projects/groups")).body.groups, [
        { id: created.body.id, name: "Design", projectCount: 1, canManage: true },
      ]);
      await makeProject(owner.token, { name: "Private grouped", groupId: created.body.id });
      await makeProject(owner.token, { name: "Private only", groupId: (await h.call(owner.token, "POST", "/api/projects/groups", { name: "Private" })).body.id });

      assert.deepEqual((await h.call(other.token, "GET", "/api/projects/groups")).body.groups, [
        { id: created.body.id, name: "Design", projectCount: 1, canManage: false },
      ]);
      assert.equal((await h.call(other.token, "GET", `/api/projects/${project.id}`)).body.groupId, created.body.id);
      assert.deepEqual((await h.call(admin.token, "GET", "/api/projects/groups")).body.groups.find((group: { id: string }) => group.id === created.body.id), {
        id: created.body.id,
        name: "Design",
        projectCount: 2,
        canManage: false,
      });

      const invalidAssignment = await h.call(other.token, "POST", "/api/projects", { name: "Foreign group", groupId: created.body.id });
      assert.equal(invalidAssignment.status, 400);
      assert.equal((await h.call(owner.token, "POST", "/api/projects/groups", { name: "design" })).status, 409);

      const ungrouped = await h.call(owner.token, "PATCH", `/api/projects/${project.id}`, { groupId: null });
      assert.equal(ungrouped.body.groupId, null);
      assert.deepEqual((await h.call(owner.token, "GET", "/api/projects/groups")).body.groups[0].projectCount, 1);
    });

    it("rejects group names already used by another owner, case-insensitively", async () => {
      const name = `Shared ${new mongoose.Types.ObjectId()}`;
      const created = await h.call(owner.token, "POST", "/api/projects/groups", { name });
      assert.equal(created.status, 201);

      const duplicate = await h.call(other.token, "POST", "/api/projects/groups", { name: name.toLowerCase() });
      assert.equal(duplicate.status, 409);
      assert.match(duplicate.body.error, /already exists/i);

      const otherGroup = await h.call(other.token, "POST", "/api/projects/groups", { name: "Other group" });
      assert.equal(otherGroup.status, 201);
      const renamedDuplicate = await h.call(other.token, "PATCH", `/api/projects/groups/${otherGroup.body.id}`, { name: name.toLowerCase() });
      assert.equal(renamedDuplicate.status, 409);
      assert.match(renamedDuplicate.body.error, /already exists/i);
    });

    it("rejects malformed group names", async () => {
      assert.equal((await h.call(owner.token, "POST", "/api/projects/groups", { name: "" })).status, 400);
      assert.equal((await h.call(owner.token, "POST", "/api/projects/groups", { name: "x".repeat(51) })).status, 400);
    });

    it("renames groups and deletes them while leaving their projects ungrouped", async () => {
      const suffix = new mongoose.Types.ObjectId().toString();
      const created = await h.call(owner.token, "POST", "/api/projects/groups", { name: `Design ${suffix}` });
      const project = await makeProject(owner.token, { name: `Grouped ${new mongoose.Types.ObjectId()}`, groupId: created.body.id });

      const renamedName = `Product Design ${suffix}`;
      const renamed = await h.call(owner.token, "PATCH", `/api/projects/groups/${created.body.id}`, { name: renamedName });
      assert.equal(renamed.status, 200, JSON.stringify(renamed.body));
      assert.equal(renamed.body.name, renamedName);
      const groupsAfterRename = (await h.call(owner.token, "GET", "/api/projects/groups")).body.groups;
      assert.deepEqual(groupsAfterRename.find((group: { id: string }) => group.id === created.body.id), {
        id: created.body.id,
        name: renamedName,
        projectCount: 1,
      });

      const deleted = await h.call(owner.token, "DELETE", `/api/projects/groups/${created.body.id}`);
      assert.equal(deleted.status, 200);
      assert.deepEqual((await h.call(owner.token, "GET", `/api/projects/${project.id}`)).body.groupId, null);
      const groupsAfterDelete = (await h.call(owner.token, "GET", "/api/projects/groups")).body.groups;
      assert.equal(groupsAfterDelete.some((group: { id: string }) => group.id === created.body.id), false);
    });

    it("prevents other owners from renaming or deleting a group", async () => {
      const created = await h.call(owner.token, "POST", "/api/projects/groups", { name: "Private Group" });
      await h.call(owner.token, "POST", "/api/projects/groups", { name: "Reserved" });

      assert.equal((await h.call(other.token, "PATCH", `/api/projects/groups/${created.body.id}`, { name: "Changed" })).status, 404);
      assert.equal((await h.call(other.token, "DELETE", `/api/projects/groups/${created.body.id}`)).status, 404);
      const adminGroup = (await h.call(admin.token, "GET", "/api/projects/groups")).body.groups.find((group: { id: string }) => group.id === created.body.id);
      assert.equal(adminGroup.canManage, false);
      assert.equal((await h.call(admin.token, "PATCH", `/api/projects/groups/${created.body.id}`, { name: "Changed" })).status, 404);
      assert.equal((await h.call(admin.token, "DELETE", `/api/projects/groups/${created.body.id}`)).status, 404);
      assert.equal((await h.call(owner.token, "PATCH", `/api/projects/groups/${created.body.id}`, { name: "reserved" })).status, 409);
      assert.equal((await h.call(owner.token, "PATCH", `/api/projects/groups/${created.body.id}`, { name: "x".repeat(51) })).status, 400);
    });
  });

  describe("project detail", () => {
    it("reports counts for icons, folders and trash", async () => {
      const p = await makeProject(owner.token, { name: "Counted" });
      const f = await h.call(owner.token, "POST", `/api/projects/${p.id}/folders`, { name: "UI" });
      await addIcon(p.id, "one", { folderId: f.body.id });
      await addIcon(p.id, "two");
      await addIcon(p.id, "gone", { deletedAt: new Date() });
      const r = await h.call(owner.token, "GET", `/api/projects/${p.id}`);
      assert.equal(r.body.iconCount, 2);
      assert.equal(r.body.folderCount, 1);
      assert.equal(r.body.trashCount, 1);
    });
  });

  describe("delete", () => {
    it("removes the project with its folders, icons and versions", async () => {
      const p = await makeProject(owner.token, { name: "To delete" });
      const f = await h.call(owner.token, "POST", `/api/projects/${p.id}/folders`, { name: "F" });
      const icon = await addIcon(p.id, "i1", { folderId: f.body.id });
      await addIcon(p.id, "i2", { deletedAt: new Date() });
      await IconVersion.create({ iconId: icon._id, svg: SVG(), byteSize: 60 });
      const r = await h.call(owner.token, "DELETE", `/api/projects/${p.id}`);
      assert.equal(r.status, 200);
      assert.deepEqual(r.body, { deletedIcons: 2, deletedFolders: 1 });
      assert.equal(await Icon.countDocuments({ projectId: p.id }), 0);
      assert.equal(await Folder.countDocuments({ projectId: p.id }), 0);
      assert.equal(await IconVersion.countDocuments({ iconId: icon._id }), 0);
      assert.equal((await h.call(owner.token, "GET", `/api/projects/${p.id}`)).status, 404);
    });

    it("does not touch other projects", async () => {
      const keep = await makeProject(owner.token, { name: "Keep" });
      const drop = await makeProject(owner.token, { name: "Drop" });
      await addIcon(keep.id, "same-slug");
      await addIcon(drop.id, "same-slug");
      await h.call(owner.token, "DELETE", `/api/projects/${drop.id}`);
      assert.equal(await Icon.countDocuments({ projectId: keep.id }), 1);
    });
  });

  describe("duplicate", () => {
    it("copies a public project into a private one the copier owns, keeping the folder tree and active icons", async () => {
      const src = await makeProject(owner.token, { name: "Source", visibility: "organization", purpose: "font", prefix: "src" });
      const parent = await h.call(owner.token, "POST", `/api/projects/${src.id}/folders`, { name: "Parent" });
      const child = await h.call(owner.token, "POST", `/api/projects/${src.id}/folders`, { name: "Child", parentId: parent.body.id });
      // Make the child sort before its parent, to prove parents are still created first.
      await Folder.updateOne({ _id: child.body.id }, { orderIndex: 0 });
      await Folder.updateOne({ _id: parent.body.id }, { orderIndex: 5 });
      await addIcon(src.id, "in-child", { folderId: child.body.id, tags: ["x"], codepoint: "E001" });
      await addIcon(src.id, "at-root");
      await addIcon(src.id, "trashed", { deletedAt: new Date() });

      const r = await h.call(other.token, "POST", `/api/projects/${src.id}/duplicate`);
      assert.equal(r.status, 201, JSON.stringify(r.body));
      assert.equal(r.body.name, "Source (Copy)");
      assert.equal(r.body.visibility, "private");
      assert.equal(r.body.purpose, "font");
      assert.equal(r.body.owner.id, other.id);
      assert.equal(r.body.iconCount, 2, "the trashed icon is not copied");
      assert.equal(r.body.folderCount, 2);

      const folders = (await h.call(other.token, "GET", `/api/projects/${r.body.id}/folders`)).body.folders;
      const newParent = folders.find((f: any) => f.name === "Parent");
      const newChild = folders.find((f: any) => f.name === "Child");
      assert.equal(newChild.parentId, newParent.id, "the child is under the copied parent");
      assert.equal(newChild.iconCount, 1);
      const copied = await Icon.findOne({ projectId: r.body.id, slug: "in-child" });
      assert.equal(copied?.codepoint, "E001");
      assert.deepEqual([...(copied?.tags ?? [])], ["x"]);
      assert.equal(await Icon.countDocuments({ projectId: src.id, deletedAt: null }), 2, "the source is unchanged");
    });

    it("copies a project under the requested name and rejects invalid or already-used names", async () => {
      const source = await makeProject(owner.token, { name: "Named source", visibility: "organization" });
      await makeProject(other.token, { name: "Already saved" });

      const saved = await h.call(other.token, "POST", `/api/projects/${source.id}/duplicate`, { name: "  Named copy  " });
      assert.equal(saved.status, 201, JSON.stringify(saved.body));
      assert.equal(saved.body.name, "Named copy");
      assert.equal(saved.body.visibility, "private");

      const duplicate = await h.call(other.token, "POST", `/api/projects/${source.id}/duplicate`, { name: "Already saved" });
      assert.equal(duplicate.status, 409);

      const blank = await h.call(other.token, "POST", `/api/projects/${source.id}/duplicate`, { name: "  " });
      assert.equal(blank.status, 400);
    });

    it("refuses to copy a private project of someone else", async () => {
      const priv = await makeProject(owner.token, { name: "Hidden" });
      assert.equal((await h.call(other.token, "POST", `/api/projects/${priv.id}/duplicate`)).status, 404);
    });

    it("does not duplicate a legacy project with categories deeper than the limit", async () => {
      const source = await makeProject(owner.token, { name: "Legacy deep", visibility: "organization" });
      let parentId: mongoose.Types.ObjectId | null = null;
      for (let depth = 1; depth <= 4; depth += 1) {
        const folder = await Folder.create({ projectId: new mongoose.Types.ObjectId(source.id), parentId, name: `Level ${depth}`, orderIndex: 0 });
        parentId = folder._id;
      }

      const result = await h.call(other.token, "POST", `/api/projects/${source.id}/duplicate`);

      assert.equal(result.status, 400);
      assert.match(result.body.error, /3 levels/);
      assert.equal(await Project.countDocuments({ ownerId: new mongoose.Types.ObjectId(other.id), name: "Legacy deep (Copy)" }), 0);
    });
  });

  describe("folders", () => {
    let project: any;
    before(async () => {
      project = await makeProject(owner.token, { name: "Folder tests", visibility: "organization" });
    });
    const create = (token: string, body: unknown, id = () => project.id) => h.call(token, "POST", `/api/projects/${id()}/folders`, body);

    it("creates root folders and rejects subfolders", async () => {
      const a = await create(owner.token, { name: "A" });
      const b = await create(owner.token, { name: "B" });
      const a1 = await create(owner.token, { name: "A1", parentId: a.body.id });
      assert.equal(a.status, 201);
      assert.equal(a.body.parentId, null);
      assert.equal(b.body.orderIndex, a.body.orderIndex + 1);
      assert.equal(a1.status, 400);
      assert.match(a1.body.error, /cannot be nested|nest/i);
    });

    it("allows three category levels and rejects creation below them", async () => {
      const p = await makeProject(owner.token, { name: "Category depth" });
      const mk = (name: string, parentId: string | null = null) =>
        h.call(owner.token, "POST", `/api/projects/${p.id}/folders`, { name, parentId });
      const category = await mk("Category");
      const subcategory = await mk("Subcategory", category.body.id);
      const nestedSubcategory = await mk("Nested", subcategory.body.id);

      assert.equal(category.status, 201);
      assert.equal(subcategory.status, 201);
      assert.equal(nestedSubcategory.status, 201);

      const tooDeep = await mk("Too deep", nestedSubcategory.body.id);
      assert.equal(tooDeep.status, 400);
      assert.match(tooDeep.body.error, /3 levels/);
    });

    it("refuses duplicate sibling names, ignoring case, but allows them under different parents", async () => {
      const a = await create(owner.token, { name: "Dup" });
      assert.equal((await create(owner.token, { name: "dup" })).status, 409);
      const x = await create(owner.token, { name: "X" });
      assert.equal((await create(owner.token, { name: "Dup", parentId: x.body.id })).status, 201);
      assert.ok(a.body.id);
    });

    it("refuses a parent from another project or one that does not exist", async () => {
      const otherProject = await makeProject(owner.token, { name: "Elsewhere" });
      const foreign = await h.call(owner.token, "POST", `/api/projects/${otherProject.id}/folders`, { name: "Foreign" });
      const clash = await create(owner.token, { name: "Child", parentId: foreign.body.id });
      assert.equal(clash.status, 400);
      assert.match(clash.body.error, /does not exist in this project/);
      assert.equal((await create(owner.token, { name: "Child", parentId: String(new mongoose.Types.ObjectId()) })).status, 400);
      assert.equal((await create(owner.token, { name: "Child", parentId: "nope" })).status, 400);
    });

    it("lists folders with icon counts and the uncategorized count", async () => {
      const p = await makeProject(owner.token, { name: "Listing" });
      const f = await h.call(owner.token, "POST", `/api/projects/${p.id}/folders`, { name: "F" });
      await addIcon(p.id, "in-f", { folderId: f.body.id });
      await addIcon(p.id, "in-f-2", { folderId: f.body.id });
      await addIcon(p.id, "loose");
      await addIcon(p.id, "trashed", { folderId: f.body.id, deletedAt: new Date() });
      const r = await h.call(other.token, "GET", `/api/projects/${p.id}/folders`);
      assert.equal(r.status, 404, "private projects stay hidden");
      const mine = await h.call(owner.token, "GET", `/api/projects/${p.id}/folders`);
      assert.equal(mine.body.folders[0].iconCount, 2);
      assert.equal(mine.body.uncategorizedCount, 1);
    });

    it("renames, refusing a clash", async () => {
      const p = await makeProject(owner.token, { name: "Rename" });
      const a = await h.call(owner.token, "POST", `/api/projects/${p.id}/folders`, { name: "A" });
      await h.call(owner.token, "POST", `/api/projects/${p.id}/folders`, { name: "B" });
      assert.equal((await h.call(owner.token, "PATCH", `/api/folders/${a.body.id}`, { name: "b" })).status, 409);
      const ok = await h.call(owner.token, "PATCH", `/api/folders/${a.body.id}`, { name: "Renamed" });
      assert.equal(ok.body.name, "Renamed");
      assert.equal((await h.call(owner.token, "PATCH", `/api/folders/${a.body.id}`, { name: "" })).status, 400);
    });

    it("moves a folder, to the root with null, but never into itself or a descendant", async () => {
      const p = await makeProject(owner.token, { name: "Moves" });
      const mk = (name: string, parentId: string | null = null) => h.call(owner.token, "POST", `/api/projects/${p.id}/folders`, { name, parentId });
      const a = await mk("A");
      const b = await mk("B", a.body.id);
      const c = await mk("C", b.body.id);
      const move = (id: string, parentId: string | null) => h.call(owner.token, "POST", `/api/folders/${id}/move`, { parentId });
      assert.equal((await move(a.body.id, a.body.id)).status, 400, "into itself");
      assert.equal((await move(a.body.id, c.body.id)).status, 400, "into a grandchild");
      assert.equal((await move(a.body.id, b.body.id)).status, 400, "into a child");
      const ok = await move(c.body.id, a.body.id);
      assert.equal(ok.status, 200);
      assert.equal(ok.body.parentId, a.body.id);
      const root = await move(c.body.id, null);
      assert.equal(root.body.parentId, null);
      await mk("C"); // now a root folder named C exists...
      assert.equal((await move(b.body.id, null)).status, 200);
      const clash = await h.call(owner.token, "POST", `/api/projects/${p.id}/folders`, { name: "Z", parentId: a.body.id });
      await h.call(owner.token, "PATCH", `/api/folders/${clash.body.id}`, { name: "C" });
      assert.equal((await move(clash.body.id, null)).status, 409, "a sibling with the same name at the destination");
    });

    it("rejects moves that would place any descendant beyond the third level", async () => {
      const p = await makeProject(owner.token, { name: "Move depth" });
      const mk = (name: string, parentId: string | null = null) =>
        h.call(owner.token, "POST", `/api/projects/${p.id}/folders`, { name, parentId });
      const category = await mk("Category");
      const subcategory = await mk("Subcategory", category.body.id);
      const moving = await mk("Moving");
      const child = await mk("Child", moving.body.id);
      const move = await h.call(owner.token, "POST", `/api/folders/${moving.body.id}/move`, { parentId: subcategory.body.id });

      assert.equal(child.status, 201);
      assert.equal(move.status, 400);
      assert.match(move.body.error, /3 levels/);
    });

    it("refuses to move a folder under a parent from another project", async () => {
      const p1 = await makeProject(owner.token, { name: "P1" });
      const p2 = await makeProject(owner.token, { name: "P2" });
      const f1 = await h.call(owner.token, "POST", `/api/projects/${p1.id}/folders`, { name: "F1" });
      const f2 = await h.call(owner.token, "POST", `/api/projects/${p2.id}/folders`, { name: "F2" });
      const r = await h.call(owner.token, "POST", `/api/folders/${f1.body.id}/move`, { parentId: f2.body.id });
      assert.equal(r.status, 400);
      assert.match(r.body.error, /does not exist in this project/);
    });

    it("deleting a folder removes its subfolders and moves all their icons to the trash", async () => {
      const p = await makeProject(owner.token, { name: "Deleting" });
      const mk = (name: string, parentId: string | null = null) => h.call(owner.token, "POST", `/api/projects/${p.id}/folders`, { name, parentId });
      const a = await mk("A");
      const b = await mk("B", a.body.id);
      const keep = await mk("Keep");
      await addIcon(p.id, "in-a", { folderId: a.body.id });
      await addIcon(p.id, "in-b", { folderId: b.body.id });
      await addIcon(p.id, "trashed-in-b", { folderId: b.body.id, deletedAt: new Date() });
      await addIcon(p.id, "in-keep", { folderId: keep.body.id });
      const r = await h.call(owner.token, "DELETE", `/api/folders/${a.body.id}`);
      assert.deepEqual(r.body, { deletedFolders: 2, movedIcons: 3 });
      assert.equal(await Icon.countDocuments({ projectId: p.id }), 4, "no icon is deleted");
      assert.equal(await Icon.countDocuments({ projectId: p.id, deletedAt: null }), 1, "only the icon in the remaining folder stays active");
      assert.equal(await Icon.countDocuments({ projectId: p.id, deletedAt: { $ne: null } }), 3);
      assert.equal(await Icon.countDocuments({ projectId: p.id, folderId: null, deletedAt: { $ne: null } }), 3);
      const left = await h.call(owner.token, "GET", `/api/projects/${p.id}/folders`);
      assert.deepEqual(left.body.folders.map((f: any) => f.name), ["Keep"]);
    });

    it("lets only people who can edit the project change its folders", async () => {
      const f = await create(owner.token, { name: "Protected" });
      assert.equal((await h.call(other.token, "PATCH", `/api/folders/${f.body.id}`, { name: "x" })).status, 403);
      assert.equal((await h.call(other.token, "POST", `/api/folders/${f.body.id}/move`, { parentId: null })).status, 403);
      assert.equal((await h.call(other.token, "DELETE", `/api/folders/${f.body.id}`)).status, 403);
      assert.equal((await h.call(other.token, "GET", `/api/projects/${project.id}/folders`)).status, 200, "viewing a public project's folders is fine");
      assert.equal((await h.call(admin.token, "PATCH", `/api/folders/${f.body.id}`, { name: "By admin" })).status, 200);
      assert.equal((await h.call(owner.token, "GET", `/api/folders/${new mongoose.Types.ObjectId()}`)).status, 404);
    });

    it("reports a folder in a private project as missing to outsiders", async () => {
      const p = await makeProject(owner.token, { name: "Secret folders" });
      const f = await h.call(owner.token, "POST", `/api/projects/${p.id}/folders`, { name: "Hidden" });
      assert.equal((await h.call(other.token, "DELETE", `/api/folders/${f.body.id}`)).status, 404);
    });
  });
});
