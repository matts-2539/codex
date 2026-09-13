export type UserRole = "owner" | "admin" | "trusted" | "limited";
export type AlbumVisibility = "public" | "locked";
export type AccessSource = "public" | "passcode" | "account" | "admin";
export type HighlightMode = "masonry" | "rotation";
export type AlbumPresentationMode = "delivery" | "editorial";
export type AlbumCanvasTone = "noir" | "charcoal" | "paper";
export type ProjectLayoutRole = "auto" | "lead" | "portrait" | "pair" | "wide";
export type PhotoDisplayRole = "auto" | "full" | "wide" | "inset" | "pair";
export type JobStatus = "queued" | "running" | "completed" | "failed" | "expired";

export interface AccessCapabilities {
  viewMetadata: boolean;
  viewPreview: boolean;
  viewOriginal: boolean;
  downloadOriginal: boolean;
  manage: boolean;
}

export interface AlbumSummary {
  id: string;
  title: string;
  slug: string;
  description: string;
  categoryId: string;
  categoryName: string;
  month: number;
  year: number;
  visibility: AlbumVisibility;
  downloadsEnabled: boolean;
  showCoverPublicly: boolean;
  photoCount: number;
  coverUrl?: string;
  coverExpiresAt?: number;
  coverWidth?: number;
  coverHeight?: number;
  /** Additive editorial fields. Missing values always resolve to delivery-safe defaults. */
  presentationMode?: AlbumPresentationMode;
  canvasTone?: AlbumCanvasTone;
  projectFeatured?: boolean;
  projectOrder?: number;
  projectLayoutRole?: ProjectLayoutRole;
  projectStatement?: string;
  location?: string;
}

export interface MediaVariant {
  url: string;
  width: number;
  height: number;
  format: "jpeg" | "webp" | "avif";
  expiresAt: number;
}

export interface MediaProjection {
  id: string;
  displayName: string;
  alt: string;
  width: number;
  height: number;
  size: number;
  blurDataUrl?: string;
  focalPoint?: { x: number; y: number };
  previewVariants: MediaVariant[];
  originalUrl?: string;
  originalExpiresAt?: number;
  downloadUrl?: string;
  downloadExpiresAt?: number;
  capabilities: AccessCapabilities;
  order?: number;
  displayRole?: PhotoDisplayRole;
  caption?: string;
  credit?: string;
}

export interface CursorPage<T> {
  items: T[];
  nextCursor?: string;
  hasMore: boolean;
}

export interface AlbumAccess {
  album: AlbumSummary;
  source: AccessSource;
  capabilities: AccessCapabilities;
  grantToken?: string;
  grantExpiresAt?: number;
  media: CursorPage<MediaProjection>;
}

export interface DownloadManifestEntry {
  photoId: string;
  filename?: string;
  included: boolean;
  reason?: "disabled" | "missing" | "not-found" | "unauthorized";
}

export interface DownloadJob {
  id: string;
  status: JobStatus;
  progress: number;
  filename?: string;
  url?: string;
  expiresAt?: number;
  retryable: boolean;
  manifest: DownloadManifestEntry[];
  error?: string;
}

export interface GalleryUserProfile {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  disabled: boolean;
  createdAt?: number;
  updatedAt?: number;
}

export interface AccessGrant {
  id: string;
  type: "album" | "category" | "global";
  resourceId?: string;
  active: boolean;
  expiresAt?: number;
  createdAt?: number;
  updatedAt?: number;
}

export interface SiteContentV2 {
  schemaVersion: 2;
  siteName: string;
  introNavLabel: string;
  highlightsNavLabel: string;
  galleryNavLabel: string;
  aboutNavLabel: string;
  loginLabel: string;
  heroKicker: string;
  heroTitle: string;
  heroTitleSizeDesktop: string;
  heroTitleSizeMobile: string;
  heroIntro: string;
  heroButtonLabel: string;
  heroImageAlt: string;
  highlightsMode: HighlightMode;
  highlightsButtonLabel: string;
  highlightsKicker: string;
  highlightsTitle: string;
  highlightsIntro: string;
  galleryKicker: string;
  galleryTitle: string;
  galleryIntro: string;
  albumSearchLabel: string;
  albumSearchPlaceholder: string;
  categoryFilterLabel: string;
  monthFilterLabel: string;
  allCategoriesLabel: string;
  noAlbumsTitle: string;
  noAlbumsBody: string;
  aboutKicker: string;
  aboutTitle: string;
  aboutTitleSizeDesktop: string;
  aboutTitleSizeMobile: string;
  aboutBody: string;
  instagramLabel: string;
  instagramUrl: string;
  emailLabel: string;
  emailUrl: string;
  bookingLabel: string;
  bookingUrl: string;
  footerNote: string;
  seoTitle: string;
  seoDescription: string;
  seoImageUrl: string;
}

export interface AuditEvent {
  id: string;
  actorUid: string;
  action: string;
  targetType: string;
  targetId: string;
  outcome: "success" | "failure";
  createdAt: number;
  summary?: string;
}

export const DEFAULT_CAPABILITIES: AccessCapabilities = {
  viewMetadata: false,
  viewPreview: false,
  viewOriginal: false,
  downloadOriginal: false,
  manage: false,
};

export const MAX_MEDIA_PAGE_SIZE = 60;
