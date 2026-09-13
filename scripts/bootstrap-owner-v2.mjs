#!/usr/bin/env node

/**
 * Guarded owner-profile bootstrap for a pre-created Firebase Auth user.
 *
 * This utility is dry-run by default, never creates an Auth user, never
 * changes an email address, and never prints a UID or email address.
 */

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import process from "node:process";

const EMULATOR_PROJECT = "demo-gallery-v2";

function usage() {
  return `Usage:
  node scripts/bootstrap-owner-v2.mjs --project <project-id> --uid <auth-uid> [--dry-run]
  node scripts/bootstrap-owner-v2.mjs --project <project-id> --uid <auth-uid> --apply \\
    --confirm-project <project-id> --confirm-uid <auth-uid> [--allow-default-project]

Options:
  --dry-run                 Inspect only (default).
  --apply                   Create or reconcile the pinned owner profile.
  --project <id>            Required Firebase project guard.
  --uid <uid>               Existing, enabled, verified Auth user UID.
  --confirm-project <id>    Required with --apply; must equal --project.
  --confirm-uid <uid>       Required with --apply; must equal --uid.
  --allow-default-project   Required to apply to the .firebaserc default.
  --help                    Show this help without initializing Firebase.
`;
}

function fail(code, exitCode = 1) {
  process.stderr.write(`${code}\n`);
  process.exit(exitCode);
}

function fingerprint(value) {
  return createHash("sha256").update(value).digest("hex").slice(0, 12);
}

function ownerDeletionJobId(uid) {
  const digest = createHash("sha256")
    .update(`user-purge:${uid}`)
    .digest("hex")
    .slice(0, 48);
  return `user-purge_${digest}`;
}

function parseArgs(argv) {
  const options = {
    mode: "dry-run",
    projectId: "",
    uid: "",
    confirmedProjectId: "",
    confirmedUid: "",
    allowDefaultProject: false,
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
    } else if (argument === "--uid") {
      options.uid = argv[index + 1] || "";
      index += 1;
    } else if (argument === "--confirm-project") {
      options.confirmedProjectId = argv[index + 1] || "";
      index += 1;
    } else if (argument === "--confirm-uid") {
      options.confirmedUid = argv[index + 1] || "";
      index += 1;
    } else if (argument === "--allow-default-project") {
      options.allowDefaultProject = true;
    } else if (argument === "--help" || argument === "-h") {
      options.help = true;
    } else {
      fail("UNKNOWN_ARGUMENT");
    }
  }
  return options;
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
  if (options.sawDryRun && options.sawApply) fail("BOOTSTRAP_MODE_CONFLICT");
  if (!/^[a-z][a-z0-9-]{4,39}$/u.test(options.projectId)) {
    fail("PROJECT_GUARD_REQUIRED");
  }
  if (!/^[A-Za-z0-9_-]{1,128}$/u.test(options.uid)) {
    fail("OWNER_UID_REQUIRED");
  }
  if (
    options.mode === "apply" &&
    options.confirmedProjectId !== options.projectId
  ) {
    fail("APPLY_PROJECT_CONFIRMATION_MISMATCH");
  }
  if (options.mode === "apply" && options.confirmedUid !== options.uid) {
    fail("APPLY_OWNER_CONFIRMATION_MISMATCH");
  }
  if (
    options.mode === "apply" &&
    defaultProject === options.projectId &&
    !options.allowDefaultProject
  ) {
    fail("DEFAULT_PROJECT_APPLY_REQUIRES_OPT_IN");
  }
  const environmentProjects = [
    process.env.GCLOUD_PROJECT,
    process.env.GOOGLE_CLOUD_PROJECT,
    process.env.FIREBASE_PROJECT_ID,
  ].filter(Boolean);
  if (environmentProjects.some((value) => value !== options.projectId)) {
    fail("ENVIRONMENT_PROJECT_MISMATCH");
  }
  if (process.env.OWNER_UID && process.env.OWNER_UID !== options.uid) {
    fail("OWNER_UID_ENVIRONMENT_MISMATCH");
  }

  const authEmulator = Boolean(process.env.FIREBASE_AUTH_EMULATOR_HOST);
  const firestoreEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
  if (authEmulator !== firestoreEmulator) {
    fail("PARTIAL_EMULATOR_CONFIGURATION");
  }
  if ((authEmulator || firestoreEmulator) && options.projectId !== EMULATOR_PROJECT) {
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
      };
    } catch {
      // Try the Functions dependency tree next.
    }
  }
  fail("FIREBASE_ADMIN_DEPENDENCY_UNAVAILABLE");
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
  const emulated = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
  const app = admin.app.initializeApp({
    ...(emulated ? {} : { credential: admin.app.applicationDefault() }),
    projectId: options.projectId,
  });
  const auth = admin.auth.getAuth(app);
  const db = admin.firestore.getFirestore(app);

  let authUser = null;
  try {
    authUser = await auth.getUser(options.uid);
  } catch (error) {
    if (error?.code !== "auth/user-not-found") throw error;
  }
  const ownerQuery = db.collection("users").where("role", "==", "owner").limit(10);
  const deletionJobReference = db.doc(
    `deletionJobs/${ownerDeletionJobId(options.uid)}`,
  );
  const [profile, owners, deletionJob] = await Promise.all([
    db.doc(`users/${options.uid}`).get(),
    ownerQuery.get(),
    deletionJobReference.get(),
  ]);
  const otherOwnerCount = owners.docs.filter(
    (document) => document.id !== options.uid && !document.data().deletedAt,
  ).length;
  const blockers = {
    authUserMissing: authUser ? 0 : 1,
    authUserDisabled: authUser?.disabled ? 1 : 0,
    authEmailUnverified: authUser && !authUser.emailVerified ? 1 : 0,
    conflictingOwnerProfiles: otherOwnerCount,
    ownerProfilePurgeActive:
      profile.exists &&
      (profile.data().deletionState === "purging" ||
        (deletionJob.exists &&
          deletionJob.data().status === "running" &&
          deletionJob.data().claimToken))
        ? 1
        : 0,
  };
  const blockerCount = Object.values(blockers).reduce(
    (total, count) => total + count,
    0,
  );
  const report = {
    ok: blockerCount === 0,
    reportSchemaVersion: 1,
    mode: options.mode,
    environment: emulated ? "emulator" : "remote",
    projectFingerprint: fingerprint(options.projectId),
    ownerUidFingerprint: fingerprint(options.uid),
    ownerUidEnvironmentConfigured: Boolean(process.env.OWNER_UID),
    authUserFound: Boolean(authUser),
    authUserEnabled: Boolean(authUser && !authUser.disabled),
    authEmailVerified: Boolean(authUser?.emailVerified),
    profileFound: profile.exists,
    profileAlreadyPinnedOwner:
      profile.exists && profile.data().role === "owner",
    blockers,
    blockerCount,
    applied: false,
  };

  if (options.mode === "apply") {
    if (blockerCount > 0) {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
      await app.delete();
      process.exit(2);
    }
    await db.runTransaction(async (transaction) => {
      const [currentProfile, currentOwners, currentDeletionJob] =
        await Promise.all([
          transaction.get(profile.ref),
          transaction.get(ownerQuery),
          transaction.get(deletionJobReference),
        ]);
      const conflictingOwner = currentOwners.docs.some(
        (document) =>
          document.id !== options.uid && !document.data().deletedAt,
      );
      if (conflictingOwner) {
        const error = new Error("A different active owner profile exists.");
        error.code = "OWNER_PROFILE_CONFLICT";
        throw error;
      }
      const currentProfileData = currentProfile.exists
        ? currentProfile.data()
        : {};
      const currentJobData = currentDeletionJob.exists
        ? currentDeletionJob.data()
        : null;
      if (
        currentProfileData.deletionState === "purging" ||
        (currentJobData?.status === "running" &&
          currentJobData.claimToken)
      ) {
        const error = new Error(
          "Permanent deletion already owns the owner profile.",
        );
        error.code = "OWNER_PROFILE_PURGE_ACTIVE";
        throw error;
      }
      const timestamp = admin.firestore.Timestamp.now();
      transaction.set(
        profile.ref,
        {
          schemaVersion: 2,
          email: String(authUser.email || "").trim().toLowerCase(),
          displayName:
            String(authUser.displayName || "").trim() || "Gallery owner",
          role: "owner",
          allAccess: true,
          allowedAlbumIds: [],
          allowedCategoryIds: [],
          active: true,
          disabled: false,
          deletedAt: admin.firestore.FieldValue.delete(),
          deletedBy: admin.firestore.FieldValue.delete(),
          recoverableUntil: admin.firestore.FieldValue.delete(),
          deletionState: admin.firestore.FieldValue.delete(),
          restoreOperationToken: admin.firestore.FieldValue.delete(),
          purgeJobId: admin.firestore.FieldValue.delete(),
          purgeClaimToken: admin.firestore.FieldValue.delete(),
          purgeClaimedAt: admin.firestore.FieldValue.delete(),
          updatedAt: timestamp,
          ...(currentProfile.exists ? {} : { createdAt: timestamp }),
        },
        { merge: true },
      );
      if (
        currentDeletionJob.exists &&
        !["completed", "cancelled"].includes(currentJobData.status)
      ) {
        transaction.set(
          deletionJobReference,
          {
            status: "cancelled",
            claimToken: admin.firestore.FieldValue.delete(),
            leaseExpiresAt: admin.firestore.FieldValue.delete(),
            updatedAt: timestamp,
          },
          { merge: true },
        );
      }
    });
    report.applied = true;
  }

  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  await app.delete();
  if (blockerCount > 0) process.exitCode = 2;
}

main().catch((error) => {
  const code =
    typeof error?.code === "string"
      ? error.code.replace(/[^A-Za-z0-9_.-]/gu, "_")
      : "UNEXPECTED_OWNER_BOOTSTRAP_ERROR";
  fail(code);
});
