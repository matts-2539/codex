import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repositoryRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const scriptPath = resolve(
  repositoryRoot,
  "scripts/migrate-gallery-v2.mjs",
);
const remediationPath = resolve(
  repositoryRoot,
  "scripts/MIGRATION_REMEDIATION.md",
);

test("cutover apply requires complete Auth and Storage preflight", async () => {
  const source = await readFile(scriptPath, "utf8");
  assert.match(source, /APPLY_REQUIRES_STORAGE_RECONCILIATION/u);
  assert.match(source, /APPLY_REQUIRES_AUTH_RECONCILIATION/u);
  assert.ok(
    source.indexOf("validateOptions(options, defaultProject)") <
      source.indexOf("initializeApp({"),
  );
});

test("unavailable Storage metadata and unsafe runtime IDs are blockers", async () => {
  const source = await readFile(scriptPath, "utf8");
  assert.match(
    source,
    /"storageMetadataUnavailable",\s*report\.storage\.tokenMetadataUnavailable/us,
  );
  assert.ok(
    source.includes(
      "const RUNTIME_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/u;",
    ),
  );
  assert.match(
    source,
    /function ensureMediaObject\(mediaId, data\) \{\s*if \(!validateRuntimeId\(mediaId/us,
  );
  assert.match(source, /"invalidRuntimeIds"/u);
});

test("Auth/profile/grant consistency and non-mutating remediation stay explicit", async () => {
  const [source, remediation] = await Promise.all([
    readFile(scriptPath, "utf8"),
    readFile(remediationPath, "utf8"),
  ]);
  for (const blocker of [
    "invalidProfileStatus",
    "invalidProfileRoles",
    "invalidProfileGrantFields",
    "grantProfileMismatches",
    "authProfileStatusMismatches",
  ]) {
    assert.match(source, new RegExp(`"${blocker}"`, "u"));
  }
  assert.match(source, /planDocument: "scripts\/MIGRATION_REMEDIATION\.md"/u);
  assert.match(remediation, /does not[\s\S]*remove durable/u);
  assert.match(remediation, /remove only the `firebaseStorageDownloadTokens`/u);
  assert.match(remediation, /Do not use a blanket metadata-clear command/u);
});
