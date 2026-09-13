#!/usr/bin/env node

/** Seed the local owner fixture and run one or both local frontend variants. */

import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const vitePath = resolve(repositoryRoot, "node_modules/vite/bin/vite.js");
const seedPath = resolve(repositoryRoot, "scripts/seed-local-owner-v2.mjs");
const localOwnerFixture = JSON.parse(
  readFileSync(resolve(repositoryRoot, "local-owner-fixture.json"), "utf8"),
);
const variants = {
  v2: [{ name: "v2", appVariant: "v2", publicDesign: "current", preferredPort: 5173 }],
  editorial: [
    { name: "editorial", appVariant: "v2", publicDesign: "editorial", preferredPort: 5174 },
  ],
  legacy: [
    { name: "legacy", appVariant: "legacy", publicDesign: "current", preferredPort: 5175 },
  ],
  compare: [
    { name: "v2", appVariant: "v2", publicDesign: "current", preferredPort: 5173 },
    { name: "editorial", appVariant: "v2", publicDesign: "editorial", preferredPort: 5174 },
  ],
  all: [
    { name: "v2", appVariant: "v2", publicDesign: "current", preferredPort: 5173 },
    { name: "editorial", appVariant: "v2", publicDesign: "editorial", preferredPort: 5174 },
    { name: "legacy", appVariant: "legacy", publicDesign: "current", preferredPort: 5175 },
  ],
};

function usage() {
  return `Usage:
  node scripts/run-local-gallery.mjs --variant v2
  node scripts/run-local-gallery.mjs --variant editorial
  node scripts/run-local-gallery.mjs --variant legacy
  node scripts/run-local-gallery.mjs --variant compare
  node scripts/run-local-gallery.mjs --variant all

Run this through the matching npm run local:* command so the Firebase
emulators are started first with the required synthetic owner UID.
`;
}

function fail(code, exitCode = 1) {
  process.stderr.write(`${code}\n`);
  process.exit(exitCode);
}

function selectedVariant(argv) {
  if (argv.length === 1 && ["--help", "-h"].includes(argv[0])) {
    process.stdout.write(usage());
    process.exit(0);
  }
  if (argv.length !== 2 || argv[0] !== "--variant" || !variants[argv[1]]) {
    fail("LOCAL_VARIANT_MUST_BE_V2_EDITORIAL_LEGACY_COMPARE_OR_ALL");
  }
  return argv[1];
}

function seedOwner() {
  const result = spawnSync(process.execPath, [seedPath], {
    cwd: repositoryRoot,
    encoding: "utf8",
    env: process.env,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.status !== 0) {
    if (result.stderr) process.stderr.write(result.stderr);
    fail("LOCAL_OWNER_SEED_FAILED", result.status || 1);
  }
}

function frontendEnvironment(item) {
  return {
    ...process.env,
    VITE_FIREBASE_API_KEY: "demo-key",
    VITE_FIREBASE_AUTH_DOMAIN: "demo-gallery-v2.firebaseapp.com",
    VITE_FIREBASE_PROJECT_ID: "demo-gallery-v2",
    VITE_FIREBASE_STORAGE_BUCKET: "demo-gallery-v2.appspot.com",
    VITE_FIREBASE_MESSAGING_SENDER_ID: "000000000000",
    VITE_FIREBASE_APP_ID: "1:000000000000:web:demo",
    VITE_FIREBASE_FUNCTIONS_REGION: "us-central1",
    VITE_EXPECTED_FIREBASE_PROJECT_ID: "demo-gallery-v2",
    VITE_USE_FIREBASE_EMULATORS: "true",
    VITE_ALLOW_REMOTE_ADMIN_WRITES: "false",
    VITE_APP_VARIANT: item.appVariant,
    VITE_PUBLIC_DESIGN: item.publicDesign,
    VITE_LOCAL_OWNER_EMAIL: localOwnerFixture.email,
    VITE_LOCAL_OWNER_PASSWORD: localOwnerFixture.password,
  };
}

function portIsAvailable(port) {
  return new Promise((resolveAvailability) => {
    const server = createServer();
    server.unref();
    server.once("error", () => resolveAvailability(false));
    server.listen({ host: "0.0.0.0", port }, () => {
      server.close(() => resolveAvailability(true));
    });
  });
}

async function selectPorts(selected) {
  const reserved = new Set();
  const selections = [];
  for (const item of variants[selected]) {
    let port = item.preferredPort;
    while (reserved.has(port) || !(await portIsAvailable(port))) port += 1;
    reserved.add(port);
    selections.push({ ...item, port });
  }
  return selections;
}

async function runFrontends(selected) {
  const selectedPorts = await selectPorts(selected);
  const children = selectedPorts.map((item) => {
    const { name, port } = item;
    const label =
      name === "editorial"
        ? "Editorial redesign"
        : name === "v2"
          ? "Current Gallery v2"
          : "Legacy comparison";
    process.stdout.write(
      `${label}: http://127.0.0.1:${port}\n`,
    );
    return spawn(
      process.execPath,
      [vitePath, "--host", "0.0.0.0", "--port", String(port), "--strictPort"],
      {
        cwd: repositoryRoot,
        env: frontendEnvironment(item),
        stdio: "inherit",
      },
    );
  });

  let stopping = false;
  const stop = (signal = "SIGTERM") => {
    if (stopping) return;
    stopping = true;
    for (const child of children) {
      if (!child.killed) child.kill(signal);
    }
  };
  process.on("SIGINT", () => stop("SIGINT"));
  process.on("SIGTERM", () => stop("SIGTERM"));
  for (const child of children) {
    child.on("error", (error) => {
      process.stderr.write(`${error.message}\n`);
      stop();
      process.exitCode = 1;
    });
    child.on("exit", (code, signal) => {
      if (!stopping && (code !== 0 || signal)) {
        stop();
        process.exitCode = code || 1;
      }
      if (children.every((candidate) => candidate.exitCode !== null)) {
        process.exit(process.exitCode || 0);
      }
    });
  }
}

const variant = selectedVariant(process.argv.slice(2));
if (process.env.OWNER_UID !== "synthetic-owner") {
  fail("LOCAL_OWNER_UID_MUST_BE_SYNTHETIC_OWNER");
}
seedOwner();
await runFrontends(variant);
