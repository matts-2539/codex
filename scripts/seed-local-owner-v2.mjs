#!/usr/bin/env node

/**
 * Create the deterministic owner fixture in the local Firebase emulators.
 *
 * This script has no remote mode. It pins every project and endpoint value to
 * the synthetic demo-gallery-v2 environment before loading Firebase Admin.
 */

import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import process from "node:process";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const fixturePath = resolve(repositoryRoot, "local-owner-fixture.json");
const bootstrapPath = resolve(repositoryRoot, "scripts/bootstrap-owner-v2.mjs");
const LOCAL_ENDPOINTS = Object.freeze({
  FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099",
  FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080",
});

function usage() {
  return `Usage:
  node scripts/seed-local-owner-v2.mjs

Creates or refreshes the synthetic owner account only in the local
demo-gallery-v2 Auth and Firestore emulators. There is no remote mode.
`;
}

function fail(code, exitCode = 1) {
  process.stderr.write(`${code}\n`);
  process.exit(exitCode);
}

function validateArguments(argv) {
  if (argv.length === 1 && ["--help", "-h"].includes(argv[0])) {
    process.stdout.write(usage());
    process.exit(0);
  }
  if (argv.length > 0) fail("LOCAL_OWNER_SEED_ACCEPTS_NO_ARGUMENTS");
}

function pinLocalEnvironment(projectId, uid) {
  const expectedValues = {
    GCLOUD_PROJECT: projectId,
    GOOGLE_CLOUD_PROJECT: projectId,
    FIREBASE_PROJECT_ID: projectId,
    OWNER_UID: uid,
    ...LOCAL_ENDPOINTS,
  };
  for (const [name, expected] of Object.entries(expectedValues)) {
    const configured = String(process.env[name] || "").trim();
    if (configured && configured !== expected) {
      fail(`LOCAL_OWNER_${name}_MISMATCH`);
    }
    process.env[name] = expected;
  }
}

function loadAdmin() {
  const requireFromFunctions = createRequire(
    resolve(repositoryRoot, "functions/package.json"),
  );
  try {
    return {
      app: requireFromFunctions("firebase-admin/app"),
      auth: requireFromFunctions("firebase-admin/auth"),
    };
  } catch {
    fail("FIREBASE_ADMIN_DEPENDENCY_UNAVAILABLE");
  }
}

async function readFixture() {
  const fixture = JSON.parse(await readFile(fixturePath, "utf8"));
  if (
    fixture.projectId !== "demo-gallery-v2" ||
    fixture.uid !== "synthetic-owner" ||
    !String(fixture.email || "").endsWith(".test") ||
    String(fixture.password || "").length < 16 ||
    !String(fixture.displayName || "").trim()
  ) {
    fail("INVALID_LOCAL_OWNER_FIXTURE");
  }
  return fixture;
}

async function seedAuthUser(admin, fixture) {
  const app = admin.app.initializeApp(
    { projectId: fixture.projectId },
    "gallery-v2-local-owner-seed",
  );
  const auth = admin.auth.getAuth(app);
  try {
    try {
      await auth.getUser(fixture.uid);
      await auth.updateUser(fixture.uid, {
        email: fixture.email,
        password: fixture.password,
        displayName: fixture.displayName,
        emailVerified: true,
        disabled: false,
      });
    } catch (error) {
      if (error?.code !== "auth/user-not-found") throw error;
      await auth.createUser({
        uid: fixture.uid,
        email: fixture.email,
        password: fixture.password,
        displayName: fixture.displayName,
        emailVerified: true,
        disabled: false,
      });
    }
  } finally {
    await admin.app.deleteApp(app);
  }
}

function bootstrapOwnerProfile(fixture) {
  const result = spawnSync(
    process.execPath,
    [
      bootstrapPath,
      "--project",
      fixture.projectId,
      "--uid",
      fixture.uid,
      "--apply",
      "--confirm-project",
      fixture.projectId,
      "--confirm-uid",
      fixture.uid,
      "--allow-default-project",
    ],
    {
      cwd: repositoryRoot,
      encoding: "utf8",
      env: process.env,
    },
  );
  if (result.status !== 0) {
    if (result.stdout) process.stderr.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    fail("LOCAL_OWNER_PROFILE_BOOTSTRAP_FAILED", result.status || 1);
  }
  return JSON.parse(result.stdout);
}

async function main() {
  validateArguments(process.argv.slice(2));
  const fixture = await readFixture();
  pinLocalEnvironment(fixture.projectId, fixture.uid);
  const admin = loadAdmin();
  await seedAuthUser(admin, fixture);
  const report = bootstrapOwnerProfile(fixture);
  if (!report.ok || !report.applied) fail("LOCAL_OWNER_PROFILE_NOT_APPLIED");
  process.stdout.write(
    "Local owner ready in the demo-gallery-v2 emulators. Use the local owner button on /login.\n",
  );
}

main().catch((error) => {
  const code =
    typeof error?.code === "string"
      ? error.code.replace(/[^A-Za-z0-9_.-]/gu, "_")
      : "UNEXPECTED_LOCAL_OWNER_SEED_ERROR";
  fail(code);
});
