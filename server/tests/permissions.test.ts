// Unit tests for the project permission rules: every kind of actor against every kind of project.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  canCopyFrom,
  canEdit,
  canManage,
  canShare,
  canView,
  describeAccess,
  type Actor,
  type ProjectAccessInfo,
} from "../src/lib/permissions.js";

const OWNER_ID = "64b7f0c2a1b2c3d4e5f60001";
const OTHER_ID = "64b7f0c2a1b2c3d4e5f60002";
const ADMIN_ID = "64b7f0c2a1b2c3d4e5f60003";

const COMMUNITY_ORG = "64b7f0c2a1b2c3d4e5f600cc";

const actors: Record<string, Actor> = {
  guest: null,
  owner: { id: OWNER_ID, isAdmin: false, organizationId: COMMUNITY_ORG },
  other: { id: OTHER_ID, isAdmin: false, organizationId: COMMUNITY_ORG },
  admin: { id: ADMIN_ID, isAdmin: true },
};

// "community" is a Sync Community library of the organization the owner and the other person belong to.
const projects: Record<string, ProjectAccessInfo> = {
  community: { ownerId: OWNER_ID, visibility: "organization", organizationId: COMMUNITY_ORG },
  private: { ownerId: OWNER_ID, visibility: "private" },
  draft: { ownerId: OWNER_ID, visibility: "organization", organizationId: COMMUNITY_ORG, isArchived: true },
};

// Expected rights: [view, copyFrom, edit, manage]
const matrix: Array<[string, string, [boolean, boolean, boolean, boolean]]> = [
  ["guest", "community", [false, false, false, false]],
  ["guest", "private", [false, false, false, false]],
  ["owner", "community", [true, true, true, true]],
  ["owner", "private", [true, true, true, true]],
  ["other", "community", [true, true, false, false]],
  ["other", "private", [false, false, false, false]],
  ["admin", "community", [true, true, true, true]],
  ["admin", "private", [true, true, true, true]],
  ["owner", "draft", [true, true, true, true]],
  ["other", "draft", [false, false, false, false]],
  ["admin", "draft", [true, true, true, true]],
];

describe("project permissions", () => {
  for (const [who, kind, [view, copy, edit, manage]] of matrix) {
    it(`${who} on a ${kind} project`, () => {
      const actor = actors[who];
      const project = projects[kind] as ProjectAccessInfo;
      assert.equal(canView(actor, project), view, "view");
      assert.equal(canCopyFrom(actor, project), copy, "copy from");
      assert.equal(canEdit(actor, project), edit, "edit");
      assert.equal(canManage(actor, project), manage, "manage");
    });
  }

  it("denies everything when the project does not exist", () => {
    for (const actor of Object.values(actors)) {
      assert.equal(canView(actor, null), false);
      assert.equal(canEdit(actor, undefined), false);
      assert.equal(canManage(actor, null), false);
    }
  });

  it("matches the owner by id even when the id is an object", () => {
    const objectLike = { toString: () => OWNER_ID };
    assert.equal(canEdit(actors.owner, { ownerId: objectLike, visibility: "private" }), true);
    assert.equal(canEdit(actors.other, { ownerId: objectLike, visibility: "private" }), false);
  });

  it("never treats a missing owner as a match", () => {
    assert.equal(canEdit(actors.other, { ownerId: null, visibility: "private" }), false);
    assert.equal(canEdit({ id: "null", isAdmin: false }, { ownerId: null, visibility: "private" }), false);
  });

  it("describeAccess gives the flags the interface needs", () => {
    assert.deepEqual(describeAccess(actors.other, projects.community), {
      canView: true,
      canCopyFrom: true,
      canEdit: false,
      canAddIcons: false,
      canShare: false,
      canManage: false,
    });
    assert.deepEqual(describeAccess(actors.owner, projects.private), {
      canView: true,
      canCopyFrom: true,
      canEdit: true,
      canAddIcons: true,
      canShare: true,
      canManage: true,
    });
    assert.equal(describeAccess(null, projects.community).canView, false);
  });
});

describe("shared projects", () => {
  const ORG = "64b7f0c2a1b2c3d4e5f600aa";
  const OTHER_ORG = "64b7f0c2a1b2c3d4e5f600bb";
  const other = actors.other;
  const colleague: Actor = { id: OTHER_ID, isAdmin: false, organizationId: ORG };
  const outsider: Actor = { id: OTHER_ID, isAdmin: false, organizationId: OTHER_ORG };
  const base: ProjectAccessInfo = { ownerId: OWNER_ID, visibility: "private" };
  const sharedAs = (role: "viewer" | "editor", over: Partial<ProjectAccessInfo> = {}): ProjectAccessInfo => ({ ...base, shares: [{ userId: OTHER_ID, role }], ...over });
  const org = (over: Partial<ProjectAccessInfo> = {}): ProjectAccessInfo => ({ ...base, visibility: "organization", organizationId: ORG, ...over });
  const rights = (actor: Actor, project: ProjectAccessInfo) => [canView(actor, project), canEdit(actor, project), canShare(actor, project), canManage(actor, project)];

  const cases: [string, Actor, ProjectAccessInfo, [boolean, boolean, boolean, boolean]][] = [
    ["a viewer only views", other, sharedAs("viewer"), [true, false, false, false]],
    ["an editor edits and shares, but never manages", other, sharedAs("editor", { visibility: "organization", organizationId: ORG }), [true, true, true, false]],
    ["people invited to a private project can be editors", other, sharedAs("editor"), [true, true, true, false]],
    ["a draft is closed to people it is shared with", other, sharedAs("editor", { isArchived: true }), [false, false, false, false]],
    ["a share with someone else gives nothing", other, { ...base, shares: [{ userId: ADMIN_ID, role: "editor" }] }, [false, false, false, false]],
    ["organization access lets a colleague view", colleague, org(), [true, false, false, false]],
    ["Sync Community is view only, even with an organization role saved as editor", colleague, org({ organizationRole: "editor" }), [true, false, false, false]],
    ["organization access excludes other organizations", outsider, org({ organizationRole: "editor" }), [false, false, false, false]],
    ["organization access excludes people without one", other, org(), [false, false, false, false]],
    ["a missing organization on both sides is not a match", other, org({ organizationId: null }), [false, false, false, false]],
    ["an organization draft is closed", colleague, org({ isArchived: true }), [false, false, false, false]],
    ["a leftover organization on a private project gives nothing", colleague, { ...base, organizationId: ORG, organizationRole: "editor" }, [false, false, false, false]],
    ["the higher role wins: editor by name, organization viewer", colleague, { ...org(), shares: [{ userId: OTHER_ID, role: "editor" }] }, [true, true, true, false]],
    ["an old organization editor role does not lift a viewer added by name", colleague, { ...org({ organizationRole: "editor" }), shares: [{ userId: OTHER_ID, role: "viewer" }] }, [true, false, false, false]],
    ["the owner shares", actors.owner, sharedAs("editor"), [true, true, true, true]],
  ];
  for (const [title, actor, project, expected] of cases) it(title, () => assert.deepEqual(rights(actor, project), expected));
});
