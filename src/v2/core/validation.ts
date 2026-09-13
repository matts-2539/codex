import {
  DEFAULT_CAPABILITIES,
  MAX_MEDIA_PAGE_SIZE,
  type AccessCapabilities,
  type AlbumAccess,
  type AlbumSummary,
  type CursorPage,
  type DownloadJob,
  type MediaProjection,
  type MediaVariant,
} from "./contracts";

export class ContractError extends Error {
  constructor(
    message: string,
    readonly path = "payload",
  ) {
    super(`${path}: ${message}`);
    this.name = "ContractError";
  }
}

function objectAt(value: unknown, path: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ContractError("expected an object", path);
  }
  return value as Record<string, unknown>;
}

function stringAt(value: unknown, path: string, max = 500, allowEmpty = false) {
  if (typeof value !== "string") throw new ContractError("expected a string", path);
  const normalized = value.trim();
  if (!allowEmpty && !normalized) throw new ContractError("must not be empty", path);
  if (normalized.length > max) throw new ContractError(`must be at most ${max} characters`, path);
  return normalized;
}

function optionalStringAt(value: unknown, path: string, max = 500) {
  return value == null || value === "" ? undefined : stringAt(value, path, max);
}

function booleanAt(value: unknown, path: string) {
  if (typeof value !== "boolean") throw new ContractError("expected a boolean", path);
  return value;
}

function numberAt(value: unknown, path: string, min = 0, max = Number.MAX_SAFE_INTEGER) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new ContractError("expected a finite number", path);
  }
  if (value < min || value > max) throw new ContractError(`must be between ${min} and ${max}`, path);
  return value;
}

function capabilitiesAt(value: unknown, path: string): AccessCapabilities {
  const record = objectAt(value, path);
  return {
    ...DEFAULT_CAPABILITIES,
    viewMetadata: booleanAt(record.viewMetadata, `${path}.viewMetadata`),
    viewPreview: booleanAt(record.viewPreview, `${path}.viewPreview`),
    viewOriginal: booleanAt(record.viewOriginal, `${path}.viewOriginal`),
    downloadOriginal: booleanAt(record.downloadOriginal, `${path}.downloadOriginal`),
    manage: booleanAt(record.manage, `${path}.manage`),
  };
}

export function parseAlbumSummary(value: unknown, path = "album"): AlbumSummary {
  const record = objectAt(value, path);
  const visibility = stringAt(record.visibility, `${path}.visibility`, 16);
  if (visibility !== "public" && visibility !== "locked") {
    throw new ContractError("must be public or locked", `${path}.visibility`);
  }
  const presentationMode = optionalStringAt(
    record.presentationMode,
    `${path}.presentationMode`,
    20,
  );
  if (presentationMode && presentationMode !== "delivery" && presentationMode !== "editorial") {
    throw new ContractError("must be delivery or editorial", `${path}.presentationMode`);
  }
  const canvasTone = optionalStringAt(record.canvasTone, `${path}.canvasTone`, 20);
  if (canvasTone && !["noir", "charcoal", "paper"].includes(canvasTone)) {
    throw new ContractError("must be noir, charcoal, or paper", `${path}.canvasTone`);
  }
  const projectLayoutRole = optionalStringAt(
    record.projectLayoutRole,
    `${path}.projectLayoutRole`,
    20,
  );
  if (
    projectLayoutRole &&
    !["auto", "lead", "portrait", "pair", "wide"].includes(projectLayoutRole)
  ) {
    throw new ContractError("has an unsupported project layout role", `${path}.projectLayoutRole`);
  }
  return {
    id: stringAt(record.id, `${path}.id`, 200),
    title: stringAt(record.title, `${path}.title`, 200),
    slug: stringAt(record.slug, `${path}.slug`, 200, true),
    description: stringAt(record.description, `${path}.description`, 4000, true),
    categoryId: stringAt(record.categoryId, `${path}.categoryId`, 200, true),
    categoryName: stringAt(record.categoryName, `${path}.categoryName`, 200, true),
    month: numberAt(record.month, `${path}.month`, 1, 12),
    year: numberAt(record.year, `${path}.year`, 1900, 2200),
    visibility,
    downloadsEnabled: booleanAt(record.downloadsEnabled, `${path}.downloadsEnabled`),
    showCoverPublicly: booleanAt(record.showCoverPublicly, `${path}.showCoverPublicly`),
    photoCount: numberAt(record.photoCount, `${path}.photoCount`, 0),
    coverUrl: optionalStringAt(record.coverUrl, `${path}.coverUrl`, 5000),
    coverExpiresAt:
      record.coverExpiresAt == null ? undefined : numberAt(record.coverExpiresAt, `${path}.coverExpiresAt`, 0),
    coverWidth:
      record.coverWidth == null
        ? undefined
        : numberAt(record.coverWidth, `${path}.coverWidth`, 1, 50_000),
    coverHeight:
      record.coverHeight == null
        ? undefined
        : numberAt(record.coverHeight, `${path}.coverHeight`, 1, 50_000),
    presentationMode: (presentationMode ?? "delivery") as AlbumSummary["presentationMode"],
    canvasTone: (canvasTone ?? "noir") as AlbumSummary["canvasTone"],
    projectFeatured:
      record.projectFeatured == null
        ? false
        : booleanAt(record.projectFeatured, `${path}.projectFeatured`),
    projectOrder:
      record.projectOrder == null
        ? 0
        : numberAt(record.projectOrder, `${path}.projectOrder`, 0, 10_000),
    projectLayoutRole: (projectLayoutRole ?? "auto") as AlbumSummary["projectLayoutRole"],
    projectStatement: optionalStringAt(
      record.projectStatement,
      `${path}.projectStatement`,
      1_200,
    ),
    location: optionalStringAt(record.location, `${path}.location`, 200),
  };
}

function mediaVariantAt(value: unknown, path: string): MediaVariant {
  const record = objectAt(value, path);
  const format = stringAt(record.format, `${path}.format`, 10);
  if (format !== "jpeg" && format !== "webp" && format !== "avif") {
    throw new ContractError("unsupported derivative format", `${path}.format`);
  }
  return {
    url: stringAt(record.url, `${path}.url`, 5000),
    width: numberAt(record.width, `${path}.width`, 1, 50_000),
    height: numberAt(record.height, `${path}.height`, 1, 50_000),
    format,
    expiresAt: numberAt(record.expiresAt, `${path}.expiresAt`, 0),
  };
}

export function parseMediaProjection(value: unknown, path = "media"): MediaProjection {
  const record = objectAt(value, path);
  const variants = Array.isArray(record.previewVariants) ? record.previewVariants : [];
  if (variants.length === 0 || variants.length > 12) {
    throw new ContractError("must contain between 1 and 12 preview variants", `${path}.previewVariants`);
  }
  const focalPoint =
    record.focalPoint == null
      ? undefined
      : (() => {
          const point = objectAt(record.focalPoint, `${path}.focalPoint`);
          return {
            x: numberAt(point.x, `${path}.focalPoint.x`, 0, 1),
            y: numberAt(point.y, `${path}.focalPoint.y`, 0, 1),
          };
        })();
  const capabilities = capabilitiesAt(record.capabilities, `${path}.capabilities`);
  const displayRole = optionalStringAt(record.displayRole, `${path}.displayRole`, 20);
  if (displayRole && !["auto", "full", "wide", "inset", "pair"].includes(displayRole)) {
    throw new ContractError("has an unsupported display role", `${path}.displayRole`);
  }
  const originalUrl = optionalStringAt(record.originalUrl, `${path}.originalUrl`, 5000);
  const downloadUrl = optionalStringAt(record.downloadUrl, `${path}.downloadUrl`, 5000);
  if (!capabilities.viewOriginal && originalUrl) {
    throw new ContractError("must not expose an original URL without viewOriginal capability", `${path}.originalUrl`);
  }
  if (!capabilities.downloadOriginal && downloadUrl) {
    throw new ContractError("must not expose a download URL without downloadOriginal capability", `${path}.downloadUrl`);
  }
  return {
    id: stringAt(record.id, `${path}.id`, 200),
    displayName: stringAt(record.displayName, `${path}.displayName`, 250),
    alt: stringAt(record.alt, `${path}.alt`, 500, true),
    width: numberAt(record.width, `${path}.width`, 1, 50_000),
    height: numberAt(record.height, `${path}.height`, 1, 50_000),
    size: numberAt(record.size, `${path}.size`, 0),
    blurDataUrl: optionalStringAt(record.blurDataUrl, `${path}.blurDataUrl`, 20_000),
    focalPoint,
    previewVariants: variants.map((item, index) => mediaVariantAt(item, `${path}.previewVariants[${index}]`)),
    originalUrl,
    originalExpiresAt:
      record.originalExpiresAt == null ? undefined : numberAt(record.originalExpiresAt, `${path}.originalExpiresAt`, 0),
    downloadUrl,
    downloadExpiresAt:
      record.downloadExpiresAt == null ? undefined : numberAt(record.downloadExpiresAt, `${path}.downloadExpiresAt`, 0),
    capabilities,
    order:
      record.order == null ? 0 : numberAt(record.order, `${path}.order`, 0, 1_000_000),
    displayRole: (displayRole ?? "auto") as MediaProjection["displayRole"],
    caption: optionalStringAt(record.caption, `${path}.caption`, 1_000),
    credit: optionalStringAt(record.credit, `${path}.credit`, 300),
  };
}

function cursorPageAt(value: unknown, path: string): CursorPage<MediaProjection> {
  const record = objectAt(value, path);
  const items = Array.isArray(record.items) ? record.items : [];
  if (items.length > MAX_MEDIA_PAGE_SIZE) {
    throw new ContractError(`must contain at most ${MAX_MEDIA_PAGE_SIZE} items`, `${path}.items`);
  }
  return {
    items: items.map((item, index) => parseMediaProjection(item, `${path}.items[${index}]`)),
    nextCursor: optionalStringAt(record.nextCursor, `${path}.nextCursor`, 2000),
    hasMore: booleanAt(record.hasMore, `${path}.hasMore`),
  };
}

export function parseAlbumAccess(value: unknown): AlbumAccess {
  const record = objectAt(value, "access");
  const source = stringAt(record.source, "access.source", 20);
  if (source !== "public" && source !== "passcode" && source !== "account" && source !== "admin") {
    throw new ContractError("unsupported access source", "access.source");
  }
  return {
    album: parseAlbumSummary(record.album, "access.album"),
    source,
    capabilities: capabilitiesAt(record.capabilities, "access.capabilities"),
    grantToken: optionalStringAt(record.grantToken, "access.grantToken", 5000),
    grantExpiresAt:
      record.grantExpiresAt == null ? undefined : numberAt(record.grantExpiresAt, "access.grantExpiresAt", 0),
    media: cursorPageAt(record.media, "access.media"),
  };
}

export function parseDownloadJob(value: unknown): DownloadJob {
  const record = objectAt(value, "job");
  const status = stringAt(record.status, "job.status", 20);
  if (!["queued", "running", "completed", "failed", "expired"].includes(status)) {
    throw new ContractError("unsupported job status", "job.status");
  }
  const rawManifest = Array.isArray(record.manifest) ? record.manifest : [];
  return {
    id: stringAt(record.id, "job.id", 200),
    status: status as DownloadJob["status"],
    progress: numberAt(record.progress, "job.progress", 0, 100),
    filename: optionalStringAt(record.filename, "job.filename", 250),
    url: optionalStringAt(record.url, "job.url", 5000),
    expiresAt: record.expiresAt == null ? undefined : numberAt(record.expiresAt, "job.expiresAt", 0),
    retryable: booleanAt(record.retryable, "job.retryable"),
    manifest: rawManifest.slice(0, 5000).map((entry, index) => {
      const item = objectAt(entry, `job.manifest[${index}]`);
      const reason = optionalStringAt(item.reason, `job.manifest[${index}].reason`, 30);
      if (reason && !["disabled", "missing", "not-found", "unauthorized"].includes(reason)) {
        throw new ContractError("unsupported omission reason", `job.manifest[${index}].reason`);
      }
      return {
        photoId: stringAt(item.photoId, `job.manifest[${index}].photoId`, 200),
        filename: optionalStringAt(item.filename, `job.manifest[${index}].filename`, 250),
        included: booleanAt(item.included, `job.manifest[${index}].included`),
        reason: reason as
          | "disabled"
          | "missing"
          | "not-found"
          | "unauthorized"
          | undefined,
      };
    }),
    error: optionalStringAt(record.error, "job.error", 500),
  };
}
