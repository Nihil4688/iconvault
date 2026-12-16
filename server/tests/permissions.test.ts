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

const actors: Record<string, Actor> = {
  guest: null,
  owner: { id: OWNER_ID, isAdmin: false },
  other: { id: OTHER_ID, isAdmin: false },
  admin: { id: ADMIN_ID, isAdmin: true },
};

const projects: Record<string, ProjectAccessInfo> = {
  public: { ownerId: OWNER_ID, visibility: "public" },
  private: { ownerId: OWNER_ID, visibility: "private" },
  draft: { ownerId: OWNER_ID, visibility: "public", isArchived: true },
};

// Expected rights: [view, copyFrom, edit, manage]
const matrix: Array<[string, string, [boolean, boolean, boolean, boolean]]> = [
  ["guest", "public", [false, false, false, false]],
  ["guest", "private", [false, false, false, false]],
  ["owner", "public", [true, true, true, true]],
  ["owner", "private", [true, true, true, true]],
  ["other", "public", [true, true, false, false]],
  ["other", "private", [false, false, false, false]],
  ["admin", "public", [true, true, true, true]],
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
    assert.deepEqual(describeAccess(actors.other, projects.public), {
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
    assert.equal(describeAccess(null, projects.public).canView, false);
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
    ["an editor edits and shares, but never manages", other, sharedAs("editor", { visibility: "public" }), [true, true, true, false]],
    ["a private project is view only, even for someone saved as editor", other, sharedAs("editor"), [true, false, false, false]],
    ["an editor cannot share when the owner turned it off", other, sharedAs("editor", { visibility: "public", allowEditorSharing: false }), [true, true, false, false]],
    ["a draft is closed to people it is shared with", other, sharedAs("editor", { isArchived: true }), [false, false, false, false]],
    ["a share with someone else gives nothing", other, { ...base, shares: [{ userId: ADMIN_ID, role: "editor" }] }, [false, false, false, false]],
    ["organization access lets a colleague view", colleague, org(), [true, false, false, false]],
    ["organization access can let a colleague edit", colleague, org({ organizationRole: "editor" }), [true, true, true, false]],
    ["organization access excludes other organizations", outsider, org({ organizationRole: "editor" }), [false, false, false, false]],
    ["organization access excludes people without one", other, org(), [false, false, false, false]],
    ["a missing organization on both sides is not a match", other, org({ organizationId: null }), [false, false, false, false]],
    ["an organization draft is closed", colleague, org({ isArchived: true }), [false, false, false, false]],
    ["a leftover organization on a private project gives nothing", colleague, { ...base, organizationId: ORG, organizationRole: "editor" }, [false, false, false, false]],
    ["the higher role wins: editor by name, organization viewer", colleague, { ...org(), shares: [{ userId: OTHER_ID, role: "editor" }] }, [true, true, true, false]],
    ["the higher role wins: viewer by name, organization editor", colleague, { ...org({ organizationRole: "editor" }), shares: [{ userId: OTHER_ID, role: "viewer" }] }, [true, true, true, false]],
    ["the owner shares even when editors may not", actors.owner, sharedAs("editor", { allowEditorSharing: false }), [true, true, true, true]],
  ];
  for (const [title, actor, project, expected] of cases) it(title, () => assert.deepEqual(rights(actor, project), expected));
});
