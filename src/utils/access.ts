import type { Album, GalleryUser } from "../types";

export function canUserAccessAlbum(user: GalleryUser | null, album: Album | null) {
  if (!user || !album) return false;
  if (user.role === "owner" || user.role === "admin") return true;
  const allowedAlbumIds = user.allowedAlbumIds || [];
  const allowedCategoryIds = user.allowedCategoryIds || [];
  if (user.role === "trusted") {
    return (
      user.allAccess ||
      allowedAlbumIds.includes(album.id) ||
      allowedCategoryIds.includes(album.categoryId)
    );
  }
  return allowedAlbumIds.includes(album.id);
}
