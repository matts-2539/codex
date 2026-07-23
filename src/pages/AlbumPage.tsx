import { ArrowLeft, ChevronRight, Download, Lock } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { EmptyState } from "../components/EmptyState";
import { LoadingState } from "../components/LoadingState";
import { PasscodeAccess } from "../components/PasscodeAccess";
import { PhotoGrid } from "../components/PhotoGrid";
import { useAuth } from "../contexts/AuthContext";
import { requestAlbumAccountAccess, requestAlbumZip, validateAlbumPasscode } from "../services/callables";
import { getAlbum, listenAlbumPhotos } from "../services/galleryService";
import { forceBrowserDownload } from "../services/storageService";
import type { Album, PasscodeAccessPhoto, Photo } from "../types";
import { canUserAccessAlbum } from "../utils/access";
import { formatMonthYear } from "../utils/format";

export function AlbumPage() {
  const { albumId = "" } = useParams();
  const [params] = useSearchParams();
  const { profile, loading: authLoading, isAdmin } = useAuth();
  const [album, setAlbum] = useState<Album | null>(null);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [passcodePhotos, setPasscodePhotos] = useState<PasscodeAccessPhoto[]>([]);
  const [passcodeUsed, setPasscodeUsed] = useState("");
  const [passcodeUnlocked, setPasscodeUnlocked] = useState(false);
  const [accountAccessReady, setAccountAccessReady] = useState(false);
  const [accountAccessBusy, setAccountAccessBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [accessBusy, setAccessBusy] = useState(false);
  const [zipBusy, setZipBusy] = useState(false);
  const [error, setError] = useState("");
  const [accessError, setAccessError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setPasscodePhotos([]);
    setPasscodeUsed("");
    setPasscodeUnlocked(false);
    setAccountAccessReady(false);
    setAccountAccessBusy(false);
    setAccessError("");
    getAlbum(albumId)
      .then((result) => {
        if (!cancelled) {
          setAlbum(result);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError("This album could not be loaded.");
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [albumId]);

  const hasAccountAccess = useMemo(
    () => isAdmin || canUserAccessAlbum(profile, album),
    [album, isAdmin, profile],
  );
  const canReadFirebasePhotos = album?.visibility === "public";

  useEffect(() => {
    if (!album || !canReadFirebasePhotos) return;
    return listenAlbumPhotos(
      album.id,
      setPhotos,
      () => setError("Photos could not be loaded."),
    );
  }, [album, canReadFirebasePhotos]);

  useEffect(() => {
    if (!album || album.visibility !== "locked" || !hasAccountAccess) return;

    let cancelled = false;
    setAccountAccessBusy(true);
    setAccountAccessReady(false);
    setError("");

    requestAlbumAccountAccess(album.id)
      .then((result) => {
        if (cancelled) return;
        setPasscodePhotos(result.photos);
        setAccountAccessReady(true);
      })
      .catch((nextError) => {
        console.warn(nextError);
        if (!cancelled) setError("Your account has access, but the private photos could not be loaded.");
      })
      .finally(() => {
        if (!cancelled) setAccountAccessBusy(false);
      });

    return () => {
      cancelled = true;
    };
  }, [album, hasAccountAccess]);

  const submitPasscode = useCallback(
    async (passcode: string) => {
      if (!album) return;
      setAccessBusy(true);
      setAccessError("");
      try {
        const result = await validateAlbumPasscode(album.id, passcode.trim());
        setPasscodePhotos(result.photos);
        setPasscodeUsed(passcode.trim());
        setPasscodeUnlocked(true);
        setAccountAccessReady(false);
      } catch (nextError) {
        console.warn(nextError);
        setAccessError("That passcode did not unlock this album.");
      } finally {
        setAccessBusy(false);
      }
    },
    [album],
  );

  useEffect(() => {
    const code = params.get("code");
    if (!album || album.visibility !== "locked" || hasAccountAccess || passcodeUnlocked || !code) return;
    void submitPasscode(code);
  }, [album, hasAccountAccess, params, passcodeUnlocked, submitPasscode]);

  async function handleZipDownload() {
    if (!album) return;
    setZipBusy(true);
    setError("");
    try {
      const result = await requestAlbumZip(album.id, passcodeUsed || undefined);
      forceBrowserDownload(result.url);
    } catch (nextError) {
      console.warn(nextError);
      setError("The ZIP download could not be prepared.");
    } finally {
      setZipBusy(false);
    }
  }

  if (loading || authLoading) return <LoadingState label="Opening album" />;
  if (!album) return <EmptyState title="Album not found" body="The requested album does not exist." />;

  const usingSignedAccess = passcodeUnlocked || accountAccessReady;
  const visiblePhotos = usingSignedAccess
    ? passcodePhotos.map((photo) => ({ kind: "signed" as const, photo }))
    : photos.map((photo) => ({ kind: "firebase" as const, photo }));
  const lockedWithoutAccess = album.visibility === "locked" && !hasAccountAccess && !passcodeUnlocked;

  return (
    <main className="album-page">
      <nav className="breadcrumbs" aria-label="Breadcrumb">
        <Link to="/">Home</Link>
        <ChevronRight size={14} />
        <Link to="/#gallery">Albums</Link>
        <ChevronRight size={14} />
        <span>{album.title}</span>
      </nav>
      <div className="album-topbar">
        <Link className="back-link" to="/">
          <ArrowLeft size={17} />
          Back to albums
        </Link>
        <button
          className="button"
          type="button"
          onClick={handleZipDownload}
          disabled={zipBusy || !album.downloadsEnabled || lockedWithoutAccess}
        >
          <Download size={17} />
          {zipBusy ? "Preparing..." : "Download ZIP"}
        </button>
      </div>
      <header className="album-header album-hero-panel">
        <p className="section-kicker">{album.categoryName || "Uncategorized"}</p>
        <h1>{album.title}</h1>
        <div className="album-header-meta">
          <span>{formatMonthYear(album.month, album.year)}</span>
          <span>
            {album.visibility === "locked" ? <Lock size={15} /> : null}
            {album.visibility === "locked" ? "Passcode protected" : "Public gallery"}
          </span>
          <span>{album.downloadsEnabled ? "Full-resolution downloads enabled" : "Downloads disabled"}</span>
        </div>
        {album.description ? <p>{album.description}</p> : null}
      </header>
      {error ? <p className="error-text">{error}</p> : null}
      {album.visibility === "locked" && hasAccountAccess ? (
        <p className="account-access-note">Opened with your account access.</p>
      ) : null}
      {lockedWithoutAccess ? (
        <PasscodeAccess
          initialCode={params.get("code") || ""}
          busy={accessBusy}
          error={accessError}
          onSubmit={submitPasscode}
        />
      ) : accountAccessBusy ? (
        <LoadingState label="Loading private photos" />
      ) : (
        <PhotoGrid album={album} photos={visiblePhotos} passcode={passcodeUsed || undefined} />
      )}
    </main>
  );
}
