// Unit tests for colleagues' Microsoft photos, with Microsoft's replies faked.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { microsoftPhotos, resetMicrosoftPhotos, withPictures } from "../src/services/microsoftPhotos.js";

const JPEG = "/9j/4AAQSkZJRg==";
const ms = (providerId: string) => ({ provider: "microsoft", providerId });
const saved = { ...process.env };
let calls: string[] = [];

function fakeMicrosoft(photo: (url: string) => { status: number; body?: unknown }) {
  mock.method(globalThis, "fetch", async (input: string, init: { body: string }) => {
    calls.push(input);
    if (input.includes("/oauth2/")) return Response.json({ access_token: "t", expires_in: 3600 });
    const { requests } = JSON.parse(init.body) as { requests: { id: string; url: string }[] };
    assert.ok(requests.length <= 20);
    return Response.json({ responses: requests.map((request) => ({ id: request.id, ...photo(request.url) })) });
  });
}

describe("Microsoft photos", () => {
  beforeEach(() => {
    calls = [];
    resetMicrosoftPhotos();
    mock.method(console, "warn", () => undefined);
    Object.assign(process.env, { MS_TENANT_ID: "11111111-2222-4333-8444-555555555555", MS_CLIENT_ID: "app", MS_CLIENT_SECRET: "not-a-real-secret" });
  });
  afterEach(() => {
    mock.restoreAll();
    process.env = { ...saved };
  });

  it("gets photos in batches and remembers them, also who has none", async () => {
    fakeMicrosoft((url) => (url.includes("/users/none/") ? { status: 404 } : { status: 200, body: JPEG }));
    const people = [...Array.from({ length: 24 }, (_, i) => ms(`p${i}`)), ms("none")];
    const photos = await microsoftPhotos(people);
    assert.equal(photos.size, 24);
    assert.equal(photos.get("p0"), `data:image/jpeg;base64,${JPEG}`);
    assert.equal(calls.length, 3, "one token, two batches");
    await microsoftPhotos(people);
    assert.equal(calls.length, 3);
  });

  it("keeps a person's own picture and never asks about Google accounts", async () => {
    fakeMicrosoft(() => ({ status: 200, body: JPEG }));
    const people = await withPictures([{ provider: "google", providerId: "g", picture: null }, { ...ms("own"), picture: "https://x.test/me.png" }]);
    assert.deepEqual(people.map((p) => p.picture), [null, "https://x.test/me.png"]);
    assert.equal(calls.length, 0);
  });

  it("gives up for a while when the permission is missing, and ignores anything that is not an image", async () => {
    fakeMicrosoft(() => ({ status: 403 }));
    assert.equal((await microsoftPhotos([ms("a")])).size, 0);
    const before = calls.length;
    await microsoftPhotos([ms("a"), ms("b")]);
    assert.equal(calls.length, before);
    resetMicrosoftPhotos();
    mock.restoreAll();
    fakeMicrosoft(() => ({ status: 200, body: "PHN2Zz4=" }));
    assert.equal((await microsoftPhotos([ms("a")])).size, 0);
  });

  it("does nothing without a secret", async () => {
    delete process.env.MS_CLIENT_SECRET;
    fakeMicrosoft(() => ({ status: 200, body: JPEG }));
    assert.equal((await microsoftPhotos([ms("a")])).size, 0);
    assert.equal(calls.length, 0);
  });
});
