// @vitest-environment node

import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  test,
} from "vitest";

const PROJECT_ID = "demo-gallery-v2";
const BUCKET_URL = `gs://${PROJECT_ID}.appspot.com`;
const EMULATORS_AVAILABLE = Boolean(
  process.env.FIRESTORE_EMULATOR_HOST &&
  process.env.FIREBASE_STORAGE_EMULATOR_HOST,
);

let environment: RulesTestEnvironment;

const publicAlbum = {
  schemaVersion: 2,
  title: "Synthetic public album",
  slug: "synthetic-public-album",
  description: "Synthetic fixture",
  categoryId: "category-visible",
  categoryName: "Visible category",
  month: 1,
  year: 2026,
  visibility: "public",
  downloadsEnabled: true,
  viewOriginalEnabled: false,
  showCoverPublicly: true,
  coverMediaId: "media-cover-public",
  photoCount: 1,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  deletedAt: null,
};

const lockedAlbum = {
  ...publicAlbum,
  title: "Synthetic locked album",
  slug: "synthetic-locked-album",
  visibility: "locked",
  coverMediaId: "",
};

async function seedFixtures() {
  await environment.withSecurityRulesDisabled(async (context) => {
    const firestore = context.firestore();
    const storage = context.storage(BUCKET_URL);

    const documents: Record<string, Record<string, unknown>> = {
      "users/owner-user": {
        schemaVersion: 2,
        role: "owner",
        active: true,
        deletedAt: null,
      },
      "users/admin-user": {
        schemaVersion: 2,
        role: "admin",
        active: true,
        deletedAt: null,
      },
      "users/trusted-user": {
        schemaVersion: 2,
        role: "trusted",
        active: true,
        deletedAt: null,
      },
      "users/limited-user": {
        schemaVersion: 2,
        role: "limited",
        active: true,
        deletedAt: null,
      },
      "users/disabled-admin": {
        schemaVersion: 2,
        role: "admin",
        active: false,
        deletedAt: null,
      },
      "users/disabled-flag-admin": {
        schemaVersion: 2,
        role: "admin",
        active: true,
        disabled: true,
      },
      "users/deleted-admin": {
        schemaVersion: 2,
        role: "admin",
        active: true,
        deletedAt: new Date(1),
      },
      "users/trusted-user/grants/grant-album": {
        schemaVersion: 2,
        type: "album",
        targetId: "album-locked",
        active: true,
        expiresAt: null,
      },
      "categories/category-visible": {
        schemaVersion: 2,
        name: "Visible category",
        slug: "visible-category",
        sortOrder: 10,
        visibleInDropdown: true,
        createdAt: new Date(0),
        updatedAt: new Date(0),
        deletedAt: null,
      },
      "categories/category-hidden": {
        schemaVersion: 2,
        name: "Hidden category",
        slug: "hidden-category",
        sortOrder: 20,
        visibleInDropdown: false,
        createdAt: new Date(0),
        updatedAt: new Date(0),
        deletedAt: null,
      },
      "categories/category-deleted": {
        schemaVersion: 2,
        name: "Deleted category",
        slug: "deleted-category",
        sortOrder: 30,
        visibleInDropdown: true,
        createdAt: new Date(0),
        updatedAt: new Date(0),
        deletedAt: new Date(1),
      },
      "categories/category-unsafe": {
        schemaVersion: 2,
        name: "Unsafe category",
        slug: "unsafe-category",
        sortOrder: 40,
        visibleInDropdown: true,
        storagePath: "synthetic/private/path",
      },
      "albums/album-public": publicAlbum,
      "albums/album-locked": lockedAlbum,
      "albums/album-hidden-cover": {
        ...publicAlbum,
        title: "Hidden cover",
        slug: "hidden-cover",
        showCoverPublicly: false,
        coverMediaId: "media-cover-hidden",
      },
      "albums/album-legacy-path": {
        ...publicAlbum,
        title: "Unsafe legacy album",
        slug: "unsafe-legacy-album",
        coverImagePath: "albums/album-legacy-path/covers/legacy.jpg",
      },
      "albums/album-unsafe-value": {
        ...publicAlbum,
        title: "Unsafe typed album",
        slug: "unsafe-typed-album",
        description: {
          storagePath: "albums/album-unsafe-value/private/original.jpg",
        },
      },
      "albums/album-deleted": {
        ...publicAlbum,
        title: "Deleted album",
        slug: "deleted-album",
        deletedAt: new Date(1),
      },
      "albums/album-public/photos/photo-one": {
        schemaVersion: 2,
        previewMediaId: "media-preview-public",
        originalMediaId: "media-original-public",
        derivativeMediaIds: {
          jpeg: "media-preview-public",
          webp: "media-webp-public",
        },
        downloadEnabled: true,
        deletedAt: null,
      },
      "albums/album-public/photos/photo-deleted": {
        schemaVersion: 2,
        previewMediaId: "media-preview-deleted",
        derivativeMediaIds: { webp: "media-webp-deleted" },
        downloadEnabled: true,
        deletedAt: new Date(1),
      },
      "albums/album-locked/photos/photo-locked": {
        schemaVersion: 2,
        previewMediaId: "media-preview-locked",
        originalMediaId: "media-original-locked",
        downloadEnabled: true,
        deletedAt: null,
      },
      "albums/album-locked/passcodes/passcode-one": {
        schemaVersion: 2,
        label: "Synthetic",
        active: true,
        passcodeHash: "synthetic-hash",
        passcodeSalt: "synthetic-salt",
      },
      "homepageCycleImages/highlight-active": {
        schemaVersion: 2,
        mediaId: "media-highlight-active",
        title: "Active highlight",
        alt: "Synthetic active highlight",
        order: 1,
        active: true,
        deletedAt: null,
      },
      "homepageCycleImages/highlight-inactive": {
        schemaVersion: 2,
        mediaId: "media-highlight-inactive",
        title: "Inactive highlight",
        alt: "Synthetic inactive highlight",
        order: 2,
        active: false,
        deletedAt: null,
      },
      "homepageFeatureImages/primary": {
        schemaVersion: 2,
        mediaId: "media-feature",
        title: "Feature",
        alt: "Synthetic feature",
        active: true,
        deletedAt: null,
      },
      "siteContent/home": {
        schemaVersion: 2,
        siteName: "Synthetic gallery",
        highlightsMode: "masonry",
        updatedAt: new Date(0),
      },
      "siteContent/private": {
        schemaVersion: 2,
        siteName: "Not public",
      },
      "mediaObjects/media-cover-public": {
        schemaVersion: 2,
        kind: "albumCover",
        ownerId: "album-public",
        albumId: "album-public",
        storagePath: "albums/album-public/covers/cover.jpg",
      },
      "mediaObjects/media-cover-hidden": {
        schemaVersion: 2,
        kind: "albumCover",
        ownerId: "album-hidden-cover",
        albumId: "album-hidden-cover",
        storagePath: "albums/album-hidden-cover/covers/cover.jpg",
      },
      "mediaObjects/media-highlight-active": {
        schemaVersion: 2,
        kind: "homepageHighlight",
        ownerId: "highlight-active",
        storagePath: "homepageCycle/highlight-active/highlight.jpg",
      },
      "mediaObjects/media-highlight-inactive": {
        schemaVersion: 2,
        kind: "homepageHighlight",
        ownerId: "highlight-inactive",
        storagePath: "homepageCycle/highlight-inactive/highlight.jpg",
      },
      "mediaObjects/media-feature": {
        schemaVersion: 2,
        kind: "homepageFeature",
        ownerId: "primary",
        storagePath: "homepageFeature/primary/feature.jpg",
      },
      "mediaObjects/media-preview-public": {
        schemaVersion: 2,
        kind: "photoDerivative",
        ownerId: "album-public",
        albumId: "album-public",
        photoId: "photo-one",
        variant: "preview",
        format: "jpeg",
        storagePath:
          "albums/album-public/photos/photo-one/previews/preview.jpg",
      },
      "mediaObjects/media-webp-public": {
        schemaVersion: 2,
        kind: "photoDerivative",
        ownerId: "album-public",
        albumId: "album-public",
        photoId: "photo-one",
        variant: "preview",
        format: "webp",
        storagePath:
          "albums/album-public/photos/photo-one/previews/preview.webp",
      },
      "mediaObjects/media-preview-deleted": {
        schemaVersion: 2,
        kind: "photoDerivative",
        ownerId: "album-public",
        albumId: "album-public",
        photoId: "photo-deleted",
        variant: "preview",
        format: "jpeg",
        storagePath:
          "albums/album-public/photos/photo-deleted/previews/preview.jpg",
      },
      "mediaObjects/media-webp-deleted": {
        schemaVersion: 2,
        kind: "photoDerivative",
        ownerId: "album-public",
        albumId: "album-public",
        photoId: "photo-deleted",
        variant: "preview",
        format: "webp",
        storagePath:
          "albums/album-public/photos/photo-deleted/previews/preview.webp",
      },
      "mediaObjects/media-original-public": {
        schemaVersion: 2,
        kind: "photoOriginal",
        ownerId: "album-public",
        albumId: "album-public",
        photoId: "photo-one",
        variant: "original",
        storagePath:
          "albums/album-public/photos/photo-one/originals/original.jpg",
      },
      "mediaObjects/media-preview-locked": {
        schemaVersion: 2,
        kind: "photoDerivative",
        ownerId: "album-locked",
        albumId: "album-locked",
        photoId: "photo-locked",
        variant: "preview",
        format: "jpeg",
        storagePath:
          "albums/album-locked/photos/photo-locked/previews/preview.jpg",
      },
      "mediaObjects/media-original-locked": {
        schemaVersion: 2,
        kind: "photoOriginal",
        ownerId: "album-locked",
        albumId: "album-locked",
        photoId: "photo-locked",
        variant: "original",
        storagePath:
          "albums/album-locked/photos/photo-locked/originals/original.jpg",
      },
      "auditEvents/audit-one": {
        schemaVersion: 2,
        action: "synthetic.test",
        createdAt: new Date(0),
      },
      "downloadJobs/download-one": {
        schemaVersion: 2,
        status: "queued",
        createdAt: new Date(0),
      },
      "deletionJobs/deletion-one": {
        schemaVersion: 2,
        status: "waiting-retention",
        createdAt: new Date(0),
      },
      "accessHistory/access-one": {
        schemaVersion: 2,
        createdAt: new Date(0),
      },
      "_security/passcodeRateLimits/attempts/attempt-one": {
        schemaVersion: 2,
        count: 1,
      },
    };

    await Promise.all(
      Object.entries(documents).map(([path, data]) =>
        firestore.doc(path).set(data),
      ),
    );

    const objectPaths = [
      "homepageCycle/highlight-active/highlight.jpg",
      "homepageCycle/highlight-active/orphan.jpg",
      "homepageCycle/highlight-inactive/highlight.jpg",
      "homepageFeature/primary/feature.jpg",
      "homepageFeature/primary/orphan.jpg",
      "albums/album-public/covers/cover.jpg",
      "albums/album-public/covers/orphan.jpg",
      "albums/album-hidden-cover/covers/cover.jpg",
      "albums/album-public/photos/photo-one/previews/preview.jpg",
      "albums/album-public/photos/photo-one/previews/preview.webp",
      "albums/album-public/photos/photo-one/previews/orphan.jpg",
      "albums/album-public/photos/photo-deleted/previews/preview.jpg",
      "albums/album-public/photos/photo-deleted/previews/preview.webp",
      "albums/album-public/photos/photo-one/originals/original.jpg",
      "albums/album-locked/photos/photo-locked/previews/preview.jpg",
      "albums/album-locked/photos/photo-locked/originals/original.jpg",
      "album-zips/album-public/archive.zip",
      "upload-staging/session/object.jpg",
      "revocable-media/session/object.jpg",
    ];
    await Promise.all(
      objectPaths.map((path) =>
        storage.ref(path).put(new Uint8Array([1, 2, 3]), {
          contentType: "application/octet-stream",
        }),
      ),
    );
  });
}

describe.skipIf(!EMULATORS_AVAILABLE)("Firebase v2 authorization rules", () => {
  beforeAll(async () => {
    const [firestoreRules, storageRules] = await Promise.all([
      readFile(resolve(process.cwd(), "firestore.rules"), "utf8"),
      readFile(resolve(process.cwd(), "storage.rules"), "utf8"),
    ]);
    environment = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        host: "127.0.0.1",
        port: 8080,
        rules: firestoreRules,
      },
      storage: {
        host: "127.0.0.1",
        port: 9199,
        rules: storageRules,
      },
    });
    await environment.clearFirestore();
    await environment.clearStorage();
    await seedFixtures();
  }, 30_000);

  afterAll(async () => {
    await environment?.cleanup();
  });

  test("album and category catalog documents are callable-only", async () => {
    const firestore = environment.unauthenticatedContext().firestore();
    const admin = environment.authenticatedContext("admin-user").firestore();
    await assertFails(firestore.doc("albums/album-public").get());
    await assertFails(firestore.doc("albums/album-locked").get());
    await assertFails(firestore.doc("albums/album-legacy-path").get());
    await assertFails(firestore.doc("albums/album-unsafe-value").get());
    await assertFails(firestore.doc("albums/album-deleted").get());
    await assertFails(firestore.collection("albums").get());
    await assertFails(firestore.doc("categories/category-visible").get());
    await assertFails(firestore.doc("categories/category-hidden").get());
    await assertFails(firestore.collection("categories").get());
    await assertFails(admin.doc("albums/album-public").get());
    await assertFails(admin.doc("categories/category-visible").get());
    await assertFails(admin.doc("categories/category-hidden").get());
    await assertFails(admin.collection("categories").get());
  });

  test("homepage and site metadata are callable-only", async () => {
    const anonymous = environment.unauthenticatedContext().firestore();
    const admin = environment.authenticatedContext("admin-user").firestore();
    await assertFails(
      anonymous.doc("homepageCycleImages/highlight-active").get(),
    );
    await assertFails(
      anonymous.doc("homepageCycleImages/highlight-inactive").get(),
    );
    await assertFails(anonymous.doc("homepageFeatureImages/primary").get());
    await assertFails(anonymous.doc("siteContent/home").get());
    await assertFails(anonymous.doc("siteContent/private").get());
    await assertFails(
      admin.doc("homepageCycleImages/highlight-inactive").get(),
    );
    await assertFails(
      admin.doc("homepageCycleImages/highlight-active").get(),
    );
    await assertFails(admin.doc("siteContent/home").get());
  });

  test("active users read only their own profile and grants", async () => {
    const trusted = environment.authenticatedContext("trusted-user").firestore();
    const admin = environment.authenticatedContext("admin-user").firestore();
    await assertSucceeds(trusted.doc("users/trusted-user").get());
    await assertSucceeds(
      trusted.doc("users/trusted-user/grants/grant-album").get(),
    );
    await assertSucceeds(
      trusted.collection("users/trusted-user/grants").get(),
    );
    await assertFails(trusted.doc("users/limited-user").get());
    await assertFails(trusted.collection("users").get());
    await assertSucceeds(admin.doc("users/admin-user").get());
    await assertFails(admin.collection("users").get());
    await assertFails(
      admin.doc("users/trusted-user/grants/grant-album").get(),
    );
  });

  test("disabled admins immediately lose privileged reads", async () => {
    for (const uid of [
      "disabled-admin",
      "disabled-flag-admin",
      "deleted-admin",
    ]) {
      const disabled = environment.authenticatedContext(uid).firestore();
      await assertFails(disabled.doc(`users/${uid}`).get());
      await assertFails(disabled.doc("categories/category-hidden").get());
      await assertFails(disabled.doc("auditEvents/audit-one").get());

      const disabledStorage = environment
        .authenticatedContext(uid)
        .storage(BUCKET_URL);
      await assertFails(
        disabledStorage
          .ref("homepageCycle/highlight-inactive/highlight.jpg")
          .getMetadata(),
      );
    }
  });

  test("photo metadata, secrets, and media records are server-only", async () => {
    const anonymous = environment.unauthenticatedContext().firestore();
    const trusted = environment.authenticatedContext("trusted-user").firestore();
    const admin = environment.authenticatedContext("admin-user").firestore();
    const photoPath = "albums/album-public/photos/photo-one";
    await assertFails(anonymous.doc(photoPath).get());
    await assertFails(trusted.doc(photoPath).get());
    await assertFails(admin.doc(photoPath).get());
    await assertFails(
      admin.doc("albums/album-locked/passcodes/passcode-one").get(),
    );
    await assertFails(admin.doc("mediaObjects/media-preview-public").get());
  });

  test("audit, history, and job documents are server-only", async () => {
    const anonymous = environment.unauthenticatedContext().firestore();
    const trusted = environment.authenticatedContext("trusted-user").firestore();
    const admin = environment.authenticatedContext("admin-user").firestore();
    for (const path of [
      "auditEvents/audit-one",
      "downloadJobs/download-one",
      "deletionJobs/deletion-one",
      "accessHistory/access-one",
    ]) {
      await assertFails(anonymous.doc(path).get());
      await assertFails(trusted.doc(path).get());
      await assertFails(admin.doc(path).get());
    }
    await assertFails(
      admin.doc("_security/passcodeRateLimits/attempts/attempt-one").get(),
    );
  });

  test("browser writes are denied even to owner and admin clients", async () => {
    const owner = environment.authenticatedContext("owner-user").firestore();
    const admin = environment.authenticatedContext("admin-user").firestore();
    await assertFails(owner.doc("users/owner-user").update({ role: "admin" }));
    await assertFails(
      admin.doc("categories/category-visible").update({ sortOrder: 99 }),
    );
    await assertFails(
      admin.doc("albums/album-public").update({ title: "Changed" }),
    );
    await assertFails(
      admin.doc("downloadJobs/client-created").set({ status: "queued" }),
    );
  });

  test("verified owner email claims cannot seed an owner profile", async () => {
    const attacker = environment.authenticatedContext("attacker-user", {
      email: "owner@example.invalid",
      email_verified: true,
    }).firestore();
    await assertFails(
      attacker.doc("users/attacker-user").set({
        schemaVersion: 2,
        role: "owner",
        active: true,
      }),
    );
    await assertFails(attacker.doc("categories/category-hidden").get());
  });

  test("anonymous direct Storage gets are limited to exact public compatibility media", async () => {
    const storage = environment.unauthenticatedContext().storage(BUCKET_URL);
    for (const path of [
      "homepageCycle/highlight-active/highlight.jpg",
      "homepageFeature/primary/feature.jpg",
      "albums/album-public/covers/cover.jpg",
    ]) {
      await assertSucceeds(storage.ref(path).getMetadata());
    }
    for (const path of [
      "homepageCycle/highlight-active/orphan.jpg",
      "homepageFeature/primary/orphan.jpg",
      "albums/album-public/covers/orphan.jpg",
      "albums/album-public/photos/photo-one/previews/preview.jpg",
      "albums/album-public/photos/photo-one/previews/preview.webp",
      "albums/album-public/photos/photo-one/previews/orphan.jpg",
      "albums/album-public/photos/photo-deleted/previews/preview.jpg",
      "albums/album-public/photos/photo-deleted/previews/preview.webp",
    ]) {
      await assertFails(storage.ref(path).getMetadata());
    }
  });

  test("admin browser clients use Functions for hidden and photo media", async () => {
    const storage = environment
      .authenticatedContext("admin-user")
      .storage(BUCKET_URL);
    await assertFails(
      storage.ref("homepageCycle/highlight-inactive/highlight.jpg").getMetadata(),
    );
    await assertFails(
      storage.ref("albums/album-hidden-cover/covers/cover.jpg").getMetadata(),
    );
    await assertFails(
      storage
        .ref("albums/album-locked/photos/photo-locked/previews/preview.jpg")
        .getMetadata(),
    );
    await assertFails(
      storage.ref("homepageCycle/highlight-active/orphan.jpg").getMetadata(),
    );
  });

  test("originals, ZIPs, staging, revocable media, lists, and writes always deny", async () => {
    const paths = [
      "albums/album-public/photos/photo-one/originals/original.jpg",
      "albums/album-locked/photos/photo-locked/originals/original.jpg",
      "album-zips/album-public/archive.zip",
      "upload-staging/session/object.jpg",
      "revocable-media/session/object.jpg",
    ];
    for (const uid of [null, "trusted-user", "admin-user", "owner-user"]) {
      const context = uid
        ? environment.authenticatedContext(uid)
        : environment.unauthenticatedContext();
      const storage = context.storage(BUCKET_URL);
      for (const path of paths) {
        await assertFails(storage.ref(path).getMetadata());
      }
      await assertFails(storage.ref("albums/album-public").listAll());
      const upload = storage
        .ref("albums/album-public/covers/client-upload.jpg")
        .put(new Uint8Array([9]));
      await assertFails(
        new Promise((resolve, reject) => upload.then(resolve, reject)),
      );
    }
  });

  test("rule test environment is pinned to the synthetic project", () => {
    expect(environment.projectId).toBe(PROJECT_ID);
  });
});
