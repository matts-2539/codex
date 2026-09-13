/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_FIREBASE_API_KEY: string;
  readonly VITE_FIREBASE_AUTH_DOMAIN: string;
  readonly VITE_FIREBASE_PROJECT_ID: string;
  readonly VITE_FIREBASE_STORAGE_BUCKET: string;
  readonly VITE_FIREBASE_MESSAGING_SENDER_ID: string;
  readonly VITE_FIREBASE_APP_ID: string;
  readonly VITE_FIREBASE_APP_CHECK_SITE_KEY?: string;
  readonly VITE_FIREBASE_FUNCTIONS_REGION?: string;
  readonly VITE_USE_FIREBASE_EMULATORS?: "true" | "false";
  readonly VITE_EXPECTED_FIREBASE_PROJECT_ID?: string;
  readonly VITE_ALLOW_REMOTE_ADMIN_WRITES?: "true" | "false";
  readonly VITE_APP_VARIANT?: "legacy" | "v2";
  readonly VITE_PUBLIC_DESIGN?: "current" | "editorial";
  readonly VITE_LOCAL_OWNER_EMAIL?: string;
  readonly VITE_LOCAL_OWNER_PASSWORD?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
