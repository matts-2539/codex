export type AlbumVisibility = "public" | "locked";
export type AccessSource = "public" | "passcode" | "account" | "admin";
export type HighlightMode = "masonry" | "rotation";
export type AlbumPresentationMode = "delivery" | "editorial";
export type AlbumCanvasTone = "noir" | "charcoal" | "paper";
export type ProjectLayoutRole = "auto" | "lead" | "portrait" | "pair" | "wide";
export type PhotoDisplayRole = "auto" | "full" | "wide" | "inset" | "pair";

/**
 * This intentionally mirrors the v2 core capability contract. Public
 * components render capabilities; they never infer authorization from roles,
 * album visibility, or the presence of a URL.
 */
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

/**
 * No Storage paths or original filenames are part of the public projection.
 * `originalUrl` is consumed only when `capabilities.viewOriginal` is true.
 */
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

export interface PublicCategory {
  id: string;
  name: string;
  slug: string;
  sortOrder: number;
}

export interface ContactLink {
  id: "instagram" | "email" | "booking" | string;
  label: string;
  href: string;
}

export interface PublicSiteContent {
  siteName: string;
  navHomeLabel: string;
  navHighlightsLabel: string;
  navAlbumsLabel: string;
  navAboutLabel: string;
  loginLabel: string;
  heroKicker: string;
  heroTitle: string;
  heroTitleSizeDesktop: string;
  heroTitleSizeMobile: string;
  heroIntro: string;
  heroPrimaryLabel: string;
  heroSecondaryLabel: string;
  heroImageAlt: string;
  highlightsMode: HighlightMode;
  highlightsKicker: string;
  highlightsTitle: string;
  highlightsIntro: string;
  galleryKicker: string;
  galleryTitle: string;
  galleryIntro: string;
  albumSearchLabel: string;
  albumSearchPlaceholder: string;
  categoryFilterLabel: string;
  dateFilterLabel: string;
  allCategoriesLabel: string;
  noAlbumsTitle: string;
  noAlbumsBody: string;
  aboutKicker: string;
  aboutTitle: string;
  aboutTitleSizeDesktop: string;
  aboutTitleSizeMobile: string;
  aboutBody: string;
  contactLinks: ContactLink[];
  footerNote: string;
  seoTitle: string;
  seoDescription: string;
  seoImageUrl?: string;
}

export interface HomepageMedia {
  feature?: MediaProjection;
  highlights: MediaProjection[];
}

export interface PublicViewerIdentity {
  signedIn: boolean;
  displayName?: string;
}

export interface MediaPageRequest {
  cursor?: string;
  grantToken?: string;
  signal?: AbortSignal;
}

export interface MediaRenewRequest {
  grantToken?: string;
  signal?: AbortSignal;
}

export type PublicDownloadOmissionReason =
  | "disabled"
  | "missing"
  | "not-found"
  | "unauthorized";

export interface PublicDownloadManifestEntry {
  photoId: string;
  filename?: string;
  included: boolean;
  reason?: PublicDownloadOmissionReason;
}

export type PublicDownloadResult =
  | {
      kind: "ready";
      url: string;
      filename: string;
      expiresAt: number;
      manifest?: PublicDownloadManifestEntry[];
    }
  | {
      kind: "queued";
      jobId: string;
      accessToken?: string;
      message: string;
      manifest?: PublicDownloadManifestEntry[];
    };

export interface PublicDownloadProgress {
  jobId: string;
  status: "queued" | "running" | "completed" | "failed" | "expired";
  progress: number;
}

export interface PublicDownloadRequestOptions {
  signal?: AbortSignal;
  waitForCompletion?: boolean;
  onProgress?: (progress: PublicDownloadProgress) => void;
}

/**
 * Integration boundary for the public application. Implementations may call
 * Functions or repositories, but this package never imports Firebase.
 */
export interface PublicGalleryApi {
  getHomepageMedia(signal?: AbortSignal): Promise<HomepageMedia>;
  renewHomepageMedia?(mediaId: string, signal?: AbortSignal): Promise<MediaProjection>;
  listAlbums(signal?: AbortSignal): Promise<AlbumSummary[]>;
  listCategories(signal?: AbortSignal): Promise<PublicCategory[]>;
  getAlbumSummary(albumId: string, signal?: AbortSignal): Promise<AlbumSummary | null>;
  getPublicAlbumAccess(albumId: string, signal?: AbortSignal): Promise<AlbumAccess>;
  getAccountAlbumAccess?(albumId: string, signal?: AbortSignal): Promise<AlbumAccess>;
  validateAlbumPasscode(albumId: string, passcode: string, signal?: AbortSignal): Promise<AlbumAccess>;
  listAlbumMedia(albumId: string, request: MediaPageRequest): Promise<CursorPage<MediaProjection>>;
  renewAlbumMedia?(
    albumId: string,
    mediaIds: string[],
    request: MediaRenewRequest,
  ): Promise<MediaProjection[]>;
  requestPhotoDownload(
    albumId: string,
    mediaId: string,
    grantToken?: string,
  ): Promise<PublicDownloadResult>;
  requestAlbumDownload(
    albumId: string,
    mediaIds: string[] | undefined,
    grantToken?: string,
    options?: PublicDownloadRequestOptions,
  ): Promise<PublicDownloadResult>;
}

export interface PublicV2RouterProps {
  api: PublicGalleryApi;
  content?: Partial<PublicSiteContent>;
  identity?: PublicViewerIdentity;
  loginPath?: string;
  className?: string;
}

export const DEFAULT_PUBLIC_CONTENT: PublicSiteContent = {
  siteName: "Stock Photography",
  navHomeLabel: "Home",
  navHighlightsLabel: "Highlights",
  navAlbumsLabel: "Albums",
  navAboutLabel: "About",
  loginLabel: "Sign in",
  heroKicker: "Southern California · Available worldwide",
  heroTitle: "Stories held in light",
  heroTitleSizeDesktop: "8",
  heroTitleSizeMobile: "5",
  heroIntro:
    "A living archive of people, places, and the quiet moments that make them unforgettable.",
  heroPrimaryLabel: "Explore albums",
  heroSecondaryLabel: "View highlights",
  heroImageAlt: "Signature photograph",
  highlightsMode: "masonry",
  highlightsKicker: "Selected work",
  highlightsTitle: "Highlights",
  highlightsIntro: "A considered edit of recent photographs and enduring favorites.",
  galleryKicker: "The archive",
  galleryTitle: "Albums",
  galleryIntro: "Search the archive or narrow the collection by category and date.",
  albumSearchLabel: "Search albums",
  albumSearchPlaceholder: "Search by album title",
  categoryFilterLabel: "Filter by category",
  dateFilterLabel: "Filter by month",
  allCategoriesLabel: "All categories",
  noAlbumsTitle: "No albums found",
  noAlbumsBody: "Try changing or clearing the current filters.",
  aboutKicker: "About",
  aboutTitle: "Photographs with a sense of place",
  aboutTitleSizeDesktop: "4.4",
  aboutTitleSizeMobile: "3",
  aboutBody:
    "Documentary-minded photography made with patience, curiosity, and attention to the life beyond the frame.",
  contactLinks: [],
  footerNote: "Photography shaped by people, place, and available light.",
  seoTitle: "Stock Photography",
  seoDescription: "A cinematic photography portfolio and private gallery archive.",
};
