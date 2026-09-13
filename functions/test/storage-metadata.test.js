"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {
  hasFirebaseDownloadToken,
  privateCopyOptions,
} = require("../lib/storage-metadata");

test("private copy options replace custom metadata and require create-only writes", () => {
  assert.deepEqual(
    privateCopyOptions({
      contentType: "image/webp",
      metadata: { firebaseStorageDownloadTokens: "legacy-token" },
    }),
    {
      contentType: "image/webp",
      cacheControl: "private, max-age=0, no-store",
      metadata: {},
      preconditionOpts: { ifGenerationMatch: 0 },
    },
  );
});

test("download-token detection is case-insensitive and ignores empty values", () => {
  assert.equal(
    hasFirebaseDownloadToken({
      metadata: { firebaseStorageDownloadTokens: "legacy-token" },
    }),
    true,
  );
  assert.equal(
    hasFirebaseDownloadToken({
      metadata: { FIREBASESTORAGEDOWNLOADTOKENS: "legacy-token" },
    }),
    true,
  );
  assert.equal(
    hasFirebaseDownloadToken({
      metadata: { firebaseStorageDownloadTokens: "" },
    }),
    false,
  );
});
