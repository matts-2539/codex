export type UploadProcessingState =
  | "ready"
  | "processing"
  | "failed"
  | "superseded";

export function normalizeUploadProcessingState(
  value: unknown,
  mediaStatus?: unknown,
): UploadProcessingState {
  if (
    value === "ready" ||
    value === "processing" ||
    value === "failed" ||
    value === "superseded"
  ) {
    return value;
  }
  if (mediaStatus === "ready") return "ready";
  if (mediaStatus === "failed") return "failed";
  return "processing";
}

export function uploadRowOutcome(state: UploadProcessingState) {
  if (state === "ready") {
    return { status: "completed" as const, progress: 100 };
  }
  if (state === "failed") {
    return {
      status: "failed" as const,
      progress: 96,
      error: "The original is stored, but preview generation failed.",
    };
  }
  if (state === "superseded") {
    return {
      status: "failed" as const,
      progress: 96,
      error: "This upload was superseded by a newer original.",
    };
  }
  return { status: "processing" as const, progress: 98 };
}
