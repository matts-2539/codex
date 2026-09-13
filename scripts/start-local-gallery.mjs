#!/usr/bin/env node

/**
 * Start the demo-only Firebase stack without macOS lsof volume-scan stalls.
 */

import { spawn, spawnSync } from "node:child_process";
import { delimiter, dirname, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const firebaseCliPath = resolve(
  repositoryRoot,
  "node_modules/firebase-tools/lib/bin/firebase.js",
);
const PROJECT_ID = "demo-gallery-v2";
const OWNER_UID = "synthetic-owner";
const supportedVariants = new Set(["v2", "editorial", "legacy", "compare", "all"]);

function usage() {
  return `Usage:
  node scripts/start-local-gallery.mjs --variant v2
  node scripts/start-local-gallery.mjs --variant editorial
  node scripts/start-local-gallery.mjs --variant legacy
  node scripts/start-local-gallery.mjs --variant compare
  node scripts/start-local-gallery.mjs --variant all
  node scripts/start-local-gallery.mjs --emulators-only

Every mode is pinned to the local demo-gallery-v2 Firebase emulators.
`;
}

function fail(code, detail = "", exitCode = 1) {
  if (detail) process.stderr.write(`${detail}\n`);
  process.stderr.write(`${code}\n`);
  process.exit(exitCode);
}

function parseMode(argv) {
  if (argv.length === 1 && ["--help", "-h"].includes(argv[0])) {
    process.stdout.write(usage());
    process.exit(0);
  }
  if (argv.length === 1 && argv[0] === "--emulators-only") {
    return { emulatorsOnly: true, variant: "" };
  }
  if (
    argv.length === 2 &&
    argv[0] === "--variant" &&
    supportedVariants.has(argv[1])
  ) {
    return { emulatorsOnly: false, variant: argv[1] };
  }
  fail("LOCAL_START_MODE_REQUIRED");
}

function localPath() {
  return String(process.env.PATH || "")
    .split(delimiter)
    .filter((entry) => entry && entry !== "/usr/sbin")
    .join(delimiter);
}

function assertJava21(environment) {
  const java = spawnSync("java", ["-version"], {
    encoding: "utf8",
    env: environment,
  });
  const versionText = `${java.stdout || ""}\n${java.stderr || ""}`;
  if (java.status !== 0 || !/version "21\./u.test(versionText)) {
    fail(
      "LOCAL_JAVA_21_REQUIRED",
      "Java 21 is required for the Firebase emulators. Install it, then rerun this command.",
    );
  }
}

function runFirebase(mode) {
  const environment = {
    ...process.env,
    PATH: localPath(),
    GCLOUD_PROJECT: PROJECT_ID,
    GOOGLE_CLOUD_PROJECT: PROJECT_ID,
    FIREBASE_PROJECT_ID: PROJECT_ID,
    OWNER_UID,
    ENFORCE_APP_CHECK: "false",
  };
  assertJava21(environment);
  const common = [
    "--only",
    "auth,functions,firestore,storage",
    "--project",
    PROJECT_ID,
  ];
  const args = mode.emulatorsOnly
    ? [firebaseCliPath, "emulators:start", ...common]
    : [
        firebaseCliPath,
        "emulators:exec",
        ...common.slice(0, 2),
        `node scripts/run-local-gallery.mjs --variant ${mode.variant}`,
        ...common.slice(2),
      ];
  const child = spawn(process.execPath, args, {
    cwd: repositoryRoot,
    env: environment,
    stdio: "inherit",
  });
  let stopping = false;
  const stop = (signal) => {
    if (stopping) return;
    stopping = true;
    child.kill(signal);
  };
  process.on("SIGINT", () => stop("SIGINT"));
  process.on("SIGTERM", () => stop("SIGTERM"));
  child.on("error", (error) => fail("LOCAL_FIREBASE_START_FAILED", error.message));
  child.on("exit", (code, signal) => {
    if (signal && !stopping) process.stderr.write(`Firebase stopped by ${signal}.\n`);
    process.exit(code || (signal && !stopping ? 1 : 0));
  });
}

runFirebase(parseMode(process.argv.slice(2)));
