"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {
  deleteApp: deleteAdminApp,
  initializeApp: initializeAdminApp,
} = require("firebase-admin/app");
const { getAuth: getAdminAuth } = require("firebase-admin/auth");
const { getFirestore: getAdminFirestore } = require("firebase-admin/firestore");
const {
  deleteApp: deleteClientApp,
  initializeApp: initializeClientApp,
} = require("firebase/app");
const {
  connectAuthEmulator,
  getAuth: getClientAuth,
  signInWithCustomToken,
  signInWithEmailAndPassword,
} = require("firebase/auth");
const {
  connectFunctionsEmulator,
  getFunctions,
  httpsCallable,
} = require("firebase/functions");

const PROJECT_ID = "demo-gallery-v2";
const EMULATORS_AVAILABLE = Boolean(
  process.env.FIRESTORE_EMULATOR_HOST &&
    process.env.FIREBASE_AUTH_EMULATOR_HOST &&
    process.env.FIREBASE_EMULATOR_HUB,
);
const FUNCTIONS_EMULATOR_HOST =
  process.env.FUNCTIONS_EMULATOR_HOST || "127.0.0.1:5001";

function hostParts(value) {
  const [host, portValue] = String(value).split(":");
  return {
    host,
    port: Number(portValue),
  };
}

async function clearEmulator(host, pathname) {
  const response = await fetch(`http://${host}${pathname}`, {
    method: "DELETE",
  });
  assert.equal(
    response.ok,
    true,
    `Emulator reset failed (${response.status}): ${await response.text()}`,
  );
}

function createClient(name) {
  const app = initializeClientApp(
    {
      apiKey: "demo-key",
      authDomain: `${PROJECT_ID}.firebaseapp.com`,
      projectId: PROJECT_ID,
      storageBucket: `${PROJECT_ID}.appspot.com`,
      appId: `1:000000000000:web:${name}`,
    },
    name,
  );
  const auth = getClientAuth(app);
  const authHost = hostParts(process.env.FIREBASE_AUTH_EMULATOR_HOST);
  connectAuthEmulator(auth, `http://${authHost.host}:${authHost.port}`, {
    disableWarnings: true,
  });
  const functions = getFunctions(app, "us-central1");
  const functionsHost = hostParts(FUNCTIONS_EMULATOR_HOST);
  connectFunctionsEmulator(
    functions,
    functionsHost.host,
    functionsHost.port,
  );
  return { app, auth, functions };
}

async function call(functions, name, data = {}) {
  return (await httpsCallable(functions, name)(data)).data;
}

async function assertCallableCode(promise, code) {
  await assert.rejects(promise, (error) => {
    assert.equal(error?.code, `functions/${code}`);
    return true;
  });
}

test(
  "v2 callables enforce access, revocation, idempotency, and soft-delete recovery",
  { skip: !EMULATORS_AVAILABLE, timeout: 90_000 },
  async (context) => {
    const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
    const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
    await clearEmulator(
      firestoreHost,
      `/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`,
    );
    await clearEmulator(
      authHost,
      `/emulator/v1/projects/${PROJECT_ID}/accounts`,
    );

    const adminApp = initializeAdminApp(
      { projectId: PROJECT_ID },
      "gallery-v2-callable-integration",
    );
    const adminAuth = getAdminAuth(adminApp);
    const firestore = getAdminFirestore(adminApp);
    const clients = [
      createClient("gallery-v2-admin"),
      createClient("gallery-v2-assigned"),
      createClient("gallery-v2-anonymous"),
      createClient("gallery-v2-managed"),
    ];
    context.after(async () => {
      await Promise.all(
        clients.map(({ app }) => deleteClientApp(app)),
      );
      await deleteAdminApp(adminApp);
    });

    const [
      adminClient,
      assignedClient,
      anonymousClient,
      managedClient,
    ] = clients;
    await adminAuth.createUser({
      uid: "synthetic-admin",
      email: "admin@example.test",
      password: "Synthetic-admin-password-1",
      emailVerified: true,
    });
    await firestore.doc("users/synthetic-admin").set({
      schemaVersion: 2,
      role: "admin",
      active: true,
      disabled: false,
      email: "admin@example.test",
      displayName: "Synthetic administrator",
    });
    await signInWithEmailAndPassword(
      adminClient.auth,
      "admin@example.test",
      "Synthetic-admin-password-1",
    );

    const categoryRequest = {
      name: "Synthetic category",
      visibleInDropdown: true,
      sortOrder: 3,
      idempotencyKey: "category-create-request-0001",
    };
    const categoryCreate = await call(
      adminClient.functions,
      "v2UpsertCategory",
      categoryRequest,
    );
    const categoryId = categoryCreate.category.id;
    const categoryReplay = await call(
      adminClient.functions,
      "v2UpsertCategory",
      categoryRequest,
    );
    assert.equal(categoryReplay.category.id, categoryId);
    assert.equal(categoryReplay.idempotentReplay, true);
    await assertCallableCode(
      call(adminClient.functions, "v2UpsertCategory", {
        ...categoryRequest,
        name: "Different category",
      }),
      "failed-precondition",
    );
    const categorySlugRace = await Promise.allSettled([
      call(adminClient.functions, "v2UpsertCategory", {
        name: "Slug contender one",
        slug: "single-race-slug",
        visibleInDropdown: true,
        sortOrder: 4,
        idempotencyKey: "category-slug-race-request-0001",
      }),
      call(adminClient.functions, "v2UpsertCategory", {
        name: "Slug contender two",
        slug: "single-race-slug",
        visibleInDropdown: true,
        sortOrder: 5,
        idempotencyKey: "category-slug-race-request-0002",
      }),
    ]);
    assert.equal(
      categorySlugRace.filter((result) => result.status === "fulfilled")
        .length,
      1,
    );
    const rejectedCategory = categorySlugRace.find(
      (result) => result.status === "rejected",
    );
    assert.equal(rejectedCategory.reason?.code, "functions/already-exists");

    const albumRequest = {
      title: "Synthetic locked album",
      description: "Callable integration fixture",
      categoryId,
      month: 7,
      year: 2026,
      visibility: "locked",
      downloadsEnabled: true,
      showCoverPublicly: false,
      idempotencyKey: "album-create-request-0001",
    };
    const albumCreate = await call(
      adminClient.functions,
      "v2UpsertAlbum",
      albumRequest,
    );
    const albumId = albumCreate.album.id;
    const albumReplay = await call(
      adminClient.functions,
      "v2UpsertAlbum",
      albumRequest,
    );
    assert.equal(albumReplay.album.id, albumId);
    assert.equal(albumReplay.idempotentReplay, true);
    await assertCallableCode(
      call(adminClient.functions, "v2UpsertAlbum", {
        ...albumRequest,
        title: "Different album",
      }),
      "failed-precondition",
    );
    const secondAlbumCreate = await call(
      adminClient.functions,
      "v2UpsertAlbum",
      {
        ...albumRequest,
        title: "Synthetic second locked album",
        idempotencyKey: "album-create-request-0002",
      },
    );
    const secondAlbumId = secondAlbumCreate.album.id;
    const categoryDeleteSource = await call(
      adminClient.functions,
      "v2UpsertCategory",
      {
        name: "Category deletion race source",
        visibleInDropdown: true,
        sortOrder: 6,
        idempotencyKey: "category-delete-race-source-0001",
      },
    );
    const categoryDeleteReplacement = await call(
      adminClient.functions,
      "v2UpsertCategory",
      {
        name: "Category deletion race replacement",
        visibleInDropdown: true,
        sortOrder: 7,
        idempotencyKey: "category-delete-race-replacement-0001",
      },
    );
    const raceSourceCategoryId = categoryDeleteSource.category.id;
    const raceReplacementCategoryId =
      categoryDeleteReplacement.category.id;
    await call(adminClient.functions, "v2UpsertAlbum", {
      ...albumRequest,
      title: "Category deletion existing album",
      categoryId: raceSourceCategoryId,
      idempotencyKey: "category-delete-existing-album-0001",
    });
    const categoryAssignmentRace = await Promise.allSettled([
      call(adminClient.functions, "v2DeleteCategory", {
        categoryId: raceSourceCategoryId,
        replacementCategoryId: raceReplacementCategoryId,
      }),
      call(adminClient.functions, "v2UpsertAlbum", {
        ...albumRequest,
        title: "Category deletion concurrent album",
        categoryId: raceSourceCategoryId,
        idempotencyKey: "category-delete-concurrent-album-0001",
      }),
    ]);
    assert.equal(categoryAssignmentRace[0].status, "fulfilled");
    const deletedRaceCategory = await firestore
      .doc(`categories/${raceSourceCategoryId}`)
      .get();
    assert.ok(deletedRaceCategory.data().deletedAt);
    const staleCategoryAlbums = await firestore
      .collection("albums")
      .where("categoryId", "==", raceSourceCategoryId)
      .get();
    assert.equal(staleCategoryAlbums.empty, true);

    const passcodeRequest = {
      albumId,
      label: "Synthetic guest access",
      passcode: "synthetic-passcode-1",
      idempotencyKey: "passcode-create-request-0001",
    };
    const passcodeCreate = await call(
      adminClient.functions,
      "v2CreatePasscode",
      passcodeRequest,
    );
    const passcodeId = passcodeCreate.passcode.id;
    const passcodeReplay = await call(
      adminClient.functions,
      "v2CreatePasscode",
      passcodeRequest,
    );
    assert.equal(passcodeReplay.passcode.id, passcodeId);
    assert.equal(passcodeReplay.passcode.idempotentReplay, true);
    await assertCallableCode(
      call(adminClient.functions, "v2CreatePasscode", {
        ...passcodeRequest,
        passcode: "different-passcode-2",
      }),
      "failed-precondition",
    );

    const guestAccess = await call(
      anonymousClient.functions,
      "v2ValidateAlbumPasscode",
      {
        albumId,
        passcode: passcodeRequest.passcode,
        pageSize: 10,
      },
    );
    assert.equal(guestAccess.source, "passcode");
    assert.equal(typeof guestAccess.grantToken, "string");
    assert.equal(guestAccess.media.items.length, 0);

    await call(adminClient.functions, "v2SetPasscodeActive", {
      albumId,
      passcodeId,
      active: false,
    });
    await assertCallableCode(
      call(anonymousClient.functions, "v2ResolveAlbumAccess", {
        albumId,
        grantToken: guestAccess.grantToken,
      }),
      "permission-denied",
    );
    for (let index = 0; index < 20; index += 1) {
      await call(adminClient.functions, "v2CreatePasscode", {
        albumId,
        label: `Capacity passcode ${index + 1}`,
        passcode: `synthetic-capacity-passcode-${index + 1}`,
        idempotencyKey: `passcode-capacity-request-${String(index + 1).padStart(4, "0")}`,
      });
    }
    await assertCallableCode(
      call(adminClient.functions, "v2SetPasscodeActive", {
        albumId,
        passcodeId,
        active: true,
      }),
      "resource-exhausted",
    );
    await call(adminClient.functions, "v2DeletePasscode", {
      albumId,
      passcodeId,
    });
    await assertCallableCode(
      call(
        adminClient.functions,
        "v2CreatePasscode",
        passcodeRequest,
      ),
      "failed-precondition",
    );

    await adminAuth.createUser({
      uid: "synthetic-assigned",
      email: "assigned@example.test",
      password: "Synthetic-assigned-password-1",
      emailVerified: true,
    });
    await firestore.doc("users/synthetic-assigned").set({
      schemaVersion: 2,
      role: "limited",
      active: true,
      disabled: false,
      email: "assigned@example.test",
      displayName: "Synthetic assigned user",
      allAccess: false,
      allowedAlbumIds: [albumId],
      allowedCategoryIds: [],
    });
    await firestore
      .doc("users/synthetic-assigned/grants/album_fixture")
      .set({
        schemaVersion: 2,
        type: "album",
        targetId: albumId,
        active: true,
      });
    await signInWithEmailAndPassword(
      assignedClient.auth,
      "assigned@example.test",
      "Synthetic-assigned-password-1",
    );
    const assignedAccess = await call(
      assignedClient.functions,
      "v2ResolveAlbumAccess",
      { albumId },
    );
    assert.equal(assignedAccess.source, "account");
    await assertCallableCode(
      call(assignedClient.functions, "v2AdminOverview"),
      "permission-denied",
    );
    await firestore
      .doc("users/synthetic-assigned")
      .set({ active: false }, { merge: true });
    await assertCallableCode(
      call(assignedClient.functions, "v2ResolveAlbumAccess", { albumId }),
      "permission-denied",
    );

    const userRequest = {
      email: "managed@example.test",
      displayName: "Synthetic managed user",
      role: "limited",
      grants: [{ type: "album", resourceId: albumId }],
      idempotencyKey: "user-create-request-0001",
    };
    const userCreate = await call(
      adminClient.functions,
      "v2CreateManagedUser",
      userRequest,
    );
    const userReplay = await call(
      adminClient.functions,
      "v2CreateManagedUser",
      userRequest,
    );
    assert.equal(userReplay.user.id, userCreate.user.id);
    assert.equal(userReplay.idempotentReplay, true);
    await assertCallableCode(
      call(adminClient.functions, "v2CreateManagedUser", {
        ...userRequest,
        displayName: "Different managed user",
      }),
      "failed-precondition",
    );
    const managedUserId = userCreate.user.id;
    const userDeleted = await call(
      adminClient.functions,
      "v2DeleteManagedUser",
      { uid: managedUserId },
    );
    assert.equal(userDeleted.deleted, true);
    await assertCallableCode(
      call(
        adminClient.functions,
        "v2CreateManagedUser",
        userRequest,
      ),
      "failed-precondition",
    );
    const restoreRace = await Promise.allSettled([
      call(adminClient.functions, "v2RestoreManagedUser", {
        uid: managedUserId,
      }),
      call(adminClient.functions, "v2RestoreManagedUser", {
        uid: managedUserId,
      }),
    ]);
    assert.ok(
      restoreRace.some(
        (result) =>
          result.status === "fulfilled" &&
          result.value.restored === true,
      ),
    );
    const restoredAuth = await adminAuth.getUser(managedUserId);
    const restoredProfile = await firestore
      .doc(`users/${managedUserId}`)
      .get();
    assert.equal(restoredAuth.disabled, false);
    assert.equal(restoredProfile.data().disabled, false);
    assert.equal(restoredProfile.data().active, true);
    const restoredUserReplay = await call(
      adminClient.functions,
      "v2CreateManagedUser",
      userRequest,
    );
    assert.equal(restoredUserReplay.user.id, managedUserId);
    assert.equal(restoredUserReplay.idempotentReplay, true);

    const grantRace = await Promise.allSettled([
      call(adminClient.functions, "v2UpdateManagedUser", {
        uid: managedUserId,
        displayName: userRequest.displayName,
        role: "limited",
        disabled: false,
        grants: [{ type: "album", resourceId: albumId }],
      }),
      call(adminClient.functions, "v2UpdateManagedUser", {
        uid: managedUserId,
        displayName: userRequest.displayName,
        role: "limited",
        disabled: false,
        grants: [{ type: "album", resourceId: secondAlbumId }],
      }),
    ]);
    assert.equal(
      grantRace.filter((result) => result.status === "fulfilled").length,
      2,
    );
    const racedProfile = await firestore
      .doc(`users/${managedUserId}`)
      .get();
    const finalAlbumIds = racedProfile.data().allowedAlbumIds;
    assert.equal(finalAlbumIds.length, 1);
    assert.ok([albumId, secondAlbumId].includes(finalAlbumIds[0]));
    assert.equal(typeof racedProfile.data().grantsVersion, "string");
    const racedGrants = await firestore
      .collection(`users/${managedUserId}/grants`)
      .get();
    assert.equal(racedGrants.size, 1);
    assert.equal(racedGrants.docs[0].data().targetId, finalAlbumIds[0]);
    assert.equal(
      racedGrants.docs[0].data().grantsVersion,
      racedProfile.data().grantsVersion,
    );
    const managedToken = await adminAuth.createCustomToken(managedUserId);
    await signInWithCustomToken(managedClient.auth, managedToken);
    const losingAlbumId =
      finalAlbumIds[0] === albumId ? secondAlbumId : albumId;
    const winningAccess = await call(
      managedClient.functions,
      "v2ResolveAlbumAccess",
      { albumId: finalAlbumIds[0] },
    );
    assert.equal(winningAccess.source, "account");
    await assertCallableCode(
      call(managedClient.functions, "v2ResolveAlbumAccess", {
        albumId: losingAlbumId,
      }),
      "permission-denied",
    );

    const deleted = await call(
      adminClient.functions,
      "v2DeleteAlbum",
      { albumId },
    );
    assert.equal(deleted.deleted, true);
    assert.equal(deleted.status, "soft-deleted");
    await assertCallableCode(
      call(adminClient.functions, "v2UpsertAlbum", albumRequest),
      "failed-precondition",
    );
    await assertCallableCode(
      call(anonymousClient.functions, "v2ResolveAlbumAccess", { albumId }),
      "not-found",
    );
    const restored = await call(
      adminClient.functions,
      "v2RestoreAlbum",
      { albumId },
    );
    assert.equal(restored.restored, true);
    assert.equal(restored.album.id, albumId);
    const restoredAlbumReplay = await call(
      adminClient.functions,
      "v2UpsertAlbum",
      albumRequest,
    );
    assert.equal(restoredAlbumReplay.album.id, albumId);
    assert.equal(restoredAlbumReplay.idempotentReplay, true);

    const auditEvents = await firestore
      .collection("auditEvents")
      .limit(50)
      .get();
    assert.ok(auditEvents.size >= 6);
  },
);
