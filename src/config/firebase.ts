import { getApp, getApps, initializeApp } from "firebase/app";
import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
  type AppCheck,
} from "firebase/app-check";
import { connectAuthEmulator, getAuth } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions } from "firebase/functions";
import { connectStorageEmulator, getStorage } from "firebase/storage";
import { FUNCTIONS_REGION } from "../constants";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

const missingKeys = Object.entries(firebaseConfig)
  .filter(([, value]) => !value)
  .map(([key]) => key);

if (missingKeys.length > 0) {
  console.warn(`Missing Firebase environment values: ${missingKeys.join(", ")}`);
}

const expectedProjectId = import.meta.env.VITE_EXPECTED_FIREBASE_PROJECT_ID?.trim();
if (expectedProjectId && firebaseConfig.projectId !== expectedProjectId) {
  throw new Error(
    `Firebase project mismatch. Expected ${expectedProjectId}, received ${firebaseConfig.projectId || "no project id"}.`,
  );
}

const useEmulators = import.meta.env.VITE_USE_FIREBASE_EMULATORS === "true";
const appCheckSiteKey = import.meta.env.VITE_FIREBASE_APP_CHECK_SITE_KEY?.trim();
if (useEmulators && firebaseConfig.projectId && !firebaseConfig.projectId.startsWith("demo-")) {
  throw new Error(
    "Firebase emulator mode requires a demo-* project id so unavailable emulator traffic cannot fall through to production.",
  );
}

interface GalleryFirebaseGlobal {
  __galleryAppCheck?: AppCheck;
  __galleryFirebaseEmulatorsConnected?: boolean;
}

const firebaseGlobal = globalThis as typeof globalThis & GalleryFirebaseGlobal;

export const firebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const appCheck =
  !useEmulators && appCheckSiteKey
    ? firebaseGlobal.__galleryAppCheck ??
      (firebaseGlobal.__galleryAppCheck = initializeAppCheck(firebaseApp, {
        provider: new ReCaptchaEnterpriseProvider(appCheckSiteKey),
        isTokenAutoRefreshEnabled: true,
      }))
    : null;
export const auth = getAuth(firebaseApp);
export const db = getFirestore(firebaseApp);
export const storage = getStorage(firebaseApp);
export const functions = getFunctions(firebaseApp, FUNCTIONS_REGION);

if (useEmulators && !firebaseGlobal.__galleryFirebaseEmulatorsConnected) {
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
  connectStorageEmulator(storage, "127.0.0.1", 9199);
  connectFunctionsEmulator(functions, "127.0.0.1", 5001);
  firebaseGlobal.__galleryFirebaseEmulatorsConnected = true;
}

export const firebaseRuntime = Object.freeze({
  projectId: firebaseConfig.projectId || "",
  region: FUNCTIONS_REGION,
  emulators: useEmulators,
  appCheck: Boolean(appCheck),
});
