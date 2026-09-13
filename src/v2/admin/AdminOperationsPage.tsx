import { AlertTriangle, CheckCircle2, RefreshCw, RotateCcw } from "lucide-react";
import { useState } from "react";
import {
  listAdminJobs,
  listAuditEvents,
  listDiagnostics,
  retryAdminDeletionJob,
} from "./adminApi";
import { useAdminResource } from "./useAdminResource";

export function AdminOperationsPage() {
  const jobs = useAdminResource(listAdminJobs);
  const audits = useAdminResource(() => listAuditEvents());
  const diagnostics = useAdminResource(listDiagnostics);
  const [mutationError, setMutationError] = useState("");
  const [message, setMessage] = useState("");
  const [retryingId, setRetryingId] = useState("");
  const error = mutationError || jobs.error || audits.error || diagnostics.error;

  async function refresh() {
    await Promise.all([jobs.reload(), audits.reload(), diagnostics.reload()]);
  }

  async function retryDeletion(jobId: string) {
    setRetryingId(jobId);
    setMutationError("");
    setMessage("");
    try {
      const result = await retryAdminDeletionJob(jobId);
      setMessage(`Deletion job is now ${result.status}.`);
      await Promise.all([jobs.reload(), audits.reload(), diagnostics.reload()]);
    } catch (nextError) {
      setMutationError(
        nextError instanceof Error
          ? nextError.message
          : "The deletion job could not be retried.",
      );
    } finally {
      setRetryingId("");
    }
  }

  return (
    <div className="v2-admin-page">
      <header className="v2-admin-page-header">
        <div>
          <p className="section-kicker">Audit and recovery</p>
          <h1>Operations</h1>
          <p>Redacted activity, retryable jobs, and migration/data-integrity findings.</p>
        </div>
        <button className="button ghost" type="button" onClick={() => void refresh()} disabled={jobs.refreshing || audits.refreshing || diagnostics.refreshing}>
          <RefreshCw size={16} /> Refresh
        </button>
      </header>
      {error ? <p className="v2-admin-error" role="alert">{error}</p> : null}
      {message ? <p className="v2-admin-success" role="status">{message}</p> : null}
      <div className="v2-operations-grid">
        <section className="v2-admin-card">
          <h2>Diagnostics</h2>
          {diagnostics.data ? (
            <p className="v2-admin-card-note">
              Checked {diagnostics.data.checkedAlbums} albums
              {diagnostics.data.generatedAt ? ` · ${formatDate(diagnostics.data.generatedAt)}` : ""}
              {diagnostics.data.truncated ? " · result limit reached" : ""}
            </p>
          ) : null}
          <div className="v2-operations-list">
            {(diagnostics.data?.diagnostics || []).map((item) => (
              <article key={item.id}>
                {item.severity === "critical" || item.severity === "warning" ? <AlertTriangle aria-hidden="true" /> : <CheckCircle2 aria-hidden="true" />}
                <div><strong>{item.summary}</strong><span>{item.kind} · {item.count} affected</span></div>
              </article>
            ))}
            {!diagnostics.loading && (diagnostics.data?.diagnostics.length || 0) === 0 ? <p>No current integrity findings.</p> : null}
          </div>
        </section>
        <section className="v2-admin-card">
          <h2>Jobs</h2>
          <div className="v2-operations-list">
            {(jobs.data?.jobs || []).map((job) => (
              <article key={job.id}>
                <span className={`v2-job-dot is-${job.status}`} aria-hidden="true" />
                <div>
                  <strong>{job.filename || `Job ${job.id.slice(0, 8)}`}</strong>
                  <span>
                    {job.jobType} · {job.status} · {job.progress}%
                    {job.manifest.length > 0
                      ? ` · ${job.manifest.filter((entry) => entry.included).length} included`
                      : ""}
                    {job.retryable ? " · retryable" : ""}
                  </span>
                  {job.error ? <small role="alert">{job.error}</small> : null}
                  {job.jobType === "deletion" && job.retryable ? (
                    <button
                      className="button"
                      type="button"
                      disabled={Boolean(retryingId)}
                      onClick={() => void retryDeletion(job.id)}
                    >
                      <RotateCcw size={15} aria-hidden="true" />
                      {retryingId === job.id ? "Retrying…" : "Retry deletion"}
                    </button>
                  ) : null}
                </div>
              </article>
            ))}
            {!jobs.loading && (jobs.data?.jobs.length || 0) === 0 ? <p>No active or recent jobs.</p> : null}
          </div>
        </section>
        <section className="v2-admin-card v2-audit-card">
          <h2>Audit trail</h2>
          <div className="v2-audit-table" role="table" aria-label="Recent administrative events">
            {(audits.data?.events || []).map((event) => (
              <div role="row" key={event.id}>
                <time role="cell" dateTime={dateTime(event.createdAt)}>{formatDate(event.createdAt)}</time>
                <span role="cell">{event.action || "Unspecified action"}</span>
                <span role="cell">{event.targetType || "target"} · {event.targetId ? event.targetId.slice(0, 12) : "unknown"}</span>
                <strong role="cell" className={event.outcome === "failure" ? "danger-text" : ""}>{event.outcome}</strong>
                <small role="cell">{event.summary || "No sensitive detail recorded."}</small>
              </div>
            ))}
            {!audits.loading && (audits.data?.events.length || 0) === 0 ? <p>No audit events are available.</p> : null}
          </div>
        </section>
      </div>
    </div>
  );
}

function formatDate(value?: number) {
  if (!value || !Number.isFinite(value)) return "Time unavailable";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function dateTime(value?: number) {
  return value && Number.isFinite(value) ? new Date(value).toISOString() : undefined;
}
