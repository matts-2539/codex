import type { Timestamp } from "firebase/firestore";

export type UserRole = "owner" | "admin" | "trusted" | "limited";
export type AlbumVisibility = "public" | "locked";

export interface GalleryUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  active?: boolean;
  disabled?: boolean;
  allAccess: boolean;
  allowedAlbumIds: string[];
  allowedCategoryIds: string[];
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  lastLoginAt?: Timestamp;
  deletedAt?: Timestamp;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  visibleInDropdown: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Album {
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
  coverImagePath: string;
  showCoverPublicly: boolean;
  photoCount: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Photo {
  id: string;
  storagePath: string;
  previewPath: string;
  filename: string;
  originalFilename: string;
  contentType: string;
  size: number;
  width: number;
  height: number;
  downloadEnabled: boolean;
  createdAt?: Timestamp;
}

export interface HomepageCycleImage {
  id: string;
  storagePath: string;
  filename: string;
  order: number;
  active: boolean;
  createdAt?: Timestamp;
}

export interface HomepageFeatureImage {
  id: string;
  storagePath: string;
  filename: string;
  active: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface HomeContent {
  siteName: string;
  introNavLabel: string;
  galleryNavLabel: string;
  loginLabel: string;
  heroKicker: string;
  heroTitle: string;
  heroTitleSizeDesktop: string;
  heroTitleSizeMobile: string;
  heroIntro: string;
  heroButtonLabel: string;
  heroImageAlt: string;
  highlightsButtonLabel: string;
  highlightsKicker: string;
  highlightsTitle: string;
  highlightsIntro: string;
  galleryKicker: string;
  galleryTitle: string;
  albumSearchPlaceholder: string;
  allCategoriesLabel: string;
  noAlbumsTitle: string;
  noAlbumsBody: string;
  aboutKicker: string;
  aboutTitle: string;
  aboutTitleSizeDesktop: string;
  aboutTitleSizeMobile: string;
  aboutBody: string;
  instagramLabel: string;
  emailLabel: string;
  bookingLabel: string;
  footerNote: string;
}

export interface PasscodeSummary {
  id: string;
  label: string;
  active: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface PasscodeAccessPhoto {
  id: string;
  filename: string;
  originalFilename: string;
  contentType: string;
  size: number;
  width: number;
  height: number;
  downloadEnabled: boolean;
  previewUrl: string;
  fullUrl?: string;
  downloadUrl?: string;
}

export interface PasscodeAccessResponse {
  album: Album;
  photos: PasscodeAccessPhoto[];
  expiresAt: number;
}

export interface ZipResponse {
  url: string;
  expiresAt: number;
  filename: string;
  cached?: boolean;
}
