import {
  getPublicCatalog,
  getPublicHomepage,
  type PublicCatalog as CorePublicCatalog,
  type PublicHomepage as CorePublicHomepage,
} from "../core/publicApi";
import type {
  AlbumAccess as CoreAlbumAccess,
  AlbumSummary as CoreAlbumSummary,
  CursorPage as CoreCursorPage,
  DownloadJob,
  MediaProjection as CoreMediaProjection,
  SiteContentV2,
} from "../core/contracts";
import { parseAlbumSummary } from "../core/validation";
import {
  callV2Query,
  createV2PhotoDownload,
  getV2DownloadJob,
  listV2AlbumPhotos,
  renewV2MediaUrls,
  resolveAlbumAccess,
  validateV2AlbumPasscode,
} from "../../services/v2Callables";
import type {
  HomepageMedia,
  MediaProjection,
  PublicCategory,
  PublicDownloadManifestEntry,
  PublicDownloadOmissionReason,
  PublicDownloadProgress,
  PublicDownloadRequestOptions,
  PublicDownloadResult,
  PublicGalleryApi,
  PublicSiteContent,
} from "./types";
import { DEFAULT_PUBLIC_CONTENT } from "./types";

const DEFAULT_CACHE_MS = 15_000;
const DEFAULT_POLL_MS = 1_500;
const DEFAULT_MAX_POLL_MS = 10 * 60_000;

export type DownloadProgress = PublicDownloadProgress;
export type DownloadRequestOptions = PublicDownloadRequestOptions;
export type PublicAdapterApi = PublicGalleryApi;

export interface ProductionPublicAdapter {
  readonly api: PublicAdapterApi;
  getSiteContent(signal?: AbortSignal): Promise<PublicSiteContent>;
  preload(signal?: AbortSignal): Promise<void>;
  invalidateCatalog(): void;
  invalidateHomepage(): void;
  pollDownloadJob(
    jobId: string,
    accessToken: string | undefined,
    options?: DownloadRequestOptions,
  ): Promise<PublicDownloadResult>;
}

interface ZipImmediateWire {
  mode: "immediate";
  url: string;
  filename: string;
  expiresAt: number;
  manifest: PublicDownloadManifestEntry[];
}

interface ZipJobWire {
  mode: "job";
  jobId: string;
  accessToken?: string;
  manifest: PublicDownloadManifestEntry[];
}

export interface PublicAdapterDependencies {
  getHomepage(): Promise<CorePublicHomepage>;
  getCatalog(): Promise<CorePublicCatalog>;
  getAlbumSummary(albumId: string): Promise<CoreAlbumSummary | null>;
  resolveAccess(input: { albumId: string; grantToken?: string }): Promise<CoreAlbumAccess>;
  validatePasscode(input: {
    albumId: string;
    passcode: string;
    grantToken?: string;
  }): Promise<CoreAlbumAccess>;
  listPhotos(input: {
    albumId: string;
    grantToken?: string;
    cursor?: string;
    pageSize?: number;
  }): Promise<CoreCursorPage<CoreMediaProjection>>;
  renewMedia(input: {
    albumId: string;
    photoIds: string[];
    grantToken?: string;
  }): Promise<CoreCursorPage<CoreMediaProjection>>;
  createPhotoDownload(input: {
    albumId: string;
    photoId: string;
    grantToken?: string;
  }): Promise<{ url: string; filename: string; expiresAt: number }>;
  createAlbumZip(input: {
    albumId: string;
    photoIds?: string[];
    grantToken?: string;
  }): Promise<unknown>;
  getDownloadJob(jobId: string, accessToken?: string): Promise<DownloadJob>;
  now(): number;
}

export interface ProductionPublicAdapterOptions {
  cacheMs?: number;
  pollIntervalMs?: number;
  maxPollMs?: number;
  dependencies?: Partial<PublicAdapterDependencies>;
}

class SharedResource<T> {
  private cached: { value: T; expiresAt: number } | null = null;
  private inFlight: Promise<T> | null = null;

  constructor(
    private readonly loader: () => Promise<T>,
    private readonly cacheMs: number,
    private readonly now: () => number,
  ) {}

  load(signal?: AbortSignal) {
    if (this.cached && this.cached.expiresAt > this.now()) {
      return withAbort(Promise.resolve(this.cached.value), signal);
    }
    if (!this.inFlight) {
      this.inFlight = this.loader()
        .then((value) => {
          this.cached = { value, expiresAt: this.now() + this.cacheMs };
          return value;
        })
        .finally(() => {
          this.inFlight = null;
        });
    }
    return withAbort(this.inFlight, signal);
  }

  peek() {
    return this.cached && this.cached.expiresAt > this.now() ? this.cached.value : undefined;
  }

  invalidate() {
    this.cached = null;
  }
}

function abortError() {
  return new DOMException("The request was aborted.", "AbortError");
}

function withAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(abortError());
    signal.addEventListener("abort", abort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", abort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", abort);
        reject(error);
      },
    );
  });
}

function abortableDelay(milliseconds: number, signal?: AbortSignal) {
  if (signal?.aborted) return Promise.reject(abortError());
  return new Promise<void>((resolve, reject) => {
    const timeout = window.setTimeout(done, milliseconds);
    function done() {
      signal?.removeEventListener("abort", abort);
      resolve();
    }
    function abort() {
      window.clearTimeout(timeout);
      reject(abortError());
    }
    signal?.addEventListener("abort", abort, { once: true });
  });
}

function text(value: string, fallback: string) {
  return value.trim() || fallback;
}

export function mapSiteContent(content: SiteContentV2): PublicSiteContent {
  const fallback = DEFAULT_PUBLIC_CONTENT;
  const contactLinks = [
    content.instagramUrl
      ? {
          id: "instagram",
          label: text(content.instagramLabel, "Instagram"),
          href: content.instagramUrl,
        }
      : null,
    content.emailUrl
      ? {
          id: "email",
          label: text(content.emailLabel, "Email"),
          href: content.emailUrl,
        }
      : null,
    content.bookingUrl
      ? {
          id: "booking",
          label: text(content.bookingLabel, "Booking"),
          href: content.bookingUrl,
        }
      : null,
  ].filter((item): item is NonNullable<typeof item> => item !== null);

  return {
    ...fallback,
    siteName: text(content.siteName, fallback.siteName),
    navHomeLabel: text(content.introNavLabel, fallback.navHomeLabel),
    navHighlightsLabel: text(content.highlightsNavLabel, fallback.navHighlightsLabel),
    navAlbumsLabel: text(content.galleryNavLabel, fallback.navAlbumsLabel),
    navAboutLabel: text(content.aboutNavLabel, fallback.navAboutLabel),
    loginLabel: text(content.loginLabel, fallback.loginLabel),
    heroKicker: text(content.heroKicker, fallback.heroKicker),
    heroTitle: text(content.heroTitle, fallback.heroTitle),
    heroTitleSizeDesktop: text(
      content.heroTitleSizeDesktop,
      fallback.heroTitleSizeDesktop,
    ),
    heroTitleSizeMobile: text(
      content.heroTitleSizeMobile,
      fallback.heroTitleSizeMobile,
    ),
    heroIntro: text(content.heroIntro, fallback.heroIntro),
    heroPrimaryLabel: text(content.heroButtonLabel, fallback.heroPrimaryLabel),
    heroSecondaryLabel: text(content.highlightsButtonLabel, fallback.heroSecondaryLabel),
    heroImageAlt: text(content.heroImageAlt, fallback.heroImageAlt),
    highlightsMode: content.highlightsMode === "rotation" ? "rotation" : "masonry",
    highlightsKicker: text(content.highlightsKicker, fallback.highlightsKicker),
    highlightsTitle: text(content.highlightsTitle, fallback.highlightsTitle),
    highlightsIntro: text(content.highlightsIntro, fallback.highlightsIntro),
    galleryKicker: text(content.galleryKicker, fallback.galleryKicker),
    galleryTitle: text(content.galleryTitle, fallback.galleryTitle),
    galleryIntro: text(content.galleryIntro, fallback.galleryIntro),
    albumSearchLabel: text(content.albumSearchLabel, fallback.albumSearchLabel),
    albumSearchPlaceholder: text(
      content.albumSearchPlaceholder,
      fallback.albumSearchPlaceholder,
    ),
    categoryFilterLabel: text(content.categoryFilterLabel, fallback.categoryFilterLabel),
    dateFilterLabel: text(content.monthFilterLabel, fallback.dateFilterLabel),
    allCategoriesLabel: text(content.allCategoriesLabel, fallback.allCategoriesLabel),
    noAlbumsTitle: text(content.noAlbumsTitle, fallback.noAlbumsTitle),
    noAlbumsBody: text(content.noAlbumsBody, fallback.noAlbumsBody),
    aboutKicker: text(content.aboutKicker, fallback.aboutKicker),
    aboutTitle: text(content.aboutTitle, fallback.aboutTitle),
    aboutTitleSizeDesktop: text(
      content.aboutTitleSizeDesktop,
      fallback.aboutTitleSizeDesktop,
    ),
    aboutTitleSizeMobile: text(
      content.aboutTitleSizeMobile,
      fallback.aboutTitleSizeMobile,
    ),
    aboutBody: text(content.aboutBody, fallback.aboutBody),
    contactLinks,
    footerNote: text(content.footerNote, fallback.footerNote),
    seoTitle: text(content.seoTitle, fallback.seoTitle),
    seoDescription: text(content.seoDescription, fallback.seoDescription),
    seoImageUrl: content.seoImageUrl || undefined,
  };
}

function defaultDependencies(): PublicAdapterDependencies {
  return {
    getHomepage: getPublicHomepage,
    getCatalog: getPublicCatalog,
    async getAlbumSummary(albumId) {
      const result = await callV2Query<{ albumId: string }, { album?: unknown }>(
        "v2GetPublicAlbumSummary",
        { albumId },
      );
      return result.album ? parseAlbumSummary(result.album, "album") : null;
    },
    resolveAccess: resolveAlbumAccess,
    validatePasscode: validateV2AlbumPasscode,
    listPhotos: listV2AlbumPhotos,
    renewMedia: renewV2MediaUrls,
    createPhotoDownload: createV2PhotoDownload,
    createAlbumZip: (input) =>
      callV2Query<typeof input, unknown>("v2CreateAlbumZip", input),
    getDownloadJob: getV2DownloadJob,
    now: Date.now,
  };
}

const DOWNLOAD_OMISSION_REASONS = new Set<PublicDownloadOmissionReason>([
  "disabled",
  "missing",
  "not-found",
  "unauthorized",
]);

function manifestText(value: unknown, path: string, maxLength: number) {
  if (typeof value !== "string") {
    throw new Error(`The ZIP service returned an invalid ${path}.`);
  }
  const normalized = value.trim();
  if (!normalized || normalized.length > maxLength) {
    throw new Error(`The ZIP service returned an invalid ${path}.`);
  }
  return normalized;
}

function optionalManifestText(value: unknown, path: string, maxLength: number) {
  return value == null || value === ""
    ? undefined
    : manifestText(value, path, maxLength);
}

function parseDownloadManifest(value: unknown): PublicDownloadManifestEntry[] {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > 5_000) {
    throw new Error("The ZIP service returned an invalid manifest.");
  }
  return value.map((entry, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error(`The ZIP service returned an invalid manifest[${index}].`);
    }
    const item = entry as Record<string, unknown>;
    if (typeof item.included !== "boolean") {
      throw new Error(
        `The ZIP service returned an invalid manifest[${index}].included.`,
      );
    }
    const reason = optionalManifestText(
      item.reason,
      `manifest[${index}].reason`,
      30,
    );
    if (
      reason &&
      !DOWNLOAD_OMISSION_REASONS.has(reason as PublicDownloadOmissionReason)
    ) {
      throw new Error(
        `The ZIP service returned an unsupported manifest[${index}].reason.`,
      );
    }
    return {
      photoId: manifestText(
        item.photoId,
        `manifest[${index}].photoId`,
        200,
      ),
      filename: optionalManifestText(
        item.filename,
        `manifest[${index}].filename`,
        250,
      ),
      included: item.included,
      reason: item.included
        ? undefined
        : (reason as PublicDownloadOmissionReason | undefined),
    };
  });
}

function normalizedZipResponse(value: unknown): ZipImmediateWire | ZipJobWire {
  if (!value || typeof value !== "object") {
    throw new Error("The ZIP service returned an invalid response.");
  }
  const response = value as Record<string, unknown>;
  if (
    response.mode === "immediate" &&
    typeof response.url === "string" &&
    typeof response.filename === "string" &&
    typeof response.expiresAt === "number"
  ) {
    return {
      mode: "immediate",
      url: response.url,
      filename: response.filename,
      expiresAt: response.expiresAt,
      manifest: parseDownloadManifest(response.manifest),
    };
  }
  if (response.mode === "job") {
    const job =
      response.job && typeof response.job === "object" && !Array.isArray(response.job)
        ? (response.job as Record<string, unknown>)
        : undefined;
    const jobId =
      optionalManifestText(response.jobId, "jobId", 200) ??
      optionalManifestText(job?.id, "job.id", 200);
    if (!jobId) {
      throw new Error("The ZIP service did not identify the queued job.");
    }
    return {
      mode: "job",
      jobId,
      accessToken:
        optionalManifestText(response.accessToken, "accessToken", 500) ??
        optionalManifestText(response.jobToken, "jobToken", 500) ??
        optionalManifestText(job?.accessToken, "job.accessToken", 500) ??
        optionalManifestText(job?.jobToken, "job.jobToken", 500),
      manifest: parseDownloadManifest(response.manifest ?? job?.manifest),
    };
  }
  throw new Error("The ZIP service returned an unsupported response mode.");
}

export function createProductionPublicAdapter(
  options: ProductionPublicAdapterOptions = {},
): ProductionPublicAdapter {
  const dependencies = { ...defaultDependencies(), ...options.dependencies };
  const cacheMs = Math.max(0, options.cacheMs ?? DEFAULT_CACHE_MS);
  const pollIntervalMs = Math.max(250, options.pollIntervalMs ?? DEFAULT_POLL_MS);
  const maxPollMs = Math.max(pollIntervalMs, options.maxPollMs ?? DEFAULT_MAX_POLL_MS);
  const homepageResource = new SharedResource(
    dependencies.getHomepage,
    cacheMs,
    dependencies.now,
  );
  const catalogResource = new SharedResource(
    dependencies.getCatalog,
    cacheMs,
    dependencies.now,
  );
  const albumSummaryResources = new Map<
    string,
    SharedResource<CoreAlbumSummary | null>
  >();

  function albumSummaryResource(albumId: string) {
    let resource = albumSummaryResources.get(albumId);
    if (!resource) {
      resource = new SharedResource(
        () => dependencies.getAlbumSummary(albumId),
        cacheMs,
        dependencies.now,
      );
      albumSummaryResources.set(albumId, resource);
    }
    return resource;
  }

  async function pollDownloadJob(
    jobId: string,
    accessToken: string | undefined,
    requestOptions: DownloadRequestOptions = {},
  ): Promise<PublicDownloadResult> {
    const startedAt = dependencies.now();
    while (dependencies.now() - startedAt <= maxPollMs) {
      const job = await withAbort(
        dependencies.getDownloadJob(jobId, accessToken),
        requestOptions.signal,
      );
      requestOptions.onProgress?.({
        jobId,
        status: job.status,
        progress: job.progress,
      });
      if (
        job.status === "completed" &&
        job.url &&
        job.filename &&
        typeof job.expiresAt === "number"
      ) {
        return {
          kind: "ready",
          url: job.url,
          filename: job.filename,
          expiresAt: job.expiresAt,
          manifest: parseDownloadManifest(job.manifest),
        };
      }
      if (job.status === "failed") {
        throw new Error(job.error || "The archive job failed.");
      }
      if (job.status === "expired") {
        throw new Error("The archive job expired before it could be downloaded.");
      }
      await abortableDelay(pollIntervalMs, requestOptions.signal);
    }
    throw new Error("The archive is still processing. Try the download again shortly.");
  }

  const api: PublicAdapterApi = {
    async getHomepageMedia(signal) {
      const homepage = await homepageResource.load(signal);
      return {
        feature: (homepage.feature ?? undefined) as MediaProjection | undefined,
        highlights: homepage.highlights as MediaProjection[],
      } satisfies HomepageMedia;
    },

    async renewHomepageMedia(mediaId, signal) {
      homepageResource.invalidate();
      const homepage = await homepageResource.load(signal);
      const media = [homepage.feature, ...homepage.highlights].find(
        (item) => item?.id === mediaId,
      );
      if (!media) throw new Error("The homepage image is no longer available.");
      return media as MediaProjection;
    },

    async listAlbums(signal) {
      const catalog = await catalogResource.load(signal);
      return catalog.albums;
    },

    async listCategories(signal) {
      const catalog = await catalogResource.load(signal);
      return catalog.categories as PublicCategory[];
    },

    async getAlbumSummary(albumId, signal) {
      const cached = catalogResource.peek()?.albums.find((album) => album.id === albumId);
      if (cached) return cached;
      return albumSummaryResource(albumId).load(signal);
    },

    getPublicAlbumAccess(albumId, signal) {
      return withAbort(dependencies.resolveAccess({ albumId }), signal);
    },

    getAccountAlbumAccess(albumId, signal) {
      return withAbort(dependencies.resolveAccess({ albumId }), signal);
    },

    validateAlbumPasscode(albumId, passcode, signal) {
      return withAbort(dependencies.validatePasscode({ albumId, passcode }), signal);
    },

    listAlbumMedia(albumId, request) {
      return withAbort(
        dependencies.listPhotos({
          albumId,
          cursor: request.cursor,
          grantToken: request.grantToken,
          pageSize: 60,
        }),
        request.signal,
      );
    },

    async renewAlbumMedia(albumId, mediaIds, request) {
      const page = await withAbort(
        dependencies.renewMedia({
          albumId,
          photoIds: mediaIds,
          grantToken: request.grantToken,
        }),
        request.signal,
      );
      return page.items;
    },

    async requestPhotoDownload(albumId, mediaId, grantToken) {
      const result = await dependencies.createPhotoDownload({
        albumId,
        photoId: mediaId,
        grantToken,
      });
      return { kind: "ready", ...result };
    },

    async requestAlbumDownload(
      albumId,
      mediaIds,
      grantToken,
      requestOptions = {},
    ) {
      const rawResponse = await withAbort(
        dependencies.createAlbumZip({
          albumId,
          photoIds: mediaIds,
          grantToken,
        }),
        requestOptions.signal,
      );
      const response = normalizedZipResponse(rawResponse);
      if (response.mode === "immediate") {
        return {
          kind: "ready",
          url: response.url,
          filename: response.filename,
          expiresAt: response.expiresAt,
          manifest: response.manifest,
        };
      }
      if (requestOptions.waitForCompletion === false) {
        return {
          kind: "queued",
          jobId: response.jobId,
          accessToken: response.accessToken,
          message: "Your archive is queued and will be ready shortly.",
          manifest: response.manifest,
        };
      }
      return pollDownloadJob(
        response.jobId,
        response.accessToken,
        requestOptions,
      );
    },
  };

  return {
    api,
    async getSiteContent(signal) {
      return mapSiteContent((await homepageResource.load(signal)).content);
    },
    async preload(signal) {
      await Promise.all([homepageResource.load(signal), catalogResource.load(signal)]);
    },
    invalidateCatalog: () => {
      catalogResource.invalidate();
      albumSummaryResources.clear();
    },
    invalidateHomepage: () => homepageResource.invalidate(),
    pollDownloadJob,
  };
}

let productionAdapter: ProductionPublicAdapter | undefined;

/**
 * Returns one stable adapter instance for the lifetime of the browser module.
 * Tests and previews can use `createProductionPublicAdapter` with injected
 * dependencies instead.
 */
export function getProductionPublicAdapter() {
  productionAdapter ??= createProductionPublicAdapter();
  return productionAdapter;
}
