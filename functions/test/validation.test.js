"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  InputError,
  clientAddressFromRawRequest,
  idArrayInput,
  idInput,
  isExactCoverStoragePath,
  isExactPhotoStoragePath,
  safeFilename,
} = require("../lib/validation");

test("document ids are bounded and cannot inject Firestore path segments", () => {
  assert.equal(idInput("album_ABC-123"), "album_ABC-123");
  assert.throws(() => idInput("../album"), InputError);
  assert.throws(() => idInput("a/b"), InputError);
  assert.throws(() => idInput("x".repeat(129)), InputError);
});

test("id arrays are deduplicated and bounded", () => {
  assert.deepEqual(idArrayInput(["a", "a", "b"], "ids"), ["a", "b"]);
  assert.throws(() => idArrayInput(Array.from({ length: 251 }, (_, index) => `id_${index}`), "ids"), InputError);
});

test("photo storage paths must match the exact album, photo, and media class", () => {
  assert.equal(
    isExactPhotoStoragePath(
      "album_1",
      "photo_1",
      "albums/album_1/photos/photo_1/previews/image.jpg",
      "previews",
    ),
    true,
  );
  assert.equal(
    isExactPhotoStoragePath(
      "album_1",
      "photo_1",
      "albums/album_2/photos/photo_1/previews/image.jpg",
      "previews",
    ),
    false,
  );
  assert.equal(
    isExactPhotoStoragePath(
      "album_1",
      "photo_1",
      "albums/album_1/photos/photo_1/originals/../private.jpg",
      "originals",
    ),
    false,
  );
});

test("cover paths and attachment names are constrained", () => {
  assert.equal(isExactCoverStoragePath("album_1", "albums/album_1/covers/cover.jpg"), true);
  assert.equal(isExactCoverStoragePath("album_1", "albums/album_2/covers/cover.jpg"), false);
  assert.equal(safeFilename('bad/"name\\file.jpg'), "bad-_name_file.jpg");
});

test("passcode rate-limit identity uses the platform IP, not caller-controlled forwarding headers", () => {
  assert.equal(
    clientAddressFromRawRequest({
      ip: "203.0.113.10",
      headers: { "x-forwarded-for": "198.51.100.20" },
    }),
    "203.0.113.10",
  );
  assert.equal(clientAddressFromRawRequest({ ip: "not an ip" }), "unknown");
});
