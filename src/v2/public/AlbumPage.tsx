import {
  ArrowLeft,
  ChevronRight,
  Download,
  Images,
  LockKeyhole,
  ShieldCheck,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { AlbumAccessGate } from "./AlbumAccessGate";
import { useQueryCodeCapture } from "./hooks";
import { NotFoundPage } from "./NotFoundPage";
import { PhotoGrid } from "./PhotoGrid";
import { usePageSeo } from "./seo";
import type {
  AlbumAccess,
  AlbumSummary,
  MediaProjection,
  PublicDownloadManifestEntry,
  PublicDownloadResult,
  PublicGalleryApi,
  PublicSiteContent,
  PublicViewerIdentity,
} from "./types";
import {
  canonicalAlbumPath,
  chooseStrongerAccess,
  formatAlbumDate,
  isExpiring,
  mergeMedia,
  startPublicDownload,
} from "./utils";

interface AlbumPageProps {
  api: PublicGalleryApi;
  content: PublicSiteContent;
  identity?: PublicViewerIdentity;
  loginPath: string;
  design?: "current" | "editorial";
}

const OMISSION_REASON_LABELS: Record<
  NonNullable<PublicDownloadManifestEntry["reason"]>,
  string
> = {
  disabled: "Downloads are disabled for this photograph.",
  missing: "The original file is unavailable.",
  "not-found": "The photograph was not found.",
  unauthorized: "You are not authorized to download this photograph.",
};

function manifestEntryLabel(entry: PublicDownloadManifestEntry) {
  return entry.filename
    ? `${entry.filename} · Photo ID ${entry.photoId}`
    : `Photo ID ${entry.photoId}`;
}

export function ArchiveDownloadSummary({
  manifest,
}: {
  manifest: PublicDownloadManifestEntry[];
}) {
  const titleId = useId();
  const included = manifest.filter((entry) => entry.included);
  const omitted = manifest.filter((entry) => !entry.included);
  const summary =
    omitted.length > 0
      ? `Partial download: ${included.length} included and ${omitted.length} omitted.`
      : `${included.length} ${included.length === 1 ? "photograph" : "photographs"} included. Nothing was omitted.`;

  return (
    <section className="pv2-download-summary" aria-labelledby={titleId}>
      <h2 id={titleId}>Archive contents</h2>
      <p role="status">{summary}</p>
      {included.length > 0 ? (
        <details>
          <summary>Included files ({included.length})</summary>
          <ul>
            {included.map((entry, index) => (
              <li key={`${entry.photoId}-included-${index}`}>
                {manifestEntryLabel(entry)}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {omitted.length > 0 ? (
        <div className="pv2-download-summary__omissions">
          <h3>Files not included ({omitted.length})</h3>
          <ul>
            {omitted.map((entry, index) => (
              <li key={`${entry.photoId}-omitted-${index}`}>
                <span>{manifestEntryLabel(entry)}</span>
                <span>
                  {entry.reason
                    ? OMISSION_REASON_LABELS[entry.reason]
                    : "The file could not be included."}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

export function AlbumPage({
  api,
  content,
  identity,
  loginPath,
  design = "current",
}: AlbumPageProps) {
  const { albumId = "" } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { capturedCode, clearCapturedCode } = useQueryCodeCapture(albumId);
  const [albumRecord, setAlbum] = useState<AlbumSummary | null>(null);
  const [metadataForAlbumId, setMetadataForAlbumId] = useState(albumId);
  const album = metadataForAlbumId === albumId ? albumRecord : null;
  const [metadataLoading, setMetadataLoading] = useState(true);
  const [metadataError, setMetadataError] = useState("");
  const [access, setAccess] = useState<AlbumAccess | null>(null);
  const accessRef = useRef<AlbumAccess | null>(null);
  const [media, setMedia] = useState<MediaProjection[]>([]);
  const [nextCursor, setNextCursor] = useState<string | undefined>();
  const [hasMore, setHasMore] = useState(false);
  const [photosLoading, setPhotosLoading] = useState(false);
  const [photosLoadingMore, setPhotosLoadingMore] = useState(false);
  const [photosError, setPhotosError] = useState("");
  const [accountBusy, setAccountBusy] = useState(false);
  const [accountError, setAccountError] = useState("");
  const [passcodeBusy, setPasscodeBusy] = useState(false);
  const [passcodeError, setPasscodeError] = useState("");
  const [albumDownloadBusy, setAlbumDownloadBusy] = useState(false);
  const [downloadMessage, setDownloadMessage] = useState("");
  const [downloadManifest, setDownloadManifest] = useState<
    PublicDownloadManifestEntry[] | null
  >(null);
  const [reloadVersion, setReloadVersion] = useState(0);
  const mediaRequestRef = useRef(0);
  const accountRequestRef = useRef(0);
  const passcodeRequestRef = useRef(0);
  const autoCodeRef = useRef("");
  const archiveDownloadControllersRef = useRef(new Set<AbortController>());

  usePageSeo({
    title: album ? `${album.title} · ${content.siteName}` : content.siteName,
    description: album?.description || content.seoDescription,
    canonicalPath: album ? canonicalAlbumPath(album) : location.pathname,
    imageUrl: album?.showCoverPublicly ? album.coverUrl : undefined,
    noIndex: Boolean(metadataError),
    type: "article",
  });

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      if (controller.signal.aborted) return;
      setMetadataForAlbumId(albumId);
      setMetadataLoading(true);
      setMetadataError("");
      setAlbum(null);
      setAccess(null);
      accessRef.current = null;
      setMedia([]);
      setNextCursor(undefined);
      setHasMore(false);
      setPhotosError("");
      setAccountError("");
      setPasscodeError("");
      setDownloadMessage("");
      setDownloadManifest(null);
    });
    mediaRequestRef.current += 1;
    accountRequestRef.current += 1;
    passcodeRequestRef.current += 1;

    api
      .getAlbumSummary(albumId, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setMetadataForAlbumId(albumId);
        setAlbum(result);
        setMetadataLoading(false);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        console.warn("Album metadata failed", error);
        setMetadataForAlbumId(albumId);
        setMetadataError("The album could not be opened.");
        setMetadataLoading(false);
      });
    return () => controller.abort();
  }, [albumId, api, reloadVersion]);

  useEffect(
    () => () => {
      for (const controller of archiveDownloadControllersRef.current) {
        controller.abort();
      }
      archiveDownloadControllersRef.current.clear();
    },
    [albumId],
  );

  useEffect(() => {
    if (!album) return;
    const canonical = canonicalAlbumPath(album);
    if (location.pathname === canonical) return;
    navigate(
      {
        pathname: canonical,
        search: location.search,
        hash: location.hash,
      },
      { replace: true },
    );
  }, [album, location.hash, location.pathname, location.search, navigate]);

  const commitAccess = useCallback((incoming: AlbumAccess) => {
    const selected = chooseStrongerAccess(accessRef.current, incoming);
    if (selected !== incoming) return;
    accessRef.current = incoming;
    setAccess(incoming);
    setAlbum(incoming.album);
    setMedia(incoming.media.items);
    setNextCursor(incoming.media.nextCursor);
    setHasMore(incoming.media.hasMore);
    setPhotosError("");
    setPhotosLoading(false);
  }, []);

  const openPublicAlbum = useCallback(async () => {
    const requestId = mediaRequestRef.current + 1;
    mediaRequestRef.current = requestId;
    setPhotosLoading(true);
    setPhotosError("");
    try {
      const result = await api.getPublicAlbumAccess(albumId);
      if (mediaRequestRef.current !== requestId) return;
      commitAccess(result);
    } catch (error) {
      console.warn("Public album access failed", error);
      if (mediaRequestRef.current !== requestId) return;
      setPhotosLoading(false);
      setPhotosError("Photographs are temporarily unavailable.");
    }
  }, [albumId, api, commitAccess]);

  const checkAccountAccess = useCallback(async () => {
    if (!api.getAccountAlbumAccess || !identity?.signedIn) return;
    const requestId = accountRequestRef.current + 1;
    accountRequestRef.current = requestId;
    setAccountBusy(true);
    setAccountError("");
    try {
      const result = await api.getAccountAlbumAccess(albumId);
      if (accountRequestRef.current !== requestId) return;
      commitAccess(result);
    } catch (error) {
      console.warn("Account album access failed", error);
      if (accountRequestRef.current !== requestId) return;
      setAccountError("Your account access could not be confirmed.");
    } finally {
      if (accountRequestRef.current === requestId) setAccountBusy(false);
    }
  }, [albumId, api, commitAccess, identity?.signedIn]);

  const resolvedAlbumId = album?.id;
  const resolvedVisibility = album?.visibility;

  useEffect(() => {
    if (!resolvedAlbumId || !resolvedVisibility) return;
    const timer = window.setTimeout(() => {
      if (resolvedVisibility === "public") {
        void openPublicAlbum();
        return;
      }
      setPhotosLoading(false);
      if (identity?.signedIn) void checkAccountAccess();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [
    checkAccountAccess,
    identity?.signedIn,
    openPublicAlbum,
    resolvedAlbumId,
    resolvedVisibility,
  ]);

  const submitPasscode = useCallback(
    async (passcode: string) => {
      const requestId = passcodeRequestRef.current + 1;
      passcodeRequestRef.current = requestId;
      setPasscodeBusy(true);
      setPasscodeError("");
      try {
        const result = await api.validateAlbumPasscode(albumId, passcode);
        if (passcodeRequestRef.current !== requestId) return;
        commitAccess(result);
      } catch (error) {
        console.warn("Passcode access failed", error);
        if (passcodeRequestRef.current !== requestId) return;
        setPasscodeError("That passcode did not open this album.");
      } finally {
        if (passcodeRequestRef.current === requestId) setPasscodeBusy(false);
      }
    },
    [albumId, api, commitAccess],
  );

  useEffect(() => {
    if (!album || album.visibility !== "locked" || !capturedCode) return;
    const key = `${album.id}\u0000${capturedCode}`;
    if (autoCodeRef.current === key) return;
    const timer = window.setTimeout(() => {
      if (autoCodeRef.current === key) return;
      autoCodeRef.current = key;
      void submitPasscode(capturedCode).finally(() => {
        autoCodeRef.current = "";
        clearCapturedCode();
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [album, capturedCode, clearCapturedCode, submitPasscode]);

  useEffect(() => {
    if (!access?.grantExpiresAt) return;
    const delay = Math.max(0, access.grantExpiresAt - Date.now());
    const timeout = window.setTimeout(() => {
      if (accessRef.current?.grantExpiresAt !== access.grantExpiresAt) return;
      accessRef.current = null;
      setAccess(null);
      setMedia([]);
      setNextCursor(undefined);
      setHasMore(false);
      setPasscodeError("Your gallery session expired. Enter a passcode to continue.");
      if (
        (access.source === "account" || access.source === "admin") &&
        identity?.signedIn
      ) {
        void checkAccountAccess();
      } else if (access.source === "public") {
        void openPublicAlbum();
      }
    }, Math.min(delay + 250, 2_147_000_000));
    return () => window.clearTimeout(timeout);
  }, [access, checkAccountAccess, identity?.signedIn, openPublicAlbum]);

  const loadMediaPage = useCallback(
    async (replace: boolean) => {
      const currentAccess = accessRef.current;
      if (!currentAccess) return;
      const requestId = mediaRequestRef.current + 1;
      mediaRequestRef.current = requestId;
      if (replace) setPhotosLoading(true);
      else setPhotosLoadingMore(true);
      setPhotosError("");
      try {
        const page = await api.listAlbumMedia(albumId, {
          cursor: replace ? undefined : nextCursor,
          grantToken: currentAccess.grantToken,
        });
        if (mediaRequestRef.current !== requestId) return;
        setMedia((current) => mergeMedia(current, page.items, replace));
        setNextCursor(page.nextCursor);
        setHasMore(page.hasMore);
      } catch (error) {
        console.warn("Album media page failed", error);
        if (mediaRequestRef.current !== requestId) return;
        setPhotosError("Some photographs could not be loaded.");
      } finally {
        if (mediaRequestRef.current === requestId) {
          setPhotosLoading(false);
          setPhotosLoadingMore(false);
        }
      }
    },
    [albumId, api, nextCursor],
  );

  const renewMedia = useCallback(
    async (mediaId: string) => {
      const currentAccess = accessRef.current;
      if (!api.renewAlbumMedia || !currentAccess) return undefined;
      try {
        const [renewed] = await api.renewAlbumMedia(albumId, [mediaId], {
          grantToken: currentAccess.grantToken,
        });
        if (renewed) setMedia((current) => mergeMedia(current, [renewed]));
        return renewed;
      } catch (error) {
        if (album?.visibility === "locked" && isExpiring(currentAccess.grantExpiresAt, 0)) {
          accessRef.current = null;
          setAccess(null);
          setMedia([]);
          setPasscodeError("Your gallery session expired. Enter a passcode to continue.");
        }
        throw error;
      }
    },
    [album?.visibility, albumId, api],
  );

  function applyDownloadResult(result: PublicDownloadResult) {
    setDownloadManifest(result.manifest ?? null);
    if (result.kind === "queued") {
      setDownloadMessage(result.message || "Your archive is being prepared.");
      return;
    }
    startPublicDownload(result);
    setDownloadMessage(`Preparing ${result.filename} in your browser.`);
  }

  const downloadPhoto = useCallback(
    async (item: MediaProjection) => {
      const currentAccess = accessRef.current;
      if (!item.capabilities.downloadOriginal || !currentAccess) return;
      const result = await api.requestPhotoDownload(
        albumId,
        item.id,
        currentAccess.grantToken,
      );
      applyDownloadResult(result);
    },
    [albumId, api],
  );

  const requestArchive = useCallback(
    async (mediaIds?: string[]) => {
      const currentAccess = accessRef.current;
      if (!currentAccess?.capabilities.downloadOriginal) {
        throw new Error("Original downloads are not available for this album.");
      }
      const controller = new AbortController();
      archiveDownloadControllersRef.current.add(controller);
      setDownloadMessage("Starting your archive…");
      setDownloadManifest(null);
      try {
        return await api.requestAlbumDownload(
          albumId,
          mediaIds,
          currentAccess.grantToken,
          {
            signal: controller.signal,
            onProgress: ({ progress, status }) => {
              if (controller.signal.aborted) return;
              const percentage = Math.max(0, Math.min(100, Math.round(progress)));
              const label =
                status === "queued"
                  ? "Archive queued"
                  : status === "running"
                    ? "Building archive"
                    : status === "completed"
                      ? "Archive ready"
                      : "Archive update";
              setDownloadMessage(`${label} · ${percentage}%`);
            },
          },
        );
      } finally {
        archiveDownloadControllersRef.current.delete(controller);
      }
    },
    [albumId, api],
  );

  const downloadSelection = useCallback(
    async (mediaIds: string[]) => {
      const result = await requestArchive(mediaIds);
      applyDownloadResult(result);
    },
    [requestArchive],
  );

  async function downloadAlbum() {
    const currentAccess = accessRef.current;
    if (!currentAccess?.capabilities.downloadOriginal || albumDownloadBusy) return;
    setAlbumDownloadBusy(true);
    setDownloadMessage("");
    try {
      const result = await requestArchive();
      applyDownloadResult(result);
    } catch (error) {
      if ((error as { name?: string }).name === "AbortError") return;
      setDownloadMessage("The album download could not be prepared. Please try again.");
    } finally {
      setAlbumDownloadBusy(false);
    }
  }

  if (metadataLoading || metadataForAlbumId !== albumId) {
    return (
      <main className="pv2-album-page">
        <div className="pv2-state pv2-state--page" role="status">
          <span className="pv2-spinner" aria-hidden="true" />
          <h1>Opening album</h1>
          <p>Preparing the public gallery details.</p>
        </div>
      </main>
    );
  }

  if (!album) {
    if (metadataError) {
      return (
        <main className="pv2-album-page">
          <div className="pv2-state pv2-state--page pv2-state--error" role="alert">
            <Images aria-hidden="true" />
            <h1>The album could not be opened</h1>
            <p>{metadataError}</p>
            <button className="pv2-button" type="button" onClick={() => setReloadVersion((value) => value + 1)}>
              Try again
            </button>
          </div>
        </main>
      );
    }
    return <NotFoundPage content={content} albumMissing />;
  }

  const canonical = canonicalAlbumPath(album);
  const canViewPhotos = Boolean(access?.capabilities.viewPreview);
  const editorialDesign = design === "editorial";
  const editorialStory =
    editorialDesign && album.presentationMode === "editorial";
  const canvasTone = editorialDesign ? album.canvasTone || "noir" : "noir";
  const accessSourceLabel =
    access?.source === "passcode"
      ? "Passcode access"
      : access?.source === "account"
        ? "Assigned account"
        : access?.source === "admin"
          ? "Administrator"
          : "Public album";

  return (
    <main
      className={`pv2-album-page ${editorialDesign ? "ev2-album-page" : ""} ${
        editorialStory ? "ev2-album-page--story" : "ev2-album-page--delivery"
      } ev2-canvas--${canvasTone}`}
    >
      <nav className="pv2-breadcrumbs" aria-label="Breadcrumb">
        <Link to="/">Home</Link>
        <ChevronRight aria-hidden="true" />
        <Link to={editorialStory ? "/#projects" : "/#albums"}>
          {editorialStory ? "Projects" : "Albums"}
        </Link>
        <ChevronRight aria-hidden="true" />
        <span aria-current="page">{album.title}</span>
      </nav>

      <header className="pv2-album-hero">
        <div className="pv2-album-hero__topline">
          <Link className="pv2-text-button" to={editorialStory ? "/#projects" : "/#albums"}>
            <ArrowLeft aria-hidden="true" />
            Back to {editorialStory ? "projects" : "albums"}
          </Link>
          {access?.capabilities.downloadOriginal ? (
            <button
              className="pv2-button pv2-button--small"
              type="button"
              disabled={albumDownloadBusy}
              onClick={() => void downloadAlbum()}
            >
              <Download aria-hidden="true" />
              {albumDownloadBusy ? "Preparing…" : "Download album"}
            </button>
          ) : null}
        </div>
        <div className="pv2-album-hero__body">
          <p className="pv2-eyebrow">
            {editorialStory ? "Project" : album.categoryName || "Album"}
          </p>
          <h1>{album.title}</h1>
          {album.projectStatement || album.description ? (
            <p>{editorialStory ? album.projectStatement || album.description : album.description}</p>
          ) : null}
          <div className="pv2-album-hero__meta">
            {editorialStory && album.location ? <span>{album.location}</span> : null}
            <span>{formatAlbumDate(album.month, album.year)}</span>
            <span>
              {album.visibility === "locked" ? (
                <LockKeyhole aria-hidden="true" />
              ) : (
                <ShieldCheck aria-hidden="true" />
              )}
              {album.visibility === "locked" ? "Protected album" : "Public album"}
            </span>
            <span>
              {album.photoCount} {album.photoCount === 1 ? "photograph" : "photographs"}
            </span>
            {access ? <span>{accessSourceLabel}</span> : null}
          </div>
        </div>
      </header>

      {album.visibility === "locked" ? (
        <AlbumAccessGate
          albumTitle={album.title}
          unlockedSource={access?.source}
          identity={identity}
          loginPath={loginPath}
          returnPath={canonical}
          accountBusy={accountBusy}
          accountError={accountError}
          onRetryAccount={() => void checkAccountAccess()}
          passcodeBusy={passcodeBusy}
          passcodeError={passcodeError}
          onSubmitPasscode={submitPasscode}
        />
      ) : null}

      {downloadMessage ? (
        <p
          className={downloadMessage.includes("could not") ? "pv2-inline-error" : "pv2-inline-notice"}
          role="status"
        >
          {downloadMessage}
        </p>
      ) : null}

      {downloadManifest ? (
        <ArchiveDownloadSummary manifest={downloadManifest} />
      ) : null}

      {album.visibility === "public" || canViewPhotos ? (
        <section className="pv2-album-media" aria-label={`${album.title} photographs`}>
          <PhotoGrid
            key={album.id}
            items={media}
            loading={photosLoading}
            error={photosError}
            hasMore={hasMore}
            loadingMore={photosLoadingMore}
            onLoadMore={() => void loadMediaPage(false)}
            onRetry={() => void (accessRef.current ? loadMediaPage(true) : openPublicAlbum())}
            onRenew={renewMedia}
            onDownload={downloadPhoto}
            onDownloadSelected={downloadSelection}
            presentation={editorialStory ? "editorial" : "grid"}
          />
        </section>
      ) : null}
    </main>
  );
}
