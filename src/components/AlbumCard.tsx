import { ArrowUpRight, Images, Lock, Unlock } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getPublicUrl } from "../services/storageService";
import type { Album } from "../types";
import { formatMonthYear } from "../utils/format";

export function AlbumCard({ album }: { album: Album }) {
  const [coverUrl, setCoverUrl] = useState("");

  useEffect(() => {
    let cancelled = false;
    if (!album.coverImagePath || !album.showCoverPublicly) {
      setCoverUrl("");
      return;
    }

    getPublicUrl(album.coverImagePath)
      .then((url) => {
        if (!cancelled) setCoverUrl(url);
      })
      .catch(() => {
        if (!cancelled) setCoverUrl("");
      });

    return () => {
      cancelled = true;
    };
  }, [album.coverImagePath, album.showCoverPublicly]);

  return (
    <Link className="album-card" to={`/album/${album.id}`} aria-label={`Open ${album.title}`}>
      <div className="album-cover">
        {coverUrl ? (
          <img src={coverUrl} alt={`${album.title} cover`} loading="lazy" decoding="async" />
        ) : (
          <div className="cover-placeholder" />
        )}
        <span className={`album-status ${album.visibility}`}>
          {album.visibility === "locked" ? <Lock size={14} /> : <Unlock size={14} />}
          {album.visibility === "locked" ? "Locked" : "Public"}
        </span>
      </div>
      <div className="album-card-body">
        <div>
          <p className="eyebrow">{album.categoryName || "Uncategorized"}</p>
          <h3>{album.title}</h3>
        </div>
        <div className="album-meta">
          <span>{formatMonthYear(album.month, album.year)}</span>
          <span>
            <Images size={14} />
            {album.photoCount || 0} photos
          </span>
        </div>
        <span className="album-card-cta">
          View Album
          <ArrowUpRight size={16} />
        </span>
      </div>
    </Link>
  );
}
