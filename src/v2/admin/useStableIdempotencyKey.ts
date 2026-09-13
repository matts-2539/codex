import { useCallback, useRef } from "react";

export function createIdempotencyKey() {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(24);
  globalThis.crypto.getRandomValues(bytes);
  return [...bytes].map((value) => value.toString(16).padStart(2, "0")).join("");
}

export function useStableIdempotencyKey() {
  const keyRef = useRef<string | undefined>(undefined);

  const getOrCreate = useCallback(() => {
    keyRef.current ||= createIdempotencyKey();
    return keyRef.current;
  }, []);

  const reset = useCallback(() => {
    keyRef.current = undefined;
  }, []);

  return { getOrCreate, reset };
}
