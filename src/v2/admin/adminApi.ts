import { callV2AdminMutation, callV2AdminQuery } from "../../services/v2Callables";
import type {
  AccessGrant,
  AlbumCanvasTone,
  AlbumPresentationMode,
  AlbumSummary,
  PhotoDisplayRole,
  GalleryUserProfile,
  HighlightMode,
  JobStatus,
  ProjectLayoutRole,
  SiteContentV2,
} from "../core/contracts";
import {
  normalizeUploadProcessingState,
  type UploadProcessingState,
} from "./uploadState";

type WireRecord = Record<string, unknown>;

export interface AdminOverview {
  albums: { total: number; public: number; locked: number; deleted: number } | null;
  media: { total: number; processing: number; failed: number } | null;
  users: { total: number; disabled: number } | null;
  jobs: { active: number; failed: number; partial: boolean } | null;
  storageBytes: number | null;
  errors: Array<{ section: string; message: string }>;
  truncated: Record<string, boolean>;
}

export interface AdminAlbum extends AlbumSummary {
  schemaVersion: number;
  deletedAt?: number;
  createdAt?: number;
  updatedAt?: number;
  coverMediaId?: string;
}

export interface AdminCategory {
  id: string;
  name: string;
  slug: string;
  visibleInDropdown: boolean;
  sortOrder: number;
  deletedAt?: number;
  createdAt?: number;
  updatedAt?: number;
}

export type AdminMediaType = "photo" | "cover" | "feature" | "highlight";
export type HomepageMediaType = Extract<AdminMediaType, "feature" | "highlight">;

export interface AdminMedia {
  id: string;
  type?: AdminMediaType;
  albumId?: string;
  displayName: string;
  alt: string;
  active: boolean;
  order: number;
  status: "uploading" | "processing" | "ready" | "failed" | "deleted";
  previewUrl?: string;
  error?: string;
  expiresAt?: number;
}

export interface AdminPhoto extends AdminMedia {
  type: "photo";
  albumId: string;
  downloadEnabled: boolean;
  isCover: boolean;
  size: number;
  width: number;
  height: number;
  caption: string;
  credit: string;
  displayRole: PhotoDisplayRole;
  focalPoint?: { x: number; y: number };
  deletedAt?: number;
  recoverableUntil?: number;
}

export interface HomepageAdminMedia extends AdminMedia {
  type: HomepageMediaType;
}

export interface DiagnosticItem {
  id: string;
  severity: "info" | "warning" | "critical";
  kind: string;
  summary: string;
  count: number;
}

export interface AdminDiagnostics {
  diagnostics: DiagnosticItem[];
  checkedAlbums: number;
  truncated: boolean;
  generatedAt?: number;
}

export interface AdminAuditEvent {
  id: string;
  actorUid: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  outcome: "success" | "failure" | "unknown";
  createdAt?: number;
  summary: string;
}

export interface AdminJobManifestEntry {
  photoId: string;
  filename?: string;
  included: boolean;
  reason?: "disabled" | "missing" | "not-found" | "unauthorized";
}

export interface AdminJob {
  id: string;
  jobType: "download" | "deletion";
  status: JobStatus;
  progress: number;
  filename?: string;
  retryable: boolean;
  manifest: AdminJobManifestEntry[];
  error?: string;
}

export interface UploadSession {
  mediaId: string;
  uploadUrl: string;
  finalizeToken: string;
  expiresAt: number;
  requiredHeaders: Record<string, string>;
  assetClass?: AdminMediaType;
}

export interface PasscodeRecord {
  id: string;
  label: string;
  active: boolean;
  hashVersion: "scrypt-v1" | "sha256-legacy";
  createdAt?: number;
  updatedAt?: number;
}

export interface AdminUser extends GalleryUserProfile {
  grants: AccessGrant[];
  deletedAt?: number;
  recoverableUntil?: number;
}

export interface ManagedUserSetupResult {
  user?: AdminUser;
  invitationSent: boolean;
  invitationPending: boolean;
  delivery: string;
  setupLink?: string;
}

export interface HomepageMediaPatch {
  active?: boolean;
  title?: string;
  alt?: string;
  order?: number;
}

export interface BeginAdminUploadInput {
  assetClass: AdminMediaType;
  albumId?: string;
  photoId?: string;
  mediaId?: string;
  variant?: "original" | "preview";
  filename: string;
  contentType: string;
  size: number;
}

export interface FinalizeAdminUploadInput {
  mediaId?: string;
  finalizeToken: string;
  alt?: string;
  downloadEnabled?: boolean;
  active?: boolean;
  title?: string;
  order?: number;
}

export interface FinalizeAdminUploadResult {
  media: AdminMedia;
  status: string;
  processingState: UploadProcessingState;
  mediaId?: string;
  mediaObjectId?: string;
  assetClass?: AdminMediaType;
}

const MAX_CURSOR_PAGES = 200;

function isRecord(value: unknown): value is WireRecord {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function responseRecord(value: unknown, service: string): WireRecord {
  if (!isRecord(value)) {
    throw new Error(`${service} returned an invalid response.`);
  }
  return value;
}

function textValue(value: unknown, fallback = "") {
  return typeof value === "string" ? value : fallback;
}

function requiredText(value: unknown, service: string) {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${service} returned an invalid response.`);
  }
  return value;
}

function booleanValue(value: unknown, fallback = false) {
  return typeof value === "boolean" ? value : fallback;
}

function numberValue(value: unknown, fallback = 0) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function nonNegativeInteger(value: unknown, fallback = 0) {
  return Math.max(0, Math.trunc(numberValue(value, fallback)));
}

function timestampValue(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) return value;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  if (!isRecord(value)) return undefined;
  const seconds = numberValue(value.seconds ?? value._seconds, Number.NaN);
  const nanoseconds = numberValue(value.nanoseconds ?? value._nanoseconds, 0);
  if (!Number.isFinite(seconds)) return undefined;
  return Math.max(0, seconds * 1000 + nanoseconds / 1_000_000);
}

function stringArray(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.length > 0);
}

function optionalCursor(value: unknown) {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function normalizeVisibility(value: unknown): AdminAlbum["visibility"] {
  return value === "public" ? "public" : "locked";
}

function normalizePresentationMode(value: unknown): AlbumPresentationMode {
  return value === "editorial" ? "editorial" : "delivery";
}

function normalizeCanvasTone(value: unknown): AlbumCanvasTone {
  return value === "paper" || value === "charcoal" ? value : "noir";
}

function normalizeProjectLayoutRole(value: unknown): ProjectLayoutRole {
  return value === "lead" || value === "portrait" || value === "pair" || value === "wide"
    ? value
    : "auto";
}

function normalizePhotoDisplayRole(value: unknown): PhotoDisplayRole {
  return value === "full" || value === "wide" || value === "inset" || value === "pair"
    ? value
    : "auto";
}

function parseAdminAlbum(value: unknown): AdminAlbum {
  const album = responseRecord(value, "The album service");
  return {
    id: requiredText(album.id, "The album service"),
    schemaVersion: nonNegativeInteger(album.schemaVersion, 1),
    title: textValue(album.title),
    slug: textValue(album.slug),
    description: textValue(album.description),
    categoryId: textValue(album.categoryId),
    categoryName: textValue(album.categoryName),
    month: Math.min(12, Math.max(1, nonNegativeInteger(album.month, 1))),
    year: nonNegativeInteger(album.year, new Date().getFullYear()),
    visibility: normalizeVisibility(album.visibility),
    downloadsEnabled: booleanValue(album.downloadsEnabled),
    showCoverPublicly: booleanValue(album.showCoverPublicly),
    photoCount: nonNegativeInteger(album.photoCount),
    presentationMode: normalizePresentationMode(album.presentationMode),
    canvasTone: normalizeCanvasTone(album.canvasTone),
    projectFeatured: booleanValue(album.projectFeatured),
    projectOrder: nonNegativeInteger(album.projectOrder),
    projectLayoutRole: normalizeProjectLayoutRole(album.projectLayoutRole),
    projectStatement: textValue(album.projectStatement),
    location: textValue(album.location),
    ...(textValue(album.coverUrl) ? { coverUrl: textValue(album.coverUrl) } : {}),
    ...(timestampValue(album.coverExpiresAt)
      ? { coverExpiresAt: timestampValue(album.coverExpiresAt) }
      : {}),
    ...(numberValue(album.coverWidth) > 0
      ? { coverWidth: numberValue(album.coverWidth) }
      : {}),
    ...(numberValue(album.coverHeight) > 0
      ? { coverHeight: numberValue(album.coverHeight) }
      : {}),
    ...(textValue(album.coverMediaId) ? { coverMediaId: textValue(album.coverMediaId) } : {}),
    ...(timestampValue(album.deletedAt) ? { deletedAt: timestampValue(album.deletedAt) } : {}),
    ...(timestampValue(album.createdAt) ? { createdAt: timestampValue(album.createdAt) } : {}),
    ...(timestampValue(album.updatedAt) ? { updatedAt: timestampValue(album.updatedAt) } : {}),
  };
}

function parseAdminCategory(value: unknown): AdminCategory {
  const category = responseRecord(value, "The category service");
  return {
    id: requiredText(category.id, "The category service"),
    name: textValue(category.name),
    slug: textValue(category.slug),
    visibleInDropdown: booleanValue(category.visibleInDropdown),
    sortOrder: nonNegativeInteger(category.sortOrder),
    ...(timestampValue(category.deletedAt)
      ? { deletedAt: timestampValue(category.deletedAt) }
      : {}),
    ...(timestampValue(category.createdAt)
      ? { createdAt: timestampValue(category.createdAt) }
      : {}),
    ...(timestampValue(category.updatedAt)
      ? { updatedAt: timestampValue(category.updatedAt) }
      : {}),
  };
}

function normalizeGrantType(value: unknown): AccessGrant["type"] | null {
  return value === "album" || value === "category" || value === "global" ? value : null;
}

function parseUserGrants(user: WireRecord) {
  const grants: AccessGrant[] = [];
  if (Array.isArray(user.grants)) {
    user.grants.forEach((value, index) => {
      if (!isRecord(value)) return;
      const type = normalizeGrantType(value.type);
      if (!type) return;
      const resourceId = textValue(value.resourceId || value.targetId);
      if (type !== "global" && !resourceId) return;
      grants.push({
        id: textValue(value.id, `grant-${index}-${type}-${resourceId || "global"}`),
        type,
        ...(resourceId ? { resourceId } : {}),
        active: booleanValue(value.active, true),
        ...(timestampValue(value.expiresAt)
          ? { expiresAt: timestampValue(value.expiresAt) }
          : {}),
        ...(timestampValue(value.createdAt)
          ? { createdAt: timestampValue(value.createdAt) }
          : {}),
        ...(timestampValue(value.updatedAt)
          ? { updatedAt: timestampValue(value.updatedAt) }
          : {}),
      });
    });
  }

  const addLegacy = (type: AccessGrant["type"], resourceId?: string) => {
    if (
      grants.some(
        (grant) =>
          grant.type === type && (grant.resourceId || "") === (resourceId || ""),
      )
    ) {
      return;
    }
    grants.push({
      id: `legacy-${type}-${resourceId || "global"}`,
      type,
      ...(resourceId ? { resourceId } : {}),
      active: true,
    });
  };

  if (booleanValue(user.allAccess)) addLegacy("global");
  stringArray(user.allowedAlbumIds).forEach((id) => addLegacy("album", id));
  stringArray(user.allowedCategoryIds).forEach((id) => addLegacy("category", id));
  return grants;
}

function normalizeUserRole(value: unknown): GalleryUserProfile["role"] {
  return value === "owner" || value === "admin" || value === "trusted"
    ? value
    : "limited";
}

function parseAdminUser(value: unknown): AdminUser {
  const user = responseRecord(value, "The user service");
  return {
    id: requiredText(user.id || user.uid, "The user service"),
    email: textValue(user.email),
    displayName: textValue(user.displayName),
    role: normalizeUserRole(user.role),
    disabled: booleanValue(user.disabled),
    grants: parseUserGrants(user),
    ...(timestampValue(user.createdAt) ? { createdAt: timestampValue(user.createdAt) } : {}),
    ...(timestampValue(user.updatedAt) ? { updatedAt: timestampValue(user.updatedAt) } : {}),
    ...(timestampValue(user.deletedAt) ? { deletedAt: timestampValue(user.deletedAt) } : {}),
    ...(timestampValue(user.recoverableUntil)
      ? { recoverableUntil: timestampValue(user.recoverableUntil) }
      : {}),
  };
}

function parseAdminMedia(value: unknown, type?: AdminMediaType): AdminMedia {
  const media = responseRecord(value, "The media service");
  const status =
    media.status === "uploading" ||
    media.status === "processing" ||
    media.status === "ready" ||
    media.status === "deleted"
      ? media.status
      : "failed";
  return {
    id: requiredText(media.id || media.mediaId, "The media service"),
    ...(type ? { type } : {}),
    ...(textValue(media.albumId) ? { albumId: textValue(media.albumId) } : {}),
    displayName: textValue(media.displayName || media.title, "Media"),
    alt: textValue(media.alt),
    active: booleanValue(media.active),
    order: nonNegativeInteger(media.order),
    status,
    ...(textValue(media.previewUrl) ? { previewUrl: textValue(media.previewUrl) } : {}),
    ...(textValue(media.error) ? { error: textValue(media.error) } : {}),
    ...(timestampValue(media.expiresAt)
      ? { expiresAt: timestampValue(media.expiresAt) }
      : {}),
  };
}

function parseHomepageMedia(value: unknown, type: HomepageMediaType): HomepageAdminMedia {
  return { ...parseAdminMedia(value, type), type };
}

function parseAdminPhoto(value: unknown): AdminPhoto {
  const photo = responseRecord(value, "The photo service");
  const media = parseAdminMedia(photo, "photo");
  return {
    ...media,
    type: "photo",
    albumId: requiredText(photo.albumId, "The photo service"),
    downloadEnabled: booleanValue(photo.downloadEnabled),
    isCover: booleanValue(photo.isCover),
    size: Math.max(0, numberValue(photo.size)),
    width: Math.max(0, numberValue(photo.width)),
    height: Math.max(0, numberValue(photo.height)),
    caption: textValue(photo.caption),
    credit: textValue(photo.credit),
    displayRole: normalizePhotoDisplayRole(photo.displayRole),
    ...(photo.focalPoint && typeof photo.focalPoint === "object" && !Array.isArray(photo.focalPoint)
      ? (() => {
          const point = photo.focalPoint as Record<string, unknown>;
          const x = numberValue(point.x, -1);
          const y = numberValue(point.y, -1);
          return x >= 0 && x <= 1 && y >= 0 && y <= 1
            ? { focalPoint: { x, y } }
            : {};
        })()
      : {}),
    ...(timestampValue(photo.deletedAt)
      ? { deletedAt: timestampValue(photo.deletedAt) }
      : {}),
    ...(timestampValue(photo.recoverableUntil)
      ? { recoverableUntil: timestampValue(photo.recoverableUntil) }
      : {}),
  };
}

function parsePasscode(value: unknown): PasscodeRecord {
  const passcode = responseRecord(value, "The passcode service");
  return {
    id: requiredText(passcode.id, "The passcode service"),
    label: textValue(passcode.label),
    active: booleanValue(passcode.active),
    hashVersion: passcode.hashVersion === "scrypt-v1" ? "scrypt-v1" : "sha256-legacy",
    ...(timestampValue(passcode.createdAt)
      ? { createdAt: timestampValue(passcode.createdAt) }
      : {}),
    ...(timestampValue(passcode.updatedAt)
      ? { updatedAt: timestampValue(passcode.updatedAt) }
      : {}),
  };
}

function normalizeJobStatus(value: unknown): JobStatus {
  if (value === "running" || value === "completed" || value === "expired") return value;
  if (value === "failed") return "failed";
  return "queued";
}

function normalizeProgress(value: unknown) {
  const progress = numberValue(value);
  const percentage = progress > 0 && progress < 1 ? progress * 100 : progress;
  return Math.round(Math.min(100, Math.max(0, percentage)));
}

function parseJob(value: unknown): AdminJob {
  const job = responseRecord(value, "The jobs service");
  const manifest = Array.isArray(job.manifest)
    ? job.manifest.flatMap((entry): AdminJobManifestEntry[] => {
        if (!isRecord(entry)) return [];
        const photoId = textValue(entry.photoId);
        if (!photoId) return [];
        const reason =
          entry.reason === "disabled" ||
          entry.reason === "missing" ||
          entry.reason === "not-found" ||
          entry.reason === "unauthorized"
            ? entry.reason
            : undefined;
        return [
          {
            photoId,
            included: booleanValue(entry.included),
            ...(textValue(entry.filename) ? { filename: textValue(entry.filename) } : {}),
            ...(reason ? { reason } : {}),
          },
        ];
      })
    : [];
  return {
    id: requiredText(job.id, "The jobs service"),
    jobType: job.jobType === "deletion" ? "deletion" : "download",
    status: normalizeJobStatus(job.status),
    progress: normalizeProgress(job.progress),
    retryable: booleanValue(job.retryable),
    manifest,
    ...(textValue(job.filename) ? { filename: textValue(job.filename) } : {}),
    ...(textValue(job.error) ? { error: textValue(job.error) } : {}),
  };
}

function parseAuditEvent(value: unknown): AdminAuditEvent {
  const event = responseRecord(value, "The audit service");
  const outcome =
    event.outcome === "success" || event.outcome === "failure" ? event.outcome : "unknown";
  const action = textValue(event.action);
  return {
    id: requiredText(event.id, "The audit service"),
    actorUid: textValue(event.actorUid, "system"),
    actorRole: textValue(event.actorRole, "unknown"),
    action,
    targetType: textValue(event.targetType),
    targetId: textValue(event.targetId),
    outcome,
    ...(timestampValue(event.createdAt)
      ? { createdAt: timestampValue(event.createdAt) }
      : {}),
    summary: textValue(event.summary, action || "No sensitive detail recorded."),
  };
}

function parseSiteContent(value: unknown): SiteContentV2 {
  const content = responseRecord(value, "The site content service");
  return {
    schemaVersion: 2,
    siteName: textValue(content.siteName),
    introNavLabel: textValue(content.introNavLabel),
    highlightsNavLabel: textValue(content.highlightsNavLabel),
    galleryNavLabel: textValue(content.galleryNavLabel),
    aboutNavLabel: textValue(content.aboutNavLabel),
    loginLabel: textValue(content.loginLabel),
    heroKicker: textValue(content.heroKicker),
    heroTitle: textValue(content.heroTitle),
    heroTitleSizeDesktop: textValue(content.heroTitleSizeDesktop, "8"),
    heroTitleSizeMobile: textValue(content.heroTitleSizeMobile, "5"),
    heroIntro: textValue(content.heroIntro),
    heroButtonLabel: textValue(content.heroButtonLabel),
    heroImageAlt: textValue(content.heroImageAlt),
    highlightsMode: content.highlightsMode === "rotation" ? "rotation" : "masonry",
    highlightsButtonLabel: textValue(content.highlightsButtonLabel),
    highlightsKicker: textValue(content.highlightsKicker),
    highlightsTitle: textValue(content.highlightsTitle),
    highlightsIntro: textValue(content.highlightsIntro),
    galleryKicker: textValue(content.galleryKicker),
    galleryTitle: textValue(content.galleryTitle),
    galleryIntro: textValue(content.galleryIntro),
    albumSearchLabel: textValue(content.albumSearchLabel),
    albumSearchPlaceholder: textValue(content.albumSearchPlaceholder),
    categoryFilterLabel: textValue(content.categoryFilterLabel),
    monthFilterLabel: textValue(content.monthFilterLabel),
    allCategoriesLabel: textValue(content.allCategoriesLabel),
    noAlbumsTitle: textValue(content.noAlbumsTitle),
    noAlbumsBody: textValue(content.noAlbumsBody),
    aboutKicker: textValue(content.aboutKicker),
    aboutTitle: textValue(content.aboutTitle),
    aboutTitleSizeDesktop: textValue(content.aboutTitleSizeDesktop, "4.4"),
    aboutTitleSizeMobile: textValue(content.aboutTitleSizeMobile, "3"),
    aboutBody: textValue(content.aboutBody),
    instagramLabel: textValue(content.instagramLabel),
    instagramUrl: textValue(content.instagramUrl),
    emailLabel: textValue(content.emailLabel),
    emailUrl: textValue(content.emailUrl),
    bookingLabel: textValue(content.bookingLabel),
    bookingUrl: textValue(content.bookingUrl),
    footerNote: textValue(content.footerNote),
    seoTitle: textValue(content.seoTitle),
    seoDescription: textValue(content.seoDescription),
    seoImageUrl: textValue(content.seoImageUrl),
  };
}

function grantPayload(
  role: Exclude<GalleryUserProfile["role"], "owner">,
  grants: Array<Pick<AccessGrant, "type" | "resourceId">>,
) {
  const normalized = grants.map(({ type, resourceId }) => ({
    type,
    ...(type !== "global" && resourceId ? { resourceId } : {}),
  }));
  return {
    grants: normalized,
    allAccess: role === "admin" || normalized.some((grant) => grant.type === "global"),
    allowedAlbumIds: normalized.flatMap((grant) =>
      grant.type === "album" && grant.resourceId ? [grant.resourceId] : [],
    ),
    allowedCategoryIds: normalized.flatMap((grant) =>
      grant.type === "category" && grant.resourceId ? [grant.resourceId] : [],
    ),
  };
}

async function collectCursorPages<T>(
  service: string,
  load: (cursor?: string) => Promise<unknown>,
  field: string,
  parse: (value: unknown) => T,
) {
  const items: T[] = [];
  const seenCursors = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < MAX_CURSOR_PAGES; page += 1) {
    const response = responseRecord(await load(cursor), service);
    const pageItems = response[field];
    if (!Array.isArray(pageItems)) {
      throw new Error(`${service} returned an invalid response.`);
    }
    items.push(...pageItems.map(parse));
    const nextCursor = optionalCursor(response.nextCursor);
    if (!nextCursor) return items;
    if (seenCursors.has(nextCursor) || nextCursor === cursor) {
      throw new Error(`${service} returned an invalid pagination cursor.`);
    }
    seenCursors.add(nextCursor);
    cursor = nextCursor;
  }
  throw new Error(`${service} exceeded the supported pagination limit.`);
}

export async function getAdminOverview() {
  const raw = responseRecord(
    await callV2AdminQuery<Record<string, never>, unknown>("v2AdminOverview", {}),
    "The overview service",
  );
  const albums = isRecord(raw.albums) ? raw.albums : null;
  const media = isRecord(raw.media) ? raw.media : null;
  const users = isRecord(raw.users) ? raw.users : null;
  const jobs = isRecord(raw.jobs) ? raw.jobs : null;
  const errors = Array.isArray(raw.errors)
    ? raw.errors.flatMap((value) => {
        if (!isRecord(value)) return [];
        const section = textValue(value.section);
        const message = textValue(value.message);
        return section && message ? [{ section, message }] : [];
      })
    : [];
  const truncated = isRecord(raw.truncated)
    ? Object.fromEntries(
        Object.entries(raw.truncated).map(([key, value]) => [
          key,
          booleanValue(value),
        ]),
      )
    : {};
  return {
    albums: albums
      ? {
          total: nonNegativeInteger(albums.total),
          public: nonNegativeInteger(albums.public),
          locked: nonNegativeInteger(albums.locked),
          deleted: nonNegativeInteger(albums.deleted),
        }
      : null,
    media: media
      ? {
          total: nonNegativeInteger(media.total),
          processing: nonNegativeInteger(media.processing),
          failed: nonNegativeInteger(media.failed),
        }
      : null,
    users: users
      ? {
          total: nonNegativeInteger(users.total),
          disabled: nonNegativeInteger(users.disabled),
        }
      : null,
    jobs: jobs
      ? {
          active: nonNegativeInteger(jobs.active),
          failed: nonNegativeInteger(jobs.failed),
          partial: booleanValue(jobs.partial),
        }
      : null,
    storageBytes:
      typeof raw.storageBytes === "number" && Number.isFinite(raw.storageBytes)
        ? Math.max(0, raw.storageBytes)
        : null,
    errors,
    truncated,
  } satisfies AdminOverview;
}

export async function listAdminAlbums(includeDeleted = true) {
  const albums = await collectCursorPages(
    "The album service",
    (cursor) =>
      callV2AdminQuery<{ cursor?: string; includeDeleted: boolean }, unknown>(
        "v2ListAdminAlbums",
        { includeDeleted, ...(cursor ? { cursor } : {}) },
      ),
    "albums",
    parseAdminAlbum,
  );
  return { albums: [...new Map(albums.map((album) => [album.id, album])).values()] };
}

export async function upsertAdminAlbum(
  album: Partial<AdminAlbum> &
    Pick<AdminAlbum, "title"> & { idempotencyKey?: string },
) {
  const raw = responseRecord(
    await callV2AdminMutation<typeof album, unknown>("v2UpsertAlbum", album),
    "The album service",
  );
  return { album: parseAdminAlbum(raw.album) };
}

export function deleteAdminAlbum(albumId: string) {
  return callV2AdminMutation<
    { albumId: string },
    { albumId: string; jobId?: string; deleted: boolean; recoverableUntil?: number }
  >("v2DeleteAlbum", { albumId });
}

export async function restoreAdminAlbum(albumId: string) {
  const raw = responseRecord(
    await callV2AdminMutation<{ albumId: string }, unknown>("v2RestoreAlbum", {
      albumId,
    }),
    "The album service",
  );
  return { album: parseAdminAlbum(raw.album) };
}

export async function listAlbumPasscodes(albumId: string) {
  const raw = responseRecord(
    await callV2AdminQuery<{ albumId: string }, unknown>("v2ListPasscodes", {
      albumId,
    }),
    "The passcode service",
  );
  if (!Array.isArray(raw.passcodes)) {
    throw new Error("The passcode service returned an invalid response.");
  }
  return { passcodes: raw.passcodes.map(parsePasscode) };
}

export async function createAlbumPasscodeV2(
  albumId: string,
  label: string,
  passcode: string,
  idempotencyKey: string,
) {
  const input = { albumId, label, passcode, idempotencyKey };
  const raw = responseRecord(
    await callV2AdminMutation<typeof input, unknown>("v2CreatePasscode", input),
    "The passcode service",
  );
  return { passcode: parsePasscode(raw.passcode) };
}

export async function setAlbumPasscodeActiveV2(
  albumId: string,
  passcodeId: string,
  active: boolean,
) {
  const raw = responseRecord(
    await callV2AdminMutation<
      { albumId: string; passcodeId: string; active: boolean },
      unknown
    >("v2SetPasscodeActive", { albumId, passcodeId, active }),
    "The passcode service",
  );
  return { passcode: parsePasscode(raw.passcode) };
}

export function deleteAlbumPasscodeV2(albumId: string, passcodeId: string) {
  return callV2AdminMutation<
    { albumId: string; passcodeId: string },
    { deleted: boolean }
  >("v2DeletePasscode", { albumId, passcodeId });
}

export async function listAdminCategories() {
  const raw = responseRecord(
    await callV2AdminQuery<Record<string, never>, unknown>("v2ListCategories", {}),
    "The category service",
  );
  if (!Array.isArray(raw.categories)) {
    throw new Error("The category service returned an invalid response.");
  }
  return {
    categories: raw.categories.map(parseAdminCategory),
    truncated: booleanValue(raw.truncated),
  };
}

export async function upsertAdminCategory(
  category: Partial<AdminCategory> &
    Pick<AdminCategory, "name"> & { idempotencyKey?: string },
) {
  const raw = responseRecord(
    await callV2AdminMutation<typeof category, unknown>("v2UpsertCategory", category),
    "The category service",
  );
  return { category: parseAdminCategory(raw.category) };
}

export function deleteAdminCategory(
  categoryId: string,
  replacementCategoryId?: string,
) {
  return callV2AdminMutation<
    { categoryId: string; replacementCategoryId?: string },
    { jobId?: string; deleted: boolean }
  >("v2DeleteCategory", { categoryId, replacementCategoryId });
}

export async function reorderAdminCategories(categoryIds: string[]) {
  const raw = responseRecord(
    await callV2AdminMutation<{ categoryIds: string[] }, unknown>(
      "v2ReorderCategories",
      { categoryIds },
    ),
    "The category service",
  );
  if (!Array.isArray(raw.categories)) {
    throw new Error("The category service returned an invalid response.");
  }
  return { categories: raw.categories.map(parseAdminCategory) };
}

export async function listAdminUsers() {
  const users = await collectCursorPages(
    "The user service",
    (cursor) =>
      callV2AdminQuery<{ cursor?: string }, unknown>("v2ListUsers", {
        ...(cursor ? { cursor } : {}),
      }),
    "users",
    parseAdminUser,
  );
  return { users: [...new Map(users.map((user) => [user.id, user])).values()] };
}

export async function createAdminUser(input: {
  email: string;
  displayName: string;
  role: Exclude<GalleryUserProfile["role"], "owner">;
  grants: Array<Pick<AccessGrant, "type" | "resourceId">>;
  idempotencyKey: string;
}) {
  const wire = { ...input, ...grantPayload(input.role, input.grants) };
  const raw = responseRecord(
    await callV2AdminMutation<typeof wire, unknown>("v2CreateManagedUser", wire),
    "The user service",
  );
  return {
    user: raw.user ? parseAdminUser(raw.user) : undefined,
    invitationSent: booleanValue(raw.invitationSent),
    invitationPending: booleanValue(raw.invitationPending, true),
    delivery: textValue(raw.delivery, "manual"),
    ...(textValue(raw.setupLink) ? { setupLink: textValue(raw.setupLink) } : {}),
  } satisfies ManagedUserSetupResult;
}

export async function updateAdminUser(input: {
  uid: string;
  displayName: string;
  role: Exclude<GalleryUserProfile["role"], "owner">;
  disabled: boolean;
  grants: Array<Pick<AccessGrant, "type" | "resourceId">>;
}) {
  const wire = { ...input, ...grantPayload(input.role, input.grants) };
  const raw = responseRecord(
    await callV2AdminMutation<typeof wire, unknown>("v2UpdateManagedUser", wire),
    "The user service",
  );
  return { user: parseAdminUser(raw.user) };
}

export function deleteAdminUser(uid: string) {
  return callV2AdminMutation<
    { uid: string },
    { uid: string; jobId: string; recoverableDays: number }
  >("v2DeleteManagedUser", { uid });
}

export async function restoreAdminUser(uid: string) {
  const raw = responseRecord(
    await callV2AdminMutation<{ uid: string }, unknown>("v2RestoreManagedUser", {
      uid,
    }),
    "The user service",
  );
  return {
    restored: booleanValue(raw.restored),
    user: parseAdminUser(raw.user),
  };
}

export async function resendAdminInvitation(uid: string) {
  const raw = responseRecord(
    await callV2AdminMutation<{ uid: string }, unknown>(
      "v2ResendManagedUserInvitation",
      { uid },
    ),
    "The user service",
  );
  return {
    invitationSent: booleanValue(raw.invitationSent),
    invitationPending: true,
    delivery: textValue(raw.delivery, "manual"),
    ...(textValue(raw.setupLink) ? { setupLink: textValue(raw.setupLink) } : {}),
  } satisfies ManagedUserSetupResult;
}

export async function getAdminSiteContent() {
  const raw = responseRecord(
    await callV2AdminQuery<Record<string, never>, unknown>("v2GetSiteContent", {}),
    "The site content service",
  );
  return { content: parseSiteContent(raw.content) };
}

export async function updateAdminSiteContent(content: SiteContentV2) {
  const raw = responseRecord(
    await callV2AdminMutation<{ content: SiteContentV2 }, unknown>(
      "v2UpdateSiteContent",
      { content },
    ),
    "The site content service",
  );
  return { content: parseSiteContent(raw.content) };
}

export async function listHomepageMedia() {
  const raw = responseRecord(
    await callV2AdminQuery<Record<string, never>, unknown>(
      "v2ListHomepageMedia",
      {},
    ),
    "The homepage media service",
  );
  if (!Array.isArray(raw.highlights)) {
    throw new Error("The homepage media service returned an invalid response.");
  }
  const feature =
    raw.feature === null || raw.feature === undefined
      ? null
      : parseHomepageMedia(raw.feature, "feature");
  const mode: HighlightMode = raw.mode === "rotation" ? "rotation" : "masonry";
  return {
    feature,
    highlights: raw.highlights.map((item) =>
      parseHomepageMedia(item, "highlight"),
    ),
    mode,
  };
}

export async function updateHomepageMedia(
  mediaId: string,
  type: HomepageMediaType,
  patch: HomepageMediaPatch,
) {
  const input = { mediaId, type, ...patch };
  const raw = responseRecord(
    await callV2AdminMutation<typeof input, unknown>(
      "v2UpdateHomepageMedia",
      input,
    ),
    "The homepage media service",
  );
  return { media: parseHomepageMedia(raw.media, type) };
}

export function deleteHomepageMedia(mediaId: string, type: HomepageMediaType) {
  return callV2AdminMutation<
    { mediaId: string; type: HomepageMediaType },
    { mediaId: string; jobId?: string; deleted: boolean; recoverableDays?: number }
  >("v2DeleteHomepageMedia", { mediaId, type });
}

export async function restoreHomepageMedia(
  mediaId: string,
  type: HomepageMediaType,
) {
  const raw = responseRecord(
    await callV2AdminMutation<
      { mediaId: string; type: HomepageMediaType },
      unknown
    >("v2RestoreHomepageMedia", { mediaId, type }),
    "The homepage media service",
  );
  return {
    restored: booleanValue(raw.restored),
    media: parseHomepageMedia(raw.media, type),
  };
}

export async function listAuditEvents(cursor?: string) {
  const raw = responseRecord(
    await callV2AdminQuery<{ cursor?: string }, unknown>("v2ListAuditEvents", {
      ...(cursor ? { cursor } : {}),
    }),
    "The audit service",
  );
  if (!Array.isArray(raw.events)) {
    throw new Error("The audit service returned an invalid response.");
  }
  return {
    events: raw.events.map(parseAuditEvent),
    nextCursor: optionalCursor(raw.nextCursor),
  };
}

export async function listAdminJobs() {
  const raw = responseRecord(
    await callV2AdminQuery<Record<string, never>, unknown>("v2ListJobs", {}),
    "The jobs service",
  );
  if (!Array.isArray(raw.jobs)) {
    throw new Error("The jobs service returned an invalid response.");
  }
  return { jobs: raw.jobs.map(parseJob) };
}

export function retryAdminDeletionJob(jobId: string) {
  return callV2AdminMutation<
    { jobId: string },
    { jobId: string; status: string; purgedResources?: number }
  >("v2RetryDeletionJob", { jobId });
}

export async function listDiagnostics(): Promise<AdminDiagnostics> {
  const raw = responseRecord(
    await callV2AdminQuery<Record<string, never>, unknown>(
      "v2ListDiagnostics",
      {},
    ),
    "The diagnostics service",
  );
  if (!Array.isArray(raw.diagnostics)) {
    throw new Error("The diagnostics service returned an invalid response.");
  }
  return {
    diagnostics: raw.diagnostics.map((value) => {
      const item = responseRecord(value, "The diagnostics service");
      const severity =
        item.severity === "critical" || item.severity === "warning"
          ? item.severity
          : "info";
      return {
        id: requiredText(item.id, "The diagnostics service"),
        severity,
        kind: textValue(item.kind),
        summary: textValue(item.summary, "A data-integrity issue was detected."),
        count: nonNegativeInteger(item.count),
      };
    }),
    checkedAlbums: nonNegativeInteger(raw.checkedAlbums),
    truncated: booleanValue(raw.truncated),
    generatedAt: timestampValue(raw.generatedAt),
  };
}

export async function beginAdminUpload(input: BeginAdminUploadInput) {
  const raw = responseRecord(
    await callV2AdminMutation<BeginAdminUploadInput, unknown>(
      "v2BeginUpload",
      input,
    ),
    "The upload service",
  );
  const assetClass =
    raw.assetClass === "photo" ||
    raw.assetClass === "cover" ||
    raw.assetClass === "feature" ||
    raw.assetClass === "highlight"
      ? raw.assetClass
      : undefined;
  const requiredHeaders = isRecord(raw.requiredHeaders)
    ? Object.fromEntries(
        Object.entries(raw.requiredHeaders).filter(
          (entry): entry is [string, string] => typeof entry[1] === "string",
        ),
      )
    : {};
  return {
    mediaId: textValue(raw.mediaId),
    uploadUrl: requiredText(raw.uploadUrl || raw.resumableUrl, "The upload service"),
    finalizeToken: requiredText(raw.finalizeToken, "The upload service"),
    expiresAt: timestampValue(raw.expiresAt) || 0,
    requiredHeaders,
    ...(assetClass ? { assetClass } : {}),
  } satisfies UploadSession;
}

export async function finalizeAdminUpload(input: FinalizeAdminUploadInput) {
  const raw = responseRecord(
    await callV2AdminMutation<FinalizeAdminUploadInput, unknown>(
      "v2FinalizeUpload",
      input,
    ),
    "The upload service",
  );
  const media = parseAdminMedia(raw.media);
  const assetClass =
    raw.assetClass === "photo" ||
    raw.assetClass === "cover" ||
    raw.assetClass === "feature" ||
    raw.assetClass === "highlight"
      ? raw.assetClass
      : undefined;
  return {
    media,
    status: textValue(raw.status, "unknown"),
    processingState: normalizeUploadProcessingState(
      raw.processingState,
      media.status,
    ),
    ...(textValue(raw.mediaId) ? { mediaId: textValue(raw.mediaId) } : {}),
    ...(textValue(raw.mediaObjectId)
      ? { mediaObjectId: textValue(raw.mediaObjectId) }
      : {}),
    ...(assetClass ? { assetClass } : {}),
  } satisfies FinalizeAdminUploadResult;
}

export async function retryPhotoProcessing(albumId: string, photoId: string) {
  const raw = responseRecord(
    await callV2AdminMutation<
      { albumId: string; photoId: string },
      unknown
    >("v2RetryPhotoProcessing", { albumId, photoId }),
    "The photo processing service",
  );
  return {
    albumId: textValue(raw.albumId, albumId),
    photoId: textValue(raw.photoId, photoId),
    processingState: normalizeUploadProcessingState(raw.processingState),
  };
}

export async function listAdminPhotos(
  albumId: string,
  includeDeleted = true,
) {
  const photos = await collectCursorPages(
    "The photo service",
    (cursor) =>
      callV2AdminQuery<
        { albumId: string; includeDeleted: boolean; cursor?: string },
        unknown
      >("v2ListAdminPhotos", {
        albumId,
        includeDeleted,
        ...(cursor ? { cursor } : {}),
      }),
    "photos",
    parseAdminPhoto,
  );
  return {
    albumId,
    photos: [...new Map(photos.map((photo) => [photo.id, photo])).values()],
  };
}

export async function updateAdminPhoto(
  albumId: string,
  photoId: string,
  patch: {
    alt?: string;
    caption?: string;
    credit?: string;
    order?: number;
    displayRole?: PhotoDisplayRole;
    focalPoint?: { x: number; y: number } | null;
    downloadEnabled?: boolean;
  },
) {
  const input = { albumId, photoId, ...patch };
  const raw = responseRecord(
    await callV2AdminMutation<typeof input, unknown>("v2UpdatePhoto", input),
    "The photo service",
  );
  return { photo: parseAdminPhoto(raw.photo) };
}

export function setAdminAlbumCoverFromPhoto(
  albumId: string,
  photoId: string,
) {
  return callV2AdminMutation<
    { albumId: string; photoId: string },
    { coverMediaId?: string }
  >("v2SetAlbumCoverFromPhoto", { albumId, photoId });
}

export function clearAdminAlbumCover(albumId: string) {
  return callV2AdminMutation<
    { albumId: string },
    { albumId: string; cleared: boolean }
  >("v2ClearAlbumCover", { albumId });
}

export function deleteAdminPhoto(albumId: string, photoId: string) {
  return callV2AdminMutation<
    { albumId: string; photoId: string },
    {
      albumId: string;
      photoId: string;
      deleted: boolean;
      status: string;
      jobId?: string;
      recoverableUntil?: number;
    }
  >("v2DeletePhoto", { albumId, photoId });
}

export async function restoreAdminPhoto(albumId: string, photoId: string) {
  const raw = responseRecord(
    await callV2AdminMutation<
      { albumId: string; photoId: string },
      unknown
    >("v2RestorePhoto", { albumId, photoId }),
    "The photo service",
  );
  return {
    albumId: textValue(raw.albumId, albumId),
    photoId: textValue(raw.photoId, photoId),
    restored: booleanValue(raw.restored),
  };
}
