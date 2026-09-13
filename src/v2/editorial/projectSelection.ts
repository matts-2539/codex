import type { AlbumSummary } from "../public/types";

export function selectFeaturedProjects(albums: AlbumSummary[]) {
  const eligible = albums.filter(
    (album) =>
      album.visibility === "public" &&
      album.showCoverPublicly &&
      album.projectFeatured === true &&
      Boolean(album.coverUrl),
  );
  return [...eligible]
    .sort(
      (left, right) =>
        (left.projectOrder ?? 0) - (right.projectOrder ?? 0) ||
        right.year - left.year ||
        right.month - left.month ||
        left.title.localeCompare(right.title),
    )
    .slice(0, 6);
}
