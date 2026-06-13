import { Search, SlidersHorizontal } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { listenAlbums, listenVisibleCategories } from "../services/galleryService";
import type { Album, Category } from "../types";
import { AlbumCard } from "./AlbumCard";
import { EmptyState } from "./EmptyState";
import { LoadingState } from "./LoadingState";

export function GallerySection({
  kicker,
  title,
  searchPlaceholder,
  allCategoriesLabel,
  emptyTitle,
  emptyBody,
}: {
  kicker: string;
  title: string;
  searchPlaceholder: string;
  allCategoriesLabel: string;
  emptyTitle: string;
  emptyBody: string;
}) {
  const [albums, setAlbums] = useState<Album[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [monthYear, setMonthYear] = useState("");
  const [categoryId, setCategoryId] = useState("");

  useEffect(() => {
    const stopAlbums = listenAlbums(
      (items) => {
        setAlbums(items);
        setLoading(false);
      },
      () => {
        setError("Albums could not be loaded.");
        setLoading(false);
      },
    );
    const stopCategories = listenVisibleCategories(setCategories, () => setError("Categories could not be loaded."));
    return () => {
      stopAlbums();
      stopCategories();
    };
  }, []);

  const filtered = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();
    return albums.filter((album) => {
      const matchesSearch = !normalizedSearch || album.title.toLowerCase().includes(normalizedSearch);
      const matchesCategory = !categoryId || album.categoryId === categoryId;
      const matchesDate =
        !monthYear ||
        `${album.year}-${String(album.month).padStart(2, "0")}` === monthYear;
      return matchesSearch && matchesCategory && matchesDate;
    });
  }, [albums, categoryId, monthYear, search]);

  return (
    <section className="gallery-section" id="gallery">
      <div className="section-heading">
        <p className="section-kicker">{kicker}</p>
        <h2>{title}</h2>
      </div>
      <div className="filter-bar" aria-label="Album filters">
        <label className="field search-field">
          <Search size={17} />
          <input
            type="search"
            placeholder={searchPlaceholder}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <label className="field">
          <SlidersHorizontal size={17} />
          <select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
            <option value="">{allCategoriesLabel}</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <input type="month" value={monthYear} onChange={(event) => setMonthYear(event.target.value)} />
        </label>
      </div>
      {error ? <p className="error-text">{error}</p> : null}
      {loading ? <LoadingState label="Loading albums" /> : null}
      {!loading && filtered.length === 0 ? (
        <EmptyState title={emptyTitle} body={emptyBody} />
      ) : null}
      <div className="album-grid">
        {filtered.map((album) => (
          <AlbumCard key={album.id} album={album} />
        ))}
      </div>
    </section>
  );
}
