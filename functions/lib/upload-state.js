"use strict";

function timestampMillis(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (value instanceof Date) {
    const milliseconds = value.getTime();
    return Number.isFinite(milliseconds) ? milliseconds : null;
  }
  if (value && typeof value.toMillis === "function") {
    try {
      const milliseconds = value.toMillis();
      return typeof milliseconds === "number" && Number.isFinite(milliseconds)
        ? milliseconds
        : null;
    } catch {
      return null;
    }
  }
  return null;
}

function leaseActive(session, field, nowMillis) {
  const leaseExpiresAt = timestampMillis(session?.[field]);
  return leaseExpiresAt !== null && leaseExpiresAt > nowMillis;
}

function uploadFinalizeClaimDecision(session, nowMillis = Date.now()) {
  const currentMillis = timestampMillis(nowMillis);
  if (!session || currentMillis === null) {
    return { claimable: false, completed: false, reason: "invalid-session" };
  }
  if (session.status === "completed") {
    return { claimable: false, completed: true, reason: "completed" };
  }
  if (["cleaning", "cleaned", "rejected", "failed"].includes(session.status)) {
    return {
      claimable: false,
      completed: false,
      reason: session.status,
    };
  }
  if (
    session.status === "finalizing" &&
    leaseActive(session, "finalizeLeaseExpiresAt", currentMillis)
  ) {
    return {
      claimable: false,
      completed: false,
      reason: "active-finalize-lease",
    };
  }
  const retryUntil = timestampMillis(session.retryUntil);
  if (
    session.status === "retryable" &&
    retryUntil !== null &&
    retryUntil <= currentMillis
  ) {
    return {
      claimable: false,
      completed: false,
      reason: "retry-window-expired",
    };
  }
  const resumable =
    ["finalizing", "retryable", "promoted", "sanitizing", "sanitized"].includes(
      session.status,
    ) || session.promotionState === "promoted";
  const expiresAt = timestampMillis(session.expiresAt);
  if (expiresAt === null) {
    return { claimable: false, completed: false, reason: "invalid-expiry" };
  }
  if (expiresAt <= currentMillis && !resumable) {
    return { claimable: false, completed: false, reason: "expired" };
  }
  return {
    claimable: true,
    completed: false,
    reason: resumable ? "resumable" : "pending",
  };
}

function uploadCleanupClaimDecision(session, nowMillis = Date.now()) {
  const currentMillis = timestampMillis(nowMillis);
  if (!session || currentMillis === null) {
    return { claimable: false, deleteTarget: false, reason: "invalid-session" };
  }
  const cleanupAt = timestampMillis(session.cleanupAt);
  if (cleanupAt === null || cleanupAt > currentMillis) {
    return { claimable: false, deleteTarget: false, reason: "not-due" };
  }
  if (
    session.status === "finalizing" &&
    leaseActive(session, "finalizeLeaseExpiresAt", currentMillis)
  ) {
    return {
      claimable: false,
      deleteTarget: false,
      reason: "active-finalize-lease",
      deferUntil: timestampMillis(session.finalizeLeaseExpiresAt),
    };
  }
  if (
    session.status === "cleaning" &&
    leaseActive(session, "cleanupLeaseExpiresAt", currentMillis)
  ) {
    return {
      claimable: false,
      deleteTarget: false,
      reason: "active-cleanup-lease",
      deferUntil: timestampMillis(session.cleanupLeaseExpiresAt),
    };
  }
  if (
    session.status === "completed" &&
    session.processingState === "processing" &&
    leaseActive(session, "derivativeLeaseExpiresAt", currentMillis)
  ) {
    return {
      claimable: false,
      deleteTarget: false,
      reason: "active-derivative-lease",
      deferUntil: timestampMillis(session.derivativeLeaseExpiresAt),
    };
  }
  const retryUntil = timestampMillis(session.retryUntil);
  if (
    session.status === "retryable" &&
    retryUntil !== null &&
    retryUntil > currentMillis
  ) {
    return {
      claimable: false,
      deleteTarget: false,
      reason: "retry-window-active",
      deferUntil: retryUntil,
    };
  }
  const sourceStatus =
    session.status === "cleaning" && typeof session.cleanupSourceStatus === "string"
      ? session.cleanupSourceStatus
      : session.status;
  return {
    claimable: true,
    deleteTarget: sourceStatus !== "completed",
    reason: session.status === "cleaning" ? "stale-cleanup-lease" : "due",
    sourceStatus,
  };
}

function homepageUploadTargetDecision(target) {
  if (!target) return { allowed: true, reason: "new-target" };
  if (target.deletedAt) return { allowed: false, reason: "deleted" };
  if (
    ["recoverable", "purging", "restoring"].includes(
      target.deletionState,
    ) ||
    target.purgeClaimToken ||
    target.purgeJobId
  ) {
    return { allowed: false, reason: "lifecycle-active" };
  }
  return { allowed: true, reason: "active" };
}

module.exports = {
  homepageUploadTargetDecision,
  uploadCleanupClaimDecision,
  uploadFinalizeClaimDecision,
};
