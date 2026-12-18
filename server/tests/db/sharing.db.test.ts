// HTTP tests for sharing against a throwaway database: people, roles, organization access, editor sharing, and that every list agrees with the permission rule.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { canView } from "../../src/lib/permissions.js";
import { visibleProjectsFilter } from "../../src/lib/projectVisibility.js";
import ActivityLog from "../../src/models/ActivityLog.js";
import Organization from "../../src/models/Organization.js";
import Project from "../../src/models/Project.js";
import User from "../../src/models/User.js";
import { organizationIdFor } from "../../src/services/organizationService.js";
import { SVG, hasDatabase, startHarness, type TestUser } from "./harness.js";

describe("sharing (HTTP, throwaway database)", { skip: hasDatabase ? false : "MONGODB_URI is not set" }, () => {
  let h: Awaited<ReturnType<typeof startHarness>>;
  let orgId: string;
  let otherOrgId: string;
  let owner: TestUser, ann: TestUser, ben: TestUser, rival: TestUser, guest: TestUser, admin: TestUser;
  let count = 0;

  before(async () => {
    h = await startHarness();
    orgId = String((await Organization.create({ provider: "microsoft", externalId: "tenant-a", name: "example.com" }))._id);
    otherOrgId = String((await Organization.create({ provider: "microsoft", externalId: "tenant-b", name: "rival.com" }))._id);
    owner = await h.makeUser("owner", { organizationId: orgId });
    ann = await h.makeUser("ann", { organizationId: orgId });
    ben = await h.makeUser("ben", { organizationId: orgId });
    rival = await h.makeUser("rival", { organizationId: otherOrgId });
    guest = await h.makeUser("guest", { organizationId: null });
    admin = await h.makeUser("admin", { admin: true });
  });
  after(() => h?.stop());

  const make = async (by: TestUser = owner, body: Record<string, unknown> = {}): Promise<string> => {
    const r = await h.call(by.token, "POST", "/api/projects", { name: `Project ${(count += 1)}`, ...body });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return r.body.id;
  };
  const share = (by: TestUser, id: string, who: TestUser, role = "viewer") => h.call(by.token, "POST", `/api/projects/${id}/sharing/people`, { people: [{ email: who.email }], role });
  const access = (by: TestUser, id: string, body: Record<string, unknown>) => h.call(by.token, "PATCH", `/api/projects/${id}/sharing`, body);
  const open = async (who: TestUser, id: string) => (await h.call(who.token, "GET", `/api/projects/${id}`)).status;
  const addIcon = (who: TestUser, id: string, name: string) => h.call(who.token, "POST", `/api/projects/${id}/icons/paste`, { name, rawSvg: SVG() });

  it("opens a private project to a viewer, read only, and closes it again", async () => {
    const id = await make();
    assert.equal(await open(ann, id), 404);
    const added = await share(owner, id, ann);
    assert.equal(added.status, 201, JSON.stringify(added.body));
    assert.deepEqual(added.body.people.map((p: any) => [p.displayName, p.role, p.addedBy]), [["ann", "viewer", "owner"]]);
    assert.equal(await open(ann, id), 200);
    assert.equal((await addIcon(ann, id, "nope")).status, 403);
    assert.equal((await h.call(ann.token, "PATCH", `/api/projects/${id}`, { name: "Mine now" })).status, 403);
    await share(owner, id, ben);
    const seen = (await h.call(ann.token, "GET", `/api/projects/${id}/sharing`)).body;
    assert.deepEqual([seen.owner.displayName, seen.owner.email, seen.people.map((p: any) => p.id)], ["owner", "", [ann.id]], "a viewer sees the owner's name and themselves only");
    assert.equal(JSON.stringify(seen).includes(ben.id), false);
    await h.call(owner.token, "DELETE", `/api/projects/${id}/sharing/people/${ben.id}`);
    assert.equal(await open(ben, id), 404);
    assert.equal((await h.call(owner.token, "DELETE", `/api/projects/${id}/sharing/people/${ann.id}`)).status, 200);
    assert.equal(await open(ann, id), 404);
  });

  it("lets people invited to a private project view or edit it, as chosen", async () => {
    const id = await make();
    assert.equal(await open(ann, id), 404);
    assert.equal((await share(owner, id, ann, "editor")).status, 201);
    assert.ok((await addIcon(ann, id, "star")).status < 300);
    const role = (value: string) => h.call(owner.token, "PATCH", `/api/projects/${id}/sharing/people/${ann.id}`, { role: value });
    assert.equal((await role("viewer")).status, 200);
    assert.equal(await open(ann, id), 200);
    assert.equal((await addIcon(ann, id, "moon")).status, 403);
    assert.equal((await share(ann, id, ben)).status, 403);
    assert.equal((await role("editor")).status, 200);
    assert.equal((await share(ann, id, ben)).status, 201);
  });

  it("lets an editor change content and add people, but not manage", async () => {
    const id = await make(owner, { visibility: "organization" });
    await share(owner, id, ann, "editor");
    assert.ok((await addIcon(ann, id, "heart")).status < 300);
    const added = await share(ann, id, ben, "editor");
    assert.equal(added.status, 201);
    assert.equal(added.body.people.find((p: any) => p.id === ben.id).addedBy, "ann");
    assert.equal((await h.call(ann.token, "DELETE", `/api/projects/${id}/sharing/people/${ben.id}`)).status, 403);
    assert.equal((await h.call(ann.token, "PATCH", `/api/projects/${id}/sharing/people/${ben.id}`, { role: "viewer" })).status, 403);
    assert.equal((await access(ann, id, { visibility: "private" })).status, 403);
    assert.equal((await h.call(ann.token, "DELETE", `/api/projects/${id}`)).status, 403);
    // The setting that let owners stop editors sharing is gone.
    assert.equal((await access(owner, id, { allowEditorSharing: false })).status, 400);
  });

  it("does not change the role of someone who already has access", async () => {
    const id = await make(owner, { visibility: "organization" });
    await share(owner, id, ben, "editor");
    await share(owner, id, ann, "editor");
    assert.equal((await share(ann, id, ben, "viewer")).status, 409);
    const people = (await h.call(owner.token, "GET", `/api/projects/${id}/sharing`)).body.people;
    assert.equal(people.find((p: any) => p.id === ben.id).role, "editor");
    assert.equal((await h.call(owner.token, "PATCH", `/api/projects/${id}/sharing/people/${ben.id}`, { role: "viewer" })).status, 200);
    assert.equal((await addIcon(ben, id, "x")).status, 403);
  });

  it("adds someone once when two requests arrive together", async () => {
    const id = await make();
    await Promise.all([share(owner, id, ann), share(owner, id, ann), share(owner, id, ann)]);
    assert.equal((await Project.findById(id))?.shares.length, 1);
  });

  it("refuses unknown emails, the owner, and ids outside the organization", async () => {
    const id = await make();
    const post = (person: Record<string, unknown>) => h.call(owner.token, "POST", `/api/projects/${id}/sharing/people`, { people: [person] });
    assert.equal((await post({ email: "nobody@example.test" })).status, 404);
    assert.equal((await post({ email: "ann" })).status, 400);
    assert.equal((await post({ email: owner.email })).status, 400);
    assert.equal((await post({ userId: rival.id })).status, 404);
    assert.equal((await post({ userId: ann.id })).status, 201);
    assert.equal((await post({ email: rival.email })).status, 201, "outsiders are added by email");
  });

  it("opens Sync Community projects to colleagues only, view only, and no longer accepts public", async () => {
    const id = await make();
    const set = await access(owner, id, { visibility: "organization" });
    assert.equal(set.status, 200, JSON.stringify(set.body));
    assert.equal(set.body.organization.name, "example.com");
    assert.deepEqual([await open(ann, id), await open(rival, id), await open(guest, id)], [200, 404, 404]);
    assert.equal((await addIcon(ann, id, "a")).status, 403);
    assert.equal((await access(owner, id, { organizationRole: "editor" })).status, 400);
    assert.equal((await access(owner, id, { visibility: "public" })).status, 400);
    assert.equal((await h.call(owner.token, "POST", "/api/projects", { name: "Never public", visibility: "public" })).status, 400);
    // Invited by name as an editor, a colleague can still edit a Sync Community library.
    await share(owner, id, ann, "editor");
    assert.ok((await addIcon(ann, id, "a")).status < 300);
    await access(owner, id, { visibility: "private" });
    await h.call(owner.token, "DELETE", `/api/projects/${id}/sharing/people/${ann.id}`);
    assert.equal(await open(ann, id), 404);
    const guestProject = await make(guest);
    assert.equal((await access(guest, guestProject, { visibility: "organization" })).status, 400);
  });

  it("lists only colleagues as members", async () => {
    const names = async (who: TestUser, search = "") => (await h.call(who.token, "GET", `/api/members?search=${encodeURIComponent(search)}`)).body.members.map((m: any) => m.displayName);
    assert.deepEqual(await names(ann), ["ben", "owner"]);
    assert.deepEqual((await h.call(ann.token, "GET", "/api/members?search=BE")).body.members.map((m: any) => m.displayName), ["ben"]);
    assert.deepEqual((await h.call(guest.token, "GET", "/api/members")).body, { organization: null, members: [], match: null });
    const token = (await h.call(owner.token, "POST", "/api/tokens", { name: "t", scope: "read" })).body.token;
    assert.equal((await h.call(token, "GET", "/api/members")).status, 403);
  });

  it("suggests contacts and exact emails, and lets contacts be picked by id", async () => {
    const [host, friend, stranger] = [await h.makeUser("host"), await h.makeUser("friend"), await h.makeUser("stranger")];
    const members = async (search = "") => (await h.call(host.token, "GET", `/api/members?search=${encodeURIComponent(search)}`)).body;
    assert.deepEqual(await members("stranger"), { organization: null, members: [], match: null }, "a name alone reveals nobody");
    assert.equal((await members(stranger.email)).match.displayName, "stranger");
    const first = await make(host);
    await share(host, first, friend);
    assert.deepEqual((await members("fri")).members.map((m: any) => m.displayName), ["friend"]);
    assert.equal((await h.call(friend.token, "GET", "/api/members")).body.members.length, 0, "a viewer does not get the owner as a contact");
    const second = await make(host);
    const add = (userId: string) => h.call(host.token, "POST", `/api/projects/${second}/sharing/people`, { people: [{ userId }] });
    assert.equal((await add(friend.id)).status, 201);
    assert.equal((await add(stranger.id)).status, 404);
  });

  it("knows Microsoft colleagues of a single-tenant app before they sign in again", async () => {
    const saved = process.env.MS_TENANT_ID;
    process.env.MS_TENANT_ID = "11111111-2222-4333-8444-555555555555";
    try {
      const people = await Promise.all(["mia", "max", "odd"].map((name) => h.makeUser(name)));
      const [mia, max, odd] = people as [TestUser, TestUser, TestUser];
      await User.updateMany({ _id: { $in: people.map((p) => p.id) } }, { $set: { provider: "microsoft" } });
      await User.updateOne({ _id: odd.id }, { $set: { email: "odd@elsewhere.test" } });
      const mine = (await h.call(mia.token, "GET", "/api/members")).body;
      assert.equal(mine.organization.name, "example.test");
      assert.deepEqual(mine.members.map((m: any) => m.displayName), ["max"], "a different address domain is not assumed to be a colleague");
      const id = await make(mia);
      assert.equal((await access(mia, id, { visibility: "organization" })).status, 200);
      assert.equal(await open(max, id), 200, "the colleague's organization is saved on their next request");
    } finally {
      if (saved === undefined) delete process.env.MS_TENANT_ID;
      else process.env.MS_TENANT_ID = saved;
    }
  });

  it("saves only a small real image as the profile picture", async () => {
    const put = (picture: string) => h.call(ann.token, "PUT", "/api/auth/me/picture", { picture });
    const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    assert.equal((await put(png)).body.user.picture, png);
    for (const bad of ["https://example.test/track.png", "data:image/svg+xml;base64,PHN2Zz4=", "data:image/png;base64,PHN2Zz4=", `${png.slice(0, -2)}${"A".repeat(50_000)}`]) assert.equal((await put(bad)).status, 400, bad.slice(0, 40));
    const list = (await h.call(ben.token, "GET", "/api/members?search=ann")).body.members;
    assert.equal(list[0].picture, png);
  });

  it("keeps drafts closed, and reopens them when active again", async () => {
    const id = await make();
    await share(owner, id, ann);
    // Only a Community library can be a draft.
    await h.makeCommunity(id);
    await h.call(owner.token, "PATCH", `/api/projects/${id}`, { isArchived: true });
    assert.equal(await open(ann, id), 404);
    await h.call(owner.token, "PATCH", `/api/projects/${id}`, { isArchived: false });
    assert.equal(await open(ann, id), 200);
  });

  it("every list and search agrees with the permission rule", async () => {
    const group = (await h.call(owner.token, "POST", "/api/projects/groups", { name: "Secret group" })).body.id;
    const ids: string[] = [];
    for (const visibility of ["private", "organization"] as const) {
      for (const role of [null, "viewer", "editor"] as const) {
        for (const draft of [false, true]) {
          const id = await make(owner, { groupId: group });
          await addIcon(owner, id, "zebraicon");
          if (role) assert.equal((await share(owner, id, rival, role)).status, 201);
          await access(owner, id, { visibility });
          // A private library is never a draft.
          if (draft && visibility !== "private") assert.equal((await h.call(owner.token, "PATCH", `/api/projects/${id}`, { isArchived: true })).status, 200);
          ids.push(id);
        }
      }
    }
    const all = await Project.find({});
    for (const who of [owner, ann, rival, guest]) {
      const actor = { id: who.id, isAdmin: false, organizationId: who === rival ? otherOrgId : who === guest ? null : orgId };
      const allowed = all.filter((p) => canView(actor, p)).map((p) => String(p._id)).sort();
      const found = (await Project.find(visibleProjectsFilter(actor)).select({ _id: 1 }).lean()).map((p) => String(p._id)).sort();
      assert.deepEqual(found, allowed, `filter for ${who.email}`);
      const listed = (await h.call(who.token, "GET", "/api/projects?status=all&limit=100")).body.projects.map((p: any) => p.id).sort();
      assert.deepEqual(listed, allowed, `list for ${who.email}`);
      const active = ids.filter((id) => allowed.includes(id) && !all.find((p) => String(p._id) === id)?.isArchived).sort();
      const search = (await h.call(who.token, "GET", "/api/icons/search?q=zebraicon&limit=100")).body.icons.map((i: any) => i.project.id).sort();
      assert.deepEqual(search, active, `search for ${who.email}`);
      const groups = (await h.call(who.token, "GET", "/api/projects/groups")).body.groups;
      assert.equal(groups.find((g: any) => g.id === group)?.projectCount ?? 0, ids.filter((id) => allowed.includes(id)).length, `group count for ${who.email}`);
    }
    const shared = (await h.call(rival.token, "GET", "/api/projects?scope=shared&limit=100")).body.projects;
    assert.ok(shared.length > 0 && shared.every((p: any) => p.sharedWithMe));
  });

  it("cleans up on transfer, account deletion and copy", async () => {
    const id = await make();
    await share(owner, id, ann);
    await share(owner, id, rival);
    await access(owner, id, { visibility: "organization" });
    const copy = await h.call(ann.token, "POST", `/api/projects/${id}/duplicate`);
    assert.deepEqual([copy.body.visibility, (await Project.findById(copy.body.id))?.shares.length], ["private", 0]);
    assert.equal((await h.call(admin.token, "POST", `/api/admin/projects/${id}/transfer`, { userId: rival.id })).status, 200);
    let project = await Project.findById(id);
    assert.equal(project?.visibility, "private", "the new owner is in another organization");
    assert.deepEqual(project?.shares.map((s) => String(s.userId)), [ann.id], "the new owner is not also in the list");
    const leaver = await h.makeUser("leaver");
    await h.call(rival.token, "POST", `/api/projects/${id}/sharing/people`, { people: [{ email: leaver.email }] });
    assert.equal((await h.call(admin.token, "DELETE", `/api/admin/users/${leaver.id}`, {})).status, 200);
    project = await Project.findById(id);
    assert.deepEqual(project?.shares.map((s) => String(s.userId)), [ann.id]);
  });

  it("logs sharing without names or emails", async () => {
    const id = await make();
    await share(owner, id, ann);
    const entry = await ActivityLog.findOne({ projectId: id, actionDone: "share" }).lean();
    assert.match(entry?.actionSummary ?? "", /with 1 person$/);
    assert.equal(JSON.stringify(entry).includes(ann.email), false);
  });

  it("creates one organization for simultaneous first sign-ins", async () => {
    const identity = { provider: "google" as const, externalId: "new.example", name: "new.example" };
    const ids = await Promise.all([1, 2, 3].map(() => organizationIdFor(identity)));
    assert.equal(new Set(ids.map(String)).size, 1);
  });
});
