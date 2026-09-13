# Gallery v2 cutover remediation

`migrate-gallery-v2.mjs` is an inventory and compatibility writer. It does not
download originals, calculate missing SHA-256 values, or remove durable
Firebase Storage download tokens. Those operations can change security-
relevant metadata and must use a separately reviewed staging-first tool.

The migration report is redacted. It contains counts only and points to this
plan when any of these blockers remain:

- `originalHashesMissing`
- `legacyDownloadTokenObjects`
- `storageMetadataUnavailable`

## 1. Reproduce the redacted inventory

Run the complete dry-run; do not use either skip flag for a cutover decision:

```sh
node scripts/migrate-gallery-v2.mjs \
  --project <project-id> \
  --bucket <project-id>.firebasestorage.app \
  --dry-run
```

Save the JSON report in an access-controlled location. Do not add object paths,
download URLs, tokens, user IDs, passcodes, or emails to the report.

## 2. Plan missing original hashes

Build a private manifest of each affected media-object ID, exact Storage path,
and object generation. For each entry:

1. Read the exact generation without transforming it.
2. Calculate SHA-256 over that exact generation (for example,
   `gcloud storage cat "gs://<bucket>/<object>#<generation>" | shasum -a 256`).
3. Re-read object metadata and reject the update if its generation changed.
4. Write only the verified lowercase SHA-256 and verification status to the
   matching media-object record, using a Firestore transaction or equivalent
   precondition.
5. Compare a downloaded original against the recorded hash before staging
   promotion.

The remediation tool must be idempotent, count-only in normal output, and
support dry-run. Never infer an original hash from a preview, derivative,
filename, CRC32C, or mutable metadata.

## 3. Plan durable-token removal

First inspect private metadata for each affected object in staging:

```sh
gcloud storage objects describe "gs://<bucket>/<object>" --format=json
```

The reviewed remediation tool must:

1. capture the current object generation;
2. remove only the `firebaseStorageDownloadTokens` custom-metadata key;
3. preserve every unrelated metadata key and the object bytes;
4. use an object-generation precondition so a concurrent replacement fails;
5. verify that previously captured token URLs no longer succeed;
6. repeat the visibility-transition tests for locked albums, hidden covers,
   inactive homepage media, and disabled originals.

Do not use a blanket metadata-clear command. Do not run token remediation
against production until the same manifest and tool have passed staging review.

## 4. Resolve unavailable metadata

`storageMetadataUnavailable` means the inventory could not prove whether an
object carries a durable token. Fix credentials, IAM, emulator configuration,
or transient API failures and repeat the complete dry-run. Never treat an
unreadable object as token-free.

## 5. Re-run the cutover gate

After the separately reviewed remediation reports zero failures:

```sh
node scripts/migrate-gallery-v2.mjs \
  --project <project-id> \
  --bucket <project-id>.firebasestorage.app \
  --dry-run
```

Proceed to `--apply` only when the complete report has zero blockers. Apply
intentionally refuses `--skip-auth` and `--skip-storage`.
