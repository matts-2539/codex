import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const repositoryRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../..",
);

async function read(relativePath) {
  return readFile(resolve(repositoryRoot, relativePath), "utf8");
}

test("local owner fixture is unmistakably synthetic and demo-only", async () => {
  const fixture = JSON.parse(await read("local-owner-fixture.json"));
  assert.equal(fixture.projectId, "demo-gallery-v2");
  assert.equal(fixture.uid, "synthetic-owner");
  assert.match(fixture.email, /\.test$/u);
  assert.ok(fixture.password.length >= 16);
});

test("local commands pin the demo project and synthetic owner", async () => {
  const packageJson = JSON.parse(await read("package.json"));
  for (const name of ["emulators:local", "local:v2", "local:legacy", "local:all"]) {
    assert.match(packageJson.scripts[name], /scripts\/start-local-gallery\.mjs/u);
  }
  const localStart = await read("scripts/start-local-gallery.mjs");
  assert.match(localStart, /const PROJECT_ID = "demo-gallery-v2"/u);
  assert.match(localStart, /const OWNER_UID = "synthetic-owner"/u);
  assert.match(localStart, /"--project",\n\s+PROJECT_ID/u);
  assert.equal(
    packageJson.scripts["seed:local-owner"],
    "node scripts/seed-local-owner-v2.mjs",
  );
});

test("local frontend startup preserves existing port listeners", async () => {
  const source = await read("scripts/run-local-gallery.mjs");
  assert.match(source, /portIsAvailable/u);
  assert.match(source, /selectPorts/u);
  assert.match(source, /while \(reserved\.has\(port\)/u);
  assert.doesNotMatch(source, /killall|process\.kill/u);
});

test("local owner seeding has no remote mode or credential output", async () => {
  const source = await read("scripts/seed-local-owner-v2.mjs");
  assert.match(source, /There is no remote mode/u);
  assert.match(source, /FIREBASE_AUTH_EMULATOR_HOST/u);
  assert.match(source, /FIRESTORE_EMULATOR_HOST/u);
  assert.doesNotMatch(source, /applicationDefault/u);
  assert.doesNotMatch(source, /fixture\.password\}\n/u);
});

test("both frontend variants use the same protected v2 admin", async () => {
  const app = await read("src/App.tsx");
  const routeUses = app.match(/element=\{<SecureAdminApplication \/>\}/gu) || [];
  assert.equal(routeUses.length, 2);
  assert.doesNotMatch(app, /LegacyAdminDashboard/u);
  assert.match(app, /<ProtectedAdminRoute>[\s\S]*?<AdminV2App \/>/u);
});

test("local owner convenience remains behind emulator configuration", async () => {
  const login = await read("src/pages/LoginPage.tsx");
  assert.match(login, /firebaseRuntime\.emulators/u);
  assert.match(login, /Continue as local owner/u);
  assert.match(login, /localOwnerEmail, localOwnerPassword/u);
  assert.doesNotMatch(login, /local-owner-fixture\.json/u);
  const runner = await read("scripts/run-local-gallery.mjs");
  assert.match(runner, /VITE_LOCAL_OWNER_EMAIL: localOwnerFixture\.email/u);
  assert.match(runner, /VITE_LOCAL_OWNER_PASSWORD: localOwnerFixture\.password/u);
});
