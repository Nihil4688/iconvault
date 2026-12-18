// Community categories: admins manage them, everyone lists them, and a Sync Community library must be in one.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { hasDatabase, startHarness, type TestUser } from "./harness.js";

describe("Community categories (HTTP, throwaway database)", { skip: hasDatabase ? false : "MONGODB_URI is not set" }, () => {
  let h: Awaited<ReturnType<typeof startHarness>>;
  let owner: TestUser;
  let admin: TestUser;

  before(async () => {
    h = await startHarness();
    owner = await h.makeUser("owner");
    admin = await h.makeUser("admin", { admin: true });
  });
  after(() => h?.stop());

  const names = async (token: string) => ((await h.call(token, "GET", "/api/community-categories")).body.categories as { name: string }[]).map((category) => category.name);

  it("lets only admins add, rename and arrange categories, and everyone list them", async () => {
    assert.equal((await h.call(null, "GET", "/api/community-categories")).status, 401);
    assert.equal((await h.call(owner.token, "POST", "/api/community-categories", { name: "Product icons" })).status, 403);

    const product = await h.call(admin.token, "POST", "/api/community-categories", { name: "  Product icons " });
    assert.equal(product.status, 201, JSON.stringify(product.body));
    assert.equal(product.body.name, "Product icons");
    const brand = (await h.call(admin.token, "POST", "/api/community-categories", { name: "Brand & logos" })).body;
    assert.equal((await h.call(admin.token, "POST", "/api/community-categories", { name: "product ICONS" })).status, 409);
    assert.equal((await h.call(admin.token, "POST", "/api/community-categories", { name: "" })).status, 400);
    // New ones go last; the harness's own category comes first.
    assert.deepEqual(await names(owner.token), ["Harness", "Product icons", "Brand & logos"]);

    assert.equal((await h.call(owner.token, "PATCH", `/api/community-categories/${brand.id}`, { name: "Brands" })).status, 403);
    assert.equal((await h.call(admin.token, "PATCH", `/api/community-categories/${brand.id}`, { name: "Brands" })).body.name, "Brands");

    const ids = [brand.id, product.body.id, h.defaultCategoryId];
    assert.equal((await h.call(owner.token, "PUT", "/api/community-categories/order", { categoryIds: ids })).status, 403);
    assert.equal((await h.call(admin.token, "PUT", "/api/community-categories/order", { categoryIds: ids.slice(0, 2) })).status, 400);
    assert.equal((await h.call(admin.token, "PUT", "/api/community-categories/order", { categoryIds: ids })).status, 200);
    assert.deepEqual(await names(owner.token), ["Brands", "Product icons", "Harness"]);
  });

  it("needs a category to share a library with Sync Community, and keeps it when the library goes private", async () => {
    const category = (await h.call(admin.token, "POST", "/api/community-categories", { name: "Illustrations" })).body.id as string;
    // `send` skips the harness's default category.
    const refused = await h.send(owner.token, "POST", "/api/projects", { name: "No category", visibility: "organization" });
    assert.equal(refused.status, 400);
    assert.match(refused.body.error?.message ?? JSON.stringify(refused.body), /Pick a Community category/);
    assert.equal((await h.send(owner.token, "POST", "/api/projects", { name: "Bad category", visibility: "organization", categoryId: "0123456789abcdef01234567" })).status, 400);

    const library = (await h.send(owner.token, "POST", "/api/projects", { name: "Filed later" })).body;
    assert.equal((await h.send(owner.token, "PATCH", `/api/projects/${library.id}`, { visibility: "organization" })).status, 400);
    const shared = await h.send(owner.token, "PATCH", `/api/projects/${library.id}`, { visibility: "organization", categoryId: category });
    assert.equal(shared.status, 200, JSON.stringify(shared.body));
    assert.equal(shared.body.categoryId, category);
    // A Sync Community library cannot be taken out of its category.
    assert.equal((await h.send(owner.token, "PATCH", `/api/projects/${library.id}`, { categoryId: null })).status, 400);
    assert.equal((await h.call(owner.token, "GET", `/api/projects/${library.id}/sharing`)).body.categoryId, category);

    const back = await h.send(owner.token, "PATCH", `/api/projects/${library.id}`, { visibility: "private" });
    assert.equal(back.body.categoryId, category);
    // Shared again from the Share box (no category in that request), it uses the one it kept.
    assert.equal((await h.send(owner.token, "PATCH", `/api/projects/${library.id}/sharing`, { visibility: "organization", organizationRole: "viewer" })).status, 200);

    const listed = ((await h.call(owner.token, "GET", "/api/community-categories")).body.categories as { id: string; projectCount: number }[]).find((item) => item.id === category);
    assert.equal(listed?.projectCount, 1);
  });

  it("moves a category's libraries to another one before deleting it", async () => {
    const from = (await h.call(admin.token, "POST", "/api/community-categories", { name: "Old shelf" })).body.id as string;
    const to = (await h.call(admin.token, "POST", "/api/community-categories", { name: "New shelf" })).body.id as string;
    const empty = (await h.call(admin.token, "POST", "/api/community-categories", { name: "Empty shelf" })).body.id as string;
    const library = (await h.send(owner.token, "POST", "/api/projects", { name: "On the old shelf", visibility: "organization", categoryId: from })).body;

    assert.equal((await h.call(owner.token, "DELETE", `/api/community-categories/${empty}`)).status, 403);
    assert.equal((await h.call(admin.token, "DELETE", `/api/community-categories/${empty}`)).status, 200);
    const refused = await h.call(admin.token, "DELETE", `/api/community-categories/${from}`);
    assert.equal(refused.status, 400);
    assert.equal((await h.call(admin.token, "DELETE", `/api/community-categories/${from}`, { moveTo: from })).status, 400);

    const deleted = await h.call(admin.token, "DELETE", `/api/community-categories/${from}`, { moveTo: to });
    assert.equal(deleted.status, 200, JSON.stringify(deleted.body));
    assert.equal(deleted.body.moved, 1);
    assert.equal((await h.call(owner.token, "GET", `/api/projects/${library.id}`)).body.categoryId, to);
    assert.ok(!(await names(owner.token)).includes("Old shelf"));
  });
});
