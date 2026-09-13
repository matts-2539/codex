# Gallery v2

Gallery v2 is a React and Firebase photography portfolio with public and
passcode-protected albums, invitation-only accounts, original-quality
downloads, and a routed administration workspace.

The v2 implementation is the default application. Its original cinematic
renderer remains available with `VITE_PUBLIC_DESIGN=current`, while the
project-led editorial renderer uses `VITE_PUBLIC_DESIGN=editorial`. The
pre-rebuild frontend remains behind `VITE_APP_VARIANT=legacy` for comparison
and rollback work. The repository is not proof of a production deployment: cloud
configuration, migration, staging, and release gates must pass before
promotion.

## Product surfaces

- `/` — either the preserved cinematic v2 portfolio or the editorial
  Projects-first portfolio, plus signature image, selected edit, album
  discovery, search, and category/date filters.
- `/album/:albumId` — compatibility URL for existing shared links.
- `/album/:albumId/:slug` — canonical album URL.
- `/login` — invitation-only account sign-in with validated local return
  routes.
- `/admin` and nested routes — overview, albums and passcodes, photograph
  management, uploads, homepage, website content, categories, users, and
  operations/diagnostics.
- Unknown routes render a branded, accessible recovery page.

Public, passcode, album-assigned, category-assigned, global trusted,
administrator, and owner access are additive. A failed account route does not
remove the passcode option.

## Architecture

- React 19, TypeScript, React Router, and Vite.
- Firebase Authentication, Firestore, Storage, App Check, Hosting, and
  second-generation callable/trigger Functions.
- Runtime-validated v2 contracts in `src/v2/core`.
- Sanitized, paginated public/admin projections through callable Functions.
- Deny-by-default Firestore and Storage rules. Browser clients cannot write
  application data directly.
- Short-lived authorized media URLs. Private photo metadata, original paths,
  passcode hashes, media-object records, audit records, and operational jobs
  remain server-only.
- Versioned media indirection through `mediaObjects`; legacy path fields are
  read only during migration compatibility.

The detailed product, security, data-model, migration, and acceptance
specification remains in `HANDOFF.md`.

## Safe local setup

Requirements:

- Node.js 22
- Java 21 for Firebase emulators

Install reproducibly:

```bash
npm ci
npm --prefix functions ci
```

The fastest fully isolated local start is:

```bash
npm run local:v2
```

Open the printed v2 URL with `/login` (normally
`http://127.0.0.1:5173/login`) and choose **Continue as local owner**. The
command starts fresh Firebase emulators, creates a synthetic owner fixture, and
starts the v2 frontend. It never selects or contacts a remote Firebase project.

To compare both supported frontend variants against the same local backend:

```bash
npm run local:compare
```

- current v2 defaults to `http://127.0.0.1:5173`
- editorial redesign defaults to `http://127.0.0.1:5174`

To open the current v2, editorial redesign, and legacy frontend together:

```bash
npm run local:all
```

The legacy comparison defaults to `http://127.0.0.1:5175` in this mode.

If either port is already occupied, the command selects the next available
port and prints the exact URL. It does not stop the existing process.

All variants use the same rebuilt, server-authorized `/admin` workspace. The
old legacy admin implementation is not used because its direct browser writes
are intentionally denied by the v2 security rules. Use `npm run local:legacy`
when only the comparison frontend is needed. Press Control-C to stop the
frontend and emulators.

Create the local files:

```bash
cp .env.example .env
cp .firebaserc.example .firebaserc
cp functions/.env.example functions/.env
```

The checked-in examples deliberately select `demo-gallery-v2` and enable all
emulators. Keep those defaults for local development. A `demo-*` project ID
cannot fall through to a real Firebase project, and the frontend refuses
emulator mode with a non-demo project.

For a split-terminal workflow, start the Firebase suite in one terminal:

```bash
npm run emulators:local
```

Seed or refresh the local owner in a second terminal:

```bash
npm run seed:local-owner
```

Then start Vite in another:

```bash
npm run dev
```

The admin header identifies whether it is using Firebase emulators. In
development, remote admin mutations are blocked unless
`VITE_ALLOW_REMOTE_ADMIN_WRITES=true` is set for an explicitly reviewed
staging session.

The local owner is a repository-defined synthetic test fixture, not a
production account or backdoor. Its convenience button appears only when the
frontend is connected to the `demo-gallery-v2` emulators; normal Firebase Auth,
profile, role, Function, Firestore, and Storage checks still apply.

Do not point local development at production, copy production fixtures into
emulators, or use real passcodes, emails, filenames, IDs, or URLs in tests.

## Configuration

Browser values are public build-time configuration:

```dotenv
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=...
VITE_FIREBASE_PROJECT_ID=...
VITE_FIREBASE_STORAGE_BUCKET=...
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...
VITE_FIREBASE_FUNCTIONS_REGION=us-central1
VITE_EXPECTED_FIREBASE_PROJECT_ID=...
VITE_USE_FIREBASE_EMULATORS=false
VITE_ALLOW_REMOTE_ADMIN_WRITES=false
VITE_APP_VARIANT=v2
VITE_PUBLIC_DESIGN=current
VITE_FIREBASE_APP_CHECK_SITE_KEY=...
```

`VITE_EXPECTED_FIREBASE_PROJECT_ID` must equal the selected Firebase project.
No `VITE_` value is a secret or backend authority.

Functions configuration:

```dotenv
OWNER_UID=...
FUNCTIONS_REGION=us-central1
ENFORCE_APP_CHECK=true
```

`OWNER_UID` is the pre-seeded Firebase Auth UID of the sole immutable owner.
An email address is never owner authority. Create and verify that Auth user
first, then inspect the guarded profile bootstrap without writing:

```bash
npm run bootstrap:owner -- --project PROJECT_ID --uid OWNER_UID --dry-run
```

An apply additionally requires exact project and UID confirmations (plus
`--allow-default-project` when applicable). Review the script's redacted
report before running it. The browser cannot bootstrap an owner. Every other
account is created and granted access by an authorized operator.

Production requires a registered reCAPTCHA Enterprise App Check provider.
Functions enforce App Check outside the emulator unless explicitly configured
otherwise.

## Validation

Run the complete local gate:

```bash
npm run typecheck
npm run lint
npm test
npm run test:functions
npm run test:functions:emulator
npm run test:scripts
npm run test:rules
npm run build
```

`npm run test:rules` always uses the synthetic `demo-gallery-v2` project and
the local Firestore/Storage emulators. It must never be changed to a real
project ID. `npm run test:functions:emulator` additionally exercises callable
authorization, transactional race handling, owner bootstrap, and migration
apply blockers against the complete local emulator suite.

CI performs the same checks with Node 22 and Java 21, then verifies that
validation did not alter tracked files.

## Security model

- Firestore browser access is limited to an active user's own profile and
  grants. Public content, album discovery, protected metadata, and all admin
  reads use sanitized Functions projections; application collections have no
  direct browser writes.
- Storage allows only exact current active homepage media and intentionally
  public covers through compatibility reads. It denies browser listing,
  uploads, originals, photo derivatives, ZIPs, staging objects, and private or
  old/orphan media.
- Functions load the authoritative profile, album, category, grant, photo,
  and media state. Client roles, paths, flags, IDs, and claimed capabilities
  are not trusted.
- View-preview, view-original, download-original, and manage capabilities are
  separate. Disabled downloads never receive original bytes or an equivalent
  bearer URL.
- Passcodes use versioned native scrypt. Legacy salted SHA-256 records are
  accepted only for migration and are rehashed after a successful check.
  Plain passcodes are never stored or returned.
- Query-string passcodes are captured once and removed from the visible URL
  and history. Access grants remain short-lived and in memory.
- Passcode attempts are bounded and use expiring records. App Check protects
  production callable traffic.
- Individual and archive downloads use short-lived attachment URLs. ZIPs
  preserve original bytes with store-mode archiving, return an explicit
  manifest for unavailable selections, and are quota-bounded by principal and
  source. Immediate artifacts are coordinated by an exact manifest identity;
  larger requests use leased, retryable jobs instead of exceeding a callable
  timeout.
- Administrative mutations use validated payloads, server authorization,
  idempotency keys where needed, audit events, soft deletion, and restore
  windows.
- JPEG, PNG, WebP, HEIC, and HEIF uploads are content-decoded server-side.
  Originals remain unchanged; previews are re-encoded and versioned. HEIC
  processing is pixel-bounded and serialized to stay within the Function
  memory budget.
- Upload finalization, derivative generation, cover replacement, and cleanup
  are generation-aware and retryable. Public cover copies discard Firebase
  download tokens and unrelated source metadata before publication.

Browser security headers are declared in `firebase.json`. The Content Security
Policy is report-only until a staging review confirms every required Firebase
and media origin.

## Migration

The compatibility migration preserves Auth UIDs, Firestore document IDs,
existing `/album/:albumId` links, original bytes, supported legacy paths,
passcodes, and access assignments.

Dry-run is the default:

```bash
node scripts/migrate-gallery-v2.mjs \
  --project PROJECT_ID \
  --bucket BUCKET_NAME \
  --dry-run \
  --fail-on-blockers
```

Applying requires both an explicit mode and an exact project confirmation:

```bash
node scripts/migrate-gallery-v2.mjs \
  --project PROJECT_ID \
  --bucket BUCKET_NAME \
  --apply \
  --confirm-project PROJECT_ID
```

If `PROJECT_ID` is the `.firebaserc` default, apply also requires
`--allow-default-project`. Never apply until the dry-run report has been
reviewed, backed up, reproduced in staging, and paired with a rollback plan.
The tool emits aggregate/redacted results and does not delete objects or
revoke tokens. Apply mode requires complete Auth and Storage inspection and
automatically refuses every reported blocker; `--skip-auth` and
`--skip-storage` are dry-run diagnostics only. See
[`scripts/MIGRATION_REMEDIATION.md`](scripts/MIGRATION_REMEDIATION.md) for the
redacted hash/token remediation process.

## Media and data compatibility

Primary collections:

```text
users/{uid}
users/{uid}/grants/{grantId}
categories/{categoryId}
albums/{albumId}
albums/{albumId}/photos/{photoId}
albums/{albumId}/passcodes/{passcodeId}
homepageFeatureImages/primary
homepageCycleImages/{imageId}
siteContent/home
mediaObjects/{mediaId}
downloadJobs/{jobId}
zipArtifacts/{artifactId}
deletionJobs/{jobId}
auditEvents/{eventId}
accessHistory/{eventId}
_security/accessGrants/tokens/{tokenHash}
_security/passcodeRateLimits/attempts/{attemptKey}
_security/zipRateLimits/attempts/{attemptKey}
_security/idempotency/requests/{requestKey}
_security/categorySlugs/reservations/{slugHash}
_security/uploadSessions/sessions/{sessionId}
```

Primary Storage classes:

```text
homepageFeature/primary/...
homepageCycle/{imageId}/...
albums/{albumId}/covers/...
albums/{albumId}/photos/{photoId}/originals/...
albums/{albumId}/photos/{photoId}/previews/...
upload-staging/{sessionId}/source
revocable-media/...
album-zips/{albumId}/...
```

Paths are never treated as public authorization merely because they match
this layout. Server-side `mediaObjects` ownership/kind checks and exact-path
validation remain required.

## Release procedure

There is intentionally no automatic production deployment in CI.

Before any deployment:

1. Review the exact commit/diff and confirm the Firebase project explicitly.
2. Back up Auth/Firestore/Storage and run the migration dry-run.
3. Pass all local/CI gates and the complete emulator authorization matrix.
4. Verify Email/Password policy, pre-seeded `OWNER_UID`, App Check, TTL
   policies, Storage lifecycle/CORS, runtime service-account signing IAM,
   regional quota, and required indexes in staging.
5. Apply the migration to staging and exercise public, passcode, assignment,
   admin, upload, delete/restore, individual download, immediate ZIP, and
   queued ZIP flows.
6. Deploy rules/indexes and Functions to staging, then build the exact reviewed
   source and deploy Hosting to a preview channel.
7. Review CSP reports, keyboard/mobile behavior, previous-URL revocation, and
   rollback.
8. Promote only after the acceptance criteria in `HANDOFF.md` pass.

Use explicit Firebase `--project` and `--only` targets. Avoid the broad
`npm run deploy` command for a controlled release.

Cloud requirements that source code cannot verify include IAM signing
permission, Auth provider policy, App Check registration, TTL/lifecycle
policies, CORS, quotas, deployed indexes, and existing download-token
inventory. Until those are verified in staging, the rebuild is implemented
locally but not production-ready or deployed.
