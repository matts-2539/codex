export const COLLECTIONS = {
  users: "users",
  grants: "grants",
  categories: "categories",
  albums: "albums",
  photos: "photos",
  passcodes: "passcodes",
  mediaObjects: "mediaObjects",
  homepageHighlights: "homepageCycleImages",
  homepageFeature: "homepageFeatureImages",
  siteContent: "siteContent",
  auditEvents: "auditEvents",
  downloadJobs: "downloadJobs",
  deletionJobs: "deletionJobs",
  security: "_security",
} as const;

export const DOCUMENTS = {
  homeContent: "home",
  primaryFeature: "primary",
} as const;

export function canonicalAlbumPath(albumId: string, slug: string) {
  const safeId = encodeURIComponent(albumId);
  const safeSlug = slug
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return safeSlug ? `/album/${safeId}/${encodeURIComponent(safeSlug)}` : `/album/${safeId}`;
}
