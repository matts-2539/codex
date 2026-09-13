import { httpsCallable } from "firebase/functions";
import { functions } from "../config/firebase";
import type { AlbumAccess, DownloadJob } from "../v2/core/contracts";
import { parseAlbumAccess, parseDownloadJob } from "../v2/core/validation";
import { assertSafeWriteEnvironment } from "../v2/core/writeSafety";

interface AlbumRequest {
  albumId: string;
  grantToken?: string;
  cursor?: string;
  pageSize?: number;
}

export type DownloadResponse =
  | {
      mode: "immediate";
      url: string;
      filename: string;
      expiresAt: number;
    }
  | {
      mode: "job";
      accessToken: string;
      job: DownloadJob;
    };

async function invoke<Input, Output>(name: string, input: Input) {
  const callable = httpsCallable<Input, Output>(functions, name);
  const response = await callable(input);
  return response.data;
}

export async function callV2Query<Input, Output>(name: string, input: Input): Promise<Output> {
  return invoke<Input, Output>(name, input);
}

export async function resolveAlbumAccess(input: AlbumRequest): Promise<AlbumAccess> {
  return parseAlbumAccess(await invoke<AlbumRequest, unknown>("v2ResolveAlbumAccess", input));
}

export async function validateV2AlbumPasscode(input: AlbumRequest & { passcode: string }): Promise<AlbumAccess> {
  return parseAlbumAccess(
    await invoke<AlbumRequest & { passcode: string }, unknown>("v2ValidateAlbumPasscode", input),
  );
}

export async function listV2AlbumPhotos(input: AlbumRequest): Promise<AlbumAccess["media"]> {
  const access = parseAlbumAccess(await invoke<AlbumRequest, unknown>("v2ListAlbumPhotos", input));
  return access.media;
}

export async function renewV2MediaUrls(input: {
  albumId: string;
  photoIds: string[];
  grantToken?: string;
}): Promise<AlbumAccess["media"]> {
  const access = parseAlbumAccess(
    await invoke<typeof input, unknown>("v2RenewMediaUrls", input),
  );
  return access.media;
}

export async function createV2PhotoDownload(input: {
  albumId: string;
  photoId: string;
  grantToken?: string;
}) {
  const response = await invoke<typeof input, { url: string; filename: string; expiresAt: number }>(
    "v2CreatePhotoDownload",
    input,
  );
  if (!response?.url || !response.filename || !Number.isFinite(response.expiresAt)) {
    throw new Error("The download service returned an invalid response.");
  }
  return response;
}

export async function createV2AlbumZip(input: {
  albumId: string;
  photoIds?: string[];
  grantToken?: string;
}): Promise<DownloadResponse> {
  const response = await invoke<typeof input, unknown>("v2CreateAlbumZip", input);
  if (!response || typeof response !== "object") {
    throw new Error("The ZIP service returned an invalid response.");
  }
  const wire = response as Record<string, unknown>;
  if (
    wire.mode === "job" &&
    typeof wire.accessToken === "string" &&
    wire.accessToken.length >= 32
  ) {
    return {
      mode: "job",
      accessToken: wire.accessToken,
      job: parseDownloadJob(wire.job),
    };
  }
  if (
    wire.mode !== "immediate" ||
    typeof wire.url !== "string" ||
    typeof wire.filename !== "string" ||
    typeof wire.expiresAt !== "number" ||
    !Number.isFinite(wire.expiresAt)
  ) {
    throw new Error("The ZIP service returned an invalid response.");
  }
  return {
    mode: "immediate",
    url: wire.url,
    filename: wire.filename,
    expiresAt: wire.expiresAt,
  };
}

export async function getV2DownloadJob(jobId: string, accessToken?: string): Promise<DownloadJob> {
  return parseDownloadJob(
    await invoke<{ jobId: string; accessToken?: string }, unknown>("v2GetJob", { jobId, accessToken }),
  );
}

export async function processV2DownloadJob(jobId: string, accessToken?: string) {
  return invoke<
    { jobId: string; accessToken?: string },
    { jobId: string; status: DownloadJob["status"]; includedCount?: number }
  >("v2ProcessDownloadJob", { jobId, accessToken });
}

export async function callV2AdminMutation<Input, Output>(name: string, input: Input): Promise<Output> {
  assertSafeWriteEnvironment(name);
  return invoke<Input, Output>(name, input);
}

export async function callV2AdminQuery<Input, Output>(name: string, input: Input): Promise<Output> {
  return callV2Query<Input, Output>(name, input);
}
