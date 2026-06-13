import { FolderLock, FolderOpen, Images, Tags, Users } from "lucide-react";
import { useEffect, useState } from "react";
import {
  listenAlbums,
  listenAllCategories,
  listenAllHomepageCycleImages,
  listenUsers,
} from "../services/galleryService";
import type { Album, Category, GalleryUser, HomepageCycleImage } from "../types";

export function DashboardOverview() {
  const [albums, setAlbums] = useState<Album[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [users, setUsers] = useState<GalleryUser[]>([]);
  const [homeImages, setHomeImages] = useState<HomepageCycleImage[]>([]);

  useEffect(() => {
    const stops = [
      listenAlbums(setAlbums),
      listenAllCategories(setCategories),
      listenUsers(setUsers),
      listenAllHomepageCycleImages(setHomeImages),
    ];
    return () => stops.forEach((stop) => stop());
  }, []);

  const publicAlbums = albums.filter((album) => album.visibility === "public").length;
  const lockedAlbums = albums.filter((album) => album.visibility === "locked").length;

  return (
    <div className="admin-panel">
      <div className="admin-header-row">
        <div>
          <p className="section-kicker">Owner Console</p>
          <h1>Gallery Overview</h1>
        </div>
      </div>
      <div className="stat-grid">
        <article className="stat-card">
          <FolderOpen size={22} />
          <strong>{publicAlbums}</strong>
          <span>Public albums</span>
        </article>
        <article className="stat-card">
          <FolderLock size={22} />
          <strong>{lockedAlbums}</strong>
          <span>Locked albums</span>
        </article>
        <article className="stat-card">
          <Tags size={22} />
          <strong>{categories.length}</strong>
          <span>Categories</span>
        </article>
        <article className="stat-card">
          <Images size={22} />
          <strong>{homeImages.filter((item) => item.active).length}</strong>
          <span>Home cycle</span>
        </article>
        <article className="stat-card">
          <Users size={22} />
          <strong>{users.length}</strong>
          <span>Managed users</span>
        </article>
      </div>
    </div>
  );
}
