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

test("all declared browser writes are unconditionally denied", async () => {
  const [firestoreRules, storageRules] = await Promise.all([
    read("firestore.rules"),
    read("storage.rules"),
  ]);
  const writeDeclarations = `${firestoreRules}\n${storageRules}`
    .split("\n")
    .map((line) => line.trim())
    .filter((line) =>
      line.startsWith("allow ") &&
      /\b(write|create|update|delete)\b/u.test(line),
    );
  assert.ok(writeDeclarations.length > 0);
  for (const declaration of writeDeclarations) {
    assert.match(declaration, /if false;$/u);
  }
});

test("owner authority is not configured by an email literal", async () => {
  const firestoreRules = await read("firestore.rules");
  assert.doesNotMatch(firestoreRules, /@[a-z0-9.-]+\.[a-z]{2,}/iu);
  assert.doesNotMatch(firestoreRules, /request\.auth\.token\.email/u);
});

test("browser rules do not derive administrator authority from profiles", async () => {
  const firestoreRules = await read("firestore.rules");
  assert.doesNotMatch(firestoreRules, /function isAdmin/u);
  assert.doesNotMatch(firestoreRules, /function isOwner/u);
  assert.doesNotMatch(firestoreRules, /\.role\s*(?:==|in)/u);
});

test("Storage wildcard matches only deny access", async () => {
  const storageRules = await read("storage.rules");
  const wildcardBlocks = [...storageRules.matchAll(
    /match \/[^\n]*=\*\*\}[^{]*\{([\s\S]*?)\n\s*\}/gu,
  )];
  assert.ok(wildcardBlocks.length >= 4);
  for (const block of wildcardBlocks) {
    assert.doesNotMatch(block[1], /allow get:/u);
    assert.doesNotMatch(block[1], /allow list:/u);
    assert.match(block[1], /if false;/u);
  }
});

test("originals and ZIPs have explicit deny blocks", async () => {
  const storageRules = await read("storage.rules");
  assert.match(
    storageRules,
    /match \/albums\/\{albumId\}\/photos\/\{photoId\}\/originals\/\{fileName\}[\s\S]*?allow read, write: if false;/u,
  );
  assert.match(
    storageRules,
    /match \/album-zips\/\{allPaths=\*\*\}[\s\S]*?allow read, write: if false;/u,
  );
});

test("photo media is server-delivered rather than using a three-document rule", async () => {
  const storageRules = await read("storage.rules");
  assert.match(
    storageRules,
    /match \/albums\/\{albumId\}\/photos\/\{photoId\}\/previews\/\{fileName\}[\s\S]*?allow read, write: if false;/u,
  );
  assert.doesNotMatch(storageRules, /function exactV2Preview/u);
  assert.doesNotMatch(storageRules, /function exactFormatDerivative/u);
});

test("emulators require single-project mode", async () => {
  const firebaseConfig = JSON.parse(await read("firebase.json"));
  assert.equal(firebaseConfig.emulators.singleProjectMode, true);
  for (const service of ["auth", "functions", "firestore", "hosting", "storage"]) {
    assert.equal(typeof firebaseConfig.emulators[service].port, "number");
  }
});

test("Hosting declares credential and browser hardening headers", async () => {
  const firebaseConfig = JSON.parse(await read("firebase.json"));
  const globalHeaders = Object.fromEntries(
    firebaseConfig.hosting.headers
      .find((entry) => entry.source === "**")
      .headers
      .map((header) => [header.key, header.value]),
  );
  assert.equal(globalHeaders["Referrer-Policy"], "no-referrer");
  assert.equal(globalHeaders["X-Content-Type-Options"], "nosniff");
  assert.equal(globalHeaders["X-Frame-Options"], "DENY");
  assert.match(
    globalHeaders["Content-Security-Policy-Report-Only"],
    /object-src 'none'/u,
  );
  const assetHeaders = Object.fromEntries(
    firebaseConfig.hosting.headers
      .find((entry) => entry.source === "/assets/**")
      .headers
      .map((header) => [header.key, header.value]),
  );
  assert.equal(
    assetHeaders["Cache-Control"],
    "public, max-age=31536000, immutable",
  );
});

test("required v2 index groups and TTL policies are declared", async () => {
  const indexes = JSON.parse(await read("firestore.indexes.json"));
  const groups = new Set(indexes.indexes.map((index) => index.collectionGroup));
  for (const group of [
    "albums",
    "categories",
    "photos",
    "grants",
    "auditEvents",
    "downloadJobs",
    "deletionJobs",
    "mediaObjects",
  ]) {
    assert.ok(groups.has(group), `missing index group: ${group}`);
  }
  const ttlGroups = new Set(
    indexes.fieldOverrides
      .filter((override) => override.ttl === true)
      .map((override) => override.collectionGroup),
  );
  for (const group of [
    "attempts",
    "downloadJobs",
    "accessHistory",
    "auditEvents",
    "tokens",
    "sessions",
  ]) {
    assert.ok(ttlGroups.has(group), `missing TTL group: ${group}`);
  }
  for (const override of indexes.fieldOverrides.filter(
    (item) => item.ttl === true,
  )) {
    assert.equal(override.fieldPath, "expireAt");
  }
  const grantTargetOverride = indexes.fieldOverrides.find(
    (override) =>
      override.collectionGroup === "grants" &&
      override.fieldPath === "targetId",
  );
  assert.ok(
    grantTargetOverride.indexes.some(
      (index) =>
        index.queryScope === "COLLECTION_GROUP" &&
        index.order === "ASCENDING",
    ),
  );
});
