"use strict";

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { onDocumentCreated } = require("firebase-functions/v2/firestore");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const logger = require("firebase-functions/logger");
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const {
  FieldPath,
  FieldValue,
  Timestamp,
  getFirestore,
} = require("firebase-admin/firestore");
const { getStorage } = require("firebase-admin/storage");
const crypto = require("crypto");
const archiver = require("archiver");
const fs = require("fs");
const os = require("os");
const path = require("path");
const sharp = require("sharp");
const {
  InputError,
  booleanInput,
  clientAddressFromRawRequest,
  enumInput,
  hashKey,
  idArrayInput,
  idInput,
  isExactCoverStoragePath,
  isExactPhotoStoragePath,
  normalizeEmail,
  numberInput,
  objectInput,
  optionalString,
  safeFilename,
  stringInput,
  validateCursor,
} = require("./lib/validation");
const {
  ADMIN_ROLES,
  canAccessDownloadJob,
  downloadJobExpired,
  evaluateAlbumAccess,
  evaluatePhotoCapabilities,
  requiresOwnerForUserMutation,
} = require("./lib/policy");
const {
  createPasscodeRecord,
  passcodeVerificationStillCurrent,
  verifyPasscodeRecord,
} = require("./lib/passcodes");
const {
  cleanupGeneratedDerivativeObjects,
  derivativeProcessingReconciled,
} = require("./lib/derivative-cleanup");
const {
  hasFirebaseDownloadToken,
  privateCopyOptions,
} = require("./lib/storage-metadata");
const {
  buildImageSource,
  isHeicContentType,
  sharpInputOptions,
} = require("./lib/media");
const {
  deletionClaimDecision,
  restoreEligibility,
  retentionDecision,
  validateTargetPurgeClaim,
} = require("./lib/deletion-policy");
const {
  categoryAcceptsReferences,
  categoryDeletionClaimDecision,
} = require("./lib/category-state");
const {
  downloadJobClaimDecision,
  downloadJobClaimStillOwned,
} = require("./lib/download-jobs");
const {
  homepageUploadTargetDecision,
  uploadCleanupClaimDecision,
  uploadFinalizeClaimDecision,
} = require("./lib/upload-state");
const { titleSizeDecision } = require("./lib/site-content");

initializeApp();

const auth = getAuth();
const db = getFirestore();
const bucket = getStorage().bucket();
const REGION = process.env.FUNCTIONS_REGION || "us-central1";
const APP_CHECK_ENFORCED =
  process.env.ENFORCE_APP_CHECK !== "false" &&
  process.env.FUNCTIONS_EMULATOR !== "true";
const CALL_OPTIONS = {
  region: REGION,
  cors: true,
  invoker: "public",
  cpu: "gcf_gen1",
  memory: "256MiB",
  maxInstances: 3,
  enforceAppCheck: APP_CHECK_ENFORCED,
};
const ZIP_CALL_OPTIONS = {
  ...CALL_OPTIONS,
  memory: "512MiB",
  timeoutSeconds: 300,
  maxInstances: 1,
};
const UPLOAD_CALL_OPTIONS = {
  ...CALL_OPTIONS,
  memory: "1GiB",
  timeoutSeconds: 300,
  maxInstances: 1,
  concurrency: 1,
};
const DELETION_WORKER_OPTIONS = {
  region: REGION,
  memory: "1GiB",
  timeoutSeconds: 540,
  maxInstances: 1,
};
const MEDIA_URL_MS = 5 * 60 * 1000;
const DOWNLOAD_URL_MS = 2 * 60 * 1000;
const ZIP_URL_MS = 10 * 60 * 1000;
const ACCESS_GRANT_MS = 15 * 60 * 1000;
const PASSCODE_WINDOW_MS = 15 * 60 * 1000;
const PASSCODE_ATTEMPT_TTL_MS = 24 * 60 * 60 * 1000;
const PASSCODE_MAX_ATTEMPTS = 15;
const ZIP_REQUEST_WINDOW_MS = 15 * 60 * 1000;
const ZIP_REQUEST_TTL_MS = 24 * 60 * 60 * 1000;
const DOWNLOAD_JOB_LEASE_MS = 10 * 60 * 1000;
const MAX_PAGE_SIZE = 60;
const MAX_RENEW_PHOTOS = 20;
const MAX_SYNC_ZIP_PHOTOS = 100;
const MAX_SYNC_ZIP_BYTES = 1024 * 1024 * 1024;
const SOFT_DELETE_MS = 30 * 24 * 60 * 60 * 1000;
const AUDIT_RETENTION_MS = 365 * 24 * 60 * 60 * 1000;
const DELETION_LEASE_MS = 10 * 60 * 1000;
const UPLOAD_FINALIZE_LEASE_MS = 6 * 60 * 1000;
const UPLOAD_CLEANUP_LEASE_MS = 6 * 60 * 1000;
const UPLOAD_RETRY_WINDOW_MS = 24 * 60 * 60 * 1000;
const UPLOAD_PROCESSING_RETRY_MS = 7 * 24 * 60 * 60 * 1000;
const UPLOAD_COMPLETED_SESSION_MS = 60 * 60 * 1000;
const UPLOAD_SESSION_TTL_GRACE_MS = 24 * 60 * 60 * 1000;
const SITE_CONTENT_FIELDS = new Set([
  "siteName",
  "introNavLabel",
  "galleryNavLabel",
  "loginLabel",
  "heroKicker",
  "heroTitle",
  "heroTitleSizeDesktop",
  "heroTitleSizeMobile",
  "heroIntro",
  "heroButtonLabel",
  "heroImageAlt",
  "highlightsNavLabel",
  "highlightsButtonLabel",
  "highlightsKicker",
  "highlightsTitle",
  "highlightsIntro",
  "highlightsMode",
  "galleryKicker",
  "galleryTitle",
  "galleryIntro",
  "albumSearchLabel",
  "monthFilterLabel",
  "albumSearchPlaceholder",
  "categoryFilterLabel",
  "allCategoriesLabel",
  "noAlbumsTitle",
  "noAlbumsBody",
  "aboutKicker",
  "aboutNavLabel",
  "aboutTitle",
  "aboutTitleSizeDesktop",
  "aboutTitleSizeMobile",
  "aboutBody",
  "instagramLabel",
  "instagramUrl",
  "emailLabel",
  "emailUrl",
  "bookingLabel",
  "bookingUrl",
  "footerNote",
  "seoTitle",
  "seoDescription",
  "seoImageUrl",
]);
const SITE_CONTENT_SIZE_DEFAULTS = Object.freeze({
  heroTitleSizeDesktop: "8",
  heroTitleSizeMobile: "5",
  aboutTitleSizeDesktop: "4.4",
  aboutTitleSizeMobile: "3",
});

function now() {
  return FieldValue.serverTimestamp();
}

function timestampFromMillis(value) {
  return Timestamp.fromMillis(value);
}

function passcodeInput(value, minimumLength) {
  const passcode = stringInput(value, "passcode", {
    min: minimumLength,
    max: 128,
    trim: false,
  }).trim();
  if (passcode.length < minimumLength) {
    throw new InputError(
      `passcode must contain at least ${minimumLength} non-whitespace characters.`,
      "passcode",
    );
  }
  return passcode;
}

function deletionJobReference(type, resourceKey) {
  const prefix = String(type)
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "-")
    .slice(0, 40);
  return db.doc(
    `deletionJobs/${prefix}_${hashKey(`${type}:${resourceKey}`).slice(0, 48)}`,
  );
}

function retireMediaInBatch(batch, mediaId, actorUid, reason) {
  if (
    typeof mediaId !== "string" ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(mediaId)
  ) {
    return;
  }
  batch.set(
    db.doc(`mediaObjects/${mediaId}`),
    {
      deletedAt: now(),
      deletedBy: actorUid,
      deletionState: "recoverable",
      deletionReason: String(reason || "superseded").slice(0, 80),
      updatedAt: now(),
    },
    { merge: true },
  );
  batch.set(deletionJobReference("media-purge", mediaId), {
    type: "media-purge",
    mediaId,
    status: "waiting-retention",
    progress: 0,
    eligibleAt: timestampFromMillis(Date.now() + SOFT_DELETE_MS),
    createdAt: now(),
    updatedAt: now(),
    createdBy: actorUid,
  });
}

function configuredOwnerUid() {
  const uid = String(process.env.OWNER_UID || "").trim();
  return /^[A-Za-z0-9_-]{1,128}$/.test(uid) ? uid : "";
}

function callable(options, handler) {
  return onCall(options, async (request) => {
    try {
      return await handler(request);
    } catch (error) {
      const failureCode =
        error instanceof HttpsError
          ? error.code
          : error instanceof InputError
            ? "invalid-argument"
            : typeof error?.code === "string"
              ? error.code
              : "unknown";
      if (request.auth?.uid) {
        await writeAudit({
          actor: {
            uid: request.auth.uid,
            role: "authenticated",
          },
          action: "callable.failed",
          targetType: "callable",
          targetId: handler.name || "anonymous",
          outcome: "failure",
          metadata: { code: failureCode },
        });
      }
      if (error instanceof HttpsError) throw error;
      if (error instanceof InputError) {
        throw new HttpsError("invalid-argument", error.message, error.field ? { field: error.field } : undefined);
      }
      logger.error("Callable failed", {
        handler: handler.name || "anonymous",
        code: failureCode,
        message: error instanceof Error ? error.message.slice(0, 300) : "Unknown error",
      });
      throw new HttpsError("internal", "The request could not be completed.");
    }
  });
}

function requireAuth(request) {
  if (!request.auth) throw new HttpsError("unauthenticated", "Sign in required.");
  return request.auth;
}

async function loadCaller(authContext, { required = true } = {}) {
  if (!authContext) {
    if (required) throw new HttpsError("unauthenticated", "Sign in required.");
    return null;
  }
  const snapshot = await db.doc(`users/${authContext.uid}`).get();
  if (!snapshot.exists) {
    if (required) throw new HttpsError("permission-denied", "No active gallery profile exists for this account.");
    return null;
  }
  const user = snapshot.data();
  if (user.active === false || user.disabled === true || user.deletedAt) {
    if (required) throw new HttpsError("permission-denied", "This gallery profile is disabled.");
    return null;
  }
  if (!["owner", "admin", "trusted", "limited"].includes(user.role)) {
    if (required) throw new HttpsError("permission-denied", "This gallery profile has an unsupported role.");
    return null;
  }
  if (user.role === "owner") {
    const ownerUid = configuredOwnerUid();
    if (!ownerUid || ownerUid !== authContext.uid) {
      if (required) {
        throw new HttpsError(
          "failed-precondition",
          "The pre-seeded owner UID is not configured for this deployment.",
        );
      }
      return null;
    }
  }
  return {
    uid: authContext.uid,
    role: user.role,
    email: typeof user.email === "string" ? user.email.toLowerCase() : "",
    user,
  };
}

async function requireAdmin(request) {
  const caller = await loadCaller(requireAuth(request));
  if (!ADMIN_ROLES.has(caller.role)) {
    throw new HttpsError("permission-denied", "Admin access required.");
  }
  return caller;
}

async function writeAudit({
  actor,
  action,
  targetType,
  targetId,
  outcome = "success",
  metadata = {},
}) {
  const safeMetadata = {};
  for (const [key, value] of Object.entries(metadata || {}).slice(0, 20)) {
    if (/passcode|password|secret|token|url|path|email/i.test(key)) continue;
    if (["string", "number", "boolean"].includes(typeof value)) {
      safeMetadata[key] = typeof value === "string" ? value.slice(0, 200) : value;
    }
  }
  const event = {
    actorUid: actor?.uid || null,
    actorRole: actor?.role || "anonymous",
    action: String(action).slice(0, 120),
    targetType: String(targetType).slice(0, 80),
    targetId: String(targetId || "").slice(0, 128),
    outcome,
    metadata: safeMetadata,
    createdAt: now(),
    expireAt: timestampFromMillis(Date.now() + AUDIT_RETENTION_MS),
  };
  try {
    await db.collection("auditEvents").add(event);
  } catch (error) {
    // A committed mutation must never be reported to the caller as failed only
    // because the secondary audit sink is unavailable. Preserve a structured,
    // secret-free fallback in Cloud Logging so operators can alert and repair.
    logger.error("Firestore audit event write failed", {
      actorUid: event.actorUid,
      actorRole: event.actorRole,
      action: event.action,
      targetType: event.targetType,
      targetId: event.targetId,
      outcome: event.outcome,
      auditFallback: true,
      error: error instanceof Error ? error.message.slice(0, 300) : "unknown",
    });
  }
}

async function loadGrants(uid, profile = null) {
  if (!uid) return [];
  const snapshot = await db.collection(`users/${uid}/grants`).limit(250).get();
  const expectedVersion =
    typeof profile?.grantsVersion === "string"
      ? profile.grantsVersion
      : "";
  return snapshot.docs
    .map((item) => ({ id: item.id, ...item.data() }))
    .filter((grant) =>
      expectedVersion
        ? grant.grantsVersion === expectedVersion
        : !grant.grantsVersion,
    );
}

async function categoryIsLive(album) {
  if (!album.categoryId || typeof album.categoryId !== "string") return false;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(album.categoryId)) return false;
  const snapshot = await db.doc(`categories/${album.categoryId}`).get();
  return snapshot.exists && categoryAcceptsReferences(snapshot.data());
}

async function resolveAccess(request, albumSnapshot, options = {}) {
  const album = albumSnapshot.data();
  const caller = await loadCaller(request.auth, { required: false });
  const grants = caller
    ? await loadGrants(caller.uid, caller.user)
    : [];
  const categoryExists = await categoryIsLive(album);
  let viaPasscode = options.viaPasscode === true;
  let passcodeId =
    typeof options.passcodeId === "string" ? options.passcodeId : "";

  if (options.grantToken) {
    const record = await validateAccessGrant(options.grantToken, albumSnapshot.id, request.auth?.uid);
    viaPasscode = record.source === "passcode";
    passcodeId =
      typeof record.passcodeId === "string" ? record.passcodeId : "";
  }

  const evaluated = evaluateAlbumAccess({
    albumId: albumSnapshot.id,
    album,
    user: caller?.user,
    grants,
    categoryExists,
    viaPasscode,
  });
  const access =
    evaluated.source === "passcode" && passcodeId
      ? { ...evaluated, passcodeId }
      : evaluated;
  return { caller, access };
}

async function issueAccessGrant({
  albumId,
  source,
  authUid = null,
  passcodeId = "",
}) {
  const token = crypto.randomBytes(32).toString("base64url");
  const tokenHash = hashKey(token);
  const expiresAt = Date.now() + ACCESS_GRANT_MS;
  await db.doc(`_security/accessGrants/tokens/${tokenHash}`).set({
    albumId,
    source,
    authUid,
    ...(source === "passcode" && passcodeId ? { passcodeId } : {}),
    createdAt: now(),
    expiresAt: timestampFromMillis(expiresAt),
    expireAt: timestampFromMillis(expiresAt + PASSCODE_ATTEMPT_TTL_MS),
  });
  return { token, expiresAt };
}

async function validateAccessGrant(tokenValue, albumId, authUid) {
  const token = stringInput(tokenValue, "grantToken", { min: 32, max: 128 });
  const snapshot = await db.doc(`_security/accessGrants/tokens/${hashKey(token)}`).get();
  if (!snapshot.exists) throw new HttpsError("permission-denied", "The album access grant is invalid or expired.");
  const grant = snapshot.data();
  const expiresAt = grant.expiresAt?.toMillis?.() || 0;
  if (grant.albumId !== albumId || expiresAt <= Date.now()) {
    throw new HttpsError("permission-denied", "The album access grant is invalid or expired.");
  }
  if (grant.authUid && grant.authUid !== authUid) {
    throw new HttpsError("permission-denied", "The album access grant belongs to another account.");
  }
  if (!["passcode", "account", "public", "admin", "owner"].includes(grant.source)) {
    throw new HttpsError("permission-denied", "The album access grant is invalid.");
  }
  if (grant.source === "passcode") {
    if (
      typeof grant.passcodeId !== "string" ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(grant.passcodeId)
    ) {
      throw new HttpsError(
        "permission-denied",
        "The album access grant is invalid or expired.",
      );
    }
    const passcode = await db
      .doc(`albums/${albumId}/passcodes/${grant.passcodeId}`)
      .get();
    if (!passcode.exists || passcode.data().active !== true) {
      throw new HttpsError(
        "permission-denied",
        "The album access grant is invalid or expired.",
      );
    }
  }
  return grant;
}

function clientAddress(request) {
  return clientAddressFromRawRequest(request.rawRequest);
}

async function enforcePasscodeRateLimit(request, albumId) {
  const key = hashKey(`${albumId}:${clientAddress(request)}`);
  const reference = db.doc(`_security/passcodeRateLimits/attempts/${key}`);
  const currentTime = Date.now();
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference);
    const existing = snapshot.exists ? snapshot.data() : null;
    const windowExpired =
      !existing ||
      typeof existing.windowStartMillis !== "number" ||
      currentTime - existing.windowStartMillis >= PASSCODE_WINDOW_MS;
    if (windowExpired) {
      transaction.set(reference, {
        albumId,
        count: 1,
        windowStartMillis: currentTime,
        updatedAt: now(),
        expireAt: timestampFromMillis(currentTime + PASSCODE_ATTEMPT_TTL_MS),
      });
      return;
    }
    const count = Number(existing.count) || 0;
    if (count >= PASSCODE_MAX_ATTEMPTS) {
      throw new HttpsError("resource-exhausted", "Too many passcode attempts. Try again later.");
    }
    transaction.update(reference, {
      count: count + 1,
      updatedAt: now(),
      expireAt: timestampFromMillis(currentTime + PASSCODE_ATTEMPT_TTL_MS),
    });
  });
}

async function enforceZipRequestRateLimit(request, albumId, caller) {
  const identity = caller?.uid
    ? `uid:${caller.uid}`
    : `ip:${clientAddress(request)}`;
  const maximum = caller && ADMIN_ROLES.has(caller.role)
    ? 60
    : caller
      ? 24
      : 10;
  const key = hashKey(`${albumId}:${identity}`);
  const reference = db.doc(`_security/zipRateLimits/attempts/${key}`);
  const currentTime = Date.now();
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference);
    const existing = snapshot.exists ? snapshot.data() : null;
    const windowExpired =
      !existing ||
      typeof existing.windowStartMillis !== "number" ||
      currentTime - existing.windowStartMillis >= ZIP_REQUEST_WINDOW_MS;
    if (windowExpired) {
      transaction.set(reference, {
        albumId,
        identityHash: hashKey(identity),
        count: 1,
        windowStartMillis: currentTime,
        updatedAt: now(),
        expireAt: timestampFromMillis(currentTime + ZIP_REQUEST_TTL_MS),
      });
      return;
    }
    const count = Number(existing.count) || 0;
    if (count >= maximum) {
      throw new HttpsError(
        "resource-exhausted",
        "Too many archive requests. Try again later.",
      );
    }
    transaction.update(reference, {
      count: count + 1,
      updatedAt: now(),
      expireAt: timestampFromMillis(currentTime + ZIP_REQUEST_TTL_MS),
    });
  });
}

async function verifyAlbumPasscode(albumId, passcode) {
  const snapshot = await db
    .collection(`albums/${albumId}/passcodes`)
    .where("active", "==", true)
    .limit(20)
    .get();
  for (const item of snapshot.docs) {
    const observed = item.data();
    const result = await verifyPasscodeRecord(passcode, observed);
    if (!result.valid) continue;
    const upgraded = result.needsRehash
      ? await createPasscodeRecord(passcode)
      : null;
    const accepted = await db.runTransaction(async (transaction) => {
      const current = await transaction.get(item.ref);
      if (
        !current.exists ||
        !passcodeVerificationStillCurrent(observed, current.data())
      ) {
        return false;
      }
      if (upgraded) {
        transaction.update(item.ref, {
          ...upgraded,
          updatedAt: now(),
          migratedFrom:
            typeof observed.passcodeHashVersion === "string"
              ? observed.passcodeHashVersion
              : "sha256-v0",
        });
      }
      return true;
    });
    if (accepted) return { valid: true, passcodeId: item.id };
  }
  return { valid: false };
}

async function signedReadUrl(storagePath, filename, expiresMs) {
  const options = { action: "read", expires: Date.now() + expiresMs };
  if (filename) {
    const cleaned = safeFilename(filename);
    options.responseDisposition =
      `attachment; filename="${cleaned}"; filename*=UTF-8''${encodeURIComponent(cleaned)}`;
  }
  const [url] = await bucket.file(storagePath).getSignedUrl(options);
  return url;
}

async function loadMediaObject(mediaId) {
  if (typeof mediaId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(mediaId)) return null;
  const snapshot = await db.doc(`mediaObjects/${mediaId}`).get();
  if (!snapshot.exists || snapshot.data().deletedAt) return null;
  return { id: snapshot.id, ...snapshot.data() };
}

async function resolvePhotoPreviewPath(albumId, photoId, photo) {
  if (photo.previewMediaId) {
    const media = await loadMediaObject(photo.previewMediaId);
    if (
      media &&
      media.kind === "photoDerivative" &&
      media.albumId === albumId &&
      media.photoId === photoId &&
      media.variant === "preview" &&
      isExactPhotoStoragePath(albumId, photoId, media.storagePath, "previews")
    ) {
      return media.storagePath;
    }
    return "";
  }
  // Read-only migration fallback. New writers never put paths in public documents.
  return isExactPhotoStoragePath(albumId, photoId, photo.previewPath, "previews")
    ? photo.previewPath
    : "";
}

async function resolvePhotoOriginalPath(albumId, photoId, photo) {
  if (photo.originalMediaId) {
    const media = await loadMediaObject(photo.originalMediaId);
    if (
      media &&
      media.kind === "photoOriginal" &&
      media.albumId === albumId &&
      media.photoId === photoId &&
      media.variant === "original" &&
      isExactPhotoStoragePath(albumId, photoId, media.storagePath, "originals")
    ) {
      return { storagePath: media.storagePath, media };
    }
    return null;
  }
  // Read-only migration fallback.
  return isExactPhotoStoragePath(albumId, photoId, photo.storagePath, "originals")
    ? { storagePath: photo.storagePath, media: null }
    : null;
}

async function resolvePhotoDerivativePaths(albumId, photoId, photo) {
  if (!photo.derivativeMediaIds || typeof photo.derivativeMediaIds !== "object") return {};
  const allowedFormats = ["jpeg", "webp", "avif", "blur"];
  const results = {};
  await Promise.all(
    allowedFormats.map(async (format) => {
      const media = await loadMediaObject(photo.derivativeMediaIds[format]);
      if (
        media &&
        media.kind === "photoDerivative" &&
        media.albumId === albumId &&
        media.photoId === photoId &&
        media.variant === "preview" &&
        media.format === format &&
        isExactPhotoStoragePath(albumId, photoId, media.storagePath, "previews")
      ) {
        results[format] = { storagePath: media.storagePath, media };
      }
    }),
  );
  return results;
}

async function resolveAlbumCoverDetails(albumId, album) {
  if (album.coverMediaId) {
    const media = await loadMediaObject(album.coverMediaId);
    if (
      media &&
      media.kind === "albumCover" &&
      media.albumId === albumId &&
      media.ownerId === albumId &&
      isExactCoverStoragePath(albumId, media.storagePath)
    ) {
      return { storagePath: media.storagePath, media };
    }
    return null;
  }
  // Read-only migration fallback.
  return isExactCoverStoragePath(albumId, album.coverImagePath)
    ? { storagePath: album.coverImagePath, media: null }
    : null;
}

async function resolveAlbumCoverPath(albumId, album) {
  return (await resolveAlbumCoverDetails(albumId, album))?.storagePath || "";
}

async function resolveHomepageMediaPath(snapshot, type) {
  const document = snapshot.data();
  if (document.mediaId) {
    const media = await loadMediaObject(document.mediaId);
    const expectedKind = type === "feature" ? "homepageFeature" : "homepageHighlight";
    const expectedPrefix =
      type === "feature"
        ? `homepageFeature/${snapshot.id}/`
        : `homepageCycle/${snapshot.id}/`;
    if (
      media &&
      media.kind === expectedKind &&
      media.ownerId === snapshot.id &&
      isSafeLeafPath(media.storagePath, expectedPrefix)
    ) {
      return { storagePath: media.storagePath, media };
    }
    return null;
  }
  // Read-only migration fallback.
  const expectedPrefix =
    type === "feature"
      ? `homepageFeature/${snapshot.id}/`
      : `homepageCycle/${snapshot.id}/`;
  return isSafeLeafPath(document.storagePath, expectedPrefix)
    ? { storagePath: document.storagePath, media: null }
    : null;
}

function albumProjection(id, album, capabilities) {
  return {
    id,
    title: typeof album.title === "string" && album.title.trim() ? album.title : "Untitled album",
    slug: typeof album.slug === "string" ? album.slug : "",
    description: typeof album.description === "string" ? album.description : "",
    categoryId: typeof album.categoryId === "string" ? album.categoryId : "",
    categoryName: typeof album.categoryName === "string" ? album.categoryName : "",
    month: Number.isInteger(album.month) ? album.month : 1,
    year: Number.isInteger(album.year) ? album.year : new Date().getFullYear(),
    visibility: album.visibility === "public" ? "public" : "locked",
    downloadsEnabled: capabilities.downloadOriginal === true,
    showCoverPublicly: album.showCoverPublicly === true,
    photoCount: Number.isInteger(album.photoCount) ? Math.max(0, album.photoCount) : 0,
    presentationMode: album.presentationMode === "editorial" ? "editorial" : "delivery",
    canvasTone: ["noir", "charcoal", "paper"].includes(album.canvasTone)
      ? album.canvasTone
      : "noir",
    projectFeatured: album.projectFeatured === true,
    projectOrder: Number.isInteger(album.projectOrder)
      ? Math.max(0, Math.min(10_000, album.projectOrder))
      : 0,
    projectLayoutRole: ["auto", "lead", "portrait", "pair", "wide"].includes(
      album.projectLayoutRole,
    )
      ? album.projectLayoutRole
      : "auto",
    projectStatement:
      typeof album.projectStatement === "string" ? album.projectStatement : "",
    location: typeof album.location === "string" ? album.location : "",
  };
}

async function albumProjectionWithCover(snapshot, capabilities) {
  const album = snapshot.data();
  const projection = albumProjection(snapshot.id, album, capabilities);
  if (album.showCoverPublicly === true) {
    const cover = await resolveAlbumCoverDetails(snapshot.id, album);
    if (cover) {
      projection.coverUrl = await signedReadUrl(cover.storagePath, null, MEDIA_URL_MS);
      projection.coverExpiresAt = Date.now() + MEDIA_URL_MS;
      if (
        Number.isFinite(cover.media?.width) &&
        cover.media.width > 0 &&
        Number.isFinite(cover.media?.height) &&
        cover.media.height > 0
      ) {
        projection.coverWidth = cover.media.width;
        projection.coverHeight = cover.media.height;
      }
    }
  }
  return projection;
}

function photoProjection(id, photo, capabilities) {
  const displayName =
    (capabilities.downloadOriginal &&
      typeof photo.originalFilename === "string" &&
      photo.originalFilename) ||
    (capabilities.downloadOriginal &&
      typeof photo.filename === "string" &&
      photo.filename) ||
    (typeof photo.title === "string" && photo.title) ||
    "Photograph";
  return {
    id,
    displayName,
    alt:
      (typeof photo.alt === "string" && photo.alt) ||
      (typeof photo.title === "string" && photo.title) ||
      "",
    size: capabilities.downloadOriginal && Number.isFinite(photo.size) ? photo.size : 0,
    width: Number.isFinite(photo.width) && photo.width > 0 ? photo.width : 1,
    height: Number.isFinite(photo.height) && photo.height > 0 ? photo.height : 1,
    focalPoint:
      photo.focalPoint &&
      Number.isFinite(photo.focalPoint.x) &&
      Number.isFinite(photo.focalPoint.y)
        ? { x: photo.focalPoint.x, y: photo.focalPoint.y }
        : null,
    ...(typeof photo.blurDataUrl === "string" &&
    photo.blurDataUrl.length <= 20_000 &&
    /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(photo.blurDataUrl)
      ? { blurDataUrl: photo.blurDataUrl }
      : {}),
    order: Number.isInteger(photo.order) ? Math.max(0, photo.order) : 0,
    displayRole: ["auto", "full", "wide", "inset", "pair"].includes(
      photo.displayRole,
    )
      ? photo.displayRole
      : "auto",
    caption: typeof photo.caption === "string" ? photo.caption : "",
    credit: typeof photo.credit === "string" ? photo.credit : "",
    capabilities,
  };
}

async function photoPage(albumId, cursor, limit = MAX_PAGE_SIZE) {
  let query = db
    .collection(`albums/${albumId}/photos`)
    .orderBy(FieldPath.documentId())
    .limit(Math.min(MAX_PAGE_SIZE, limit) + 1);
  if (cursor) query = query.startAfter(cursor);
  const snapshot = await query.get();
  const docs = snapshot.docs.slice(0, Math.min(MAX_PAGE_SIZE, limit));
  return {
    docs,
    nextCursor: snapshot.docs.length > docs.length ? docs[docs.length - 1].id : null,
  };
}

async function signPhotoProjection(albumId, photoDoc, access, { includeOriginal = false } = {}) {
  const photo = photoDoc.data();
  if (photo.deletedAt) return null;
  const capabilities = evaluatePhotoCapabilities(access, photo);
  const projection = photoProjection(photoDoc.id, photo, capabilities);
  const previewPath = await resolvePhotoPreviewPath(albumId, photoDoc.id, photo);
  if (!previewPath) {
    return null;
  }
  const previewExpiresAt = Date.now() + MEDIA_URL_MS;
  const previewVariants = [];
  const derivativePaths = await resolvePhotoDerivativePaths(albumId, photoDoc.id, photo);
  const derivativeEntries = await Promise.all(
    Object.entries(derivativePaths)
      .filter(([format]) => ["jpeg", "webp", "avif"].includes(format))
      .map(async ([format, derivative]) => ({
        url: await signedReadUrl(derivative.storagePath, null, MEDIA_URL_MS),
        width:
          Number.isFinite(derivative.media?.width) && derivative.media.width > 0
            ? derivative.media.width
            : projection.width,
        height:
          Number.isFinite(derivative.media?.height) && derivative.media.height > 0
            ? derivative.media.height
            : projection.height,
        format,
        expiresAt: previewExpiresAt,
      })),
  );
  previewVariants.push(...derivativeEntries);
  if (!previewVariants.length) {
    previewVariants.push({
      url: await signedReadUrl(previewPath, null, MEDIA_URL_MS),
      width: projection.width,
      height: projection.height,
      format: "jpeg",
      expiresAt: previewExpiresAt,
    });
  }
  let originalExpiresAt = null;
  let originalUrl;
  let downloadUrl;
  let downloadExpiresAt;
  if (
    includeOriginal &&
    capabilities.viewOriginal
  ) {
    const original = await resolvePhotoOriginalPath(albumId, photoDoc.id, photo);
    if (original) {
      originalExpiresAt = Date.now() + MEDIA_URL_MS;
      originalUrl = await signedReadUrl(original.storagePath, null, MEDIA_URL_MS);
      downloadExpiresAt = Date.now() + DOWNLOAD_URL_MS;
      downloadUrl = await signedReadUrl(
        original.storagePath,
        photo.originalFilename || photo.filename || "photo",
        DOWNLOAD_URL_MS,
      );
    }
  }
  return {
    ...projection,
    previewVariants,
    ...(originalUrl ? { originalUrl, originalExpiresAt } : {}),
    ...(downloadUrl ? { downloadUrl, downloadExpiresAt } : {}),
  };
}

async function buildAccessResponse(request, albumSnapshot, access, options = {}) {
  const grant =
    access.source === "passcode"
      ? await issueAccessGrant({
          albumId: albumSnapshot.id,
          source: access.source,
          authUid: request.auth?.uid || null,
          passcodeId: access.passcodeId || "",
        })
      : null;
  const cursor = options.cursor || "";
  const limit = options.limit || MAX_PAGE_SIZE;
  const page = await photoPage(albumSnapshot.id, cursor, limit);
  const signedItems = await Promise.all(
    page.docs.map((photoDoc) =>
      signPhotoProjection(albumSnapshot.id, photoDoc, access, {
        includeOriginal: options.includeOriginal === true,
      }),
    ),
  );
  return {
    album: await albumProjectionWithCover(albumSnapshot, access.capabilities),
    source: ADMIN_ROLES.has(access.source) ? "admin" : access.source,
    capabilities: access.capabilities,
    ...(grant ? { grantToken: grant.token, grantExpiresAt: grant.expiresAt } : {}),
    media: {
      items: signedItems.filter(Boolean),
      ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}),
      hasMore: Boolean(page.nextCursor),
    },
  };
}

async function resolveAlbumSnapshot(input) {
  const albumId = idInput(input.albumId, "albumId");
  const snapshot = await db.doc(`albums/${albumId}`).get();
  if (!snapshot.exists || snapshot.data().deletedAt) {
    throw new HttpsError("not-found", "Album not found.");
  }
  return snapshot;
}

async function v2ResolveAlbumAccessHandler(request) {
  const data = objectInput(request.data || {});
  const albumSnapshot = await resolveAlbumSnapshot(data);
  const grantToken = data.grantToken
    ? stringInput(data.grantToken, "grantToken", { min: 32, max: 128 })
    : "";
  const { access } = await resolveAccess(request, albumSnapshot, { grantToken });
  if (!access.allowed) {
    throw new HttpsError("permission-denied", "A passcode or assigned account is required.");
  }
  const limit =
    data.pageSize === undefined
      ? MAX_PAGE_SIZE
      : numberInput(data.pageSize, "pageSize", { min: 1, max: MAX_PAGE_SIZE, integer: true });
  return buildAccessResponse(request, albumSnapshot, access, { limit });
}

async function v2ValidateAlbumPasscodeHandler(request, options = {}) {
  const data = objectInput(request.data || {});
  const albumSnapshot = await resolveAlbumSnapshot(data);
  const album = albumSnapshot.data();
  const passcode = passcodeInput(data.passcode, 6);
  if (album.visibility !== "locked") {
    throw new HttpsError("failed-precondition", "This album does not require a passcode.");
  }
  // Album identity/existence is validated before the bounded persistent rate-limit write.
  await enforcePasscodeRateLimit(request, albumSnapshot.id);
  const result = await verifyAlbumPasscode(albumSnapshot.id, passcode);
  if (!result.valid) throw new HttpsError("permission-denied", "The passcode is invalid.");
  const { access } = await resolveAccess(request, albumSnapshot, {
    viaPasscode: true,
    passcodeId: result.passcodeId,
  });
  const limit =
    data.pageSize === undefined
      ? MAX_PAGE_SIZE
      : numberInput(data.pageSize, "pageSize", { min: 1, max: MAX_PAGE_SIZE, integer: true });
  const response = await buildAccessResponse(request, albumSnapshot, access, {
    limit,
    includeOriginal: options.includeOriginal === true,
  });
  await writeAudit({
    actor: null,
    action: "album.access.granted",
    targetType: "album",
    targetId: albumSnapshot.id,
    metadata: { source: "passcode" },
  });
  return response;
}

async function v2ListAlbumPhotosHandler(request) {
  const data = objectInput(request.data || {});
  const albumSnapshot = await resolveAlbumSnapshot(data);
  const grantToken = data.grantToken
    ? stringInput(data.grantToken, "grantToken", { min: 32, max: 128 })
    : "";
  const { access } = await resolveAccess(request, albumSnapshot, { grantToken });
  if (!access.allowed || !access.capabilities.viewPreview) {
    throw new HttpsError("permission-denied", "Album access is required.");
  }
  const cursor = validateCursor(data.cursor);
  const limit =
    data.pageSize === undefined && data.limit === undefined
      ? MAX_PAGE_SIZE
      : numberInput(data.pageSize ?? data.limit, "pageSize", {
          min: 1,
          max: MAX_PAGE_SIZE,
          integer: true,
        });
  return buildAccessResponse(request, albumSnapshot, access, { cursor, limit });
}

async function v2RenewMediaUrlsHandler(request) {
  const data = objectInput(request.data || {});
  const albumSnapshot = await resolveAlbumSnapshot(data);
  const photoIds = idArrayInput(data.photoIds, "photoIds", { max: MAX_RENEW_PHOTOS, optional: false });
  if (!photoIds.length) throw new InputError("photoIds must contain at least one item.", "photoIds");
  const grantToken = data.grantToken
    ? stringInput(data.grantToken, "grantToken", { min: 32, max: 128 })
    : "";
  const { access } = await resolveAccess(request, albumSnapshot, { grantToken });
  if (!access.allowed) throw new HttpsError("permission-denied", "Album access is required.");
  const references = photoIds.map((photoId) => db.doc(`albums/${albumSnapshot.id}/photos/${photoId}`));
  const snapshots = await db.getAll(...references);
  const photos = (
    await Promise.all(
    snapshots
      .filter((snapshot) => snapshot.exists && !snapshot.data().deletedAt)
      .map((snapshot) =>
        signPhotoProjection(albumSnapshot.id, snapshot, access, { includeOriginal: true }),
      ),
    )
  ).filter(Boolean);
  const grant =
    access.source === "passcode"
      ? await issueAccessGrant({
          albumId: albumSnapshot.id,
          source: access.source,
          authUid: request.auth?.uid || null,
          passcodeId: access.passcodeId || "",
        })
      : null;
  return {
    album: await albumProjectionWithCover(albumSnapshot, access.capabilities),
    source: ADMIN_ROLES.has(access.source) ? "admin" : access.source,
    capabilities: access.capabilities,
    ...(grant ? { grantToken: grant.token, grantExpiresAt: grant.expiresAt } : {}),
    media: { items: photos, hasMore: false },
  };
}

async function v2CreatePhotoDownloadHandler(request) {
  const data = objectInput(request.data || {});
  const albumSnapshot = await resolveAlbumSnapshot(data);
  const photoId = idInput(data.photoId, "photoId");
  const grantToken = data.grantToken
    ? stringInput(data.grantToken, "grantToken", { min: 32, max: 128 })
    : "";
  const { caller, access } = await resolveAccess(request, albumSnapshot, { grantToken });
  if (!access.allowed) throw new HttpsError("permission-denied", "Album access is required.");
  const photoSnapshot = await db.doc(`albums/${albumSnapshot.id}/photos/${photoId}`).get();
  if (!photoSnapshot.exists || photoSnapshot.data().deletedAt) {
    throw new HttpsError("not-found", "Photo not found.");
  }
  const photo = photoSnapshot.data();
  const capabilities = evaluatePhotoCapabilities(access, photo);
  if (!capabilities.downloadOriginal) {
    throw new HttpsError("failed-precondition", "Original downloads are disabled.");
  }
  const original = await resolvePhotoOriginalPath(albumSnapshot.id, photoId, photo);
  if (!original) {
    throw new HttpsError("failed-precondition", "The original file metadata is invalid.");
  }
  const expiresAt = Date.now() + DOWNLOAD_URL_MS;
  const filename = safeFilename(photo.originalFilename || photo.filename || "photo");
  const url = await signedReadUrl(original.storagePath, filename, DOWNLOAD_URL_MS);
  await writeAudit({
    actor: caller,
    action: "photo.download.issued",
    targetType: "photo",
    targetId: photoId,
    metadata: { albumId: albumSnapshot.id, source: access.source },
  });
  return { url, expiresAt, filename, photoId, albumId: albumSnapshot.id };
}

exports.v2ResolveAlbumAccess = callable(CALL_OPTIONS, v2ResolveAlbumAccessHandler);
exports.v2ValidateAlbumPasscode = callable(CALL_OPTIONS, v2ValidateAlbumPasscodeHandler);
exports.v2ListAlbumPhotos = callable(CALL_OPTIONS, v2ListAlbumPhotosHandler);
exports.v2RenewMediaUrls = callable(CALL_OPTIONS, v2RenewMediaUrlsHandler);
exports.v2CreatePhotoDownload = callable(CALL_OPTIONS, v2CreatePhotoDownloadHandler);

async function mapWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index], index);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(Math.max(1, concurrency), Math.max(1, items.length)) }, run),
  );
  return results;
}

async function inspectUploadedImage(
  file,
  { fullDecode = false, contentType = "" } = {},
) {
  const [bytes] = await file.download();
  const imageSource = await buildImageSource(bytes, contentType);
  const metadata = imageSource.decodedHeic
    ? null
    : await sharp(imageSource.input, imageSource.options).metadata();
  const width =
    imageSource.width || metadata?.autoOrient?.width || metadata?.width;
  const height =
    imageSource.height || metadata?.autoOrient?.height || metadata?.height;
  if (!width || !height) {
    throw new Error("The uploaded image has no usable dimensions.");
  }
  if (fullDecode) {
    await sharp(imageSource.input, imageSource.options)
      .rotate()
      .resize({
        width: 8,
        height: 8,
        fit: "inside",
        withoutEnlargement: true,
      })
      .toBuffer();
  }
  return { bytes, width, height, imageSource };
}

async function processPhotoDerivatives({
  albumId,
  photoId,
  sourceFile,
  sourceBytes,
  sourceContentType = "",
  preparedImageSource = null,
  actorUid,
  sessionId,
  sessionReference,
  derivativeClaimToken,
  sourceMediaObjectId,
}) {
  const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "gallery-media-"));
  const sourcePath = path.join(tempDirectory, "source");
  const derivatives = [];
  try {
    let imageSource = preparedImageSource;
    if (!imageSource && sourceBytes) {
      imageSource = await buildImageSource(sourceBytes, sourceContentType);
    } else if (!imageSource && isHeicContentType(sourceContentType)) {
      const [downloadedBytes] = await sourceFile.download();
      imageSource = await buildImageSource(downloadedBytes, sourceContentType);
    } else if (!imageSource) {
      await sourceFile.download({ destination: sourcePath });
      imageSource = {
        input: sourcePath,
        options: sharpInputOptions(),
        decodedHeic: false,
      };
    }
    const metadata = imageSource.decodedHeic
      ? { width: imageSource.width, height: imageSource.height }
      : await sharp(imageSource.input, imageSource.options).metadata();
    if (!metadata.width || !metadata.height) {
      throw new Error("The source image has no dimensions.");
    }
    const derivativeOperationId = hashKey(
      `photo-derivatives:${sessionId}`,
    ).slice(0, 40);
    const basePrefix =
      `albums/${albumId}/photos/${photoId}/previews/v2-${derivativeOperationId}`;
    const definitions = [
      {
        name: "jpeg",
        extension: "jpg",
        contentType: "image/jpeg",
        transform: (pipeline) => pipeline.jpeg({ quality: 84, mozjpeg: true }),
      },
      {
        name: "webp",
        extension: "webp",
        contentType: "image/webp",
        transform: (pipeline) => pipeline.webp({ quality: 82, effort: 4 }),
      },
      {
        name: "avif",
        extension: "avif",
        contentType: "image/avif",
        transform: (pipeline) => pipeline.avif({ quality: 52, effort: 4 }),
      },
      {
        name: "blur",
        extension: "jpg",
        contentType: "image/jpeg",
        width: 48,
        transform: (pipeline) => pipeline.blur(1.2).jpeg({ quality: 42 }),
      },
    ];
    for (const definition of definitions) {
      const outputPath = path.join(tempDirectory, `${definition.name}.${definition.extension}`);
      const width = definition.width || 1800;
      let pipeline = sharp(imageSource.input, imageSource.options)
        .rotate()
        .resize({
          width,
          height: definition.width ? width : 1800,
          fit: "inside",
          withoutEnlargement: true,
        });
      pipeline = definition.transform(pipeline);
      const outputInfo = await pipeline.toFile(outputPath);
      const storagePath = `${basePrefix}-${definition.name}.${definition.extension}`;
      const [uploadedFile, uploadMetadata] = await bucket.upload(outputPath, {
        destination: storagePath,
        metadata: {
          contentType: definition.contentType,
          cacheControl: "private, max-age=0, no-store",
          metadata: {
            uploadSession: sessionId,
            derivativeFormat: definition.name,
          },
        },
      });
      let uploadedMetadata = uploadMetadata;
      if (!uploadedMetadata?.generation) {
        [uploadedMetadata] = await uploadedFile.getMetadata();
      }
      const generation = String(uploadedMetadata?.generation || "");
      if (!generation) {
        throw new Error(
          "The uploaded derivative has no generation for safe cleanup.",
        );
      }
      const mediaReference = db.doc(
        `mediaObjects/v2_${hashKey(
          `photo-derivative:${sessionId}:${definition.name}`,
        ).slice(0, 48)}`,
      );
      derivatives.push({
        name: definition.name,
        mediaReference,
        storagePath,
        contentType: definition.contentType,
        width: outputInfo.width,
        height: outputInfo.height,
        size: outputInfo.size,
        generation,
        crc32c: uploadedMetadata.crc32c || null,
        md5Hash: uploadedMetadata.md5Hash || null,
        ...(definition.name === "blur"
          ? {
              dataUrl: `data:image/jpeg;base64,${fs
                .readFileSync(outputPath)
                .toString("base64")}`,
            }
          : {}),
      });
    }
    const derivativeMediaIds = {};
    const photoReference = db.doc(`albums/${albumId}/photos/${photoId}`);
    for (const derivative of derivatives) {
      derivativeMediaIds[derivative.name] = derivative.mediaReference.id;
    }
    const commitResult = await db.runTransaction(async (transaction) => {
      const [sessionSnapshot, previousPhoto] = await Promise.all([
        transaction.get(sessionReference),
        transaction.get(photoReference),
      ]);
      const session = sessionSnapshot.exists ? sessionSnapshot.data() : null;
      const derivativeLeaseExpiresAt = timestampMillis(
        session?.derivativeLeaseExpiresAt,
      );
      if (
        !session ||
        session.status !== "completed" ||
        session.derivativeClaimToken !== derivativeClaimToken ||
        !derivativeLeaseExpiresAt ||
        derivativeLeaseExpiresAt <= Date.now()
      ) {
        throw new HttpsError(
          "aborted",
          "The derivative-processing claim is no longer active.",
        );
      }
      if (
        !previousPhoto.exists ||
        previousPhoto.data().originalMediaId !== sourceMediaObjectId
      ) {
        transaction.set(
          sessionReference,
          {
            processingState: "superseded",
            derivativeState: "superseded",
            derivativeClaimToken: FieldValue.delete(),
            derivativeLeaseExpiresAt: FieldValue.delete(),
            cleanupAt: timestampFromMillis(
              Date.now() + UPLOAD_COMPLETED_SESSION_MS,
            ),
          },
          { merge: true },
        );
        return { superseded: true };
      }
      const previousDerivativeIds = new Set(
        [
          previousPhoto.data()?.previewMediaId,
          ...Object.values(previousPhoto.data()?.derivativeMediaIds || {}),
        ].filter((mediaId) => typeof mediaId === "string"),
      );
      for (const derivative of derivatives) {
        transaction.set(
          derivative.mediaReference,
          {
            schemaVersion: 2,
            kind: "photoDerivative",
            assetClass: "photo",
            ownerId: albumId,
            albumId,
            photoId,
            variant: "preview",
            format: derivative.name,
            storagePath: derivative.storagePath,
            filename: `${photoId}-${derivative.name}`,
            contentType: derivative.contentType,
            size: derivative.size,
            width: derivative.width,
            height: derivative.height,
            generation: derivative.generation,
            crc32c: derivative.crc32c,
            md5Hash: derivative.md5Hash,
            processingState: "ready",
            uploadSessionId: sessionId,
            createdAt: now(),
            createdBy: actorUid,
          },
          { merge: true },
        );
      }
      previousDerivativeIds.forEach((mediaId) => {
        if (!Object.values(derivativeMediaIds).includes(mediaId)) {
          retireMediaInBatch(
            transaction,
            mediaId,
            actorUid,
            "photo-derivatives-replaced",
          );
        }
      });
      transaction.set(
        photoReference,
        {
          previewMediaId: derivativeMediaIds.jpeg,
          derivativeMediaIds,
          blurDataUrl:
            derivatives.find((derivative) => derivative.name === "blur")
              ?.dataUrl || FieldValue.delete(),
          width: metadata.autoOrient?.width || metadata.width,
          height: metadata.autoOrient?.height || metadata.height,
          processingState: "ready",
          processingError: FieldValue.delete(),
          updatedAt: now(),
        },
        { merge: true },
      );
      transaction.set(
        sessionReference,
        {
          processingState: "ready",
          derivativeState: "ready",
          derivativeMediaIds,
          derivativeClaimToken: FieldValue.delete(),
          derivativeLeaseExpiresAt: FieldValue.delete(),
          processingError: FieldValue.delete(),
          cleanupAt: timestampFromMillis(
            Date.now() + UPLOAD_COMPLETED_SESSION_MS,
          ),
        },
        { merge: true },
      );
      return { superseded: false };
    });
    if (commitResult.superseded) {
      const cleanup = await cleanupGeneratedDerivativeObjects(
        bucket,
        derivatives,
      );
      if (cleanup.failed) {
        logger.warn("Superseded derivative cleanup was incomplete", {
          sessionId,
          attempted: cleanup.attempted,
          failed: cleanup.failed,
        });
      }
      return {
        previewMediaId: null,
        derivativeMediaIds: null,
        superseded: true,
      };
    }
    return {
      previewMediaId: derivativeMediaIds.jpeg,
      derivativeMediaIds,
      width: metadata.autoOrient?.width || metadata.width,
      height: metadata.autoOrient?.height || metadata.height,
    };
  } catch (error) {
    if (sessionReference) {
      const reconciled = await sessionReference.get().catch(() => null);
      if (
        reconciled?.exists &&
        derivativeProcessingReconciled(reconciled.data())
      ) {
        return {
          previewMediaId: reconciled.data().derivativeMediaIds.jpeg || null,
          derivativeMediaIds: reconciled.data().derivativeMediaIds,
        };
      }
    }
    const cleanup = await cleanupGeneratedDerivativeObjects(
      bucket,
      derivatives,
    );
    if (cleanup.failed) {
      logger.warn("Failed derivative cleanup was incomplete", {
        sessionId,
        attempted: cleanup.attempted,
        failed: cleanup.failed,
      });
    }
    throw error;
  } finally {
    fs.rmSync(tempDirectory, { recursive: true, force: true });
  }
}

async function resolveZipAccess(request, albumSnapshot, data) {
  const grantToken = data.grantToken
    ? stringInput(data.grantToken, "grantToken", { min: 32, max: 128 })
    : "";
  let resolved = await resolveAccess(request, albumSnapshot, { grantToken });
  if (resolved.access.allowed) return resolved;
  if (!data.passcode) return resolved;

  const passcode = passcodeInput(data.passcode, 6);
  if (albumSnapshot.data().visibility !== "locked") return resolved;
  await enforcePasscodeRateLimit(request, albumSnapshot.id);
  const validation = await verifyAlbumPasscode(albumSnapshot.id, passcode);
  if (!validation.valid) return resolved;
  resolved = await resolveAccess(request, albumSnapshot, {
    viaPasscode: true,
    passcodeId: validation.passcodeId,
  });
  return resolved;
}

async function buildZipManifest(albumSnapshot, access, requestedPhotoIds) {
  let photoSnapshots;
  if (requestedPhotoIds.length) {
    const references = requestedPhotoIds.map((photoId) =>
      db.doc(`albums/${albumSnapshot.id}/photos/${photoId}`),
    );
    photoSnapshots = await db.getAll(...references);
  } else {
    photoSnapshots = (
      await db
        .collection(`albums/${albumSnapshot.id}/photos`)
        .orderBy(FieldPath.documentId())
        .limit(2001)
        .get()
    ).docs;
    if (photoSnapshots.length > 2000) {
      throw new HttpsError(
        "resource-exhausted",
        "Albums above 2,000 photos require an offline export workflow.",
      );
    }
  }

  const candidates = [];
  const omissions = [];
  for (let index = 0; index < photoSnapshots.length; index += 1) {
    const snapshot = photoSnapshots[index];
    const requestedId = requestedPhotoIds[index];
    if (!snapshot.exists) {
      omissions.push({ photoId: requestedId, reason: "not-found" });
      continue;
    }
    const photo = snapshot.data();
    if (photo.deletedAt) {
      omissions.push({ photoId: snapshot.id, reason: "not-found" });
      continue;
    }
    const capabilities = evaluatePhotoCapabilities(access, photo);
    if (!capabilities.downloadOriginal) {
      omissions.push({ photoId: snapshot.id, reason: "downloads-disabled" });
      continue;
    }
    const original = await resolvePhotoOriginalPath(albumSnapshot.id, snapshot.id, photo);
    if (!original) {
      omissions.push({ photoId: snapshot.id, reason: "invalid-original-metadata" });
      continue;
    }
    candidates.push({
      id: snapshot.id,
      storagePath: original.storagePath,
      filename: safeFilename(photo.originalFilename || photo.filename || `${snapshot.id}.jpg`),
      declaredSize:
        Number.isFinite(original.media?.size)
          ? Math.max(0, original.media.size)
          : Number.isFinite(photo.size)
            ? Math.max(0, photo.size)
            : 0,
    });
  }

  const checked = await mapWithConcurrency(candidates, 12, async (photo) => {
    const file = bucket.file(photo.storagePath);
    try {
      const [metadata] = await file.getMetadata();
      const generation = String(metadata.generation || "");
      return {
        ...photo,
        file: generation
          ? bucket.file(photo.storagePath, { generation })
          : file,
        generation,
        size: Number(metadata.size) || photo.declaredSize,
      };
    } catch (error) {
      const code = Number(error?.code || error?.statusCode || 0);
      if (code === 404) return { ...photo, missing: true };
      throw error;
    }
  });

  const included = [];
  for (const item of checked) {
    if (item.missing) {
      omissions.push({ photoId: item.id, reason: "original-missing" });
    } else {
      included.push(item);
    }
  }
  return { included, omissions };
}

function sanitizedManifest(included) {
  return included.map((item, index) => ({
    photoId: item.id,
    filename: `${String(index + 1).padStart(3, "0")}-${item.filename}`,
    size: item.size,
  }));
}

async function createQueuedDownloadJob(
  request,
  caller,
  access,
  albumSnapshot,
  manifest,
  omissions,
  selectionRequested,
) {
  const token = crypto.randomBytes(32).toString("base64url");
  const reference = db.collection("downloadJobs").doc();
  const totalBytes = manifest.reduce((sum, item) => sum + (Number(item.size) || 0), 0);
  await reference.set({
    albumId: albumSnapshot.id,
    requesterUid: request.auth?.uid || null,
    adminAuthorized: Boolean(caller && ADMIN_ROLES.has(caller.role)),
    authorizationSource: ADMIN_ROLES.has(access.source)
      ? "admin"
      : access.source,
    ...(access.source === "passcode" && access.passcodeId
      ? { passcodeId: access.passcodeId }
      : {}),
    jobTokenHash: hashKey(token),
    status: "queued",
    progress: 0,
    requestedCount: manifest.length + omissions.length,
    includedCount: manifest.length,
    omittedCount: omissions.length,
    totalBytes,
    selectionRequested,
    manifest: manifest.map((item, index) => ({
      photoId: item.id,
      storagePath: item.storagePath,
      filename: item.filename,
      archiveFilename: `${String(index + 1).padStart(3, "0")}-${item.filename}`,
      size: item.size,
      generation: item.generation,
    })),
    omissions,
    createdAt: now(),
    updatedAt: now(),
    expireAt: timestampFromMillis(Date.now() + ACCESS_GRANT_MS),
  });
  return {
    jobId: reference.id,
    accessToken: token,
    status: "queued",
    progress: 0,
    included: sanitizedManifest(manifest),
    omissions,
  };
}

function manifestReason(reason) {
  if (reason === "downloads-disabled") return "disabled";
  if (reason === "not-found") return "not-found";
  if (reason === "unauthorized") return "unauthorized";
  return "missing";
}

function downloadJobProjection(id, job) {
  const included = Array.isArray(job.manifest)
    ? job.manifest.map((item) => ({
        photoId: item.photoId,
        filename: item.archiveFilename || item.filename,
        included: true,
      }))
    : [];
  const omitted = Array.isArray(job.omissions)
    ? job.omissions.map((item) => ({
        photoId: item.photoId,
        included: false,
        reason: manifestReason(item.reason),
      }))
    : [];
  const claimDecision = downloadJobClaimDecision(job);
  return {
    id,
    jobType: "download",
    status: ["queued", "running", "completed", "failed", "expired"].includes(job.status)
      ? job.status
      : "failed",
    progress: Math.max(0, Math.min(100, (Number(job.progress) || 0) * 100)),
    retryable:
      ["queued", "failed"].includes(job.status) ||
      (job.status === "running" && claimDecision.claimable),
    manifest: [...included, ...omitted],
    ...(typeof job.filename === "string" && job.filename ? { filename: job.filename } : {}),
    ...(typeof job.errorCode === "string" && job.errorCode
      ? { error: "The download job could not be completed." }
      : {}),
  };
}

function deletionJobProjection(id, job) {
  return {
    id,
    jobType: "deletion",
    status:
      job.status === "waiting-retention" || job.status === "queued"
        ? "queued"
        : job.status === "cancelled"
          ? "expired"
          : ["running", "completed", "failed", "expired"].includes(job.status)
            ? job.status
            : "failed",
    progress: Math.max(
      0,
      Math.min(100, (Number(job.progress) || 0) * 100),
    ),
    filename: `${job.type || "deletion"} job`,
    retryable: job.status === "failed",
    manifest: [],
    ...(job.errorCode
      ? { error: "The deletion job requires attention." }
      : {}),
  };
}

async function createZipNow(
  albumSnapshot,
  manifest,
  requestedPhotoIds,
) {
  const album = albumSnapshot.data();
  const baseName = safeFilename(album.slug || album.title || albumSnapshot.id);
  const zipName =
    requestedPhotoIds.length > 0
      ? `${baseName}-selected-${manifest.length}.zip`
      : `${baseName}.zip`;
  const manifestHash = crypto
    .createHash("sha256")
    .update(
      JSON.stringify(
        {
          filename: zipName,
          entries: manifest.map((item) => [
            item.id,
            item.generation,
            item.size,
            item.filename,
          ]),
        },
      ),
    )
    .digest("hex")
    .slice(0, 40);
  const destination =
    `album-zips/${albumSnapshot.id}/${manifestHash}.zip`;
  const zipFile = bucket.file(destination);
  let cached = false;

  try {
    const [metadata] = await zipFile.getMetadata();
    cached =
      metadata.metadata?.manifestHash === manifestHash &&
      metadata.metadata?.downloadFilename === zipName;
  } catch (error) {
    const statusCode = Number(error?.code || error?.statusCode || 0);
    if (statusCode !== 404) throw error;
  }

  if (!cached) {
    try {
      await new Promise((resolve, reject) => {
        const output = zipFile.createWriteStream({
          resumable: true,
          preconditionOpts: { ifGenerationMatch: 0 },
          metadata: {
            contentType: "application/zip",
            cacheControl: "private, max-age=0, no-store",
            metadata: {
              manifestHash,
              downloadFilename: zipName,
              expireAt: new Date(Date.now() + PASSCODE_ATTEMPT_TTL_MS).toISOString(),
            },
          },
        });
        const archive = archiver("zip", { store: true });
        let settled = false;
        const complete = () => {
          if (!settled) {
            settled = true;
            resolve();
          }
        };
        const fail = (error) => {
          if (!settled) {
            settled = true;
            reject(error);
          }
        };
        output.on("finish", complete);
        output.on("error", fail);
        archive.on("error", fail);
        archive.on("warning", (error) => {
          if (error?.code === "ENOENT") {
            fail(error);
          } else {
            logger.warn("ZIP archive warning", {
              code: error?.code || "archive-warning",
            });
          }
        });
        archive.pipe(output);
        manifest.forEach((photo, index) => {
          const stream = photo.file.createReadStream();
          stream.on("error", fail);
          archive.append(stream, {
            name: `${String(index + 1).padStart(3, "0")}-${photo.filename}`,
          });
        });
        archive.finalize().catch(fail);
      });
    } catch (error) {
      if (storageErrorStatus(error) !== 412) throw error;
      const [metadata] = await zipFile.getMetadata();
      cached =
        metadata.metadata?.manifestHash === manifestHash &&
        metadata.metadata?.downloadFilename === zipName;
      if (!cached) {
        throw new HttpsError(
          "failed-precondition",
          "A conflicting archive artifact already exists.",
        );
      }
    }
  }

  const artifactExpiresAt = Date.now() + PASSCODE_ATTEMPT_TTL_MS;
  await db.doc(`zipArtifacts/${hashKey(destination)}`).set(
    {
      albumId: albumSnapshot.id,
      storagePath: destination,
      purgeAt: timestampFromMillis(artifactExpiresAt),
      expireAt: timestampFromMillis(
        artifactExpiresAt + 7 * 24 * 60 * 60 * 1000,
      ),
      updatedAt: now(),
    },
    { merge: true },
  );
  const expiresAt = Date.now() + ZIP_URL_MS;
  const url = await signedReadUrl(destination, zipName, ZIP_URL_MS);
  return { url, expiresAt, filename: zipName, cached, zipPath: destination };
}

async function v2CreateAlbumZipHandler(request) {
  const data = objectInput(request.data || {});
  const albumSnapshot = await resolveAlbumSnapshot(data);
  const requestedPhotoIds = idArrayInput(data.photoIds, "photoIds", {
    max: 300,
    optional: true,
  });
  const { caller, access } = await resolveZipAccess(request, albumSnapshot, data);
  if (!access.allowed) throw new HttpsError("permission-denied", "Album access is required.");
  if (!access.capabilities.downloadOriginal) {
    throw new HttpsError("failed-precondition", "Original downloads are disabled for this album.");
  }
  await enforceZipRequestRateLimit(
    request,
    albumSnapshot.id,
    caller,
  );

  const { included, omissions } = await buildZipManifest(
    albumSnapshot,
    access,
    requestedPhotoIds,
  );
  if (!included.length) {
    throw new HttpsError(
      "failed-precondition",
      "None of the requested originals can be downloaded.",
      { omissions },
    );
  }
  const totalBytes = included.reduce((sum, item) => sum + item.size, 0);
  if (included.length > MAX_SYNC_ZIP_PHOTOS || totalBytes > MAX_SYNC_ZIP_BYTES) {
    const job = await createQueuedDownloadJob(
      request,
      caller,
      access,
      albumSnapshot,
      included,
      omissions,
      requestedPhotoIds.length > 0,
    );
    await writeAudit({
      actor: caller,
      action: "album.zip.queued",
      targetType: "album",
      targetId: albumSnapshot.id,
      metadata: { photoCount: included.length, omittedCount: omissions.length },
    });
    return {
      mode: "job",
      accessToken: job.accessToken,
      job: {
        id: job.jobId,
        status: "queued",
        progress: 0,
        retryable: true,
        manifest: [
          ...job.included.map((item) => ({
            photoId: item.photoId,
            filename: item.filename,
            included: true,
          })),
          ...job.omissions.map((item) => ({
            photoId: item.photoId,
            included: false,
            reason: manifestReason(item.reason),
          })),
        ],
      },
    };
  }

  const zip = await createZipNow(albumSnapshot, included, requestedPhotoIds);
  await writeAudit({
    actor: caller,
    action: "album.zip.completed",
    targetType: "album",
    targetId: albumSnapshot.id,
    metadata: { photoCount: included.length, omittedCount: omissions.length, cached: zip.cached },
  });
  return {
    mode: "immediate",
    url: zip.url,
    expiresAt: zip.expiresAt,
    filename: zip.filename,
    cached: zip.cached,
    manifest: [
      ...sanitizedManifest(included).map((item) => ({ ...item, included: true })),
      ...omissions.map((item) => ({
        photoId: item.photoId,
        included: false,
        reason: manifestReason(item.reason),
      })),
    ],
  };
}

async function expireDownloadJob(reference) {
  await reference.set(
    {
      status: "expired",
      zipPath: FieldValue.delete(),
      updatedAt: now(),
    },
    { merge: true },
  );
}

async function rejectCompletedDownloadJob(reference) {
  await expireDownloadJob(reference);
  throw new HttpsError(
    "failed-precondition",
    "This download is no longer authorized.",
  );
}

async function revalidateCompletedDownloadJob(
  reference,
  request,
  caller,
  job,
) {
  const albumId = idInput(job.albumId, "albumId");
  const albumSnapshot = await db.doc(`albums/${albumId}`).get();
  if (!albumSnapshot.exists || albumSnapshot.data().deletedAt) {
    return rejectCompletedDownloadJob(reference);
  }

  const callerIsAdmin = Boolean(caller && ADMIN_ROLES.has(caller.role));
  if (
    !callerIsAdmin &&
    job.requesterUid &&
    request.auth?.uid !== job.requesterUid
  ) {
    return rejectCompletedDownloadJob(reference);
  }

  if (!callerIsAdmin) {
    const authorizationSource =
      typeof job.authorizationSource === "string"
        ? job.authorizationSource
        : "";
    if (authorizationSource === "admin") {
      return rejectCompletedDownloadJob(reference);
    }
    if (authorizationSource === "passcode") {
      if (
        typeof job.passcodeId !== "string" ||
        !/^[A-Za-z0-9_-]{1,128}$/.test(job.passcodeId)
      ) {
        return rejectCompletedDownloadJob(reference);
      }
      const passcode = await db
        .doc(`albums/${albumId}/passcodes/${job.passcodeId}`)
        .get();
      if (!passcode.exists || passcode.data().active !== true) {
        return rejectCompletedDownloadJob(reference);
      }
      if (albumSnapshot.data().downloadsEnabled !== true) {
        return rejectCompletedDownloadJob(reference);
      }
    } else {
      const { access } = await resolveAccess(request, albumSnapshot);
      if (
        !access.allowed ||
        access.capabilities.downloadOriginal !== true
      ) {
        return rejectCompletedDownloadJob(reference);
      }
    }
  }

  const manifest = Array.isArray(job.manifest) ? job.manifest : [];
  if (!manifest.length || manifest.length > 2000) {
    return rejectCompletedDownloadJob(reference);
  }
  const checks = await mapWithConcurrency(manifest, 12, async (item) => {
    let photoId;
    try {
      photoId = idInput(item?.photoId, "photoId");
    } catch {
      return false;
    }
    const photoSnapshot = await db
      .doc(`albums/${albumId}/photos/${photoId}`)
      .get();
    if (!photoSnapshot.exists || photoSnapshot.data().deletedAt) return false;
    if (!callerIsAdmin && photoSnapshot.data().downloadEnabled !== true) {
      return false;
    }
    const original = await resolvePhotoOriginalPath(
      albumId,
      photoId,
      photoSnapshot.data(),
    );
    if (
      !original ||
      original.storagePath !== item.storagePath ||
      !isExactPhotoStoragePath(
        albumId,
        photoId,
        item.storagePath,
        "originals",
      )
    ) {
      return false;
    }
    try {
      const [metadata] = await bucket.file(item.storagePath).getMetadata();
      const currentGeneration = String(metadata.generation || "");
      return Boolean(
        currentGeneration &&
          typeof item.generation === "string" &&
          currentGeneration === item.generation,
      );
    } catch (error) {
      if (Number(error?.code || error?.statusCode || 0) === 404) return false;
      throw error;
    }
  });
  if (checks.some((allowed) => !allowed)) {
    return rejectCompletedDownloadJob(reference);
  }
}

async function v2GetJobHandler(request) {
  const data = objectInput(request.data || {});
  const jobId = idInput(data.jobId, "jobId");
  const type = data.type ? enumInput(data.type, "type", ["download", "deletion"]) : "download";
  const collectionName = type === "deletion" ? "deletionJobs" : "downloadJobs";
  const snapshot = await db.doc(`${collectionName}/${jobId}`).get();
  if (!snapshot.exists) throw new HttpsError("not-found", "Job not found.");
  const job = snapshot.data();
  if (type === "download" && downloadJobExpired(job)) {
    await expireDownloadJob(snapshot.ref);
    throw new HttpsError("failed-precondition", "This download job expired.");
  }
  const caller = await loadCaller(request.auth, { required: false });
  let presentedTokenHash = "";
  const accessToken = data.accessToken || data.jobToken;
  if (type === "download" && accessToken) {
    const token = stringInput(accessToken, "accessToken", { min: 32, max: 128 });
    presentedTokenHash = hashKey(token);
  }
  const authorized =
    type === "deletion"
      ? Boolean(caller && ADMIN_ROLES.has(caller.role))
      : canAccessDownloadJob({
          callerUid: request.auth?.uid || null,
          callerRole: caller?.role || null,
          presentedTokenHash,
          job,
        });
  if (!authorized) {
    throw new HttpsError("permission-denied", "This job is not available to the caller.");
  }
  const result =
    type === "deletion"
      ? deletionJobProjection(snapshot.id, job)
      : downloadJobProjection(snapshot.id, job);
  if (job.status === "completed" && job.zipPath && job.filename) {
    await revalidateCompletedDownloadJob(snapshot.ref, request, caller, job);
    if (!isSafeLeafPath(job.zipPath, `album-zips/${job.albumId}/`)) {
      throw new HttpsError("failed-precondition", "The completed job metadata is invalid.");
    }
    const expiresAt = Date.now() + ZIP_URL_MS;
    result.url = await signedReadUrl(job.zipPath, job.filename, ZIP_URL_MS);
    result.expiresAt = expiresAt;
    result.filename = job.filename;
  }
  return result;
}

exports.v2CreateAlbumZip = callable(ZIP_CALL_OPTIONS, v2CreateAlbumZipHandler);
exports.v2GetJob = callable(CALL_OPTIONS, v2GetJobHandler);

async function authorizeDownloadJob(request, job) {
  if (downloadJobExpired(job)) {
    throw new HttpsError("failed-precondition", "This download job expired.");
  }
  const caller = await loadCaller(request.auth, { required: false });
  const data = objectInput(request.data || {});
  let presentedTokenHash = "";
  const accessToken = data.accessToken || data.jobToken;
  if (accessToken) {
    const token = stringInput(accessToken, "accessToken", { min: 32, max: 128 });
    presentedTokenHash = hashKey(token);
  }
  if (
    canAccessDownloadJob({
      callerUid: request.auth?.uid || null,
      callerRole: caller?.role || null,
      presentedTokenHash,
      job,
    })
  ) {
    return caller;
  }
  throw new HttpsError("permission-denied", "This job is not available to the caller.");
}

async function updateClaimedDownloadJob(
  reference,
  claimToken,
  patch,
  { terminal = false } = {},
) {
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference);
    if (
      !snapshot.exists ||
      !downloadJobClaimStillOwned(snapshot.data(), claimToken)
    ) {
      return false;
    }
    transaction.set(
      reference,
      {
        ...patch,
        ...(terminal
          ? {
              claimToken: FieldValue.delete(),
              leaseExpiresAt: FieldValue.delete(),
            }
          : {}),
      },
      { merge: true },
    );
    return true;
  });
}

async function processDownloadJob(jobId, caller) {
  const reference = db.doc(`downloadJobs/${jobId}`);
  const claim = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference);
    if (!snapshot.exists) {
      throw new HttpsError("not-found", "Download job not found.");
    }
    const job = snapshot.data();
    if (downloadJobExpired(job)) {
      transaction.set(
        reference,
        {
          status: "expired",
          zipPath: FieldValue.delete(),
          claimToken: FieldValue.delete(),
          leaseExpiresAt: FieldValue.delete(),
          updatedAt: now(),
        },
        { merge: true },
      );
      return { claimed: false, status: "expired", expired: true };
    }
    const decision = downloadJobClaimDecision(job);
    if (decision.terminal || decision.reason === "active-lease") {
      return { claimed: false, status: job.status };
    }
    if (!decision.claimable) {
      throw new HttpsError(
        "failed-precondition",
        "This job cannot be processed.",
      );
    }
    const claimToken = crypto.randomBytes(24).toString("base64url");
    transaction.set(
      reference,
      {
        status: "running",
        progress: 0.05,
        attempts: FieldValue.increment(1),
        claimToken,
        leaseExpiresAt: timestampFromMillis(
          Date.now() + DOWNLOAD_JOB_LEASE_MS,
        ),
        errorCode: FieldValue.delete(),
        startedAt: now(),
        updatedAt: now(),
      },
      { merge: true },
    );
    return { claimed: true, status: "running", claimToken, job };
  });
  if (claim.expired) {
    throw new HttpsError("failed-precondition", "This download job expired.");
  }
  if (!claim.claimed) return { jobId, status: claim.status };
  const initial = claim.job;
  const claimToken = claim.claimToken;

  try {
    const albumSnapshot = await db.doc(`albums/${initial.albumId}`).get();
    if (!albumSnapshot.exists || albumSnapshot.data().deletedAt) {
      throw new HttpsError("not-found", "Album not found.");
    }
    const callerIsAdmin =
      Boolean(caller && ADMIN_ROLES.has(caller.role)) ||
      initial.adminAuthorized === true;
    if (!callerIsAdmin && albumSnapshot.data().downloadsEnabled !== true) {
      throw new HttpsError(
        "failed-precondition",
        "Downloads were disabled after this job was queued.",
      );
    }
    const storedManifest = Array.isArray(initial.manifest) ? initial.manifest : [];
    if (!storedManifest.length || storedManifest.length > 2000) {
      throw new HttpsError("failed-precondition", "The queued manifest is invalid.");
    }
    const checked = await mapWithConcurrency(storedManifest, 12, async (item) => {
      const photoId = idInput(item.photoId, "photoId");
      const photoSnapshot = await db
        .doc(`albums/${initial.albumId}/photos/${photoId}`)
        .get();
      if (!photoSnapshot.exists || photoSnapshot.data().deletedAt) {
        return { photoId, omitted: "not-found" };
      }
      if (!callerIsAdmin && photoSnapshot.data().downloadEnabled !== true) {
        return { photoId, omitted: "downloads-disabled" };
      }
      const currentOriginal = await resolvePhotoOriginalPath(
        initial.albumId,
        photoId,
        photoSnapshot.data(),
      );
      if (!currentOriginal || currentOriginal.storagePath !== item.storagePath) {
        return { photoId, omitted: "invalid-original-metadata" };
      }
      const file = bucket.file(item.storagePath);
      try {
        const [metadata] = await file.getMetadata();
        if (item.generation && String(metadata.generation || "") !== item.generation) {
          return { photoId, omitted: "original-changed" };
        }
        return {
          id: photoId,
          file:
            metadata.generation
              ? bucket.file(item.storagePath, {
                  generation: String(metadata.generation),
                })
              : file,
          storagePath: item.storagePath,
          generation: String(metadata.generation || ""),
          size: Number(metadata.size) || 0,
          filename: safeFilename(item.filename || `${photoId}.jpg`),
        };
      } catch (error) {
        if (Number(error?.code || error?.statusCode || 0) === 404) {
          return { photoId, omitted: "original-missing" };
        }
        throw error;
      }
    });
    const manifest = checked.filter((item) => !item.omitted);
    const newOmissions = checked
      .filter((item) => item.omitted)
      .map((item) => ({ photoId: item.photoId, reason: item.omitted }));
    if (!manifest.length) {
      throw new HttpsError("failed-precondition", "No queued originals remain available.");
    }
    if (
      !(await updateClaimedDownloadJob(reference, claimToken, {
        progress: 0.3,
        leaseExpiresAt: timestampFromMillis(
          Date.now() + DOWNLOAD_JOB_LEASE_MS,
        ),
        updatedAt: now(),
      }))
    ) {
      throw new HttpsError(
        "aborted",
        "The archive job lease changed while it was processing.",
      );
    }
    const zip = await createZipNow(
      albumSnapshot,
      manifest,
      initial.selectionRequested ? ["selection"] : [],
    );
    const completed = await updateClaimedDownloadJob(
      reference,
      claimToken,
      {
        status: "completed",
        progress: 1,
        zipPath: zip.zipPath,
        filename: zip.filename,
        manifest: manifest.map((item, index) => ({
          photoId: item.id,
          storagePath: item.storagePath,
          filename: item.filename,
          archiveFilename: `${String(index + 1).padStart(3, "0")}-${item.filename}`,
          size: item.size,
          generation: item.generation,
        })),
        omissions: [...(Array.isArray(initial.omissions) ? initial.omissions : []), ...newOmissions],
        includedCount: manifest.length,
        omittedCount:
          (Array.isArray(initial.omissions) ? initial.omissions.length : 0) + newOmissions.length,
        completedAt: now(),
        updatedAt: now(),
      },
      { terminal: true },
    );
    if (!completed) {
      throw new HttpsError(
        "aborted",
        "The archive job lease changed before completion.",
      );
    }
    await writeAudit({
      actor: caller,
      action: "album.zip-job.completed",
      targetType: "download-job",
      targetId: jobId,
      metadata: { photoCount: manifest.length, omittedCount: newOmissions.length },
    });
    return { jobId, status: "completed", includedCount: manifest.length };
  } catch (error) {
    await updateClaimedDownloadJob(
      reference,
      claimToken,
      {
        status: "failed",
        errorCode: error instanceof HttpsError ? error.code : "internal",
        updatedAt: now(),
      },
      { terminal: true },
    );
    throw error;
  }
}

async function v2ProcessDownloadJobHandler(request) {
  const data = objectInput(request.data || {});
  const jobId = idInput(data.jobId, "jobId");
  const snapshot = await db.doc(`downloadJobs/${jobId}`).get();
  if (!snapshot.exists) {
    throw new HttpsError("not-found", "Download job not found.");
  }
  const caller = await authorizeDownloadJob(request, snapshot.data());
  return processDownloadJob(jobId, caller);
}

exports.v2ProcessDownloadJob = callable(ZIP_CALL_OPTIONS, v2ProcessDownloadJobHandler);
exports.v2ProcessQueuedDownloadJob = onDocumentCreated(
  {
    document: "downloadJobs/{jobId}",
    region: REGION,
    memory: "512MiB",
    timeoutSeconds: 540,
    maxInstances: 1,
    retry: true,
  },
  async (event) => {
    const jobId = event.params.jobId;
    if (!event.data?.exists || event.data.data().status !== "queued") return;
    try {
      await processDownloadJob(jobId, null);
    } catch (error) {
      logger.error("Queued download job failed", {
        jobId,
        code: error?.code || "internal",
        message:
          error instanceof Error
            ? error.message.slice(0, 200)
            : "Unknown error",
      });
      throw error;
    }
  },
);

function validMediaObjectStoragePath(media) {
  const storagePath =
    typeof media?.storagePath === "string" ? media.storagePath : "";
  if (
    media?.kind === "photoOriginal" &&
    typeof media.albumId === "string" &&
    typeof media.photoId === "string"
  ) {
    return isExactPhotoStoragePath(
      media.albumId,
      media.photoId,
      storagePath,
      "originals",
    );
  }
  if (
    media?.kind === "photoDerivative" &&
    typeof media.albumId === "string" &&
    typeof media.photoId === "string"
  ) {
    return isExactPhotoStoragePath(
      media.albumId,
      media.photoId,
      storagePath,
      "previews",
    );
  }
  if (media?.kind === "albumCover" && typeof media.albumId === "string") {
    return isExactCoverStoragePath(media.albumId, storagePath);
  }
  if (
    media?.kind === "homepageFeature" &&
    typeof media.ownerId === "string"
  ) {
    return isSafeLeafPath(
      storagePath,
      `homepageFeature/${media.ownerId}/`,
    );
  }
  if (
    media?.kind === "homepageHighlight" &&
    typeof media.ownerId === "string"
  ) {
    return isSafeLeafPath(
      storagePath,
      `homepageCycle/${media.ownerId}/`,
    );
  }
  return false;
}

async function forEachQueryPage(baseQuery, worker, pageSize = 100) {
  let cursor = null;
  while (true) {
    let query = baseQuery
      .orderBy(FieldPath.documentId())
      .limit(pageSize);
    if (cursor) query = query.startAfter(cursor);
    const snapshot = await query.get();
    if (snapshot.empty) return;
    cursor = snapshot.docs[snapshot.docs.length - 1];
    await worker(snapshot.docs);
    if (snapshot.size < pageSize) return;
  }
}

async function purgeMediaDocument(snapshot) {
  if (!snapshot?.exists) return false;
  const media = snapshot.data();
  if (!validMediaObjectStoragePath(media)) {
    throw new Error("A media object has an invalid purge path.");
  }
  await bucket
    .file(media.storagePath)
    .delete({ ignoreNotFound: true });
  await snapshot.ref.delete();
  return true;
}

async function purgeMediaForAlbum(albumId, photoId = "") {
  let purged = 0;
  await forEachQueryPage(
    db.collection("mediaObjects").where("albumId", "==", albumId),
    async (documents) => {
      for (const document of documents) {
        if (photoId && document.data().photoId !== photoId) continue;
        if (await purgeMediaDocument(document)) purged += 1;
      }
    },
  );
  return purged;
}

async function deleteStoragePrefix(prefix) {
  if (
    typeof prefix !== "string" ||
    !prefix ||
    prefix.startsWith("/") ||
    prefix.includes("\\") ||
    prefix.includes("..")
  ) {
    throw new Error("A deletion job contains an invalid Storage prefix.");
  }
  await bucket.deleteFiles({ prefix, force: true });
}

async function expireAlbumDownloadJobs(albumId) {
  await forEachQueryPage(
    db.collection("downloadJobs").where("albumId", "==", albumId),
    async (documents) => {
      const batch = db.batch();
      documents.forEach((document) => {
        batch.set(
          document.ref,
          {
            status: "expired",
            zipPath: FieldValue.delete(),
            updatedAt: now(),
            expireAt: timestampFromMillis(Date.now() + PASSCODE_ATTEMPT_TTL_MS),
          },
          { merge: true },
        );
      });
      await batch.commit();
    },
  );
}

async function removeAlbumAssignments(albumId) {
  await forEachQueryPage(
    db
      .collection("users")
      .where("allowedAlbumIds", "array-contains", albumId),
    async (documents) => {
      const batch = db.batch();
      documents.forEach((document) => {
        batch.set(
          document.ref,
          {
            allowedAlbumIds: FieldValue.arrayRemove(albumId),
            updatedAt: now(),
          },
          { merge: true },
        );
      });
      await batch.commit();
    },
  );
  await forEachQueryPage(
    db.collectionGroup("grants").where("targetId", "==", albumId),
    async (documents) => {
      const batch = db.batch();
      const albumGrants = documents.filter(
        (document) => document.data().type === "album",
      );
      albumGrants.forEach((document) => batch.delete(document.ref));
      if (albumGrants.length) await batch.commit();
    },
  );
}

function deletedLongEnough(document, eligibleAt) {
  return retentionDecision({
    deletedAt: document?.deletedAt,
    eligibleAt,
    retentionMs: SOFT_DELETE_MS,
  }).eligible;
}

function assertRestoreAvailable(target, job) {
  if (
    target?.deletionState === "restoring" &&
    (!job || job.status === "restoring")
  ) return;
  if (
    target?.deletionState === "disabling" &&
    job?.status === "auth-disable-pending"
  ) return;
  const decision = restoreEligibility({
    target,
    job,
    retentionMs: SOFT_DELETE_MS,
  });
  if (
    decision.restorable ||
    (decision.idempotent && target?.disabled === true)
  ) return;
  throw new HttpsError(
    "failed-precondition",
    decision.reason === "retention-expired"
      ? "The recovery window has expired."
      : "Permanent deletion has started and this item can no longer be restored.",
  );
}

function canCancelDeletionJob(job) {
  return Boolean(
    job &&
      [
        "waiting-retention",
        "queued",
        "failed",
        "restoring",
        "auth-disable-pending",
      ].includes(
        job.status,
      ),
  );
}

function deletionTarget(job) {
  if (job.type === "media-purge") {
    const mediaId = idInput(job.mediaId, "mediaId");
    return { reference: db.doc(`mediaObjects/${mediaId}`), mediaId };
  }
  if (job.type === "user-purge") {
    const uid = idInput(job.userId, "userId");
    return { reference: db.doc(`users/${uid}`), uid };
  }
  if (job.type === "photo-purge") {
    const albumId = idInput(job.albumId, "albumId");
    const photoId = idInput(job.photoId, "photoId");
    return {
      reference: db.doc(`albums/${albumId}/photos/${photoId}`),
      albumId,
      photoId,
    };
  }
  if (job.type === "homepage-media-purge") {
    const type = enumInput(job.homepageMediaType, "homepageMediaType", [
      "feature",
      "highlight",
    ]);
    const mediaId = idInput(job.mediaId, "mediaId");
    return {
      reference:
        type === "feature"
          ? db.doc("homepageFeatureImages/primary")
          : db.doc(`homepageCycleImages/${mediaId}`),
      type,
      mediaId,
    };
  }
  if (job.type === "album-purge") {
    const albumId = idInput(job.albumId, "albumId");
    return { reference: db.doc(`albums/${albumId}`), albumId };
  }
  throw new Error("The deletion job type is not supported.");
}

async function claimDeletionTarget(jobReference, job, claimToken) {
  const target = deletionTarget(job);
  const claim = await db.runTransaction(async (transaction) => {
    const [currentJob, currentTarget] = await Promise.all([
      transaction.get(jobReference),
      transaction.get(target.reference),
    ]);
    if (
      !currentJob.exists ||
      currentJob.data().status !== "running" ||
      currentJob.data().claimToken !== claimToken
    ) {
      return { claimed: false, reason: "lease-lost" };
    }
    if (!currentTarget.exists) {
      return { claimed: true, missing: true };
    }
    const targetData = currentTarget.data();
    if (job.type === "user-purge" && targetData.role === "owner") {
      return { claimed: false, reason: "owner-protected" };
    }
    if (!targetData.deletedAt) {
      return { claimed: false, reason: "restored" };
    }
    if (!deletedLongEnough(targetData, job.eligibleAt)) {
      return {
        claimed: false,
        reason: "retention",
        eligibleAt: timestampFromMillis(
          timestampMillis(targetData.deletedAt) + SOFT_DELETE_MS,
        ),
      };
    }
    if (
      targetData.deletionState === "purging" &&
      targetData.purgeJobId &&
      targetData.purgeJobId !== jobReference.id
    ) {
      throw new HttpsError(
        "aborted",
        "The target is already claimed by another deletion job.",
      );
    }
    transaction.set(
      target.reference,
      {
        deletionState: "purging",
        purgeJobId: jobReference.id,
        purgeClaimToken: claimToken,
        purgeClaimedAt: now(),
        updatedAt: now(),
      },
      { merge: true },
    );
    return { claimed: true, missing: false };
  });
  if (!claim.claimed || claim.missing) return { ...target, ...claim };
  const snapshot = await target.reference.get();
  if (
    !snapshot.exists ||
    snapshot.data().deletionState !== "purging" ||
    snapshot.data().purgeJobId !== jobReference.id ||
    snapshot.data().purgeClaimToken !== claimToken
  ) {
    throw new HttpsError("aborted", "The deletion target claim was lost.");
  }
  return { ...target, ...claim, snapshot };
}

async function assertCurrentDeletionClaim(
  jobReference,
  target,
  claimToken,
) {
  const [jobSnapshot, targetSnapshot] = await Promise.all([
    jobReference.get(),
    target.reference.get(),
  ]);
  const decision = validateTargetPurgeClaim({
    jobId: jobReference.id,
    claimToken,
    job: jobSnapshot.exists ? jobSnapshot.data() : null,
    target: targetSnapshot.exists ? targetSnapshot.data() : null,
    retentionMs: SOFT_DELETE_MS,
  });
  if (!decision.valid) {
    throw new HttpsError(
      "aborted",
      "The deletion claim is no longer valid.",
    );
  }
  return targetSnapshot;
}

async function performDeletionJob(
  jobReference,
  job,
  target,
  claimToken,
) {
  if (target.missing) return { cancelled: false, purged: 0 };
  target.snapshot = await assertCurrentDeletionClaim(
    jobReference,
    target,
    claimToken,
  );
  if (job.type === "media-purge") {
    return {
      cancelled: false,
      purged: (await purgeMediaDocument(target.snapshot)) ? 1 : 0,
    };
  }

  if (job.type === "user-purge") {
    try {
      await auth.deleteUser(target.uid);
    } catch (error) {
      if (error?.code !== "auth/user-not-found") throw error;
    }
    await db.recursiveDelete(target.reference);
    return { cancelled: false, purged: 1 };
  }

  if (job.type === "photo-purge") {
    const purged = await purgeMediaForAlbum(target.albumId, target.photoId);
    await deleteStoragePrefix(
      `albums/${target.albumId}/photos/${target.photoId}/`,
    );
    await db.recursiveDelete(target.reference);
    return { cancelled: false, purged: purged + 1 };
  }

  if (job.type === "homepage-media-purge") {
    let purged = 0;
    const linkedMediaId = target.snapshot.data().mediaId;
    if (
      typeof linkedMediaId === "string" &&
      /^[A-Za-z0-9_-]{1,128}$/.test(linkedMediaId)
    ) {
      const linkedMedia = await db.doc(`mediaObjects/${linkedMediaId}`).get();
      if (linkedMedia.exists && await purgeMediaDocument(linkedMedia)) {
        purged += 1;
      }
    }
    await deleteStoragePrefix(
      target.type === "feature"
        ? "homepageFeature/primary/"
        : `homepageCycle/${target.mediaId}/`,
    );
    await db.recursiveDelete(target.reference);
    return { cancelled: false, purged: purged + 1 };
  }

  if (job.type === "album-purge") {
    const purged = await purgeMediaForAlbum(target.albumId);
    await Promise.all([
      deleteStoragePrefix(`albums/${target.albumId}/`),
      deleteStoragePrefix(`album-zips/${target.albumId}/`),
      expireAlbumDownloadJobs(target.albumId),
      removeAlbumAssignments(target.albumId),
    ]);
    await db.recursiveDelete(target.reference);
    return { cancelled: false, purged: purged + 1 };
  }

  throw new Error("The deletion job type is not supported.");
}

async function processDeletionJob(jobId, actor = null) {
  const reference = db.doc(`deletionJobs/${idInput(jobId, "jobId")}`);
  const claim = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference);
    if (!snapshot.exists) {
      throw new HttpsError("not-found", "Deletion job not found.");
    }
    const job = snapshot.data();
    const decision = deletionClaimDecision(job);
    if (decision.terminal) {
      return { claimed: false, status: job.status, job };
    }
    if (decision.reason === "waiting-retention") {
      return { claimed: false, status: "waiting-retention", job };
    }
    if (decision.reason === "active-lease") {
      return { claimed: false, status: "running", job };
    }
    if (!decision.claimable) {
      throw new HttpsError(
        "failed-precondition",
        "This deletion job cannot be processed.",
      );
    }
    const claimToken = crypto.randomBytes(24).toString("base64url");
    transaction.set(
      reference,
      {
        status: "running",
        progress: 0.05,
        attempts: FieldValue.increment(1),
        claimToken,
        leaseExpiresAt: timestampFromMillis(Date.now() + DELETION_LEASE_MS),
        errorCode: FieldValue.delete(),
        startedAt: now(),
        updatedAt: now(),
      },
      { merge: true },
    );
    return {
      claimed: true,
      status: "running",
      claimToken,
      job: { ...job, claimToken },
    };
  });
  if (!claim.claimed) {
    return { jobId: reference.id, status: claim.status };
  }

  try {
    const target = await claimDeletionTarget(
      reference,
      claim.job,
      claim.claimToken,
    );
    if (!target.claimed) {
      const status =
        target.reason === "retention"
          ? "waiting-retention"
          : "cancelled";
      await db.runTransaction(async (transaction) => {
        const current = await transaction.get(reference);
        if (
          !current.exists ||
          current.data().claimToken !== claim.claimToken
        ) {
          return;
        }
        transaction.set(
          reference,
          {
            status,
            progress: 0,
            claimToken: FieldValue.delete(),
            leaseExpiresAt: FieldValue.delete(),
            ...(target.eligibleAt ? { eligibleAt: target.eligibleAt } : {}),
            completedAt: status === "cancelled" ? now() : FieldValue.delete(),
            updatedAt: now(),
          },
          { merge: true },
        );
      });
      return { jobId: reference.id, status };
    }
    const result = await performDeletionJob(
      reference,
      claim.job,
      target,
      claim.claimToken,
    );
    const status = result.cancelled ? "cancelled" : "completed";
    const completed = await db.runTransaction(async (transaction) => {
      const current = await transaction.get(reference);
      if (
        !current.exists ||
        current.data().claimToken !== claim.claimToken
      ) {
        return false;
      }
      transaction.set(
        reference,
        {
          status,
          progress: result.cancelled ? 0 : 1,
          purgedResources: result.purged,
          claimToken: FieldValue.delete(),
          leaseExpiresAt: FieldValue.delete(),
          completedAt: now(),
          updatedAt: now(),
          expireAt: timestampFromMillis(Date.now() + AUDIT_RETENTION_MS),
        },
        { merge: true },
      );
      return true;
    });
    if (!completed) {
      return { jobId: reference.id, status: "lease-lost" };
    }
    await writeAudit({
      actor: actor || { uid: "system", role: "system" },
      action:
        status === "completed"
          ? "deletion-job.completed"
          : "deletion-job.cancelled",
      targetType: "deletion-job",
      targetId: reference.id,
      metadata: { jobType: claim.job.type, purgedResources: result.purged },
    });
    return {
      jobId: reference.id,
      status,
      purgedResources: result.purged,
    };
  } catch (error) {
    await db.runTransaction(async (transaction) => {
      const current = await transaction.get(reference);
      if (
        !current.exists ||
        current.data().claimToken !== claim.claimToken
      ) {
        return;
      }
      transaction.set(
        reference,
        {
          status: "failed",
          errorCode:
            error instanceof HttpsError ? error.code : "purge-failed",
          claimToken: FieldValue.delete(),
          leaseExpiresAt: FieldValue.delete(),
          failedAt: now(),
          updatedAt: now(),
        },
        { merge: true },
      );
    });
    await writeAudit({
      actor: actor || { uid: "system", role: "system" },
      action: "deletion-job.failed",
      targetType: "deletion-job",
      targetId: reference.id,
      outcome: "failure",
      metadata: { jobType: claim.job.type },
    });
    throw error;
  }
}

async function v2RetryDeletionJobHandler(request) {
  const caller = await requireAdmin(request);
  const data = objectInput(request.data || {});
  return processDeletionJob(idInput(data.jobId, "jobId"), caller);
}

exports.v2RetryDeletionJob = callable(
  {
    ...CALL_OPTIONS,
    memory: DELETION_WORKER_OPTIONS.memory,
    timeoutSeconds: DELETION_WORKER_OPTIONS.timeoutSeconds,
    maxInstances: DELETION_WORKER_OPTIONS.maxInstances,
  },
  v2RetryDeletionJobHandler,
);

exports.v2ProcessDeletionJobs = onSchedule(
  {
    ...DELETION_WORKER_OPTIONS,
    schedule: "every 24 hours",
    retryCount: 1,
  },
  async () => {
    const currentTime = Timestamp.now();
    const ready = await db
      .collection("deletionJobs")
      .where("status", "in", ["waiting-retention", "failed"])
      .where("eligibleAt", "<=", currentTime)
      .orderBy("eligibleAt")
      .limit(20)
      .get();
    const stale = await db
      .collection("deletionJobs")
      .where("status", "==", "running")
      .where("leaseExpiresAt", "<=", currentTime)
      .orderBy("leaseExpiresAt")
      .limit(5)
      .get();
    for (const job of [...ready.docs, ...stale.docs]) {
      try {
        await processDeletionJob(job.id);
      } catch (error) {
        logger.error("Deletion job failed", {
          jobId: job.id,
          code: error?.code || "purge-failed",
        });
      }
    }
  },
);

exports.v2CleanupZipArtifacts = onSchedule(
  {
    region: REGION,
    memory: "256MiB",
    timeoutSeconds: 300,
    maxInstances: 1,
    schedule: "every 60 minutes",
    retryCount: 1,
  },
  async () => {
    const artifacts = await db
      .collection("zipArtifacts")
      .where("purgeAt", "<=", Timestamp.now())
      .orderBy("purgeAt")
      .limit(100)
      .get();
    for (const artifactSnapshot of artifacts.docs) {
      const artifact = artifactSnapshot.data();
      const albumId =
        typeof artifact.albumId === "string" ? artifact.albumId : "";
      const storagePath =
        typeof artifact.storagePath === "string"
          ? artifact.storagePath
          : "";
      if (
        !/^[A-Za-z0-9_-]{1,128}$/.test(albumId) ||
        !isSafeLeafPath(storagePath, `album-zips/${albumId}/`)
      ) {
        logger.error("Skipped an invalid ZIP artifact cleanup path", {
          artifactId: artifactSnapshot.id,
        });
        await artifactSnapshot.ref.delete();
        continue;
      }
      await bucket.file(storagePath).delete({ ignoreNotFound: true });
      await artifactSnapshot.ref.delete();
    }
  },
);

function validUploadSessionTargetPath(session) {
  if (
    session?.assetClass === "photo" &&
    typeof session.albumId === "string" &&
    typeof session.photoId === "string"
  ) {
    return isExactPhotoStoragePath(
      session.albumId,
      session.photoId,
      session.storagePath,
      session.variant === "preview" ? "previews" : "originals",
    );
  }
  if (
    session?.assetClass === "cover" &&
    typeof session.albumId === "string"
  ) {
    return isExactCoverStoragePath(
      session.albumId,
      session.storagePath,
    );
  }
  if (session?.assetClass === "feature") {
    return isSafeLeafPath(
      session.storagePath,
      "homepageFeature/primary/",
    );
  }
  if (
    session?.assetClass === "highlight" &&
    typeof session.mediaId === "string"
  ) {
    return isSafeLeafPath(
      session.storagePath,
      `homepageCycle/${session.mediaId}/`,
    );
  }
  return false;
}

function storageErrorStatus(error) {
  return Number(error?.code || error?.statusCode || 0);
}

async function fileMetadataOrNull(file) {
  try {
    const [metadata] = await file.getMetadata();
    return metadata;
  } catch (error) {
    if (storageErrorStatus(error) === 404) return null;
    throw error;
  }
}

async function claimUploadSessionCleanup(reference) {
  const cleanupClaimToken = crypto.randomBytes(24).toString("base64url");
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference);
    if (!snapshot.exists) {
      return { claimed: false, reason: "missing" };
    }
    const session = snapshot.data();
    const decision = uploadCleanupClaimDecision(session);
    if (!decision.claimable) {
      if (decision.deferUntil) {
        transaction.set(
          reference,
          {
            cleanupAt: timestampFromMillis(
              decision.deferUntil + 30 * 1000,
            ),
          },
          { merge: true },
        );
      }
      return { claimed: false, reason: decision.reason };
    }
    const cleanupLeaseExpiresAt = Date.now() + UPLOAD_CLEANUP_LEASE_MS;
    transaction.set(
      reference,
      {
        status: "cleaning",
        cleanupSourceStatus: decision.sourceStatus,
        cleanupDeleteTarget: decision.deleteTarget,
        cleanupClaimToken,
        cleanupClaimedAt: now(),
        cleanupLeaseExpiresAt: timestampFromMillis(cleanupLeaseExpiresAt),
        cleanupAt: timestampFromMillis(cleanupLeaseExpiresAt),
      },
      { merge: true },
    );
    return {
      claimed: true,
      cleanupClaimToken,
      session: {
        ...session,
        status: "cleaning",
        cleanupSourceStatus: decision.sourceStatus,
        cleanupDeleteTarget: decision.deleteTarget,
      },
    };
  });
}

async function assertCurrentUploadCleanupClaim(reference, cleanupClaimToken) {
  const snapshot = await reference.get();
  const cleanupLeaseExpiresAt = snapshot.exists
    ? timestampMillis(snapshot.data().cleanupLeaseExpiresAt)
    : undefined;
  if (
    !snapshot.exists ||
    snapshot.data().status !== "cleaning" ||
    snapshot.data().cleanupClaimToken !== cleanupClaimToken ||
    !cleanupLeaseExpiresAt ||
    cleanupLeaseExpiresAt <= Date.now()
  ) {
    throw new HttpsError(
      "aborted",
      "The upload cleanup claim is no longer active.",
    );
  }
  return snapshot.data();
}

async function deleteUploadObjectForCleanup({
  reference,
  cleanupClaimToken,
  sessionId,
  storagePath,
  expectedGeneration = "",
}) {
  const file = bucket.file(storagePath);
  const metadata = await fileMetadataOrNull(file);
  if (!metadata) return false;
  if (metadata.metadata?.uploadSession !== sessionId) {
    logger.error("Skipped mismatched upload-session object metadata", {
      sessionId,
      storagePath,
    });
    return false;
  }
  const generation = String(metadata.generation || "");
  if (
    expectedGeneration &&
    generation &&
    String(expectedGeneration) !== generation
  ) {
    logger.warn("Upload cleanup observed a newer owned object generation", {
      sessionId,
      storagePath,
    });
  }
  if (!generation) {
    throw new HttpsError(
      "aborted",
      "The upload-session object has no safe cleanup generation.",
    );
  }
  await assertCurrentUploadCleanupClaim(reference, cleanupClaimToken);
  try {
    await bucket
      .file(storagePath, {
        preconditionOpts: { ifGenerationMatch: generation },
      })
      .delete({ ignoreNotFound: true });
    return true;
  } catch (error) {
    if (storageErrorStatus(error) === 404) return false;
    if (storageErrorStatus(error) === 412) {
      throw new HttpsError(
        "aborted",
        "The upload-session object changed during cleanup.",
      );
    }
    throw error;
  }
}

exports.v2CleanupUploadSessions = onSchedule(
  {
    region: REGION,
    memory: "256MiB",
    timeoutSeconds: 300,
    maxInstances: 1,
    schedule: "every 60 minutes",
    retryCount: 1,
  },
  async () => {
    const sessions = await db
      .collection("_security/uploadSessions/sessions")
      .where("cleanupAt", "<=", Timestamp.now())
      .orderBy("cleanupAt")
      .limit(100)
      .get();
    for (const sessionSnapshot of sessions.docs) {
      const cleanup = await claimUploadSessionCleanup(sessionSnapshot.ref);
      if (!cleanup.claimed) continue;
      const session = cleanup.session;
      const expectedUploadPath = `upload-staging/${sessionSnapshot.id}/source`;
      try {
        if (session.uploadPath === expectedUploadPath) {
          await deleteUploadObjectForCleanup({
            reference: sessionSnapshot.ref,
            cleanupClaimToken: cleanup.cleanupClaimToken,
            sessionId: sessionSnapshot.id,
            storagePath: expectedUploadPath,
            expectedGeneration:
              session.stagingGeneration || session.sanitizedGeneration || "",
          });
        } else if (session.uploadPath) {
          logger.error("Skipped an invalid upload-session staging path", {
            sessionId: sessionSnapshot.id,
          });
        }
        if (
          session.cleanupDeleteTarget === true &&
          validUploadSessionTargetPath(session)
        ) {
          await deleteUploadObjectForCleanup({
            reference: sessionSnapshot.ref,
            cleanupClaimToken: cleanup.cleanupClaimToken,
            sessionId: sessionSnapshot.id,
            storagePath: session.storagePath,
            expectedGeneration: session.promotedGeneration || "",
          });
        }
        await db.runTransaction(async (transaction) => {
          const current = await transaction.get(sessionSnapshot.ref);
          if (
            !current.exists ||
            current.data().status !== "cleaning" ||
            current.data().cleanupClaimToken !== cleanup.cleanupClaimToken
          ) {
            return;
          }
          transaction.delete(sessionSnapshot.ref);
        });
      } catch (error) {
        logger.error("Upload-session cleanup attempt failed", {
          sessionId: sessionSnapshot.id,
          code: error?.code || "cleanup-failed",
        });
      }
    }
  },
);

function normalizeRolePayload(data) {
  const role = enumInput(data.role, "role", ["admin", "trusted", "limited"]);
  let grantAlbumIds = [];
  let grantCategoryIds = [];
  let grantAllAccess = false;
  if (data.grants !== undefined) {
    if (!Array.isArray(data.grants) || data.grants.length > 150) {
      throw new InputError("grants must be an array of at most 150 items.", "grants");
    }
    data.grants.forEach((grant, index) => {
      if (!grant || typeof grant !== "object" || Array.isArray(grant)) {
        throw new InputError(`grants[${index}] must be an object.`, "grants");
      }
      const type = enumInput(grant.type, `grants[${index}].type`, [
        "album",
        "category",
        "global",
      ]);
      if (type === "global") {
        grantAllAccess = true;
      } else {
        const resourceId = idInput(grant.resourceId, `grants[${index}].resourceId`);
        if (type === "album") grantAlbumIds.push(resourceId);
        else grantCategoryIds.push(resourceId);
      }
    });
  }
  const allowedAlbumIds = idArrayInput(
    data.grants !== undefined ? grantAlbumIds : data.allowedAlbumIds,
    "allowedAlbumIds",
    {
    max: 100,
    optional: true,
    },
  );
  const allowedCategoryIds = idArrayInput(
    data.grants !== undefined ? grantCategoryIds : data.allowedCategoryIds,
    "allowedCategoryIds",
    {
    max: 100,
    optional: true,
    },
  );
  if (allowedAlbumIds.length + allowedCategoryIds.length > 150) {
    throw new InputError("A profile may contain at most 150 explicit grants.");
  }
  if (role === "admin") {
    return { role, allAccess: true, allowedAlbumIds: [], allowedCategoryIds: [] };
  }
  if (role === "limited") {
    if (grantAllAccess || allowedCategoryIds.length) {
      throw new InputError("Limited users may only receive album grants.", "grants");
    }
    return { role, allAccess: false, allowedAlbumIds, allowedCategoryIds: [] };
  }
  return {
    role,
    allAccess:
      data.grants !== undefined
        ? grantAllAccess
        : booleanInput(data.allAccess, "allAccess", false),
    allowedAlbumIds,
    allowedCategoryIds,
  };
}

function idempotencyHash(data, caller, operation) {
  if (!data.idempotencyKey) return "";
  const key = stringInput(data.idempotencyKey, "idempotencyKey", {
    min: 8,
    max: 128,
    trim: false,
  });
  return hashKey(`${caller.uid}:${operation}:${key}`);
}

function requireCreationKey(hash, field = "idempotencyKey") {
  if (!hash) {
    throw new InputError(
      `${field} is required for retry-safe create operations.`,
      field,
    );
  }
  return hash;
}

function creationRequestHash(operation, payload) {
  return hashKey(`${operation}:${JSON.stringify(payload)}`);
}

function creationLedgerReference(creationKeyHash) {
  return db.doc(
    `_security/idempotency/requests/${idInput(
      creationKeyHash,
      "creationKeyHash",
    )}`,
  );
}

function creationLedgerMatches(
  ledger,
  { operation, actorUid, requestHash, targetType, targetId },
) {
  return (
    ledger?.operation === operation &&
    ledger?.actorUid === actorUid &&
    ledger?.requestHash === requestHash &&
    ledger?.targetType === targetType &&
    ledger?.targetId === targetId
  );
}

async function reserveCreationLedger({
  creationKeyHash,
  operation,
  actorUid,
  requestHash,
  targetType,
  targetId,
}) {
  if (!creationKeyHash) return { state: "untracked" };
  const reference = creationLedgerReference(creationKeyHash);
  const identity = {
    operation,
    actorUid,
    requestHash,
    targetType,
    targetId,
  };
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference);
    if (snapshot.exists) {
      if (!creationLedgerMatches(snapshot.data(), identity)) {
        throw new HttpsError(
          "failed-precondition",
          "This create request key was already used for a different operation.",
        );
      }
      return { state: snapshot.data().state || "reserved", reference };
    }
    transaction.create(reference, {
      schemaVersion: 2,
      ...identity,
      state: "reserved",
      createdAt: now(),
      updatedAt: now(),
    });
    return { state: "reserved", reference };
  });
}

async function completeCreationLedger(creationKeyHash) {
  if (!creationKeyHash) return;
  await creationLedgerReference(creationKeyHash).set(
    {
      state: "completed",
      completedAt: now(),
      updatedAt: now(),
    },
    { merge: true },
  );
}

function tombstoneCreationLedgerInBatch(
  batch,
  creationKeyHash,
  actorUid,
  reason,
) {
  if (!creationKeyHash) return;
  batch.set(
    creationLedgerReference(creationKeyHash),
    {
      state: "tombstoned",
      tombstonedAt: now(),
      tombstonedBy: actorUid || null,
      tombstoneReason: String(reason || "resource-deleted").slice(0, 80),
      updatedAt: now(),
    },
    { merge: true },
  );
}

function restoreCreationLedgerInBatch(batch, creationKeyHash) {
  if (!creationKeyHash) return;
  batch.set(
    creationLedgerReference(creationKeyHash),
    {
      state: "completed",
      tombstonedAt: FieldValue.delete(),
      tombstonedBy: FieldValue.delete(),
      tombstoneReason: FieldValue.delete(),
      updatedAt: now(),
    },
    { merge: true },
  );
}

function categorySlugReference(slug) {
  return db.doc(
    `_security/categorySlugs/reservations/${hashKey(slug)}`,
  );
}

async function syncGrantDocuments(
  uid,
  payload,
  actor,
  { profilePayload = null } = {},
) {
  const collection = db.collection(`users/${uid}/grants`);
  const profileReference = db.doc(`users/${uid}`);
  const albumReferences = payload.allowedAlbumIds.map((albumId) =>
    db.doc(`albums/${albumId}`),
  );
  const categoryReferences = payload.allowedCategoryIds.map((categoryId) =>
    db.doc(`categories/${categoryId}`),
  );
  const grantsVersion = crypto.randomBytes(18).toString("base64url");
  await db.runTransaction(async (transaction) => {
    const [profileSnapshot, existing, targetSnapshots] = await Promise.all([
      transaction.get(profileReference),
      transaction.get(collection.limit(251)),
      albumReferences.length || categoryReferences.length
        ? transaction.getAll(...albumReferences, ...categoryReferences)
        : Promise.resolve([]),
    ]);
    if (existing.size > 250) {
      throw new HttpsError(
        "resource-exhausted",
        "This account has too many grant records to update safely.",
      );
    }
    if (!profilePayload && !profileSnapshot.exists) {
      throw new HttpsError("not-found", "User profile not found.");
    }
    const albumSnapshots = targetSnapshots.slice(0, albumReferences.length);
    const categorySnapshots = targetSnapshots.slice(albumReferences.length);
    const invalidAlbums = albumSnapshots.filter(
      (snapshot) => !snapshot.exists || snapshot.data().deletedAt,
    );
    const invalidCategories = categorySnapshots.filter(
      (snapshot) =>
        !snapshot.exists ||
        !categoryAcceptsReferences(snapshot.data()),
    );
    if (invalidAlbums.length || invalidCategories.length) {
      throw new HttpsError(
        "failed-precondition",
        "Every account grant must target an active album or category.",
        {
          invalidAlbumCount: invalidAlbums.length,
          invalidCategoryCount: invalidCategories.length,
        },
      );
    }
    if (profilePayload) {
      transaction.set(
        profileReference,
        { ...profilePayload, grantsVersion },
        { merge: true },
      );
    } else {
      transaction.set(
        profileReference,
        { grantsVersion, updatedAt: now() },
        { merge: true },
      );
    }
    existing.docs.forEach((snapshot) =>
      transaction.delete(snapshot.ref),
    );
    const base = {
      active: true,
      grantsVersion,
      createdBy: actor.uid,
      createdAt: now(),
      updatedAt: now(),
    };
    if (payload.role === "trusted" && payload.allAccess) {
      transaction.set(
        collection.doc("global"),
        { ...base, type: "global" },
      );
    }
    payload.allowedAlbumIds.forEach((albumId) => {
      transaction.set(
        collection.doc(`album_${hashKey(albumId).slice(0, 32)}`),
        {
          ...base,
          type: "album",
          targetId: albumId,
        },
      );
    });
    payload.allowedCategoryIds.forEach((categoryId) => {
      transaction.set(
        collection.doc(`category_${hashKey(categoryId).slice(0, 32)}`),
        {
          ...base,
          type: "category",
          targetId: categoryId,
        },
      );
    });
  });
}

async function managedUserReplayResult({
  uid,
  email,
  displayName,
  creationKeyHash,
  creationRequestHashValue,
}) {
  let existingAuth;
  try {
    existingAuth = await auth.getUser(uid);
  } catch (error) {
    if (error?.code === "auth/user-not-found") {
      throw new HttpsError(
        "failed-precondition",
        "This managed-user create request already completed and cannot recreate a removed account.",
      );
    }
    throw error;
  }
  const existingProfile = await db.doc(`users/${uid}`).get();
  if (
    !existingProfile.exists ||
    existingProfile.data().creationKeyHash !== creationKeyHash ||
    existingProfile.data().creationRequestHash !==
      creationRequestHashValue
  ) {
    throw new HttpsError(
      "failed-precondition",
      "This create request key no longer matches the managed account profile.",
    );
  }
  if (
    existingAuth.email?.toLowerCase() !== email ||
    existingAuth.displayName !== displayName
  ) {
    throw new HttpsError(
      "failed-precondition",
      "This create request key no longer matches the managed Auth account.",
    );
  }
  if (
    existingAuth.disabled ||
    existingProfile.data().active === false ||
    existingProfile.data().disabled === true ||
    existingProfile.data().deletedAt
  ) {
    throw new HttpsError(
      "failed-precondition",
      "This account is disabled or recoverable. Restore it instead of replaying its create request.",
    );
  }
  return {
    uid,
    invitationPending:
      existingProfile.data().invitationPending === true,
    delivery:
      existingProfile.data().invitationPending === true
        ? "password-setup-required"
        : "legacy-temporary-password",
    idempotentReplay: true,
  };
}

async function createManagedUserHandler(
  request,
  {
    allowLegacyPassword = false,
    requireIdempotency = false,
  } = {},
) {
  const caller = await requireAdmin(request);
  const data = objectInput(request.data || {});
  const email = normalizeEmail(data.email);
  const displayName = stringInput(data.displayName || email, "displayName", {
    min: 1,
    max: 120,
  });
  const rolePayload = normalizeRolePayload(data);
  if (rolePayload.role === "admin" && caller.role !== "owner") {
    throw new HttpsError("permission-denied", "Only the owner may create administrators.");
  }
  const suppliedPassword =
    allowLegacyPassword && data.password
      ? stringInput(data.password, "password", { min: 12, max: 128, trim: false })
      : "";
  const password = suppliedPassword || crypto.randomBytes(36).toString("base64url");
  const creationKeyHash = idempotencyHash(data, caller, "user.create");
  if (requireIdempotency) requireCreationKey(creationKeyHash);
  const creationRequestHashValue = creationRequestHash("user.create", {
    email,
    displayName,
    role: rolePayload.role,
    allAccess: rolePayload.allAccess,
    allowedAlbumIds: [...rolePayload.allowedAlbumIds].sort(),
    allowedCategoryIds: [...rolePayload.allowedCategoryIds].sort(),
  });
  const deterministicUid = creationKeyHash
    ? `v2_${creationKeyHash.slice(0, 48)}`
    : "";
  const creationLedger = await reserveCreationLedger({
    creationKeyHash,
    operation: "user.create",
    actorUid: caller.uid,
    requestHash: creationRequestHashValue,
    targetType: "user",
    targetId: deterministicUid,
  });
  if (creationLedger.state === "tombstoned") {
    throw new HttpsError(
      "failed-precondition",
      "This managed-user create request was retired. Restore the account instead of replaying its create request.",
    );
  }
  if (creationLedger.state === "completed") {
    return managedUserReplayResult({
      uid: deterministicUid,
      email,
      displayName,
      creationKeyHash,
      creationRequestHashValue,
    });
  }
  const profilePayload = {
    schemaVersion: 2,
    email,
    displayName,
    ...rolePayload,
    invitationPending: !suppliedPassword,
    disabled: false,
    active: true,
    createdAt: now(),
    updatedAt: now(),
    createdBy: caller.uid,
    ...(creationKeyHash
      ? {
          creationKeyHash,
          creationRequestHash: creationRequestHashValue,
        }
      : {}),
  };
  let userRecord;
  try {
    userRecord = await auth.createUser({
      ...(deterministicUid ? { uid: deterministicUid } : {}),
      email,
      password,
      displayName,
      emailVerified: false,
      disabled: false,
    });
    await syncGrantDocuments(userRecord.uid, rolePayload, caller, {
      profilePayload,
    });
  } catch (error) {
    if (
      !userRecord &&
      creationKeyHash &&
      ["auth/email-already-exists", "auth/uid-already-exists"].includes(
        error?.code,
      )
    ) {
      const existingAuth =
        error?.code === "auth/uid-already-exists"
          ? await auth.getUser(deterministicUid)
          : await auth.getUserByEmail(email);
      if (existingAuth.uid === deterministicUid) {
        if (
          existingAuth.email?.toLowerCase() !== email ||
          existingAuth.displayName !== displayName
        ) {
          throw new HttpsError(
            "failed-precondition",
            "This create request key no longer matches the managed Auth account.",
          );
        }
        const existingProfile = await db
          .doc(`users/${existingAuth.uid}`)
          .get();
        if (!existingProfile.exists) {
          await syncGrantDocuments(
            existingAuth.uid,
            rolePayload,
            caller,
            { profilePayload },
          );
        }
        const replay = await managedUserReplayResult({
          uid: existingAuth.uid,
          email,
          displayName,
          creationKeyHash,
          creationRequestHashValue,
        });
        await completeCreationLedger(creationKeyHash);
        return replay;
      }
    }
    if (userRecord) {
      const reconciledProfile = await db
        .doc(`users/${userRecord.uid}`)
        .get()
        .catch(() => null);
      if (
        reconciledProfile?.exists &&
        reconciledProfile.data().creationKeyHash === creationKeyHash &&
        reconciledProfile.data().creationRequestHash ===
          creationRequestHashValue
      ) {
        await completeCreationLedger(creationKeyHash);
        return managedUserReplayResult({
          uid: userRecord.uid,
          email,
          displayName,
          creationKeyHash,
          creationRequestHashValue,
        });
      }
      if (!reconciledProfile?.exists) {
        await auth.deleteUser(userRecord.uid).catch((cleanupError) => {
          logger.error("Managed user create compensation failed", {
            uid: userRecord.uid,
            code: cleanupError?.code || "unknown",
          });
        });
      }
    }
    throw error;
  }
  await completeCreationLedger(creationKeyHash);
  await writeAudit({
    actor: caller,
    action: "user.created",
    targetType: "user",
    targetId: userRecord.uid,
    metadata: { role: rolePayload.role, invitationPending: !suppliedPassword },
  });
  return {
    uid: userRecord.uid,
    invitationPending: !suppliedPassword,
    delivery: suppliedPassword ? "legacy-temporary-password" : "password-setup-required",
  };
}

async function updateManagedUserHandler(request) {
  const caller = await requireAdmin(request);
  const data = objectInput(request.data || {});
  const uid = idInput(data.uid, "uid");
  const reference = db.doc(`users/${uid}`);
  const snapshot = await reference.get();
  if (!snapshot.exists) throw new HttpsError("not-found", "User profile not found.");
  const existing = snapshot.data();
  if (existing.role === "owner") {
    throw new HttpsError("failed-precondition", "The owner profile is immutable.");
  }
  if (existing.deletedAt) {
    throw new HttpsError(
      "failed-precondition",
      "Restore this account before editing it.",
    );
  }
  const rolePayload = normalizeRolePayload(data);
  if (requiresOwnerForUserMutation(caller.role, existing.role, rolePayload.role)) {
    throw new HttpsError(
      "permission-denied",
      "Only the owner may change administrator roles or administrator profiles.",
    );
  }
  const displayName = stringInput(data.displayName || existing.displayName || existing.email, "displayName", {
    min: 1,
    max: 120,
  });
  const disabled = booleanInput(data.disabled, "disabled", existing.disabled === true);
  const authUser = await auth.getUser(uid);
  const requestedProfile = {
    displayName,
    disabled,
    active: !disabled,
    ...rolePayload,
    schemaVersion: 2,
    updatedAt: now(),
    updatedBy: caller.uid,
  };
  try {
    await auth.updateUser(uid, { displayName, disabled });
    await syncGrantDocuments(uid, rolePayload, caller, {
      profilePayload: requestedProfile,
    });
  } catch (error) {
    const reconciled = await reference.get().catch(() => null);
    const reconciledData = reconciled?.exists
      ? reconciled.data()
      : null;
    const sorted = (value) =>
      Array.isArray(value) ? [...value].sort() : [];
    const updateCommitted =
      reconciledData?.displayName === displayName &&
      reconciledData?.disabled === disabled &&
      reconciledData?.active === !disabled &&
      reconciledData?.role === rolePayload.role &&
      reconciledData?.allAccess === rolePayload.allAccess &&
      JSON.stringify(sorted(reconciledData?.allowedAlbumIds)) ===
        JSON.stringify(sorted(rolePayload.allowedAlbumIds)) &&
      JSON.stringify(sorted(reconciledData?.allowedCategoryIds)) ===
        JSON.stringify(sorted(rolePayload.allowedCategoryIds));
    if (!updateCommitted) {
      await auth
        .updateUser(uid, {
          displayName: authUser.displayName || undefined,
          disabled: authUser.disabled,
        })
        .catch((reconciliationError) => {
          logger.error("Managed user update compensation failed", {
            uid,
            code: reconciliationError?.code || "unknown",
          });
        });
      throw error;
    }
  }
  await writeAudit({
    actor: caller,
    action: "user.updated",
    targetType: "user",
    targetId: uid,
    metadata: { fromRole: existing.role, toRole: rolePayload.role },
  });
  return { uid };
}

async function deleteManagedUserHandler(request) {
  const caller = await requireAdmin(request);
  const data = objectInput(request.data || {});
  const uid = idInput(data.uid, "uid");
  const reference = db.doc(`users/${uid}`);
  const jobReference = deletionJobReference("user-purge", uid);
  const requestedClaimToken = crypto.randomBytes(24).toString("base64url");
  const intent = await db.runTransaction(async (transaction) => {
    const [snapshot, jobSnapshot] = await Promise.all([
      transaction.get(reference),
      transaction.get(jobReference),
    ]);
    if (!snapshot.exists) {
      return { exists: false };
    }
    const existing = snapshot.data();
    if (existing.role === "owner") {
      throw new HttpsError(
        "failed-precondition",
        "The owner profile cannot be deleted.",
      );
    }
    if (
      requiresOwnerForUserMutation(
        caller.role,
        existing.role,
        existing.role,
        "delete",
      )
    ) {
      throw new HttpsError(
        "permission-denied",
        "Only the owner may delete administrators.",
      );
    }
    const deletedAt = timestampMillis(existing.deletedAt);
    const claimToken =
      existing.deletionState === "disabling" &&
      typeof existing.deletionOperationToken === "string"
        ? existing.deletionOperationToken
        : requestedClaimToken;
    const eligibleAt = deletedAt
      ? deletedAt + SOFT_DELETE_MS
      : Date.now() + SOFT_DELETE_MS;
    transaction.set(
      reference,
      {
        active: false,
        disabled: true,
        deletionState: deletedAt ? "recoverable" : "disabling",
        deletionOperationToken: claimToken,
        updatedAt: now(),
        updatedBy: caller.uid,
      },
      { merge: true },
    );
    transaction.set(
      jobReference,
      {
        type: "user-purge",
        userId: uid,
        status: deletedAt
          ? "waiting-retention"
          : "auth-disable-pending",
        eligibleAt: timestampFromMillis(eligibleAt),
        progress: 0,
        updatedAt: now(),
        ...(jobSnapshot.exists
          ? {}
          : { createdAt: now(), createdBy: caller.uid }),
      },
      { merge: true },
    );
    tombstoneCreationLedgerInBatch(
      transaction,
      existing.creationKeyHash,
      caller.uid,
      "user-soft-deleted",
    );
    return {
      exists: true,
      role: existing.role,
      claimToken,
      alreadyDeleted: Boolean(deletedAt),
      eligibleAt,
    };
  });
  if (!intent.exists) {
    return { uid, deleted: false, status: "not-found" };
  }

  let authDisabled;
  try {
    await auth.updateUser(uid, { disabled: true });
    authDisabled = true;
  } catch (error) {
    if (error?.code === "auth/user-not-found") {
      authDisabled = true;
    } else {
      const reconciledAuth = await auth.getUser(uid).catch(() => null);
      authDisabled = reconciledAuth?.disabled === true;
      if (!authDisabled) {
        await jobReference.set(
          {
            status: "auth-disable-pending",
            errorCode: "auth-disable-unconfirmed",
            failedAt: now(),
            updatedAt: now(),
          },
          { merge: true },
        );
        throw error;
      }
    }
  }
  if (!authDisabled) {
    throw new HttpsError(
      "internal",
      "The account disable operation could not be confirmed.",
    );
  }
  const finalized = await db.runTransaction(async (transaction) => {
    const [snapshot, jobSnapshot] = await Promise.all([
      transaction.get(reference),
      transaction.get(jobReference),
    ]);
    if (!snapshot.exists) return false;
    const current = snapshot.data();
    if (current.deletedAt) {
      transaction.set(
        jobReference,
        {
          status: "waiting-retention",
          errorCode: FieldValue.delete(),
          updatedAt: now(),
        },
        { merge: true },
      );
      return true;
    }
    if (
      current.deletionState !== "disabling" ||
      current.deletionOperationToken !== intent.claimToken
    ) {
      throw new HttpsError(
        "aborted",
        "The user deletion state changed. Retry from the current profile state.",
      );
    }
    const deletedAt = now();
    transaction.set(
      reference,
      {
        active: false,
        disabled: true,
        deletedAt,
        deletedBy: caller.uid,
        deletionState: "recoverable",
        updatedAt: now(),
      },
      { merge: true },
    );
    transaction.set(
      jobReference,
      {
        status: "waiting-retention",
        eligibleAt: timestampFromMillis(
          Date.now() + SOFT_DELETE_MS,
        ),
        errorCode: FieldValue.delete(),
        failedAt: FieldValue.delete(),
        updatedAt: now(),
        ...(jobSnapshot.exists
          ? {}
          : { createdAt: deletedAt, createdBy: caller.uid }),
      },
      { merge: true },
    );
    return true;
  });
  if (!finalized) {
    return { uid, deleted: true, status: "purged" };
  }
  await writeAudit({
    actor: caller,
    action: intent.alreadyDeleted
      ? "user.delete-idempotent"
      : "user.soft-deleted",
    targetType: "user",
    targetId: uid,
    metadata: { role: intent.role },
  });
  return {
    uid,
    deleted: true,
    status: intent.alreadyDeleted ? "already-disabled" : "disabled",
    jobId: jobReference.id,
    recoverableDays: 30,
  };
}

async function v2ListUsersHandler(request) {
  await requireAdmin(request);
  const data = objectInput(request.data || {});
  const cursor = validateCursor(data.cursor);
  let query = db.collection("users").orderBy(FieldPath.documentId()).limit(MAX_PAGE_SIZE + 1);
  if (cursor) query = query.startAfter(cursor);
  const snapshot = await query.get();
  const page = snapshot.docs.slice(0, MAX_PAGE_SIZE);
  const users = await Promise.all(
    page.map(async (item) =>
      userProjection(item, await loadGrants(item.id, item.data())),
    ),
  );
  return {
    users,
    nextCursor: snapshot.docs.length > page.length ? page[page.length - 1].id : null,
  };
}

function timestampMillis(value) {
  if (typeof value?.toMillis === "function") return value.toMillis();
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function userProjection(snapshot, grants = []) {
  const user = snapshot.data();
  const deletedAt = timestampMillis(user.deletedAt);
  return {
    id: snapshot.id,
    email: typeof user.email === "string" ? user.email : "",
    displayName: typeof user.displayName === "string" ? user.displayName : "",
    role: user.role,
    disabled:
      user.active === false ||
      user.disabled === true ||
      Boolean(user.deletedAt),
    ...(deletedAt
      ? {
          deletedAt,
          recoverableUntil: deletedAt + SOFT_DELETE_MS,
        }
      : {}),
    ...(timestampMillis(user.createdAt) ? { createdAt: timestampMillis(user.createdAt) } : {}),
    ...(timestampMillis(user.updatedAt) ? { updatedAt: timestampMillis(user.updatedAt) } : {}),
    grants: grants
      .filter((grant) => ["album", "category", "global"].includes(grant.type))
      .map((grant) => ({
        id: grant.id,
        type: grant.type,
        ...(grant.targetId ? { resourceId: grant.targetId } : {}),
        active: grant.active === true,
        ...(timestampMillis(grant.expiresAt)
          ? { expiresAt: timestampMillis(grant.expiresAt) }
          : {}),
        ...(timestampMillis(grant.createdAt)
          ? { createdAt: timestampMillis(grant.createdAt) }
          : {}),
        ...(timestampMillis(grant.updatedAt)
          ? { updatedAt: timestampMillis(grant.updatedAt) }
          : {}),
      })),
  };
}

async function v2CreateManagedUserHandler(request) {
  const result = await createManagedUserHandler(request, {
    requireIdempotency: true,
  });
  const snapshot = await db.doc(`users/${result.uid}`).get();
  const user = userProjection(
    snapshot,
    await loadGrants(result.uid, snapshot.data()),
  );
  let setupLink = "";
  try {
    setupLink = await auth.generatePasswordResetLink(user.email);
  } catch (error) {
    logger.warn("Managed user setup link was not generated", {
      uid: result.uid,
      code: error?.code || "unknown",
    });
  }
  return {
    user,
    invitationSent: false,
    invitationPending: result.invitationPending === true,
    delivery: "manual-password-setup-link",
    ...(result.idempotentReplay ? { idempotentReplay: true } : {}),
    ...(setupLink ? { setupLink } : {}),
  };
}

async function v2UpdateManagedUserHandler(request) {
  const result = await updateManagedUserHandler(request);
  const snapshot = await db.doc(`users/${result.uid}`).get();
  return {
    user: userProjection(
      snapshot,
      await loadGrants(result.uid, snapshot.data()),
    ),
  };
}

async function v2ResendManagedUserInvitationHandler(request) {
  const caller = await requireAdmin(request);
  const data = objectInput(request.data || {});
  const uid = idInput(data.uid, "uid");
  const reference = db.doc(`users/${uid}`);
  const snapshot = await reference.get();
  if (
    !snapshot.exists ||
    snapshot.data().deletedAt ||
    snapshot.data().disabled === true ||
    snapshot.data().active === false
  ) {
    throw new HttpsError("not-found", "User profile not found.");
  }
  const user = snapshot.data();
  if (user.role === "owner") {
    throw new HttpsError("failed-precondition", "The owner does not use managed invitations.");
  }
  if (user.role === "admin" && caller.role !== "owner") {
    throw new HttpsError("permission-denied", "Only the owner may issue administrator setup links.");
  }
  const email = normalizeEmail(user.email);
  const setupLink = await auth.generatePasswordResetLink(email);
  await reference.set({ invitationPending: true, updatedAt: now() }, { merge: true });
  await writeAudit({
    actor: caller,
    action: "user.setup-link.generated",
    targetType: "user",
    targetId: uid,
  });
  return {
    invitationSent: false,
    delivery: "manual",
    setupLink,
  };
}

async function v2RestoreManagedUserHandler(request) {
  const caller = await requireAdmin(request);
  const data = objectInput(request.data || {});
  const uid = idInput(data.uid, "uid");
  const reference = db.doc(`users/${uid}`);
  const jobReference = deletionJobReference("user-purge", uid);
  const requestedClaimToken = crypto.randomBytes(24).toString("base64url");
  const reservation = await db.runTransaction(async (transaction) => {
    const [snapshot, jobSnapshot] = await Promise.all([
      transaction.get(reference),
      transaction.get(jobReference),
    ]);
    if (!snapshot.exists) {
      throw new HttpsError("not-found", "User profile not found.");
    }
    const user = snapshot.data();
    if (
      user.role === "owner" ||
      (user.role === "admin" && caller.role !== "owner")
    ) {
      throw new HttpsError(
        "permission-denied",
        "Only the owner may restore administrator accounts.",
      );
    }
    if (
      !user.deletedAt &&
      user.disabled !== true &&
      user.active !== false
    ) {
      return { state: "active" };
    }
    if (
      user.deletionState === "restoring" &&
      typeof user.restoreOperationToken === "string"
    ) {
      return { state: "in-progress" };
    }
    const deletedAt = timestampMillis(user.deletedAt);
    if (deletedAt && Date.now() - deletedAt > SOFT_DELETE_MS) {
      throw new HttpsError(
        "failed-precondition",
        "The user recovery window has expired.",
      );
    }
    const job = jobSnapshot.exists ? jobSnapshot.data() : null;
    assertRestoreAvailable(user, job);
    transaction.set(
      reference,
      {
        deletionState: "restoring",
        restoreOperationToken: requestedClaimToken,
        updatedAt: now(),
        updatedBy: caller.uid,
      },
      { merge: true },
    );
    if (jobSnapshot.exists && canCancelDeletionJob(job)) {
      transaction.set(
        jobReference,
        {
          status: "restoring",
          claimToken: FieldValue.delete(),
          leaseExpiresAt: FieldValue.delete(),
          updatedAt: now(),
        },
        { merge: true },
      );
    }
    return {
      state: "claimed",
      claimToken: requestedClaimToken,
      previousDeletionState:
        typeof user.deletionState === "string"
          ? user.deletionState
          : "",
      previousJobStatus:
        typeof job?.status === "string" ? job.status : "",
    };
  });
  if (reservation.state === "active") {
    const active = await reference.get();
    return {
      uid,
      restored: false,
      user: userProjection(active, await loadGrants(uid, active.data())),
    };
  }
  if (reservation.state === "in-progress") {
    throw new HttpsError(
      "aborted",
      "This account restore is already in progress. Retry shortly.",
    );
  }

  let authUser;
  let authEnabled = false;
  try {
    authUser = await auth.getUser(uid);
    try {
      await auth.updateUser(uid, { disabled: false });
      authEnabled = true;
    } catch (error) {
      const reconciledAuth = await auth.getUser(uid).catch(() => null);
      if (reconciledAuth && reconciledAuth.disabled === false) {
        authEnabled = true;
      } else {
        throw error;
      }
    }
    const finalized = await db.runTransaction(async (transaction) => {
      const [snapshot, jobSnapshot] = await Promise.all([
        transaction.get(reference),
        transaction.get(jobReference),
      ]);
      if (!snapshot.exists) {
        throw new HttpsError("not-found", "User profile not found.");
      }
      if (
        !snapshot.data().deletedAt &&
        snapshot.data().disabled !== true &&
        snapshot.data().active !== false
      ) {
        return false;
      }
      if (
        snapshot.data().deletionState !== "restoring" ||
        snapshot.data().restoreOperationToken !== reservation.claimToken
      ) {
        throw new HttpsError(
          "aborted",
          "The account restore claim changed. Retry from the current profile state.",
        );
      }
      const job = jobSnapshot.exists ? jobSnapshot.data() : null;
      assertRestoreAvailable(snapshot.data(), job);
      transaction.set(
        reference,
        {
          active: true,
          disabled: false,
          deletedAt: FieldValue.delete(),
          deletedBy: FieldValue.delete(),
          deletionState: FieldValue.delete(),
          deletionOperationToken: FieldValue.delete(),
          restoreOperationToken: FieldValue.delete(),
          purgeJobId: FieldValue.delete(),
          purgeClaimToken: FieldValue.delete(),
          purgeClaimedAt: FieldValue.delete(),
          updatedAt: now(),
          updatedBy: caller.uid,
        },
        { merge: true },
      );
      restoreCreationLedgerInBatch(
        transaction,
        snapshot.data().creationKeyHash,
      );
      if (jobSnapshot.exists && canCancelDeletionJob(job)) {
        transaction.set(
          jobReference,
          {
            status: "cancelled",
            claimToken: FieldValue.delete(),
            leaseExpiresAt: FieldValue.delete(),
            updatedAt: now(),
          },
          { merge: true },
        );
      }
      return true;
    });
    if (!finalized) authEnabled = true;
  } catch (error) {
    const currentProfile = await reference.get().catch(() => null);
    const restoreCompleted =
      currentProfile?.exists &&
      !currentProfile.data().deletedAt &&
      currentProfile.data().disabled !== true &&
      currentProfile.data().active !== false &&
      currentProfile.data().restoreOperationToken !==
        reservation.claimToken;
    if (
      !restoreCompleted &&
      authEnabled &&
      authUser?.disabled === true
    ) {
      await auth.updateUser(uid, { disabled: true }).catch(() => null);
    }
    if (!restoreCompleted) {
      await db.runTransaction(async (transaction) => {
      const [snapshot, jobSnapshot] = await Promise.all([
        transaction.get(reference),
        transaction.get(jobReference),
      ]);
      if (
        snapshot.exists &&
        snapshot.data().deletionState === "restoring" &&
        snapshot.data().restoreOperationToken ===
          reservation.claimToken
      ) {
        transaction.set(
          reference,
          {
            deletionState:
              reservation.previousDeletionState ||
              FieldValue.delete(),
            restoreOperationToken: FieldValue.delete(),
            updatedAt: now(),
          },
          { merge: true },
        );
      }
      if (
        jobSnapshot.exists &&
        jobSnapshot.data().status === "restoring"
      ) {
        transaction.set(
          jobReference,
          {
            status:
              reservation.previousJobStatus ||
              "waiting-retention",
            updatedAt: now(),
          },
          { merge: true },
        );
      }
      }).catch(() => null);
      throw error;
    }
  }
  await writeAudit({
    actor: caller,
    action: "user.restored",
    targetType: "user",
    targetId: uid,
  });
  const restored = await reference.get();
  return {
    uid,
    restored: true,
    user: userProjection(
      restored,
      await loadGrants(uid, restored.data()),
    ),
  };
}

exports.v2ListUsers = callable(CALL_OPTIONS, v2ListUsersHandler);
exports.v2CreateManagedUser = callable(CALL_OPTIONS, v2CreateManagedUserHandler);
exports.v2UpdateManagedUser = callable(CALL_OPTIONS, v2UpdateManagedUserHandler);
exports.v2DeleteManagedUser = callable(CALL_OPTIONS, deleteManagedUserHandler);
exports.v2RestoreManagedUser = callable(CALL_OPTIONS, v2RestoreManagedUserHandler);
exports.v2ResendManagedUserInvitation = callable(
  CALL_OPTIONS,
  v2ResendManagedUserInvitationHandler,
);

function adminAlbumProjection(snapshot) {
  const album = snapshot.data();
  return {
    id: snapshot.id,
    schemaVersion: Number(album.schemaVersion) || 1,
    title: typeof album.title === "string" ? album.title : "",
    slug: typeof album.slug === "string" ? album.slug : "",
    description: typeof album.description === "string" ? album.description : "",
    categoryId: typeof album.categoryId === "string" ? album.categoryId : "",
    categoryName: typeof album.categoryName === "string" ? album.categoryName : "",
    month: Number.isInteger(album.month) ? album.month : 1,
    year: Number.isInteger(album.year) ? album.year : new Date().getFullYear(),
    visibility: album.visibility,
    downloadsEnabled: album.downloadsEnabled === true,
    coverMediaId:
      typeof album.coverMediaId === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(album.coverMediaId)
        ? album.coverMediaId
        : "",
    showCoverPublicly: album.showCoverPublicly === true,
    photoCount: Number.isInteger(album.photoCount) ? Math.max(0, album.photoCount) : 0,
    presentationMode: album.presentationMode === "editorial" ? "editorial" : "delivery",
    canvasTone: ["noir", "charcoal", "paper"].includes(album.canvasTone)
      ? album.canvasTone
      : "noir",
    projectFeatured: album.projectFeatured === true,
    projectOrder: Number.isInteger(album.projectOrder)
      ? Math.max(0, Math.min(10_000, album.projectOrder))
      : 0,
    projectLayoutRole: ["auto", "lead", "portrait", "pair", "wide"].includes(
      album.projectLayoutRole,
    )
      ? album.projectLayoutRole
      : "auto",
    projectStatement:
      typeof album.projectStatement === "string" ? album.projectStatement : "",
    location: typeof album.location === "string" ? album.location : "",
    ...(timestampMillis(album.deletedAt) ? { deletedAt: timestampMillis(album.deletedAt) } : {}),
    ...(timestampMillis(album.createdAt) ? { createdAt: timestampMillis(album.createdAt) } : {}),
    ...(timestampMillis(album.updatedAt) ? { updatedAt: timestampMillis(album.updatedAt) } : {}),
  };
}

async function v2ListAdminAlbumsHandler(request) {
  await requireAdmin(request);
  const data = objectInput(request.data || {});
  const cursor = validateCursor(data.cursor);
  const includeDeleted = booleanInput(data.includeDeleted, "includeDeleted", false);
  let query = db
    .collection("albums")
    .orderBy(FieldPath.documentId())
    .limit(MAX_PAGE_SIZE);
  if (cursor) query = query.startAfter(cursor);
  const snapshot = await query.get();
  const filtered = snapshot.docs.filter((item) => includeDeleted || !item.data().deletedAt);
  return {
    albums: filtered.map(adminAlbumProjection),
    nextCursor:
      snapshot.size === MAX_PAGE_SIZE
        ? snapshot.docs[snapshot.docs.length - 1].id
        : null,
  };
}

async function v2UpsertAlbumHandler(request) {
  const caller = await requireAdmin(request);
  const data = objectInput(request.data || {});
  const albumIdentifier = data.albumId || data.id;
  const albumId = albumIdentifier ? idInput(albumIdentifier, "albumId") : "";
  const creationKeyHash = idempotencyHash(data, caller, "album.create");
  if (!albumId) requireCreationKey(creationKeyHash);
  const reference = albumId
    ? db.doc(`albums/${albumId}`)
    : creationKeyHash
      ? db.doc(`albums/v2_${creationKeyHash.slice(0, 32)}`)
      : db.collection("albums").doc();
  const existing = await reference.get();
  if (existing.exists && existing.data().deletedAt) {
    throw new HttpsError("failed-precondition", "Restore this album before editing it.");
  }
  const currentAlbum = existing.exists ? existing.data() : {};
  const categoryIdentifier = data.categoryId;
  const categoryId = categoryIdentifier ? idInput(categoryIdentifier, "categoryId") : "";
  const title = stringInput(data.title, "title", { min: 1, max: 200 });
  const slugSource = optionalString(data.slug, "slug", 200);
  const slug = (slugSource || title)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 200);
  if (!slug) throw new InputError("slug could not be derived.", "slug");
  const requestPayload = {
    schemaVersion: 2,
    title,
    slug,
    description: optionalString(data.description, "description", 4000),
    categoryId,
    month: numberInput(data.month, "month", { min: 1, max: 12, integer: true }),
    year: numberInput(data.year, "year", { min: 1900, max: 2200, integer: true }),
    visibility: enumInput(data.visibility, "visibility", ["public", "locked"]),
    downloadsEnabled: booleanInput(data.downloadsEnabled, "downloadsEnabled", false),
    showCoverPublicly: booleanInput(data.showCoverPublicly, "showCoverPublicly", false),
    presentationMode:
      data.presentationMode === undefined
        ? currentAlbum.presentationMode === "editorial"
          ? "editorial"
          : "delivery"
        : enumInput(data.presentationMode, "presentationMode", ["delivery", "editorial"]),
    canvasTone:
      data.canvasTone === undefined
        ? ["noir", "charcoal", "paper"].includes(currentAlbum.canvasTone)
          ? currentAlbum.canvasTone
          : "noir"
        : enumInput(data.canvasTone, "canvasTone", ["noir", "charcoal", "paper"]),
    projectFeatured: booleanInput(
      data.projectFeatured,
      "projectFeatured",
      currentAlbum.projectFeatured === true,
    ),
    projectOrder:
      data.projectOrder === undefined
        ? Number.isInteger(currentAlbum.projectOrder)
          ? Math.max(0, Math.min(10_000, currentAlbum.projectOrder))
          : 0
        : numberInput(data.projectOrder, "projectOrder", {
            min: 0,
            max: 10_000,
            integer: true,
          }),
    projectLayoutRole:
      data.projectLayoutRole === undefined
        ? ["auto", "lead", "portrait", "pair", "wide"].includes(
            currentAlbum.projectLayoutRole,
          )
          ? currentAlbum.projectLayoutRole
          : "auto"
        : enumInput(data.projectLayoutRole, "projectLayoutRole", [
            "auto",
            "lead",
            "portrait",
            "pair",
            "wide",
          ]),
    projectStatement:
      data.projectStatement === undefined
        ? typeof currentAlbum.projectStatement === "string"
          ? currentAlbum.projectStatement
          : ""
        : optionalString(data.projectStatement, "projectStatement", 1_200),
    location:
      data.location === undefined
        ? typeof currentAlbum.location === "string"
          ? currentAlbum.location
          : ""
        : optionalString(data.location, "location", 200),
  };
  const creationRequestHashValue = creationRequestHash(
    "album.create",
    {
      schemaVersion: requestPayload.schemaVersion,
      title: requestPayload.title,
      slug: requestPayload.slug,
      description: requestPayload.description,
      categoryId: requestPayload.categoryId,
      month: requestPayload.month,
      year: requestPayload.year,
      visibility: requestPayload.visibility,
      downloadsEnabled: requestPayload.downloadsEnabled,
      showCoverPublicly: requestPayload.showCoverPublicly,
      ...(Object.hasOwn(data, "presentationMode")
        ? { presentationMode: requestPayload.presentationMode }
        : {}),
      ...(Object.hasOwn(data, "canvasTone")
        ? { canvasTone: requestPayload.canvasTone }
        : {}),
      ...(Object.hasOwn(data, "projectFeatured")
        ? { projectFeatured: requestPayload.projectFeatured }
        : {}),
      ...(Object.hasOwn(data, "projectOrder")
        ? { projectOrder: requestPayload.projectOrder }
        : {}),
      ...(Object.hasOwn(data, "projectLayoutRole")
        ? { projectLayoutRole: requestPayload.projectLayoutRole }
        : {}),
      ...(Object.hasOwn(data, "projectStatement")
        ? { projectStatement: requestPayload.projectStatement }
        : {}),
      ...(Object.hasOwn(data, "location")
        ? { location: requestPayload.location }
        : {}),
    },
  );
  let creationLedger = null;
  if (!albumId) {
    creationLedger = await reserveCreationLedger({
      creationKeyHash,
      operation: "album.create",
      actorUid: caller.uid,
      requestHash: creationRequestHashValue,
      targetType: "album",
      targetId: reference.id,
    });
    if (creationLedger.state === "tombstoned") {
      throw new HttpsError(
        "failed-precondition",
        "This album create request was permanently retired and cannot be replayed.",
      );
    }
  }
  if (!albumId && existing.exists) {
    if (
      existing.data().creationKeyHash !== creationKeyHash ||
      existing.data().creationRequestHash !== creationRequestHashValue
    ) {
      throw new HttpsError(
        "failed-precondition",
        "This create request key was already used with different album details.",
      );
    }
    await completeCreationLedger(creationKeyHash);
    return {
      album: adminAlbumProjection(existing),
      idempotentReplay: true,
    };
  }
  if (!albumId && creationLedger?.state === "completed") {
    const replay = await reference.get();
    if (
      !replay.exists ||
      replay.data().creationKeyHash !== creationKeyHash ||
      replay.data().creationRequestHash !== creationRequestHashValue
    ) {
      throw new HttpsError(
        "failed-precondition",
        "This album create request already completed and cannot recreate a removed album.",
      );
    }
    return {
      album: adminAlbumProjection(replay),
      idempotentReplay: true,
    };
  }
  const categoryReference = categoryId
    ? db.doc(`categories/${categoryId}`)
    : null;
  const transactionResult = await db.runTransaction(async (transaction) => {
    const [currentAlbum, currentCategory] = await Promise.all([
      transaction.get(reference),
      categoryReference
        ? transaction.get(categoryReference)
        : Promise.resolve(null),
    ]);
    if (currentAlbum.exists && currentAlbum.data().deletedAt) {
      throw new HttpsError(
        "failed-precondition",
        "Restore this album before editing it.",
      );
    }
    if (
      categoryReference &&
      (!currentCategory.exists ||
        !categoryAcceptsReferences(currentCategory.data()))
    ) {
      throw new HttpsError(
        "failed-precondition",
        "Choose an active category.",
      );
    }
    if (!albumId && currentAlbum.exists) {
      if (
        currentAlbum.data().creationKeyHash !== creationKeyHash ||
        currentAlbum.data().creationRequestHash !==
          creationRequestHashValue
      ) {
        throw new HttpsError(
          "failed-precondition",
          "This create request key was already used with different album details.",
        );
      }
      return { replay: true, created: false };
    }
    const payload = {
      ...requestPayload,
      categoryName:
        currentCategory &&
        typeof currentCategory.data().name === "string"
          ? currentCategory.data().name
          : "",
      updatedAt: now(),
      updatedBy: caller.uid,
      ...(currentAlbum.exists
        ? {}
        : {
            photoCount: 0,
            coverMediaId: "",
            createdAt: now(),
            createdBy: caller.uid,
            ...(creationKeyHash
              ? {
                  creationKeyHash,
                  creationRequestHash: creationRequestHashValue,
                }
              : {}),
          }),
    };
    if (currentAlbum.exists) {
      transaction.set(reference, payload, { merge: true });
    } else {
      transaction.create(reference, payload);
    }
    return { replay: false, created: !currentAlbum.exists, payload };
  });
  if (!albumId) await completeCreationLedger(creationKeyHash);
  if (transactionResult.replay) {
    return {
      album: adminAlbumProjection(await reference.get()),
      idempotentReplay: true,
    };
  }
  const payload = transactionResult.payload;
  await writeAudit({
    actor: caller,
    action: transactionResult.created ? "album.created" : "album.updated",
    targetType: "album",
    targetId: reference.id,
    metadata: { visibility: payload.visibility, downloadsEnabled: payload.downloadsEnabled },
  });
  const saved = await reference.get();
  return { album: adminAlbumProjection(saved) };
}

async function v2DeleteAlbumHandler(request) {
  const caller = await requireAdmin(request);
  const data = objectInput(request.data || {});
  const albumId = idInput(data.albumId, "albumId");
  const reference = db.doc(`albums/${albumId}`);
  const jobReference = deletionJobReference("album-purge", albumId);
  const result = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference);
    const existingJob = await transaction.get(jobReference);
    if (!snapshot.exists) {
      return { changed: false, deleted: false, status: "not-found" };
    }
    const album = snapshot.data();
    if (album.deletedAt) {
      tombstoneCreationLedgerInBatch(
        transaction,
        album.creationKeyHash,
        caller.uid,
        "album-soft-deleted",
      );
      if (!existingJob.exists) {
        const deletedAt = album.deletedAt.toMillis?.() || Date.now();
        transaction.set(jobReference, {
          albumId,
          type: "album-purge",
          status: "waiting-retention",
          progress: 0,
          eligibleAt: timestampFromMillis(deletedAt + SOFT_DELETE_MS),
          createdAt: album.deletedAt,
          updatedAt: now(),
          createdBy: caller.uid,
        });
      }
      return {
        changed: false,
        deleted: true,
        status: "soft-deleted",
        recoverableUntil:
          existingJob.data()?.eligibleAt?.toMillis?.() ||
          (album.deletedAt.toMillis?.() || Date.now()) + SOFT_DELETE_MS,
      };
    }
    const recoverableUntil = Date.now() + SOFT_DELETE_MS;
    transaction.set(
      reference,
      {
        deletedAt: now(),
        deletedBy: caller.uid,
        deletionState: "recoverable",
        visibilityBeforeDelete: album.visibility,
        visibility: "locked",
        updatedAt: now(),
      },
      { merge: true },
    );
    tombstoneCreationLedgerInBatch(
      transaction,
      album.creationKeyHash,
      caller.uid,
      "album-soft-deleted",
    );
    transaction.set(jobReference, {
      albumId,
      type: "album-purge",
      status: "waiting-retention",
      progress: 0,
      eligibleAt: timestampFromMillis(recoverableUntil),
      createdAt: now(),
      updatedAt: now(),
      createdBy: caller.uid,
    });
    return {
      changed: true,
      deleted: true,
      status: "soft-deleted",
      recoverableUntil,
    };
  });
  if (result.changed) {
    await writeAudit({
      actor: caller,
      action: "album.soft-deleted",
      targetType: "album",
      targetId: albumId,
      metadata: { jobId: jobReference.id },
    });
  }
  if (!result.deleted) {
    return { albumId, status: result.status, deleted: false };
  }
  return {
    albumId,
    status: result.status,
    deleted: true,
    jobId: jobReference.id,
    recoverableUntil: result.recoverableUntil,
  };
}

async function v2RestoreAlbumHandler(request) {
  const caller = await requireAdmin(request);
  const data = objectInput(request.data || {});
  const albumId = idInput(data.albumId, "albumId");
  const reference = db.doc(`albums/${albumId}`);
  const jobReference = deletionJobReference("album-purge", albumId);
  const restored = await db.runTransaction(async (transaction) => {
    const [snapshot, jobSnapshot] = await Promise.all([
      transaction.get(reference),
      transaction.get(jobReference),
    ]);
    if (!snapshot.exists) {
      throw new HttpsError("not-found", "Album not found.");
    }
    const album = snapshot.data();
    if (!album.deletedAt) return false;
    const job = jobSnapshot.exists ? jobSnapshot.data() : null;
    assertRestoreAvailable(album, job);
    transaction.set(
      reference,
      {
        deletedAt: FieldValue.delete(),
        deletedBy: FieldValue.delete(),
        deletionState: FieldValue.delete(),
        purgeJobId: FieldValue.delete(),
        purgeClaimToken: FieldValue.delete(),
        purgeClaimedAt: FieldValue.delete(),
        visibility: ["public", "locked"].includes(
          album.visibilityBeforeDelete,
        )
          ? album.visibilityBeforeDelete
          : "locked",
        visibilityBeforeDelete: FieldValue.delete(),
        updatedAt: now(),
      },
      { merge: true },
    );
    restoreCreationLedgerInBatch(
      transaction,
      album.creationKeyHash,
    );
    if (jobSnapshot.exists && canCancelDeletionJob(job)) {
      transaction.set(
        jobReference,
        {
          status: "cancelled",
          claimToken: FieldValue.delete(),
          leaseExpiresAt: FieldValue.delete(),
          updatedAt: now(),
        },
        { merge: true },
      );
    }
    return true;
  });
  await writeAudit({
    actor: caller,
    action: restored ? "album.restored" : "album.restore-idempotent",
    targetType: "album",
    targetId: albumId,
  });
  return {
    albumId,
    restored,
    status: "active",
    album: adminAlbumProjection(await reference.get()),
  };
}

exports.v2ListAdminAlbums = callable(CALL_OPTIONS, v2ListAdminAlbumsHandler);
exports.v2UpsertAlbum = callable(CALL_OPTIONS, v2UpsertAlbumHandler);
exports.v2DeleteAlbum = callable(CALL_OPTIONS, v2DeleteAlbumHandler);
exports.v2RestoreAlbum = callable(CALL_OPTIONS, v2RestoreAlbumHandler);

function categoryProjection(snapshot) {
  const category = snapshot.data();
  return {
    id: snapshot.id,
    schemaVersion: Number(category.schemaVersion) || 1,
    name: typeof category.name === "string" ? category.name : "",
    slug: typeof category.slug === "string" ? category.slug : "",
    sortOrder: Number.isFinite(category.sortOrder) ? category.sortOrder : 0,
    visibleInDropdown: category.visibleInDropdown === true,
    ...(timestampMillis(category.deletedAt)
      ? { deletedAt: timestampMillis(category.deletedAt) }
      : {}),
    ...(timestampMillis(category.createdAt)
      ? { createdAt: timestampMillis(category.createdAt) }
      : {}),
    ...(timestampMillis(category.updatedAt)
      ? { updatedAt: timestampMillis(category.updatedAt) }
      : {}),
  };
}

async function v2ListCategoriesHandler(request) {
  const caller = await loadCaller(request.auth, { required: false });
  const isAdmin = Boolean(caller && ADMIN_ROLES.has(caller.role));
  const snapshot = await db.collection("categories").orderBy(FieldPath.documentId()).limit(201).get();
  const categories = snapshot.docs
    .filter((item) => categoryAcceptsReferences(item.data()))
    .filter((item) => isAdmin || item.data().visibleInDropdown === true)
    .map(categoryProjection)
    .sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name));
  return { categories: categories.slice(0, 200), truncated: categories.length > 200 };
}

async function v2UpsertCategoryHandler(request) {
  const caller = await requireAdmin(request);
  const data = objectInput(request.data || {});
  const categoryIdentifier = data.categoryId || data.id;
  const categoryId = categoryIdentifier
    ? idInput(categoryIdentifier, "categoryId")
    : "";
  const creationKeyHash = idempotencyHash(data, caller, "category.create");
  if (!categoryId) requireCreationKey(creationKeyHash);
  const reference = categoryId
    ? db.doc(`categories/${categoryId}`)
    : creationKeyHash
      ? db.doc(`categories/v2_${creationKeyHash.slice(0, 32)}`)
      : db.collection("categories").doc();
  const existing = await reference.get();
  if (
    existing.exists &&
    !categoryAcceptsReferences(existing.data())
  ) {
    throw new HttpsError("failed-precondition", "Deleted categories cannot be edited.");
  }
  const name = stringInput(data.name, "name", { min: 1, max: 120 });
  const slugSource = optionalString(data.slug, "slug", 120);
  const slug = (slugSource || name)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 120);
  if (!slug) throw new InputError("slug could not be derived.", "slug");
  const duplicates = await db.collection("categories").where("slug", "==", slug).limit(2).get();
  if (duplicates.docs.some((item) => item.id !== reference.id && !item.data().deletedAt)) {
    throw new HttpsError("already-exists", "An active category already uses this slug.");
  }
  const requestPayload = {
    schemaVersion: 2,
    name,
    slug,
    visibleInDropdown: booleanInput(data.visibleInDropdown, "visibleInDropdown", true),
    sortOrder:
      data.sortOrder === undefined
        ? categoryId
          ? Number(existing.data()?.sortOrder) || 0
          : 0
        : numberInput(data.sortOrder, "sortOrder", { min: 0, max: 10000, integer: true }),
  };
  const creationRequestHashValue = creationRequestHash(
    "category.create",
    requestPayload,
  );
  let creationLedger = null;
  if (!categoryId) {
    creationLedger = await reserveCreationLedger({
      creationKeyHash,
      operation: "category.create",
      actorUid: caller.uid,
      requestHash: creationRequestHashValue,
      targetType: "category",
      targetId: reference.id,
    });
    if (creationLedger.state === "tombstoned") {
      throw new HttpsError(
        "failed-precondition",
        "This category create request was permanently retired and cannot be replayed.",
      );
    }
  }
  if (!categoryId && existing.exists) {
    if (
      existing.data().creationKeyHash !== creationKeyHash ||
      existing.data().creationRequestHash !== creationRequestHashValue
    ) {
      throw new HttpsError(
        "failed-precondition",
        "This create request key was already used with different category details.",
      );
    }
    await completeCreationLedger(creationKeyHash);
    return {
      category: categoryProjection(existing),
      idempotentReplay: true,
    };
  }
  if (!categoryId && creationLedger?.state === "completed") {
    const replay = await reference.get();
    if (
      !replay.exists ||
      replay.data().creationKeyHash !== creationKeyHash ||
      replay.data().creationRequestHash !== creationRequestHashValue
    ) {
      throw new HttpsError(
        "failed-precondition",
        "This category create request already completed and cannot recreate a removed category.",
      );
    }
    return {
      category: categoryProjection(replay),
      idempotentReplay: true,
    };
  }
  const payload = {
    ...requestPayload,
    updatedAt: now(),
    updatedBy: caller.uid,
    ...(existing.exists
      ? {}
      : {
          createdAt: now(),
          createdBy: caller.uid,
          ...(creationKeyHash
            ? {
                creationKeyHash,
                creationRequestHash: creationRequestHashValue,
              }
            : {}),
        }),
  };
  let renameAlbums = [];
  if (existing.exists && existing.data().name !== name) {
    const albums = await db
      .collection("albums")
      .where("categoryId", "==", reference.id)
      .limit(251)
      .get();
    if (albums.size > 250) {
      throw new HttpsError(
        "resource-exhausted",
        "This category rename is too large for an interactive operation.",
      );
    }
    renameAlbums = albums.docs;
  }
  const slugReference = categorySlugReference(slug);
  const transactionResult = await db.runTransaction(
    async (transaction) => {
      const current = await transaction.get(reference);
      const currentPreviousSlug =
        current.exists && typeof current.data().slug === "string"
          ? current.data().slug
          : "";
      const previousSlugReference =
        currentPreviousSlug && currentPreviousSlug !== slug
          ? categorySlugReference(currentPreviousSlug)
          : null;
      const slugReservation = await transaction.get(slugReference);
      const previousSlugReservation = previousSlugReference
        ? await transaction.get(previousSlugReference)
        : null;
      const currentAlbums = renameAlbums.length
        ? await transaction.getAll(
            ...renameAlbums.map((album) => album.ref),
          )
        : [];
      if (
        current.exists &&
        !categoryAcceptsReferences(current.data())
      ) {
        throw new HttpsError(
          "failed-precondition",
          "Deleted categories or categories being deleted cannot be edited.",
        );
      }
      if (!categoryId && current.exists) {
        if (
          current.data().creationKeyHash !== creationKeyHash ||
          current.data().creationRequestHash !==
            creationRequestHashValue
        ) {
          throw new HttpsError(
            "failed-precondition",
            "This create request key was already used with different category details.",
          );
        }
        if (
          slugReservation.exists &&
          slugReservation.data().categoryId !== reference.id
        ) {
          throw new HttpsError(
            "already-exists",
            "An active category already uses this slug.",
          );
        }
        transaction.set(
          slugReference,
          {
            schemaVersion: 2,
            slug,
            categoryId: reference.id,
            updatedAt: now(),
            ...(slugReservation.exists ? {} : { createdAt: now() }),
          },
          { merge: true },
        );
        return "replay";
      }
      if (
        categoryId &&
        !current.exists
      ) {
        throw new HttpsError(
          "failed-precondition",
          "Deleted or missing categories cannot be edited.",
        );
      }
      if (
        slugReservation.exists &&
        slugReservation.data().categoryId !== reference.id
      ) {
        throw new HttpsError(
          "already-exists",
          "An active category already uses this slug.",
        );
      }
      if (!categoryId) {
        transaction.create(reference, payload);
      } else {
        transaction.set(reference, payload, { merge: true });
      }
      transaction.set(
        slugReference,
        {
          schemaVersion: 2,
          slug,
          categoryId: reference.id,
          updatedAt: now(),
          ...(slugReservation.exists ? {} : { createdAt: now() }),
        },
        { merge: true },
      );
      if (
        previousSlugReference &&
        previousSlugReservation?.exists &&
        previousSlugReservation.data().categoryId === reference.id
      ) {
        transaction.delete(previousSlugReference);
      }
      currentAlbums.forEach((album) => {
        if (album.exists && album.data().categoryId === reference.id) {
          transaction.set(
            album.ref,
            { categoryName: name, updatedAt: now() },
            { merge: true },
          );
        }
      });
      return categoryId ? "updated" : "created";
    },
  );
  if (!categoryId) {
    await completeCreationLedger(creationKeyHash);
    if (transactionResult === "replay") {
      return {
        category: categoryProjection(await reference.get()),
        idempotentReplay: true,
      };
    }
  }
  await writeAudit({
    actor: caller,
    action: existing.exists ? "category.updated" : "category.created",
    targetType: "category",
    targetId: reference.id,
  });
  return { category: categoryProjection(await reference.get()) };
}

async function v2DeleteCategoryHandler(request) {
  const caller = await requireAdmin(request);
  const data = objectInput(request.data || {});
  const categoryId = idInput(data.categoryId, "categoryId");
  const reference = db.doc(`categories/${categoryId}`);
  const replacementCategoryId = data.replacementCategoryId
    ? idInput(data.replacementCategoryId, "replacementCategoryId")
    : "";
  if (replacementCategoryId === categoryId) {
    throw new InputError("replacementCategoryId must differ from categoryId.", "replacementCategoryId");
  }
  const replacementReference = replacementCategoryId
    ? db.doc(`categories/${replacementCategoryId}`)
    : null;
  const deletionOperationToken = crypto
    .randomBytes(24)
    .toString("base64url");
  const claim = await db.runTransaction(async (transaction) => {
    const [snapshot, replacementSnapshot] = await Promise.all([
      transaction.get(reference),
      replacementReference
        ? transaction.get(replacementReference)
        : Promise.resolve(null),
    ]);
    const claimDecision = categoryDeletionClaimDecision(
      snapshot.exists ? snapshot.data() : null,
    );
    if (claimDecision.status === "not-found") {
      return { status: "not-found" };
    }
    if (claimDecision.status === "already-deleted") {
      return { status: "already-deleted" };
    }
    if (!claimDecision.claimable) {
      throw new HttpsError(
        "aborted",
        "Category deletion is already in progress. Retry after it completes.",
      );
    }
    if (
      replacementReference &&
      (!replacementSnapshot.exists ||
        !categoryAcceptsReferences(replacementSnapshot.data()))
    ) {
      throw new HttpsError(
        "failed-precondition",
        "The replacement category must be active.",
      );
    }
    transaction.set(
      reference,
      {
        deletionState: "deleting",
        deletionOperationToken,
        deletionRequestedAt: now(),
        deletionRequestedBy: caller.uid,
        deletionLeaseExpiresAt: timestampFromMillis(
          Date.now() + DELETION_LEASE_MS,
        ),
        ...(replacementCategoryId
          ? { deletionReplacementCategoryId: replacementCategoryId }
          : {
              deletionReplacementCategoryId: FieldValue.delete(),
            }),
        updatedAt: now(),
      },
      { merge: true },
    );
    return { status: "claimed" };
  });
  if (claim.status === "not-found") {
    return { categoryId, deleted: false, status: "not-found" };
  }
  if (claim.status === "already-deleted") {
    return {
      categoryId,
      deleted: true,
      status: "already-deleted",
    };
  }

  try {
    const [albumReferences, userReferences, grantReferences] =
      await Promise.all([
        db
          .collection("albums")
          .where("categoryId", "==", categoryId)
          .limit(401)
          .get(),
        db
          .collection("users")
          .where("allowedCategoryIds", "array-contains", categoryId)
          .limit(401)
          .get(),
        db
          .collectionGroup("grants")
          .where("targetId", "==", categoryId)
          .limit(401)
          .get(),
      ]);
    const referencedAlbums = albumReferences.docs;
    const categoryGrants = grantReferences.docs.filter((item) => {
      const segments = item.ref.path.split("/");
      return (
        item.data().type === "category" &&
        segments.length === 4 &&
        segments[0] === "users" &&
        segments[2] === "grants"
      );
    });
    const estimatedWrites =
      referencedAlbums.length +
      userReferences.size * (replacementCategoryId ? 2 : 1) +
      categoryGrants.length +
      3;
    if (
      albumReferences.size > 400 ||
      userReferences.size > 400 ||
      grantReferences.size > 400 ||
      estimatedWrites > 480
    ) {
      throw new HttpsError(
        "resource-exhausted",
        "This category migration is too large for an interactive operation.",
      );
    }
    if (
      !replacementCategoryId &&
      (referencedAlbums.length ||
        !userReferences.empty ||
        categoryGrants.length)
    ) {
      throw new HttpsError(
        "failed-precondition",
        "Reassign albums and revoke account grants before deleting this category.",
        {
          albumReferences: referencedAlbums.length,
          userReferences: userReferences.size,
          grantReferences: categoryGrants.length,
        },
      );
    }

    await db.runTransaction(async (transaction) => {
      const [currentCategory, currentReplacement] = await Promise.all([
        transaction.get(reference),
        replacementReference
          ? transaction.get(replacementReference)
          : Promise.resolve(null),
      ]);
      if (
        !currentCategory.exists ||
        currentCategory.data().deletedAt ||
        currentCategory.data().deletionState !== "deleting" ||
        currentCategory.data().deletionOperationToken !==
          deletionOperationToken
      ) {
        throw new HttpsError(
          "aborted",
          "The category deletion claim changed. Retry from the current category state.",
        );
      }
      if (
        replacementReference &&
        (!currentReplacement.exists ||
          !categoryAcceptsReferences(currentReplacement.data()))
      ) {
        throw new HttpsError(
          "failed-precondition",
          "The replacement category must remain active.",
        );
      }
      const categorySlug =
        typeof currentCategory.data().slug === "string"
          ? currentCategory.data().slug
          : "";
      const slugReference = categorySlug
        ? categorySlugReference(categorySlug)
        : null;
      const [
        slugReservation,
        currentAlbums,
        currentUsers,
        currentGrants,
      ] = await Promise.all([
        slugReference
          ? transaction.get(slugReference)
          : Promise.resolve(null),
        referencedAlbums.length
          ? transaction.getAll(
              ...referencedAlbums.map((album) => album.ref),
            )
          : Promise.resolve([]),
        userReferences.size
          ? transaction.getAll(
              ...userReferences.docs.map((user) => user.ref),
            )
          : Promise.resolve([]),
        categoryGrants.length
          ? transaction.getAll(
              ...categoryGrants.map((grant) => grant.ref),
            )
          : Promise.resolve([]),
      ]);
      const replacementName =
        currentReplacement &&
        typeof currentReplacement.data().name === "string"
          ? currentReplacement.data().name
          : "";
      currentAlbums.forEach((album) => {
        if (album.exists && album.data().categoryId === categoryId) {
          transaction.set(
            album.ref,
            {
              categoryId: replacementCategoryId,
              categoryName: replacementName,
              updatedAt: now(),
            },
            { merge: true },
          );
        }
      });
      const currentUsersById = new Map(
        currentUsers
          .filter((user) => user.exists)
          .map((user) => [user.id, user]),
      );
      const currentGrantsByUser = new Map();
      currentGrants.forEach((grant) => {
        if (
          !grant.exists ||
          grant.data().type !== "category" ||
          grant.data().targetId !== categoryId
        ) {
          return;
        }
        const uid = grant.ref.path.split("/")[1];
        const grants = currentGrantsByUser.get(uid) || [];
        grants.push(grant);
        currentGrantsByUser.set(uid, grants);
      });
      currentUsersById.forEach((user, uid) => {
        const allowedCategoryIds = Array.isArray(
          user.data().allowedCategoryIds,
        )
          ? user.data().allowedCategoryIds
          : [];
        if (!allowedCategoryIds.includes(categoryId)) return;
        const nextCategoryIds = [
          ...new Set(
            allowedCategoryIds.map((id) =>
              id === categoryId ? replacementCategoryId : id,
            ),
          ),
        ].filter(Boolean);
        transaction.set(
          user.ref,
          {
            allowedCategoryIds: nextCategoryIds,
            updatedAt: now(),
          },
          { merge: true },
        );
        if (!replacementCategoryId) return;
        const oldGrant = currentGrantsByUser.get(uid)?.[0];
        const replacementGrant = user.ref
          .collection("grants")
          .doc(
            `category_${hashKey(replacementCategoryId).slice(0, 32)}`,
          );
        transaction.set(
          replacementGrant,
          {
            schemaVersion: 2,
            type: "category",
            targetId: replacementCategoryId,
            active: true,
            createdBy:
              typeof oldGrant?.data().createdBy === "string"
                ? oldGrant.data().createdBy
                : caller.uid,
            createdAt: oldGrant?.data().createdAt || now(),
            updatedAt: now(),
            ...(typeof user.data().grantsVersion === "string"
              ? { grantsVersion: user.data().grantsVersion }
              : {}),
          },
          { merge: true },
        );
      });
      currentGrants.forEach((grant) => {
        if (
          grant.exists &&
          grant.data().type === "category" &&
          grant.data().targetId === categoryId
        ) {
          transaction.delete(grant.ref);
        }
      });
      transaction.set(
        reference,
        {
          deletedAt: now(),
          deletedBy: caller.uid,
          visibleInDropdown: false,
          deletionState: "deleted",
          deletionOperationToken: FieldValue.delete(),
          deletionRequestedAt: FieldValue.delete(),
          deletionRequestedBy: FieldValue.delete(),
          deletionLeaseExpiresAt: FieldValue.delete(),
          deletionReplacementCategoryId:
            replacementCategoryId || FieldValue.delete(),
          updatedAt: now(),
        },
        { merge: true },
      );
      if (
        slugReference &&
        slugReservation?.exists &&
        slugReservation.data().categoryId === categoryId
      ) {
        transaction.delete(slugReference);
      }
      tombstoneCreationLedgerInBatch(
        transaction,
        currentCategory.data().creationKeyHash,
        caller.uid,
        "category-deleted",
      );
    });
  } catch (error) {
    try {
      await db.runTransaction(async (transaction) => {
        const current = await transaction.get(reference);
        if (
          !current.exists ||
          current.data().deletedAt ||
          current.data().deletionState !== "deleting" ||
          current.data().deletionOperationToken !==
            deletionOperationToken
        ) {
          return;
        }
        transaction.set(
          reference,
          {
            deletionState: FieldValue.delete(),
            deletionOperationToken: FieldValue.delete(),
            deletionRequestedAt: FieldValue.delete(),
            deletionRequestedBy: FieldValue.delete(),
            deletionLeaseExpiresAt: FieldValue.delete(),
            deletionReplacementCategoryId: FieldValue.delete(),
            updatedAt: now(),
          },
          { merge: true },
        );
      });
    } catch (compensationError) {
      logger.error("Category deletion compensation failed", {
        categoryId,
        code: compensationError?.code || "unknown",
      });
    }
    throw error;
  }
  await writeAudit({
    actor: caller,
    action: "category.deleted",
    targetType: "category",
    targetId: categoryId,
  });
  return {
    categoryId,
    deleted: true,
    status: "deleted",
    migratedTo: replacementCategoryId || null,
  };
}

async function v2ReorderCategoriesHandler(request) {
  const caller = await requireAdmin(request);
  const data = objectInput(request.data || {});
  const categoryIds = idArrayInput(data.categoryIds, "categoryIds", { max: 100, optional: false });
  if (!categoryIds.length) throw new InputError("categoryIds must not be empty.", "categoryIds");
  const references = categoryIds.map((categoryId) => db.doc(`categories/${categoryId}`));
  const snapshots = await db.getAll(...references);
  if (
    snapshots.some(
      (item) =>
        !item.exists ||
        !categoryAcceptsReferences(item.data()),
    )
  ) {
    throw new HttpsError("failed-precondition", "Every reordered category must be active.");
  }
  const batch = db.batch();
  snapshots.forEach((item, index) => {
    batch.set(item.ref, { sortOrder: index, updatedAt: now() }, { merge: true });
  });
  await batch.commit();
  await writeAudit({
    actor: caller,
    action: "category.reordered",
    targetType: "category-list",
    targetId: "active",
    metadata: { count: snapshots.length },
  });
  return {
    categories: snapshots.map((item, index) => ({
      ...categoryProjection(item),
      sortOrder: index,
    })),
  };
}

exports.v2ListCategories = callable(CALL_OPTIONS, v2ListCategoriesHandler);
exports.v2UpsertCategory = callable(CALL_OPTIONS, v2UpsertCategoryHandler);
exports.v2DeleteCategory = callable(CALL_OPTIONS, v2DeleteCategoryHandler);
exports.v2ReorderCategories = callable(CALL_OPTIONS, v2ReorderCategoriesHandler);

function passcodeSummary(snapshot) {
  const passcode = snapshot.data();
  return {
    id: snapshot.id,
    label: typeof passcode.label === "string" ? passcode.label : "",
    active: passcode.active === true,
    hashVersion:
      typeof passcode.passcodeHashVersion === "string"
        ? passcode.passcodeHashVersion
        : "sha256-legacy",
    ...(timestampMillis(passcode.createdAt)
      ? { createdAt: timestampMillis(passcode.createdAt) }
      : {}),
    ...(timestampMillis(passcode.updatedAt)
      ? { updatedAt: timestampMillis(passcode.updatedAt) }
      : {}),
  };
}

async function v2ListPasscodesHandler(request) {
  await requireAdmin(request);
  const data = objectInput(request.data || {});
  const albumId = idInput(data.albumId, "albumId");
  const album = await db.doc(`albums/${albumId}`).get();
  if (!album.exists || album.data().deletedAt) throw new HttpsError("not-found", "Album not found.");
  const snapshot = await db
    .collection(`albums/${albumId}/passcodes`)
    .orderBy(FieldPath.documentId())
    .limit(100)
    .get();
  return { albumId, passcodes: snapshot.docs.map(passcodeSummary) };
}

async function createPasscodeHandler(
  request,
  { requireIdempotency = false } = {},
) {
  const caller = await requireAdmin(request);
  const data = objectInput(request.data || {});
  const albumId = idInput(data.albumId, "albumId");
  const label = stringInput(data.label || "Album access", "label", {
    min: 1,
    max: 100,
  });
  const passcode = passcodeInput(data.passcode, 8);
  const albumReference = db.doc(`albums/${albumId}`);
  const album = await albumReference.get();
  if (!album.exists || album.data().deletedAt) throw new HttpsError("not-found", "Album not found.");
  const creationKeyHash = idempotencyHash(data, caller, `passcode.create:${albumId}`);
  if (requireIdempotency) requireCreationKey(creationKeyHash);
  const reference = creationKeyHash
    ? db.doc(`albums/${albumId}/passcodes/v2_${creationKeyHash.slice(0, 32)}`)
    : db.collection(`albums/${albumId}/passcodes`).doc();
  const creationRequestHashValue = creationRequestHash(
    "passcode.create",
    { albumId, label },
  );
  const creationLedger = await reserveCreationLedger({
    creationKeyHash,
    operation: "passcode.create",
    actorUid: caller.uid,
    requestHash: creationRequestHashValue,
    targetType: "album-passcode",
    targetId: `${albumId}:${reference.id}`,
  });
  if (creationLedger.state === "tombstoned") {
    throw new HttpsError(
      "failed-precondition",
      "This passcode create request was revoked and cannot be replayed.",
    );
  }
  const existing = await reference.get();
  if (existing.exists) {
    const replayVerification = await verifyPasscodeRecord(
      passcode,
      existing.data(),
    );
    if (
      existing.data().label !== label ||
      replayVerification.valid !== true
    ) {
      throw new HttpsError(
        "failed-precondition",
        "This create request key was already used with different passcode details.",
      );
    }
    await completeCreationLedger(creationKeyHash);
    return {
      ...passcodeSummary(existing),
      idempotentReplay: true,
    };
  }
  if (creationLedger.state === "completed") {
    throw new HttpsError(
      "failed-precondition",
      "This passcode create request already completed and cannot recreate a revoked passcode.",
    );
  }
  const hashRecord = await createPasscodeRecord(passcode);
  const createResult = await db.runTransaction(async (transaction) => {
    const currentAlbum = await transaction.get(albumReference);
    const currentPasscode = await transaction.get(reference);
    const activePasscodes = await transaction.get(
      db
        .collection(`albums/${albumId}/passcodes`)
        .where("active", "==", true)
        .limit(21),
    );
    if (!currentAlbum.exists || currentAlbum.data().deletedAt) {
      throw new HttpsError("not-found", "Album not found.");
    }
    if (currentPasscode.exists) return "replay";
    if (activePasscodes.size >= 20) {
      throw new HttpsError(
        "resource-exhausted",
        "An album may have at most 20 active passcodes.",
      );
    }
    transaction.create(reference, {
      schemaVersion: 2,
      label,
      ...hashRecord,
      active: true,
      createdAt: now(),
      updatedAt: now(),
      createdBy: caller.uid,
      ...(creationKeyHash ? { creationKeyHash } : {}),
    });
    transaction.set(
      albumReference,
      {
        activePasscodeCount: activePasscodes.size + 1,
        updatedAt: now(),
      },
      { merge: true },
    );
    return "created";
  });
  if (createResult === "replay") {
    const replay = await reference.get();
    const replayVerification = replay.exists
      ? await verifyPasscodeRecord(passcode, replay.data())
      : { valid: false };
    if (
      !replay.exists ||
      replay.data().creationKeyHash !== creationKeyHash ||
      replay.data().label !== label ||
      replayVerification.valid !== true
    ) {
      throw new HttpsError(
        "failed-precondition",
        "This create request key was already used with different passcode details.",
      );
    }
    return {
      ...passcodeSummary(replay),
      idempotentReplay: true,
    };
  }
  await completeCreationLedger(creationKeyHash);
  await writeAudit({
    actor: caller,
    action: "passcode.created",
    targetType: "album-passcode",
    targetId: reference.id,
    metadata: { albumId },
  });
  return { id: reference.id, label, active: true, hashVersion: "scrypt-v1" };
}

async function setPasscodeActiveHandler(request) {
  const caller = await requireAdmin(request);
  const data = objectInput(request.data || {});
  const albumId = idInput(data.albumId, "albumId");
  const passcodeId = idInput(data.passcodeId, "passcodeId");
  const active = booleanInput(data.active, "active");
  const albumReference = db.doc(`albums/${albumId}`);
  const reference = db.doc(`albums/${albumId}/passcodes/${passcodeId}`);
  const changed = await db.runTransaction(async (transaction) => {
    const album = await transaction.get(albumReference);
    const passcode = await transaction.get(reference);
    const activePasscodes = await transaction.get(
      db
        .collection(`albums/${albumId}/passcodes`)
        .where("active", "==", true)
        .limit(21),
    );
    if (!album.exists || album.data().deletedAt) {
      throw new HttpsError("not-found", "Album not found.");
    }
    if (!passcode.exists) {
      throw new HttpsError("not-found", "Passcode not found.");
    }
    const wasActive = passcode.data().active === true;
    if (wasActive === active) {
      transaction.set(
        albumReference,
        { activePasscodeCount: activePasscodes.size, updatedAt: now() },
        { merge: true },
      );
      return false;
    }
    if (active && activePasscodes.size >= 20) {
      throw new HttpsError(
        "resource-exhausted",
        "An album may have at most 20 active passcodes.",
      );
    }
    transaction.set(
      reference,
      { active, updatedAt: now(), updatedBy: caller.uid },
      { merge: true },
    );
    transaction.set(
      albumReference,
      {
        activePasscodeCount:
          activePasscodes.size + (active ? 1 : -1),
        updatedAt: now(),
      },
      { merge: true },
    );
    return true;
  });
  await writeAudit({
    actor: caller,
    action: changed
      ? active
        ? "passcode.activated"
        : "passcode.paused"
      : "passcode.state-idempotent",
    targetType: "album-passcode",
    targetId: passcodeId,
    metadata: { albumId },
  });
  return { id: passcodeId, active };
}

async function deletePasscodeHandler(request) {
  const caller = await requireAdmin(request);
  const data = objectInput(request.data || {});
  const albumId = idInput(data.albumId, "albumId");
  const passcodeId = idInput(data.passcodeId, "passcodeId");
  const albumReference = db.doc(`albums/${albumId}`);
  const reference = db.doc(`albums/${albumId}/passcodes/${passcodeId}`);
  const deleted = await db.runTransaction(async (transaction) => {
    const album = await transaction.get(albumReference);
    const snapshot = await transaction.get(reference);
    const activePasscodes = await transaction.get(
      db
        .collection(`albums/${albumId}/passcodes`)
        .where("active", "==", true)
        .limit(21),
    );
    if (!snapshot.exists) return false;
    transaction.delete(reference);
    if (album.exists) {
      transaction.set(
        albumReference,
        {
          activePasscodeCount: Math.max(
            0,
            activePasscodes.size -
              (snapshot.data().active === true ? 1 : 0),
          ),
          updatedAt: now(),
        },
        { merge: true },
      );
    }
    tombstoneCreationLedgerInBatch(
      transaction,
      snapshot.data().creationKeyHash,
      caller.uid,
      "passcode-deleted",
    );
    return true;
  });
  if (!deleted) return { id: passcodeId, deleted: false };
  await writeAudit({
    actor: caller,
    action: "passcode.deleted",
    targetType: "album-passcode",
    targetId: passcodeId,
    metadata: { albumId },
  });
  return { id: passcodeId, deleted: true };
}

exports.v2ListPasscodes = callable(CALL_OPTIONS, v2ListPasscodesHandler);
exports.v2CreatePasscode = callable(CALL_OPTIONS, async (request) => ({
  passcode: await createPasscodeHandler(request, {
    requireIdempotency: true,
  }),
}));
exports.v2SetPasscodeActive = callable(CALL_OPTIONS, async (request) => {
  await setPasscodeActiveHandler(request);
  const data = objectInput(request.data || {});
  const snapshot = await db
    .doc(
      `albums/${idInput(data.albumId, "albumId")}/passcodes/${idInput(
        data.passcodeId,
        "passcodeId",
      )}`,
    )
    .get();
  return { passcode: passcodeSummary(snapshot) };
});
exports.v2DeletePasscode = callable(CALL_OPTIONS, deletePasscodeHandler);

function sanitizeSiteContent(data = {}) {
  const content = { schemaVersion: 2 };
  for (const field of SITE_CONTENT_FIELDS) {
    const sizeDecision = titleSizeDecision(field, data[field]);
    if (field === "highlightsMode") {
      content[field] = ["masonry", "rotation"].includes(data[field]) ? data[field] : "masonry";
    } else if (sizeDecision.reason !== "unsupported-field") {
      content[field] = sizeDecision.valid
        ? sizeDecision.value
        : SITE_CONTENT_SIZE_DEFAULTS[field];
    } else {
      content[field] = typeof data[field] === "string" ? data[field] : "";
    }
  }
  return content;
}

function validSiteContentUrl(field, value) {
  if (!value) return true;
  try {
    const parsed = new URL(value);
    if (parsed.protocol === "https:") return true;
    return (
      field === "emailUrl" &&
      parsed.protocol === "mailto:" &&
      !/[\r\n]/u.test(value)
    );
  } catch {
    return false;
  }
}

async function v2GetSiteContentHandler() {
  const snapshot = await db.doc("siteContent/home").get();
  return { content: sanitizeSiteContent(snapshot.exists ? snapshot.data() : {}) };
}

async function v2UpdateSiteContentHandler(request) {
  const caller = await requireAdmin(request);
  const data = objectInput(request.data || {});
  const contentInput = objectInput(data.content || data);
  const payload = { schemaVersion: 2 };
  for (const field of SITE_CONTENT_FIELDS) {
    if (!(field in contentInput)) continue;
    const sizeDecision = titleSizeDecision(field, contentInput[field]);
    if (field === "highlightsMode") {
      payload[field] = enumInput(contentInput[field], field, ["masonry", "rotation"]);
    } else if (sizeDecision.reason !== "unsupported-field") {
      if (!sizeDecision.valid) {
        throw new InputError(
          `${field} must be between ${sizeDecision.minimum} and ${sizeDecision.maximum} rem.`,
          field,
        );
      }
      payload[field] = sizeDecision.value;
    } else if (field.endsWith("Url")) {
      const value = optionalString(contentInput[field], field, 500);
      if (!validSiteContentUrl(field, value)) {
        throw new InputError(
          `${field} must be an HTTPS URL${field === "emailUrl" ? " or mailto address" : ""}.`,
          field,
        );
      }
      payload[field] = value;
    } else {
      payload[field] = optionalString(contentInput[field], field, field.includes("Body") ? 5000 : 500);
    }
  }
  payload.updatedAt = now();
  await db.doc("siteContent/home").set(payload, { merge: true });
  await writeAudit({
    actor: caller,
    action: "site-content.updated",
    targetType: "site-content",
    targetId: "home",
    metadata: { fieldCount: Object.keys(payload).length - 2 },
  });
  return v2GetSiteContentHandler();
}

exports.v2GetSiteContent = callable(CALL_OPTIONS, v2GetSiteContentHandler);
exports.v2UpdateSiteContent = callable(CALL_OPTIONS, v2UpdateSiteContentHandler);

function isSafeLeafPath(storagePath, prefix) {
  if (typeof storagePath !== "string" || storagePath.length > 1024 || !storagePath.startsWith(prefix)) {
    return false;
  }
  const leaf = storagePath.slice(prefix.length);
  return (
    leaf.length > 0 &&
    leaf.length <= 255 &&
    !leaf.includes("/") &&
    !leaf.includes("\\") &&
    !leaf.includes("..") &&
    !/[\u0000-\u001f\u007f]/.test(leaf)
  );
}

async function signHomepageMedia(snapshot, type) {
  const document = snapshot.data();
  const resolved = await resolveHomepageMediaPath(snapshot, type);
  if (!resolved) {
    return null;
  }
  const expiresAt = Date.now() + MEDIA_URL_MS;
  const url = await signedReadUrl(resolved.storagePath, null, MEDIA_URL_MS);
  const contentType =
    typeof resolved.media?.contentType === "string"
      ? resolved.media.contentType
      : "image/jpeg";
  const format =
    contentType === "image/webp" ? "webp" : contentType === "image/avif" ? "avif" : "jpeg";
  const capabilities = {
    viewMetadata: true,
    viewPreview: true,
    viewOriginal: false,
    downloadOriginal: false,
    manage: false,
  };
  return {
    id: snapshot.id,
    displayName:
      (typeof document.title === "string" && document.title) ||
      (type === "feature" ? "Signature image" : "Highlight"),
    alt: typeof document.alt === "string" ? document.alt : "",
    width:
      Number.isFinite(resolved.media?.width) && resolved.media.width > 0
        ? resolved.media.width
        : 1,
    height:
      Number.isFinite(resolved.media?.height) && resolved.media.height > 0
        ? resolved.media.height
        : 1,
    size: Number.isFinite(resolved.media?.size) ? resolved.media.size : 0,
    previewVariants: [
      {
        url,
        width:
          Number.isFinite(resolved.media?.width) && resolved.media.width > 0
            ? resolved.media.width
            : 1,
        height:
          Number.isFinite(resolved.media?.height) && resolved.media.height > 0
            ? resolved.media.height
            : 1,
        format,
        expiresAt,
      },
    ],
    capabilities,
  };
}

async function adminHomepageMedia(snapshot, type) {
  const document = snapshot.data();
  const resolved = await resolveHomepageMediaPath(snapshot, type);
  const expiresAt = resolved ? Date.now() + MEDIA_URL_MS : null;
  return {
    id: snapshot.id,
    displayName:
      (typeof document.title === "string" && document.title) ||
      (typeof resolved?.media?.filename === "string" && resolved.media.filename) ||
      (type === "feature" ? "Signature image" : "Highlight"),
    alt: typeof document.alt === "string" ? document.alt : "",
    active: document.active === true,
    order: Number.isFinite(document.order) ? document.order : 0,
    status: document.deletedAt
      ? "deleted"
      : resolved
        ? resolved.media?.processingState === "failed"
          ? "failed"
          : resolved.media?.processingState === "processing"
            ? "processing"
            : "ready"
        : "failed",
    ...(resolved
      ? {
          previewUrl: await signedReadUrl(resolved.storagePath, null, MEDIA_URL_MS),
          expiresAt,
        }
      : { error: "Media metadata is unavailable." }),
  };
}

async function v2GetPublicHomepageHandler() {
  const [contentSnapshot, featureSnapshot, highlightsSnapshot] = await Promise.all([
    db.doc("siteContent/home").get(),
    db.doc("homepageFeatureImages/primary").get(),
    db.collection("homepageCycleImages").where("active", "==", true).limit(40).get(),
  ]);
  const feature =
    featureSnapshot.exists &&
    featureSnapshot.data().active === true &&
    !featureSnapshot.data().deletedAt
      ? await signHomepageMedia(featureSnapshot, "feature")
      : null;
  const activeHighlights = highlightsSnapshot.docs
    .filter((item) => !item.data().deletedAt)
    .sort(
      (left, right) =>
        (Number(left.data().order) || 0) - (Number(right.data().order) || 0) ||
        left.id.localeCompare(right.id),
    );
  const highlights = await Promise.all(
    activeHighlights.map((item) => signHomepageMedia(item, "highlight")),
  );
  return {
    content: sanitizeSiteContent(contentSnapshot.exists ? contentSnapshot.data() : {}),
    feature,
    highlights: highlights.filter(Boolean),
  };
}

async function v2ListHomepageMediaHandler(request) {
  await requireAdmin(request);
  const [featureSnapshot, highlightsSnapshot] = await Promise.all([
    db.doc("homepageFeatureImages/primary").get(),
    db.collection("homepageCycleImages").orderBy(FieldPath.documentId()).limit(100).get(),
  ]);
  return {
    feature: featureSnapshot.exists ? await adminHomepageMedia(featureSnapshot, "feature") : null,
    highlights: await Promise.all(
      highlightsSnapshot.docs.map((item) => adminHomepageMedia(item, "highlight")),
    ),
    mode: (await v2GetSiteContentHandler()).content.highlightsMode,
  };
}

async function v2UpdateHomepageMediaHandler(request) {
  const caller = await requireAdmin(request);
  const data = objectInput(request.data || {});
  const mediaId = idInput(data.mediaId, "mediaId");
  const type = data.type
    ? enumInput(data.type, "type", ["feature", "highlight"])
    : mediaId === "primary"
      ? "feature"
      : "highlight";
  const reference =
    type === "feature"
      ? db.doc("homepageFeatureImages/primary")
      : db.doc(`homepageCycleImages/${mediaId}`);
  const snapshot = await reference.get();
  if (!snapshot.exists || snapshot.data().deletedAt) {
    throw new HttpsError("not-found", "Homepage media not found.");
  }
  const payload = { updatedAt: now() };
  if (snapshot.data().mediaId) {
    payload.storagePath = FieldValue.delete();
    payload.filename = FieldValue.delete();
  }
  if ("active" in data) payload.active = booleanInput(data.active, "active");
  if ("title" in data) payload.title = optionalString(data.title, "title", 160);
  if ("alt" in data) payload.alt = optionalString(data.alt, "alt", 300);
  if (type === "highlight" && "order" in data) {
    payload.order = numberInput(data.order, "order", { min: 0, max: 10000, integer: true });
  }
  await reference.set(payload, { merge: true });
  await writeAudit({
    actor: caller,
    action: "homepage-media.updated",
    targetType: type,
    targetId: mediaId,
  });
  return { media: await adminHomepageMedia(await reference.get(), type) };
}

async function v2ReorderHomepageHighlightsHandler(request) {
  const caller = await requireAdmin(request);
  const data = objectInput(request.data || {});
  if (!Array.isArray(data.mediaIds)) {
    throw new InputError("mediaIds must be an array.", "mediaIds");
  }
  const mediaIds = idArrayInput(data.mediaIds, "mediaIds", {
    max: 100,
    optional: false,
  });
  if (mediaIds.length !== data.mediaIds.length) {
    throw new InputError("mediaIds must not contain duplicates.", "mediaIds");
  }
  const existing = await db
    .collection("homepageCycleImages")
    .orderBy(FieldPath.documentId())
    .limit(101)
    .get();
  const activeRecords = existing.docs.filter(
    (item) => !item.data().deletedAt,
  );
  if (activeRecords.length > 100) {
    throw new HttpsError(
      "resource-exhausted",
      "There are too many Highlights for interactive ordering.",
    );
  }
  const expectedIds = new Set(activeRecords.map((item) => item.id));
  if (
    mediaIds.length !== expectedIds.size ||
    mediaIds.some((mediaId) => !expectedIds.has(mediaId))
  ) {
    throw new HttpsError(
      "aborted",
      "The Highlight list changed. Refresh before reordering.",
    );
  }
  const batch = db.batch();
  mediaIds.forEach((mediaId, index) => {
    batch.set(
      db.doc(`homepageCycleImages/${mediaId}`),
      { order: index, updatedAt: now(), updatedBy: caller.uid },
      { merge: true },
    );
  });
  await batch.commit();
  await writeAudit({
    actor: caller,
    action: "homepage-highlights.reordered",
    targetType: "homepage-highlight-list",
    targetId: "active",
    metadata: { count: mediaIds.length },
  });
  return { mediaIds };
}

async function v2DeleteHomepageMediaHandler(request) {
  const caller = await requireAdmin(request);
  const data = objectInput(request.data || {});
  const mediaId = idInput(data.mediaId, "mediaId");
  const type = data.type
    ? enumInput(data.type, "type", ["feature", "highlight"])
    : mediaId === "primary"
      ? "feature"
      : "highlight";
  const reference =
    type === "feature"
      ? db.doc("homepageFeatureImages/primary")
      : db.doc(`homepageCycleImages/${mediaId}`);
  const snapshot = await reference.get();
  if (!snapshot.exists) return { mediaId, deleted: false };
  const jobReference = deletionJobReference(
    "homepage-media-purge",
    `${type}:${mediaId}`,
  );
  if (!snapshot.data().deletedAt) {
    await reference.set(
      {
        activeBeforeDelete: snapshot.data().active === true,
        active: false,
        deletedAt: now(),
        deletedBy: caller.uid,
        deletionState: "recoverable",
        updatedAt: now(),
      },
      { merge: true },
    );
    await writeAudit({
      actor: caller,
      action: "homepage-media.soft-deleted",
      targetType: type,
      targetId: mediaId,
    });
  }
  const job = await jobReference.get();
  if (!job.exists || !snapshot.data().deletedAt) {
    const deletedAt =
      snapshot.data().deletedAt?.toMillis?.() ||
      Date.now();
    await jobReference.set({
      type: "homepage-media-purge",
      mediaId,
      homepageMediaType: type,
      status: "waiting-retention",
      eligibleAt: timestampFromMillis(deletedAt + SOFT_DELETE_MS),
      progress: 0,
      createdAt: snapshot.data().deletedAt || now(),
      updatedAt: now(),
      createdBy: caller.uid,
    });
  }
  return { mediaId, deleted: true, jobId: jobReference.id, recoverableDays: 30 };
}

async function v2RestoreHomepageMediaHandler(request) {
  const caller = await requireAdmin(request);
  const data = objectInput(request.data || {});
  const mediaId = idInput(data.mediaId, "mediaId");
  const type = data.type
    ? enumInput(data.type, "type", ["feature", "highlight"])
    : mediaId === "primary"
      ? "feature"
      : "highlight";
  const reference =
    type === "feature"
      ? db.doc("homepageFeatureImages/primary")
      : db.doc(`homepageCycleImages/${mediaId}`);
  const jobReference = deletionJobReference(
    "homepage-media-purge",
    `${type}:${mediaId}`,
  );
  const restored = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference);
    const job = await transaction.get(jobReference);
    if (!snapshot.exists) {
      throw new HttpsError("not-found", "Homepage media not found.");
    }
    const media = snapshot.data();
    if (!media.deletedAt) return false;
    const jobData = job.exists ? job.data() : null;
    assertRestoreAvailable(media, jobData);
    transaction.set(
      reference,
      {
        active: media.activeBeforeDelete === true,
        activeBeforeDelete: FieldValue.delete(),
        deletedAt: FieldValue.delete(),
        deletedBy: FieldValue.delete(),
        deletionState: FieldValue.delete(),
        purgeJobId: FieldValue.delete(),
        purgeClaimToken: FieldValue.delete(),
        purgeClaimedAt: FieldValue.delete(),
        updatedAt: now(),
      },
      { merge: true },
    );
    if (job.exists && canCancelDeletionJob(jobData)) {
      transaction.set(
        jobReference,
        {
          status: "cancelled",
          claimToken: FieldValue.delete(),
          leaseExpiresAt: FieldValue.delete(),
          updatedAt: now(),
        },
        { merge: true },
      );
    }
    return true;
  });
  if (restored) {
    await writeAudit({
      actor: caller,
      action: "homepage-media.restored",
      targetType: type,
      targetId: mediaId,
    });
  }
  return {
    restored,
    media: await adminHomepageMedia(await reference.get(), type),
  };
}

exports.v2GetPublicHomepage = callable(CALL_OPTIONS, v2GetPublicHomepageHandler);
exports.v2ListHomepageMedia = callable(CALL_OPTIONS, v2ListHomepageMediaHandler);
exports.v2UpdateHomepageMedia = callable(CALL_OPTIONS, v2UpdateHomepageMediaHandler);
exports.v2ReorderHomepageHighlights = callable(
  CALL_OPTIONS,
  v2ReorderHomepageHighlightsHandler,
);
exports.v2DeleteHomepageMedia = callable(CALL_OPTIONS, v2DeleteHomepageMediaHandler);
exports.v2RestoreHomepageMedia = callable(
  CALL_OPTIONS,
  v2RestoreHomepageMediaHandler,
);

async function v2ListPublicAlbumsHandler(request) {
  const data = objectInput(request.data || {});
  const cursor = validateCursor(data.cursor);
  let query = db
    .collection("albums")
    .orderBy(FieldPath.documentId())
    .limit(MAX_PAGE_SIZE);
  if (cursor) query = query.startAfter(cursor);
  const [albumSnapshot, categoryResult] = await Promise.all([
    query.get(),
    v2ListCategoriesHandler({ ...request, auth: null, data: {} }),
  ]);
  const liveDocs = albumSnapshot.docs.filter((item) => !item.data().deletedAt);
  const albums = await Promise.all(
    liveDocs.map(async (snapshot) => {
      const album = snapshot.data();
      return albumProjectionWithCover(snapshot, {
        downloadOriginal: album.downloadsEnabled === true,
      });
    }),
  );
  return {
    albums,
    categories: categoryResult.categories,
    nextCursor:
      albumSnapshot.size === MAX_PAGE_SIZE
        ? albumSnapshot.docs[albumSnapshot.docs.length - 1].id
        : null,
  };
}

exports.v2ListPublicAlbums = callable(CALL_OPTIONS, v2ListPublicAlbumsHandler);

async function v2GetPublicAlbumSummaryHandler(request) {
  const data = objectInput(request.data || {});
  const albumSnapshot = await resolveAlbumSnapshot(data);
  const album = albumSnapshot.data();
  return {
    album: await albumProjectionWithCover(albumSnapshot, {
      downloadOriginal: album.downloadsEnabled === true,
    }),
  };
}

exports.v2GetPublicAlbumSummary = callable(
  CALL_OPTIONS,
  v2GetPublicAlbumSummaryHandler,
);

async function v2AdminOverviewHandler(request) {
  await requireAdmin(request);
  const limits = {
    albums: 5000,
    users: 5000,
    media: 5000,
    downloads: 500,
    deletions: 500,
  };
  const sectionNames = Object.keys(limits);
  const settled = await Promise.allSettled([
    db.collection("albums").limit(limits.albums + 1).get(),
    db.collection("users").limit(limits.users + 1).get(),
    db.collection("mediaObjects").limit(limits.media + 1).get(),
    db.collection("downloadJobs").limit(limits.downloads + 1).get(),
    db.collection("deletionJobs").limit(limits.deletions + 1).get(),
  ]);
  const results = Object.fromEntries(
    sectionNames.map((section, index) => [section, settled[index]]),
  );
  const sectionDocs = (section) =>
    results[section].status === "fulfilled"
      ? results[section].value.docs.slice(0, limits[section])
      : null;
  const albumDocs = sectionDocs("albums");
  const userDocs = sectionDocs("users");
  const mediaDocs = sectionDocs("media");
  const downloadDocs = sectionDocs("downloads");
  const deletionDocs = sectionDocs("deletions");
  const liveAlbums = albumDocs?.filter((item) => !item.data().deletedAt);
  const liveMedia = mediaDocs?.filter((item) => !item.data().deletedAt);
  const jobs = [
    ...(downloadDocs || []),
    ...(deletionDocs || []),
  ];
  const errors = sectionNames.flatMap((section) =>
    results[section].status === "rejected"
      ? [
          {
            section,
            message: `${section} metrics are temporarily unavailable.`,
          },
        ]
      : [],
  );
  return {
    albums: liveAlbums
      ? {
          total: liveAlbums.length,
          public: liveAlbums.filter(
            (item) => item.data().visibility === "public",
          ).length,
          locked: liveAlbums.filter(
            (item) => item.data().visibility === "locked",
          ).length,
          deleted: albumDocs.length - liveAlbums.length,
        }
      : null,
    media: liveMedia
      ? {
          total: liveMedia.length,
          processing: liveMedia.filter((item) =>
            ["queued", "processing"].includes(
              item.data().processingState,
            ),
          ).length,
          failed: liveMedia.filter(
            (item) => item.data().processingState === "failed",
          ).length,
        }
      : null,
    users: userDocs
      ? {
          total: userDocs.filter((item) => !item.data().deletedAt).length,
          disabled: userDocs.filter(
            (item) =>
              item.data().disabled === true ||
              Boolean(item.data().deletedAt),
          ).length,
        }
      : null,
    jobs:
      downloadDocs || deletionDocs
        ? {
            active: jobs.filter((item) =>
              ["waiting-retention", "queued", "running"].includes(
                item.data().status,
              ),
            ).length,
            failed: jobs.filter(
              (item) => item.data().status === "failed",
            ).length,
            partial: !downloadDocs || !deletionDocs,
          }
        : null,
    storageBytes: liveMedia
      ? liveMedia.reduce(
          (sum, item) => sum + (Number(item.data().size) || 0),
          0,
        )
      : null,
    errors,
    truncated: Object.fromEntries(
      sectionNames.map((section) => [
        section,
        results[section].status === "fulfilled" &&
          results[section].value.size > limits[section],
      ]),
    ),
  };
}

async function v2ListAuditEventsHandler(request) {
  await requireAdmin(request);
  const data = objectInput(request.data || {});
  const limit =
    data.limit === undefined
      ? MAX_PAGE_SIZE
      : numberInput(data.limit, "limit", { min: 1, max: MAX_PAGE_SIZE, integer: true });
  const cursor = data.cursor ? idInput(data.cursor, "cursor") : "";
  let query = db
    .collection("auditEvents")
    .orderBy("createdAt", "desc")
    .orderBy(FieldPath.documentId(), "desc")
    .limit(limit + 1);
  if (cursor) {
    const cursorSnapshot = await db.doc(`auditEvents/${cursor}`).get();
    if (!cursorSnapshot.exists) {
      throw new HttpsError("invalid-argument", "The audit cursor is no longer available.");
    }
    query = query.startAfter(cursorSnapshot);
  }
  const snapshot = await query.get();
  const page = snapshot.docs.slice(0, limit);
  return {
    events: page.map((item) => {
      const event = item.data();
      return {
        id: item.id,
        actorUid: event.actorUid || "system",
        actorRole: event.actorRole || "unknown",
        action: event.action || "",
        targetType: event.targetType || "",
        targetId: event.targetId || "",
        outcome: event.outcome || "unknown",
        metadata: event.metadata || {},
        createdAt: timestampMillis(event.createdAt) || 0,
        summary:
          typeof event.metadata?.summary === "string"
            ? event.metadata.summary
            : event.action || "",
      };
    }),
    nextCursor: snapshot.docs.length > page.length ? page[page.length - 1].id : null,
  };
}

async function v2ListJobsHandler(request) {
  await requireAdmin(request);
  const data = objectInput(request.data || {});
  const type = data.type ? enumInput(data.type, "type", ["download", "deletion"]) : "";
  const [downloadSnapshot, deletionSnapshot] = await Promise.all([
    type === "deletion"
      ? Promise.resolve({ docs: [] })
      : db.collection("downloadJobs").orderBy(FieldPath.documentId(), "desc").limit(MAX_PAGE_SIZE).get(),
    type === "download"
      ? Promise.resolve({ docs: [] })
      : db.collection("deletionJobs").orderBy(FieldPath.documentId(), "desc").limit(MAX_PAGE_SIZE).get(),
  ]);
  return {
    jobs: [
      ...downloadSnapshot.docs.map((item) => downloadJobProjection(item.id, item.data())),
      ...deletionSnapshot.docs.map((item) =>
        deletionJobProjection(item.id, item.data()),
      ),
    ].slice(0, MAX_PAGE_SIZE),
  };
}

async function v2ListDiagnosticsHandler(request) {
  await requireAdmin(request);
  const albums = await db.collection("albums").orderBy(FieldPath.documentId()).limit(250).get();
  const issues = [];
  for (const albumSnapshot of albums.docs) {
    const album = albumSnapshot.data();
    if (album.deletedAt) continue;
    if (!["public", "locked"].includes(album.visibility)) {
      issues.push({ type: "invalid-album-visibility", albumId: albumSnapshot.id });
    }
    if ((album.coverMediaId || album.coverImagePath) && !(await resolveAlbumCoverPath(albumSnapshot.id, album))) {
      issues.push({ type: "invalid-cover-media", albumId: albumSnapshot.id });
    }
    if (album.categoryId && !(await categoryIsLive(album))) {
      issues.push({ type: "stale-category-reference", albumId: albumSnapshot.id });
    }
    if (issues.length >= 100) break;
  }
  const grouped = new Map();
  issues.forEach((issue) => {
    const current = grouped.get(issue.type) || { count: 0, sample: issue.albumId };
    current.count += 1;
    grouped.set(issue.type, current);
  });
  return {
    diagnostics: [...grouped.entries()].map(([kind, value]) => ({
      id: kind,
      severity:
        kind === "invalid-album-visibility" ? "critical" : "warning",
      kind,
      summary:
        kind === "stale-category-reference"
          ? "Albums reference a deleted or missing category."
          : kind === "invalid-cover-media"
            ? "Albums contain invalid cover media metadata."
            : "Albums contain an unsupported visibility value.",
      count: value.count,
    })),
    checkedAlbums: albums.size,
    truncated: albums.size >= 250 || issues.length >= 100,
    generatedAt: Date.now(),
  };
}

exports.v2AdminOverview = callable(CALL_OPTIONS, v2AdminOverviewHandler);
exports.v2ListAuditEvents = callable(CALL_OPTIONS, v2ListAuditEventsHandler);
exports.v2ListJobs = callable(CALL_OPTIONS, v2ListJobsHandler);
exports.v2ListDiagnostics = callable(CALL_OPTIONS, v2ListDiagnosticsHandler);

const ALLOWED_IMAGE_CONTENT_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);

function uploadTarget(data, filename) {
  const assetClass = enumInput(data.assetClass, "assetClass", [
    "photo",
    "cover",
    "feature",
    "highlight",
  ]);
  const leaf = `${Date.now()}-${crypto.randomBytes(6).toString("hex")}-${safeFilename(filename)}`;
  if (assetClass === "photo") {
    const albumId = idInput(data.albumId, "albumId");
    const photoId = data.photoId
      ? idInput(data.photoId, "photoId")
      : db.collection(`albums/${albumId}/photos`).doc().id;
    const variant = data.variant
      ? enumInput(data.variant, "variant", ["original", "preview"])
      : "original";
    const folder = variant === "original" ? "originals" : "previews";
    return {
      assetClass,
      albumId,
      photoId,
      variant,
      storagePath: `albums/${albumId}/photos/${photoId}/${folder}/${leaf}`,
    };
  }
  if (assetClass === "cover") {
    const albumId = idInput(data.albumId, "albumId");
    return {
      assetClass,
      albumId,
      storagePath: `albums/${albumId}/covers/${leaf}`,
    };
  }
  if (assetClass === "feature") {
    return {
      assetClass,
      mediaId: "primary",
      storagePath: `homepageFeature/primary/${leaf}`,
    };
  }
  const mediaId = data.mediaId ? idInput(data.mediaId, "mediaId") : db.collection("homepageCycleImages").doc().id;
  return {
    assetClass,
    mediaId,
    storagePath: `homepageCycle/${mediaId}/${leaf}`,
  };
}

async function v2BeginUploadHandler(request) {
  const caller = await requireAdmin(request);
  const data = objectInput(request.data || {});
  const filename = stringInput(data.filename, "filename", { min: 1, max: 180 });
  const contentType = stringInput(data.contentType, "contentType", { min: 1, max: 100 }).toLowerCase();
  if (!ALLOWED_IMAGE_CONTENT_TYPES.has(contentType)) {
    throw new HttpsError("invalid-argument", "This image content type is not supported.");
  }
  const target = uploadTarget(data, filename);
  const maxBytes = target.assetClass === "photo" && target.variant === "original"
    ? 100 * 1024 * 1024
    : 25 * 1024 * 1024;
  const size = numberInput(data.size, "size", { min: 1, max: maxBytes, integer: true });
  if (target.albumId) {
    const album = await db.doc(`albums/${target.albumId}`).get();
    if (!album.exists || album.data().deletedAt) {
      throw new HttpsError("not-found", "Album not found.");
    }
  }
  const token = crypto.randomBytes(32).toString("base64url");
  const tokenHash = hashKey(token);
  const uploadPath = `upload-staging/${tokenHash}/source`;
  const expiresAt = Date.now() + 60 * 60 * 1000;
  const file = bucket.file(uploadPath);
  const sessionReference = db.doc(
    `_security/uploadSessions/sessions/${tokenHash}`,
  );
  await sessionReference.set({
    ...target,
    uploadPath,
    filename: safeFilename(filename),
    contentType,
    expectedSize: size,
    actorUid: caller.uid,
    status: "pending",
    createdAt: now(),
    expiresAt: timestampFromMillis(expiresAt),
    cleanupAt: timestampFromMillis(expiresAt),
    expireAt: timestampFromMillis(
      expiresAt + 7 * 24 * 60 * 60 * 1000,
    ),
  });
  let resumableUrl;
  try {
    [resumableUrl] = await file.createResumableUpload({
      metadata: {
        contentType,
        cacheControl: "private, max-age=0, no-store",
        metadata: {
          uploadSession: tokenHash,
          uploadedBy: caller.uid,
        },
      },
    });
  } catch (error) {
    await sessionReference.set(
      {
        status: "failed",
        failureCode: "resumable-session-create-failed",
        cleanupAt: now(),
      },
      { merge: true },
    );
    throw error;
  }
  return {
    uploadId: tokenHash.slice(0, 24),
    uploadUrl: resumableUrl,
    resumableUrl,
    finalizeToken: token,
    expiresAt,
    requiredHeaders: { "Content-Type": contentType },
    assetClass: target.assetClass,
    mediaId: target.mediaId || target.photoId || null,
  };
}

async function claimUploadFinalization(reference, caller, data) {
  const finalizeClaimToken = crypto.randomBytes(24).toString("base64url");
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference);
    if (!snapshot.exists) {
      throw new HttpsError(
        "permission-denied",
        "The upload session is invalid or expired.",
      );
    }
    const session = snapshot.data();
    if (session.actorUid !== caller.uid) {
      throw new HttpsError(
        "permission-denied",
        "The upload session is invalid or expired.",
      );
    }
    if (
      data.mediaId &&
      idInput(data.mediaId, "mediaId") !==
        (session.mediaId || session.photoId)
    ) {
      throw new HttpsError(
        "failed-precondition",
        "The media id does not match the upload session.",
      );
    }
    const decision = uploadFinalizeClaimDecision(session);
    if (decision.completed) {
      return { claimed: false, completed: true, session };
    }
    if (!decision.claimable) {
      if (decision.reason === "active-finalize-lease") {
        throw new HttpsError(
          "aborted",
          "This upload is already being finalized. Retry shortly.",
        );
      }
      throw new HttpsError(
        decision.reason === "expired" ||
          decision.reason === "retry-window-expired"
          ? "permission-denied"
          : "failed-precondition",
        decision.reason === "expired" ||
          decision.reason === "retry-window-expired"
          ? "The upload session is invalid or expired."
          : "This upload session can no longer be finalized.",
      );
    }
    const finalizeLeaseExpiresAt = Date.now() + UPLOAD_FINALIZE_LEASE_MS;
    transaction.set(
      reference,
      {
        status: "finalizing",
        finalizeClaimToken,
        finalizeClaimedAt: now(),
        finalizeLeaseExpiresAt: timestampFromMillis(finalizeLeaseExpiresAt),
        cleanupAt: timestampFromMillis(finalizeLeaseExpiresAt + 30 * 1000),
        expireAt: timestampFromMillis(
          Date.now() +
            UPLOAD_PROCESSING_RETRY_MS +
            UPLOAD_SESSION_TTL_GRACE_MS,
        ),
        failureCode: FieldValue.delete(),
      },
      { merge: true },
    );
    return {
      claimed: true,
      completed: false,
      finalizeClaimToken,
      session: {
        ...session,
        status: "finalizing",
        finalizeClaimToken,
        finalizeLeaseExpiresAt: timestampFromMillis(finalizeLeaseExpiresAt),
      },
    };
  });
}

async function updateUploadFinalizeClaim(
  reference,
  finalizeClaimToken,
  fields = {},
) {
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference);
    const session = snapshot.exists ? snapshot.data() : null;
    const finalizeLeaseExpiresAt = timestampMillis(
      session?.finalizeLeaseExpiresAt,
    );
    if (
      !session ||
      session.status !== "finalizing" ||
      session.finalizeClaimToken !== finalizeClaimToken ||
      !finalizeLeaseExpiresAt ||
      finalizeLeaseExpiresAt <= Date.now()
    ) {
      throw new HttpsError(
        "aborted",
        "The upload finalization claim is no longer active.",
      );
    }
    const extendedLeaseExpiresAt = Date.now() + UPLOAD_FINALIZE_LEASE_MS;
    transaction.set(
      reference,
      {
        ...fields,
        finalizeLeaseExpiresAt: timestampFromMillis(extendedLeaseExpiresAt),
        cleanupAt: timestampFromMillis(extendedLeaseExpiresAt + 30 * 1000),
      },
      { merge: true },
    );
    return {
      ...session,
      ...fields,
      finalizeLeaseExpiresAt: timestampFromMillis(extendedLeaseExpiresAt),
    };
  });
}

async function releaseUploadFinalizeClaim(
  reference,
  finalizeClaimToken,
  error,
) {
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference);
    if (
      !snapshot.exists ||
      snapshot.data().status !== "finalizing" ||
      snapshot.data().finalizeClaimToken !== finalizeClaimToken
    ) {
      return;
    }
    const retryUntil = Date.now() + UPLOAD_RETRY_WINDOW_MS;
    transaction.set(
      reference,
      {
        status: "retryable",
        retryUntil: timestampFromMillis(retryUntil),
        cleanupAt: timestampFromMillis(retryUntil),
        finalizeClaimToken: FieldValue.delete(),
        finalizeLeaseExpiresAt: FieldValue.delete(),
        failureCode:
          error instanceof HttpsError
            ? String(error.code).slice(0, 80)
            : "finalization-interrupted",
        updatedAt: now(),
      },
      { merge: true },
    );
  }).catch((releaseError) => {
    logger.error("Upload finalization claim could not be released", {
      sessionId: reference.id,
      code: releaseError?.code || "release-failed",
    });
  });
}

async function rejectUploadFinalizeClaim(
  reference,
  finalizeClaimToken,
  rejectionCode,
) {
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference);
    if (
      !snapshot.exists ||
      snapshot.data().status !== "finalizing" ||
      snapshot.data().finalizeClaimToken !== finalizeClaimToken
    ) {
      return;
    }
    transaction.set(
      reference,
      {
        status: "rejected",
        rejectedAt: now(),
        rejectionCode: String(rejectionCode).slice(0, 80),
        cleanupAt: now(),
        finalizeClaimToken: FieldValue.delete(),
        finalizeLeaseExpiresAt: FieldValue.delete(),
      },
      { merge: true },
    );
  });
}

function uploadObjectBelongsToSession(metadata, sessionId) {
  return metadata?.metadata?.uploadSession === sessionId;
}

function validatedPromotedUploadMetadata(metadata, session, sessionId) {
  if (!metadata || !uploadObjectBelongsToSession(metadata, sessionId)) {
    return false;
  }
  const expectedContentType =
    session.assetClass !== "photo" || session.variant !== "original"
      ? "image/jpeg"
      : session.contentType;
  if (metadata.contentType !== expectedContentType) return false;
  if (
    (session.assetClass !== "photo" || session.variant !== "original") &&
    metadata.metadata?.sanitized !== "true"
  ) {
    return false;
  }
  return true;
}

async function deleteCommittedUploadStaging(session, sessionId) {
  if (session.uploadPath !== `upload-staging/${sessionId}/source`) return;
  const metadata = await fileMetadataOrNull(bucket.file(session.uploadPath));
  if (!metadata || !uploadObjectBelongsToSession(metadata, sessionId)) return;
  const generation = String(metadata.generation || "");
  if (
    !generation ||
    (session.stagingGeneration &&
      String(session.stagingGeneration) !== generation)
  ) {
    return;
  }
  try {
    await bucket
      .file(session.uploadPath, {
        preconditionOpts: { ifGenerationMatch: generation },
      })
      .delete({ ignoreNotFound: true });
  } catch (error) {
    if (![404, 412].includes(storageErrorStatus(error))) throw error;
  }
}

async function commitFinalizedUpload({
  reference,
  finalizeClaimToken,
  session,
  sessionId,
  caller,
  data,
  metadata,
  inspectedImage,
  mediaContentType,
  sha256,
}) {
  const mediaObjectRef = db.doc(
    `mediaObjects/v2_${hashKey(`upload-media:${sessionId}`).slice(0, 48)}`,
  );
  return db.runTransaction(async (transaction) => {
    const albumReference = session.albumId
      ? db.doc(`albums/${session.albumId}`)
      : null;
    const photoReference =
      session.assetClass === "photo"
        ? db.doc(`albums/${session.albumId}/photos/${session.photoId}`)
        : null;
    const homepageReference =
      session.assetClass === "feature"
        ? db.doc("homepageFeatureImages/primary")
        : session.assetClass === "highlight"
          ? db.doc(`homepageCycleImages/${session.mediaId}`)
          : null;
    const references = [
      reference,
      ...(albumReference ? [albumReference] : []),
      ...(photoReference ? [photoReference] : []),
      ...(homepageReference ? [homepageReference] : []),
    ];
    const snapshots = await Promise.all(
      references.map((item) => transaction.get(item)),
    );
    const currentSessionSnapshot = snapshots[0];
    if (!currentSessionSnapshot.exists) {
      throw new HttpsError("aborted", "The upload session no longer exists.");
    }
    const currentSession = currentSessionSnapshot.data();
    if (currentSession.status === "completed") {
      return {
        alreadyCompleted: true,
        mediaObjectId: currentSession.mediaObjectId,
        session: currentSession,
      };
    }
    const finalizeLeaseExpiresAt = timestampMillis(
      currentSession.finalizeLeaseExpiresAt,
    );
    if (
      currentSession.status !== "finalizing" ||
      currentSession.finalizeClaimToken !== finalizeClaimToken ||
      !finalizeLeaseExpiresAt ||
      finalizeLeaseExpiresAt <= Date.now()
    ) {
      throw new HttpsError(
        "aborted",
        "The upload finalization claim is no longer active.",
      );
    }
    let snapshotIndex = 1;
    const albumSnapshot = albumReference
      ? snapshots[snapshotIndex++]
      : null;
    const photoSnapshot = photoReference
      ? snapshots[snapshotIndex++]
      : null;
    const homepageSnapshot = homepageReference
      ? snapshots[snapshotIndex]
      : null;
    if (
      albumReference &&
      (!albumSnapshot.exists || albumSnapshot.data().deletedAt)
    ) {
      throw new HttpsError(
        "failed-precondition",
        "The upload destination album is no longer active.",
      );
    }
    if (
      photoSnapshot?.exists &&
      photoSnapshot.data().deletedAt
    ) {
      throw new HttpsError(
        "failed-precondition",
        "Restore the destination photo before replacing its media.",
      );
    }
    const homepageTargetDecision = homepageUploadTargetDecision(
      homepageSnapshot?.exists ? homepageSnapshot.data() : null,
    );
    if (!homepageTargetDecision.allowed) {
      throw new HttpsError(
        "failed-precondition",
        "Restore the homepage media item before replacing its file.",
      );
    }
    const mediaKind =
      session.assetClass === "photo"
        ? session.variant === "original"
          ? "photoOriginal"
          : "photoDerivative"
        : session.assetClass === "cover"
          ? "albumCover"
          : session.assetClass === "feature"
            ? "homepageFeature"
            : "homepageHighlight";
    transaction.set(
      mediaObjectRef,
      {
        schemaVersion: 2,
        kind: mediaKind,
        assetClass: session.assetClass,
        ownerId: session.albumId || session.mediaId || null,
        albumId: session.albumId || null,
        photoId: session.photoId || null,
        variant: session.variant || null,
        storagePath: session.storagePath,
        filename: session.filename,
        contentType: mediaContentType,
        size: Number(metadata.size),
        width: inspectedImage.width,
        height: inspectedImage.height,
        generation: String(metadata.generation || ""),
        crc32c: metadata.crc32c || null,
        md5Hash: metadata.md5Hash || null,
        sha256,
        sha256Status: "verified",
        processingState: "ready",
        uploadSessionId: sessionId,
        createdAt: now(),
        createdBy: caller.uid,
      },
      { merge: true },
    );

    if (session.assetClass === "photo") {
      const base = {
        schemaVersion: 2,
        filename: session.filename,
        updatedAt: now(),
        updatedBy: caller.uid,
        ...(photoSnapshot.exists
          ? {}
          : {
              createdAt: now(),
              createdBy: caller.uid,
              order: Math.max(
                0,
                Number.isInteger(albumSnapshot.data().photoCount)
                  ? albumSnapshot.data().photoCount
                  : 0,
              ),
              displayRole: "auto",
              caption: "",
              credit: "",
            }),
      };
      if (data.alt !== undefined) {
        base.alt = optionalString(data.alt, "alt", 500);
      }
      if (session.variant === "original") {
        if (
          photoSnapshot.data()?.originalMediaId &&
          photoSnapshot.data().originalMediaId !== mediaObjectRef.id
        ) {
          retireMediaInBatch(
            transaction,
            photoSnapshot.data().originalMediaId,
            caller.uid,
            "photo-original-replaced",
          );
        }
        Object.assign(base, {
          originalMediaId: mediaObjectRef.id,
          storagePath: FieldValue.delete(),
          originalFilename: session.filename,
          contentType: session.contentType,
          size: Number(metadata.size),
          width: inspectedImage.width,
          height: inspectedImage.height,
          downloadEnabled: booleanInput(
            data.downloadEnabled,
            "downloadEnabled",
            true,
          ),
          processingState: "processing",
          processingError: FieldValue.delete(),
        });
      } else {
        const previousPreviewIds = new Set(
          [
            photoSnapshot.data()?.previewMediaId,
            ...Object.values(
              photoSnapshot.data()?.derivativeMediaIds || {},
            ),
          ].filter((mediaId) => typeof mediaId === "string"),
        );
        previousPreviewIds.forEach((mediaId) => {
          if (mediaId !== mediaObjectRef.id) {
            retireMediaInBatch(
              transaction,
              mediaId,
              caller.uid,
              "photo-preview-replaced",
            );
          }
        });
        Object.assign(base, {
          previewMediaId: mediaObjectRef.id,
          previewPath: FieldValue.delete(),
          derivativeMediaIds: FieldValue.delete(),
          processingState:
            photoSnapshot.data()?.originalMediaId ||
            photoSnapshot.data()?.storagePath
              ? "ready"
              : "awaiting-original",
        });
      }
      transaction.set(photoReference, base, { merge: true });
      if (!photoSnapshot.exists) {
        transaction.set(
          albumReference,
          { photoCount: FieldValue.increment(1), updatedAt: now() },
          { merge: true },
        );
      }
    } else if (session.assetClass === "cover") {
      if (albumSnapshot.data().coverMediaId) {
        retireMediaInBatch(
          transaction,
          albumSnapshot.data().coverMediaId,
          caller.uid,
          "album-cover-replaced",
        );
      }
      transaction.set(
        albumReference,
        {
          coverMediaId: mediaObjectRef.id,
          coverImagePath: FieldValue.delete(),
          updatedAt: now(),
        },
        { merge: true },
      );
    } else if (session.assetClass === "feature") {
      if (homepageSnapshot.data()?.mediaId) {
        retireMediaInBatch(
          transaction,
          homepageSnapshot.data().mediaId,
          caller.uid,
          "homepage-feature-replaced",
        );
      }
      transaction.set(
        homepageReference,
        {
          schemaVersion: 2,
          mediaId: mediaObjectRef.id,
          storagePath: FieldValue.delete(),
          filename: FieldValue.delete(),
          active: booleanInput(data.active, "active", true),
          title: optionalString(data.title, "title", 160),
          alt: optionalString(data.alt, "alt", 300),
          deletedAt: FieldValue.delete(),
          deletedBy: FieldValue.delete(),
          updatedAt: now(),
          ...(homepageSnapshot.exists ? {} : { createdAt: now() }),
        },
        { merge: true },
      );
    } else {
      if (homepageSnapshot.data()?.mediaId) {
        retireMediaInBatch(
          transaction,
          homepageSnapshot.data().mediaId,
          caller.uid,
          "homepage-highlight-replaced",
        );
      }
      transaction.set(
        homepageReference,
        {
          schemaVersion: 2,
          mediaId: mediaObjectRef.id,
          storagePath: FieldValue.delete(),
          filename: FieldValue.delete(),
          active: booleanInput(data.active, "active", true),
          title: optionalString(data.title, "title", 160),
          alt: optionalString(data.alt, "alt", 300),
          deletedAt: FieldValue.delete(),
          deletedBy: FieldValue.delete(),
          order:
            data.order === undefined
              ? 0
              : numberInput(data.order, "order", {
                  min: 0,
                  max: 10000,
                  integer: true,
                }),
          updatedAt: now(),
          ...(homepageSnapshot.exists ? {} : { createdAt: now() }),
        },
        { merge: true },
      );
    }
    const needsDerivatives =
      session.assetClass === "photo" && session.variant === "original";
    const processingState = needsDerivatives ? "processing" : "ready";
    const cleanupDelay = needsDerivatives
      ? UPLOAD_PROCESSING_RETRY_MS
      : UPLOAD_COMPLETED_SESSION_MS;
    transaction.set(
      reference,
      {
        status: "completed",
        completedAt: now(),
        mediaObjectId: mediaObjectRef.id,
        sha256,
        promotedGeneration: String(metadata.generation || ""),
        promotedContentType: mediaContentType,
        promotionState: "completed",
        processingState,
        derivativeState: needsDerivatives ? "pending" : "ready",
        derivativeRetryUntil: needsDerivatives
          ? timestampFromMillis(Date.now() + UPLOAD_PROCESSING_RETRY_MS)
          : FieldValue.delete(),
        finalizeClaimToken: FieldValue.delete(),
        finalizeLeaseExpiresAt: FieldValue.delete(),
        retryUntil: FieldValue.delete(),
        failureCode: FieldValue.delete(),
        cleanupAt: timestampFromMillis(Date.now() + cleanupDelay),
        expireAt: timestampFromMillis(
          Date.now() +
            UPLOAD_PROCESSING_RETRY_MS +
            UPLOAD_SESSION_TTL_GRACE_MS,
        ),
      },
      { merge: true },
    );
    return {
      alreadyCompleted: false,
      mediaObjectId: mediaObjectRef.id,
      session: {
        ...currentSession,
        status: "completed",
        mediaObjectId: mediaObjectRef.id,
        sha256,
        promotedGeneration: String(metadata.generation || ""),
        promotedContentType: mediaContentType,
        promotionState: "completed",
        processingState,
        derivativeState: needsDerivatives ? "pending" : "ready",
      },
    };
  });
}

async function claimUploadDerivativeProcessing(
  reference,
  session,
  caller,
  { allowAdminTakeover = false } = {},
) {
  if (
    session.assetClass !== "photo" ||
    session.variant !== "original" ||
    session.processingState === "ready" ||
    session.processingState === "superseded"
  ) {
    return { claimed: false, session };
  }
  const derivativeClaimToken = crypto.randomBytes(24).toString("base64url");
  return db.runTransaction(async (transaction) => {
    const photoReference = db.doc(
      `albums/${session.albumId}/photos/${session.photoId}`,
    );
    const [sessionSnapshot, photoSnapshot] = await Promise.all([
      transaction.get(reference),
      transaction.get(photoReference),
    ]);
    if (!sessionSnapshot.exists) {
      throw new HttpsError("not-found", "The upload session no longer exists.");
    }
    const current = sessionSnapshot.data();
    if (
      (current.actorUid !== caller.uid &&
        !(allowAdminTakeover && ADMIN_ROLES.has(caller.role))) ||
      current.status !== "completed"
    ) {
      throw new HttpsError(
        "permission-denied",
        "The completed upload cannot be resumed by this account.",
      );
    }
    const derivativeRetryUntil = timestampMillis(
      current.derivativeRetryUntil,
    );
    if (derivativeRetryUntil && derivativeRetryUntil <= Date.now()) {
      throw new HttpsError(
        "failed-precondition",
        "The preview-processing retry window has expired.",
      );
    }
    if (
      current.processingState === "ready" ||
      current.processingState === "superseded"
    ) {
      return { claimed: false, session: current };
    }
    if (
      !photoSnapshot.exists ||
      photoSnapshot.data().deletedAt ||
      photoSnapshot.data().originalMediaId !== current.mediaObjectId
    ) {
      transaction.set(
        reference,
        {
          processingState: "superseded",
          derivativeState: "superseded",
          derivativeClaimToken: FieldValue.delete(),
          derivativeLeaseExpiresAt: FieldValue.delete(),
          cleanupAt: timestampFromMillis(
            Date.now() + UPLOAD_COMPLETED_SESSION_MS,
          ),
        },
        { merge: true },
      );
      return {
        claimed: false,
        session: {
          ...current,
          processingState: "superseded",
          derivativeState: "superseded",
        },
      };
    }
    if (
      photoSnapshot.data().processingState === "ready" &&
      photoSnapshot.data().derivativeMediaIds
    ) {
      transaction.set(
        reference,
        {
          processingState: "ready",
          derivativeState: "ready",
          derivativeMediaIds: photoSnapshot.data().derivativeMediaIds,
          derivativeClaimToken: FieldValue.delete(),
          derivativeLeaseExpiresAt: FieldValue.delete(),
          processingError: FieldValue.delete(),
          cleanupAt: timestampFromMillis(
            Date.now() + UPLOAD_COMPLETED_SESSION_MS,
          ),
        },
        { merge: true },
      );
      return {
        claimed: false,
        session: {
          ...current,
          processingState: "ready",
          derivativeState: "ready",
          derivativeMediaIds: photoSnapshot.data().derivativeMediaIds,
        },
      };
    }
    const currentDerivativeLease = timestampMillis(
      current.derivativeLeaseExpiresAt,
    );
    if (
      current.derivativeClaimToken &&
      currentDerivativeLease &&
      currentDerivativeLease > Date.now()
    ) {
      return { claimed: false, session: current, reason: "active-lease" };
    }
    const derivativeLeaseExpiresAt =
      Date.now() + UPLOAD_FINALIZE_LEASE_MS;
    transaction.set(
      reference,
      {
        processingState: "processing",
        derivativeState: "processing",
        derivativeClaimToken,
        derivativeClaimedAt: now(),
        derivativeLeaseExpiresAt: timestampFromMillis(
          derivativeLeaseExpiresAt,
        ),
        cleanupAt: timestampFromMillis(
          Date.now() + UPLOAD_PROCESSING_RETRY_MS,
        ),
        expireAt: timestampFromMillis(
          Date.now() +
            UPLOAD_PROCESSING_RETRY_MS +
            UPLOAD_SESSION_TTL_GRACE_MS,
        ),
      },
      { merge: true },
    );
    transaction.set(
      photoReference,
      {
        processingState: "processing",
        processingError: FieldValue.delete(),
        updatedAt: now(),
      },
      { merge: true },
    );
    return {
      claimed: true,
      derivativeClaimToken,
      session: {
        ...current,
        processingState: "processing",
        derivativeState: "processing",
        derivativeClaimToken,
        derivativeLeaseExpiresAt: timestampFromMillis(
          derivativeLeaseExpiresAt,
        ),
      },
    };
  });
}

async function failUploadDerivativeProcessing(
  reference,
  derivativeClaimToken,
  error,
) {
  await db.runTransaction(async (transaction) => {
    const sessionSnapshot = await transaction.get(reference);
    if (
      !sessionSnapshot.exists ||
      sessionSnapshot.data().status !== "completed" ||
      sessionSnapshot.data().derivativeClaimToken !== derivativeClaimToken
    ) {
      return;
    }
    const session = sessionSnapshot.data();
    const photoReference = db.doc(
      `albums/${session.albumId}/photos/${session.photoId}`,
    );
    const photoSnapshot = await transaction.get(photoReference);
    transaction.set(
      reference,
      {
        processingState: "failed",
        derivativeState: "failed",
        derivativeClaimToken: FieldValue.delete(),
        derivativeLeaseExpiresAt: FieldValue.delete(),
        processingError: "derivative-generation-failed",
        cleanupAt: timestampFromMillis(
          Date.now() + UPLOAD_PROCESSING_RETRY_MS,
        ),
      },
      { merge: true },
    );
    if (
      photoSnapshot.exists &&
      photoSnapshot.data().originalMediaId === session.mediaObjectId
    ) {
      transaction.set(
        photoReference,
        {
          processingState: "failed",
          processingError: "derivative-generation-failed",
          updatedAt: now(),
        },
        { merge: true },
      );
    }
  }).catch((failureError) => {
    logger.error("Derivative failure state could not be persisted", {
      sessionId: reference.id,
      code: failureError?.code || "state-write-failed",
    });
  });
  logger.error("Photo derivative generation failed", {
    sessionId: reference.id,
    code: error?.code || "processing-error",
    message:
      error instanceof Error ? error.message.slice(0, 200) : "Unknown error",
  });
}

async function resumeUploadDerivatives(
  reference,
  session,
  caller,
  preparedSource = null,
  options = {},
) {
  const claim = await claimUploadDerivativeProcessing(
    reference,
    session,
    caller,
    options,
  );
  if (!claim.claimed) return claim.session;
  try {
    const mediaObject = await loadMediaObject(claim.session.mediaObjectId);
    if (
      !mediaObject ||
      mediaObject.storagePath !== claim.session.storagePath ||
      !validMediaObjectStoragePath(mediaObject)
    ) {
      throw new HttpsError(
        "failed-precondition",
        "The finalized original media is unavailable for processing.",
      );
    }
    await processPhotoDerivatives({
      albumId: claim.session.albumId,
      photoId: claim.session.photoId,
      sourceFile: bucket.file(mediaObject.storagePath),
      sourceBytes: preparedSource?.bytes,
      sourceContentType:
        preparedSource?.contentType ||
        mediaObject.contentType ||
        claim.session.promotedContentType ||
        "",
      preparedImageSource: preparedSource?.imageSource || null,
      actorUid: caller.uid,
      sessionId: reference.id,
      sessionReference: reference,
      derivativeClaimToken: claim.derivativeClaimToken,
      sourceMediaObjectId: claim.session.mediaObjectId,
    });
  } catch (error) {
    await failUploadDerivativeProcessing(
      reference,
      claim.derivativeClaimToken,
      error,
    );
  }
  const updated = await reference.get();
  return updated.exists ? updated.data() : claim.session;
}

async function finalizedUploadAdminMedia(session) {
  if (session.assetClass === "photo") {
    const photoSnapshot = await db
      .doc(`albums/${session.albumId}/photos/${session.photoId}`)
      .get();
    if (!photoSnapshot.exists) {
      throw new HttpsError(
        "failed-precondition",
        "The finalized photo metadata is unavailable.",
      );
    }
    const photo = photoSnapshot.data();
    const previewPath = await resolvePhotoPreviewPath(
      session.albumId,
      session.photoId,
      photo,
    );
    return {
      id: session.photoId,
      albumId: session.albumId,
      displayName:
        photo.originalFilename ||
        photo.filename ||
        session.filename ||
        "Photograph",
      alt: typeof photo.alt === "string" ? photo.alt : "",
      active: !photo.deletedAt,
      order: 0,
      status: photo.deletedAt
        ? "deleted"
        : photo.processingState === "failed"
          ? "failed"
          : photo.processingState === "ready"
            ? "ready"
            : "processing",
      ...(previewPath
        ? {
            previewUrl: await signedReadUrl(
              previewPath,
              null,
              MEDIA_URL_MS,
            ),
            expiresAt: Date.now() + MEDIA_URL_MS,
          }
        : {}),
      ...(photo.processingError
        ? { error: "Derivative processing failed." }
        : {}),
    };
  }
  if (session.assetClass === "feature") {
    return adminHomepageMedia(
      await db.doc("homepageFeatureImages/primary").get(),
      "feature",
    );
  }
  if (session.assetClass === "highlight") {
    return adminHomepageMedia(
      await db.doc(`homepageCycleImages/${session.mediaId}`).get(),
      "highlight",
    );
  }
  const albumSnapshot = await db.doc(`albums/${session.albumId}`).get();
  let previewUrl;
  if (albumSnapshot.exists && !albumSnapshot.data().deletedAt) {
    const coverPath = await resolveAlbumCoverPath(
      session.albumId,
      albumSnapshot.data(),
    );
    if (coverPath) {
      previewUrl = await signedReadUrl(coverPath, null, MEDIA_URL_MS);
    }
  }
  return {
    id: session.albumId,
    albumId: session.albumId,
    displayName: "Album cover",
    alt: "",
    active: Boolean(albumSnapshot.exists && !albumSnapshot.data().deletedAt),
    order: 0,
    status: previewUrl ? "ready" : "failed",
    ...(previewUrl
      ? { previewUrl, expiresAt: Date.now() + MEDIA_URL_MS }
      : { error: "Album cover metadata is unavailable." }),
  };
}

async function completedUploadResponse(
  reference,
  session,
  caller,
  preparedSource = null,
) {
  let currentSession = session;
  if (
    currentSession.assetClass === "photo" &&
    currentSession.variant === "original" &&
    !["ready", "superseded"].includes(currentSession.processingState)
  ) {
    currentSession = await resumeUploadDerivatives(
      reference,
      currentSession,
      caller,
      preparedSource,
    );
  }
  const mediaObject = currentSession.mediaObjectId
    ? await loadMediaObject(currentSession.mediaObjectId)
    : null;
  const media = await finalizedUploadAdminMedia(currentSession);
  const photo =
    currentSession.assetClass === "photo"
      ? (
          await db
            .doc(
              `albums/${currentSession.albumId}/photos/${currentSession.photoId}`,
            )
            .get()
        ).data() || {}
      : {};
  return {
    media,
    status: "completed",
    assetClass: currentSession.assetClass,
    mediaId: currentSession.mediaId || currentSession.photoId || null,
    mediaObjectId: currentSession.mediaObjectId || null,
    processingState:
      currentSession.processingState ||
      photo.processingState ||
      media.status ||
      "ready",
    derivativeMediaIds:
      currentSession.derivativeMediaIds ||
      photo.derivativeMediaIds ||
      null,
    ...(mediaObject?.sha256 ? { sha256: mediaObject.sha256 } : {}),
  };
}

async function v2FinalizeUploadHandler(request) {
  const caller = await requireAdmin(request);
  const data = objectInput(request.data || {});
  const token = stringInput(data.finalizeToken, "finalizeToken", {
    min: 32,
    max: 128,
  });
  const sessionId = hashKey(token);
  const reference = db.doc(
    `_security/uploadSessions/sessions/${sessionId}`,
  );
  const claim = await claimUploadFinalization(reference, caller, data);
  if (claim.completed) {
    return completedUploadResponse(reference, claim.session, caller);
  }
  let session = claim.session;
  const finalizeClaimToken = claim.finalizeClaimToken;
  try {
    if (
      session.uploadPath !== `upload-staging/${sessionId}/source` ||
      !validUploadSessionTargetPath(session)
    ) {
      await rejectUploadFinalizeClaim(
        reference,
        finalizeClaimToken,
        "invalid-session-path",
      );
      throw new HttpsError(
        "failed-precondition",
        "The upload session contains an invalid destination.",
      );
    }
    const stagingFile = bucket.file(session.uploadPath);
    const finalFile = bucket.file(session.storagePath);
    let stagingMetadata = await fileMetadataOrNull(stagingFile);
    let finalMetadata = await fileMetadataOrNull(finalFile);
    let file;
    let metadata;
    let inspectedImage;
    let mediaContentType;

    if (finalMetadata) {
      if (
        !validatedPromotedUploadMetadata(
          finalMetadata,
          session,
          sessionId,
        )
      ) {
        await rejectUploadFinalizeClaim(
          reference,
          finalizeClaimToken,
          "invalid-promoted-object",
        );
        throw new HttpsError(
          "failed-precondition",
          "The promoted upload metadata is invalid.",
        );
      }
      file = finalFile;
      metadata = finalMetadata;
      mediaContentType = metadata.contentType;
      try {
        inspectedImage = await inspectUploadedImage(file, {
          fullDecode:
            session.assetClass !== "photo" ||
            session.variant !== "original",
          contentType: mediaContentType,
        });
      } catch {
        await rejectUploadFinalizeClaim(
          reference,
          finalizeClaimToken,
          "invalid-image-content",
        );
        throw new HttpsError(
          "failed-precondition",
          "The uploaded object is not a valid supported image.",
        );
      }
    } else {
      if (!stagingMetadata) {
        throw new HttpsError(
          "failed-precondition",
          "The uploaded object was not found.",
        );
      }
      const uploadSessionMatches = uploadObjectBelongsToSession(
        stagingMetadata,
        sessionId,
      );
      const originalObjectMatches =
        Number(stagingMetadata.size) === Number(session.expectedSize) &&
        stagingMetadata.contentType === session.contentType &&
        uploadSessionMatches;
      const sanitizedSource =
        Number(stagingMetadata.size) === Number(session.sanitizedSize) &&
        stagingMetadata.contentType === session.sanitizedContentType &&
        stagingMetadata.metadata?.sanitized === "true" &&
        uploadSessionMatches;
      if (!originalObjectMatches && !sanitizedSource) {
        await rejectUploadFinalizeClaim(
          reference,
          finalizeClaimToken,
          "uploaded-object-mismatch",
        );
        throw new HttpsError(
          "failed-precondition",
          "The uploaded object does not match the authorized upload session.",
        );
      }
      file = stagingFile;
      metadata = stagingMetadata;
      try {
        inspectedImage = await inspectUploadedImage(file, {
          fullDecode:
            session.assetClass !== "photo" ||
            session.variant !== "original",
          contentType: metadata.contentType || session.contentType,
        });
      } catch (error) {
        await rejectUploadFinalizeClaim(
          reference,
          finalizeClaimToken,
          "invalid-image-content",
        );
        logger.warn("Uploaded object failed image validation", {
          assetClass: session.assetClass,
          mediaId: session.mediaId || session.photoId || "",
          code: error?.code || "invalid-image",
        });
        throw new HttpsError(
          "failed-precondition",
          "The uploaded object is not a valid supported image.",
        );
      }
      mediaContentType = sanitizedSource
        ? session.sanitizedContentType
        : session.contentType;
      if (
        !sanitizedSource &&
        (session.assetClass !== "photo" ||
          session.variant !== "original")
      ) {
        const maxWidth =
          session.assetClass === "feature" ||
          session.assetClass === "highlight"
            ? 3200
            : session.assetClass === "cover"
              ? 2400
              : 1800;
        const sanitized = await sharp(
          inspectedImage.imageSource.input,
          inspectedImage.imageSource.options,
        )
          .rotate()
          .resize({
            width: maxWidth,
            height: maxWidth,
            fit: "inside",
            withoutEnlargement: true,
          })
          .jpeg({ quality: 88, mozjpeg: true })
          .toBuffer({ resolveWithObject: true });
        mediaContentType = "image/jpeg";
        session = await updateUploadFinalizeClaim(
          reference,
          finalizeClaimToken,
          {
            sanitizationState: "writing",
            sanitizedSize: sanitized.data.length,
            sanitizedContentType: mediaContentType,
            sanitizedWidth: sanitized.info.width,
            sanitizedHeight: sanitized.info.height,
          },
        );
        const stagingGeneration = String(metadata.generation || "");
        await bucket
          .file(session.uploadPath, {
            preconditionOpts: stagingGeneration
              ? { ifGenerationMatch: stagingGeneration }
              : undefined,
          })
          .save(sanitized.data, {
            resumable: false,
            metadata: {
              contentType: mediaContentType,
              cacheControl: "private, max-age=0, no-store",
              metadata: {
                uploadSession: sessionId,
                uploadedBy: caller.uid,
                sanitized: "true",
              },
            },
          });
        stagingMetadata = await fileMetadataOrNull(stagingFile);
        if (
          !stagingMetadata ||
          !uploadObjectBelongsToSession(stagingMetadata, sessionId) ||
          stagingMetadata.metadata?.sanitized !== "true" ||
          stagingMetadata.contentType !== mediaContentType
        ) {
          throw new HttpsError(
            "failed-precondition",
            "The sanitized upload metadata is invalid.",
          );
        }
        metadata = stagingMetadata;
        inspectedImage = {
          bytes: sanitized.data,
          width: sanitized.info.width,
          height: sanitized.info.height,
          imageSource: await buildImageSource(
            sanitized.data,
            mediaContentType,
          ),
        };
        session = await updateUploadFinalizeClaim(
          reference,
          finalizeClaimToken,
          {
            sanitizationState: "ready",
            sanitizedAt: now(),
            sanitizedSize: Number(metadata.size),
            sanitizedContentType: mediaContentType,
            sanitizedGeneration: String(metadata.generation || ""),
            stagingGeneration: String(metadata.generation || ""),
            sanitizedWidth: inspectedImage.width,
            sanitizedHeight: inspectedImage.height,
          },
        );
      } else {
        session = await updateUploadFinalizeClaim(
          reference,
          finalizeClaimToken,
          {
            stagingGeneration: String(metadata.generation || ""),
            ...(sanitizedSource
              ? {
                  sanitizationState: "ready",
                  sanitizedGeneration: String(metadata.generation || ""),
                }
              : {}),
          },
        );
      }

      await updateUploadFinalizeClaim(reference, finalizeClaimToken, {
        promotionState: "copying",
      });
      try {
        await stagingFile.copy(finalFile, {
          preconditionOpts: { ifGenerationMatch: 0 },
        });
      } catch (error) {
        if (storageErrorStatus(error) !== 412) throw error;
      }
      finalMetadata = await fileMetadataOrNull(finalFile);
      if (
        !validatedPromotedUploadMetadata(
          finalMetadata,
          session,
          sessionId,
        )
      ) {
        await rejectUploadFinalizeClaim(
          reference,
          finalizeClaimToken,
          "invalid-promoted-object",
        );
        throw new HttpsError(
          "failed-precondition",
          "The promoted upload metadata is invalid.",
        );
      }
      file = finalFile;
      metadata = finalMetadata;
      session = await updateUploadFinalizeClaim(
        reference,
        finalizeClaimToken,
        {
          promotionState: "promoted",
          promotedAt: now(),
          promotedGeneration: String(metadata.generation || ""),
          promotedSize: Number(metadata.size),
          promotedContentType: metadata.contentType,
        },
      );
    }

    const sha256 = crypto
      .createHash("sha256")
      .update(inspectedImage.bytes)
      .digest("hex");
    if (session.promotionState !== "promoted") {
      session = await updateUploadFinalizeClaim(
        reference,
        finalizeClaimToken,
        {
          promotionState: "promoted",
          promotedAt: now(),
          promotedGeneration: String(metadata.generation || ""),
          promotedSize: Number(metadata.size),
          promotedContentType: metadata.contentType,
        },
      );
    }
    const committed = await commitFinalizedUpload({
      reference,
      finalizeClaimToken,
      session,
      sessionId,
      caller,
      data,
      metadata,
      inspectedImage,
      mediaContentType,
      sha256,
    });
    const committedSession = committed.session;
    await deleteCommittedUploadStaging(
      { ...session, ...committedSession },
      sessionId,
    ).catch((error) => {
      logger.warn("Committed upload staging cleanup was deferred", {
        sessionId,
        code: error?.code || "staging-cleanup-failed",
      });
    });
    if (!committed.alreadyCompleted) {
      await writeAudit({
        actor: caller,
        action: "media.upload.finalized",
        targetType: session.assetClass,
        targetId:
          session.photoId ||
          session.mediaId ||
          session.albumId ||
          committed.mediaObjectId,
        metadata: {
          size: Number(metadata.size),
          variant: session.variant || "",
        },
      });
    }
    return completedUploadResponse(
      reference,
      committedSession,
      caller,
      {
        bytes: inspectedImage.bytes,
        imageSource: inspectedImage.imageSource,
        contentType: mediaContentType,
      },
    );
  } catch (error) {
    await releaseUploadFinalizeClaim(
      reference,
      finalizeClaimToken,
      error,
    );
    throw error;
  }
}

exports.v2BeginUpload = callable(UPLOAD_CALL_OPTIONS, v2BeginUploadHandler);
exports.v2FinalizeUpload = callable(UPLOAD_CALL_OPTIONS, v2FinalizeUploadHandler);

async function adminPhotoProjection(
  albumId,
  snapshot,
  coverPhotoId = "",
) {
  const photo = snapshot.data();
  const previewPath = await resolvePhotoPreviewPath(
    albumId,
    snapshot.id,
    photo,
  );
  const expiresAt = previewPath ? Date.now() + MEDIA_URL_MS : 0;
  return {
    id: snapshot.id,
    albumId,
    displayName:
      (typeof photo.originalFilename === "string" &&
        photo.originalFilename) ||
      (typeof photo.filename === "string" && photo.filename) ||
      "Photograph",
    alt: typeof photo.alt === "string" ? photo.alt : "",
    active: !photo.deletedAt,
    order: Number.isFinite(photo.order) ? photo.order : 0,
    status: photo.deletedAt
      ? "deleted"
      : photo.processingState === "failed"
        ? "failed"
        : photo.processingState === "ready"
          ? "ready"
          : "processing",
    downloadEnabled: photo.downloadEnabled === true,
    isCover: coverPhotoId === snapshot.id,
    size: Number.isFinite(photo.size) ? Math.max(0, photo.size) : 0,
    width: Number.isFinite(photo.width) ? Math.max(0, photo.width) : 0,
    height: Number.isFinite(photo.height) ? Math.max(0, photo.height) : 0,
    caption: typeof photo.caption === "string" ? photo.caption : "",
    credit: typeof photo.credit === "string" ? photo.credit : "",
    displayRole: ["auto", "full", "wide", "inset", "pair"].includes(
      photo.displayRole,
    )
      ? photo.displayRole
      : "auto",
    focalPoint:
      photo.focalPoint &&
      Number.isFinite(photo.focalPoint.x) &&
      Number.isFinite(photo.focalPoint.y)
        ? { x: photo.focalPoint.x, y: photo.focalPoint.y }
        : null,
    ...(timestampMillis(photo.deletedAt)
      ? {
          deletedAt: timestampMillis(photo.deletedAt),
          recoverableUntil:
            timestampMillis(photo.deletedAt) + SOFT_DELETE_MS,
        }
      : {}),
    ...(previewPath
      ? {
          previewUrl: await signedReadUrl(
            previewPath,
            null,
            MEDIA_URL_MS,
          ),
          expiresAt,
        }
      : { error: "A current preview is not available." }),
  };
}

async function v2ListAdminPhotosHandler(request) {
  await requireAdmin(request);
  const data = objectInput(request.data || {});
  const albumId = idInput(data.albumId, "albumId");
  const includeDeleted = booleanInput(
    data.includeDeleted,
    "includeDeleted",
    false,
  );
  const cursor = validateCursor(data.cursor);
  const albumSnapshot = await db.doc(`albums/${albumId}`).get();
  if (!albumSnapshot.exists) {
    throw new HttpsError("not-found", "Album not found.");
  }
  let query = db
    .collection(`albums/${albumId}/photos`)
    .orderBy(FieldPath.documentId())
    .limit(MAX_PAGE_SIZE + 1);
  if (cursor) query = query.startAfter(cursor);
  const photoSnapshot = await query.get();
  const rawPage = photoSnapshot.docs.slice(0, MAX_PAGE_SIZE);
  const visiblePage = rawPage.filter(
    (item) => includeDeleted || !item.data().deletedAt,
  );
  let coverPhotoId = "";
  const coverMediaId = albumSnapshot.data().coverMediaId;
  if (
    typeof coverMediaId === "string" &&
    /^[A-Za-z0-9_-]{1,128}$/.test(coverMediaId)
  ) {
    const coverMedia = await db.doc(`mediaObjects/${coverMediaId}`).get();
    if (
      coverMedia.exists &&
      coverMedia.data().kind === "albumCover" &&
      coverMedia.data().albumId === albumId &&
      typeof coverMedia.data().photoId === "string"
    ) {
      coverPhotoId = coverMedia.data().photoId;
    }
  }
  return {
    albumId,
    photos: await mapWithConcurrency(visiblePage, 8, (item) =>
      adminPhotoProjection(albumId, item, coverPhotoId),
    ),
    nextCursor:
      photoSnapshot.docs.length > MAX_PAGE_SIZE
        ? rawPage[rawPage.length - 1].id
        : null,
  };
}

async function v2UpdatePhotoHandler(request) {
  const caller = await requireAdmin(request);
  const data = objectInput(request.data || {});
  const albumId = idInput(data.albumId, "albumId");
  const photoId = idInput(data.photoId, "photoId");
  const [albumSnapshot, photoSnapshot] = await Promise.all([
    db.doc(`albums/${albumId}`).get(),
    db.doc(`albums/${albumId}/photos/${photoId}`).get(),
  ]);
  if (!albumSnapshot.exists || albumSnapshot.data().deletedAt) {
    throw new HttpsError("not-found", "Album not found.");
  }
  if (!photoSnapshot.exists || photoSnapshot.data().deletedAt) {
    throw new HttpsError("not-found", "Photo not found.");
  }
  const patch = { updatedAt: now(), updatedBy: caller.uid };
  if ("alt" in data) patch.alt = optionalString(data.alt, "alt", 300);
  if ("caption" in data) {
    patch.caption = optionalString(data.caption, "caption", 1_000);
  }
  if ("credit" in data) {
    patch.credit = optionalString(data.credit, "credit", 300);
  }
  if ("order" in data) {
    patch.order = numberInput(data.order, "order", {
      min: 0,
      max: 1_000_000,
      integer: true,
    });
  }
  if ("displayRole" in data) {
    patch.displayRole = enumInput(data.displayRole, "displayRole", [
      "auto",
      "full",
      "wide",
      "inset",
      "pair",
    ]);
  }
  if ("focalPoint" in data) {
    if (data.focalPoint === null) {
      patch.focalPoint = FieldValue.delete();
    } else {
      const focalPoint = objectInput(data.focalPoint);
      patch.focalPoint = {
        x: numberInput(focalPoint.x, "focalPoint.x", { min: 0, max: 1 }),
        y: numberInput(focalPoint.y, "focalPoint.y", { min: 0, max: 1 }),
      };
    }
  }
  if ("downloadEnabled" in data) {
    patch.downloadEnabled = booleanInput(
      data.downloadEnabled,
      "downloadEnabled",
    );
  }
  if (
    ![
      "alt",
      "caption",
      "credit",
      "order",
      "displayRole",
      "focalPoint",
      "downloadEnabled",
    ].some((field) => field in data)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "At least one supported photo field is required.",
    );
  }
  await photoSnapshot.ref.set(patch, { merge: true });
  await writeAudit({
    actor: caller,
    action: "photo.updated",
    targetType: "photo",
    targetId: photoId,
    metadata: { albumId },
  });
  return {
    photo: await adminPhotoProjection(
      albumId,
      await photoSnapshot.ref.get(),
    ),
  };
}

async function v2ClearAlbumCoverHandler(request) {
  const caller = await requireAdmin(request);
  const data = objectInput(request.data || {});
  const albumId = idInput(data.albumId, "albumId");
  const albumReference = db.doc(`albums/${albumId}`);
  const changed = await db.runTransaction(async (transaction) => {
    const albumSnapshot = await transaction.get(albumReference);
    if (!albumSnapshot.exists || albumSnapshot.data().deletedAt) {
      throw new HttpsError("not-found", "Album not found.");
    }
    const coverMediaId = albumSnapshot.data().coverMediaId;
    if (
      typeof coverMediaId !== "string" ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(coverMediaId)
    ) {
      return false;
    }
    transaction.set(
      albumReference,
      {
        coverMediaId: "",
        coverImagePath: FieldValue.delete(),
        updatedAt: now(),
        updatedBy: caller.uid,
      },
      { merge: true },
    );
    retireMediaInBatch(
      transaction,
      coverMediaId,
      caller.uid,
      "album-cover-cleared",
    );
    return true;
  });
  if (changed) {
    await writeAudit({
      actor: caller,
      action: "album.cover.cleared",
      targetType: "album",
      targetId: albumId,
    });
  }
  return { albumId, cleared: changed };
}

exports.v2ListAdminPhotos = callable(
  CALL_OPTIONS,
  v2ListAdminPhotosHandler,
);
exports.v2UpdatePhoto = callable(CALL_OPTIONS, v2UpdatePhotoHandler);
exports.v2ClearAlbumCover = callable(
  CALL_OPTIONS,
  v2ClearAlbumCoverHandler,
);

async function v2RetryPhotoProcessingHandler(request) {
  const caller = await requireAdmin(request);
  const data = objectInput(request.data || {});
  const albumId = idInput(data.albumId, "albumId");
  const photoId = idInput(data.photoId, "photoId");
  const photoReference = db.doc(`albums/${albumId}/photos/${photoId}`);
  const [albumSnapshot, photoSnapshot] = await Promise.all([
    db.doc(`albums/${albumId}`).get(),
    photoReference.get(),
  ]);
  if (!albumSnapshot.exists || albumSnapshot.data().deletedAt) {
    throw new HttpsError("not-found", "Album not found.");
  }
  if (!photoSnapshot.exists || photoSnapshot.data().deletedAt) {
    throw new HttpsError("not-found", "Photo not found.");
  }
  const original = await resolvePhotoOriginalPath(albumId, photoId, photoSnapshot.data());
  const uploadSessionId = original?.media?.uploadSessionId;
  if (
    !original ||
    !original.media ||
    typeof uploadSessionId !== "string" ||
    !/^[a-f0-9]{64}$/u.test(uploadSessionId)
  ) {
    throw new HttpsError("failed-precondition", "The original media metadata is invalid.");
  }
  const sessionReference = db.doc(
    `_security/uploadSessions/sessions/${uploadSessionId}`,
  );
  const sessionSnapshot = await sessionReference.get();
  if (!sessionSnapshot.exists) {
    throw new HttpsError(
      "failed-precondition",
      "The preview-processing session is no longer recoverable.",
    );
  }
  const session = sessionSnapshot.data();
  if (
    session.status !== "completed" ||
    session.assetClass !== "photo" ||
    session.variant !== "original" ||
    session.albumId !== albumId ||
    session.photoId !== photoId ||
    session.mediaObjectId !== original.media.id ||
    session.storagePath !== original.storagePath
  ) {
    throw new HttpsError(
      "failed-precondition",
      "The preview-processing session does not match this photograph.",
    );
  }
  const result = await resumeUploadDerivatives(
    sessionReference,
    session,
    caller,
    null,
    { allowAdminTakeover: true },
  );
  const processingState = ["ready", "failed", "processing", "superseded"].includes(
    result.processingState,
  )
    ? result.processingState
    : "processing";
  await writeAudit({
    actor: caller,
    action: "photo.processing.retried",
    targetType: "photo",
    targetId: photoId,
    outcome: processingState === "failed" ? "failure" : "success",
    metadata: { albumId, processingState },
  });
  return {
    albumId,
    photoId,
    processingState,
    derivativeMediaIds: result.derivativeMediaIds || null,
  };
}

exports.v2RetryPhotoProcessing = callable(
  UPLOAD_CALL_OPTIONS,
  v2RetryPhotoProcessingHandler,
);

async function v2DeletePhotoHandler(request) {
  const caller = await requireAdmin(request);
  const data = objectInput(request.data || {});
  const albumId = idInput(data.albumId, "albumId");
  const photoId = idInput(data.photoId, "photoId");
  const albumReference = db.doc(`albums/${albumId}`);
  const photoReference = db.doc(`albums/${albumId}/photos/${photoId}`);
  const [albumSnapshot, photoSnapshot] = await Promise.all([
    albumReference.get(),
    photoReference.get(),
  ]);
  if (!albumSnapshot.exists || albumSnapshot.data().deletedAt) {
    throw new HttpsError("not-found", "Album not found.");
  }
  if (!photoSnapshot.exists) return { albumId, photoId, deleted: false, status: "not-found" };
  if (photoSnapshot.data().deletedAt) {
    const existingJob = deletionJobReference("photo-purge", `${albumId}:${photoId}`);
    const job = await existingJob.get();
    if (!job.exists) {
      const deletedAt = photoSnapshot.data().deletedAt.toMillis?.() || Date.now();
      await existingJob.set({
        type: "photo-purge",
        albumId,
        photoId,
        status: "waiting-retention",
        eligibleAt: timestampFromMillis(deletedAt + SOFT_DELETE_MS),
        progress: 0,
        createdAt: photoSnapshot.data().deletedAt,
        updatedAt: now(),
        createdBy: caller.uid,
      });
    }
    return {
      albumId,
      photoId,
      deleted: true,
      status: "already-deleted",
      jobId: existingJob.id,
    };
  }
  const jobReference = deletionJobReference("photo-purge", `${albumId}:${photoId}`);
  const changed = await db.runTransaction(async (transaction) => {
    const currentAlbum = await transaction.get(albumReference);
    const currentPhoto = await transaction.get(photoReference);
    if (!currentAlbum.exists || currentAlbum.data().deletedAt) {
      throw new HttpsError("not-found", "Album not found.");
    }
    if (!currentPhoto.exists || currentPhoto.data().deletedAt) return false;
    let coverMedia = null;
    if (currentAlbum.data().coverMediaId) {
      coverMedia = await transaction.get(
        db.doc(`mediaObjects/${currentAlbum.data().coverMediaId}`),
      );
    }
    transaction.set(
      photoReference,
      {
        deletedAt: now(),
        deletedBy: caller.uid,
        deletionState: "recoverable",
        updatedAt: now(),
      },
      { merge: true },
    );
    const albumUpdate = {
      photoCount: Math.max(0, (Number(currentAlbum.data().photoCount) || 0) - 1),
      updatedAt: now(),
    };
    if (coverMedia?.exists && coverMedia.data().photoId === photoId) {
      albumUpdate.coverMediaId = "";
      retireMediaInBatch(
        transaction,
        coverMedia.id,
        caller.uid,
        "source-photo-deleted",
      );
    }
    transaction.set(albumReference, albumUpdate, { merge: true });
    transaction.set(jobReference, {
      type: "photo-purge",
      albumId,
      photoId,
      status: "waiting-retention",
      eligibleAt: timestampFromMillis(Date.now() + SOFT_DELETE_MS),
      progress: 0,
      createdAt: now(),
      updatedAt: now(),
      createdBy: caller.uid,
    });
    return true;
  });
  if (!changed) {
    return {
      albumId,
      photoId,
      deleted: true,
      status: "already-deleted",
      jobId: jobReference.id,
    };
  }
  await writeAudit({
    actor: caller,
    action: "photo.soft-deleted",
    targetType: "photo",
    targetId: photoId,
    metadata: { albumId, jobId: jobReference.id },
  });
  return {
    albumId,
    photoId,
    deleted: true,
    status: "soft-deleted",
    jobId: jobReference.id,
    recoverableUntil: Date.now() + SOFT_DELETE_MS,
  };
}

async function v2RestorePhotoHandler(request) {
  const caller = await requireAdmin(request);
  const data = objectInput(request.data || {});
  const albumId = idInput(data.albumId, "albumId");
  const photoId = idInput(data.photoId, "photoId");
  const albumReference = db.doc(`albums/${albumId}`);
  const photoReference = db.doc(`albums/${albumId}/photos/${photoId}`);
  const jobReference = deletionJobReference(
    "photo-purge",
    `${albumId}:${photoId}`,
  );
  const restored = await db.runTransaction(async (transaction) => {
    const [albumSnapshot, photoSnapshot, jobSnapshot] = await Promise.all([
      transaction.get(albumReference),
      transaction.get(photoReference),
      transaction.get(jobReference),
    ]);
    if (!albumSnapshot.exists || albumSnapshot.data().deletedAt) {
      throw new HttpsError(
        "failed-precondition",
        "Restore the album before restoring its photo.",
      );
    }
    if (!photoSnapshot.exists) {
      throw new HttpsError("not-found", "Photo not found.");
    }
    const photo = photoSnapshot.data();
    if (!photo.deletedAt) return false;
    const job = jobSnapshot.exists ? jobSnapshot.data() : null;
    assertRestoreAvailable(photo, job);
    transaction.set(
      photoReference,
      {
        deletedAt: FieldValue.delete(),
        deletedBy: FieldValue.delete(),
        deletionState: FieldValue.delete(),
        purgeJobId: FieldValue.delete(),
        purgeClaimToken: FieldValue.delete(),
        purgeClaimedAt: FieldValue.delete(),
        updatedAt: now(),
      },
      { merge: true },
    );
    transaction.set(
      albumReference,
      { photoCount: FieldValue.increment(1), updatedAt: now() },
      { merge: true },
    );
    if (jobSnapshot.exists && canCancelDeletionJob(job)) {
      transaction.set(
        jobReference,
        {
          status: "cancelled",
          claimToken: FieldValue.delete(),
          leaseExpiresAt: FieldValue.delete(),
          updatedAt: now(),
        },
        { merge: true },
      );
    }
    return true;
  });
  if (restored) {
    await writeAudit({
      actor: caller,
      action: "photo.restored",
      targetType: "photo",
      targetId: photoId,
      metadata: { albumId },
    });
  }
  return {
    albumId,
    photoId,
    restored,
    status: "active",
  };
}

exports.v2DeletePhoto = callable(CALL_OPTIONS, v2DeletePhotoHandler);
exports.v2RestorePhoto = callable(CALL_OPTIONS, v2RestorePhotoHandler);

async function ensureCurrentUserProfileHandler(request) {
  const authContext = requireAuth(request);
  const caller = await loadCaller(authContext, { required: false });
  if (!caller) {
    return {
      role: null,
      ownerCreated: false,
      ownerBootstrapDisabled: true,
      ownerConfigurationRequired: !configuredOwnerUid(),
    };
  }
  await db.doc(`users/${caller.uid}`).set(
    { lastLoginAt: now(), updatedAt: now() },
    { merge: true },
  );
  return {
    role: caller.role,
    ownerCreated: false,
    ownerBootstrapDisabled: true,
  };
}

function compatibilityAccessResponse(response) {
  return {
    album: { ...response.album, coverImagePath: "" },
    photos: response.media.items.map((photo) => {
      const preview = photo.previewVariants[0];
      return {
        id: photo.id,
        filename: photo.displayName,
        originalFilename: photo.capabilities.downloadOriginal ? photo.displayName : "",
        contentType: `image/${preview?.format === "jpeg" ? "jpeg" : preview?.format || "jpeg"}`,
        size: photo.size,
        width: photo.width,
        height: photo.height,
        downloadEnabled: photo.capabilities.downloadOriginal,
        previewUrl: preview?.url || "",
        ...(photo.originalUrl ? { fullUrl: photo.originalUrl } : {}),
        ...(photo.downloadUrl ? { downloadUrl: photo.downloadUrl } : {}),
      };
    }),
    expiresAt: response.grantExpiresAt,
    nextCursor: response.media.nextCursor || null,
  };
}

async function getAlbumAccountAccessHandler(request) {
  requireAuth(request);
  const data = objectInput(request.data || {});
  const albumSnapshot = await resolveAlbumSnapshot(data);
  const { access } = await resolveAccess(request, albumSnapshot);
  if (!access.allowed || !["account", "owner", "admin", "public"].includes(access.source)) {
    throw new HttpsError("permission-denied", "Your account does not have access to this album.");
  }
  return compatibilityAccessResponse(
    await buildAccessResponse(request, albumSnapshot, access, {
      includeOriginal: true,
    }),
  );
}

async function copyPhotoPreviewToCoverHandler(request) {
  const caller = await requireAdmin(request);
  const data = objectInput(request.data || {});
  const albumId = idInput(data.albumId, "albumId");
  const photoId = idInput(data.photoId, "photoId");
  const albumReference = db.doc(`albums/${albumId}`);
  const [albumSnapshot, photoSnapshot] = await Promise.all([
    albumReference.get(),
    db.doc(`albums/${albumId}/photos/${photoId}`).get(),
  ]);
  if (!albumSnapshot.exists || albumSnapshot.data().deletedAt) {
    throw new HttpsError("not-found", "Album not found.");
  }
  if (!photoSnapshot.exists || photoSnapshot.data().deletedAt) {
    throw new HttpsError("not-found", "Photo not found.");
  }
  const photo = photoSnapshot.data();
  const previewPath = await resolvePhotoPreviewPath(albumId, photoId, photo);
  if (!previewPath) {
    throw new HttpsError("failed-precondition", "The photo preview metadata is invalid.");
  }
  const coverMediaReference = db.collection("mediaObjects").doc();
  const destination = `albums/${albumId}/covers/${coverMediaReference.id}-${photoId}.jpg`;
  const sourceFile = bucket.file(previewPath);
  const [sourceMetadata] = await sourceFile.getMetadata();
  const sourceGeneration = String(sourceMetadata.generation || "");
  if (!sourceGeneration) {
    throw new HttpsError(
      "failed-precondition",
      "The source preview generation is unavailable.",
    );
  }
  const destinationFile = bucket.file(destination);
  let destinationMetadata = {};
  let destinationGeneration = "";
  try {
    await bucket
      .file(previewPath, { generation: sourceGeneration })
      .copy(destinationFile, privateCopyOptions(sourceMetadata));
    [destinationMetadata] = await destinationFile.getMetadata();
    destinationGeneration = String(destinationMetadata.generation || "");
    if (
      !destinationGeneration ||
      hasFirebaseDownloadToken(destinationMetadata)
    ) {
      throw new HttpsError(
        "failed-precondition",
        "The copied cover did not satisfy private-object metadata requirements.",
      );
    }
    await db.runTransaction(async (transaction) => {
      const [currentAlbum, currentPhoto] = await Promise.all([
        transaction.get(albumReference),
        transaction.get(photoSnapshot.ref),
      ]);
      if (!currentAlbum.exists || currentAlbum.data().deletedAt) {
        throw new HttpsError("not-found", "Album not found.");
      }
      if (!currentPhoto.exists || currentPhoto.data().deletedAt) {
        throw new HttpsError("not-found", "Photo not found.");
      }
      const previewPointerStillCurrent = photo.previewMediaId
        ? currentPhoto.data().previewMediaId === photo.previewMediaId
        : currentPhoto.data().previewPath === photo.previewPath;
      if (!previewPointerStillCurrent) {
        throw new HttpsError(
          "aborted",
          "The photo preview changed while the cover was being prepared.",
        );
      }
      transaction.create(coverMediaReference, {
        schemaVersion: 2,
        kind: "albumCover",
        assetClass: "cover",
        ownerId: albumId,
        albumId,
        photoId,
        variant: "cover",
        storagePath: destination,
        storageGeneration: destinationGeneration,
        filename: `${photoId}.jpg`,
        contentType: destinationMetadata.contentType || "image/jpeg",
        size: Number(destinationMetadata.size) || 0,
        width: Number.isFinite(photo.width) ? Math.max(1, photo.width) : 1,
        height: Number.isFinite(photo.height) ? Math.max(1, photo.height) : 1,
        processingState: "ready",
        createdAt: now(),
        createdBy: caller.uid,
      });
      transaction.set(
        albumReference,
        {
          coverMediaId: coverMediaReference.id,
          coverImagePath: FieldValue.delete(),
          // Deliberately preserve showCoverPublicly instead of silently publishing.
          updatedAt: now(),
          updatedBy: caller.uid,
        },
        { merge: true },
      );
      retireMediaInBatch(
        transaction,
        currentAlbum.data().coverMediaId,
        caller.uid,
        "album-cover-replaced",
      );
    });
  } catch (error) {
    const cleanupFile = destinationGeneration
      ? bucket.file(destination, { generation: destinationGeneration })
      : destinationFile;
    await cleanupFile
      .delete({ ignoreNotFound: true })
      .catch(() => null);
    throw error;
  }
  await writeAudit({
    actor: caller,
    action: "album.cover.updated",
    targetType: "album",
    targetId: albumId,
    metadata: { photoId },
  });
  return { coverMediaId: coverMediaReference.id, coverImagePath: "" };
}

async function compatibilityCreatePhotoDownloadHandler(request) {
  return v2CreatePhotoDownloadHandler(request);
}

async function compatibilityDeleteAlbumHandler(request) {
  const result = await v2DeleteAlbumHandler(request);
  return {
    deleted: result.deleted === true,
    softDeleted: result.status === "soft-deleted",
    jobId: result.jobId || null,
  };
}

async function compatibilityCreateAlbumZipHandler(request) {
  const result = await v2CreateAlbumZipHandler(request);
  if (result.mode === "immediate") {
    return {
      url: result.url,
      expiresAt: result.expiresAt,
      filename: result.filename,
      cached: result.cached,
      manifest: result.manifest,
    };
  }
  return {
    status: result.job.status,
    jobId: result.job.id,
    jobToken: result.accessToken,
    manifest: result.job.manifest,
  };
}

exports.ensureCurrentUserProfile = callable(CALL_OPTIONS, ensureCurrentUserProfileHandler);
exports.createOwnerManagedUser = callable(CALL_OPTIONS, (request) =>
  createManagedUserHandler(request, {
    allowLegacyPassword: true,
    requireIdempotency: true,
  }),
);
exports.updateManagedUser = callable(CALL_OPTIONS, updateManagedUserHandler);
exports.deleteManagedUser = callable(CALL_OPTIONS, deleteManagedUserHandler);
exports.createAlbumPasscode = callable(CALL_OPTIONS, (request) =>
  createPasscodeHandler(request, { requireIdempotency: true }),
);
exports.setAlbumPasscodeActive = callable(CALL_OPTIONS, setPasscodeActiveHandler);
exports.deleteAlbumPasscode = callable(CALL_OPTIONS, deletePasscodeHandler);
exports.validateAlbumPasscode = callable(CALL_OPTIONS, (request) =>
  v2ValidateAlbumPasscodeHandler(request, { includeOriginal: true }).then(
    compatibilityAccessResponse,
  ),
);
exports.getAlbumAccountAccess = callable(CALL_OPTIONS, getAlbumAccountAccessHandler);
exports.copyPhotoPreviewToCover = callable(CALL_OPTIONS, copyPhotoPreviewToCoverHandler);
exports.v2SetAlbumCoverFromPhoto = callable(
  CALL_OPTIONS,
  copyPhotoPreviewToCoverHandler,
);
exports.createPhotoDownloadUrl = callable(CALL_OPTIONS, compatibilityCreatePhotoDownloadHandler);
exports.deleteAlbumDeep = callable(CALL_OPTIONS, compatibilityDeleteAlbumHandler);
exports.createAlbumZip = callable(ZIP_CALL_OPTIONS, compatibilityCreateAlbumZipHandler);
