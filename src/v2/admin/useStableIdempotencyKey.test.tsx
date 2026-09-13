import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createIdempotencyKey, useStableIdempotencyKey } from "./useStableIdempotencyKey";

describe("stable create idempotency keys", () => {
  it("generates keys accepted by the server contract", () => {
    expect(createIdempotencyKey()).toMatch(/^[A-Za-z0-9-]{8,128}$/);
  });

  it("keeps one key across retries and rotates only after reset", () => {
    const { result } = renderHook(() => useStableIdempotencyKey());

    let first = "";
    let retry = "";
    act(() => {
      first = result.current.getOrCreate();
      retry = result.current.getOrCreate();
    });
    expect(retry).toBe(first);

    act(() => result.current.reset());
    let next = "";
    act(() => {
      next = result.current.getOrCreate();
    });
    expect(next).not.toBe(first);
  });
});
