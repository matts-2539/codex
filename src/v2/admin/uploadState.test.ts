import { describe, expect, it } from "vitest";
import {
  normalizeUploadProcessingState,
  uploadRowOutcome,
} from "./uploadState";

describe("admin upload finalization state", () => {
  it("does not treat a completed finalize envelope as ready when derivatives failed", () => {
    const state = normalizeUploadProcessingState("failed", "ready");
    expect(uploadRowOutcome(state)).toMatchObject({
      status: "failed",
      progress: 96,
    });
  });

  it("preserves processing and ready outcomes", () => {
    expect(uploadRowOutcome(normalizeUploadProcessingState("processing"))).toEqual({
      status: "processing",
      progress: 98,
    });
    expect(uploadRowOutcome(normalizeUploadProcessingState("ready"))).toEqual({
      status: "completed",
      progress: 100,
    });
  });

  it("falls back to the normalized media state for older responses", () => {
    expect(normalizeUploadProcessingState(undefined, "failed")).toBe("failed");
    expect(normalizeUploadProcessingState(undefined, "ready")).toBe("ready");
  });
});
