import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const PROJECT_ID = "demo-gallery-v2";
const repositoryRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const scriptPath = resolve(
  repositoryRoot,
  "scripts/migrate-gallery-v2.mjs",
);
const EMULATORS_AVAILABLE = Boolean(
  process.env.FIRESTORE_EMULATOR_HOST &&
    process.env.FIREBASE_AUTH_EMULATOR_HOST &&
    process.env.FIREBASE_STORAGE_EMULATOR_HOST &&
    process.env.FIREBASE_EMULATOR_HUB,
);

test(
  "plain apply prevents every write when the complete preflight has blockers",
  { skip: !EMULATORS_AVAILABLE, timeout: 60_000 },
  async () => {
    const requireFromFunctions = createRequire(
      resolve(repositoryRoot, "functions/package.json"),
    );
    const {
      deleteApp,
      initializeApp,
    } = requireFromFunctions("firebase-admin/app");
    const {
      getFirestore,
    } = requireFromFunctions("firebase-admin/firestore");

    const clearResponse = await fetch(
      `http://${process.env.FIRESTORE_EMULATOR_HOST}` +
        `/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`,
      { method: "DELETE" },
    );
    assert.equal(clearResponse.ok, true);

    const app = initializeApp(
      { projectId: PROJECT_ID },
      "gallery-v2-migration-apply-gate",
    );
    const firestore = getFirestore(app);
    try {
      await Promise.all([
        firestore.doc("categories/duplicate-one").set({
          name: "Duplicate migration category",
          slug: "duplicate-one",
          visibleInDropdown: true,
          deletedAt: null,
        }),
        firestore.doc("categories/duplicate-two").set({
          name: "Duplicate migration category",
          slug: "duplicate-two",
          visibleInDropdown: true,
          deletedAt: null,
        }),
      ]);

      const result = spawnSync(
        process.execPath,
        [
          scriptPath,
          "--project",
          PROJECT_ID,
          "--apply",
          "--confirm-project",
          PROJECT_ID,
          "--bucket",
          `${PROJECT_ID}.appspot.com`,
        ],
        {
          cwd: repositoryRoot,
          encoding: "utf8",
          env: {
            ...process.env,
            GCLOUD_PROJECT: PROJECT_ID,
          },
        },
      );
      assert.equal(result.status, 2, result.stderr);
      const unexpectedStderr = result.stderr
        .split("\n")
        .filter(
          (line) =>
            line &&
            !line.includes("MetadataLookupWarning:") &&
            !line.includes("Use `node --trace-warnings"),
        )
        .join("\n");
      assert.equal(unexpectedStderr, "");
      const report = JSON.parse(result.stdout);
      assert.equal(report.mode, "apply");
      assert.equal(report.ok, false);
      assert.equal(report.applyBlocked, true);
      assert.ok(report.blockerCount > 0);
      assert.ok(report.changes.planned > 0);
      assert.equal(report.changes.applied, 0);
      assert.equal(report.changes.failed, 0);
      assert.equal(
        report.changes.skipped,
        report.changes.planned,
      );

      const [first, second] = await firestore.getAll(
        firestore.doc("categories/duplicate-one"),
        firestore.doc("categories/duplicate-two"),
      );
      for (const snapshot of [first, second]) {
        assert.equal(snapshot.exists, true);
        assert.equal(snapshot.data().schemaVersion, undefined);
        assert.equal(snapshot.data().sortOrder, undefined);
      }
    } finally {
      await deleteApp(app);
    }
  },
);
