# Website Rebuild Handoff

This document describes the current working tree of the Stock Photography portfolio and gallery. The working tree on `feature/photo-portfolio-redesign` contains substantial uncommitted product work; all local branches currently point at the same initial commit. A rebuild must therefore use the working tree, not committed `HEAD`, as the primary implementation reference.

No production identifiers, owner email address, Firebase configuration values, album names, photograph filenames, or managed-user records are reproduced here. Values shown as `<redacted>` or placeholders must be supplied through the documented configuration process.

## Implementation Delta — Gallery v2 (2026-07-22)

The remainder of this document is the original pre-rebuild product and risk
audit. It remains the acceptance and migration baseline, but statements about
the old working tree, branch, missing workflows, package versions, bundle
shape, and implementation status are historical. The current implementation
is on `feature/gallery-v2`; the default application is v2, while the legacy
frontend remains available only through `VITE_APP_VARIANT=legacy` for
comparison and rollback work.

Implemented locally:

- A reversible public-design layer: `VITE_PUBLIC_DESIGN=current` preserves the
  first Gallery v2 redesign and `VITE_PUBLIC_DESIGN=editorial` selects a
  Projects-first editorial presentation. `VITE_APP_VARIANT=legacy` remains a
  separate pre-rebuild comparison. All variants share the same authorized
  admin, callable contracts, access gates, viewer, and media delivery.
- Additive, default-safe curation fields for featured projects, homepage role,
  delivery/editorial album presentation, noir/charcoal/warm-paper canvas,
  project statement/location, photo sequence, display role, caption, credit,
  and focal point. Missing fields resolve to the delivery grid, noir canvas,
  and automatic layout; no existing album is implicitly published as a
  featured project.
- A responsive, image-led public portfolio with editable hero/About typography,
  Highlights, album discovery, canonical and compatibility album routes,
  protected-album passcode/account fallback, accessible gallery/viewer states,
  individual downloads, and partial/complete ZIP feedback.
- A routed administration workspace for overview health, albums and
  passcodes, photograph metadata/download/cover/delete controls, resumable
  uploads, homepage media, site content, categories, users/grants, deletion
  recovery, jobs, diagnostics, and redacted audit activity.
- Callable-only application writes and sanitized public/admin projections.
  Firestore browser reads are limited to an active user's own profile and
  grants; private metadata, media ownership, passcode records, jobs, audit
  records, and security bookkeeping remain server-only.
- Exact-path Storage rules, short-lived authorized media delivery,
  generation-aware upload/derivative/cover cleanup, token-free public cover
  copies, versioned native-scrypt passcodes, bounded attempts, deterministic
  ZIP artifacts, leased/retryable ZIP jobs, principal/source ZIP quotas,
  idempotent mutations, soft deletion, and race-safe category/grant changes.
- A dry-run-first migration tool that preserves Auth UIDs, document IDs,
  compatibility URLs, byte-identical originals, assignments, and supported
  passcodes. Apply mode requires full Auth and Storage inspection and refuses
  all blockers. Redacted token/hash remediation is documented in
  [`scripts/MIGRATION_REMEDIATION.md`](scripts/MIGRATION_REMEDIATION.md).

Local verification completed against synthetic `demo-gallery-v2` data:

- TypeScript, ESLint, frontend tests, Functions tests, migration/script tests,
  Firestore/Storage rules tests, full Auth/Functions/Firestore/Storage emulator
  integration tests, and the production build.
- Desktop and mobile browser checks for the public homepage, discovery,
  protected-album rejection/fallback, administrator sign-in/sign-out guards,
  primary admin workspaces, navigation, keyboard dismissal, skip-link
  targeting, and horizontal overflow.
- Production dependency audit reports no known vulnerabilities in the root
  application. Functions and development tooling retain moderate transitive
  advisories in current upstream Firebase/Google/MCP dependencies; there are
  no known high or critical advisories, and forced downgrades are not an
  acceptable remediation.

This is not a production deployment or a completed production migration. No
production Firebase data was read or changed. Promotion remains blocked on
backups, redacted production inventory/remediation, staging migration and
end-to-end testing with representative media, deployed index verification,
App Check/Auth/IAM/TTL/lifecycle/CORS/quota review, CSP review, rollback
rehearsal, and explicit production approval. The current operational source
of truth is [`README.md`](README.md); the detailed pre-rebuild requirements
below still define what staging acceptance must prove.

## 1. Executive Summary

The product is a React and Firebase photography portfolio for a Southern California photographer. It serves anonymous portfolio visitors, public-gallery visitors, invited passcode holders, owner-created authenticated users, and owner/admin content managers.

Primary public workflows are:

- Browse a dark, image-led homepage with an editable hero, one separately managed signature image, a masonry Highlights collection, album filters, an About section, and a footer.
- Discover both public and locked albums, including a public cover, title, category, month/year, visibility, and photo count.
- Open public albums without an account, view previews and full-size photographs, select photographs, download an individual original, or request a ZIP.
- Open a locked album with a passcode in the page or in `?code=...`, or through an owner-created account assignment.

Primary administrator workflows are:

- Sign in with an owner/admin Firebase Authentication account and enter a protected dashboard.
- Create and edit albums, choose visibility and download settings, upload originals plus generated previews, choose covers, and delete content.
- Create categories and control public filter visibility.
- Create, pause, and revoke multiple salted-hash album passcodes.
- Create Firebase Auth users and assign admin, trusted, or limited roles plus album/category/global access.
- Manage the homepage signature image, Highlights images, and editable homepage text.

Non-negotiable rebuild outcomes are:

- **P0 / INTENDED:** Locked photo metadata and private files must be protected by Firestore rules, Storage rules, and authorized server behavior, not hidden UI alone. Whether locked album-card metadata remains public is a separate explicit product decision.
- **P0 / IMPLEMENTED, NOT VERIFIED:** Anonymous visitors must retain account-free access to public albums and enabled downloads. Public browsing was observed, but individual and ZIP downloads were not executed against production.
- **P0 / PARTIAL:** Passcode access, album assignment, category assignment, global access, and admin access must coexist. The current UI suppresses passcode fallback when account access is expected, so this interaction must be repaired.
- **P0 / IMPLEMENTED, NOT VERIFIED:** Original files must remain full resolution; ZIP creation uses store mode and does not recompress image bytes.
- **P0 / INTENDED:** Existing document IDs and `/album/:albumId` URLs are the migration compatibility boundary because the current application shares document-ID URLs; production link inventories were not available.
- **P1 / PARTIAL:** The public experience must remain cinematic, responsive, accessible, image-first, and editable from the dashboard. The current design direction and responsive layout are established, but accessibility and editability have confirmed gaps.
- **P1 / INTENDED:** The rebuilt administration experience must preserve every working content-management flow and add missing category ordering, better recovery, and meaningful auditability.

### Overall Architecture

```mermaid
flowchart LR
  Browser[React SPA<br/>Firebase Web SDK] --> Auth[Firebase Auth<br/>email and password]
  Browser --> FS[Cloud Firestore<br/>metadata and permissions]
  Browser --> ST[Firebase Storage<br/>previews and originals]
  Browser --> CF[Callable Cloud Functions]
  CF --> AdminSDK[Firebase Admin SDK]
  AdminSDK --> Auth
  AdminSDK --> FS
  AdminSDK --> ST
  CF --> Signed[Short-lived signed URLs<br/>private reads and downloads]
  Signed --> Browser
  Hosting[Firebase Hosting<br/>SPA rewrite] --> Browser
  Rules[Firestore and Storage Rules] -. enforce client access .-> FS
  Rules -. enforce client access .-> ST
```

## 2. Evidence and Confidence Labels

These labels are used throughout:

| Label | Meaning |
|---|---|
| **VERIFIED** | Confirmed through source inspection plus a safe build, type-check, syntax check, or local browser observation. |
| **IMPLEMENTED, NOT VERIFIED** | A complete-looking source path exists, but it was not exercised end to end against the required authenticated/private or write-capable environment. |
| **PARTIAL** | Some of the intended behavior exists, but an important branch, state, or supporting control is missing. |
| **BROKEN** | Reproduced locally or directly contradicted by the current source/configuration. |
| **INTENDED** | Required by product context or existing documentation but absent from the current implementation. |
| **INFERRED** | Best-supported conclusion from multiple source signals; not directly exercised. |
| **UNKNOWN** | The repository and safe local testing do not establish the answer. |

Validation did not use administrator credentials, submit a passcode, trigger a production ZIP, upload/delete content, or inspect private records. Those paths are never labeled **VERIFIED** solely because code exists.

## 3. Technology Stack

| Area | Current technology | Evidence | Status |
|---|---|---|---|
| Frontend | React 19, TypeScript, React Router, Vite | [`package.json`](package.json), [`src/main.tsx`](src/main.tsx), [`src/App.tsx`](src/App.tsx) | **VERIFIED** |
| Locked dependency versions | React/React DOM 19.2.7, React Router DOM 7.17.0, Firebase 11.10.0, Lucide React 0.468.0, JSZip 3.10.1 | [`package-lock.json`](package-lock.json) | **VERIFIED** |
| Build tooling | TypeScript 5.9.3, Vite 6.4.3, `@vitejs/plugin-react` 4.7.0, `@types/react` 19.2.17, and `@types/react-dom` 19.2.3 in the lockfile; manifest ranges are older compatible minimums | [`package.json`](package.json), [`package-lock.json`](package-lock.json) | **VERIFIED** |
| Styling | One global hand-written CSS file; no Tailwind or CSS-in-JS | [`src/styles.css`](src/styles.css) | **VERIFIED** |
| Icons | Lucide React | Components throughout `src/` | **VERIFIED** |
| Authentication | Firebase Auth email/password | [`src/contexts/AuthContext.tsx`](src/contexts/AuthContext.tsx), [`src/pages/LoginPage.tsx`](src/pages/LoginPage.tsx) | **VERIFIED** source; sign-in not exercised |
| Database | Cloud Firestore | [`src/services/galleryService.ts`](src/services/galleryService.ts), [`firestore.rules`](firestore.rules) | **VERIFIED** public reads |
| Object storage | Firebase Storage | [`src/services/storageService.ts`](src/services/storageService.ts), [`storage.rules`](storage.rules) | **VERIFIED** public image reads |
| Server | Cloud Functions for Firebase v2 callable functions, CommonJS, Node.js 22 | [`functions/package.json`](functions/package.json), [`functions/index.js`](functions/index.js) | **VERIFIED** syntax; deployment not verified |
| Server dependencies | Archiver 7.0.1, Firebase Admin 13.10.0, Firebase Functions 6.6.0 in lockfile | [`functions/package-lock.json`](functions/package-lock.json) | **VERIFIED** |
| Hosting | Firebase Hosting serves `public/` and rewrites all paths to `index.html` | [`firebase.json`](firebase.json), [`vite.config.ts`](vite.config.ts) | **VERIFIED** configuration |
| ZIP implementation | Server-side `archiver` with `{ store: true }`; client-side `jszip` is installed but unused | [`functions/index.js`](functions/index.js), [`package.json`](package.json) | **IMPLEMENTED, NOT VERIFIED** |

The verified production-mode build is currently one JavaScript chunk of about 865 kB minified (about 224 kB gzip) with a 4.1 MB source map. Vite emits a chunk-size warning. There is no route-level code splitting.

## 4. Repository Map

| Path | Purpose and authority |
|---|---|
| `src/` | Current React application source and primary frontend authority. |
| `src/App.tsx` | Router, global navigation, hash scrolling, auth provider, and route inventory. |
| `src/pages/` | Top-level Home, Album, Login, and Admin page components. |
| `src/components/` | Shared public UI, album/photo controls, passcode form, confirmation modal, navigation, and state components. |
| `src/components/portfolio/` | Current public redesign layer: hero, animated background, Highlights masonry, About, footer, and blur transitions. |
| `src/admin/` | Dashboard layout and album, upload, category, user, passcode, homepage-image, site-content, and overview managers. |
| `src/contexts/AuthContext.tsx` | Firebase Auth session, user-profile listener, owner bootstrap, and derived owner/admin state. |
| `src/hooks/useHomeContent.ts` | Live `siteContent/home` listener with defaults. It is instantiated independently by Home and Navigation. |
| `src/services/galleryService.ts` | All direct Firestore listeners and writes made by the browser. |
| `src/services/storageService.ts` | Storage upload/delete/read helpers and browser download triggers. |
| `src/services/callables.ts` | Typed-ish wrappers for callable Cloud Functions. |
| `src/utils/` | Client permission mirror, bounded concurrency, formatting, filename handling, and JPEG preview generation. |
| `src/types.ts` | Shared frontend interfaces. These are compile-time casts, not runtime schemas. |
| `src/constants.ts` | Owner/function configuration constants, category presets, editable homepage defaults, role labels, and months. |
| `src/styles.css` | Entire visual system. Lines after the `Portfolio redesign layer` comment override a substantial older style layer. |
| `src/assets/starter-hero.png` | **INFERRED abandoned:** no source import references it. A stale `dist/` build still contains it. |
| `functions/index.js` | All 13 callable functions and server-side authorization, passcode, signed URL, delete, user, cover, and ZIP logic. |
| `firestore.rules` | Browser Firestore authorization. Admin SDK operations bypass these rules and must authorize in functions. |
| `storage.rules` | Browser Storage authorization by path, Firestore album/profile state, and download flags. |
| `firestore.indexes.json` | Three declared indexes. Two correspond to legacy public queries that now sort client-side. |
| `firebase.json` | Hosting, Firestore, Storage, Functions, and emulator configuration. |
| `.firebaserc` | Tracked `default` Firebase project alias. Its value is intentionally not repeated here. No Hosting target mapping exists. |
| `vite.config.ts` | Uses `static/` as `publicDir`, emits to `public/`, deletes that output before builds, and generates source maps. |
| `tsconfig.json`, `tsconfig.app.json`, `tsconfig.node.json` | Composite strict TypeScript project references; app uses ES2022/bundler resolution, React JSX, and `noEmit`. |
| `tsconfig.*.tsbuildinfo` | Tracked generated incremental-build state. Validation can modify it even though application source is unchanged. |
| `index.html` | Static English document shell, viewport, hardcoded description/title, root mount, and `/src/main.tsx` entry. |
| `package.json` / lockfile | Frontend scripts and dependency contracts. |
| `functions/package.json` / lockfile | Functions runtime and dependency contracts. |
| `README.md` | Setup/product notes, but not authoritative where it conflicts with source. Its owner-bootstrap description and example-file steps are stale. |
| `.env` | Ignored local configuration. Only variable names were audited; values were never read or reproduced. It contains the eight consumed `VITE_` names plus a root `OWNER_EMAIL` entry that no frontend source consumes. |
| `functions/.env.example` | Present in the working directory but ignored by `.gitignore`; it is not tracked. |
| `public/` | Ignored current Hosting build output. Recreated by Vite. |
| `dist/` | Ignored stale build output from an older Vite destination; not used by Firebase Hosting. |
| `.firebase/` | Ignored Firebase CLI cache, not source. |

There are no test directories, lint configuration, CI workflows, migration scripts, seed scripts, runtime schema validators, or application-level emulator connection calls.

## 5. Route and Page Inventory

| Route | Purpose / access | Main components | Reads / writes | States | Status |
|---|---|---|---|---|---|
| `/` | Public portfolio and album discovery | `HomePage`, `PortfolioHero`, `HomepageFeature`, `FeaturedHighlights`, `GallerySection`, `AboutContact`, `PortfolioFooter` | Reads `siteContent/home`, active homepage image docs, albums, visible categories, and public-safe Storage objects. No writes. | Hero placeholder, Highlights loader/empty/error, albums loader/empty/error, category fallback warning | **VERIFIED** locally with live public data |
| `/album/:albumId` | Public album or conditional locked-album access | `AlbumPage`, `PasscodeAccess`, `PhotoGrid` | Reads public album metadata. Public branch reads photo docs and previews. Locked branch calls passcode/account functions. Download actions call functions; passcode attempts write rate-limit docs server-side. | Opening/private-account loaders, not found, passcode error, no-photo empty state, ZIP error, viewer fallback; public photo subscription has no loading state and signed URLs have no expiry recovery | Public branch **VERIFIED**; private/download execution **IMPLEMENTED, NOT VERIFIED** |
| `/album/:albumId?code=PASSCODE` | Same route with automatic one-page-load passcode submission | `AlbumPage`, `PasscodeAccess` | Calls `validateAlbumPasscode` unless account access is already inferred | Generic invalid-passcode error; no persistent unlock storage | **IMPLEMENTED, NOT VERIFIED** |
| `/login` | Email/password login for every owner-created account | `LoginPage` | Firebase Auth sign-in; owner login may directly merge `users/{uid}` from `AuthContext` | Account loader, generic credential error, profile error, signed-in non-admin warning | Rendering **VERIFIED**; sign-in **IMPLEMENTED, NOT VERIFIED** |
| `/admin/*` | Protected dashboard; `*` is not used as nested routing | `ProtectedAdminRoute`, `AdminDashboard`, `AdminLayout`, all managers | Broad admin Firestore/Storage reads/writes and callable operations | Route-level account loader; each manager has uneven local loading/error/empty handling | Anonymous redirect **VERIFIED**; authenticated workflows **IMPLEMENTED, NOT VERIFIED**. Every nested path silently opens Overview because tabs are only local state. |
| Any unmatched route | No route element exists | Global `Navigation` only | Navigation still reads site content | No 404 message or recovery link | **BROKEN**, reproduced locally |

Admin tabs are component state, not URLs. `/admin`, `/admin/albums`, and any other `/admin/*` path all load the Overview tab after refresh. There is no separate passcode route, lightbox route, access-denied page, or error boundary.

## 6. Complete Feature Matrix

| Feature | Intended behavior | Current status | User type | Frontend evidence | Backend/Firebase dependency | Validation | Rebuild requirement / risk |
|---|---|---|---|---|---|---|---|
| Sticky portfolio navigation | Home, Highlights, Albums, About, Login/Admin | **VERIFIED** | All | `Navigation` | `siteContent/home` | Desktop/mobile render | Preserve; repair mobile Login accessible name |
| Smooth section navigation | Scroll without route loss | **VERIFIED** | All | `HashScroller`, `Navigation.goTo`, hero CTA | None | Source/browser | Preserve; respect reduced motion |
| Editable site name | Dashboard-controlled brand | **VERIFIED** public read | Admin writes | `useHomeContent`, `SiteContentManager` | `siteContent/home` | Live value observed | Centralize one subscription |
| Editable hero content | Kicker, title, copy, buttons, alt text | **VERIFIED** public read; admin write not exercised | Admin/all | `PortfolioHero`, `SiteContentManager` | `siteContent/home` | Source/browser | Preserve schema compatibility |
| Hero/About title sizes | Separate bounded desktop/mobile rem controls | **PARTIAL** | Admin/all | `normalizeTextSize`, CSS custom properties | `siteContent/home` | Source/browser | CSS `clamp()` minima exceed the form minima, so the smallest saved values do not render as requested; align validation and CSS |
| Signature image | One separately managed opening image | **VERIFIED** active public read; **PARTIAL** admin management | Admin/all | `HomepageFeature`, `HomepageImageManager` | `homepageFeatureImages/primary`, Storage | Browser/source | Inactive media cannot be read even by admins under current Storage rules; preserve public-safe semantics and add admin preview policy |
| Animated background | Subtle local CSS cinematic/aurora animation | **VERIFIED** | All | `CinematicBackground`, CSS | None | Visual inspection | Preserve mood; mobile/reduced-motion budget |
| Highlights collection | Admin-managed public-safe featured photographs | **VERIFIED** active public read; **PARTIAL** admin management | Admin/all | `FeaturedHighlights`, `HomepageImageManager` | `homepageCycleImages`, `homepageCycle/` | Multiple real live cards observed | Inactive objects cannot be previewed by admins; legacy collection name must remain migration-compatible |
| Rotating homepage photos | Automatically rotate featured photos | **INTENDED**, not current | All | Deleted `HomepageCycle` exists only in `HEAD` history | Same legacy collection | Current page is masonry | Decide whether rebuild restores rotation or preserves masonry |
| Highlights masonry | Preserve source aspect ratio in responsive columns | **VERIFIED** | All | `FeaturedHighlights`, `.featured-masonry` | Public Storage URLs | Desktop visual check | Preserve aspect ratio; avoid card compression |
| Highlight viewer | Open a featured image overlay | **VERIFIED** source/render | All | `FeaturedHighlights` | Public Storage | Cards observed, overlay source inspected | Add Escape, focus trap, close semantics, metadata if modeled |
| Highlight metadata | Title/album/category overlays | **INTENDED** but data model lacks fields | All | Generic `Featured work` only | No relationships stored | Source | Extend schema without exposing filenames |
| Album discovery | Show public and locked album cards | **VERIFIED** | Anonymous+ | `GallerySection`, `AlbumCard` | Public album read | Live cards observed | Keep locked metadata discovery as an explicit product decision |
| Album cover | Public-safe copied preview controlled by flag | **PARTIAL** | All/admin | `AlbumCard`, `UploadManager` | `copyPhotoPreviewToCover`, Storage rules | Active public covers observed | Hidden covers are unreadable even to admins; cover selection forcibly sets `showCoverPublicly=true`; old covers and durable tokens undermine later hiding |
| Album search | Case-insensitive title substring | **VERIFIED** | All | `GallerySection` | In-memory albums | Match and empty state tested | Preserve; consider normalized server search only at scale |
| Category chips | Real visible categories plus legacy name fallback | **VERIFIED** against the live public read path | All | `CategoryFilterChips`, `GallerySection` | Category query and album denormalization | Filter reduced cards | Preserve compatibility while preventing hidden-name fallback leaks |
| Category query fallback | Continue albums when categories fail | **PARTIAL** failure branch | All | `GallerySection` warning | Firestore query | Source only | Fallback derives names from every album and can reintroduce hidden categories; name-only albums can also expose a chip despite a hidden matching category |
| Month/year filter | Exact HTML month match | **IMPLEMENTED, NOT VERIFIED** | All | `GallerySection` | In-memory albums | Native month automation inconclusive | Add explicit label and unit tests |
| Album card status | Cover, category, title, date, count, lock/public, CTA | **VERIFIED** | All | `AlbumCard` | Album docs, cover Storage | Browser | Preserve |
| Album slug | Generated/stored slug | **PARTIAL** | Admin | `slugify`, `upsertAlbum` | Album document | Source | It is not used in routes and is not unique |
| Album breadcrumbs | Home / Albums / title | **VERIFIED** | All | `AlbumPage` | None | Browser/source | Preserve |
| Public photo grid | Lazy `<img>` elements in a three-column responsive grid | **VERIFIED** rendering; **PARTIAL** loading | Anonymous+ | `PhotoGrid` | Photo docs and public previews | A large real public album was observed | URL resolution is eager/unbounded and all-or-nothing; tiles intentionally crop to fixed heights rather than preserve source aspect ratio |
| Locked photo grid | Short-lived signed URLs after access | **IMPLEMENTED, NOT VERIFIED** | Passcode/assigned/admin | `AlbumPage`, `PhotoGrid` | `validateAlbumPasscode`, `getAlbumAccountAccess` | Source only | P0 test in emulators |
| Full-size viewer | Fit original inside viewport | **VERIFIED** public layout; **PARTIAL** state/security | Authorized viewers | `PhotoGrid.openViewer`, `.photo-viewer-stage img` | Original read or signed URL | Image fit measured within viewport | Async requests can reopen/replace a closed or newer viewer; add cancellation, zoom, keyboard close, focus management, and URL-expiry recovery |
| Right-click prevention | Block context menu in grid/viewer | **VERIFIED** source | Viewers | `onContextMenu` | None | Source | Treat as UX only, never security |
| Individual download | Direct attachment download of original | **PARTIAL, NOT VERIFIED** | Authorized viewers | `handleDownload`, hidden iframe | `createPhotoDownloadUrl` or signed passcode URL | Not triggered to avoid production side effects | Callable rejection is unhandled in the grid/viewer and iframe transfer failure is unobservable; verify IAM and browser attachment behavior |
| Select photographs | White checkboxes and fixed selected-count CTA | **VERIFIED** | Authorized viewers | `PhotoGrid` | None until submit | Selection and fixed control tested | Preserve; announce count cleanly |
| Selected ZIP | Up to 300 selected photo IDs | **IMPLEMENTED, NOT VERIFIED** | Authorized viewers | `requestAlbumZip` | `createAlbumZip` | Source only | Test authorization and disabled-photo handling |
| Whole-album ZIP | Server-built private cached ZIP | **IMPLEMENTED, NOT VERIFIED** | Public/passcode/account/admin | Album top bar | `createAlbumZip`, `album-zips/` | Source only | Requires signing IAM; add queue for large albums |
| ZIP quality | No image recompression | **VERIFIED** source | Downloaders | None | `archiver(..., { store: true })` | Source | Preserve; ZIP does not harm image quality |
| Album download controls | Album and per-photo flags | **BROKEN as an effective security boundary** | Admin/viewers | Album form, upload photo toggles | Rules and functions disagree | Source contradiction | `signedAlbumPhotos` always returns a full-resolution `fullUrl` to passcode/account users even when downloads are disabled; the bytes can still be saved. Admin UI disables download controls even though backend download functions bypass flags. Model view/download capabilities separately. |
| Passcode prompt | Guest entry before locked photo metadata/URLs; album metadata remains public | **IMPLEMENTED, NOT VERIFIED** | Anonymous | `PasscodeAccess`, `AlbumPage` | Callable validation | Source | P0 emulator/E2E test |
| URL passcode | `?code=` auto-submit per page load | **IMPLEMENTED, NOT VERIFIED** | Anonymous | `AlbumPage` | Callable validation | Source | Keep requirement; consider stripping code after validation |
| Multiple passcodes | Add, pause, delete many per album | **IMPLEMENTED, NOT VERIFIED** | Admin | `PasscodeManager` | Three callable functions | Source | Add validation/error recovery and audit events |
| Account album access | Specific album assignment | **IMPLEMENTED, NOT VERIFIED** | Limited/trusted | `canUserAccessAlbum`, `UserManager` | User arrays, rules/functions | Source | Client treats every non-trusted/non-admin role like limited, while backend only accepts literal `limited`; malformed/future roles can suppress passcode UI before server denial |
| Account category access | Trusted users inherit album access by category ID | **IMPLEMENTED, NOT VERIFIED** | Trusted | Same | User/category/album IDs | Source | P0 migrate stale/deleted category IDs |
| Global account access | Trusted `allAccess` covers current/future albums | **IMPLEMENTED, NOT VERIFIED** | Trusted | Same | User doc | Source | P0 test future album |
| Admin access | Owner/admin content and private access | **IMPLEMENTED, NOT VERIFIED** | Owner/admin | Protected route and all managers | Rules/functions | Anonymous redirect verified | Backend enforcement must remain authoritative |
| Owner immutability | Dashboard cannot demote/delete owner | **IMPLEMENTED, NOT VERIFIED** | Owner/admin | Disabled controls | Functions and Firestore owner rule | Source | Preserve and remove configuration drift |
| Owner-created accounts | No self-registration; temporary password | **IMPLEMENTED, NOT VERIFIED** | Admin | `UserManager` | Auth Admin SDK | Source | Add password reset/first-login policy |
| Dashboard overview | Counts album privacy, categories, highlights, users | **IMPLEMENTED, NOT VERIFIED** | Admin | `DashboardOverview` | Four listeners | Source | Add loading/error states |
| Album CRUD | Create/edit/confirm delete | **PARTIAL, NOT VERIFIED** | Admin | `AlbumManager` | Firestore, `deleteAlbumDeep` | Source | Confirmation exists, but deletion is not atomic or complete; fix large-delete limits/orphans |
| Batch upload | Three files concurrently; original and preview in parallel | **IMPLEMENTED, NOT VERIFIED** | Admin | `UploadManager` | Storage + Firestore | Source | Add type/size limits and resumable recovery |
| Preview generation | Browser JPEG, max 1800, quality 0.84 | **VERIFIED** source | Admin | `createImagePreview` | Canvas/createImageBitmap | Type-check | Plan RAW/HEIC/EXIF behavior |
| Cover selection | Server copies a selected preview | **IMPLEMENTED, NOT VERIFIED** | Admin | Upload manager | Callable copy | Source | Clean previous cover |
| Category CRUD/visibility | Create, edit, hide/show, delete | **PARTIAL, NOT VERIFIED** | Admin | `CategoryManager` | Firestore rules | Source | No uniqueness/order/cascade. Deleting a category does not revoke its ID: stale album IDs and user grants continue authorizing matching locked albums because rules/functions never require a category document to exist. |
| Category presets | One-click six real categories; album form also offers quick names | **PARTIAL** | Admin | Category/Album managers | Firestore | Source | Quick names have no ID and cannot support category permissions |
| Category ordering | Explicit admin reorder and public order | **INTENDED**, absent | Admin/all | No order field/control | No schema support | Search | Add stable `sortOrder` |
| Site-content manager | Edit most homepage text | **PARTIAL** | Admin | `SiteContentManager` | `siteContent/home` | Source | Home/Highlights/Albums/About visible nav labels, hero proof text, gallery explanatory copy, highlight overlay/empty copy, footer Login, and many state strings remain hardcoded; contact values are labels only |
| Confirm destructive actions | Album/photo/category/user/home-image/passcode confirmation | **PARTIAL** | Admin | `ConfirmModal` uses vary by manager | Functions/direct writes | Source | Some non-delete writes have no recovery; modal lacks focus trap/Escape |
| Logs/audit | View relevant activity | **INTENDED**, absent | Admin | No UI/model | No collection | Search | Add append-only server audit records |
| Loading/empty/error states | Clear state per workflow | **PARTIAL** | All | Distributed local state | Firebase callbacks | Browser/source | Normalize; overview and several listeners fail silently |
| Responsive layout | Mobile menu, one-column grids, smaller type | **VERIFIED** | All | CSS 1080/820/520 breakpoints | None | 390x844 visual check | Fix mobile Login name, menu keyboard behavior, and modal focus handling |
| Reduced motion | Suppress CSS animation/transition | **PARTIAL** | All | CSS media query plus JS scrolling | None | Source | CSS durations collapse, but `scrollIntoView({behavior:"smooth"})` and `window.scrollTo({behavior:"smooth"})` do not consult the media query; branch in JavaScript |
| Static page metadata | English language, title, and description | **IMPLEMENTED** | All | `index.html` | Hosting build | Source | Title/description are hardcoded and not managed by `siteContent/home`; add deliberate SEO/content ownership |
| 404 page | Helpful unmatched-route recovery | **BROKEN** | All | No wildcard route | None | Reproduced | Add route |
| Tests/CI | Repeatable validation | **INTENDED**, absent | Developers | None | Emulator suite needed | Repository search | P0/P1 rebuild requirement |

## 7. User Roles and Permission Matrix

`owner` and `admin` are equivalent for most content access. Only owner immutability/bootstrap differs. `trusted` supports all three assignment modes. `limited` supports album IDs only.

| Action | Anonymous | Valid passcode | Album-assigned user | Category-assigned trusted | Global trusted | Admin/owner | Enforcement |
|---|---:|---:|---:|---:|---:|---:|---|
| List album metadata | Yes | Yes | Yes | Yes | Yes | Yes | Firestore albums are globally readable |
| Read public photo metadata | Yes | Yes | Yes | Yes | Yes | Yes | Firestore rules |
| Read locked photo metadata directly | No | No | Yes | Yes | Yes | Yes | Firestore rules; passcode guest receives sanitized function response instead |
| Read public preview | Yes | Yes | Yes | Yes | Yes | Yes | Storage rules |
| Read locked preview | No | Signed bearer URL only | Signed URL plus direct rule access | Same | Same | Yes | UI uses Functions; Storage rules independently permit assigned accounts/admins |
| View a public original | Only when album/photo download flags permit under direct rules | Same | Same through public branch | Same | Same | Yes | Public UI uses `getDownloadURL`; this conflates original viewing with download permission and creates a durable token |
| View a locked original | No | Yes, signed `fullUrl` even when download flags are false | Same, plus direct rule access only when flags are true | Same | Same | Yes | Function bypasses Storage rules and signs full bytes unconditionally; this is the central policy contradiction |
| Download one public original | If both flags enabled | Same | Same | Same | Same | Yes even if flags disabled | Callable authorization |
| Download one locked original through UI button | No | If both flags enabled | If both flags enabled | If both flags enabled | If both flags enabled | UI disabled when flags are false despite backend admin bypass | Signed attachment URL/callable |
| Save locked full-resolution bytes by other browser means | No | Effectively yes after successful access | Effectively yes | Effectively yes | Effectively yes | Yes | The attachment-less signed `fullUrl` contains the same original bytes; hiding the Download button or context menu is not enforcement |
| Download ZIP | Public if enabled | Locked if valid and enabled | If assigned and enabled | If assigned and enabled | If global and enabled | Yes | Callable only; Storage ZIP rules deny all |
| Write album/category/photo/site content | No | No | No | No | No | Yes | Firestore/Storage rules; seed owner has one narrow direct `users/{uid}` create/update exception |
| Manage passcodes/users/deep delete/covers | No | No | No | No | No | Yes | Callable `requireAdmin` |
| Enter dashboard | No | No | No | No | No | Yes | Frontend protected route plus backend rules/functions |
| Edit/delete owner | No | No | No | No | No | No through supported UI/functions | UI, Functions, Firestore rules |

Passcode possession is not an authenticated Firebase principal. It never changes Firestore/Storage rules. The function validates the passcode with Admin SDK and returns bearer signed URLs. A shared signed URL remains usable until expiry even if the passcode is immediately paused. Storage-rule denials do not constrain a Cloud Function signed URL because Admin SDK signing bypasses Firebase Security Rules.

## 8. Access-Control Decision Flow

### Discovery and Metadata

1. All `albums/{albumId}` documents are readable by anyone, so locked albums are discoverable.
2. Public cover access depends on `showCoverPublicly`, not album visibility.
3. Public photo documents are readable directly.
4. Locked photo documents are directly readable only by assigned authenticated users or admins.
5. A passcode guest gets a function-created projection of album/photo data and never reads the locked photo subcollection directly.

### Access Methods

```mermaid
flowchart TD
  Start[Open /album/:albumId] --> Meta[Read public album metadata]
  Meta --> Exists{Album exists?}
  Exists -- No --> Missing[Not-found state]
  Exists -- Yes --> Public{visibility = public?}
  Public -- Yes --> PublicDocs[Subscribe to photo docs]
  PublicDocs --> PublicPreview[Read preview under Storage rules]
  Public -- No --> Admin{Owner/admin profile?}
  Admin -- Yes --> AccountFn[getAlbumAccountAccess]
  Admin -- No --> AlbumGrant{Assigned album?}
  AlbumGrant -- Yes --> AccountFn
  AlbumGrant -- No --> CatGrant{Trusted + assigned category?}
  CatGrant -- Yes --> AccountFn
  CatGrant -- No --> Global{Trusted + allAccess?}
  Global -- Yes --> AccountFn
  Global -- No --> Code{Passcode submitted?}
  Code -- No --> Prompt[Show passcode form]
  Code -- Yes --> Validate[validateAlbumPasscode<br/>rate limit + salted hash]
  Validate -- Invalid --> Prompt
  Validate -- Valid --> Signed[15-minute preview/full/download URLs]
  AccountFn -- Authorized --> Signed
  AccountFn -- Error --> CurrentBug[Error + empty grid;<br/>passcode fallback suppressed]
  Signed --> View[Render private gallery]
```

### Download Decisions

- Individual download: `createPhotoDownloadUrl` accepts public visibility or account assignment; admins bypass download flags. Passcode users normally use the download URL already returned by `validateAlbumPasscode`.
- ZIP: `createAlbumZip` accepts admin, public visibility, account assignment, or a valid submitted passcode. Non-admin callers must satisfy album and per-photo download flags. Unlike `validateAlbumPasscode`, its passcode branch does not require `visibility=="locked"`; this matters for malformed/legacy visibility values because no schema rule prevents them.
- Direct original Storage read: public/account users need both download flags; admins bypass. However, `validateAlbumPasscode` and `getAlbumAccountAccess` use Admin SDK signing and return `fullUrl` without checking either flag. The account callable also accepts any album visibility when the caller passes assignment/admin policy. Thus the effective server-delivery policy differs from both rules files and the Download-button policy.
- Admin route access: `ProtectedAdminRoute` checks the client profile, but every data write is also constrained by rules or `requireAdmin`.

### Duplicate and Conflicting Checks

- `canUserAccessAlbum` in `src/utils/access.ts`, `hasAlbumAccess` in both rules files, and `canAuthAccessAlbum` in Functions duplicate the same policy. Drift is a P0 risk.
- The client utility's final branch grants album-ID access to any role other than owner/admin/trusted, while Firestore, Storage, and Functions grant that branch only to literal `limited`. A malformed or future role can therefore be predicted as authorized by the UI but denied by the backend.
- The client predicts account access before calling the server. If the prediction succeeds and the function fails, the UI does not offer the valid passcode branch.
- Category grants compare raw strings only. Deleting a category document does not revoke authorization; a user with that stale category ID still accesses every album retaining the same ID. Toggling `visibleInDropdown` also leaves access unchanged, which is consistent with that field's presentation-only purpose.
- Firestore exposes all locked album documents while locked photo documents remain protected. This is deliberate discovery, not private-album secrecy.
- The README says owner bootstrap uses `ensureCurrentUserProfile`; the current client instead calls `ensureOwnerProfile` and writes Firestore directly. The callable wrapper is unused.

## 9. Firestore Data Model

No Firestore converters or runtime validation exist. Every browser result is cast with `as Type`, and rules validate very few field shapes. Required/optional below describes what current rendering expects, not what Firestore enforces.

### Collections

| Path | Purpose | Fields and types | Reads | Writes | Index / permission notes |
|---|---|---|---|---|---|
| `users/{uid}` | Role/profile and assignment arrays | Required in practice: `email:string`, `displayName:string`, `role` in owner/admin/trusted/limited, `allAccess:boolean`, `allowedAlbumIds:string[]`, `allowedCategoryIds:string[]`. Timestamps: `createdAt`, `updatedAt`, optional `lastLoginAt`. | Self or admin | Functions for managed users; special owner self-write rule | `orderBy(email)` for admin list. Missing fields can break rule helpers. |
| `categories/{categoryId}` | Category definition and public-filter visibility | `name:string`, `slug:string`, `visibleInDropdown:boolean`, `createdAt`, `updatedAt` | Anonymous only when visible; admin all | Admin browser direct | Admin list orders by `name`. No `sortOrder`. |
| `albums/{albumId}` | Publicly discoverable album metadata | `title`, `slug`, `description`, `categoryId`, `categoryName`, `coverImagePath`: strings; `month`, `year`, `photoCount`: numbers; `visibility` is public or locked; `downloadsEnabled`, `showCoverPublicly`: booleans; timestamps | Everyone | Admin browser direct; functions update cover | Ordered by `createdAt desc`; documents lacking `createdAt` disappear from query results. |
| `albums/{albumId}/photos/{photoId}` | Original/preview metadata and per-photo download flag | `storagePath`, `previewPath`, `filename`, `originalFilename`, `contentType`: strings; `size`, `width`, `height`: numbers; `downloadEnabled:boolean`; `createdAt` | Public album or assigned account/admin | Admin browser direct; deep delete function | Ordered by `createdAt asc`. Passcode guests do not read directly. |
| `albums/{albumId}/passcodes/{passcodeId}` | Multiple access secrets | `label:string`, `passcodeHash:string`, `passcodeSalt:string`, `active:boolean`, `createdAt`, `updatedAt` | Admin only | Functions only | Active query in Functions. Hash is salted SHA-256, not password-hard. |
| `homepageCycleImages/{imageId}` | Legacy-named Highlights masonry item | `storagePath:string`, `filename:string`, `order:number`, `active:boolean`, `createdAt` | Active item or admin | Admin browser direct | Public query filters active then sorts client-side; admin orders by `order`. |
| `homepageFeatureImages/primary` | Single signature/hero photograph | `storagePath:string`, `filename:string`, `active:boolean`, `createdAt`, `updatedAt` | Active doc or admin | Admin browser direct | ID must remain `primary` for current code/path. |
| `siteContent/home` | Editable homepage/nav/footer copy and title sizes | Strings: `siteName`, `introNavLabel`, `galleryNavLabel`, `loginLabel`, `heroKicker`, `heroTitle`, `heroTitleSizeDesktop`, `heroTitleSizeMobile`, `heroIntro`, `heroButtonLabel`, `heroImageAlt`, `highlightsButtonLabel`, `highlightsKicker`, `highlightsTitle`, `highlightsIntro`, `galleryKicker`, `galleryTitle`, `albumSearchPlaceholder`, `allCategoriesLabel`, `noAlbumsTitle`, `noAlbumsBody`, `aboutKicker`, `aboutTitle`, `aboutTitleSizeDesktop`, `aboutTitleSizeMobile`, `aboutBody`, `instagramLabel`, `emailLabel`, `bookingLabel`, `footerNote`; `updatedAt:Timestamp`. Legacy optional strings: `photoLogLabel`, `photoLogCaption`. | Everyone | Admin browser direct | Defaults merge client-side. `introNavLabel` is currently unused. Rules permit arbitrary additional fields and public reads of any `siteContent/{contentId}`, not only `home`. |
| `_security/passcodeRateLimits/attempts/{hash}` | Per album + client-address passcode attempt window | `albumId:string`, `count:number`, `windowStartMillis:number`, `updatedAt` | Functions only | Function transaction | No TTL/cleanup policy in repository; collection grows indefinitely. |

There are no `roles`, `permissions`, `settings`, `logs`, `auditEvents`, `downloadJobs`, or `accessSessions` collections. Roles and assignments are embedded in user documents. Settings are effectively `siteContent/home`. No rule validates the admin-authored album/category/photo/homepage schemas; the owner-seed user shape is the only substantial field allowlist.

### Current Writer Requiredness

- `users`: managed-user creation writes every profile field except `lastLoginAt`; owner bootstrap writes all fields including `lastLoginAt`. Timestamps are optional to TypeScript readers, but `email`, `displayName`, `role`, `allAccess`, and both assignment arrays are operationally required. No general admin Firestore write is allowed; Functions own managed profiles.
- `categories`: current create writes all five non-ID fields. `createdAt`/`updatedAt` are optional to the interface, but admin ordering requires `name`; public querying requires boolean `visibleInDropdown`.
- `albums`: current create writes every listed field. `createdAt`/`updatedAt` are optional to the interface, but missing `createdAt` excludes a document from the only album query. Empty strings are valid current values for description/category/cover.
- `photos`: current upload writes every listed field. `createdAt` is interface-optional but missing it excludes a document from ordered listeners/Functions. Signed access additionally requires nonempty `previewPath` and `storagePath`; one malformed photo can fail the complete signed response.
- `passcodes`: Function creation writes every field. Toggle can accidentally create a malformed document containing only `active` and `updatedAt`; verifier skips records lacking hash/salt.
- `homepageCycleImages`: upload writes every field; no `updatedAt` exists. Missing `active` excludes public reads and missing `order` excludes the admin ordered query.
- `homepageFeatureImages/primary`: upload writes every field and always sets `active:true`; there is no current active toggle. Public reads require `active:true`.
- `siteContent/home`: the document may be absent or partial because defaults merge client-side. Current save writes every `HomeContent` field plus `updatedAt`; legacy keys and arbitrary extra keys remain because writes use merge.
- `_security/.../attempts`: Function transaction writes every listed field; no public/client rule permits access.

### Representative Redacted Documents

```json
// albums/<album-id>
{
  "title": "<redacted>",
  "slug": "<redacted>",
  "description": "<redacted>",
  "categoryId": "<category-id-or-empty>",
  "categoryName": "<display-name>",
  "month": 1,
  "year": 2026,
  "visibility": "locked",
  "downloadsEnabled": true,
  "coverImagePath": "albums/<album-id>/covers/<file>",
  "showCoverPublicly": true,
  "photoCount": 0,
  "createdAt": "<server timestamp>",
  "updatedAt": "<server timestamp>"
}
```

```json
// users/<uid>
{
  "email": "<redacted>",
  "displayName": "<redacted>",
  "role": "trusted",
  "allAccess": false,
  "allowedAlbumIds": ["<album-id>"],
  "allowedCategoryIds": ["<category-id>"],
  "createdAt": "<server timestamp>",
  "updatedAt": "<server timestamp>"
}
```

### Relationships

```mermaid
erDiagram
  USERS {
    string uid PK
    string role
    boolean allAccess
    array allowedAlbumIds
    array allowedCategoryIds
  }
  CATEGORIES {
    string categoryId PK
    string name
    boolean visibleInDropdown
  }
  ALBUMS {
    string albumId PK
    string categoryId FK
    string categoryName
    string visibility
    boolean downloadsEnabled
  }
  PHOTOS {
    string photoId PK
    string storagePath
    string previewPath
    boolean downloadEnabled
  }
  PASSCODES {
    string passcodeId PK
    string passcodeHash
    string passcodeSalt
    boolean active
  }
  HOME_CYCLE_IMAGES {
    string imageId PK
    string storagePath
    number order
    boolean active
  }
  HOME_FEATURE_IMAGE {
    string id PK
    string storagePath
    boolean active
  }
  SITE_CONTENT {
    string id PK
    string siteName
    string heroTitle
  }
  PASSCODE_ATTEMPTS {
    string hash PK
    string albumId
    number count
    number windowStartMillis
  }
  CATEGORIES ||--o{ ALBUMS : categoryId
  ALBUMS ||--o{ PHOTOS : contains
  ALBUMS ||--o{ PASSCODES : protects
  USERS }o--o{ ALBUMS : allowedAlbumIds
  USERS }o--o{ CATEGORIES : allowedCategoryIds
  ALBUMS ||--o{ PASSCODE_ATTEMPTS : albumId
```

`PASSCODE_ATTEMPTS.albumId` is only a copied string, not an enforced reference; current validation can create attempt records for nonexistent albums.

### Indexes

- `albums.createdAt desc`, `categories.name asc`, `homepageCycleImages.order asc`, `photos.createdAt asc`, `passcodes.createdAt desc`, and `users.email asc` are single-field ordered queries.
- `firestore.indexes.json` declares `categories(visibleInDropdown, name)` and `homepageCycleImages(active, order)`, but current public listeners removed the server-side order and sort in memory. Those composite indexes describe the committed/legacy query shape and may be retained during migration.
- A `photos(createdAt)` collection-group index is declared although current code queries individual album subcollections.
- Repository declarations do not establish that any composite index is deployed in the selected Firebase project. Current public queries require only normal single-field indexing; admin ordered queries also use normal single-field indexes.
- No query currently pages results. All albums, users, categories, passcodes, photos, and Highlights items are loaded in one snapshot.

## 10. Firebase Storage Model

| Path | Content | Public behavior | Private behavior / deletion risk |
|---|---|---|---|
| `homepageCycle/{imageId}/{timestamp}-{safeName}.jpg` | 2400px max JPEG Highlights image | Read/list when matching Firestore doc is active | Rule does not exact-match `storagePath`; any orphan under an active ID is readable. There is no `isAdmin` read branch, so inactive images cannot be previewed by the dashboard. |
| `homepageFeature/primary/{timestamp}-{safeName}.jpg` | 2800px max JPEG signature image | Read only when doc active and exact path matches | There is no `isAdmin` read branch. Replacement attempts old-file cleanup; an inactive current doc or cleanup failure leaves the admin without a preview. Rule technically supports other image IDs although UI uses only `primary`. |
| `albums/{albumId}/covers/{timestamp}-{photoId}.jpg` | Server-side copy of a preview | Every cover object under album is readable/listable when `showCoverPublicly` is true | Hidden covers are also denied to admins. Old covers are never removed on replacement; rule does not exact-match current `coverImagePath`. |
| `albums/{albumId}/photos/{photoId}/previews/{timestamp}-{safeName}.jpg` | 1800px max JPEG grid preview | Public album: readable/listable without requiring a photo document | Locked: assigned accounts/admins via rules; passcode guests via signed URL. Rule does not exact-match current `previewPath`, so arbitrary/orphan preview objects under an authorized album are readable. |
| `albums/{albumId}/photos/{photoId}/originals/{timestamp}-{safeName}` | Unmodified uploaded original bytes | Public only when album and photo download flags are enabled | Assigned accounts need the same flags for direct rule reads; admin bypasses. Passcode/account Functions nevertheless sign full originals regardless of flags. Rule requires a photo document but does not exact-match its `storagePath`. |
| `album-zips/{albumId}/{manifestHash}.zip` | Cached private server ZIP | Never readable/listable/writable through Storage rules, including for admins | Function returns 10-minute signed URL; object custom metadata stores `downloadFilename` and `manifestHash`; old manifest versions remain until album deletion |

Upload metadata sets `contentType` and `cacheControl: private, max-age=300` for every browser upload, including intentionally public homepage images and previews. Storage rules validate neither content type nor size. The conservative cache policy leaves public-image performance on the table.

Every public image component resolves Storage objects with Firebase `getDownloadURL`, not an ephemeral authenticated read. Those token-bearing URLs can continue working after an album becomes locked, a cover is hidden, or a Highlight is deactivated unless the object token is rotated or the object is deleted. This revocation problem applies to public previews, covers, Highlights, signature images, and public originals, not only originals.

Storage Rules `allow read` covers both object get and list operations where a request matches the rule. List behavior was not exercised against the emulator/project, so the table records the rule surface rather than a verified client workflow.

### Upload Flow

```mermaid
sequenceDiagram
  actor Admin
  participant UI as UploadManager
  participant Canvas as createImagePreview
  participant Storage
  participant Firestore
  participant Function as copyPhotoPreviewToCover
  Admin->>UI: Choose image files
  UI->>UI: Run at most 3 file workers
  UI->>Canvas: Decode and create JPEG preview
  par Original upload
    UI->>Storage: Upload original resumably
  and Preview upload
    UI->>Storage: Upload preview resumably
  end
  UI->>Firestore: Batch create photo + increment photoCount
  alt First photo and no cover
    UI->>Function: Copy preview to covers path
    Function->>Storage: Server-side copy
    Function->>Firestore: Update coverImagePath and force showCoverPublicly=true
  end
  Note over UI,Storage: On upload/metadata failure, best-effort cleanup runs
```

### Download Flow

```mermaid
sequenceDiagram
  actor Viewer
  participant UI as React PhotoGrid/AlbumPage
  participant Fn as Callable Function
  participant DB as Firestore via Admin SDK
  participant Store as Firebase Storage
  Viewer->>UI: Request photo or ZIP
  UI->>Fn: albumId, photoId/photoIds, optional passcode, Auth token
  Fn->>DB: Load album, photo(s), profile/passcodes
  Fn->>Fn: Authorize public/account/admin/passcode and flags
  alt Individual
    Fn->>Store: Sign original URL for 15 minutes, attachment disposition
  else ZIP cache hit
    Fn->>Store: Sign cached ZIP URL for 10 minutes
  else ZIP cache miss
    Fn->>Store: Stream original bytes to store-mode archive
    Fn->>Store: Upload private cached ZIP and sign URL
  end
  Fn-->>UI: Bearer URL + expiry + filename
  UI->>Store: Hidden iframe initiates attachment response
```

The diagram describes explicit download actions. Private gallery opening is a separate server flow: `signedAlbumPhotos` signs a preview URL, a full-original URL, and (only when both flags are enabled) an attachment download URL for every photo. The unconditional full-original URL is why disabled Download controls do not currently prevent saving protected original bytes.

Deletion is not atomic across Firestore and Storage. Individual photo deletion removes files first and then metadata, but Storage errors are swallowed, so the confirmation text overpromises that files were removed. Highlight deletion removes Storage first; signature deletion removes Firestore first. Deep album deletion removes known paths, then one Firestore batch. Failures can produce missing files, stale docs, or orphans. A batch exceeding 500 writes will fail for sufficiently large albums.

## 11. Authentication and Authorization

### Sign-in and Session

- **IMPLEMENTED, NOT VERIFIED:** The only configured UI method is Firebase email/password through `signInWithEmailAndPassword` in `AuthContext.login`.
- **VERIFIED:** No self-registration, OAuth, anonymous Auth, password reset, email verification check, MFA, or account-settings UI exists.
- **UNKNOWN cloud setting:** `firebase.json` contains an empty `auth.providers` object; it does not enable Email/Password. The provider, authorized domains, password policy, and whether end-user account creation is disabled at project level must be checked in Firebase Console. Hiding registration UI alone does not configure Auth policy.
- **VERIFIED:** `onAuthStateChanged` owns session state. For a signed-in user it subscribes to `users/{uid}` and derives `isAdmin`/`isOwner` from the profile role.
- **VERIFIED:** Sign-out calls Firebase `signOut`; Navigation shows a logout icon whenever any Firebase user is signed in.
- **PARTIAL:** The Login page is titled `Owner Login` even though trusted and limited users also need it.
- **BROKEN UX:** After a trusted/limited user logs in from `/login`, `LoginPage` navigates to `/admin`; `ProtectedAdminRoute` sends the user back to `/login`. The warning explains that dashboard access is absent, but no return-to-album flow exists.

### Owner Setup

Three independent owner-email sources currently must agree:

1. `VITE_OWNER_EMAIL` consumed by `src/constants.ts` and `AuthContext.ensureOwnerProfile`.
2. `OWNER_EMAIL` consumed by `functions/index.js:ownerEmail`.
3. A literal email in `firestore.rules:isSeedOwner` and `validOwnerProfile`.

The literal and values are intentionally redacted here. Configuration drift can prevent bootstrap or create contradictory authorization. In a rebuild, one documented deployment-time source should generate both rules configuration and server configuration; a public `VITE_` variable must never be treated as a secret or backend authority.

Both owner bootstrap implementations and the Firestore seed rule compare email but do not require `request.auth.token.email_verified`. The designated Auth user must be seeded under trusted control before exposure; absence of a registration UI is not proof that Firebase Auth's end-user sign-up API is disabled.

Current owner bootstrap has two implementations:

- **Current browser path:** `AuthContext.ensureOwnerProfile` directly merges an owner document if the Auth email matches `VITE_OWNER_EMAIL`. Firestore rules narrowly allow that document shape.
- **Unused callable path:** `ensureCurrentUserProfile` calls `ensureOwnerDoc` with Admin SDK. A wrapper exists in `src/services/callables.ts`, but repository-wide search found no caller.

The browser merge includes `createdAt: serverTimestamp()` on every owner login, so it can overwrite the original creation timestamp. The callable avoids that by adding `createdAt` only when absent.

### Role Resolution

- Frontend: profile listener, then `role === owner || role === admin`.
- Firestore rules: reads `users/{request.auth.uid}` for each protected decision.
- Storage rules: reads the same Firestore profile and album document.
- Functions: `getCallerRole` first checks owner email, then reads the profile. `requireAdmin` accepts owner/admin.
- Account album access is mirrored in four places: UI utility, Firestore rules, Storage rules, and Functions.
- Any existing admin can create another admin and edit/delete non-owner admins because all managed-user functions use `requireAdmin`; there is no owner-only user-administration tier.
- `firestore.rules:isOwner()` is defined but never referenced. Owner/admin behavior is normally tested through `isAdmin()`; owner uniqueness comes from bootstrap checks and Function protections rather than a general rules invariant.

### Permission-Denied Behavior

- Admin route: redirects to `/login` and stores only the pathname.
- Firestore/Storage listeners: usually render a local error string; some dashboard listeners provide no error callback.
- Callable errors: the UI usually replaces structured Firebase error codes with generic text.
- Missing profile: the Functions account path denies access. The client may still have an authenticated user but no permissions.
- There is no dedicated 403 page, reauthentication prompt, expired-signed-URL recovery, or global error boundary.

## 12. Firebase Functions and Server Behavior

All functions are v2 HTTPS callables exported from `functions/index.js`. Shared options are region from `FUNCTIONS_REGION` (fallback `us-central1`), public invoker, callable CORS enabled, `gcf_gen1` CPU, 256 MiB, and at most three instances. `createAlbumZip` uses 512 MiB, 300 seconds, and one instance. Runtime is Node.js 22.

| Function | Input | Authentication / authorization | Firestore / Storage work | Output | Frontend caller | Status / errors |
|---|---|---|---|---|---|---|
| `ensureCurrentUserProfile` | None | Auth required; owner decided by server env | Owner create/update or managed-user login timestamps | Role and `ownerCreated` | Wrapper exists, unused | **IMPLEMENTED, NOT VERIFIED**; README incorrectly calls it current bootstrap |
| `createOwnerManagedUser` | Email, display name, password, role, assignments | `requireAdmin`; owner email prohibited; password min 8 | Creates Auth user, then `users/{uid}` | UID | `UserManager` | **IMPLEMENTED, NOT VERIFIED**; Auth account can orphan if Firestore write fails |
| `updateManagedUser` | UID, display name, role, assignments | `requireAdmin`; existing owner protected | Updates Auth display name, then profile | UID | `UserManager` | **IMPLEMENTED, NOT VERIFIED**; partial cross-service update possible |
| `deleteManagedUser` | UID | `requireAdmin`; owner protected | Auth delete errors are logged/ignored, then profile deleted | UID | `UserManager` | **PARTIAL**; may report success with an orphan Auth account |
| `createAlbumPasscode` | Album ID, label, passcode | `requireAdmin`; passcode min 6; album must exist | Adds random 16-byte salt and SHA-256 hash | ID, label, active | Album create / `PasscodeManager` | **IMPLEMENTED, NOT VERIFIED**; no plaintext storage |
| `setAlbumPasscodeActive` | Album ID, passcode ID, active | `requireAdmin` | Merge-writes passcode doc | ID, active | `PasscodeManager` | **PARTIAL**; no input/existence validation and can create malformed docs |
| `deleteAlbumPasscode` | Album ID, passcode ID | `requireAdmin` | Deletes passcode doc | ID | `PasscodeManager` | **IMPLEMENTED, NOT VERIFIED**; no input validation |
| `validateAlbumPasscode` | Album ID, passcode | Anonymous allowed; rate limit; album must be locked; active hash match | Reads album/passcodes/photos; writes rate-limit record; signs preview and full URL for every photo plus attachment URL when flags permit | Sanitized album, photos, 15-minute expiry | `AlbumPage` | **PARTIAL, NOT VERIFIED**; unbounded fan-out, one malformed path fails all photos, and full original bypasses download flags |
| `getAlbumAccountAccess` | Album ID | Auth required; server assignment/admin check; does not require `visibility == locked` | Reads profile, album, photos; signs the same URL set as passcode access | Same private album response | `AlbumPage` | **PARTIAL, NOT VERIFIED**; same all-or-nothing/path/download-flag defects. A directly invoked eligible account/admin can obtain unconditional `fullUrl` values for any assigned public or locked album, including one whose downloads are disabled. |
| `copyPhotoPreviewToCover` | Album ID, photo ID | `requireAdmin`; photo must exist | Copies preview to a new cover object; updates album and forces public-cover flag | Cover path | `UploadManager` | **PARTIAL, NOT VERIFIED**; leaves previous covers orphaned and can override an admin's hidden-cover choice |
| `createPhotoDownloadUrl` | Album ID, photo ID | Public album, assigned account, or admin; flags enforced except admin | Reads album/photo/profile; signs original with attachment disposition | URL, 15-minute expiry, filename | `PhotoGrid` | **IMPLEMENTED, NOT VERIFIED**; requires signing IAM |
| `deleteAlbumDeep` | Album ID | `requireAdmin` | Deletes known cover/photo objects, ZIP prefix, photo/passcode docs, album | `deleted` boolean | `AlbumManager` | **PARTIAL**; >500 writes, unbounded deletes, and unknown/orphan paths |
| `createAlbumZip` | Album ID, optional passcode, optional photo IDs | Public, assigned, valid passcode, or admin; non-admin flags enforced | Reads photos; silently filters unknown/disabled selected IDs; checks originals with concurrency 12; skips missing originals; streams store-mode ZIP; caches private object; signs URL | URL, 10-minute expiry, filename, cache flag | Album page and selected download | **PARTIAL, NOT VERIFIED**; selected max 300, whole album unbounded, incomplete ZIPs are not reported to UI, public cost-abuse surface |

### Passcode Security

- Hash format is `SHA-256(salt + ':' + trimmedPasscode)` with a random per-record salt and timing-safe comparison.
- This prevents plain-text recovery from Firestore but is inexpensive to brute-force after a database leak. A rebuild should use a password-hard KDF such as scrypt/Argon2id where runtime support permits.
- Firestore rules let admins read full passcode documents, including hashes and salts, although the UI displays only label/active state.
- Rate limiting is 25 attempts per album/client address in 15 minutes. It counts valid attempts and passcode-bearing ZIP requests, can affect shared NAT users, and has no cleanup TTL.
- `validateAlbumPasscode` writes the rate-limit document before checking whether the album exists. Because the hash key includes caller-supplied `albumId` and no ID length/existence gate precedes the write, an unauthenticated caller can create unbounded rate-limit documents by varying album IDs. This is a confirmed write-amplification/cost risk.
- Signed preview/full/download URLs are bearer credentials valid for 15 minutes. ZIP URLs last 10 minutes. Pausing a passcode does not revoke already issued URLs.
- The client does not track `expiresAt`, refresh URLs, or return to the access gate after expiry. Images/downloads can begin failing in place after 15 minutes with no recovery other than reload/re-entry.
- Cloud Functions need permission to sign blobs. A prior runtime report outside the repository showed `iam.serviceAccounts.signBlob` denial; whether production IAM is now corrected is **UNKNOWN**.

Inputs have only narrow validation: role and minimum password/passcode length checks exist, but there are no maximum string/array sizes, assignment existence checks, duplicate-ID normalization, App Check enforcement, or general callable throttles. Callable payload/platform limits provide only coarse protection.

### ZIP Behavior

The first uncached ZIP streams every original to an ephemeral file, uploads the archive, then returns a signed URL. Cache keys include album slug/title plus photo ID, path, size, and download flag. They do not include object generation, timestamp, content hash, `originalFilename`, or `filename`, so an object overwritten at the same path/size or metadata-only filename change can return stale bytes/names. Unique timestamped upload paths make byte staleness uncommon, but renamed metadata definitely does not invalidate the cache.

Selected IDs are treated as a filter, not an exact requested-set contract: nonexistent IDs and non-admin-disabled photos are silently omitted. Missing Storage originals are also logged and skipped. The response does not report omissions, so a successful ZIP can contain fewer photographs than the visitor selected.

ZIP `store` mode does not alter photograph bytes and cannot reduce image quality. It may create a folder close to the sum of source sizes because JPEG and common camera formats are already compressed.

## 13. Public User Journeys

### Visit Homepage

1. Browser loads the SPA from Firebase Hosting.
2. `AuthProvider` resolves any existing Auth session while Navigation and Home independently subscribe to `siteContent/home`.
3. The hero renders defaults immediately, then live content and the active signature image.
4. Active `homepageCycleImages` resolve to public URLs and render in masonry order.
5. Albums and visible categories stream in. Category failure keeps albums usable through a metadata fallback.
6. **Failure:** content and signature-image failures are console-only/default-placeholder; Highlights and albums show visible errors.

### Browse, Search, and Filter Albums

1. The visitor scrolls or uses Albums navigation.
2. `listenAlbums` supplies every public and locked album ordered by creation time.
3. Search filters title substring in memory.
4. Category chips use real category IDs. Legacy/quick categories may use normalized names.
5. Month input filters exact stored year/month.
6. No results show editable empty-state copy.
7. **Failure:** album-query failure shows `Albums could not be loaded.` Category-query failure shows a warning and derives available legacy names where possible.

### Open a Public Album

1. Card routes to `/album/<document-id>`.
2. `getAlbum` loads public metadata.
3. Public visibility starts a photo subcollection listener.
4. Every preview path resolves with `getDownloadURL`; the grid appears after all URL promises resolve.
5. Clicking a tile opens the preview immediately, then attempts the original and falls back with an error if denied.
6. The first successful `getDownloadURL` creates/reuses a durable token URL. Locking the album later does not by itself revoke a previously shared preview/original token.
7. **Failure:** one preview URL rejection prevents all newly loaded previews; missing album shows a not-found empty state; an empty photo set shows `No photos have been added...`.

### Open a Passcode-Protected Album

1. Locked metadata renders, but no locked photo document or URL is loaded directly.
2. If no authorized account is predicted, the passcode form appears.
3. A `?code=` value auto-submits once for that page load.
4. Function rate-limits and checks all active salted hashes.
5. Success returns in-memory photo data and signed URLs. The full-original URL is returned even when the album/photo download flags are false. Refreshing requires the code again unless the user has account access.
6. **Failure:** all function errors are displayed as `That passcode did not unlock this album.` URLs expire after 15 minutes, but the page neither refreshes them nor explains expiry.

### Log In for Assigned Access

1. Visitor uses Login and signs in with an owner-created Auth account.
2. Profile listener loads assignment arrays.
3. Current Login behavior sends non-admin users toward `/admin`, then back to Login with a warning.
4. User must manually return to the locked album.
5. Album UI predicts access and calls `getAlbumAccountAccess`; the server repeats authorization and returns signed URLs.
6. **Failure:** a server/CORS/signing failure leaves the account-access note plus an error/empty grid and no passcode fallback. This must be fixed.

### View and Download One Photograph

1. Grid preview uses `loading="lazy"` and `decoding="async"`.
2. Viewer is a fixed dialog and fits the image to viewport bounds.
3. Public direct viewer access requests the original only through Storage rules and therefore depends on download flags. Account/passcode access instead receives a Function-signed full original regardless of those flags.
4. Download calls `createPhotoDownloadUrl` for Firebase-backed photos or uses an already-signed passcode/account URL.
5. A hidden iframe requests an attachment response so the image downloads instead of replacing the page.
6. **Failure:** iframe errors are not detectable by the UI; callable errors can become unhandled from tile buttons because `handleDownload` has no local try/catch. A late viewer request can also reopen a viewer after it was closed or replace a newer selection.

### Download an Album or Selection

1. Whole album uses the top-bar ZIP button. Checked images reveal a fixed `Download Selected Images` button.
2. The UI sends album ID, optional passcode, and optional selected IDs.
3. Function reauthorizes, excludes disabled/unknown selected photos for non-admins, skips missing original objects, reuses or creates a private ZIP, and signs it.
4. Hidden iframe starts the attachment download.
5. **Failure:** top-bar errors show `The ZIP download could not be prepared`; selected errors show a separate message. IAM, timeout, disk, missing originals, and Function quota can all fail the request. Partial omissions are not shown to the visitor.

## 14. Administrator Journeys

All journeys start with a Firebase email/password login and a `users/{uid}` role of owner/admin. Safe review did not authenticate, so these are **IMPLEMENTED, NOT VERIFIED** unless stated otherwise.

### Administrator Login

1. Seed the first Auth user outside the dashboard.
2. Ensure all three owner-email configurations agree.
3. Sign in at `/login`; owner profile is directly merged by `AuthContext`.
4. Owner/admin is redirected to `/admin`.
5. **Failure:** a profile-read/bootstrap error leaves Auth signed in but dashboard unavailable.

### Create or Edit an Album

1. Open Albums tab; choose New or Edit.
2. Set title, optional slug/description, category, month/year, visibility, download flag, and public cover flag.
3. A saved category stores both ID and name. A quick preset stores only its name and empty ID.
4. For a locked album, optionally enter a first passcode; blank creates account-only private access.
5. Save metadata first, then create passcode through a function.
6. **Failure:** passcode failure can leave a successfully created locked album with no guest passcode; UI reports the partial result.

### Upload Photographs / Batch Upload

1. Open Uploads and choose an album.
2. Select one or many browser-decodable `image/*` files.
3. At most three files process concurrently. Each original and preview upload in parallel with combined progress.
4. Firestore photo creation and album count increment commit in one batch.
5. The first upload attempts a server-side cover copy if the selected album initially had no cover.
6. Completed files remain if another file fails.
7. **Critical stale-state failure:** changing the selected album does not clear the previous photo list. Before the next snapshot arrives, deleting a stale row deletes the old photo's Storage objects but calls `deletePhotoDoc` with the new album ID, potentially leaving broken metadata in the old album and decrementing the new album's count.
8. **Failure:** there is no cross-refresh resume, size cap, supported-format list, duplicate detection, or EXIF-specific policy. Album-list load failure is indistinguishable from a genuine no-albums empty state.

### Choose an Album Cover

1. In Uploads, click the star icon for an existing photo.
2. Function copies that preview to `covers/` and updates the album.
3. `showCoverPublicly` is forced true by the function.
4. **Failure:** this can unintentionally reveal a cover an admin had hidden; old cover objects are not deleted; hidden covers cannot be previewed by admins under Storage rules; a deploy may fail if Function regional CPU quota is exhausted.

### Create, Edit, Hide, or Delete Categories

1. Categories tab creates name/slug/visibility or edits an existing document.
2. `Add preset categories` creates missing standard labels concurrently.
3. Hidden categories stop appearing in the public query; albums retain category display text.
4. Delete requires confirmation, but albums and user assignments are not migrated. A deleted category ID remains an effective grant for any album and trusted user that retain the same string.
5. **Missing:** no ordering field or reorder UI exists.
6. **Failure:** duplicate normalized names are allowed. During category-query failure, public fallback chips can expose hidden category names from album metadata.

### Create, Pause, or Revoke Passcodes

1. Select/edit an album so `PasscodeManager` subscribes to its passcodes.
2. Add label and 6+ character plain passcode; only hash/salt persist.
3. Toggle active to pause or confirm delete to revoke.
4. Existing signed URLs survive until expiry.
5. **Failure:** toggle errors are ignored; delete has no catch and can reject without visible recovery; neither operation records an audit event.

### Manage Users and Access

1. Open Users and create email, display name, temporary password, and role.
2. Admin is normalized to global dashboard/access and no assignment arrays.
3. Trusted may receive global, category, and/or album access.
4. Limited receives album IDs only.
5. Edit changes display name/role/assignments but not email/password.
6. Delete confirms removal of Auth and profile. Owner rows disable edit/delete.
7. **Missing:** password reset, forced first password change, email edit, disable account, and detailed error reason.

### Manage Homepage Images

1. Upload/replace one signature image; current file is deleted after successful doc replacement.
2. Batch upload Highlights images; three workers generate 2400px JPEGs.
3. Toggle active, type numeric order, or confirm delete.
4. **Failure:** inactive Highlights and inactive signature objects cannot be read back by the admin client because Storage read rules omit `isAdmin`; cards show placeholders.
5. **Failure:** order updates write on each input change, duplicate/negative values are allowed, concurrent batches can calculate duplicate starting orders, write failures are ignored, and there is no drag/drop or transactional reorder.

### Edit Site Content

1. Website Text subscribes to merged defaults and saved `siteContent/home`.
2. Admin edits navigation labels, hero copy/sizes, Highlights copy, gallery copy, empty states, About copy/sizes, contact labels, and footer note.
3. Save uses a Firestore merge and server `updatedAt`.
4. **Partial:** `introNavLabel` is not in the form or Navigation; visible Home/Highlights/Albums/About labels are mostly hardcoded. `galleryNavLabel` changes only tooltip/ARIA text, not the visible `Albums` text. Hero proof, gallery explanatory text, highlight overlay/empty text, footer Login, and numerous state strings are also hardcoded. Contact fields render as non-clickable labels.
5. **Failure:** configured size inputs allow smaller values than the CSS clamp minima, so the lowest saved hero/About sizes do not take visual effect.

### Remove Photographs or Albums Safely

1. Photo delete confirms, best-effort deletes original/preview, then deletes photo doc and decrements count. Storage delete errors are swallowed, although the confirmation says files will be removed.
2. Album delete confirms and calls `deleteAlbumDeep` for current known files/subcollections.
3. **Failure risks:** operations are non-atomic; photo count can drift or become negative; current cover may refer to copied content from a removed photo; old covers and unknown subcollections survive; very large album batches fail; user assignment arrays retain deleted IDs.

### Dashboard Statistics, Logs, and Audit

- Overview counts public/locked albums, categories, active Highlights, and users.
- The `Managed users` count includes the owner profile because it is simply `users.length`; the signature image is not included in Highlights count.
- There are no loading/error states on those listeners.
- There are no download statistics, upload logs, access events, passcode attempt views, storage usage, or audit records.

## 15. Visual and Interaction Design

### Intentional Direction

- **VERIFIED:** Dark cinematic/minimalist visual language prioritizes photographs.
- Body uses system sans (`Inter` requested but not bundled) and display headings use `ui-serif`, Georgia, Times.
- CSS variables: ink `#070707`, panel `#111111`, soft panel `#171717`, line `#2a2a2a`, warm text `#f4f1ea`, muted/quiet neutrals, brass `#cda65b`, teal `#5ca69a`, danger `#d9685f`, success `#78b48e`.
- Fixed 84px translucent blurred desktop navigation, 72px mobile navigation, 8px card/control radii, brass primary actions, restrained teal secondary accents.
- Hero is a two-column editorial composition at desktop and stacks text before signature image below 1080px.
- Highlights use four CSS columns desktop, two below 820px, one below 520px. Images keep natural aspect ratio.
- Album cards use a three/two/one-column grid at 1220px max content width, large cropped covers, lock badges, metadata, and lift hover. A radial `album-card::after` sheen is styled like a spotlight, but no code updates its `--spotlight-x/y` variables, so it remains fixed rather than cursor-reactive.
- Album photo tiles crop previews with `object-fit: cover`; full viewer uses `contain` and viewport maximums.
- Animated background uses gradients, lines, blur, and a slow drift. Section blur transitions overlap section bottoms.
- `prefers-reduced-motion` collapses CSS animation/transition durations and sets CSS `scroll-behavior:auto`; explicit JavaScript smooth-scroll calls remain animated because they always pass `behavior:"smooth"`.

### Responsive Behavior

- Breakpoints are 1080px, 820px, and 520px, duplicated across the original and appended redesign style layers.
- At 820px Navigation becomes a menu, primary layouts become one column, admin sidebar becomes a top block, and admin tabs become two columns.
- At 520px the brand icon and hero proof are hidden, buttons expand, and Highlights become one column.
- **VERIFIED:** A 390x844 smoke test showed the brand text, hero CTAs, and signature image without horizontal overflow.

### Accessibility

- Positive: semantic headings/sections, breadcrumb `nav`, button-based cards/viewers, lazy image loading, checkbox labels, reduced-motion handling, dialog roles, and descriptive album alt fallbacks.
- **BROKEN:** `.login-pill span { display:none }` at mobile widths leaves the icon-only Login link without `aria-label`; local DOM showed an unnamed link.
- **PARTIAL:** Search and month inputs have no explicit accessible labels; icons/placeholders do not fully replace labels.
- **PARTIAL:** Confirm/photo/highlight dialogs do not trap focus, restore focus, close on Escape, or lock background scrolling.
- **PARTIAL:** Mobile Navigation does not close on Escape, trap/restore focus, or dismiss on outside click. Category filter buttons expose no `aria-pressed`/selected state to assistive technology.
- **PARTIAL:** Global focus styles are inconsistent. Category/nav/check controls have focus states; many buttons/links/inputs rely on browser defaults or none.
- **PARTIAL:** Highlight images all use generic alt text and have no modeled title/album/category relationship.
- **PARTIAL:** `autoFocus` on the passcode field may be abrupt on mobile.

### Accidental Inconsistencies

- `src/styles.css` contains a complete older style layer followed by a large override layer at `/* Portfolio redesign layer */`. Duplicate selectors and breakpoint rules make cascade behavior difficult to predict.
- Navigation uses pill-shaped text controls despite the otherwise restrained 8px design system.
- Homepage copy says a `rotating edit`, while current images do not rotate.
- The About layout places a card within a section; contact placeholders look interactive but are plain spans.
- The album hero contains a blurred decorative shape, while the intended design guidance avoids decorative blobs.

## 16. Component and State Architecture

### Shared Components and Layouts

- `App` owns Router, Auth provider, global Navigation, hash scrolling, and all routes.
- `HomePage` is composition-only and passes `HomeContent` fields to portfolio components.
- `AlbumPage` owns album/access state and converts direct Firestore photos or signed function photos into `PhotoGrid` sources.
- `AdminDashboard` uses one local `activeTab`; each manager independently subscribes to Firestore.
- `LoadingState`, `EmptyState`, and `ConfirmModal` are the only general state/modal primitives.

### Data Fetching and State

- Firestore uses `onSnapshot` listeners almost everywhere; one-off album metadata uses `getDoc`.
- No cache/query library, suspense, reducer, normalized store, pagination, or optimistic update framework exists.
- Home and Navigation each call `useHomeContent`, producing duplicate listeners.
- Admin Overview, Album, Upload, Category, User, and Homepage managers create overlapping album/category/user listeners.
- Async Storage URL resolution is embedded in components rather than a media repository/cache.
- `PhotoGrid` resolves every preview with one unbounded `Promise.all`; one failed public preview rejects the entire batch and leaves no partial grid.
- `PhotoGrid` does not clear `displayPhotos` before resolving a changed prop set, and its viewer fetches have no request identity/cancellation guard. Late results can display stale media or reopen/replace the viewer.
- `UploadManager` does not clear `photos` when switching between non-empty album IDs. This is not only cosmetic: destructive handlers combine the current album ID with the stale row's file paths/photo ID.

### Forms and Notifications

- Forms are controlled `useState` objects with native HTML validation and generic catch messages.
- No form library, schema validator, toast/notification provider, or field-level server error mapping exists.
- Success/error text is local and may persist across unrelated operations.
- Destructive confirms use one modal component but lack keyboard/focus infrastructure.

### Loading, Empty, and Error State Inventory

| Surface | Loading | Empty | Error / ambiguity |
|---|---|---|---|
| Shared home content / Navigation | None; defaults render immediately | Missing/partial document is filled from defaults | Listener failures are console-only in `useHomeContent`; visitors cannot distinguish fallback copy from saved copy |
| Signature image | Loader inside fixed placeholder | Generic signature placeholder | Firestore denial, Storage failure, inactive document, and genuinely absent image converge on the same placeholder after loading; no retry/message |
| Highlights | Section loader | Dedicated empty state | Listener error is visible; individual URL failures are logged and skipped while remaining images render |
| Albums/categories | Album loader; category loading has no separate busy state | Filtered no-results state | Album error and empty result can coexist. Category error becomes a warning plus metadata fallback, which can reintroduce hidden names |
| Album metadata | Full-page `Opening album` state | `Album not found` | Metadata failure sets an error but leaves `album` uncleared; after loading it can render the not-found empty state without the error text |
| Public album photos | No subscription/loading state | Immediate no-photos state while snapshot is pending | Photo error can coexist with no-photos; stale photos/error can survive an album-ID change briefly |
| Locked album | Account-photo loader; passcode submit busy state | Empty grid after a successful zero-photo grant | Passcode error is visible. Predicted account access failure hides the passcode form and then renders error plus a false empty grid |
| Photo preview grid/viewer | Viewer has a spinner; grid has no per-image skeleton | Source array empty state | One public preview failure rejects all preview resolution; individual download rejection is unhandled; viewer falls back to preview with an inline error |
| Login/auth | `Loading account` and submit busy | Not applicable | Generic credentials error, profile warning, and non-admin warning; no password recovery |
| Admin Overview | None | Zero counts | Listener failures are silent and indistinguishable from real zero counts |
| Album/Category/User managers | No initial list loader | Blank list/form rather than explicit empty state | Some listeners share one generic error; User album/category listener errors are omitted; prior success/error may persist |
| Upload manager | Per-file progress after selection | `Create an album first`, even while albums are unresolved or failed | Album listener has no error callback; photo error is visible; partial uploads remain with one aggregate error |
| Homepage image manager | Submit busy only; no initial list loader | Signature placeholder and Highlights empty state | Firestore listener errors are visible; inactive/hidden Storage reads silently become placeholder cards; toggle/order writes have no pending/error path |
| Site-content manager | No initial listener loader; defaults are immediately editable | Defaults act as fallback | Listener/save errors are visible, but an early edit can later be replaced by the first snapshot and no dirty-state conflict is modeled |

### Tight Coupling and Duplication

- Authorization policy exists in client, two rules files, and Functions.
- Firebase collection/path strings are spread across services, managers, functions, and rules.
- Frontend interfaces and backend payload shapes are manually synchronized.
- Home content defaults/migrations execute in the browser rather than a schema boundary.
- Category ID/name dual behavior supports legacy data but complicates filters and permissions.
- Direct Firebase calls and UI state live in the same manager components, making isolated tests difficult.
- `getPrivateBlobUrl` has a nominal locked-Firebase branch, but current `AlbumPage` supplies locked photos only as signed sources. `downloadPrivateStorageFile` has no caller, so its only helper `triggerDownload` is effectively dead as well. `updateAlbumCover`, `makeQueryConstraints`, and `revokeObjectUrls` also have no current caller.

## 17. Environment and Configuration

### Variables

| Variable | Purpose | Consumer | Required? |
|---|---|---|---|
| `VITE_FIREBASE_API_KEY` | Firebase Web app config; public by design | `src/config/firebase.ts` | Required |
| `VITE_FIREBASE_AUTH_DOMAIN` | Auth domain | Same | Required |
| `VITE_FIREBASE_PROJECT_ID` | Firebase project selection | Same | Required |
| `VITE_FIREBASE_STORAGE_BUCKET` | Storage bucket | Same | Required |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Firebase Web app config | Same | Required by current config object |
| `VITE_FIREBASE_APP_ID` | Firebase Web app ID | Same | Required |
| `VITE_FIREBASE_FUNCTIONS_REGION` | Callable region | `src/constants.ts`, `getFunctions` | Optional fallback `us-central1`, but must match deployed Functions |
| `VITE_OWNER_EMAIL` | Browser owner-bootstrap comparison | `src/constants.ts`, `AuthContext` | Required for current owner flow; public, not authoritative |
| `OWNER_EMAIL` | Server owner-bootstrap authority | `functions/index.js` | Required in the Functions runtime/source environment; a same-named root `.env` entry is not consumed by frontend code and must not be assumed to configure Functions |
| `FUNCTIONS_REGION` | Function deployment region | `functions/index.js` | Optional fallback `us-central1`; should be explicit |

Do not put secrets in any `VITE_` variable. The Firebase Web API key is an identifier, not a substitute for rules. The owner email is identity/configuration, not a secret, but it is deliberately redacted from this document.

### Files and Tools

- `.env` exists and is ignored. Its variable names were audited but values were not read. It contains all eight consumed `VITE_` names and an extra root `OWNER_EMAIL`; no frontend source reads the latter.
- Root `.env.example` and `.firebaserc.example` are referenced by README but absent: **BROKEN onboarding**.
- `functions/.env.example` exists locally but the root `.gitignore` pattern `.env*` ignores it, so a clone will not receive it.
- No `functions/.env` file exists in the reviewed working directory. Existing deployed runtime configuration may live in Google Cloud, but a fresh Functions deployment would need an explicit supported environment configuration or `ownerEmail()` falls back to the nonfunctional placeholder.
- `.firebaserc` has one tracked `default` alias and no Hosting target. It points at production; use explicit projects/preview channels to avoid accidental deployment.
- Firebase CLI is required for emulators/deploy, but it is not a project dependency and was unavailable in this review environment.
- `firebase.json` configures Auth `9099`, Functions `5001`, Firestore `8080`, Hosting `5000`, Storage `9199`, and Emulator UI `4000`. The frontend never calls `connectAuthEmulator`, `connectFirestoreEmulator`, `connectStorageEmulator`, or `connectFunctionsEmulator`; starting these ports alone does not redirect Vite.
- `vite.config.ts` emits Hosting output to `public/`; `dist/` is obsolete.
- Production source maps are enabled. They expose source structure and public build-time literals and enlarge deployment output.
- Cloud prerequisites not encoded by local files are: enable Email/Password Auth, create Firestore in the configured `nam5` location, create/attach the default Storage bucket, enable Hosting and Cloud Functions/Cloud Run build services, use a billing plan that supports deployment, and grant the runtime identity blob-signing permission. Their current production state is **UNKNOWN**.
- `firebase.json` contains `auth.providers: {}`. This does not prove that Email/Password is enabled or that self-service Auth API sign-up has been restricted in the Firebase project.

## 18. Local Development

Commands supported by repository configuration:

```bash
npm install
npm --prefix functions install
npm run dev
```

The development script starts Vite on all interfaces and lets Vite choose the default port (normally 5173).

Type-check:

```bash
npx tsc -b
```

Build:

```bash
npm run build
```

Preview the built `public/` output:

```bash
npm run preview
```

Start configured Firebase emulators:

```bash
npm run emulators
```

**PARTIAL:** Emulator configuration exists, but client connection wiring does not. A rebuild should add an explicit `VITE_USE_FIREBASE_EMULATORS` switch before calling this a safe local backend environment.

Functions syntax-only check used during this review:

```bash
node --check functions/index.js
```

Lint and tests:

- **CONFIRMED UNAVAILABLE:** no `lint` script or ESLint config exists.
- **CONFIRMED UNAVAILABLE:** no `test` script, test framework, or test files exist.
- Do not document `npm run lint` or `npm test` as runnable until they are added.

`tsc -b` updates TypeScript build-info files, and `vite build` empties/recreates ignored `public/`. Run validation in a disposable copy when a documentation-only task must leave the application's tracked/generated state untouched.

Validation on 2026-07-22 used a disposable working-tree copy:

- `tsc -b`: passed.
- Vite production build: passed with a >500 kB chunk warning.
- `node --check functions/index.js`: passed.
- Vite local server: passed; representative public route smoke tests passed as detailed here.
- Firebase rules compilation/emulator tests: not run because Firebase CLI was unavailable.

## 19. Deployment Architecture

### Artifacts

- Vite empties and rebuilds `public/`.
- Firebase Hosting serves `public/` and rewrites every route to `/index.html` for BrowserRouter.
- Hosting config defines no custom cache headers, Content-Security-Policy, Referrer-Policy, Permissions-Policy, or other security headers. Firebase/platform defaults are the only behavior until explicit headers are added.
- Functions deploy from `functions/` as codebase `default` on Node.js 22.
- Firestore rules/indexes and Storage rules deploy from root files.
- `.firebaserc` supplies the default project alias; no named Hosting target is used.

### Recommended Deployment Order

1. Select/confirm the intended Firebase project explicitly; do not rely on an assumed default.
2. Install root and Functions dependencies from lockfiles.
3. Run type-check, tests (once present), build, Functions syntax/tests, and emulator authorization tests.
4. Deploy Firestore indexes/rules and Storage rules.
5. Verify owner configuration and service-account signing IAM.
6. Deploy Functions and wait for every revision health check.
7. Exercise callables in staging/preview, especially private access and ZIP signing.
8. Build Hosting from the exact reviewed commit/working tree.
9. Deploy to a Firebase Hosting preview channel.
10. Smoke-test public/private/admin paths, then promote/deploy Hosting production.

Existing scripts are:

```bash
npm run deploy:rules
npm run deploy:functions
npm run build
npm run deploy
```

`npm run deploy` executes unrestricted `firebase deploy`; it does not build first and may deploy Functions/rules/Hosting together from stale output. Prefer explicit `firebase deploy --only hosting` after a verified build and preview. Do not deploy from a dirty working tree without recording the exact diff.

Cloud Functions signed URLs require the runtime service account to sign blobs. Regional CPU quota previously blocked one Function revision in reported deployment history; low `maxInstances`, deployment ordering, or quota adjustment may be required. These cloud settings are not represented completely in the repository.

## 20. Known Bugs

| Issue | Symptom / reproduction | Likely cause and files | Severity | Rebuild action |
|---|---|---|---|---|
| Unknown routes are blank | Visit any unmatched path; Navigation renders with no page/404 | No wildcard Route in `src/App.tsx` | Medium | **Repair** with accessible 404 and recovery |
| Mobile Login is unnamed | At <=820px open menu; DOM exposes a link with no name | CSS hides `.login-pill span`; link has no `aria-label` in `Navigation` | High accessibility | **Repair** |
| Non-admin login dead-end | Trusted/limited login navigates to `/admin`, then redirects to `/login` | `LoginPage.from` defaults to `/admin`; no album return flow | High | **Replace** login redirect contract |
| Account access blocks passcode fallback | If account is predicted authorized but private callable fails, page shows note/error/empty grid and never passcode form | `lockedWithoutAccess` and render branch in `AlbumPage` | High | **Repair P0** so methods coexist |
| Malformed visibility is handled inconsistently | A value other than `public`/`locked` gets no normal photo/access branch in UI, while ZIP can still accept account or valid passcode | No write-schema validation; exact checks differ in `AlbumPage`, rules, and Functions | High legacy/security | **Reject/migrate** invalid enums at schema boundary |
| Full originals bypass download flags | Set album/photo downloads off, then use valid passcode/account access; the response still includes an attachment-less signed full original that can be saved. Directly invoke account access for an assigned public album to reach the same branch because that callable does not require locked visibility. | `signedAlbumPhotos` signs `fullUrl` unconditionally while rules/UI treat flags as a download boundary | Critical privacy/authorization | **Repair P0** with separate server-enforced view/download capabilities |
| Admin download UI contradicts backend | Admin can be authorized by Functions despite disabled flags, but ZIP/individual buttons remain disabled because UI does not exempt admins | `AlbumPage`, `PhotoGrid` versus `createPhotoDownloadUrl`/`createAlbumZip` | Medium/admin UX | **Choose and enforce one policy** |
| Public original viewing tied to download flags | Album photo viewer cannot load original when downloads disabled and falls back to preview/error | `storage.rules:originalsDownloadable` and `PhotoGrid.openViewer` | Medium/product | **Investigate**, model view vs download separately |
| Permanent token risk for every public SDK URL | Previously resolved previews remain reachable after an album is locked; covers/Highlights/signature files may remain reachable after hide/deactivate; originals may survive disabled downloads | All public media components call `getDownloadURL` | Critical privacy-transition | **Replace/revoke** token delivery where later revocation is expected |
| Storage rules do not exact-match most metadata paths | Old/orphan cover under an album can remain readable; same class for cycle/previews/originals under authorized parent | `storage.rules` path matches except feature image | High | **Repair P0** exact path checks |
| Admin cannot preview inactive/hidden media | Pause a Highlight or use an inactive signature/hidden cover; Firestore admin read works but Storage read fails | Homepage/feature/cover Storage matches omit `isAdmin` read branch | Medium admin | **Repair** with explicit admin reads plus exact-path checks |
| Old covers accumulate | Repeated cover selection creates objects and never deletes previous path | `copyPhotoPreviewToCover` | Medium/cost/privacy | **Repair** transactional cleanup |
| Cover selection silently publishes cover | Set `showCoverPublicly=false`, then select/auto-create a cover; Function writes the flag back to true | `copyPhotoPreviewToCover` | High privacy/admin | **Repair** preserve explicit album policy |
| Very large album delete fails | More than 500 photo+passcode+album deletes exceed one Firestore batch | `deleteAlbumDeep` | High data lifecycle | **Replace** with paged/bulk-writer job |
| Photo delete is non-atomic | Storage may be gone while metadata remains; count may drift | `UploadManager.deletePhoto`, `deletePhotoDoc` | Medium | **Redesign** server-side idempotent delete |
| Album switch can corrupt two albums | Switch Uploads from album A to B and act before B's photo snapshot; stale A row deletes A files while metadata/count mutation targets B | `UploadManager` never clears `photos` on non-empty ID change | Critical data loss | **Repair P0** bind rows/actions to album ID and clear/cancel stale state |
| User create/update/delete can partially succeed | Orphan Auth account or mismatched profile/display name | Managed-user Functions sequence | High admin | **Repair** with compensation/idempotency |
| Passcode toggle can create malformed record | Invalid/missing IDs are merge-written with only active/timestamp | `setAlbumPasscodeActive` | Medium | **Repair** input/existence validation |
| Passcode rate records never expire | `_security/.../attempts` grows indefinitely | No TTL/scheduled cleanup | Medium/cost | **Repair** TTL policy |
| Anonymous passcode attempts can create unbounded rate docs | Call validation with changing nonexistent album IDs; limiter writes before album lookup and hashes caller-controlled ID into doc key | `validateAlbumPasscode`, `enforcePasscodeRateLimit` | High cost/abuse | **Repair** validate/existence-check before bounded limiter key creation |
| Private signed URLs expire without recovery | Leave an unlocked locked-album page open more than 15 minutes; images/downloads fail while UI still reports access | `expiresAt` is returned but ignored | High UX/private access | **Repair** refresh/re-authenticate explicitly |
| Category rename/delete does not update albums | Cards keep stale `categoryName`; deletion leaves stale IDs and user assignments | `updateCategory`, `deleteCategory` | Medium | **Repair** migration/cascade policy |
| Deleted category can remain an active authorization grant | Delete a category without changing album/user arrays; trusted category assignment still matches album `categoryId` | All access checks compare strings without category existence | High authorization lifecycle | **Repair P0** revoke/migrate grants transactionally |
| Category fallback defeats filter visibility | Category listener failure derives chips from all album metadata; name-only albums can surface a chip matching a hidden category | `GallerySection.categoryChips` | Medium admin-intent/UX | **Repair** fail closed for hidden filter options while keeping albums/cards visible |
| Quick category has no permission identity | Album can display a preset name but `categoryId` is empty, so category assignment cannot grant it | `AlbumManager.resolveCategorySelection` | High permissions/admin UX | **Replace** quick option with create-or-select real category |
| Category ordering absent | Admin cannot reorder categories; public list is alphabetical | No `sortOrder` field/UI | Medium | **Implement** |
| Site text controls are misleading | Gallery navigation field does not change visible Albums label; Home/Highlights/About hardcoded | `SiteContentManager`, `Navigation` | Medium | **Repair** field-to-view contract |
| Text-size controls overstate minimum range | Save hero desktop 3/mobile 2 or About desktop 1.8/mobile 1.6; CSS clamp minima render larger values | Form/normalizer ranges versus `.portfolio-hero h1` and `.about-section h2` | Medium content UX | **Align** validation and CSS |
| Owner `createdAt` resets | Owner login merge always writes `createdAt` | `AuthContext.ensureOwnerProfile` | Low/data quality | **Repair** server bootstrap |
| README owner flow is stale | Setup says callable auto-runs, but current client never calls wrapper | README vs `AuthContext` / `callables.ts` | High onboarding | **Replace docs/architecture** |
| Setup example files missing | README copy commands fail; Functions example is ignored | `.gitignore`, absent root examples | High onboarding | **Repair** |
| Emulators do not isolate frontend | `npm run emulators` starts services but Vite still uses configured remote project | No emulator connectors | Critical developer safety | **Repair P0 before rebuild testing** |
| Dashboard overview fails silently | Listener errors do not render and counts stay zero | `DashboardOverview` lacks error callbacks | Medium | **Repair** |
| Admin empty states can mean load failure | Uploads initially says create an album, and several lists render empty, before listeners resolve or when callbacks fail | Upload/category/user/home managers lack distinct loading/error handling | Medium admin | **Repair** explicit state machines |
| Public album flashes false empty state | After album metadata resolves but before photo snapshot, `photos=[]` causes `No photos have been added...` | `AlbumPage`/`PhotoGrid` have no public-photo loading flag | Medium UX | **Repair** distinguish loading from empty |
| Album/gallery errors coexist with empty copy | Listener failure leaves an empty array and renders both error and normal no-results/no-photos messaging | `GallerySection`, `AlbumPage`, `PhotoGrid` state composition | Medium UX | **Repair** mutually exclusive state machine |
| Album error can persist across route changes | Metadata effect resets access state but does not clear `error` or public `photos`; valid next album can briefly show stale error/media | `AlbumPage` album-ID effect | Medium UX/data mix-up | **Repair** reset and version all album-bound state |
| Passcode and media toggles fail silently | Passcode active, photo download, and Highlight active/order writes are fired without catch/pending recovery; passcode delete has no catch | Admin manager event handlers | Medium admin integrity | **Repair** await, disable, and report structured errors |
| URL passcode remains exposed | Open `/album/<id>?code=<value>`; the value remains in the address bar and form state after automatic submission | `AlbumPage` never replaces/scrubs `useSearchParams`; Hosting has no explicit Referrer-Policy | High credential-handling risk | **Repair** capture once, strip from visible URL/history, avoid analytics/logging, and require revalidation without persisting a grant |
| Preset category creation is non-atomic | Make one of several preset writes fail; successful siblings remain although the UI reports the batch failed | `CategoryManager.createMissingPresetCategories` uses `Promise.all` over independent writes | Medium admin integrity | **Repair** report exact results or use a validated server batch |
| Signature/cover failure resembles absence | Deny/fail media URL resolution; signature or album card displays its normal placeholder with no scoped recovery | `HomepageFeature`, `AlbumCard` catch paths | Low/medium public diagnostics | **Repair** retain graceful visuals but expose retry/diagnostic state without leaking paths |
| Preview resolution is all-or-nothing | One `getDownloadURL` rejection rejects whole `Promise.all` | `PhotoGrid.loadPreviews` | Medium | **Repair** with settled/bounded loads |
| Viewer async result can resurrect stale dialog | Open/close quickly or open A then B while original fetch is pending; late promise sets Viewer again or overwrites B | `PhotoGrid.openViewer` has no cancellation/version guard | Medium | **Repair** request identity and unmount/close cancellation |
| Viewer/dialog keyboard support absent | Escape does not close; focus can leave overlay; background remains scrollable | `PhotoGrid`, `FeaturedHighlights`, `ConfirmModal` | High accessibility | **Repair** |
| Reduced-motion does not cover JS scrolling | With reduced motion enabled, nav/hash/hero actions still call smooth scrolling explicitly | `HashScroller`, `Navigation`, `PortfolioHero` | Medium accessibility | **Repair** JS media-query branch |
| Hash scrolling can miss delayed target | Navigate to a hash before the destination exists; effect makes one lookup and never retries | `HashScroller` | Low navigation | **Repair** route-aware retry/layout effect |
| Homepage has duplicate Firestore listener | Home and global Navigation independently subscribe to same content doc | `useHomeContent` usage | Low/performance | **Centralize** |
| Build is a single large chunk | Vite warns >500 kB; admin/Firebase code ships to every visitor | No lazy routes/manual chunks | Medium/performance | **Redesign** route splitting |
| Public-image caching is conservative | Every browser upload uses `private, max-age=300`, including public-safe assets | `uploadFile` | Medium/performance | **Tune** per asset class |
| Full album ZIP has no photo cap | Selected ZIP maxes at 300; whole album can exceed timeout/disk | `createAlbumZip` | High reliability/cost | **Replace** large jobs with queue/status |
| ZIP success can omit requested photos silently | Unknown/disabled selected IDs and missing Storage originals are filtered/skipped; caller receives no omission list | `createAlbumZip` | High delivery integrity | **Repair** exact manifest result or fail with actionable details |
| Public ZIP endpoint can be cost-abused | Anonymous users can repeatedly request expensive new selection manifests; no App Check/general rate limit | `createAlbumZip` | High cost | **Repair** throttling/job policy |
| ZIP signing may fail | Callable returns internal error such as `signBlob` denied | Runtime IAM not encoded in repo | High | **Investigate/verify** before release |
| Category loading error in committed version | Committed public page showed `Categories could not be loaded` for any listener failure | `HEAD` combined `where(visible)` + `orderBy(name)` and directly set error; likely undeployed composite index or rules/network | Medium | **Current working tree repairs** by removing server order, sorting client-side, and falling back |

### Category-Loading Investigation

The exact public message `Categories could not be loaded.` exists in committed `HEAD` of `GallerySection`, but the current working tree no longer uses it publicly. The old `listenVisibleCategories` combined `where("visibleInDropdown", "==", true)` with `orderBy("name")`, which requires the declared composite index to be deployed. Any index, rule, network, or configuration error triggered the same visible message and could coexist with otherwise loaded albums.

The current working tree:

- Queries only `where(visibleInDropdown == true)`.
- Sorts by name in the browser.
- Shows a non-breaking fallback warning and derives name-only filters from album metadata when the category listener fails.
- Successfully loaded real category chips during the local live-data smoke test with no warning.

Therefore the original public category-loading defect is **VERIFIED repaired in the current working tree**, but the precise historical cloud root cause is **INFERRED**, because production logs/index deployment state were not inspected. The exact message still appears in admin Album and Category managers when an admin-only category listener fails; likely triggers there are missing/late profile authorization, rules/config mismatch, or Firestore availability, not a composite index.

## 21. Incomplete, Duplicate, and Abandoned Work

### Explicit TODO Search

Repository-wide searches found no application `TODO`, `FIXME`, `HACK`, or `XXX` comments. Absence of markers does not mean feature completion; the gaps below are established by code paths and missing models.

### Duplicate or Stale Implementations

| Item | Evidence | Assessment |
|---|---|---|
| Old rotating photo log | `src/components/HomepageCycle.tsx` is deleted in working tree but present in `HEAD` | **Abandoned/alternative:** auto-rotated every 5.2 seconds; indicators were not interactive. Current masonry replaced it. |
| Old homepage manager | `src/admin/HomepageCycleManager.tsx` deleted and replaced by `HomepageImageManager` | **Migrated:** new component adds signature image and renames public presentation while retaining cycle schema. |
| Two owner bootstraps | `AuthContext.ensureOwnerProfile` and callable `ensureCurrentUserProfile` | **Conflicting:** browser direct write is active; callable wrapper is dead. |
| Two build outputs | `public/` current Hosting output and stale `dist/` containing starter hero asset | **Abandoned:** only `public/` is configured. |
| Old and redesign CSS layers | `src/styles.css` before/after `Portfolio redesign layer` | **Duplicate:** many selectors and all breakpoints are defined twice. |
| Composite indexes for old query shapes | category visible+name and Highlights active+order | **Stale-compatible:** current public code sorts client-side. |
| `jszip` dependency | Root manifest/lock, no import | **Unused:** server uses `archiver`. |
| `starter-hero.png` | Asset exists, no source import | **Unused.** |
| `updateAlbumCover` | Exported from `galleryService`, no caller | **Dead helper.** |
| `makeQueryConstraints` | Exported from `galleryService`, no caller | **Dead helper.** |
| `revokeObjectUrls` | Exported from `utils/images`, no caller | **Dead helper.** |
| `downloadPrivateStorageFile` / `triggerDownload` | The download helper has no caller; `triggerDownload` is used only by it | **Dead helper chain.** |
| `getPrivateBlobUrl` locked-Firebase branch | Current locked album UI always supplies Function-signed sources | **Effectively dead current branch;** still usable by a future direct-account implementation. |
| Firestore rules `isOwner()` | Defined but never referenced | **Dead rules helper;** `isAdmin()` covers owner/admin. |
| `introNavLabel` | Type/default only | **Incomplete:** no editor field or render consumer. |
| `galleryNavLabel` | Editable, but only tooltip/ARIA text consumes it | **Partial:** visible label remains hardcoded. |
| README locked-account download description | Says account downloads use authenticated SDK blobs | **Stale:** current locked-account UI calls `getAlbumAccountAccess` and uses Function-signed URLs; direct blob helper branch is not reached. |

### UI Without Complete Backend or Product Support

- Category presets in AlbumManager create no category document and therefore cannot back category permissions/visibility.
- Contact placeholders have no URL/email fields or links.
- `slug` has no slug route, uniqueness check, or resolver.
- `order` for Highlights has a numeric UI but no normalized reorder operation.
- Download settings double as original-viewing settings in Storage rules.
- Function-signed protected `fullUrl` delivery contradicts that same setting and makes it ineffective as a no-original-download boundary.
- Dashboard statistics have no logs/audit despite product intent.
- Protected routes exist only for admin; assigned users have no account landing page or `returnTo` workflow.

### Backend Without Current UI Use

- `ensureCurrentUserProfile` callable and wrapper.
- Auth/profile `lastLoginAt` update for non-owner users only occurs if that unused callable is invoked.
- Authenticated assigned users could directly read locked metadata/files under rules, but the current album UI chooses signed Function URLs instead.
- Declared collection-group photo index has no current collection-group query.

### Partial Migrations

- `listenHomeContent` rewrites several old site names/titles at read time and maps `photoLogLabel`/`photoLogCaption` into Highlights fields. It does not persist that migration.
- `categoryId` plus denormalized `categoryName` supports old name-only albums, but category access requires a real current ID.
- The legacy collection name `homepageCycleImages` now drives non-rotating Highlights masonry.
- All current implementation changes are uncommitted relative to the one initial commit; a clean clone of the branch does not represent the reviewed application without the working-tree diff.

## 22. Security Review

### Confirmed Strengths

- **VERIFIED:** Catch-all Firestore and Storage rules deny access.
- **VERIFIED:** Anonymous clients cannot write Firestore/Storage application data directly, and non-admin browser clients cannot write content. Anonymous passcode calls do cause the server to write `_security` rate-limit records. Admin browsers can write albums/photos/categories/homepage/site content directly; the seed owner has a narrow direct create/update exception for their own `users/{uid}` profile. Managed user/passcode writes remain Function-only.
- **VERIFIED:** Managed-user, passcode, deep-delete, cover-copy, private access, and ZIP functions perform server authorization; Admin SDK bypass is not left unchecked.
- **VERIFIED:** Plain passcodes are never persisted. Random salts and timing-safe hash comparison are used.
- **VERIFIED:** Passcode guests do not receive raw private Storage paths before validation and receive expiring signed URLs after validation.
- **VERIFIED:** ZIP objects are completely denied by Storage rules and distributed only by signed URL.
- **VERIFIED:** Owner edit/delete is blocked in UI and Functions; direct user-doc writes are denied except the narrow owner seed shape.
- **VERIFIED:** Direct public/account original reads require album/photo download flags under Storage rules, while admins explicitly bypass. This strength does not cover Function-signed `fullUrl` delivery, which currently bypasses those flags.

### Confirmed Vulnerabilities or Authorization Defects

1. **Critical: full-original/download-flag bypass.** Passcode/account Functions sign `fullUrl` for every original without checking `downloadsEnabled` or `photo.downloadEnabled`. `getAlbumAccountAccess` also omits a locked-visibility requirement, so any account/admin that passes assignment policy can invoke it for a public or locked album. The same bytes can be saved even when the UI disables Download and direct Storage rules deny them.
2. **Critical: durable token URLs undermine visibility transitions.** Public previews, covers, Highlights, signature images, and originals all use `getDownloadURL`. Previously obtained URLs can outlive later album locking, hiding, deactivation, or download disabling unless tokens/objects are revoked.
3. **Critical during fresh bootstrap: owner-email preemption if setup order is wrong.** Rules/Functions trust the Auth token email without checking `email_verified`. If Email/Password end-user sign-up is available and the designated owner Auth account has not already been seeded, hiding registration UI alone does not prevent an attacker from attempting Auth API registration for that address. Seed/control the owner Auth user before exposing the app/rules and redesign bootstrap around server-verified state.
4. **High: path/metadata mismatch exposure.** Storage cover, cycle, preview, and original rules authorize parent state but usually do not require the requested object to equal the Firestore `storagePath`/`previewPath`/`coverImagePath`. Orphan files can remain readable/listable under an authorized parent.
5. **High: multiple access methods conflict in UI.** A nominally authorized account prevents passcode input even when account delivery fails. Backend branches coexist, frontend branches do not.
6. **High: URL passcode exposure.** Automatic access reads `?code=` but never removes it. The secret remains visible in the address bar, browser history, copied URLs, and any surrounding logging/analytics surface; Hosting also defines no explicit Referrer-Policy. No persistent grant is stored, but the credential itself is needlessly retained.
7. **High: stale category authorization survives deletion.** Access checks compare user and album category ID strings without requiring a category document; deleting the category does not revoke access. Hiding is intentionally a filter-visibility choice, not an access revocation.
8. **High: unauthenticated rate-limit write amplification.** Passcode validation writes a key before album existence and permits unbounded caller-selected album IDs, creating unbounded `_security` documents.
9. **High: emulator safety gap.** The configured emulator command does not connect the app, creating a risk that local admin tests hit production.
10. **Medium: inactive/hidden media is denied to admins.** Homepage cycle, feature, and cover read rules omit explicit admin bypasses, conflicting with admin management UI.
11. **Medium: passcode hashes readable to every admin client.** An admin query returns hash/salt fields even though UI needs only labels/status. Combined with fast SHA-256, this increases offline-guessing impact after an admin session compromise.
12. **Medium: no Storage content/size validation.** Any authenticated admin can write arbitrary type/size content under allowed path patterns. Admin compromise already has high impact, but rules should constrain uploads.
13. **Medium: signed URL revocation delay and expiry UX.** Passcode/account changes do not revoke issued bearer URLs for 10-15 minutes, while the client ignores expiry and cannot renew cleanly.
14. **Medium: broad admin delegation.** Any admin can create more admins and edit/delete every non-owner admin. This may be intended, but there is no owner-only least-privilege boundary.
15. **Medium: owner identity is duplicated and publicly shipped.** The rules literal and `VITE_` build value reveal/configure a personal identity and can drift. The email is not a secret, but server authority should not depend on client config.
16. **Medium: Hosting has no explicit browser security-header policy.** `firebase.json` supplies only SPA rewrites/ignores; no CSP, Referrer-Policy, Permissions-Policy, or custom cache policy is defined.
17. **Low/medium: server logs include media identifiers.** ZIP logging records album IDs/counts and missing-original warnings include photo IDs and full Storage paths. Signed URLs/passcodes are not deliberately logged, but log access/retention still needs least privilege.

### Confirmed Security-Relevant Reliability Risks

- User lifecycle functions are not transactional across Auth/Firestore.
- Destructive content operations are not atomic across Firestore/Storage.
- Upload-manager album switching can combine stale photo rows with a new album ID and cause cross-album data loss/count drift.
- Cover-copy operations force public visibility and can override an explicit privacy choice.
- Public ZIP creation has no general rate limit, App Check enforcement, queue, or budget guard.
- Rate-limit documents lack TTL.
- ZIP success does not guarantee the requested set: disabled/unknown IDs and missing originals can be omitted without a response manifest.
- Direct album metadata reads reveal every locked album title/category/date/count/description and cover path. This is allowed by current rules and UI but must be an explicit privacy decision.
- Public photo documents expose original/preview Storage paths, original filenames, dimensions, sizes, and content types even when downloads are disabled. Storage rules still gate bytes, but metadata minimization is absent.
- Published Vite source maps expose source and public build-time constants.
- Query and document schemas are not validated. Malformed admin-authored documents can produce unexpected rule expressions or UI failures.

### Risks Requiring Further Testing

- **UNKNOWN:** Current Cloud IAM for signed URL generation (`iam.serviceAccounts.signBlob`).
- **UNKNOWN:** Whether App Check is enabled at the Firebase project level; Functions do not enforce it in source.
- **UNKNOWN:** Auth authorized domains and password policy.
- **UNKNOWN:** Storage bucket location relative to Functions region and resulting latency/egress.
- **UNKNOWN:** Firestore/Storage rule behavior under all missing-field and malformed legacy-document combinations; no emulator rule tests exist.
- **UNKNOWN:** Whether any existing Storage object carries a Firebase download token that exposes a formerly private object.
- **UNKNOWN:** Whether the platform-normalized `x-forwarded-for` value makes the first address used by `clientAddress()` trustworthy for direct non-browser callers; rate-limit bypass/spoof behavior needs a deployed or proxy-faithful test.
- **UNKNOWN:** Production CORS bucket configuration. Current image/iframe flow mostly avoids browser blob CORS, but assigned SDK blob reads and any future direct fetch need validation.

### Rebuild Security Baseline

- Centralize a pure authorization policy and generate/test equivalent Firestore, Storage, and Function cases.
- Exact-match every readable Storage object to metadata, or use opaque server delivery for all protected originals.
- Split `canViewOriginal` from `canDownloadOriginal` if view-only originals are a requirement.
- Use password-hard passcode hashes, server-only hash documents, rate-limit TTL, and audit events.
- Add emulator tests that prove every allow and deny branch for anonymous, passcode, album, category, global, admin, and owner roles.
- Never weaken rules to make the UI work; repair metadata/function contracts instead.

## 23. Rebuild Priorities

### P0 — Non-negotiable

| Pattern / outcome | Recommendation | Why |
|---|---|---|
| Existing album IDs and `/album/:albumId` links | **Preserve** | Public/shared URL compatibility |
| Public access without accounts | **Preserve** | Core product workflow |
| Firestore/Storage deny-by-default | **Preserve and strengthen** | Private media boundary |
| Passcode + account + admin authorization | **Redesign centrally** | Current duplication and UI conflict |
| Private photo delivery | **Replace with exact-path/short-lived delivery** | Prevent token/path leakage |
| View/download capability separation | **Replace** | Current signed full URL bypasses disabled downloads |
| Owner/admin backend authorization | **Preserve, simplify bootstrap** | Admin trust boundary |
| Firestore/Storage emulator wiring and rule tests | **Implement before features** | Prevent production writes and policy regressions |
| Existing Auth users/doc IDs/storage paths | **Investigate and migrate compatibly** | Avoid account/content loss |
| Individual/ZIP original bytes | **Preserve** | No quality loss |
| Idempotent delete/user operations | **Replace** | Current partial-failure risk |
| Album-bound admin photo state | **Replace** | Current stale-row race can delete across albums |
| Category grant lifecycle | **Replace** | Deletion currently leaves effective stale authorization |

### P1 — Important

| Pattern / outcome | Recommendation | Why |
|---|---|---|
| Cinematic public design | **Preserve direction, redesign implementation** | Product identity; current CSS is duplicated |
| Homepage content management | **Preserve and schema-validate** | Owner control |
| Signature and Highlights images | **Preserve storage/data compatibility** | Existing content |
| Rotating vs masonry Highlights | **Investigate product choice** | Product brief and current UI differ |
| Album/category/search/date filters | **Preserve; repair data model** | Public usability |
| Real category ordering | **Implement** | Intended admin workflow |
| Assigned-user login/return | **Redesign** | Current dead-end |
| Upload preview pipeline | **Preserve concept, improve worker/job handling** | Performance and original quality |
| ZIP generation | **Preserve small synchronous path; add async large path** | Reliability |
| Loading/error/empty/permission states | **Standardize** | Current uneven behavior |
| Accessibility and keyboard dialogs | **Redesign** | Current defects |
| Audit events and admin diagnostics | **Implement** | Operational confidence |
| Route-level code splitting/image caching | **Implement** | Public performance |

### P2 — Enhancement

- Slug aliases and SEO-friendly album URLs while retaining ID redirects.
- Zoom/pan and keyboard next/previous in photo viewer.
- Download job notifications and archive expiry policies.
- Contact links, booking form integration, social metadata, sitemap, and richer SEO.
- Image focal-point controls, responsive `srcset`, AVIF/WebP previews, and blur placeholders.
- Admin storage usage, download counts, access history, and failed-job diagnostics.

## 24. Recommended Rebuild Architecture

This section is a **recommendation**, not current behavior. React, TypeScript, Vite, and Firebase remain appropriate if the team is willing to test Firebase rules/functions rigorously.

### Suggested Frontend Layout

```text
src/
  app/
    router.tsx
    providers.tsx
    error-boundary.tsx
  domain/
    albums/
      album.schema.ts
      album.repository.ts
      album.authorization.ts
    categories/
    users/
    homepage/
    downloads/
  firebase/
    client.ts
    emulators.ts
    converters.ts
    paths.ts
  features/
    public-home/
    album-viewer/
    access-gate/
    auth/
    admin-albums/
    admin-users/
    admin-homepage/
  components/
    ui/
    media/
    feedback/
  styles/
    tokens.css
    base.css
    components.css
  test/
    factories/
    emulator/
```

Functions should similarly split `auth`, `access`, `passcodes`, `downloads`, `media`, `users`, and `deletes` modules with one shared validated policy package.

### Data Contracts

- Define runtime schemas with a small validator (for example Zod) and derive TypeScript types.
- Use Firestore converters at every repository boundary.
- Introduce `schemaVersion` and migration readers rather than ad hoc view-level string rewrites.
- Store category `sortOrder`; prohibit name-only category assignment after migration.
- Keep `categoryName` as an optional snapshot if desired, but update it through a server transaction or render from category data.
- Model `viewOriginalEnabled` separately from `downloadsEnabled` if both behaviors are needed.
- Add `createdBy`, `updatedBy`, and append-only audit events for admin actions.
- Make category deletion a guarded server operation that either blocks while referenced or transactionally migrates albums and grants. Do not authorize against a deleted category ID.

### Centralized Authorization

- Create a framework-independent `evaluateAlbumAccess(user, album)` with explicit reason codes.
- Mirror the exact cases in Firestore rules, Storage rules, Functions unit tests, and emulator integration tests.
- Do not trust a client-provided role, user ID, category ID, or download flag. Functions load all authoritative data.
- Return access capabilities such as `canViewPreview`, `canViewOriginal`, `canDownload`, and `canManage`, rather than one overloaded boolean.
- Let a signed-in user still submit a passcode. Access grants should be additive.
- Bind every destructive admin row/action to both the displayed resource ID and its owning album ID; discard stale snapshots on selection changes.

### Secure Media Delivery

- Public covers/Highlights/previews may remain rule-readable if they are intentionally public and exact path matches are enforced.
- Never call `getDownloadURL` for a private or revocable original.
- Treat every asset that can transition from public to hidden/private as revocable; existing Firebase download tokens must be inventoried and rotated/deleted during migration, not merely hidden by new rules.
- For protected content, return short-lived signed URLs or stream through an authorized endpoint. Keep expiration short and avoid logging full URLs.
- Model signed-URL expiry in client state and renew only after reauthorization; do not leave an apparently unlocked page with silently expired media.
- Consider signed cookies/CDN only if scale justifies it.
- Store generated ZIPs private, include an expiry/lifecycle policy, and use Cloud Tasks/Run job semantics for large albums.

### Admin and Error Architecture

- Use nested admin routes so refresh/back/deep links retain the selected tool.
- Put Firebase writes in repositories/use-cases, not components.
- Add structured error codes, retry actions, partial-failure reconciliation, and idempotency keys.
- Use a shared form/schema layer and an accessible dialog primitive with focus trap, Escape, restore-focus, and pending-state protection.
- Use paginated lists and server-side jobs for large albums/users.

### Testing

- Unit: schema parsing, role matrix, category fallback, filename/path construction, ZIP manifest, home-content migration.
- Rules: Firestore and Storage emulator allow/deny matrix for every principal/action.
- Function: callable auth/input tests against emulators; mock/fixture signed URL layer where needed.
- Integration: upload/create/delete compensation and account/passcode access.
- E2E: public album, locked passcode, assigned login, admin CRUD, downloads, mobile nav, keyboard dialogs.
- Visual: desktop/mobile screenshots with representative landscape/portrait/square image sets.

### Performance and Accessibility

- Lazy-load admin and album-viewer route bundles.
- Resolve previews incrementally with bounded concurrency and per-item failures.
- Generate multiple preview sizes server-side or during upload; set immutable public cache headers on versioned public paths.
- Reserve image aspect ratios to prevent layout shift.
- Keep semantic landmarks, visible focus, labeled filters, reduced motion, keyboard viewer controls, and meaningful alt-text rules.

## 25. Migration and Compatibility

### Firestore Documents

- Preserve existing document IDs for users, categories, albums, photos, Highlights images, and the `primary` feature doc.
- Add tolerant readers for missing timestamps/fields; current `orderBy` queries omit documents without the ordered field.
- Introduce `schemaVersion` through an idempotent, dry-run-capable Admin SDK migration.
- Convert name-only album categories to real IDs by normalized-name matching. Flag ambiguous/duplicate names for manual review.
- Recompute `photoCount` from subcollections rather than trusting potentially drifted counters.
- Decide whether locked album metadata remains publicly discoverable before changing album rule shape.

### Firebase Authentication Users

- Keep Auth UIDs; `users/{uid}` and assignment arrays depend on them.
- Reconcile Auth users without profiles and profiles without Auth users before cutover.
- Preserve owner identity but replace three-source configuration drift with one controlled bootstrap procedure.
- Do not force password resets unless a deliberate communication/migration plan exists.

### Storage Objects

- Keep current original paths and bytes; never re-encode originals.
- Validate every photo path exists and compare metadata object paths against Firestore.
- Inventory orphan covers, previews, originals, homepage files, and ZIP caches before deletion.
- New exact-match rules must account for current path formats and can be deployed only after metadata is repaired.
- Inventory and rotate/remove download tokens on previews, covers, Highlights, signature images, and originals that should now be revocable/private. A rules-only migration does not invalidate existing token URLs.

### Album URLs and Slugs

- Continue `/album/:albumId` indefinitely or redirect it to a canonical slug+ID route.
- Do not make current non-unique `slug` the sole lookup key without a collision migration.
- Query-string passcodes are a product requirement; preserve handling while minimizing history/referrer exposure after validation.

### Passcodes and Assignments

- Existing SHA-256 hash records cannot be converted to a password-hard KDF without the plain passcode. Support a legacy verifier and rehash on successful use, or require admin reset.
- Preserve multiple active/inactive passcodes and their labels.
- Preserve allowed album/category arrays, but move to scalable grant documents only with dual-read/dual-write and verified migration.
- Remove references to deleted/nonexistent albums/categories after a dry-run report. Until both album `categoryId` and user `allowedCategoryIds` are repaired, stale deleted-category IDs remain effective authorization grants.

### Homepage Configuration

- Preserve `homepageCycleImages` as a compatibility source even if renamed in new domain code.
- Preserve `homepageFeatureImages/primary` and `siteContent/home`.
- Persist old `photoLogLabel`/`photoLogCaption` migration once rather than rewriting only at read time.
- Clarify whether Highlights should rotate, remain masonry, or offer both presentation modes before changing data.

## 26. Acceptance Criteria

Every P0/P1 criterion below is testable and should run in Firebase emulators plus a staging project where signed URLs are required.

| ID | Priority | Starting state / role | Action | Expected visible result | Expected backend/authorization result | Failure behavior |
|---|---|---|---|---|---|---|
| AC-01 | P0 | Anonymous; public album with photos | Open album | Metadata, previews, viewer render without login | Only public docs/paths allowed | Missing/denied item shows scoped recovery, not total leak/failure |
| AC-02 | P0 | Anonymous; public album downloads enabled | Download one original | Browser attachment starts with original filename | Server/rules authorize exact original path and short expiry | Error is visible; no permanent private token |
| AC-03 | P0 | Public/passcode/account user; album or photo downloads disabled | Open viewer, inspect access payload, and attempt every download path | Preview or explicitly authorized view-only derivative may render; no save-original control | No attachment URL or equivalent full-original bearer URL is returned unless a separately modeled view capability intentionally allows the same bytes | Direct rules, Functions, cached/token URLs, and ZIP all deny original download; no security reliance on context-menu blocking |
| AC-04 | P0 | Anonymous; locked album | Open URL | Public metadata/cover policy only, then access gate | No photo doc/path/URL read before grant | Permission errors do not reveal paths |
| AC-05 | P0 | Anonymous; locked album with valid passcode | Submit passcode | Photos appear for current page session | Server rate-limits, verifies password-hard/legacy hash, returns short-lived exact URLs | Invalid code gives generic error; no grant persists |
| AC-06 | P0 | Anonymous; locked album URL with `?code=` | Open URL | Code auto-submits once; photos appear if valid; visible URL/history are scrubbed after capture | Same checks as manual form; no persistent grant or plaintext credential storage/logging | Refresh without the original code relocks; deliberately reopening the original shared URL revalidates; invalid code remains recoverable |
| AC-07 | P0 | Signed-in user assigned one album | Open assigned/unassigned albums | Assigned opens; unassigned offers passcode if available | Rules/functions allow only assigned ID | Denial cannot be bypassed by client profile edits |
| AC-08 | P0 | Trusted user assigned a category | Open current and newly created category albums | Both open | Category-ID grant evaluated server-side | Deleted/stale category does not grant unintended albums |
| AC-09 | P0 | Trusted user with global access | Open current and future locked album | Both open | Global flag checked from authoritative profile | Revocation blocks new requests promptly |
| AC-10 | P0 | Signed-in assigned user; account delivery fails; valid passcode exists | Submit passcode | Passcode branch succeeds | Access methods are additive | Account failure does not suppress prompt |
| AC-11 | P0 | Owner/admin and private album | Open/manage content | Full access | Backend derives role from profile/owner bootstrap | UI hiding is never sole control |
| AC-12 | P0 | Non-admin client | Call every admin write/function directly | Permission-denied result | Rules/functions deny every operation | No partial mutation |
| AC-13 | P0 | Admin; new photo files and rapid album switching | Batch upload, switch albums, then inspect/delete a row | Every row clearly belongs to the selected album; stale rows disappear before actions enable | Original bytes unchanged; preview metadata/doc/count mutate only the owning album | Failed/stale actions are blocked and cannot delete one album's files while decrementing another |
| AC-14 | P0 | Admin; large album | Delete album | Job progress then album disappears | Idempotent paged deletion removes all known docs/files | Retry resumes safely; no 500-write failure |
| AC-15 | P0 | Admin; user lifecycle operation fails midway | Retry create/update/delete | UI reports exact reconciled state | Auth/profile remain consistent or compensating job recorded | Never report false success |
| AC-16 | P0 | Any local developer | Enable emulator flag and run app | Clear emulator indicator; no production content | All Auth/Firestore/Storage/Functions calls use emulators | App refuses destructive local admin work when flag/config mismatch |
| AC-17 | P0 | Rule test suite principals | Run allow/deny matrix | Test report passes | Exact storage paths and every role branch enforced | Any unexpected allow fails CI |
| AC-18 | P0 | Public/passcode/account/admin ZIP scenarios | Request valid/invalid ZIP | Valid attachment starts; invalid clearly denied | Exact photo set, flags, auth, expiry, and private cache enforced | Large jobs queue rather than time out |
| AC-19 | P0 | Original JPEG/other supported source | Download original and compare hash | Download completes | Hash equals uploaded original | Any transformation is a release blocker |
| AC-20 | P1 | Anonymous desktop/mobile | Navigate Home/Highlights/Albums/About/Login | All controls visible, named, keyboard reachable | No writes | Focus and reduced-motion behavior remain correct |
| AC-21 | P1 | Homepage with missing/slow content/images | Load page | Stable skeleton/default/empty states without layout collapse | Only public docs/objects requested | Errors have retry or useful fallback |
| AC-22 | P1 | Mixed portrait/landscape/square Highlights | View section | No image distortion; section fills available width | Versioned public previews cache correctly | Per-image failures do not remove all images |
| AC-23 | P1 | Albums across titles/categories/dates | Search/filter combinations | Results and empty state match criteria | No unauthorized metadata query added | Category failure retains usable fallback |
| AC-24 | P1 | Admin; category CRUD/order | Create, rename, reorder, hide, delete | Public chips reflect stable order/visibility, including during listener failure | Album links/permissions migrate or block unsafe delete; authorization requires a live intended grant | No stale deleted-category grant; hidden status retains its documented presentation-only meaning and never reappears through fallback chips |
| AC-25 | P1 | Admin; homepage manager | Replace signature and reorder/toggle Highlights | Public page updates predictably | Old files cleaned; exact paths authorized | Partial failure is recoverable |
| AC-26 | P1 | Admin; site content | Edit every exposed field | Each field changes its named public element | Validated versioned content writes | Invalid sizes/types rejected with field errors |
| AC-27 | P1 | Keyboard-only viewer/modal user | Open and close dialogs, move photos | Focus trapped/restored; Escape and controls work | No unauthorized prefetch | Background does not scroll/interact |
| AC-28 | P1 | Unknown route or missing album | Navigate directly | Branded 404/not-found with Home/Albums recovery | No unintended Firebase reads | Error does not expose IDs/paths beyond requested URL |
| AC-29 | P1 | Admin Overview with one failed listener | Open dashboard | Loaded cards and scoped error/retry display | Permission/service error logged safely | Counts never silently imply zero |
| AC-30 | P1 | Build on clean clone | Install, type-check, lint, test, build | All commands pass reproducibly | No secret/example file missing | CI blocks deployment on failure or dirty generated output |
| AC-31 | P0 | An asset was public, then album/cover/Highlight is made private/hidden | Request its previously issued Firebase URL | Old URL no longer returns protected bytes within the documented revocation window | Token/object generation is rotated/deleted or delivery is expiry-based | Rules-only hiding is not accepted as revocation proof |
| AC-32 | P0 | Anonymous caller without a valid album | Submit many passcode requests using changing album IDs | Generic bounded errors, no album disclosure | No unbounded rate-limit document creation; App Check/rate limits/cost guard apply before persistent writes | Abuse test stays within fixed document/cardinality budget |
| AC-33 | P0 | Trusted user and album retain a category ID whose category document was deleted | Open locked album | Access is denied unless another live grant applies | Authorization validates/migrates grant lifecycle atomically | UI prediction and all backend layers agree |
| AC-34 | P1 | Admin pauses a Highlight, hides a cover, or manages an inactive signature | Open admin media manager | Authorized admin sees an explicit private preview/status while public visitor cannot | Admin exact-path read succeeds; anonymous read and old token checks fail | Preview failure is shown distinctly from no image |
| AC-35 | P1 | Private gallery remains open beyond signed URL expiry | Continue viewing/downloading | UI renews after reauthorization or returns to access gate with clear message | Expired bearer URLs fail and replacements require current access | No silent broken-image state or permanent unlock |
| AC-36 | P1 | User requests selected ZIP containing valid, disabled, nonexistent, and missing-object photos | Prepare ZIP | UI reports exact included/omitted set or request fails clearly | Server validates exact requested manifest and returns omission reasons | Success never silently drops requested files |
| AC-37 | P1 | Reduced-motion preference enabled | Use nav, hash link, and hero CTAs | Section changes are immediate/non-animated | JS and CSS both honor media preference | No explicit smooth-scroll call bypasses preference |
| AC-38 | P1 | Admin saves every site-content control, including minimum title sizes | Reload desktop/mobile homepage | Each labeled control changes the named visible element and sizes match documented bounds | Validated `siteContent/home` persists only supported fields | Unused/misleading controls are rejected or removed; hardcoded public copy is explicitly documented |
| AC-39 | P0 | Fresh project before owner profile exists; anonymous attacker knows configured owner email | Attempt end-user Auth sign-up/login and owner-profile write | Attacker cannot become owner; legitimate seeded owner can complete documented bootstrap | Server verifies pre-seeded UID/claim or equivalent trusted bootstrap, including email-verification policy | Deployment is blocked until owner bootstrap test passes |
| AC-40 | P1 | Staging Hosting deployment | Inspect HTML/assets and exercise Firebase/media routes | Site works under an explicit least-privilege browser header policy | CSP/connect/image sources, referrer behavior, permissions, and immutable hashed-asset caching are intentional | Header violations are visible in staging and block promotion |
| AC-41 | P1 | Admin; valid real category exists | Create and edit public/locked albums, description/date/download policy, category, and cover visibility | Cards and album pages reflect each saved field without stale category names | Schema-validated writes preserve IDs/timestamps; selected category is a real document; hidden-cover object remains admin-readable and anonymous-denied | Invalid fields and partial cover-copy failure are reported without silently publishing a cover |
| AC-42 | P1 | Admin; locked album with two active passcodes | Create, pause, resume, and delete each passcode; test both codes as a guest | Only active codes open the album; revocation has a clear admin pending/success/error state | Hash/salt stay server-only; mutations validate album/passcode existence and create audit events | One failed mutation cannot create a hashless passcode record or show false success |
| AC-43 | P1 | Trusted/limited user follows an assigned locked-album URL and is signed out | Sign in from the album access flow | User returns to the requested album, not the admin dashboard; assigned access opens and denial leaves passcode recovery available | Return target is validated as a local route; backend still evaluates assignments | Invalid/expired credentials preserve a safe recoverable destination and expose no private media |
| AC-44 | P1 | Owner/admin performs content, access, passcode, user, and destructive actions | Review operational history/diagnostics | Authorized operator sees actor, action, target, outcome, and safe failure detail | Append-only audit records use server identity/time, redact secrets/URLs, and are denied to non-admins | Audit-write failure follows an explicit block-or-alert policy and never silently invents success |
| AC-45 | P1 | Clean production build on representative mobile and desktop networks | Load homepage, then navigate to album/admin routes | Public first view meets documented image/layout budgets; admin code loads only when requested | Route chunks and versioned derivatives use intentional cache policy; no source map or token unintentionally publishes sensitive implementation data | Budget regressions fail CI or require an explicit reviewed exception |
| AC-46 | P0 | Redacted copy of legacy Auth users, Firestore documents, Storage paths, album IDs, passcodes, and assignments | Run migration dry-run, migrate staging, then open old links and exercise every access branch | Existing album URLs/content/accounts continue working or show a documented remediation state | Migration is idempotent, preserves original bytes, reports orphans/stale category grants, and never logs passcodes or private URLs | Re-run and rollback are proven before production; unresolved records block cutover |
| AC-47 | P1 | Owner has selected masonry, rotation, or an explicit supported Highlights mode | Load homepage with zero, one, and mixed-aspect featured images | Chosen mode, signature, hero, About, and section navigation remain cinematic, responsive, editable, and distortion-free | Only active exact-path public media is requested; inactive media remains private | Missing image/content data yields stable fallback/empty states rather than filenames, broken boxes, or layout collapse |
| AC-48 | P1 | Owner plus a non-owner admin and another admin profile | Attempt admin creation, promotion, demotion, and deletion according to the approved delegation policy | Controls expose only permitted role transitions and explain denials | Functions enforce the same owner-only or delegated-admin boundary; owner remains immutable | Direct callable requests cannot exceed the caller's delegation authority or partially mutate Auth/profile state |
| AC-49 | P1 | Admin; album with multiple photos and one selected cover | Delete one non-cover photo, then the cover photo | Confirmation identifies the exact album/photo; counts and cover state remain truthful | Idempotent operation deletes exact metadata/original/preview and repairs count/cover reference atomically or through a reconciled job | Missing object/doc and retry paths are reported and cannot decrement another album |

## 27. Recommended Rebuild Order

1. **Data contracts:** Inventory/export redacted schema statistics; define runtime schemas, path constants, schema versions, and compatibility readers.
2. **Firebase emulator setup:** Add client connectors and a hard local/staging/project guard; seed synthetic public/private/admin fixtures only.
3. **Firestore and Storage rules:** Implement exact-path, deny-by-default rules and exhaustive emulator tests before UI work.
4. **Authentication:** Implement email/password session, owner bootstrap, managed profile reconciliation, logout, and non-admin return routing.
5. **Authorization:** Centralize capabilities and prove anonymous/passcode/album/category/global/admin/owner branches.
6. **Public gallery:** Rebuild homepage shell, album discovery, filters, cards, responsive states, and 404.
7. **Passcode access:** Add server-only hash verification, rate limit/TTL, in-memory grant response, and additive fallback UI.
8. **User-assigned access:** Implement album/category/global flows and permission-denied recovery.
9. **Downloads:** Add secure individual view/download, selected ZIP, whole ZIP, exact-byte tests, and queued large jobs.
10. **Administrator tools:** Build routed modules for albums, uploads, covers, categories/order, passcodes, users, content, deletion jobs, and diagnostics.
11. **Featured homepage content:** Migrate signature and legacy cycle documents; implement the chosen masonry/rotation mode.
12. **Migration:** Dry-run Auth/Firestore/Storage reconciliation, repair category IDs/counts/paths, then staged dual compatibility.
13. **Testing:** Unit, rule, function integration, E2E, accessibility, responsive visual, performance, and failure-injection suites.
14. **Deployment validation:** Preview channel, staging Functions/IAM checks, production read-only smoke test, controlled cutover, rollback plan.

## 28. Open Questions

Only questions not answerable from repository/source-safe testing are listed.

1. **Should Highlights rotate, remain masonry, or support both?** Product context says rotating photographs; current redesign and admin copy say masonry. The deleted component proves an earlier rotation implementation. This choice affects component behavior, accessibility, and content fields. Best assumption: preserve current masonry and add an explicit presentation setting only after owner confirmation.
2. **Should locked album title/category/date/description and cover be publicly discoverable?** Current Firestore rules and cards say yes, but "private album" could imply hidden discovery. This determines album query/rule design. Best assumption: keep discoverable locked cards with optional public cover because that is current behavior.
3. **May users view full-resolution originals when downloads are disabled?** Direct Storage rules/public UI say no, but protected access Functions currently return full originals anyway. Because browser-visible full bytes are inherently saveable, this determines whether `downloadsEnabled` is a real security control or only a UI preference. Best assumption: provide preview-only viewing when downloads are disabled unless the owner explicitly accepts that full-resolution view-only access cannot prevent saving.
4. **What maximum album/photo size must production support?** No limits or representative scale policy is in the repo. This determines pagination, upload strategy, ZIP queue resources, and pricing. Best assumption: design for thousands of photos and async ZIP jobs above a configurable threshold.
5. **Which camera formats must upload support?** UI accepts browser-decodable `image/*`; RAW/HEIC support is not defined. This determines preview infrastructure. Best assumption: JPEG/PNG/WebP initially, originals of other approved formats through server thumbnail generation.
6. **Are current service-account signing permission and Function quotas fixed?** Repository cannot show IAM/quota. This determines whether signed URL/ZIP staging tests can pass. Best assumption: treat IAM as an explicit pre-deploy gate.
7. **What are the real Instagram, email, and booking destinations?** Only editable labels/placeholders exist and private contact data must not be inferred. This determines link schemas and CTA behavior. Best assumption: keep clearly disabled placeholders until owner supplies values.
8. **What retention/lifecycle policy should apply to ZIPs, audit logs, passcode attempts, and deleted media?** No cloud lifecycle/TTL config exists. This determines cost, privacy, and recovery. Best assumption: short ZIP lifecycle, Firestore TTL for attempts, append-only audit retention, and a deliberate soft-delete window.
9. **Should additional admins remain supported, and may admins appoint/delete peers?** The owner is currently described as sole/primary, but UI/functions allow any admin to create more admins and edit/delete non-owner admins. This affects least privilege. Best assumption: preserve additional admin support but reserve admin-role grants/deletion to owner unless explicitly approved otherwise.
10. **Is there production data with stale/missing timestamps, deleted category IDs, or download tokens?** Safe review did not enumerate private documents/objects. This determines migration scripts. Best assumption: expect legacy inconsistencies and require a redacted dry-run report.
11. **Is Email/Password end-user sign-up disabled or otherwise controlled in the Firebase project, and is the owner Auth identity verified/pre-seeded?** The repository has no registration UI but `firebase.json` does not establish cloud Auth policy, while owner rules trust token email without `email_verified`. This determines bootstrap takeover risk. Best assumption: treat the setting as unsafe/unknown until a staging Auth-policy test proves otherwise.

## 29. Evidence Index

| Claim area | Exact repository evidence |
|---|---|
| Routes and global providers | [`src/App.tsx`](src/App.tsx): `HashScroller`, `App` |
| Auth/session/owner direct bootstrap | [`src/contexts/AuthContext.tsx`](src/contexts/AuthContext.tsx): `ensureOwnerProfile`, `AuthProvider` |
| Admin route gate | [`src/components/ProtectedRoute.tsx`](src/components/ProtectedRoute.tsx): `ProtectedAdminRoute` |
| Login behavior | [`src/pages/LoginPage.tsx`](src/pages/LoginPage.tsx): `from`, `handleSubmit` |
| Role mirror | [`src/utils/access.ts`](src/utils/access.ts): `canUserAccessAlbum` |
| Frontend models | [`src/types.ts`](src/types.ts): all interfaces |
| Defaults/config constants | [`src/constants.ts`](src/constants.ts): `DEFAULT_HOME_CONTENT`, `PUBLIC_CATEGORY_PRESETS` |
| Firebase Web config/env | [`src/config/firebase.ts`](src/config/firebase.ts) |
| Firestore readers/writers | [`src/services/galleryService.ts`](src/services/galleryService.ts): every `listen*`, category/album/photo/home writes |
| Callable wrappers | [`src/services/callables.ts`](src/services/callables.ts) |
| Storage read/upload/download helpers | [`src/services/storageService.ts`](src/services/storageService.ts) |
| Homepage composition | [`src/pages/HomePage.tsx`](src/pages/HomePage.tsx) |
| Hero/signature | [`src/components/portfolio/PortfolioHero.tsx`](src/components/portfolio/PortfolioHero.tsx), [`src/components/HomepageFeature.tsx`](src/components/HomepageFeature.tsx) |
| Highlights behavior | [`src/components/portfolio/FeaturedHighlights.tsx`](src/components/portfolio/FeaturedHighlights.tsx) |
| Albums/search/categories/date | [`src/components/GallerySection.tsx`](src/components/GallerySection.tsx), [`src/components/CategoryFilterChips.tsx`](src/components/CategoryFilterChips.tsx) |
| Album card/cover/status | [`src/components/AlbumCard.tsx`](src/components/AlbumCard.tsx) |
| Album access orchestration | [`src/pages/AlbumPage.tsx`](src/pages/AlbumPage.tsx): `hasAccountAccess`, `submitPasscode`, signed/direct branches |
| Viewer/selection/download UI | [`src/components/PhotoGrid.tsx`](src/components/PhotoGrid.tsx) |
| Protected full-original flag bypass | [`functions/index.js`](functions/index.js): `signedAlbumPhotos` versus `createPhotoDownloadUrl` flag checks |
| Passcode form | [`src/components/PasscodeAccess.tsx`](src/components/PasscodeAccess.tsx) |
| Navigation/mobile menu | [`src/components/Navigation.tsx`](src/components/Navigation.tsx) |
| Admin tab architecture | [`src/pages/AdminDashboard.tsx`](src/pages/AdminDashboard.tsx), [`src/admin/AdminLayout.tsx`](src/admin/AdminLayout.tsx) |
| Album/passcode administration | [`src/admin/AlbumManager.tsx`](src/admin/AlbumManager.tsx), [`src/admin/PasscodeManager.tsx`](src/admin/PasscodeManager.tsx) |
| Upload/cover/delete | [`src/admin/UploadManager.tsx`](src/admin/UploadManager.tsx) |
| Cross-album stale-row hazard | [`src/admin/UploadManager.tsx`](src/admin/UploadManager.tsx): `selectedAlbumId` photo listener and `deletePhoto` |
| Category administration | [`src/admin/CategoryManager.tsx`](src/admin/CategoryManager.tsx) |
| User/permission administration | [`src/admin/UserManager.tsx`](src/admin/UserManager.tsx) |
| Homepage image administration | [`src/admin/HomepageImageManager.tsx`](src/admin/HomepageImageManager.tsx) |
| Site-content administration | [`src/admin/SiteContentManager.tsx`](src/admin/SiteContentManager.tsx) |
| Dashboard statistics | [`src/admin/DashboardOverview.tsx`](src/admin/DashboardOverview.tsx) |
| Preview generation/concurrency | [`src/utils/images.ts`](src/utils/images.ts), [`src/utils/async.ts`](src/utils/async.ts) |
| Function policy and all 13 endpoints | [`functions/index.js`](functions/index.js): `canAuthAccessAlbum`, `passcodeIsValid`, all `exports.*` |
| Firestore enforcement | [`firestore.rules`](firestore.rules): `hasAlbumAccess`, collection matches |
| Storage enforcement | [`storage.rules`](storage.rules): `hasAlbumAccess`, path matches |
| Admin inactive-media denial | [`storage.rules`](storage.rules): `homepageCycle`, `homepageFeature`, and `covers` read conditions |
| Indexes | [`firestore.indexes.json`](firestore.indexes.json) |
| Hosting/Functions/emulators | [`firebase.json`](firebase.json) |
| Build output | [`vite.config.ts`](vite.config.ts), [`package.json`](package.json) |
| Visual tokens/layout/accessibility | [`src/styles.css`](src/styles.css) |
| Setup claims and drift | [`README.md`](README.md), [`.gitignore`](.gitignore) |

## 30. Final Readiness Assessment

| Area | Confidence | Rationale |
|---|---:|---|
| Feature inventory | 98/100 | Complete source-wide search, historical deleted components, UI state/error review, and public smoke tests; private cloud-only behavior remains unexecuted. |
| Route inventory | 100/100 | `App` has four explicit routes and no wildcard; representative routes and redirect were observed. |
| Data-model understanding | 96/100 | Every collection/subcollection/path, current field, legacy home-content field, and writer was traced. Private production legacy shapes were not enumerated. |
| Access-control understanding | 97/100 | Client, both rules files, and all Functions were compared, including signed-URL bypass, stale categories, malformed-role drift, and admin exceptions. No emulator matrix exists. |
| Security-rule understanding | 95/100 | Every match/helper and Function bypass was reviewed, including admin read omissions and token revocation limits. Rules were not compiled/tested with Firebase CLI. |
| Admin workflow understanding | 93/100 | Every manager and server call was traced, including stale selection and partial-failure paths. No authenticated write-capable test was performed. |
| Visual-design understanding | 97/100 | Full cascade/components and prior desktop/mobile observations were reviewed; authenticated admin visual states were not opened. |
| Deployment understanding | 88/100 | Config, scripts, environment-name boundaries, output, runtime, and IAM/quota requirements are mapped. Actual cloud IAM, quota, App Check, lifecycle, Auth settings, and deployed indexes remain unknown. |
| Ability for another agent to rebuild | 97/100 | P0/P1 contracts, effective authorization contradictions, migration risks, acceptance criteria, evidence, and build order are explicit. Remaining product/cloud decisions are isolated in Open Questions. |

Overall, another senior agent can rebuild the system without guessing its current architecture. The rebuild should not begin by copying UI components. It should begin with versioned data contracts, emulator isolation, exact Storage authorization, and one tested access policy, then layer the public portfolio and administration experience on top.
