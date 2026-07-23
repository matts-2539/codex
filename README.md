# Stock Photo Gallery

A deployable React + Firebase photography gallery with public albums, locked albums, owner-created user accounts, admin content management, passcode access, full-resolution downloads, and short-lived private download URLs.

## Stack

- React + Vite
- Firebase Hosting
- Firebase Auth
- Firestore
- Firebase Storage
- Cloud Functions for passcodes, user creation, safe deletes, cover copying, and ZIP downloads

## Local Setup

1. Install dependencies.

```bash
npm install
cd functions
npm install
cd ..
```

2. Create a Firebase project in the Firebase Console.

3. Enable Firebase products.

- Authentication: enable Email/Password sign-in.
- Firestore: create a database.
- Storage: create a default bucket.
- Functions: enable Cloud Functions.
- Hosting: enable Firebase Hosting.

4. Copy config files.

```bash
cp .env.example .env
cp .firebaserc.example .firebaserc
cp functions/.env.example functions/.env
```

5. Replace Firebase values in `.env`.

```bash
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=YOUR_PROJECT_ID.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=YOUR_PROJECT_ID
VITE_FIREBASE_STORAGE_BUCKET=YOUR_PROJECT_ID.appspot.com
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...
VITE_FIREBASE_FUNCTIONS_REGION=us-central1
VITE_OWNER_EMAIL=OWNER_EMAIL_HERE
```

6. Replace `OWNER_EMAIL_HERE`.

Use the real owner email in both files:

```bash
VITE_OWNER_EMAIL=matthewstock08@icloud.com
OWNER_EMAIL=matthewstock08@icloud.com
```

The frontend value is used for display/setup consistency. The Cloud Functions value is the source of truth for automatically creating/updating the owner Firestore profile.

7. Set your Firebase project id in `.firebaserc`.

```json
{
  "projects": {
    "default": "YOUR_PROJECT_ID"
  }
}
```

8. Seed the first owner account in Firebase Authentication.

- Go to Firebase Console > Authentication > Users.
- Add a user with `matthewstock08@icloud.com`.
- Set a password.
- Deploy Functions.
- Log in through the site.

When this email logs in, the `ensureCurrentUserProfile` callable automatically creates or updates `users/{uid}` with `role: "owner"`. Owner accounts cannot be deleted or demoted through the dashboard functions.

## Run Locally

```bash
npm run dev
```

The Vite dev server will print a local URL.

## Deploy

Install Firebase CLI if needed:

```bash
npm install -g firebase-tools
firebase login
```

Deploy rules and indexes:

```bash
npm run deploy:rules
```

Deploy Functions:

```bash
npm run deploy:functions
```

Build and deploy Hosting:

```bash
npm run build
npm run deploy
```

## Security Model

Storage files are not globally public by default.

Public-safe files:

- `homepageCycle/{imageId}/...` is readable only when `homepageCycleImages/{imageId}.active == true`.
- The signature image path is readable only when it exactly matches the active
  `homepageFeatureImages/primary.storagePath` value.
- `albums/{albumId}/covers/...` is readable only when the album has `showCoverPublicly == true`.
- Public album previews are readable by anyone.
- Public album originals are readable by anyone only when the album has `downloadsEnabled == true` and the photo has `downloadEnabled == true`.

Locked/private files:

- Locked album photo metadata is readable only by signed-in users with Firestore permissions.
- Locked album previews/originals are readable through Storage rules only for authenticated users with album access.
- Guests with passcodes never receive permanent Firebase Storage download tokens.
- Guest passcode access goes through `validateAlbumPasscode`, which checks salted SHA-256 hashes in Firestore and returns short-lived signed URLs.
- Passcode attempts are rate-limited in Cloud Functions by album and client address.
- The app keeps passcode access in memory for the current page load. It does not save passcode unlocks in local storage.
- `/album/albumId?code=PASSCODE` resubmits the code on that page load.

Admin writes are enforced by Firestore and Storage rules. The dashboard hiding a button is never the only protection.

## Passcodes

Passcodes are created through Cloud Functions. Firestore stores:

```js
{
  label,
  passcodeHash,
  passcodeSalt,
  active,
  createdAt,
  updatedAt
}
```

Plain passcodes are not stored. Admins can add, pause, and delete passcode records, but cannot recover a plain passcode later.

## Final Firestore Model

```txt
users/{uid}
  email
  displayName
  role: "owner" | "admin" | "trusted" | "limited"
  allAccess
  allowedAlbumIds
  allowedCategoryIds
  createdAt
  updatedAt
  lastLoginAt

categories/{categoryId}
  name
  slug
  visibleInDropdown
  createdAt
  updatedAt

albums/{albumId}
  title
  slug
  description
  categoryId
  categoryName
  month
  year
  visibility: "public" | "locked"
  downloadsEnabled
  coverImagePath
  showCoverPublicly
  photoCount
  createdAt
  updatedAt

albums/{albumId}/photos/{photoId}
  storagePath        # full-resolution original
  previewPath        # smaller grid preview
  filename
  originalFilename
  contentType
  size
  width
  height
  downloadEnabled
  createdAt

albums/{albumId}/passcodes/{passcodeId}
  label
  passcodeHash
  passcodeSalt
  active
  createdAt
  updatedAt

homepageCycleImages/{imageId}
  storagePath
  filename
  order
  active
  createdAt

homepageFeatureImages/primary
  storagePath
  filename
  active
  createdAt
  updatedAt

siteContent/home
  siteName
  heroKicker
  heroTitle
  heroIntro
  heroButtonLabel
  heroImageAlt
  highlightsButtonLabel
  highlightsKicker
  highlightsTitle
  highlightsIntro
  galleryKicker
  galleryTitle
  ...
```

## Storage Layout

```txt
homepageCycle/{imageId}/{filename}.jpg
homepageFeature/primary/{filename}.jpg
albums/{albumId}/covers/{filename}.jpg
albums/{albumId}/photos/{photoId}/previews/{filename}.jpg
albums/{albumId}/photos/{photoId}/originals/{filename}
album-zips/{albumId}/{photoManifestHash}.zip
```

`album-zips` is not readable by rules. ZIP access is through a short-lived signed URL from Cloud Functions. Generated
ZIPs are cached by their photo manifest, so repeated downloads of an unchanged album or selection do not rebuild the
archive. Old cache versions remain private and are removed when the album is deleted.

## Transfer Performance

- Album and homepage batches use three bounded workers instead of uploading every file serially.
- Each album original and its preview upload at the same time.
- The initial cover is copied inside Cloud Storage instead of uploading the preview a second time from the browser.
- ZIP creation uses lossless ZIP store mode. JPEG and most camera formats are already compressed, so recompressing them
  consumes time while usually saving very little space.
- Original-file existence checks run with bounded concurrency.
- An unchanged ZIP is reused from private Storage after the first request.
- The ZIP function has a five-minute timeout and 512 MiB memory. It remains capped at one instance to avoid exhausting
  the project's regional CPU quota.

The first ZIP for a large album cannot be instant: Cloud Functions must read every original from Storage and write the
archive before the browser can download it. Repeated requests for the same photo set should be much faster.

For best performance, keep the Storage bucket and `FUNCTIONS_REGION` in compatible nearby locations. Check the bucket's
location in Google Cloud Console before changing regions; changing the region also requires updating
`VITE_FIREBASE_FUNCTIONS_REGION` and redeploying the functions.

## Role Rules

- Owner: full access forever, cannot be deleted or demoted in the dashboard.
- Admin: can manage content and users, but cannot create/demote/delete owner accounts.
- Trusted User: can access assigned albums, assigned categories, or all albums if granted.
- Limited User: can access only specifically assigned albums.

## Download Behavior

- Individual public downloads use Firebase Storage reads only when the album and photo allow downloads.
- Locked account-based downloads fetch blobs through the Firebase SDK with Auth instead of exposing permanent token URLs.
- Passcode downloads use short-lived signed URLs returned only after passcode validation.
- ZIP downloads are created by Cloud Functions and returned as short-lived signed URLs.

For very large albums, server-side ZIP creation can hit Function time or memory limits. The scalable production extension is to enqueue ZIP jobs with Cloud Tasks, write the ZIP to Storage, and notify the visitor when the temporary signed link is ready.

## Admin Dashboard

The dashboard includes:

- Create/edit/delete albums.
- Set album visibility, category, month/year, description, cover policy, and downloads.
- Batch upload photos to albums.
- Set a photo preview as the public-safe album cover.
- Manage the homepage signature image and masonry highlight images.
- Create/edit/hide/show/delete categories.
- Add/pause/delete album passcodes.
- Create owner-managed Firebase Auth users.
- Assign roles and permissions.
- Delete albums/photos/users with confirmation modals.

## Homepage Variations with GitHub

Keep `main` as the live design and create one branch for each homepage variation:

```bash
git switch main
git pull
git switch -c homepage/minimal
```

After making and reviewing that variation:

```bash
npm run build
firebase hosting:channel:deploy homepage-minimal
git add .
git commit -m "Create minimal homepage variation"
git push -u origin homepage/minimal
```

Firebase returns a temporary preview URL. Preview URLs are public to anyone who has the link and use the real Firebase
backend, while the existing Auth, Firestore, and Storage rules still protect private gallery data. Repeat this flow with
names such as `homepage/editorial` or `homepage/full-bleed`, then merge only the chosen branch into `main`.

## Notes Before Production

- Update the site name and homepage copy from the dashboard's Website Text section.
- Use public-safe images for homepage highlights, the signature image, and album covers.
- Keep `functions/.env` out of source control if it contains real production values.
- Review Firebase billing and Function limits before hosting very large galleries.
