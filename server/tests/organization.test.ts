// Unit tests for reading the organization out of a verified sign-in.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { googleOrganization, microsoftOrganization } from "../src/services/organizationService.js";

describe("organization from a sign-in", () => {
  it("uses the Microsoft tenant, named after the email domain or the setting", () => {
    assert.deepEqual(microsoftOrganization({ tid: "AAAA-1", email: "ann@Example.com" }, ""), { provider: "microsoft", externalId: "aaaa-1", name: "example.com" });
    assert.equal(microsoftOrganization({ tid: "aaaa-1", email: "ann@example.com" }, "Example Inc")?.name, "Example Inc");
  });
  it("treats personal Microsoft accounts as having no organization", () => {
    assert.equal(microsoftOrganization({ tid: "9188040d-6c67-4c5b-b112-36a304b66dad", email: "ann@outlook.com" }), null);
  });
  it("uses the Google Workspace domain, never the email address", () => {
    assert.deepEqual(googleOrganization({ hd: "Example.com" }), { provider: "google", externalId: "example.com", name: "example.com" });
    assert.equal(googleOrganization({}), null);
  });
});
