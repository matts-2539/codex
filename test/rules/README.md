# Firebase Rules Test Suite

Dependency-free static policy guards are runnable with:

```bash
node --test test/rules/*.test.mjs
```

Those guards do not replace emulator authorization tests.
The official `firebase-tools` and `@firebase/rules-unit-testing` dependencies
back `firebase.rules.test.ts`. Run the full suite with:

```bash
npm run test:rules
```

The command requires a local Java 21 runtime for the Firestore and Storage
emulators. It never needs production credentials. Never omit the script's
literal `--project demo-gallery-v2`: `firebase.json` enables
`singleProjectMode`, and the tests assert that every initialized client uses
that same synthetic project ID.

## Synthetic fixtures

Seed fixtures with rules disabled. Do not copy production documents, IDs,
paths, emails, tokens, or filenames.

- Users: owner, admin, trusted, limited, ordinary signed-in user, and a user
  with no profile.
- Categories: active visible v2, hidden v2, soft-deleted v2, malformed v2, and
  legacy path-bearing/extra-field variants.
- Albums: public/locked path-free v2, soft-deleted v2, hidden-cover v2, and a
  legacy document containing `coverImagePath`.
- Nested album data: active/deleted photos with exact preview and derivative
  metadata, plus passcode records containing synthetic hash fields.
- Homepage: active/inactive Highlights and feature documents whose `mediaId`
  points to server-only `mediaObjects`.
- Operations: active/completed download and deletion jobs, audit events,
  access history, and `_security` documents.
- Storage: exact current objects plus same-parent orphan/old objects for the
  limited public compatibility classes; Function-delivered photo previews,
  originals, ZIPs, upload staging, and revocable media.

## Firestore matrix

Every row must test `get`, relevant `list` query behavior, and direct mutation
attempts separately.

Anonymous public metadata access is document `get` only. Album/category/home
discovery lists are sanitized and paginated by v2 Functions; direct anonymous
collection queries are denied because Firestore rules cannot redact or prove a
strict key allowlist for arbitrary future query results.

| Resource/action | Anonymous | Own user | Trusted/limited | Admin/owner |
|---|---:|---:|---:|---:|
| Path-free active v2 album metadata | Allow | Allow | Allow | Allow |
| Album containing any unapproved/path field | Deny | Deny | Deny | Deny direct; Function projection |
| Soft-deleted album | Deny | Deny | Deny | Deny direct; Function projection |
| Active visible v2 category | Allow | Allow | Allow | Allow |
| Hidden/deleted/malformed category | Deny | Deny | Deny | Deny direct; Function projection |
| Active path-free v2 Homepage metadata | Allow | Allow | Allow | Allow |
| Inactive Homepage metadata | Deny | Deny | Deny | Deny direct; Function projection |
| `siteContent/home`, strict v2 shape | Allow | Allow | Allow | Allow |
| Other/unsafe `siteContent` document | Deny | Deny | Deny | Deny direct; Function projection |
| Own `users/{uid}` profile and grants | N/A | Allow | Allow | Allow |
| Another user profile/grants | Deny | Deny | Deny | Deny direct; Function projection |
| Nested photo metadata | Deny | Deny | Deny | Deny direct; Function projection |
| Passcode/hash record | Deny | Deny | Deny | **Deny** |
| `mediaObjects` record/path/hash | Deny | Deny | Deny | **Deny** |
| Audit, access history, download/deletion job | Deny | Deny | Deny | Deny direct; Function projection |
| Any `_security` path | Deny | Deny | Deny | **Deny** |
| Any browser create/update/delete above | Deny | Deny | Deny | **Deny** |
| Unknown collection/document | Deny | Deny | Deny | Deny |

Additional assertions:

1. A user-created Auth token that claims an owner email cannot create a
   profile, seed an owner, or gain any admin read.
2. Changing client-side profile data or custom request payloads cannot change
   the role loaded from `users/{request.auth.uid}`.
3. Owner and admin browser clients cannot list or read other users directly,
   or promote, demote, overwrite, or delete any user, including themselves.
4. A disabled or soft-deleted owner/admin profile immediately loses privileged
   Firestore and Storage access.
5. Public collection queries are denied; the corresponding sanitized v2
   Function projection is the only discovery-list interface.
6. Adding one unapproved field to an otherwise valid public document makes the
   anonymous read fail.

## Storage matrix

Test object `get` and `list` independently. All list attempts are denied.

| Object/action | Anonymous public | Assigned account | Admin/owner |
|---|---:|---:|---:|
| Current active Highlight, exact media path | Allow get | Allow get | Allow get |
| Current active feature, exact media path | Allow get | Allow get | Allow get |
| Current public cover, exact media path | Allow get | Allow get | Allow get |
| Current public photo preview/format derivative | Deny direct; signed Function URL | Same | Same |
| Inactive Highlight/feature or hidden cover, exact path | Deny direct; signed Function URL | Same | Same |
| Locked-album preview/derivative, exact path | Deny direct; signed Function URL | Same | Same |
| Same-parent old/orphan file for any row above | Deny | Deny | **Deny** |
| Mismatched media kind/owner/album/photo/variant | Deny | Deny | Deny |
| Original object | Deny | Deny | **Deny** |
| ZIP, upload staging, or revocable-media object | Deny | Deny | **Deny** |
| Any object list | Deny | Deny | Deny |
| Any browser upload/update/delete | Deny | Deny | **Deny** |

The v2 UI receives photo and private/admin media only through authorized,
short-lived Function URLs. This is intentional: Storage Rules can consult at
most two Firestore documents per request, while an exact photo decision needs
album, photo, and media state. Denying the direct browser request is safer than
denormalizing public state and risking stale authorization. The compatible
active homepage and public-cover reads each consult only their public document
and exact current media record.

## Migration and release gate

1. Run the migration CLI in dry-run mode against synthetic emulator data.
2. Verify the report contains counts only and contains none of the fixture IDs,
   user values, object paths, filenames, hashes, salts, or tokens.
3. Run with `--apply --confirm-project demo-gallery-v2`, then rerun dry-run.
   The second report must plan zero compatibility writes for already migrated
   records.
4. Assert photo-count repair, unique category resolution, deterministic grant
   creation, schema versioning, media indirection, original-hash gaps,
   retention timestamps, orphan counts, missing-object counts, and
   token-bearing object counts.
5. Ambiguous categories, stale grants, Auth/profile mismatches, missing
   objects, or token-bearing revocable objects remain blockers and are never
   silently repaired or deleted.
6. Do not deploy these target rules until migrated v2 public projections pass
   the full matrix. Legacy path-bearing album/home documents are intentionally
   denied to anonymous readers.

Firebase token URLs can bypass current rules. Therefore token revocation must
also be verified against a staging bucket: obtain a legacy token URL, perform
the separately reviewed rotation/removal operation, and prove the old URL no
longer returns bytes. Emulator rule success alone does not satisfy that gate.
