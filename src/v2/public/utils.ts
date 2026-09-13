import type {
  AccessCapabilities,
  AlbumAccess,
  AlbumSummary,
  MediaProjection,
  MediaVariant,
  PublicDownloadResult,
} from "./types";

export function slugifyPublicPath(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);
}

export function canonicalAlbumPath(album: Pick<AlbumSummary, "id" | "slug" | "title">) {
  const slug = slugifyPublicPath(album.slug || album.title) || "album";
  return `/album/${encodeURIComponent(album.id)}/${encodeURIComponent(slug)}`;
}

export function formatAlbumDate(month: number, year: number) {
  if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(year)) {
    return "";
  }
  return new Intl.DateTimeFormat(undefined, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, 1)));
}

export function formatFileSize(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** index;
  return `${value >= 10 || index === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[index]}`;
}

export function isExpiring(expiresAt: number | undefined, skewMillis = 30_000) {
  return typeof expiresAt === "number" && expiresAt <= Date.now() + skewMillis;
}

export function bestPreviewVariant(media: MediaProjection) {
  return [...media.previewVariants].sort((left, right) => right.width - left.width)[0];
}

export function previewExpiry(media: MediaProjection) {
  const expiries = media.previewVariants
    .map((variant) => variant.expiresAt)
    .filter((value) => Number.isFinite(value));
  return expiries.length > 0 ? Math.min(...expiries) : undefined;
}

export function mediaSrcSet(media: MediaProjection, format?: MediaVariant["format"]) {
  return media.previewVariants
    .filter((variant) => !format || variant.format === format)
    .sort((left, right) => left.width - right.width)
    .map((variant) => `${variant.url} ${variant.width}w`)
    .join(", ");
}

function capabilityScore(capabilities: AccessCapabilities) {
  return (
    Number(capabilities.viewMetadata) +
    Number(capabilities.viewPreview) * 2 +
    Number(capabilities.viewOriginal) * 4 +
    Number(capabilities.downloadOriginal) * 8 +
    Number(capabilities.manage) * 16
  );
}

function accessSourcePriority(source: AlbumAccess["source"]) {
  switch (source) {
    case "admin":
      return 4;
    case "account":
      return 3;
    case "public":
      return 2;
    case "passcode":
      return 1;
  }
}

/**
 * Concurrent account and passcode attempts can both succeed. Keep the
 * strongest authoritative response rather than letting the last promise
 * accidentally downgrade the session.
 */
export function chooseStrongerAccess(current: AlbumAccess | null, incoming: AlbumAccess) {
  if (!current) return incoming;
  const currentScore = capabilityScore(current.capabilities);
  const incomingScore = capabilityScore(incoming.capabilities);
  if (incomingScore !== currentScore) return incomingScore > currentScore ? incoming : current;
  const currentSourcePriority = accessSourcePriority(current.source);
  const incomingSourcePriority = accessSourcePriority(incoming.source);
  if (incomingSourcePriority !== currentSourcePriority) {
    return incomingSourcePriority > currentSourcePriority ? incoming : current;
  }
  return (incoming.grantExpiresAt ?? 0) >= (current.grantExpiresAt ?? 0) ? incoming : current;
}

export function mergeMedia(
  current: MediaProjection[],
  incoming: MediaProjection[],
  replace = false,
) {
  const items = replace ? new Map<string, MediaProjection>() : new Map(current.map((item) => [item.id, item]));
  incoming.forEach((item) => items.set(item.id, item));
  return [...items.values()];
}

export function isSafeContactHref(href: string) {
  try {
    const origin =
      typeof window === "undefined" ? "https://gallery.invalid" : window.location.origin;
    const parsed = new URL(href, origin);
    return ["https:", "mailto:"].includes(parsed.protocol);
  } catch {
    return false;
  }
}

export function startPublicDownload(result: PublicDownloadResult) {
  if (result.kind !== "ready") return false;
  const anchor = document.createElement("a");
  anchor.href = result.url;
  anchor.download = result.filename;
  anchor.rel = "noopener noreferrer";
  anchor.style.display = "none";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  return true;
}
