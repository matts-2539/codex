const { onCall, HttpsError } = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");
const admin = require("firebase-admin");
const crypto = require("crypto");
const archiver = require("archiver");
const fs = require("fs");
const os = require("os");
const path = require("path");

admin.initializeApp();

const db = admin.firestore();
const bucket = admin.storage().bucket();
const callOptions = {
  region: process.env.FUNCTIONS_REGION || "us-central1",
  cors: true,
  invoker: "public",
  cpu: "gcf_gen1",
  memory: "256MiB",
  maxInstances: 3,
};
const zipCallOptions = {
  ...callOptions,
  memory: "512MiB",
  timeoutSeconds: 300,
  maxInstances: 1,
};
const SIGNED_URL_MS = 15 * 60 * 1000;
const ZIP_URL_MS = 10 * 60 * 1000;
const PASSCODE_WINDOW_MS = 15 * 60 * 1000;
const PASSCODE_MAX_ATTEMPTS = 25;

function ownerEmail() {
  return (process.env.OWNER_EMAIL || "OWNER_EMAIL_HERE").trim().toLowerCase();
}

function normalizeEmail(email = "") {
  return String(email).trim().toLowerCase();
}

function now() {
  return admin.firestore.FieldValue.serverTimestamp();
}

function requireAuth(request) {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Sign in required.");
  }
  return request.auth;
}

function normalizeArray(value) {
  return Array.isArray(value) ? value.filter((item) => typeof item === "string" && item.length > 0) : [];
}

async function mapWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let nextIndex = 0;

  async function runWorker() {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await worker(items[index], index);
    }
  }

  const workerCount = Math.min(Math.max(1, concurrency), items.length);
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}

function normalizeRolePayload(input) {
  const role = input.role;
  if (!["admin", "trusted", "limited"].includes(role)) {
    throw new HttpsError("invalid-argument", "Unsupported role.");
  }

  if (role === "admin") {
    return {
      role,
      allAccess: true,
      allowedAlbumIds: [],
      allowedCategoryIds: [],
    };
  }

  if (role === "limited") {
    return {
      role,
      allAccess: false,
      allowedAlbumIds: normalizeArray(input.allowedAlbumIds),
      allowedCategoryIds: [],
    };
  }

  return {
    role,
    allAccess: input.allAccess === true,
    allowedAlbumIds: normalizeArray(input.allowedAlbumIds),
    allowedCategoryIds: normalizeArray(input.allowedCategoryIds),
  };
}

async function ensureOwnerDoc(authContext) {
  const email = normalizeEmail(authContext.token.email);
  if (email !== ownerEmail()) return null;

  const userRecord = await admin.auth().getUser(authContext.uid);
  const displayName = userRecord.displayName || userRecord.email || "Owner";
  const reference = db.doc(`users/${authContext.uid}`);
  const existing = await reference.get();
  await reference.set(
    {
      email,
      displayName,
      role: "owner",
      allAccess: true,
      allowedAlbumIds: [],
      allowedCategoryIds: [],
      updatedAt: now(),
      lastLoginAt: now(),
      ...(existing.exists ? {} : { createdAt: now() }),
    },
    { merge: true },
  );
  return { uid: authContext.uid, email, role: "owner" };
}

async function getCallerRole(authContext) {
  const owner = await ensureOwnerDoc(authContext);
  if (owner) return owner;

  const snapshot = await db.doc(`users/${authContext.uid}`).get();
  if (!snapshot.exists) {
    throw new HttpsError("permission-denied", "No gallery profile exists for this account.");
  }

  const user = snapshot.data();
  return {
    uid: authContext.uid,
    email: normalizeEmail(user.email || authContext.token.email),
    role: user.role,
    user,
  };
}

async function requireAdmin(request) {
  const caller = await getCallerRole(requireAuth(request));
  if (!["owner", "admin"].includes(caller.role)) {
    throw new HttpsError("permission-denied", "Admin access required.");
  }
  return caller;
}

function passcodeHash(passcode, salt) {
  return crypto.createHash("sha256").update(`${salt}:${passcode}`).digest("hex");
}

function timingSafeHexEqual(left, right) {
  const leftBuffer = Buffer.from(left, "hex");
  const rightBuffer = Buffer.from(right, "hex");
  if (leftBuffer.length !== rightBuffer.length) return false;
  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

async function passcodeIsValid(albumId, passcode) {
  if (!passcode || typeof passcode !== "string") return false;
  const snapshot = await db.collection(`albums/${albumId}/passcodes`).where("active", "==", true).get();

  for (const docSnapshot of snapshot.docs) {
    const item = docSnapshot.data();
    if (!item.passcodeHash || !item.passcodeSalt) continue;
    const candidateHash = passcodeHash(passcode.trim(), item.passcodeSalt);
    if (timingSafeHexEqual(candidateHash, item.passcodeHash)) return true;
  }

  return false;
}

async function canAuthAccessAlbum(authContext, albumSnapshot) {
  if (!authContext || !albumSnapshot.exists) return false;
  const owner = await ensureOwnerDoc(authContext);
  if (owner) return true;

  const userSnapshot = await db.doc(`users/${authContext.uid}`).get();
  if (!userSnapshot.exists) return false;

  const user = userSnapshot.data();
  const album = albumSnapshot.data();
  const allowedAlbumIds = normalizeArray(user.allowedAlbumIds);
  const allowedCategoryIds = normalizeArray(user.allowedCategoryIds);

  if (["owner", "admin"].includes(user.role)) return true;
  if (user.role === "trusted") {
    return (
      user.allAccess === true ||
      allowedAlbumIds.includes(albumSnapshot.id) ||
      allowedCategoryIds.includes(album.categoryId)
    );
  }
  if (user.role === "limited") {
    return allowedAlbumIds.includes(albumSnapshot.id);
  }
  return false;
}

function cleanFilename(filename = "download") {
  return String(filename).replace(/["\\\r\n]/g, "_").replace(/[/:]+/g, "-");
}

function clientAddress(request) {
  const forwarded = request.rawRequest?.headers?.["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.length > 0) {
    return forwarded.split(",")[0].trim();
  }
  return request.rawRequest?.ip || "unknown";
}

async function enforcePasscodeRateLimit(request, albumId) {
  const key = crypto
    .createHash("sha256")
    .update(`${albumId}:${clientAddress(request)}`)
    .digest("hex");
  const reference = db.collection("_security").doc("passcodeRateLimits").collection("attempts").doc(key);
  const currentTime = Date.now();

  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference);
    if (!snapshot.exists || currentTime - snapshot.data().windowStartMillis > PASSCODE_WINDOW_MS) {
      transaction.set(reference, {
        albumId,
        count: 1,
        windowStartMillis: currentTime,
        updatedAt: now(),
      });
      return;
    }

    const count = snapshot.data().count || 0;
    if (count >= PASSCODE_MAX_ATTEMPTS) {
      throw new HttpsError("resource-exhausted", "Too many passcode attempts. Try again later.");
    }

    transaction.update(reference, {
      count: count + 1,
      updatedAt: now(),
    });
  });
}

async function signedReadUrl(storagePath, filename, expiresMs = SIGNED_URL_MS) {
  const options = {
    action: "read",
    expires: Date.now() + expiresMs,
  };
  if (filename) {
    const cleaned = cleanFilename(filename);
    options.responseDisposition = `attachment; filename="${cleaned}"; filename*=UTF-8''${encodeURIComponent(cleaned)}`;
  }
  const [url] = await bucket.file(storagePath).getSignedUrl(options);
  return url;
}

function albumForClient(id, album) {
  return {
    id,
    title: album.title || "",
    slug: album.slug || "",
    description: album.description || "",
    categoryId: album.categoryId || "",
    categoryName: album.categoryName || "",
    month: album.month || 1,
    year: album.year || new Date().getFullYear(),
    visibility: album.visibility || "locked",
    downloadsEnabled: album.downloadsEnabled === true,
    coverImagePath: album.coverImagePath || "",
    showCoverPublicly: album.showCoverPublicly === true,
    photoCount: album.photoCount || 0,
  };
}

async function signedAlbumPhotos(albumId, album) {
  const photosSnapshot = await db.collection(`albums/${albumId}/photos`).orderBy("createdAt", "asc").get();
  return Promise.all(
    photosSnapshot.docs.map(async (photoDoc) => {
      const photo = photoDoc.data();
      const canDownload = album.downloadsEnabled === true && photo.downloadEnabled === true;
      const [previewUrl, fullUrl, downloadUrl] = await Promise.all([
        signedReadUrl(photo.previewPath),
        signedReadUrl(photo.storagePath),
        canDownload
          ? signedReadUrl(photo.storagePath, photo.originalFilename || photo.filename)
          : Promise.resolve(undefined),
      ]);

      return {
        id: photoDoc.id,
        filename: photo.filename || "",
        originalFilename: photo.originalFilename || photo.filename || "photo",
        contentType: photo.contentType || "image/jpeg",
        size: photo.size || 0,
        width: photo.width || 0,
        height: photo.height || 0,
        downloadEnabled: photo.downloadEnabled === true,
        previewUrl,
        fullUrl,
        downloadUrl,
      };
    }),
  );
}

exports.ensureCurrentUserProfile = onCall(callOptions, async (request) => {
  const authContext = requireAuth(request);
  const owner = await ensureOwnerDoc(authContext);

  if (owner) {
    return { role: "owner", ownerCreated: true };
  }

  const reference = db.doc(`users/${authContext.uid}`);
  const snapshot = await reference.get();
  if (!snapshot.exists) {
    return { role: null, ownerCreated: false };
  }

  await reference.set({ lastLoginAt: now(), updatedAt: now() }, { merge: true });
  return { role: snapshot.data().role, ownerCreated: false };
});

exports.createOwnerManagedUser = onCall(callOptions, async (request) => {
  await requireAdmin(request);
  const data = request.data || {};
  const email = normalizeEmail(data.email);
  const password = String(data.password || "");

  if (!email || password.length < 8) {
    throw new HttpsError("invalid-argument", "Email and an 8 character password are required.");
  }
  if (email === ownerEmail()) {
    throw new HttpsError("failed-precondition", "The owner account is seeded by owner email login.");
  }

  const rolePayload = normalizeRolePayload(data);
  const displayName = String(data.displayName || email).trim();
  const userRecord = await admin.auth().createUser({
    email,
    password,
    displayName,
    emailVerified: false,
  });

  await db.doc(`users/${userRecord.uid}`).set({
    email,
    displayName,
    ...rolePayload,
    createdAt: now(),
    updatedAt: now(),
  });

  return { uid: userRecord.uid };
});

exports.updateManagedUser = onCall(callOptions, async (request) => {
  await requireAdmin(request);
  const data = request.data || {};
  const uid = String(data.uid || "");
  if (!uid) throw new HttpsError("invalid-argument", "User id required.");

  const reference = db.doc(`users/${uid}`);
  const snapshot = await reference.get();
  if (!snapshot.exists) throw new HttpsError("not-found", "User profile not found.");

  const existing = snapshot.data();
  if (existing.role === "owner" || normalizeEmail(existing.email) === ownerEmail()) {
    throw new HttpsError("failed-precondition", "Owner accounts cannot be demoted or edited here.");
  }

  const rolePayload = normalizeRolePayload(data);
  const displayName = String(data.displayName || existing.email || "").trim();
  await admin.auth().updateUser(uid, { displayName });
  await reference.set(
    {
      displayName,
      ...rolePayload,
      updatedAt: now(),
    },
    { merge: true },
  );
  return { uid };
});

exports.deleteManagedUser = onCall(callOptions, async (request) => {
  await requireAdmin(request);
  const uid = String((request.data || {}).uid || "");
  if (!uid) throw new HttpsError("invalid-argument", "User id required.");

  const reference = db.doc(`users/${uid}`);
  const snapshot = await reference.get();
  if (!snapshot.exists) throw new HttpsError("not-found", "User profile not found.");

  const existing = snapshot.data();
  if (existing.role === "owner" || normalizeEmail(existing.email) === ownerEmail()) {
    throw new HttpsError("failed-precondition", "Owner accounts cannot be deleted.");
  }

  await admin.auth().deleteUser(uid).catch((error) => logger.warn("Auth delete skipped", error));
  await reference.delete();
  return { uid };
});

exports.createAlbumPasscode = onCall(callOptions, async (request) => {
  await requireAdmin(request);
  const data = request.data || {};
  const albumId = String(data.albumId || "");
  const label = String(data.label || "Album access").trim();
  const passcode = String(data.passcode || "").trim();

  if (!albumId || passcode.length < 6) {
    throw new HttpsError("invalid-argument", "Album id and a 6 character passcode are required.");
  }

  const albumSnapshot = await db.doc(`albums/${albumId}`).get();
  if (!albumSnapshot.exists) throw new HttpsError("not-found", "Album not found.");

  const salt = crypto.randomBytes(16).toString("hex");
  const reference = await db.collection(`albums/${albumId}/passcodes`).add({
    label,
    passcodeHash: passcodeHash(passcode, salt),
    passcodeSalt: salt,
    active: true,
    createdAt: now(),
    updatedAt: now(),
  });

  return { id: reference.id, label, active: true };
});

exports.setAlbumPasscodeActive = onCall(callOptions, async (request) => {
  await requireAdmin(request);
  const { albumId, passcodeId, active } = request.data || {};
  await db.doc(`albums/${albumId}/passcodes/${passcodeId}`).set(
    {
      active: active === true,
      updatedAt: now(),
    },
    { merge: true },
  );
  return { id: passcodeId, active: active === true };
});

exports.deleteAlbumPasscode = onCall(callOptions, async (request) => {
  await requireAdmin(request);
  const { albumId, passcodeId } = request.data || {};
  await db.doc(`albums/${albumId}/passcodes/${passcodeId}`).delete();
  return { id: passcodeId };
});

exports.validateAlbumPasscode = onCall(callOptions, async (request) => {
  const data = request.data || {};
  const albumId = String(data.albumId || "");
  const passcode = String(data.passcode || "");
  if (!albumId || !passcode) {
    throw new HttpsError("invalid-argument", "Album id and passcode are required.");
  }

  await enforcePasscodeRateLimit(request, albumId);

  const albumSnapshot = await db.doc(`albums/${albumId}`).get();
  if (!albumSnapshot.exists) throw new HttpsError("not-found", "Album not found.");
  const album = albumSnapshot.data();

  if (album.visibility !== "locked") {
    throw new HttpsError("failed-precondition", "This album does not require a passcode.");
  }
  if (!(await passcodeIsValid(albumId, passcode))) {
    throw new HttpsError("permission-denied", "Invalid passcode.");
  }

  const expiresAt = Date.now() + SIGNED_URL_MS;
  const photos = await signedAlbumPhotos(albumId, album);

  return {
    album: albumForClient(albumSnapshot.id, album),
    photos,
    expiresAt,
  };
});

exports.getAlbumAccountAccess = onCall(callOptions, async (request) => {
  const authContext = requireAuth(request);
  const albumId = String((request.data || {}).albumId || "");
  if (!albumId) throw new HttpsError("invalid-argument", "Album id required.");

  const albumSnapshot = await db.doc(`albums/${albumId}`).get();
  if (!albumSnapshot.exists) throw new HttpsError("not-found", "Album not found.");
  if (!(await canAuthAccessAlbum(authContext, albumSnapshot))) {
    throw new HttpsError("permission-denied", "Your account does not have access to this album.");
  }

  const album = albumSnapshot.data();
  const expiresAt = Date.now() + SIGNED_URL_MS;
  const photos = await signedAlbumPhotos(albumId, album);

  return {
    album: albumForClient(albumSnapshot.id, album),
    photos,
    expiresAt,
  };
});

exports.copyPhotoPreviewToCover = onCall(callOptions, async (request) => {
  await requireAdmin(request);
  const { albumId, photoId } = request.data || {};
  const photoSnapshot = await db.doc(`albums/${albumId}/photos/${photoId}`).get();
  if (!photoSnapshot.exists) throw new HttpsError("not-found", "Photo not found.");

  const photo = photoSnapshot.data();
  const destination = `albums/${albumId}/covers/${Date.now()}-${photoId}.jpg`;
  await bucket.file(photo.previewPath).copy(bucket.file(destination));
  await db.doc(`albums/${albumId}`).set(
    {
      coverImagePath: destination,
      showCoverPublicly: true,
      updatedAt: now(),
    },
    { merge: true },
  );
  return { coverImagePath: destination };
});

exports.createPhotoDownloadUrl = onCall(callOptions, async (request) => {
  const data = request.data || {};
  const albumId = String(data.albumId || "");
  const photoId = String(data.photoId || "");
  if (!albumId || !photoId) {
    throw new HttpsError("invalid-argument", "Album id and photo id are required.");
  }

  const albumSnapshot = await db.doc(`albums/${albumId}`).get();
  if (!albumSnapshot.exists) throw new HttpsError("not-found", "Album not found.");
  const album = albumSnapshot.data();

  const photoSnapshot = await db.doc(`albums/${albumId}/photos/${photoId}`).get();
  if (!photoSnapshot.exists) throw new HttpsError("not-found", "Photo not found.");
  const photo = photoSnapshot.data();

  let callerRole = null;
  if (request.auth) {
    try {
      callerRole = await getCallerRole(request.auth);
    } catch (error) {
      logger.warn("Signed-in caller has no gallery profile for photo download", error);
    }
  }

  const callerIsAdmin = callerRole ? ["owner", "admin"].includes(callerRole.role) : false;
  const publicAllowed = album.visibility === "public";
  const accountAllowed = request.auth ? await canAuthAccessAlbum(request.auth, albumSnapshot).catch(() => false) : false;
  const allowed = callerIsAdmin || publicAllowed || accountAllowed;

  if (!allowed) throw new HttpsError("permission-denied", "You do not have access to this photo.");
  if (album.downloadsEnabled !== true && !callerIsAdmin) {
    throw new HttpsError("failed-precondition", "Downloads are disabled for this album.");
  }
  if (photo.downloadEnabled !== true && !callerIsAdmin) {
    throw new HttpsError("failed-precondition", "Downloads are disabled for this photo.");
  }
  if (!photo.storagePath) {
    throw new HttpsError("not-found", "This photo does not have an original file path.");
  }

  const expiresAt = Date.now() + SIGNED_URL_MS;
  const url = await signedReadUrl(photo.storagePath, photo.originalFilename || photo.filename || "photo", SIGNED_URL_MS);
  return {
    url,
    expiresAt,
    filename: photo.originalFilename || photo.filename || "photo",
  };
});

exports.deleteAlbumDeep = onCall(callOptions, async (request) => {
  await requireAdmin(request);
  const albumId = String((request.data || {}).albumId || "");
  if (!albumId) throw new HttpsError("invalid-argument", "Album id required.");

  const albumRef = db.doc(`albums/${albumId}`);
  const albumSnapshot = await albumRef.get();
  if (!albumSnapshot.exists) return { deleted: false };
  const album = albumSnapshot.data();

  const photosSnapshot = await db.collection(`albums/${albumId}/photos`).get();
  const passcodesSnapshot = await db.collection(`albums/${albumId}/passcodes`).get();

  const storageDeletes = [];
  if (album.coverImagePath) storageDeletes.push(bucket.file(album.coverImagePath).delete({ ignoreNotFound: true }));
  photosSnapshot.docs.forEach((photoDoc) => {
    const photo = photoDoc.data();
    if (photo.storagePath) storageDeletes.push(bucket.file(photo.storagePath).delete({ ignoreNotFound: true }));
    if (photo.previewPath) storageDeletes.push(bucket.file(photo.previewPath).delete({ ignoreNotFound: true }));
  });
  await Promise.all(storageDeletes.map((promise) => promise.catch((error) => logger.warn("Storage delete skipped", error))));
  await bucket.deleteFiles({ prefix: `album-zips/${albumId}/`, force: true }).catch(() => null);

  const batch = db.batch();
  photosSnapshot.docs.forEach((photoDoc) => batch.delete(photoDoc.ref));
  passcodesSnapshot.docs.forEach((passcodeDoc) => batch.delete(passcodeDoc.ref));
  batch.delete(albumRef);
  await batch.commit();

  return { deleted: true };
});

exports.createAlbumZip = onCall(zipCallOptions, async (request) => {
  let tempPath = "";
  const startedAt = Date.now();

  try {
    const data = request.data || {};
    const albumId = String(data.albumId || "");
    if (!albumId) throw new HttpsError("invalid-argument", "Album id required.");
    const requestedPhotoIds = [...new Set(normalizeArray(data.photoIds))];
    if (requestedPhotoIds.length > 300) {
      throw new HttpsError("invalid-argument", "Select no more than 300 photos per ZIP.");
    }
    const requestedPhotoIdSet = new Set(requestedPhotoIds);

    const albumSnapshot = await db.doc(`albums/${albumId}`).get();
    if (!albumSnapshot.exists) throw new HttpsError("not-found", "Album not found.");
    const album = albumSnapshot.data();

    let callerRole = null;
    if (request.auth) {
      try {
        callerRole = await getCallerRole(request.auth);
      } catch (error) {
        logger.warn("Signed-in caller has no gallery profile for zip request", error);
      }
    }

    const callerIsAdmin = callerRole ? ["owner", "admin"].includes(callerRole.role) : false;
    const publicAllowed = album.visibility === "public";
    const accountAllowed = request.auth ? await canAuthAccessAlbum(request.auth, albumSnapshot).catch(() => false) : false;
    if (data.passcode) await enforcePasscodeRateLimit(request, albumId);
    const passcodeAllowed = data.passcode ? await passcodeIsValid(albumId, String(data.passcode)) : false;
    const allowed = callerIsAdmin || publicAllowed || accountAllowed || passcodeAllowed;

    if (!allowed) throw new HttpsError("permission-denied", "You do not have access to this album.");
    if (album.downloadsEnabled !== true && !callerIsAdmin) {
      throw new HttpsError("failed-precondition", "Downloads are disabled for this album.");
    }

    const photosSnapshot = await db.collection(`albums/${albumId}/photos`).orderBy("createdAt", "asc").get();
    const downloadablePhotos = photosSnapshot.docs
      .map((photoDoc) => ({ id: photoDoc.id, ...photoDoc.data() }))
      .filter(
        (photo) =>
          photo.storagePath &&
          (requestedPhotoIds.length === 0 || requestedPhotoIdSet.has(photo.id)) &&
          (callerIsAdmin || photo.downloadEnabled === true),
      );

    if (downloadablePhotos.length === 0) {
      throw new HttpsError("not-found", "No downloadable photos found.");
    }

    const manifestHash = crypto
      .createHash("sha256")
      .update(
        JSON.stringify(
          [
            album.slug || "",
            album.title || "",
            downloadablePhotos.map((photo) => [
              photo.id,
              photo.storagePath,
              photo.size || 0,
              photo.downloadEnabled === true,
            ]),
          ],
        ),
      )
      .digest("hex")
      .slice(0, 32);
    const destination = `album-zips/${albumId}/${manifestHash}.zip`;
    const zipFile = bucket.file(destination);
    const baseName = cleanFilename(album.slug || album.title || albumId);
    const defaultZipName =
      requestedPhotoIds.length > 0 ? `${baseName}-selected-${downloadablePhotos.length}.zip` : `${baseName}.zip`;

    try {
      const [cachedMetadata] = await zipFile.getMetadata();
      const zipName = cachedMetadata.metadata?.downloadFilename || defaultZipName;
      const expiresAt = Date.now() + ZIP_URL_MS;
      const [url] = await zipFile.getSignedUrl({
        action: "read",
        expires: expiresAt,
        responseDisposition: `attachment; filename="${cleanFilename(zipName)}"`,
      });
      logger.info("createAlbumZip cache hit", {
        albumId,
        photoCount: downloadablePhotos.length,
        elapsedMs: Date.now() - startedAt,
      });
      return { url, expiresAt, filename: zipName, cached: true };
    } catch (error) {
      const statusCode = Number(error.code || error.statusCode || 0);
      if (statusCode !== 404) throw error;
    }

    const checkedPhotos = await mapWithConcurrency(downloadablePhotos, 12, async (photo) => {
      const file = bucket.file(photo.storagePath);
      const [exists] = await file.exists();
      if (exists) return { ...photo, file };

      logger.warn("Skipping missing original during zip creation", {
        albumId,
        photoId: photo.id,
        storagePath: photo.storagePath,
      });
      return null;
    });
    const existingPhotos = checkedPhotos.filter(Boolean);

    if (existingPhotos.length === 0) {
      throw new HttpsError("not-found", "No original image files were found in Storage for this album.");
    }

    const zipName =
      requestedPhotoIds.length > 0 ? `${baseName}-selected-${existingPhotos.length}.zip` : `${baseName}.zip`;
    tempPath = path.join(os.tmpdir(), `${albumId}-${Date.now()}.zip`);
    let archiveBytes = 0;

    await new Promise((resolve, reject) => {
      const output = fs.createWriteStream(tempPath);
      const archive = archiver("zip", { store: true });
      output.on("close", () => {
        archiveBytes = archive.pointer();
        resolve();
      });
      output.on("error", reject);
      archive.on("error", reject);
      archive.pipe(output);

      existingPhotos.forEach((photo, index) => {
        const filename = `${String(index + 1).padStart(3, "0")}-${cleanFilename(
          photo.originalFilename || photo.filename || `${photo.id}.jpg`,
        )}`;
        const stream = photo.file.createReadStream();
        stream.on("error", reject);
        archive.append(stream, { name: filename });
      });

      archive.finalize().catch(reject);
    });

    await bucket.upload(tempPath, {
      destination,
      metadata: {
        contentType: "application/zip",
        cacheControl: "private, max-age=0, no-store",
        metadata: {
          downloadFilename: zipName,
          manifestHash,
        },
      },
    });

    const expiresAt = Date.now() + ZIP_URL_MS;
    const [url] = await zipFile.getSignedUrl({
      action: "read",
      expires: expiresAt,
      responseDisposition: `attachment; filename="${zipName}"`,
    });

    logger.info("createAlbumZip created", {
      albumId,
      photoCount: existingPhotos.length,
      archiveBytes,
      elapsedMs: Date.now() - startedAt,
    });
    return { url, expiresAt, filename: zipName, cached: false };
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    logger.error("createAlbumZip failed", error);
    throw new HttpsError("internal", "The album ZIP could not be created. Check Function logs for details.");
  } finally {
    if (tempPath && fs.existsSync(tempPath)) {
      fs.unlinkSync(tempPath);
    }
  }
});
