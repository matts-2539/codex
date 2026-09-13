import { Database, FolderLock, Images, RefreshCw, Users } from "lucide-react";
import { getAdminOverview } from "./adminApi";
import { useAdminResource } from "./useAdminResource";

export function AdminOverviewPage() {
  const resource = useAdminResource(getAdminOverview);

  if (resource.loading) {
    return <div className="v2-admin-state" role="status">Loading gallery overview…</div>;
  }

  return (
    <div className="v2-admin-page">
      <header className="v2-admin-page-header">
        <div>
          <p className="section-kicker">Operations</p>
          <h1>Gallery overview</h1>
          <p>Live, scoped health indicators for content, accounts, processing, and storage.</p>
        </div>
        <button className="button ghost" type="button" onClick={() => void resource.reload()} disabled={resource.refreshing}>
          <RefreshCw size={16} aria-hidden="true" />
          {resource.refreshing ? "Refreshing…" : "Refresh"}
        </button>
      </header>
      {resource.error ? (
        <div className="v2-admin-error" role="alert">
          <strong>Overview could not be loaded.</strong>
          <span>{resource.error}</span>
          <button type="button" className="button" onClick={() => void resource.reload()}>Retry</button>
        </div>
      ) : null}
      {resource.data ? (
        <>
          {resource.data.errors.length > 0 ? (
            <div className="v2-admin-error" role="alert">
              <strong>Some overview sections are unavailable.</strong>
              {resource.data.errors.map((item) => (
                <span key={item.section}>
                  {item.section}: {item.message}
                </span>
              ))}
              <button type="button" className="button" onClick={() => void resource.reload()}>
                Retry unavailable sections
              </button>
            </div>
          ) : null}
          {Object.values(resource.data.truncated).some(Boolean) ? (
            <p className="v2-admin-warning" role="status">
              One or more counts reached the overview scan limit. Treat those values as minimums and use the detailed tools for complete records.
            </p>
          ) : null}
          <div className="v2-stat-grid">
            <article>
              <FolderLock aria-hidden="true" />
              <span>Albums</span>
              <strong>{resource.data.albums?.total ?? "Unavailable"}</strong>
              <small>
                {resource.data.albums
                  ? `${resource.data.albums.public} public · ${resource.data.albums.locked} locked · ${resource.data.albums.deleted} recoverable`
                  : "No zero count is assumed"}
              </small>
            </article>
            <article>
              <Images aria-hidden="true" />
              <span>Media</span>
              <strong>{resource.data.media?.total ?? "Unavailable"}</strong>
              <small>
                {resource.data.media
                  ? `${resource.data.media.processing} processing · ${resource.data.media.failed} failed`
                  : "No zero count is assumed"}
              </small>
            </article>
            <article>
              <Users aria-hidden="true" />
              <span>Accounts</span>
              <strong>{resource.data.users?.total ?? "Unavailable"}</strong>
              <small>
                {resource.data.users
                  ? `${resource.data.users.disabled} disabled or recoverable`
                  : "No zero count is assumed"}
              </small>
            </article>
            <article>
              <Database aria-hidden="true" />
              <span>Tracked storage</span>
              <strong>
                {resource.data.storageBytes === null
                  ? "Unavailable"
                  : formatBytes(resource.data.storageBytes)}
              </strong>
              <small>
                {resource.data.jobs
                  ? `${resource.data.jobs.active} active jobs · ${resource.data.jobs.failed} failed${resource.data.jobs.partial ? " · partial" : ""}`
                  : "Job metrics unavailable"}
              </small>
            </article>
          </div>
        </>
      ) : null}
    </div>
  );
}

function formatBytes(value: number) {
  if (!Number.isFinite(value) || value <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const order = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  return `${(value / 1024 ** order).toFixed(order === 0 ? 0 : 1)} ${units[order]}`;
}
