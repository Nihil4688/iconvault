import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { duplicateDisplayName, normalizeLegacyDuplicateName } from "../src/lib/slug.js";

describe("duplicate display names", () => {
  it("uses a hyphen between the base name and duplicate number", () => {
    assert.equal(duplicateDisplayName("honey", 1), "honey-1");
    assert.equal(duplicateDisplayName("solid-star", 12), "solid-star-12");
  });

  it("keeps names within the 100-character limit", () => {
    assert.equal(duplicateDisplayName("x".repeat(100), 10).length, 100);
  });

  it("normalizes existing duplicate names only when the slug matches", () => {
    assert.equal(normalizeLegacyDuplicateName("Honey (1)", "honey-1"), "Honey-1");
    assert.equal(normalizeLegacyDuplicateName("Honey (1)", "honey"), "Honey (1)");
  });
});
