"use strict";

const crypto = require("crypto");

const ADMIN_ROLES = new Set(["owner", "admin"]);
const USER_ROLES = new Set(["owner", "admin", "trusted", "limited"]);

function uniqueStrings(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item) => typeof item === "string" && item.length > 0))];
}

function activeGrant(grant, nowMillis = Date.now()) {
  if (!grant || grant.active !== true) return false;
  if (!grant.expiresAt) return true;
  const millis =
    typeof grant.expiresAt.toMillis === "function"
      ? grant.expiresAt.toMillis()
      : typeof grant.expiresAt === "number"
        ? grant.expiresAt
        : Date.parse(grant.expiresAt);
  return Number.isFinite(millis) && millis > nowMillis;
}

function normalizedUser(user) {
  if (
    !user ||
    !USER_ROLES.has(user.role) ||
    user.active === false ||
    user.disabled === true ||
    Boolean(user.deletedAt)
  ) {
    return null;
  }
  return {
    ...user,
    allAccess: user.allAccess === true,
    allowedAlbumIds: uniqueStrings(user.allowedAlbumIds),
    allowedCategoryIds: uniqueStrings(user.allowedCategoryIds),
  };
}

function baseCapabilities(source, album, isAdmin) {
  const canDownloadAlbum = isAdmin || album.downloadsEnabled === true;
  return {
    viewMetadata: true,
    viewPreview: source !== "none",
    viewOriginal: canDownloadAlbum && source !== "none",
    downloadOriginal: canDownloadAlbum && source !== "none",
    manage: isAdmin,
  };
}

function evaluateAlbumAccess({
  albumId,
  album,
  user,
  grants = [],
  categoryExists = false,
  viaPasscode = false,
  nowMillis = Date.now(),
}) {
  if (!album || !albumId || !["public", "locked"].includes(album.visibility)) {
    return {
      allowed: false,
      source: "none",
      reason: "invalid-album",
      capabilities: {
        viewMetadata: false,
        viewPreview: false,
        viewOriginal: false,
        downloadOriginal: false,
        manage: false,
      },
    };
  }

  const profile = normalizedUser(user);
  const isAdmin = Boolean(profile && ADMIN_ROLES.has(profile.role));
  if (isAdmin) {
    return {
      allowed: true,
      source: profile.role,
      reason: "admin-role",
      capabilities: baseCapabilities(profile.role, album, true),
    };
  }

  if (album.visibility === "public") {
    return {
      allowed: true,
      source: "public",
      reason: "public-album",
      capabilities: baseCapabilities("public", album, false),
    };
  }

  if (viaPasscode) {
    return {
      allowed: true,
      source: "passcode",
      reason: "valid-passcode",
      capabilities: baseCapabilities("passcode", album, false),
    };
  }

  if (!profile) {
    return {
      allowed: false,
      source: "none",
      reason: "authentication-or-passcode-required",
      capabilities: baseCapabilities("none", album, false),
    };
  }

  const usableGrants = grants.filter((grant) => activeGrant(grant, nowMillis));
  const explicitGlobal = usableGrants.some((grant) => grant.type === "global");
  const explicitAlbum = usableGrants.some(
    (grant) => grant.type === "album" && (grant.targetId === albumId || grant.albumId === albumId),
  );
  const explicitCategory =
    categoryExists &&
    Boolean(album.categoryId) &&
    usableGrants.some(
      (grant) =>
        grant.type === "category" &&
        (grant.targetId === album.categoryId || grant.categoryId === album.categoryId),
    );

  if (
    profile.role === "trusted" &&
    (profile.allAccess === true ||
      explicitGlobal ||
      profile.allowedAlbumIds.includes(albumId) ||
      explicitAlbum ||
      (categoryExists &&
        Boolean(album.categoryId) &&
        (profile.allowedCategoryIds.includes(album.categoryId) || explicitCategory)))
  ) {
    return {
      allowed: true,
      source: "account",
      reason: "trusted-grant",
      capabilities: baseCapabilities("account", album, false),
    };
  }

  if (
    profile.role === "limited" &&
    (profile.allowedAlbumIds.includes(albumId) || explicitAlbum)
  ) {
    return {
      allowed: true,
      source: "account",
      reason: "album-grant",
      capabilities: baseCapabilities("account", album, false),
    };
  }

  return {
    allowed: false,
    source: "none",
    reason: "no-active-grant",
    capabilities: baseCapabilities("none", album, false),
  };
}

function evaluatePhotoCapabilities(albumAccess, photo) {
  const isAdmin = albumAccess.capabilities.manage === true;
  const photoDownloadable = isAdmin || photo.downloadEnabled === true;
  return {
    viewMetadata: albumAccess.capabilities.viewMetadata === true,
    viewPreview: albumAccess.capabilities.viewPreview === true,
    viewOriginal: albumAccess.capabilities.viewOriginal === true && photoDownloadable,
    downloadOriginal: albumAccess.capabilities.downloadOriginal === true && photoDownloadable,
    manage: isAdmin,
  };
}

function requiresOwnerForUserMutation(callerRole, existingRole, requestedRole, operation = "update") {
  if (callerRole === "owner") return false;
  if (existingRole === "owner") return true;
  if (existingRole === "admin" || requestedRole === "admin") return true;
  return operation === "delete" && existingRole === "admin";
}

function equalHash(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return (
    leftBuffer.length === rightBuffer.length &&
    crypto.timingSafeEqual(leftBuffer, rightBuffer)
  );
}

function downloadJobExpired(job, nowMillis = Date.now()) {
  if (!job || typeof job !== "object" || job.status === "expired") return true;
  if (!job.expireAt) return true;
  const expiresAt =
    typeof job.expireAt.toMillis === "function"
      ? job.expireAt.toMillis()
      : typeof job.expireAt === "number"
        ? job.expireAt
        : Date.parse(job.expireAt);
  return !Number.isFinite(expiresAt) || expiresAt <= nowMillis;
}

function canAccessDownloadJob({
  callerUid,
  callerRole,
  presentedTokenHash,
  job,
  nowMillis = Date.now(),
}) {
  if (!job || typeof job !== "object") return false;
  if (downloadJobExpired(job, nowMillis)) return false;
  if (ADMIN_ROLES.has(callerRole)) return true;
  if (callerUid && callerUid === job.requesterUid) return true;
  return equalHash(presentedTokenHash, job.jobTokenHash);
}

module.exports = {
  ADMIN_ROLES,
  activeGrant,
  canAccessDownloadJob,
  downloadJobExpired,
  evaluateAlbumAccess,
  evaluatePhotoCapabilities,
  normalizedUser,
  requiresOwnerForUserMutation,
};
