const useEmulators = import.meta.env.VITE_USE_FIREBASE_EMULATORS === "true";
const allowRemoteDevelopmentWrites = import.meta.env.VITE_ALLOW_REMOTE_ADMIN_WRITES === "true";

export function assertSafeWriteEnvironment(action: string) {
  if (import.meta.env.DEV && !useEmulators && !allowRemoteDevelopmentWrites) {
    throw new Error(
      `Blocked ${action}: local Firebase writes require VITE_USE_FIREBASE_EMULATORS=true. ` +
        "Set VITE_ALLOW_REMOTE_ADMIN_WRITES=true only for an explicitly reviewed staging session.",
    );
  }
}

export function getFirebaseEnvironmentLabel() {
  if (useEmulators) return "Firebase emulators";
  if (import.meta.env.DEV) return "Remote Firebase (writes blocked)";
  return "Firebase";
}

export const firebaseEmulatorsEnabled = useEmulators;
