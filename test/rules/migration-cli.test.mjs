import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const repositoryRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const scriptPath = resolve(
  repositoryRoot,
  "scripts/migrate-gallery-v2.mjs",
);

function run(argumentsList, environment = {}) {
  const baseEnvironment = { ...process.env };
  for (const name of [
    "FIRESTORE_EMULATOR_HOST",
    "FIREBASE_AUTH_EMULATOR_HOST",
    "FIREBASE_STORAGE_EMULATOR_HOST",
    "GCLOUD_PROJECT",
    "GOOGLE_CLOUD_PROJECT",
    "FIREBASE_PROJECT_ID",
  ]) {
    delete baseEnvironment[name];
  }
  return spawnSync(process.execPath, [scriptPath, ...argumentsList], {
    cwd: repositoryRoot,
    encoding: "utf8",
    env: { ...baseEnvironment, ...environment },
  });
}

function assertGuard(argumentsList, expectedError, environment) {
  const result = run(argumentsList, environment);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.deepEqual(JSON.parse(result.stderr), {
    ok: false,
    error: expectedError,
  });
}

test("migration help does not initialize Firebase", () => {
  const result = run(["--help"]);
  assert.equal(result.status, 0);
  assert.equal(result.stderr, "");
  assert.match(result.stdout, /dry-run is the default|Report only \(default\)/u);
  assert.match(result.stdout, /--confirm-project/u);
  assert.match(result.stdout, /demo-gallery-v2/u);
  assert.match(result.stdout, /Apply always requires complete/u);
  assert.match(result.stdout, /MIGRATION_REMEDIATION\.md/u);
});

test("migration requires an explicit guarded project and storage decision", () => {
  assertGuard(["--skip-storage", "--skip-auth"], "PROJECT_GUARD_REQUIRED");
  assertGuard(
    ["--project", "demo-gallery-v2", "--skip-auth"],
    "BUCKET_OR_SKIP_STORAGE_REQUIRED",
  );
});

test("migration rejects conflicting modes and apply confirmation drift", () => {
  assertGuard(
    [
      "--project",
      "demo-gallery-v2",
      "--skip-storage",
      "--skip-auth",
      "--dry-run",
      "--apply",
      "--confirm-project",
      "demo-gallery-v2",
    ],
    "MIGRATION_MODE_CONFLICT",
  );
  assertGuard(
    [
      "--project",
      "demo-gallery-v2",
      "--skip-storage",
      "--skip-auth",
      "--apply",
      "--confirm-project",
      "another-project",
    ],
    "APPLY_PROJECT_CONFIRMATION_MISMATCH",
  );
});

test("migration refuses incomplete Auth or Storage reconciliation in apply mode", () => {
  assertGuard(
    [
      "--project",
      "demo-gallery-v2",
      "--skip-storage",
      "--skip-auth",
      "--apply",
      "--confirm-project",
      "demo-gallery-v2",
    ],
    "APPLY_REQUIRES_STORAGE_RECONCILIATION",
  );
  assertGuard(
    [
      "--project",
      "demo-gallery-v2",
      "--bucket",
      "demo-gallery-v2.appspot.com",
      "--skip-auth",
      "--apply",
      "--confirm-project",
      "demo-gallery-v2",
    ],
    "APPLY_REQUIRES_AUTH_RECONCILIATION",
  );
});

test("migration rejects bucket/project and environment/project drift", () => {
  assertGuard(
    [
      "--project",
      "demo-gallery-v2",
      "--bucket",
      "another-project.appspot.com",
      "--skip-auth",
    ],
    "BUCKET_PROJECT_GUARD_MISMATCH",
  );
  assertGuard(
    [
      "--project",
      "demo-gallery-v2",
      "--skip-storage",
      "--skip-auth",
    ],
    "ENVIRONMENT_PROJECT_MISMATCH",
    { GCLOUD_PROJECT: "another-project" },
  );
});

test("emulator configuration is all-or-nothing and synthetic-project-only", () => {
  assertGuard(
    [
      "--project",
      "demo-gallery-v2",
      "--bucket",
      "demo-gallery-v2.appspot.com",
    ],
    "PARTIAL_EMULATOR_CONFIGURATION",
    { FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080" },
  );
  assertGuard(
    [
      "--project",
      "real-gallery-project",
      "--bucket",
      "real-gallery-project.appspot.com",
    ],
    "EMULATOR_PROJECT_MUST_BE_DEMO_GALLERY_V2",
    {
      FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080",
      FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099",
      FIREBASE_STORAGE_EMULATOR_HOST: "127.0.0.1:9199",
    },
  );
});
