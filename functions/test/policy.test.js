"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  activeGrant,
  canAccessDownloadJob,
  downloadJobExpired,
  evaluateAlbumAccess,
  evaluatePhotoCapabilities,
  requiresOwnerForUserMutation,
} = require("../lib/policy");

const lockedAlbum = {
  visibility: "locked",
  categoryId: "category_1",
  downloadsEnabled: false,
};

test("anonymous public access is allowed but disabled downloads never expose originals", () => {
  const result = evaluateAlbumAccess({
    albumId: "album_1",
    album: { ...lockedAlbum, visibility: "public" },
  });
  assert.equal(result.allowed, true);
  assert.equal(result.source, "public");
  assert.equal(result.capabilities.viewPreview, true);
  assert.equal(result.capabilities.viewOriginal, false);
  assert.equal(result.capabilities.downloadOriginal, false);
});

test("a valid passcode grants preview access without bypassing download policy", () => {
  const result = evaluateAlbumAccess({
    albumId: "album_1",
    album: lockedAlbum,
    viaPasscode: true,
  });
  assert.equal(result.allowed, true);
  assert.equal(result.source, "passcode");
  assert.deepEqual(evaluatePhotoCapabilities(result, { downloadEnabled: true }), {
    viewMetadata: true,
    viewPreview: true,
    viewOriginal: false,
    downloadOriginal: false,
    manage: false,
  });
});

test("admin access may retrieve originals even when album and photo flags are disabled", () => {
  const result = evaluateAlbumAccess({
    albumId: "album_1",
    album: lockedAlbum,
    user: { role: "admin" },
  });
  assert.equal(result.allowed, true);
  assert.deepEqual(evaluatePhotoCapabilities(result, { downloadEnabled: false }), {
    viewMetadata: true,
    viewPreview: true,
    viewOriginal: true,
    downloadOriginal: true,
    manage: true,
  });
});

test("legacy inactive, disabled, and deleted profiles never authorize album access", () => {
  for (const profile of [
    { role: "admin", active: false },
    { role: "trusted", disabled: true, allAccess: true },
    { role: "limited", deletedAt: Date.now(), allowedAlbumIds: ["album-a"] },
  ]) {
    const result = evaluateAlbumAccess({
      albumId: "album-a",
      album: { visibility: "locked", downloadsEnabled: true },
      user: profile,
    });
    assert.equal(result.allowed, false);
    assert.equal(result.source, "none");
  }
});

test("trusted category access requires the category to still exist", () => {
  const user = {
    role: "trusted",
    allAccess: false,
    allowedAlbumIds: [],
    allowedCategoryIds: ["category_1"],
  };
  assert.equal(
    evaluateAlbumAccess({
      albumId: "album_1",
      album: lockedAlbum,
      user,
      categoryExists: false,
    }).allowed,
    false,
  );
  assert.equal(
    evaluateAlbumAccess({
      albumId: "album_1",
      album: lockedAlbum,
      user,
      categoryExists: true,
    }).allowed,
    true,
  );
});

test("active grants honor expiry", () => {
  assert.equal(activeGrant({ active: true }), true);
  assert.equal(activeGrant({ active: true, expiresAt: 999 }, 1000), false);
  assert.equal(activeGrant({ active: false, expiresAt: 2000 }, 1000), false);
});

test("non-owner admins cannot promote, demote, edit, or delete admins", () => {
  assert.equal(requiresOwnerForUserMutation("admin", "trusted", "admin"), true);
  assert.equal(requiresOwnerForUserMutation("admin", "admin", "trusted"), true);
  assert.equal(requiresOwnerForUserMutation("admin", "admin", "admin", "delete"), true);
  assert.equal(requiresOwnerForUserMutation("owner", "admin", "trusted"), false);
});

test("download jobs require an admin, the requesting UID, or the opaque job token", () => {
  const job = {
    requesterUid: "user_1",
    jobTokenHash: "abc123",
    expireAt: { toMillis: () => Date.now() + 60_000 },
  };
  assert.equal(
    canAccessDownloadJob({ callerUid: "admin_1", callerRole: "admin", job }),
    true,
  );
  assert.equal(
    canAccessDownloadJob({ callerUid: "user_1", callerRole: "limited", job }),
    true,
  );
  assert.equal(
    canAccessDownloadJob({
      callerUid: null,
      callerRole: null,
      presentedTokenHash: "abc123",
      job,
    }),
    true,
  );
  assert.equal(
    canAccessDownloadJob({
      callerUid: "user_2",
      callerRole: "trusted",
      presentedTokenHash: "wrong",
      job,
    }),
    false,
  );
});

test("download jobs fail closed at their server-enforced expiry", () => {
  const active = {
    status: "queued",
    requesterUid: "requester",
    jobTokenHash: "hash",
    expireAt: { toMillis: () => 2_000 },
  };
  assert.equal(downloadJobExpired(active, 1_999), false);
  assert.equal(downloadJobExpired(active, 2_000), true);
  assert.equal(
    canAccessDownloadJob({
      callerUid: "requester",
      callerRole: "trusted",
      presentedTokenHash: "",
      job: active,
      nowMillis: 2_000,
    }),
    false,
  );
  assert.equal(downloadJobExpired({ ...active, status: "expired" }, 1), true);
  assert.equal(downloadJobExpired({ status: "queued" }, 1), true);
});
