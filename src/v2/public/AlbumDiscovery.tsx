import {
  ArrowRight,
  CalendarDays,
  ImageOff,
  LockKeyhole,
  Search,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type { AlbumSummary, PublicCategory, PublicSiteContent } from "./types";
import { canonicalAlbumPath, formatAlbumDate } from "./utils";

interface AlbumDiscoveryProps {
  albums: AlbumSummary[];
  categories: PublicCategory[];
  content: PublicSiteContent;
  loading?: boolean;
  albumsError?: string;
  categoriesError?: string;
  onRetryAlbums?: () => void;
  onRetryCategories?: () => void;
}

function AlbumCover({
  album,
}: {
  album: AlbumSummary;
}) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const visibleCover = album.showCoverPublicly && Boolean(album.coverUrl);

  if (!visibleCover || failed) {
    return (
      <div className="pv2-album-card__placeholder">
        <ImageOff aria-hidden="true" />
        <span>{failed ? "Cover unavailable" : "Private collection"}</span>
      </div>
    );
  }

  return (
    <div className={`pv2-album-card__cover ${loaded ? "is-loaded" : ""}`}>
      <img
        src={album.coverUrl}
        alt=""
        loading="lazy"
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
      />
      {!loaded ? <span className="pv2-media__loading" aria-hidden="true" /> : null}
    </div>
  );
}

export function AlbumDiscovery({
  albums,
  categories,
  content,
  loading = false,
  albumsError = "",
  categoriesError = "",
  onRetryAlbums,
  onRetryCategories,
}: AlbumDiscoveryProps) {
  const [query, setQuery] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [month, setMonth] = useState("");

  const orderedCategories = useMemo(
    () =>
      [...categories].sort(
        (left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name),
      ),
    [categories],
  );
  const filtered = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    return albums.filter((album) => {
      const queryMatches =
        !normalizedQuery ||
        album.title.toLocaleLowerCase().includes(normalizedQuery) ||
        album.description.toLocaleLowerCase().includes(normalizedQuery);
      const categoryMatches = !categoryId || album.categoryId === categoryId;
      const dateMatches =
        !month || `${album.year}-${String(album.month).padStart(2, "0")}` === month;
      return queryMatches && categoryMatches && dateMatches;
    });
  }, [albums, categoryId, month, query]);
  const hasFilters = Boolean(query || categoryId || month);

  function clearFilters() {
    setQuery("");
    setCategoryId("");
    setMonth("");
  }

  return (
    <section className="pv2-section pv2-albums" id="albums" aria-labelledby="pv2-albums-title">
      <div className="pv2-section__heading">
        <div>
          <p className="pv2-eyebrow">{content.galleryKicker}</p>
          <h2 id="pv2-albums-title">{content.galleryTitle}</h2>
        </div>
        <p>{content.galleryIntro}</p>
      </div>

      <form className="pv2-album-filters" role="search" onSubmit={(event) => event.preventDefault()}>
        <label className="pv2-field pv2-field--search">
          <span>{content.albumSearchLabel}</span>
          <span className="pv2-input-shell">
            <Search aria-hidden="true" />
            <input
              type="search"
              value={query}
              placeholder={content.albumSearchPlaceholder}
              onChange={(event) => setQuery(event.target.value)}
            />
          </span>
        </label>
        <label className="pv2-field">
          <span>{content.categoryFilterLabel}</span>
          <select
            value={categoryId}
            disabled={Boolean(categoriesError)}
            onChange={(event) => setCategoryId(event.target.value)}
          >
            <option value="">{content.allCategoriesLabel}</option>
            {orderedCategories.map((category) => (
              <option value={category.id} key={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </label>
        <label className="pv2-field">
          <span>{content.dateFilterLabel}</span>
          <span className="pv2-input-shell">
            <CalendarDays aria-hidden="true" />
            <input type="month" value={month} onChange={(event) => setMonth(event.target.value)} />
          </span>
        </label>
        {hasFilters ? (
          <button className="pv2-clear-filters" type="button" onClick={clearFilters}>
            <X aria-hidden="true" />
            Clear filters
          </button>
        ) : null}
      </form>

      {categoriesError ? (
        <div className="pv2-inline-notice" role="status">
          <p>Category filters are temporarily unavailable. All albums remain visible.</p>
          {onRetryCategories ? (
            <button type="button" onClick={onRetryCategories}>
              Retry categories
            </button>
          ) : null}
        </div>
      ) : null}

      <p className="pv2-results-summary" aria-live="polite">
        {loading ? "Loading albums" : `${filtered.length} ${filtered.length === 1 ? "album" : "albums"}`}
      </p>

      {loading ? (
        <div className="pv2-album-grid" aria-hidden="true">
          {[0, 1, 2].map((value) => (
            <div className="pv2-album-card pv2-album-card--skeleton" key={value} />
          ))}
        </div>
      ) : albumsError ? (
        <div className="pv2-state pv2-state--error" role="alert">
          <ImageOff aria-hidden="true" />
          <h3>Albums could not be loaded</h3>
          <p>{albumsError}</p>
          {onRetryAlbums ? (
            <button className="pv2-button pv2-button--outline" type="button" onClick={onRetryAlbums}>
              Try again
            </button>
          ) : null}
        </div>
      ) : filtered.length === 0 ? (
        <div className="pv2-state">
          <Search aria-hidden="true" />
          <h3>{content.noAlbumsTitle}</h3>
          <p>{content.noAlbumsBody}</p>
          {hasFilters ? (
            <button className="pv2-button pv2-button--outline" type="button" onClick={clearFilters}>
              Clear filters
            </button>
          ) : null}
        </div>
      ) : (
        <div className="pv2-album-grid">
          {filtered.map((album) => (
            <article className="pv2-album-card" key={album.id}>
              <Link to={canonicalAlbumPath(album)} aria-label={`Open ${album.title}`}>
                <AlbumCover album={album} />
                <div className="pv2-album-card__body">
                  <div className="pv2-album-card__meta">
                    <span>{album.categoryName || "Uncategorized"}</span>
                    <span>{formatAlbumDate(album.month, album.year)}</span>
                  </div>
                  <h3>{album.title}</h3>
                  {album.description ? <p>{album.description}</p> : null}
                  <div className="pv2-album-card__footer">
                    <span>
                      {album.visibility === "locked" ? <LockKeyhole aria-hidden="true" /> : null}
                      {album.visibility === "locked" ? "Protected" : "Public"} · {album.photoCount}{" "}
                      {album.photoCount === 1 ? "photo" : "photos"}
                    </span>
                    <span>
                      View album
                      <ArrowRight aria-hidden="true" />
                    </span>
                  </div>
                </div>
              </Link>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
