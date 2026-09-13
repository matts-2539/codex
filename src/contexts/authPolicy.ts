import type { GalleryUser } from "../types";

export function isActiveGalleryProfile(profile: GalleryUser | null) {
  return Boolean(
    profile &&
      profile.active !== false &&
      profile.disabled !== true &&
      !profile.deletedAt,
  );
}

export function hasAdminAccess(profile: GalleryUser | null) {
  return (
    isActiveGalleryProfile(profile) &&
    (profile?.role === "owner" || profile?.role === "admin")
  );
}

export function hasOwnerAccess(profile: GalleryUser | null) {
  return isActiveGalleryProfile(profile) && profile?.role === "owner";
}
