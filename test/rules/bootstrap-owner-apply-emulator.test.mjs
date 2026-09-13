import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const PROJECT_ID = "demo-gallery-v2";
const OWNER_UID = "bootstrap-owner-fixture";
const repositoryRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const scriptPath = resolve(
  repositoryRoot,
  "scripts/bootstrap-owner-v2.mjs",
);
const EMULATORS_AVAILABLE = Boolean(
  process.env.FIRESTORE_EMULATOR_HOST &&
    process.env.FIREBASE_AUTH_EMULATOR_HOST,
);

function deletionJobId(uid) {
  const digest = createHash("sha256")
    .update(`user-purge:${uid}`)
    .digest("hex")
    .slice(0, 48);
  return `user-purge_${digest}`;
}

function unexpectedStderr(stderr) {
  return stderr
    .split("\n")
    .filter(
      (line) =>
        line &&
        !line.includes("MetadataLookupWarning:") &&
        !line.includes("Use `node --trace-warnings"),
    )
    .join("\n");
}

test(
  "owner bootstrap reactivates lifecycle state and cancels pending deletion",
  { skip: !EMULATORS_AVAILABLE, timeout: 60_000 },
  async () => {
    const requireFromFunctions = createRequire(
      resolve(repositoryRoot, "functions/package.json"),
    );
    const { deleteApp, initializeApp } =
      requireFromFunctions("firebase-admin/app");
    const { getAuth } = requireFromFunctions("firebase-admin/auth");
    const { Timestamp, getFirestore } =
      requireFromFunctions("firebase-admin/firestore");
    const app = initializeApp(
      { projectId: PROJECT_ID },
      "gallery-v2-owner-bootstrap-gate",
    );
    const auth = getAuth(app);
    const firestore = getFirestore(app);
    const jobReference = firestore.doc(
      `deletionJobs/${deletionJobId(OWNER_UID)}`,
    );
    try {
      await auth.createUser({
        uid: OWNER_UID,
        email: "owner-fixture@example.test",
        emailVerified: true,
        disabled: false,
        displayName: "Owner fixture",
      });
      await firestore.doc(`users/${OWNER_UID}`).set({
        schemaVersion: 2,
        email: "owner-fixture@example.test",
        displayName: "Owner fixture",
        role: "owner",
        allAccess: true,
        allowedAlbumIds: [],
        allowedCategoryIds: [],
        active: false,
        disabled: true,
        deletedAt: Timestamp.now(),
        deletionState: "disabling",
        purgeJobId: jobReference.id,
        purgeClaimToken: "stale-claim",
      });
      await jobReference.set({
        type: "user-purge",
        userId: OWNER_UID,
        status: "auth-disable-pending",
        claimToken: "stale-claim",
        leaseExpiresAt: Timestamp.fromMillis(Date.now() + 60_000),
      });

      const result = spawnSync(
        process.execPath,
        [
          scriptPath,
          "--project",
          PROJECT_ID,
          "--uid",
          OWNER_UID,
          "--apply",
          "--confirm-project",
          PROJECT_ID,
          "--confirm-uid",
          OWNER_UID,
        ],
        {
          cwd: repositoryRoot,
          encoding: "utf8",
          env: {
            ...process.env,
            GCLOUD_PROJECT: PROJECT_ID,
            OWNER_UID,
          },
        },
      );
      assert.equal(result.status, 0, result.stderr);
      assert.equal(unexpectedStderr(result.stderr), "");
      const report = JSON.parse(result.stdout);
      assert.equal(report.ok, true);
      assert.equal(report.applied, true);

      const [profile, job] = await firestore.getAll(
        firestore.doc(`users/${OWNER_UID}`),
        jobReference,
      );
      assert.equal(profile.data().active, true);
      assert.equal(profile.data().disabled, false);
      for (const field of [
        "deletedAt",
        "deletedBy",
        "recoverableUntil",
        "deletionState",
        "restoreOperationToken",
        "purgeJobId",
        "purgeClaimToken",
        "purgeClaimedAt",
      ]) {
        assert.equal(profile.data()[field], undefined);
      }
      assert.equal(job.data().status, "cancelled");
      assert.equal(job.data().claimToken, undefined);
      assert.equal(job.data().leaseExpiresAt, undefined);
    } finally {
      await auth.deleteUser(OWNER_UID).catch(() => undefined);
      await deleteApp(app);
    }
  },
);
