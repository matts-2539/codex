#!/usr/bin/env node

/**
 * Gallery v2 reconciliation and compatibility migration.
 *
 * Safety properties:
 * - dry-run is the default;
 * - every run requires an explicit project ID;
 * - apply requires the project ID to be repeated exactly;
 * - the configured default Firebase project requires an additional opt-in;
 * - reports contain counts and a one-way project fingerprint only;
 * - no document ID, UID, email, filename, object path, token, or secret is
 *   written to stdout/stderr.
 *
 * This script never deletes documents or Storage objects and never revokes
 * tokens. Those findings remain explicit cutover blockers for a separately
 * reviewed cleanup operation.
 */

import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import process from "node:process";

const SCHEMA_VERSION = 2;
const PAGE_SIZE = 250;
const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_EMULATOR_PROJECT = "demo-gallery-v2";
const RUNTIME_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/u;
const USER_ROLES = new Set(["owner", "admin", "trusted", "limited"]);

const PUBLIC_ALBUM_FIELDS = new Set([
  "schemaVersion",
  "title",
  "slug",
  "description",
  "categoryId",
  "categoryName",
  "month",
  "year",
  "visibility",
  "downloadsEnabled",
  "viewOriginalEnabled",
  "showCoverPublicly",
  "coverMediaId",
  "photoCount",
  "seoTitle",
  "seoDescription",
  "presentationMode",
  "canvasTone",
  "projectFeatured",
  "projectOrder",
  "projectLayoutRole",
  "projectStatement",
  "location",
  "createdAt",
  "updatedAt",
  "deletedAt",
]);

const PUBLIC_CATEGORY_FIELDS = new Set([
  "schemaVersion",
  "name",
  "slug",
  "sortOrder",
  "visibleInDropdown",
  "createdAt",
  "updatedAt",
  "deletedAt",
]);

const PUBLIC_HIGHLIGHT_FIELDS = new Set([
  "schemaVersion",
  "mediaId",
  "title",
  "displayName",
  "alt",
  "caption",
  "width",
  "height",
  "focalPoint",
  "order",
  "active",
  "createdAt",
  "updatedAt",
  "deletedAt",
]);

const PUBLIC_FEATURE_FIELDS = new Set([
  "schemaVersion",
  "mediaId",
  "title",
  "displayName",
  "alt",
  "caption",
  "width",
  "height",
  "focalPoint",
  "active",
  "createdAt",
  "updatedAt",
  "deletedAt",
]);

const PUBLIC_SITE_FIELDS = new Set([
  "schemaVersion",
  "siteName",
  "introNavLabel",
  "highlightsNavLabel",
  "galleryNavLabel",
  "aboutNavLabel",
  "loginLabel",
  "heroKicker",
  "heroTitle",
  "heroTitleSizeDesktop",
  "heroTitleSizeMobile",
  "heroIntro",
  "heroButtonLabel",
  "heroImageAlt",
  "highlightsMode",
  "highlightsButtonLabel",
  "highlightsKicker",
  "highlightsTitle",
  "highlightsIntro",
  "galleryKicker",
  "galleryTitle",
  "galleryIntro",
  "albumSearchLabel",
  "albumSearchPlaceholder",
  "categoryFilterLabel",
  "monthFilterLabel",
  "allCategoriesLabel",
  "noAlbumsTitle",
  "noAlbumsBody",
  "aboutKicker",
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
  "photoLogLabel",
  "photoLogCaption",
  "createdAt",
  "updatedAt",
]);

const REQUIRED_ALBUM_FIELDS = [
  "title",
  "slug",
  "visibility",
  "downloadsEnabled",
  "showCoverPublicly",
  "photoCount",
];
const REQUIRED_CATEGORY_FIELDS = [
  "name",
  "slug",
  "visibleInDropdown",
];
const REQUIRED_HIGHLIGHT_FIELDS = ["order", "active"];
const REQUIRED_FEATURE_FIELDS = ["active"];

function usage() {
  return `Usage:
  node scripts/migrate-gallery-v2.mjs --project <project-id> --bucket <bucket> [--dry-run]
  node scripts/migrate-gallery-v2.mjs --project <project-id> --bucket <bucket> --apply \\
    --confirm-project <project-id> [--allow-default-project]

Options:
  --dry-run                 Report only (default).
  --apply                   Apply safe, idempotent compatibility writes.
  --project <id>            Required Firebase project guard.
  --confirm-project <id>    Required with --apply; must exactly match --project.
  --bucket <name>           Bucket to inspect for orphan/token counts.
  --skip-storage            Dry-run only: omit Storage reconciliation.
  --skip-auth               Dry-run only: omit Auth/profile reconciliation.
  --allow-default-project   Required to apply when --project is .firebaserc default.
  --fail-on-blockers        Compatibility flag; blocker failures are always enforced.
  --help                    Show this help without initializing Firebase.

Apply always requires complete Firestore, Auth, and Storage reconciliation.
Hash/token blockers require the separately reviewed plan in:
  scripts/MIGRATION_REMEDIATION.md

For emulator runs, set all applicable emulator host variables and use:
  --project ${DEFAULT_EMULATOR_PROJECT}
`;
}

function parseArgs(argv) {
  const options = {
    mode: "dry-run",
    projectId: "",
    confirmedProjectId: "",
    bucket: "",
    skipStorage: false,
    skipAuth: false,
    allowDefaultProject: false,
    failOnBlockers: false,
    help: false,
    sawDryRun: false,
    sawApply: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--dry-run") {
      options.mode = "dry-run";
      options.sawDryRun = true;
    } else if (argument === "--apply") {
      options.mode = "apply";
      options.sawApply = true;
    } else if (argument === "--project") {
      options.projectId = argv[index + 1] || "";
      index += 1;
    } else if (argument === "--confirm-project") {
      options.confirmedProjectId = argv[index + 1] || "";
      index += 1;
    } else if (argument === "--bucket") {
      options.bucket = argv[index + 1] || "";
      index += 1;
    } else if (argument === "--skip-storage") {
      options.skipStorage = true;
    } else if (argument === "--skip-auth") {
      options.skipAuth = true;
    } else if (argument === "--allow-default-project") {
      options.allowDefaultProject = true;
    } else if (argument === "--fail-on-blockers") {
      options.failOnBlockers = true;
    } else if (argument === "--help" || argument === "-h") {
      options.help = true;
    } else {
      fail("UNKNOWN_ARGUMENT");
    }
  }
  return options;
}

function fail(code, exitCode = 1) {
  process.stderr.write(`${JSON.stringify({ ok: false, error: code })}\n`);
  process.exit(exitCode);
}

function fingerprint(value) {
  return createHash("sha256").update(value).digest("hex").slice(0, 12);
}

function deterministicId(prefix, ...values) {
  const digest = createHash("sha256")
    .update(values.join("\u0000"))
    .digest("hex")
    .slice(0, 40);
  return `${prefix}_${digest}`;
}

function normalizeName(value) {
  return typeof value === "string"
    ? value.trim().toLocaleLowerCase("en-US").replace(/\s+/g, " ")
    : "";
}

function isInteger(value) {
  return typeof value === "number" && Number.isInteger(value);
}

function isRuntimeId(value) {
  return typeof value === "string" && RUNTIME_ID_PATTERN.test(value);
}

function profileStatus(data) {
  const activePresent = Object.hasOwn(data, "active");
  const disabledPresent = Object.hasOwn(data, "disabled");
  const activeTypeValid = !activePresent || typeof data.active === "boolean";
  const disabledTypeValid =
    !disabledPresent || typeof data.disabled === "boolean";
  if (!activeTypeValid || !disabledTypeValid) {
    return {
      active: false,
      disabled: true,
      activeMissing: false,
      disabledMissing: false,
      typesValid: false,
      consistent: false,
    };
  }
  const deleted = Boolean(data.deletedAt);
  const disabled = disabledPresent
    ? data.disabled
    : deleted || data.active === false;
  const active = activePresent ? data.active : !disabled;
  return {
    active,
    disabled,
    activeMissing: !activePresent,
    disabledMissing: !disabledPresent,
    typesValid: true,
    consistent: active === !disabled && (!deleted || (!active && disabled)),
  };
}

function hasUnknownKeys(data, allowed) {
  return Object.keys(data).some((key) => !allowed.has(key));
}

function hasUnknownKeysExcept(data, allowed, exceptions) {
  return Object.keys(data).some(
    (key) => !allowed.has(key) && !exceptions.includes(key),
  );
}

function missingFields(data, required) {
  return required.some((field) => !Object.hasOwn(data, field));
}

function optionalFieldsMatch(data, fields, predicate) {
  return fields.every(
    (field) => !Object.hasOwn(data, field) || predicate(data[field]),
  );
}

function optionalTimestampsAreValid(data) {
  return optionalFieldsMatch(
    data,
    ["createdAt", "updatedAt"],
    (value) => value === null || timestampMillis(value) !== null,
  );
}

function optionalFocalPointIsValid(data) {
  if (!Object.hasOwn(data, "focalPoint") || data.focalPoint === null) {
    return true;
  }
  const focalPoint = data.focalPoint;
  return focalPoint &&
    typeof focalPoint === "object" &&
    !Array.isArray(focalPoint) &&
    Object.keys(focalPoint).length === 2 &&
    Object.hasOwn(focalPoint, "x") &&
    Object.hasOwn(focalPoint, "y") &&
    Number.isFinite(focalPoint.x) &&
    Number.isFinite(focalPoint.y);
}

function publicAlbumTypesAreValid(data) {
  return !missingFields(data, REQUIRED_ALBUM_FIELDS) &&
    typeof data.title === "string" &&
    typeof data.slug === "string" &&
    ["public", "locked"].includes(data.visibility) &&
    typeof data.downloadsEnabled === "boolean" &&
    typeof data.showCoverPublicly === "boolean" &&
    isInteger(data.photoCount) &&
    data.photoCount >= 0 &&
    optionalFieldsMatch(
      data,
      [
        "description",
        "categoryId",
        "categoryName",
        "seoTitle",
        "seoDescription",
        "projectStatement",
        "location",
      ],
      (value) => typeof value === "string",
    ) &&
    optionalFieldsMatch(data, ["month", "year"], isInteger) &&
    optionalFieldsMatch(
      data,
      ["viewOriginalEnabled", "projectFeatured"],
      (value) => typeof value === "boolean",
    ) &&
    (!Object.hasOwn(data, "presentationMode") ||
      ["delivery", "editorial"].includes(data.presentationMode)) &&
    (!Object.hasOwn(data, "canvasTone") ||
      ["noir", "charcoal", "paper"].includes(data.canvasTone)) &&
    (!Object.hasOwn(data, "projectLayoutRole") ||
      ["auto", "lead", "portrait", "pair", "wide"].includes(
        data.projectLayoutRole,
      )) &&
    (!Object.hasOwn(data, "projectOrder") ||
      (isInteger(data.projectOrder) &&
        data.projectOrder >= 0 &&
        data.projectOrder <= 10_000)) &&
    optionalFieldsMatch(
      data,
      ["coverMediaId"],
      (value) => typeof value === "string" &&
        /^[A-Za-z0-9_-]{0,128}$/u.test(value),
    ) &&
    optionalTimestampsAreValid(data);
}

function publicCategoryTypesAreValid(data) {
  return !missingFields(data, REQUIRED_CATEGORY_FIELDS) &&
    typeof data.name === "string" &&
    typeof data.slug === "string" &&
    typeof data.visibleInDropdown === "boolean" &&
    (!Object.hasOwn(data, "sortOrder") || isInteger(data.sortOrder)) &&
    optionalTimestampsAreValid(data);
}

function publicHomepageTypesAreValid(data, kind) {
  const requiredFields = kind === "homepageHighlight"
    ? REQUIRED_HIGHLIGHT_FIELDS
    : REQUIRED_FEATURE_FIELDS;
  return !missingFields(data, requiredFields) &&
    typeof data.active === "boolean" &&
    (
      !Object.hasOwn(data, "mediaId") ||
      (
        typeof data.mediaId === "string" &&
        /^[A-Za-z0-9_-]{1,128}$/u.test(data.mediaId)
      )
    ) &&
    (
      kind !== "homepageHighlight" ||
      isInteger(data.order)
    ) &&
    optionalFieldsMatch(
      data,
      ["title", "displayName", "alt", "caption"],
      (value) => typeof value === "string",
    ) &&
    optionalFieldsMatch(data, ["width", "height"], isInteger) &&
    optionalFocalPointIsValid(data) &&
    optionalTimestampsAreValid(data);
}

function publicSiteTypesAreValid(data) {
  const stringFields = [...PUBLIC_SITE_FIELDS].filter(
    (field) => ![
      "schemaVersion",
      "highlightsMode",
      "createdAt",
      "updatedAt",
    ].includes(field),
  );
  return typeof data.siteName === "string" &&
    optionalFieldsMatch(
      data,
      stringFields,
      (value) => typeof value === "string",
    ) &&
    (
      !Object.hasOwn(data, "highlightsMode") ||
      ["masonry", "rotation"].includes(data.highlightsMode)
    ) &&
    optionalTimestampsAreValid(data);
}

function timestampMillis(value) {
  if (value && typeof value.toMillis === "function") return value.toMillis();
  if (value instanceof Date) return value.getTime();
  return null;
}

function classifyObjectPath(path) {
  if (path.startsWith("homepageCycle/")) return "homepageHighlights";
  if (path.startsWith("homepageFeature/")) return "homepageFeature";
  if (path.startsWith("album-zips/")) return "zipCache";
  if (path.startsWith("upload-staging/")) return "uploadStaging";
  if (path.startsWith("revocable-media/")) return "revocableMedia";
  if (/^albums\/[^/]+\/covers\//u.test(path)) return "albumCovers";
  if (/\/photos\/[^/]+\/previews\//u.test(path)) return "photoPreviews";
  if (/\/photos\/[^/]+\/derivatives\//u.test(path)) return "photoDerivatives";
  if (/\/photos\/[^/]+\/originals\//u.test(path)) return "photoOriginals";
  return "other";
}

function isSafeLeafPath(storagePath, prefix) {
  if (typeof storagePath !== "string" ||
      storagePath.length > 1024 ||
      !storagePath.startsWith(prefix)) {
    return false;
  }
  const leaf = storagePath.slice(prefix.length);
  return leaf.length > 0 &&
    leaf.length <= 255 &&
    !leaf.includes("/") &&
    !leaf.includes("\\") &&
    !leaf.includes("..") &&
    ![...leaf].some((character) => {
      const codePoint = character.codePointAt(0);
      return codePoint <= 31 || codePoint === 127;
    });
}

function isExactPhotoPath(albumId, photoId, storagePath, folder) {
  return isSafeLeafPath(
    storagePath,
    `albums/${albumId}/photos/${photoId}/${folder}/`,
  );
}

function isExactCoverPath(albumId, storagePath) {
  return isSafeLeafPath(storagePath, `albums/${albumId}/covers/`);
}

async function configuredDefaultProject() {
  try {
    const content = await readFile(new URL("../.firebaserc", import.meta.url), "utf8");
    const parsed = JSON.parse(content);
    return typeof parsed?.projects?.default === "string"
      ? parsed.projects.default
      : "";
  } catch {
    return "";
  }
}

function validateOptions(options, defaultProject) {
  if (options.sawDryRun && options.sawApply) {
    fail("MIGRATION_MODE_CONFLICT");
  }
  if (!/^[a-z][a-z0-9-]{4,39}$/u.test(options.projectId)) {
    fail("PROJECT_GUARD_REQUIRED");
  }
  if (options.skipStorage && options.bucket) {
    fail("STORAGE_OPTIONS_CONFLICT");
  }
  if (!options.skipStorage && !options.bucket) {
    fail("BUCKET_OR_SKIP_STORAGE_REQUIRED");
  }
  if (options.bucket &&
      ![
        `${options.projectId}.appspot.com`,
        `${options.projectId}.firebasestorage.app`,
      ].includes(options.bucket)) {
    fail("BUCKET_PROJECT_GUARD_MISMATCH");
  }
  if (options.mode === "apply" &&
      options.confirmedProjectId !== options.projectId) {
    fail("APPLY_PROJECT_CONFIRMATION_MISMATCH");
  }
  if (options.mode === "apply" &&
      defaultProject &&
      options.projectId === defaultProject &&
      !options.allowDefaultProject) {
    fail("DEFAULT_PROJECT_APPLY_REQUIRES_OPT_IN");
  }
  if (options.mode === "apply" && options.skipStorage) {
    fail("APPLY_REQUIRES_STORAGE_RECONCILIATION");
  }
  if (options.mode === "apply" && options.skipAuth) {
    fail("APPLY_REQUIRES_AUTH_RECONCILIATION");
  }

  const environmentProjects = [
    process.env.GCLOUD_PROJECT,
    process.env.GOOGLE_CLOUD_PROJECT,
    process.env.FIREBASE_PROJECT_ID,
  ].filter(Boolean);
  if (environmentProjects.some((value) => value !== options.projectId)) {
    fail("ENVIRONMENT_PROJECT_MISMATCH");
  }

  const emulatorRequirements = [
    ["FIRESTORE_EMULATOR_HOST", true],
    ["FIREBASE_AUTH_EMULATOR_HOST", !options.skipAuth],
    ["FIREBASE_STORAGE_EMULATOR_HOST", !options.skipStorage],
  ].filter(([, required]) => required);
  const emulatorCount = emulatorRequirements.filter(
    ([name]) => Boolean(process.env[name]),
  ).length;
  if (emulatorCount > 0 && emulatorCount !== emulatorRequirements.length) {
    fail("PARTIAL_EMULATOR_CONFIGURATION");
  }
  if (emulatorCount > 0 && options.projectId !== DEFAULT_EMULATOR_PROJECT) {
    fail("EMULATOR_PROJECT_MUST_BE_DEMO_GALLERY_V2");
  }
}

function loadAdmin() {
  const candidates = [
    createRequire(import.meta.url),
    createRequire(new URL("../functions/package.json", import.meta.url)),
  ];
  for (const require of candidates) {
    try {
      return {
        app: require("firebase-admin/app"),
        auth: require("firebase-admin/auth"),
        firestore: require("firebase-admin/firestore"),
        storage: require("firebase-admin/storage"),
      };
    } catch {
      // Try the Functions dependency tree next.
    }
  }
  fail("FIREBASE_ADMIN_DEPENDENCY_UNAVAILABLE");
}

async function forEachDocument(collection, FieldPath, callback) {
  let cursor = null;
  while (true) {
    let query = collection
      .orderBy(FieldPath.documentId())
      .limit(PAGE_SIZE);
    if (cursor) query = query.startAfter(cursor);
    const snapshot = await query.get();
    for (const document of snapshot.docs) {
      await callback(document);
    }
    if (snapshot.size < PAGE_SIZE) break;
    cursor = snapshot.docs[snapshot.docs.length - 1];
  }
}

function increment(record, key, amount = 1) {
  record[key] = (record[key] || 0) + amount;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(usage());
    return;
  }

  const defaultProject = await configuredDefaultProject();
  validateOptions(options, defaultProject);

  const admin = loadAdmin();
  const { applicationDefault, initializeApp } = admin.app;
  const { FieldPath, FieldValue, Timestamp, getFirestore } = admin.firestore;
  const app = initializeApp({
    credential: applicationDefault(),
    projectId: options.projectId,
    ...(options.bucket ? { storageBucket: options.bucket } : {}),
  });
  const db = getFirestore(app);
  const auth = options.skipAuth ? null : admin.auth.getAuth(app);
  const bucket = options.skipStorage
    ? null
    : admin.storage.getStorage(app).bucket(options.bucket);

  const report = {
    ok: false,
    reportSchemaVersion: 1,
    targetSchemaVersion: SCHEMA_VERSION,
    mode: options.mode,
    projectFingerprint: fingerprint(options.projectId),
    environment: process.env.FIRESTORE_EMULATOR_HOST ? "emulator" : "remote",
    generatedAt: new Date().toISOString(),
    firestore: {
      users: {},
      grants: {},
      categories: {},
      albums: {},
      photos: {},
      passcodes: {},
      homepage: {},
      mediaObjects: {},
      auditAndJobs: {},
      rateLimits: {},
    },
    auth: options.skipAuth ? { skipped: true } : {},
    storage: options.skipStorage ? { skipped: true } : {
      objectsByClass: {},
      orphansByClass: {},
      tokenBearingObjectsByClass: {},
    },
    changes: {
      planned: 0,
      plannedByType: {},
      applied: 0,
      failed: 0,
      skipped: 0,
    },
    blockers: {},
    remediation: {
      required: false,
      planDocument: "scripts/MIGRATION_REMEDIATION.md",
      blockerClasses: {},
      verificationCommand:
        "node scripts/migrate-gallery-v2.mjs --project <project-id> --bucket <bucket> --dry-run",
    },
  };

  const actions = [];
  const activeCategoryIds = new Set();
  const activeAlbumIds = new Set();
  const profileIds = new Set();
  const profilesById = new Map();
  const expectedStoragePaths = new Set();
  const categoryRecords = [];
  const mediaById = new Map();
  const invalidRuntimeIds = new Set();

  function planSet(ref, data, type) {
    actions.push({ ref, data, type });
    report.changes.planned += 1;
    increment(report.changes.plannedByType, type);
  }

  function addExpectedPath(value) {
    if (typeof value === "string" && value) expectedStoragePaths.add(value);
  }

  function recordInvalidRuntimeId(scope, value, section) {
    const marker = `${scope}\u0000${String(value)}`;
    if (invalidRuntimeIds.has(marker)) return;
    invalidRuntimeIds.add(marker);
    increment(report.blockers, "invalidRuntimeIds");
    if (section && report.firestore[section]) {
      increment(report.firestore[section], "invalidRuntimeIds");
    }
  }

  function validateRuntimeId(value, scope, section) {
    if (isRuntimeId(value)) return true;
    recordInvalidRuntimeId(scope, value, section);
    return false;
  }

  function ensureMediaObject(mediaId, data) {
    if (!validateRuntimeId(mediaId, "mediaPointer", "mediaObjects")) {
      return false;
    }
    const existing = mediaById.get(mediaId);
    if (!existing) {
      planSet(
        db.collection("mediaObjects").doc(mediaId),
        {
          schemaVersion: SCHEMA_VERSION,
          ...data,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
          deletedAt: null,
        },
        "mediaObjectCreate",
      );
      mediaById.set(mediaId, data);
      return true;
    }
    const identityConflict = Object.entries(data).some(
      ([key, value]) => Object.hasOwn(existing, key) && existing[key] !== value,
    );
    if (identityConflict) {
      increment(report.blockers, "mediaIdentityConflicts");
      return false;
    }
    const missingIdentity = Object.fromEntries(
      Object.entries(data).filter(([key]) => !Object.hasOwn(existing, key)),
    );
    if (Object.keys(missingIdentity).length) {
      planSet(
        db.collection("mediaObjects").doc(mediaId),
        {
          ...missingIdentity,
          schemaVersion: SCHEMA_VERSION,
          updatedAt: FieldValue.serverTimestamp(),
        },
        "mediaObjectIdentity",
      );
      Object.assign(existing, missingIdentity);
    }
    return true;
  }

  function resolveMediaPointer(existingId, prefix, identityParts, data) {
    if (typeof existingId === "string" &&
        existingId &&
        ensureMediaObject(existingId, data)) {
      return existingId;
    }
    if (existingId) increment(report.blockers, "invalidMediaPointers");
    const generatedId = deterministicId(prefix, ...identityParts);
    return ensureMediaObject(generatedId, data) ? generatedId : null;
  }

  await forEachDocument(
    db.collection("mediaObjects"),
    FieldPath,
    async (document) => {
      const data = document.data();
      const validId = validateRuntimeId(
        document.id,
        "mediaObjectDocument",
        "mediaObjects",
      );
      if (validId) mediaById.set(document.id, data);
      increment(report.firestore.mediaObjects, "total");
      const patch = {};
      if (data.schemaVersion !== SCHEMA_VERSION) {
        increment(report.firestore.mediaObjects, "missingSchemaVersion");
        patch.schemaVersion = SCHEMA_VERSION;
      }
      if (data.kind === "photoOriginal" && !data.sha256) {
        increment(report.firestore.mediaObjects, "originalHashesMissing");
        increment(report.blockers, "originalHashesMissing");
      }
      if (!Object.hasOwn(data, "deletedAt")) patch.deletedAt = null;
      if (Object.keys(patch).length) {
        planSet(
          document.ref,
          {
            ...patch,
            updatedAt: FieldValue.serverTimestamp(),
          },
          "mediaObjectSchema",
        );
      }
      addExpectedPath(data.storagePath);
    },
  );

  await forEachDocument(
    db.collection("categories"),
    FieldPath,
    async (document) => {
      const data = document.data();
      const validId = validateRuntimeId(
        document.id,
        "categoryDocument",
        "categories",
      );
      if (validId && !data.deletedAt) activeCategoryIds.add(document.id);
      categoryRecords.push({ document, data, validId });
      increment(report.firestore.categories, "total");
      if (data.visibleInDropdown === true) {
        increment(report.firestore.categories, "visible");
      }
      if (data.schemaVersion !== SCHEMA_VERSION) {
        increment(report.firestore.categories, "missingSchemaVersion");
      }
      if (!isInteger(data.sortOrder)) {
        increment(report.firestore.categories, "missingSortOrder");
      }
      if (hasUnknownKeys(data, PUBLIC_CATEGORY_FIELDS)) {
        increment(report.firestore.categories, "unsafeProjectionShape");
      }
      if (!publicCategoryTypesAreValid(data)) {
        increment(report.firestore.categories, "invalidProjection");
        increment(report.blockers, "categoryProjectionManualReview");
      }
    },
  );

  const categoriesByName = new Map();
  for (const { document, data, validId } of categoryRecords) {
    if (data.deletedAt || !validId) continue;
    const name = normalizeName(data.name);
    if (name) {
      const matches = categoriesByName.get(name) || [];
      matches.push(document.id);
      categoriesByName.set(name, matches);
    }
  }
  for (const matches of categoriesByName.values()) {
    if (matches.length > 1) {
      increment(report.firestore.categories, "duplicateNormalizedNames");
      increment(report.blockers, "ambiguousCategoryNames");
    }
  }

  const orderedCategories = [...categoryRecords].sort((left, right) => {
    const leftOrder = isInteger(left.data.sortOrder)
      ? left.data.sortOrder
      : Number.MAX_SAFE_INTEGER;
    const rightOrder = isInteger(right.data.sortOrder)
      ? right.data.sortOrder
      : Number.MAX_SAFE_INTEGER;
    return leftOrder - rightOrder ||
      normalizeName(left.data.name).localeCompare(normalizeName(right.data.name)) ||
      left.document.id.localeCompare(right.document.id);
  });
  const maximumExistingOrder = orderedCategories.reduce(
    (maximum, item) => isInteger(item.data.sortOrder)
      ? Math.max(maximum, item.data.sortOrder)
      : maximum,
    -10,
  );
  let missingOrderIndex = 0;
  for (const { document, data } of orderedCategories) {
    const patch = {};
    if (data.schemaVersion !== SCHEMA_VERSION) {
      patch.schemaVersion = SCHEMA_VERSION;
    }
    if (!Object.hasOwn(data, "deletedAt")) patch.deletedAt = null;
    if (!isInteger(data.sortOrder)) {
      missingOrderIndex += 1;
      patch.sortOrder = maximumExistingOrder + missingOrderIndex * 10;
    }
    if (Object.keys(patch).length) {
      patch.updatedAt = FieldValue.serverTimestamp();
      planSet(document.ref, patch, "categoryCompatibility");
    }
  }

  await forEachDocument(
    db.collection("albums"),
    FieldPath,
    async (document) => {
      const data = document.data();
      const albumIdIsValid = validateRuntimeId(
        document.id,
        "albumDocument",
        "albums",
      );
      if (albumIdIsValid && !data.deletedAt) {
        activeAlbumIds.add(document.id);
      }
      increment(report.firestore.albums, "total");
      if (data.schemaVersion !== SCHEMA_VERSION) {
        increment(report.firestore.albums, "missingSchemaVersion");
      }
      if (hasUnknownKeysExcept(
        data,
        PUBLIC_ALBUM_FIELDS,
        ["coverImagePath"],
      )) {
        increment(report.firestore.albums, "unsafeProjectionShape");
      }
      if (!publicAlbumTypesAreValid(data)) {
        increment(report.firestore.albums, "invalidProjection");
        increment(report.blockers, "albumProjectionManualReview");
      }

      let actualPhotoCount = 0;
      await forEachDocument(
        document.ref.collection("photos"),
        FieldPath,
        async (photoDocument) => {
          const photo = photoDocument.data();
          validateRuntimeId(
            photoDocument.id,
            "photoDocument",
            "photos",
          );
          const photoPatch = {};
          if (!photo.deletedAt) actualPhotoCount += 1;
          increment(report.firestore.photos, "total");
          if (photo.deletedAt) increment(report.firestore.photos, "softDeleted");
          if (photo.schemaVersion !== SCHEMA_VERSION) {
            increment(report.firestore.photos, "missingSchemaVersion");
            photoPatch.schemaVersion = SCHEMA_VERSION;
          }
          if (!Object.hasOwn(photo, "deletedAt")) photoPatch.deletedAt = null;

          const originalPointerIdIsValid =
            !photo.originalMediaId ||
            validateRuntimeId(
              photo.originalMediaId,
              "photoOriginalPointer",
              "photos",
            );
          const pointedOriginal =
            originalPointerIdIsValid &&
            typeof photo.originalMediaId === "string"
            ? mediaById.get(photo.originalMediaId)
            : null;
          const pointedOriginalIsValid =
            pointedOriginal?.kind === "photoOriginal" &&
            pointedOriginal.ownerId === document.id &&
            pointedOriginal.albumId === document.id &&
            pointedOriginal.photoId === photoDocument.id &&
            pointedOriginal.variant === "original" &&
            !pointedOriginal.deletedAt &&
            isExactPhotoPath(
              document.id,
              photoDocument.id,
              pointedOriginal.storagePath,
              "originals",
            );
          const legacyOriginalPath =
            typeof photo.storagePath === "string" ? photo.storagePath : "";
          const legacyOriginalIsValid =
            !legacyOriginalPath ||
            isExactPhotoPath(
              document.id,
              photoDocument.id,
              legacyOriginalPath,
              "originals",
            );
          if (photo.originalMediaId && !pointedOriginalIsValid) {
            increment(report.firestore.photos, "invalidOriginalMediaPointers");
            increment(report.blockers, "invalidMediaPointers");
          }
          if (!legacyOriginalIsValid) {
            increment(report.firestore.photos, "invalidLegacyOriginalPaths");
            increment(report.blockers, "invalidStoragePaths");
          }
          if (!pointedOriginalIsValid) {
            increment(report.firestore.photos, "originalHashesMissing");
            increment(report.blockers, "originalHashesMissing");
          }
          if (pointedOriginalIsValid &&
              legacyOriginalPath &&
              legacyOriginalIsValid &&
              legacyOriginalPath !== pointedOriginal.storagePath) {
            increment(report.firestore.photos, "legacyOriginalPathConflicts");
            increment(report.blockers, "legacyMediaPathConflicts");
          }
          const originalPath = pointedOriginalIsValid
            ? pointedOriginal.storagePath
            : legacyOriginalIsValid
              ? legacyOriginalPath
              : "";
          if (!originalPath) {
            increment(report.firestore.photos, "missingOriginalPath");
            increment(report.blockers, "photoMetadataIncomplete");
          } else {
            const originalMediaData = {
              kind: "photoOriginal",
              ownerId: document.id,
              albumId: document.id,
              photoId: photoDocument.id,
              variant: "original",
              storagePath: originalPath,
            };
            const originalMediaId = resolveMediaPointer(
              photo.originalMediaId,
              "original",
              [document.id, photoDocument.id, originalPath],
              originalMediaData,
            );
            if (originalMediaId && photo.originalMediaId !== originalMediaId) {
              photoPatch.originalMediaId = originalMediaId;
            }
            if (originalMediaId && Object.hasOwn(photo, "storagePath")) {
              photoPatch.storagePath = FieldValue.delete();
            }
          }

          const previewPointerIdIsValid =
            !photo.previewMediaId ||
            validateRuntimeId(
              photo.previewMediaId,
              "photoPreviewPointer",
              "photos",
            );
          const pointedPreview =
            previewPointerIdIsValid &&
            typeof photo.previewMediaId === "string"
            ? mediaById.get(photo.previewMediaId)
            : null;
          const pointedPreviewIsValid =
            pointedPreview?.kind === "photoDerivative" &&
            pointedPreview.ownerId === document.id &&
            pointedPreview.albumId === document.id &&
            pointedPreview.photoId === photoDocument.id &&
            pointedPreview.variant === "preview" &&
            !pointedPreview.deletedAt &&
            isExactPhotoPath(
              document.id,
              photoDocument.id,
              pointedPreview.storagePath,
              "previews",
            );
          const legacyPreviewPath =
            typeof photo.previewPath === "string" ? photo.previewPath : "";
          const legacyPreviewIsValid =
            !legacyPreviewPath ||
            isExactPhotoPath(
              document.id,
              photoDocument.id,
              legacyPreviewPath,
              "previews",
            );
          if (photo.previewMediaId && !pointedPreviewIsValid) {
            increment(report.firestore.photos, "invalidPreviewMediaPointers");
            increment(report.blockers, "invalidMediaPointers");
          }
          if (!legacyPreviewIsValid) {
            increment(report.firestore.photos, "invalidLegacyPreviewPaths");
            increment(report.blockers, "invalidStoragePaths");
          }
          if (pointedPreviewIsValid &&
              legacyPreviewPath &&
              legacyPreviewIsValid &&
              legacyPreviewPath !== pointedPreview.storagePath) {
            increment(report.firestore.photos, "legacyPreviewPathConflicts");
            increment(report.blockers, "legacyMediaPathConflicts");
          }
          const previewPath = pointedPreviewIsValid
            ? pointedPreview.storagePath
            : legacyPreviewIsValid
              ? legacyPreviewPath
              : "";
          if (!previewPath) {
            increment(report.firestore.photos, "missingPreviewPath");
            increment(report.blockers, "photoMetadataIncomplete");
          } else {
            const previewMediaData = {
              kind: "photoDerivative",
              ownerId: document.id,
              albumId: document.id,
              photoId: photoDocument.id,
              variant: "preview",
              format:
                pointedPreviewIsValid &&
                ["jpeg", "webp", "avif", "blur"].includes(
                  pointedPreview.format,
                )
                  ? pointedPreview.format
                  : "jpeg",
              storagePath: previewPath,
            };
            const previewMediaId = resolveMediaPointer(
              photo.previewMediaId,
              "preview",
              [document.id, photoDocument.id, previewPath],
              previewMediaData,
            );
            if (previewMediaId && photo.previewMediaId !== previewMediaId) {
              photoPatch.previewMediaId = previewMediaId;
            }
            if (previewMediaId && Object.hasOwn(photo, "previewPath")) {
              photoPatch.previewPath = FieldValue.delete();
            }
          }

          const derivativeMediaIds =
            photo.derivativeMediaIds &&
            typeof photo.derivativeMediaIds === "object" &&
            !Array.isArray(photo.derivativeMediaIds)
              ? photo.derivativeMediaIds
              : {};
          for (const format of ["jpeg", "webp", "avif", "blur"]) {
            const derivativeId = derivativeMediaIds[format];
            if (!derivativeId) continue;
            const derivativeIdIsValid = validateRuntimeId(
              derivativeId,
              "photoDerivativePointer",
              "photos",
            );
            const derivative =
              derivativeIdIsValid &&
              typeof derivativeId === "string"
              ? mediaById.get(derivativeId)
              : null;
            const derivativeIsValid =
              derivative?.kind === "photoDerivative" &&
              derivative.ownerId === document.id &&
              derivative.albumId === document.id &&
              derivative.photoId === photoDocument.id &&
              derivative.variant === "preview" &&
              derivative.format === format &&
              !derivative.deletedAt &&
              isExactPhotoPath(
                document.id,
                photoDocument.id,
                derivative.storagePath,
                "previews",
              );
            if (!derivativeIsValid) {
              increment(report.firestore.photos, "invalidDerivativePointers");
              increment(report.blockers, "invalidMediaPointers");
            } else {
              addExpectedPath(derivative.storagePath);
            }
          }

          addExpectedPath(
            legacyOriginalIsValid ? legacyOriginalPath : "",
          );
          addExpectedPath(
            legacyPreviewIsValid ? legacyPreviewPath : "",
          );
          addExpectedPath(originalPath);
          addExpectedPath(previewPath);
          if (Object.keys(photoPatch).length) {
            photoPatch.updatedAt = FieldValue.serverTimestamp();
            planSet(photoDocument.ref, photoPatch, "photoCompatibility");
          }
        },
      );

      await forEachDocument(
        document.ref.collection("passcodes"),
        FieldPath,
        async (passcodeDocument) => {
          const passcode = passcodeDocument.data();
          validateRuntimeId(
            passcodeDocument.id,
            "passcodeDocument",
            "passcodes",
          );
          increment(report.firestore.passcodes, "total");
          if (passcode.passcodeHash && passcode.passcodeSalt) {
            increment(report.firestore.passcodes, "legacySha256");
          }
          if (passcode.schemaVersion !== SCHEMA_VERSION) {
            increment(report.firestore.passcodes, "missingSchemaVersion");
            planSet(
              passcodeDocument.ref,
              {
                schemaVersion: SCHEMA_VERSION,
                updatedAt: FieldValue.serverTimestamp(),
              },
              "passcodeSchema",
            );
          }
        },
      );

      const albumPatch = {};
      if (data.schemaVersion !== SCHEMA_VERSION) {
        albumPatch.schemaVersion = SCHEMA_VERSION;
      }
      if (!Object.hasOwn(data, "deletedAt")) albumPatch.deletedAt = null;
      if (data.photoCount !== actualPhotoCount) {
        increment(report.firestore.albums, "photoCountMismatches");
        albumPatch.photoCount = actualPhotoCount;
      }

      const coverPointerIdIsValid =
        !data.coverMediaId ||
        validateRuntimeId(
          data.coverMediaId,
          "albumCoverPointer",
          "albums",
        );
      const pointedCover =
        coverPointerIdIsValid &&
        typeof data.coverMediaId === "string"
        ? mediaById.get(data.coverMediaId)
        : null;
      const pointedCoverIsValid =
        pointedCover?.kind === "albumCover" &&
        pointedCover.ownerId === document.id &&
        pointedCover.albumId === document.id &&
        !pointedCover.deletedAt &&
        isExactCoverPath(document.id, pointedCover.storagePath);
      const legacyCoverPath =
        typeof data.coverImagePath === "string" ? data.coverImagePath : "";
      const legacyCoverIsValid =
        !legacyCoverPath ||
        isExactCoverPath(document.id, legacyCoverPath);
      if (data.coverMediaId && !pointedCoverIsValid) {
        increment(report.firestore.albums, "invalidCoverMediaPointers");
        increment(report.blockers, "invalidMediaPointers");
      }
      if (!legacyCoverIsValid) {
        increment(report.firestore.albums, "invalidLegacyCoverPaths");
        increment(report.blockers, "invalidStoragePaths");
      }
      if (pointedCoverIsValid &&
          legacyCoverPath &&
          legacyCoverIsValid &&
          legacyCoverPath !== pointedCover.storagePath) {
        increment(report.firestore.albums, "legacyCoverPathConflicts");
        increment(report.blockers, "legacyMediaPathConflicts");
      }

      if (pointedCoverIsValid) {
        addExpectedPath(pointedCover.storagePath);
        if (Object.hasOwn(data, "coverImagePath")) {
          albumPatch.coverImagePath = FieldValue.delete();
        }
      } else if (legacyCoverPath && legacyCoverIsValid) {
        increment(report.firestore.albums, "legacyCoverPaths");
        addExpectedPath(legacyCoverPath);
        const mediaId = resolveMediaPointer(
          data.coverMediaId,
          "cover",
          [document.id, legacyCoverPath],
          {
            kind: "albumCover",
            ownerId: document.id,
            albumId: document.id,
            storagePath: legacyCoverPath,
          },
        );
        if (mediaId) {
          albumPatch.coverMediaId = mediaId;
          albumPatch.coverImagePath = FieldValue.delete();
        }
      } else if (!legacyCoverPath &&
          Object.hasOwn(data, "coverImagePath")) {
        albumPatch.coverImagePath = FieldValue.delete();
      }

      const categoryId = typeof data.categoryId === "string"
        ? data.categoryId
        : "";
      if (categoryId) {
        validateRuntimeId(
          categoryId,
          "albumCategoryPointer",
          "albums",
        );
      }
      if (categoryId && !activeCategoryIds.has(categoryId)) {
        increment(report.firestore.albums, "staleCategoryIds");
        increment(report.blockers, "staleAlbumCategoryIds");
      } else if (!categoryId && normalizeName(data.categoryName)) {
        const matches = categoriesByName.get(normalizeName(data.categoryName)) || [];
        if (matches.length === 1) {
          increment(report.firestore.albums, "nameOnlyCategoriesResolvable");
          albumPatch.categoryId = matches[0];
        } else if (matches.length > 1) {
          increment(report.firestore.albums, "nameOnlyCategoriesAmbiguous");
          increment(report.blockers, "ambiguousAlbumCategories");
        } else {
          increment(report.firestore.albums, "nameOnlyCategoriesUnresolved");
          increment(report.blockers, "unresolvedAlbumCategories");
        }
      }

      if (Object.keys(albumPatch).length) {
        albumPatch.updatedAt = FieldValue.serverTimestamp();
        planSet(document.ref, albumPatch, "albumCompatibility");
      }
    },
  );

  async function scanHomepageCollection(
    collectionName,
    kind,
    idPrefix,
    allowedFields,
  ) {
    await forEachDocument(
      db.collection(collectionName),
      FieldPath,
      async (document) => {
        const data = document.data();
        validateRuntimeId(
          document.id,
          `${kind}Document`,
          "homepage",
        );
        increment(report.firestore.homepage, `${collectionName}Total`);
        const patch = {};
        if (data.schemaVersion !== SCHEMA_VERSION) {
          increment(report.firestore.homepage, "missingSchemaVersion");
          patch.schemaVersion = SCHEMA_VERSION;
        }
        if (!Object.hasOwn(data, "deletedAt")) patch.deletedAt = null;
        if (hasUnknownKeysExcept(
          data,
          allowedFields,
          ["storagePath", "filename"],
        )) {
          increment(report.firestore.homepage, "unsafeProjectionShape");
          increment(report.blockers, "homepageProjectionManualReview");
        }
        if (!publicHomepageTypesAreValid(data, kind)) {
          increment(report.firestore.homepage, "invalidProjection");
          increment(report.blockers, "homepageProjectionManualReview");
        }

        const homepagePointerIdIsValid =
          !data.mediaId ||
          validateRuntimeId(
            data.mediaId,
            `${kind}Pointer`,
            "homepage",
          );
        const pointedMedia =
          homepagePointerIdIsValid &&
          typeof data.mediaId === "string"
          ? mediaById.get(data.mediaId)
          : null;
        const expectedPrefix = kind === "homepageFeature"
          ? `homepageFeature/${document.id}/`
          : `homepageCycle/${document.id}/`;
        const pointedMediaIsValid =
          pointedMedia?.kind === kind &&
          pointedMedia.ownerId === document.id &&
          !pointedMedia.deletedAt &&
          isSafeLeafPath(pointedMedia.storagePath, expectedPrefix);
        const legacyStoragePath =
          typeof data.storagePath === "string" ? data.storagePath : "";
        const legacyStoragePathIsValid =
          !legacyStoragePath ||
          isSafeLeafPath(legacyStoragePath, expectedPrefix);

        if (data.mediaId && !pointedMediaIsValid) {
          increment(report.firestore.homepage, "invalidMediaPointers");
          increment(report.blockers, "invalidMediaPointers");
        }
        if (!legacyStoragePathIsValid) {
          increment(report.firestore.homepage, "invalidLegacyStoragePaths");
          increment(report.blockers, "invalidStoragePaths");
        }
        if (pointedMediaIsValid &&
            legacyStoragePath &&
            legacyStoragePathIsValid &&
            legacyStoragePath !== pointedMedia.storagePath) {
          increment(report.firestore.homepage, "legacyMediaPathConflicts");
          increment(report.blockers, "legacyMediaPathConflicts");
        }

        if (pointedMediaIsValid) {
          addExpectedPath(pointedMedia.storagePath);
          if (Object.hasOwn(data, "storagePath")) {
            patch.storagePath = FieldValue.delete();
          }
          if (Object.hasOwn(data, "filename")) {
            patch.filename = FieldValue.delete();
          }
        } else if (legacyStoragePath && legacyStoragePathIsValid) {
          addExpectedPath(legacyStoragePath);
          const mediaId = resolveMediaPointer(
            data.mediaId,
            idPrefix,
            [document.id, legacyStoragePath],
            {
              kind,
              ownerId: document.id,
              storagePath: legacyStoragePath,
            },
          );
          if (mediaId) {
            patch.mediaId = mediaId;
            patch.storagePath = FieldValue.delete();
            if (Object.hasOwn(data, "filename")) {
              patch.filename = FieldValue.delete();
            }
          }
        } else if (!pointedMediaIsValid) {
          increment(report.firestore.homepage, "missingMediaReference");
          increment(report.blockers, "homepageMediaMissing");
        }
        if (Object.keys(patch).length) {
          patch.updatedAt = FieldValue.serverTimestamp();
          planSet(document.ref, patch, "homepageCompatibility");
        }
      },
    );
  }

  await scanHomepageCollection(
    "homepageCycleImages",
    "homepageHighlight",
    "highlight",
    PUBLIC_HIGHLIGHT_FIELDS,
  );
  await scanHomepageCollection(
    "homepageFeatureImages",
    "homepageFeature",
    "feature",
    PUBLIC_FEATURE_FIELDS,
  );

  const homeDocument = await db.collection("siteContent").doc("home").get();
  if (homeDocument.exists) {
    const data = homeDocument.data();
    report.firestore.homepage.siteContentHome = 1;
    const patch = {};
    if (data.schemaVersion !== SCHEMA_VERSION) {
      increment(report.firestore.homepage, "missingSchemaVersion");
      patch.schemaVersion = SCHEMA_VERSION;
    }
    if (!data.highlightsTitle &&
        typeof data.photoLogLabel === "string") {
      patch.highlightsTitle = data.photoLogLabel === "Photo Log"
        ? "Highlights"
        : data.photoLogLabel;
      increment(report.firestore.homepage, "legacyHighlightTitlesMigrated");
    }
    if (!data.highlightsIntro &&
        typeof data.photoLogCaption === "string") {
      patch.highlightsIntro = data.photoLogCaption.includes("rotating")
        ? "A closer look at the moments, movement, and details that shape my work as a photographer."
        : data.photoLogCaption;
      increment(report.firestore.homepage, "legacyHighlightIntrosMigrated");
    }
    if (Object.hasOwn(data, "photoLogLabel") &&
        (
          typeof data.highlightsTitle === "string" ||
          typeof patch.highlightsTitle === "string"
        )) {
      patch.photoLogLabel = FieldValue.delete();
    }
    if (Object.hasOwn(data, "photoLogCaption") &&
        (
          typeof data.highlightsIntro === "string" ||
          typeof patch.highlightsIntro === "string"
        )) {
      patch.photoLogCaption = FieldValue.delete();
    }
    if (!["masonry", "rotation"].includes(data.highlightsMode)) {
      patch.highlightsMode = "masonry";
    }
    if (hasUnknownKeys(data, PUBLIC_SITE_FIELDS)) {
      increment(report.firestore.homepage, "unsafeSiteContentShape");
      increment(report.blockers, "siteContentManualReview");
    }
    if (!publicSiteTypesAreValid(data)) {
      increment(report.firestore.homepage, "invalidSiteContentShape");
      increment(report.blockers, "siteContentManualReview");
    }
    if (Object.keys(patch).length) {
      patch.updatedAt = FieldValue.serverTimestamp();
      planSet(homeDocument.ref, patch, "siteContentCompatibility");
    }
  } else {
    report.firestore.homepage.siteContentHome = 0;
    increment(report.blockers, "siteContentMissing");
  }

  await forEachDocument(
    db.collection("users"),
    FieldPath,
    async (document) => {
      const data = document.data();
      const profileIdIsValid = validateRuntimeId(
        document.id,
        "userProfileDocument",
        "users",
      );
      profileIds.add(document.id);
      increment(report.firestore.users, "total");
      const status = profileStatus(data);
      const profilePatch = {};
      if (!status.typesValid) {
        increment(report.firestore.users, "invalidActiveDisabledTypes");
        increment(report.blockers, "invalidProfileStatus");
      } else {
        if (status.activeMissing) profilePatch.active = status.active;
        if (status.disabledMissing) profilePatch.disabled = status.disabled;
        if (!status.consistent) {
          increment(report.firestore.users, "inconsistentActiveDisabled");
          increment(report.blockers, "invalidProfileStatus");
        }
      }
      const roleIsValid = USER_ROLES.has(data.role);
      if (!roleIsValid) {
        increment(report.firestore.users, "invalidRoles");
        increment(report.blockers, "invalidProfileRoles");
      }
      const userIsActive =
        profileIdIsValid &&
        status.typesValid &&
        status.consistent &&
        status.active &&
        !data.deletedAt &&
        roleIsValid;
      if (!userIsActive) increment(report.firestore.users, "disabledOrDeleted");
      if (data.schemaVersion !== SCHEMA_VERSION) {
        increment(report.firestore.users, "missingSchemaVersion");
        profilePatch.schemaVersion = SCHEMA_VERSION;
      }

      function normalizedProfileIds(field, scope) {
        if (!Object.hasOwn(data, field)) {
          profilePatch[field] = [];
          return [];
        }
        if (!Array.isArray(data[field])) {
          increment(report.firestore.users, "invalidGrantArrays");
          increment(report.blockers, "invalidProfileGrantFields");
          return [];
        }
        const normalized = [];
        const seen = new Set();
        for (const value of data[field]) {
          if (!validateRuntimeId(value, scope, "users")) continue;
          if (seen.has(value)) {
            increment(report.firestore.users, "duplicateLegacyGrantIds");
            continue;
          }
          seen.add(value);
          normalized.push(value);
        }
        if (normalized.length !== data[field].length) {
          profilePatch[field] = normalized;
        }
        return normalized;
      }

      const allowedAlbumIds = normalizedProfileIds(
        "allowedAlbumIds",
        "profileAlbumGrantPointer",
      );
      const allowedCategoryIds = normalizedProfileIds(
        "allowedCategoryIds",
        "profileCategoryGrantPointer",
      );
      const allAccess =
        typeof data.allAccess === "boolean"
          ? data.allAccess
          : data.role === "owner" || data.role === "admin";
      if (typeof data.allAccess !== "boolean") {
        profilePatch.allAccess = allAccess;
      }
      const roleGrantShapeIsValid =
        !roleIsValid ||
        (
          (data.role === "owner" || data.role === "admin")
            ? allAccess &&
              allowedAlbumIds.length === 0 &&
              allowedCategoryIds.length === 0
            : data.role === "limited"
              ? !allAccess && allowedCategoryIds.length === 0
              : true
        );
      if (!roleGrantShapeIsValid) {
        increment(report.firestore.users, "roleGrantShapeMismatches");
        increment(report.blockers, "invalidProfileGrantFields");
      }

      const existingGrantsByKey = new Map();
      const existingGrantRecords = [];
      await forEachDocument(
        document.ref.collection("grants"),
        FieldPath,
        async (grantDocument) => {
          const grant = grantDocument.data();
          validateRuntimeId(
            grantDocument.id,
            "grantDocument",
            "grants",
          );
          increment(report.firestore.grants, "total");
          const typeIsValid = ["album", "category", "global"].includes(
            grant.type,
          );
          const targetId = typeof grant.targetId === "string"
            ? grant.targetId
            : "";
          const targetIsValid =
            grant.type === "global"
              ? !targetId
              : ["album", "category"].includes(grant.type) &&
                validateRuntimeId(
                  targetId,
                  "grantTargetPointer",
                  "grants",
                );
          if (!typeIsValid || !targetIsValid) {
            increment(report.firestore.grants, "invalidShape");
            increment(report.blockers, "invalidGrantShape");
          }
          const key = `${grant.type || ""}\u0000${targetId}`;
          if (existingGrantsByKey.has(key)) {
            increment(report.firestore.grants, "duplicates");
            increment(report.blockers, "duplicateGrants");
          } else {
            existingGrantsByKey.set(key, grantDocument);
          }
          if (typeof grant.active !== "boolean") {
            increment(report.firestore.grants, "invalidActiveFlags");
            increment(report.blockers, "invalidGrantShape");
          }
          if (grant.type === "album" && !activeAlbumIds.has(targetId)) {
            increment(report.firestore.grants, "staleAlbumTargets");
            increment(report.blockers, "staleGrantTargets");
          }
          if (grant.type === "category" && !activeCategoryIds.has(targetId)) {
            increment(report.firestore.grants, "staleCategoryTargets");
            increment(report.blockers, "staleGrantTargets");
          }
          const expiresAt = timestampMillis(grant.expiresAt);
          if (grant.expiresAt && expiresAt === null) {
            increment(report.firestore.grants, "invalidExpiry");
            increment(report.blockers, "invalidGrantShape");
          }
          if (expiresAt !== null && expiresAt <= Date.now()) {
            increment(report.firestore.grants, "expired");
          }
          existingGrantRecords.push({
            document: grantDocument,
            grant,
            key,
            expiresAt,
            shapeIsValid: typeIsValid && targetIsValid,
          });
        },
      );

      const desiredGrants = [];
      if (userIsActive && data.role === "trusted" && allAccess) {
        desiredGrants.push({ type: "global", targetId: "" });
      }
      for (const albumId of userIsActive ? allowedAlbumIds : []) {
        if (activeAlbumIds.has(albumId)) {
          desiredGrants.push({ type: "album", targetId: albumId });
        } else {
          increment(report.firestore.grants, "legacyStaleAlbumTargets");
          increment(report.blockers, "staleLegacyGrantTargets");
        }
      }
      if (userIsActive && data.role === "trusted") {
        for (const categoryId of allowedCategoryIds) {
          if (activeCategoryIds.has(categoryId)) {
            desiredGrants.push({ type: "category", targetId: categoryId });
          } else {
            increment(report.firestore.grants, "legacyStaleCategoryTargets");
            increment(report.blockers, "staleLegacyGrantTargets");
          }
        }
      }

      const desiredGrantKeys = new Set(
        desiredGrants.map(
          (grant) => `${grant.type}\u0000${grant.targetId}`,
        ),
      );
      for (const record of existingGrantRecords) {
        const desired = desiredGrantKeys.has(record.key);
        const grantPatch = {};
        if (record.grant.schemaVersion !== SCHEMA_VERSION) {
          increment(report.firestore.grants, "missingSchemaVersion");
          grantPatch.schemaVersion = SCHEMA_VERSION;
        }
        if (desired && record.shapeIsValid) {
          if (record.grant.active !== true) grantPatch.active = true;
          if (record.grant.expiresAt !== null) grantPatch.expiresAt = null;
        } else if (
          !desired &&
          record.grant.active === true &&
          (record.expiresAt === null || record.expiresAt > Date.now())
        ) {
          increment(report.firestore.grants, "profileMismatches");
          increment(report.blockers, "grantProfileMismatches");
        }
        if (Object.keys(grantPatch).length) {
          grantPatch.updatedAt = FieldValue.serverTimestamp();
          planSet(record.document.ref, grantPatch, "grantCompatibility");
        }
      }

      for (const desired of desiredGrants) {
        const key = `${desired.type}\u0000${desired.targetId}`;
        if (existingGrantsByKey.has(key)) continue;
        if (!profileIdIsValid) continue;
        const grantId = deterministicId(
          "grant",
          document.id,
          desired.type,
          desired.targetId,
        );
        if (!validateRuntimeId(grantId, "generatedGrantId", "grants")) {
          continue;
        }
        planSet(
          document.ref.collection("grants").doc(grantId),
          {
            schemaVersion: SCHEMA_VERSION,
            type: desired.type,
            ...(desired.targetId ? { targetId: desired.targetId } : {}),
            active: true,
            expiresAt: null,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          },
          "grantCreate",
        );
        increment(report.firestore.grants, "legacyGrantsResolvable");
      }

      if (Object.keys(profilePatch).length) {
        profilePatch.updatedAt = FieldValue.serverTimestamp();
        planSet(document.ref, profilePatch, "userCompatibility");
      }
      profilesById.set(document.id, {
        active: status.active,
        disabled: status.disabled,
        role: data.role,
        schemaVersion: SCHEMA_VERSION,
        statusIsValid:
          profileIdIsValid &&
          status.typesValid &&
          status.consistent &&
          roleIsValid,
        desiredGrantKeys,
      });
    },
  );

  async function scanRetentionCollection(
    collection,
    reportKey,
    retentionMillis,
  ) {
    await forEachDocument(collection, FieldPath, async (document) => {
      const data = document.data();
      increment(report.firestore.auditAndJobs, `${reportKey}Total`);
      const patch = {};
      if (data.schemaVersion !== SCHEMA_VERSION) {
        increment(report.firestore.auditAndJobs, `${reportKey}MissingSchemaVersion`);
        patch.schemaVersion = SCHEMA_VERSION;
      }
      if (!data.expireAt) {
        increment(report.firestore.auditAndJobs, `${reportKey}MissingExpiry`);
        const baseMillis = timestampMillis(data.createdAt) ??
          timestampMillis(data.updatedAt);
        if (baseMillis !== null) {
          patch.expireAt = Timestamp.fromMillis(baseMillis + retentionMillis);
        } else {
          increment(report.blockers, "retentionTimestampMissing");
        }
      }
      if (Object.keys(patch).length) {
        planSet(document.ref, patch, `${reportKey}Retention`);
      }
    });
  }

  await scanRetentionCollection(
    db.collection("auditEvents"),
    "auditEvents",
    365 * DAY_MS,
  );
  await scanRetentionCollection(
    db.collection("accessHistory"),
    "accessHistory",
    90 * DAY_MS,
  );
  await scanRetentionCollection(
    db.collection("downloadJobs"),
    "downloadJobs",
    DAY_MS,
  );
  await scanRetentionCollection(
    db.collection("_security")
      .doc("passcodeRateLimits")
      .collection("attempts"),
    "passcodeAttempts",
    DAY_MS,
  );
  await scanRetentionCollection(
    db.collection("_security")
      .doc("accessGrants")
      .collection("tokens"),
    "accessGrantTokens",
    DAY_MS,
  );
  await scanRetentionCollection(
    db.collection("_security")
      .doc("uploadSessions")
      .collection("sessions"),
    "uploadSessions",
    DAY_MS,
  );

  await forEachDocument(
    db.collection("deletionJobs"),
    FieldPath,
    async (document) => {
      increment(report.firestore.auditAndJobs, "deletionJobsTotal");
      const data = document.data();
      if (data.schemaVersion !== SCHEMA_VERSION) {
        planSet(
          document.ref,
          { schemaVersion: SCHEMA_VERSION },
          "deletionJobSchema",
        );
      }
    },
  );

  if (auth) {
    const authIds = new Set();
    let pageToken;
    do {
      const page = await auth.listUsers(1000, pageToken);
      for (const user of page.users) {
        authIds.add(user.uid);
        validateRuntimeId(user.uid, "authUid", "users");
        const profile = profilesById.get(user.uid);
        if (profile?.statusIsValid) {
          const expectedDisabled =
            profile.disabled === true || profile.active !== true;
          if (user.disabled !== expectedDisabled) {
            increment(report.auth, "disabledMismatches");
            increment(report.blockers, "authProfileStatusMismatches");
          }
        }
      }
      pageToken = page.pageToken;
    } while (pageToken);
    report.auth.total = authIds.size;
    report.auth.withoutProfile = [...authIds]
      .filter((uid) => !profileIds.has(uid)).length;
    report.auth.profilesWithoutAuth = [...profileIds]
      .filter((uid) => !authIds.has(uid)).length;
    if (report.auth.withoutProfile) {
      increment(report.blockers, "authUsersWithoutProfiles", report.auth.withoutProfile);
    }
    if (report.auth.profilesWithoutAuth) {
      increment(
        report.blockers,
        "profilesWithoutAuthUsers",
        report.auth.profilesWithoutAuth,
      );
    }
  }

  if (bucket) {
    const foundExpected = new Set();
    let query = { autoPaginate: false, maxResults: 1000 };
    while (query) {
      const [files, nextQuery] = await bucket.getFiles(query);
      for (const file of files) {
        const objectClass = classifyObjectPath(file.name);
        increment(report.storage.objectsByClass, objectClass);
        if (expectedStoragePaths.has(file.name)) {
          foundExpected.add(file.name);
        } else if (!["zipCache", "uploadStaging"].includes(objectClass)) {
          increment(report.storage.orphansByClass, objectClass);
        }

        let objectMetadata = file.metadata;
        if (!objectMetadata && typeof file.getMetadata === "function") {
          try {
            [objectMetadata] = await file.getMetadata();
          } catch {
            // A redacted count is reported below; object names are never logged.
          }
        }
        const metadata = objectMetadata?.metadata;
        if (metadata &&
            typeof metadata.firebaseStorageDownloadTokens === "string" &&
            metadata.firebaseStorageDownloadTokens) {
          increment(report.storage.tokenBearingObjectsByClass, objectClass);
        } else if (!objectMetadata) {
          increment(report.storage, "tokenMetadataUnavailable");
        }
      }
      query = nextQuery || null;
    }
    report.storage.expectedReferences = expectedStoragePaths.size;
    report.storage.missingReferencedObjects =
      expectedStoragePaths.size - foundExpected.size;
    report.storage.orphanObjects = Object.values(
      report.storage.orphansByClass,
    ).reduce((total, value) => total + value, 0);
    report.storage.tokenBearingObjects = Object.values(
      report.storage.tokenBearingObjectsByClass,
    ).reduce((total, value) => total + value, 0);
    if (report.storage.missingReferencedObjects) {
      increment(
        report.blockers,
        "missingReferencedStorageObjects",
        report.storage.missingReferencedObjects,
      );
    }
    if (report.storage.orphanObjects) {
      increment(
        report.blockers,
        "orphanStorageObjects",
        report.storage.orphanObjects,
      );
    }
    if (report.storage.tokenBearingObjects) {
      increment(
        report.blockers,
        "legacyDownloadTokenObjects",
        report.storage.tokenBearingObjects,
      );
    }
    if (report.storage.tokenMetadataUnavailable) {
      increment(
        report.blockers,
        "storageMetadataUnavailable",
        report.storage.tokenMetadataUnavailable,
      );
    }
  }

  const remediationBlockers = [
    "originalHashesMissing",
    "legacyDownloadTokenObjects",
    "storageMetadataUnavailable",
  ];
  for (const blocker of remediationBlockers) {
    if (report.blockers[blocker]) {
      report.remediation.blockerClasses[blocker] =
        report.blockers[blocker];
    }
  }
  report.remediation.required =
    Object.keys(report.remediation.blockerClasses).length > 0;

  report.blockerCount = Object.values(report.blockers)
    .reduce((total, value) => total + value, 0);
  const applyBlocked =
    options.mode === "apply" &&
    report.blockerCount > 0;
  report.applyBlocked = applyBlocked;
  if (applyBlocked) {
    report.changes.skipped = actions.length;
  }

  if (options.mode === "apply" && !applyBlocked && actions.length) {
    const writer = db.bulkWriter();
    writer.onWriteError((error) => error.failedAttempts < 3);
    const results = actions.map((action) =>
      writer.set(action.ref, action.data, { merge: true }),
    );
    await writer.close();
    const settled = await Promise.allSettled(results);
    report.changes.applied = settled.filter(
      (result) => result.status === "fulfilled",
    ).length;
    report.changes.failed = settled.length - report.changes.applied;
    if (report.changes.failed) {
      increment(report.blockers, "migrationWritesFailed", report.changes.failed);
    }
  }

  report.blockerCount = Object.values(report.blockers)
    .reduce((total, value) => total + value, 0);
  report.ok =
    report.blockerCount === 0 &&
    report.changes.failed === 0 &&
    !report.applyBlocked;
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  await app.delete();

  if (report.blockerCount > 0 || report.changes.failed > 0) {
    process.exitCode = 2;
  }
}

main().catch((error) => {
  const code = typeof error?.code === "string"
    ? error.code.replace(/[^a-zA-Z0-9_.-]/gu, "_")
    : "UNEXPECTED_MIGRATION_ERROR";
  fail(code);
});
