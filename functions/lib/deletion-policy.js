"use strict";

const TERMINAL_DELETION_STATUSES = Object.freeze([
  "completed",
  "cancelled",
  "expired",
]);
const CLAIMABLE_DELETION_STATUSES = Object.freeze([
  "waiting-retention",
  "queued",
  "failed",
  "running",
]);

const terminalStatuses = new Set(TERMINAL_DELETION_STATUSES);
const claimableStatuses = new Set(CLAIMABLE_DELETION_STATUSES);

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

function validDuration(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function retentionDecision({
  deletedAt,
  eligibleAt,
  nowMillis = Date.now(),
  retentionMs,
}) {
  const deletedMillis = timestampMillis(deletedAt);
  const jobEligibleMillis = timestampMillis(eligibleAt);
  const currentMillis = timestampMillis(nowMillis);
  if (
    deletedMillis === null ||
    jobEligibleMillis === null ||
    currentMillis === null ||
    !validDuration(retentionMs)
  ) {
    return {
      eligible: false,
      reason: "invalid-retention-state",
      recoverableUntil: null,
    };
  }

  const recoverableUntil = deletedMillis + retentionMs;
  if (!Number.isSafeInteger(recoverableUntil)) {
    return {
      eligible: false,
      reason: "invalid-retention-state",
      recoverableUntil: null,
    };
  }
  if (currentMillis < recoverableUntil) {
    return {
      eligible: false,
      reason: "retention-window-active",
      recoverableUntil,
    };
  }
  if (currentMillis < jobEligibleMillis) {
    return {
      eligible: false,
      reason: "job-not-yet-eligible",
      recoverableUntil,
    };
  }
  return {
    eligible: true,
    reason: "eligible",
    recoverableUntil,
  };
}

function isStrictRetentionEligible(input) {
  return retentionDecision(input).eligible;
}

function isTerminalDeletionStatus(status) {
  return terminalStatuses.has(status);
}

function isDeletionLeaseStale(job, nowMillis = Date.now()) {
  if (!job || job.status !== "running") return false;
  const currentMillis = timestampMillis(nowMillis);
  const leaseExpiresAt = timestampMillis(job.leaseExpiresAt);
  if (currentMillis === null) return false;
  return leaseExpiresAt === null || leaseExpiresAt <= currentMillis;
}

function deletionClaimDecision(job, nowMillis = Date.now()) {
  if (!job || typeof job !== "object") {
    return { claimable: false, terminal: false, reason: "invalid-job" };
  }
  if (isTerminalDeletionStatus(job.status)) {
    return { claimable: false, terminal: true, reason: "terminal" };
  }
  if (!claimableStatuses.has(job.status)) {
    return {
      claimable: false,
      terminal: false,
      reason: "unsupported-status",
    };
  }

  const currentMillis = timestampMillis(nowMillis);
  const eligibleAt = timestampMillis(job.eligibleAt);
  if (currentMillis === null || eligibleAt === null) {
    return {
      claimable: false,
      terminal: false,
      reason: "invalid-eligibility",
    };
  }
  if (eligibleAt > currentMillis) {
    return {
      claimable: false,
      terminal: false,
      reason: "waiting-retention",
    };
  }
  if (job.status === "running" && !isDeletionLeaseStale(job, currentMillis)) {
    return {
      claimable: false,
      terminal: false,
      reason: "active-lease",
    };
  }
  return {
    claimable: true,
    terminal: false,
    reason: job.status === "running" ? "stale-lease" : "claimable",
  };
}

function isClaimableDeletionJob(job, nowMillis = Date.now()) {
  return deletionClaimDecision(job, nowMillis).claimable;
}

function invalidPurgeClaim(reason, retention = null) {
  return {
    valid: false,
    reason,
    recoverableUntil: retention?.recoverableUntil ?? null,
  };
}

function validateTargetPurgeClaim({
  jobId,
  claimToken,
  job,
  target,
  nowMillis = Date.now(),
  retentionMs,
}) {
  if (
    !job ||
    typeof job !== "object" ||
    !target ||
    typeof target !== "object"
  ) {
    return invalidPurgeClaim("invalid-claim-state");
  }
  if (target.role === "owner") {
    return invalidPurgeClaim("protected-owner");
  }
  if (job.status !== "running") {
    return invalidPurgeClaim("job-not-running");
  }

  const currentMillis = timestampMillis(nowMillis);
  const leaseExpiresAt = timestampMillis(job.leaseExpiresAt);
  if (
    currentMillis === null ||
    leaseExpiresAt === null ||
    leaseExpiresAt <= currentMillis
  ) {
    return invalidPurgeClaim("inactive-lease");
  }
  if (
    typeof jobId !== "string" ||
    !jobId ||
    typeof claimToken !== "string" ||
    !claimToken ||
    job.claimToken !== claimToken ||
    target.purgeJobId !== jobId ||
    target.purgeClaimToken !== claimToken ||
    target.deletionState !== "purging"
  ) {
    return invalidPurgeClaim("claim-mismatch");
  }

  const retention = retentionDecision({
    deletedAt: target.deletedAt,
    eligibleAt: job.eligibleAt,
    nowMillis: currentMillis,
    retentionMs,
  });
  if (!retention.eligible) {
    return invalidPurgeClaim(retention.reason, retention);
  }
  return {
    valid: true,
    reason: "valid",
    recoverableUntil: retention.recoverableUntil,
  };
}

function restoreEligibility({
  target,
  job = null,
  nowMillis = Date.now(),
  retentionMs,
}) {
  if (!target || typeof target !== "object") {
    return {
      restorable: false,
      idempotent: false,
      reason: "missing-target",
      recoverableUntil: null,
    };
  }
  if (target.role === "owner") {
    return {
      restorable: false,
      idempotent: false,
      reason: "protected-owner",
      recoverableUntil: null,
    };
  }

  const deletedAt = timestampMillis(target.deletedAt);
  if (deletedAt === null) {
    return {
      restorable: false,
      idempotent: true,
      reason: "already-active",
      recoverableUntil: null,
    };
  }
  if (!validDuration(retentionMs)) {
    return {
      restorable: false,
      idempotent: false,
      reason: "invalid-retention-state",
      recoverableUntil: null,
    };
  }
  const currentMillis = timestampMillis(nowMillis);
  const recoverableUntil = deletedAt + retentionMs;
  if (
    currentMillis === null ||
    !Number.isSafeInteger(recoverableUntil)
  ) {
    return {
      restorable: false,
      idempotent: false,
      reason: "invalid-retention-state",
      recoverableUntil: null,
    };
  }
  if (currentMillis >= recoverableUntil) {
    return {
      restorable: false,
      idempotent: false,
      reason: "retention-expired",
      recoverableUntil,
    };
  }
  if (
    target.deletionState === "purging" ||
    (typeof target.purgeClaimToken === "string" &&
      target.purgeClaimToken.length > 0) ||
    job?.status === "running"
  ) {
    return {
      restorable: false,
      idempotent: false,
      reason: "purge-in-progress",
      recoverableUntil,
    };
  }
  if (
    job &&
    isTerminalDeletionStatus(job.status) &&
    job.status !== "cancelled"
  ) {
    return {
      restorable: false,
      idempotent: false,
      reason: "terminal-purge",
      recoverableUntil,
    };
  }
  if (
    job &&
    !["waiting-retention", "queued", "failed", "cancelled"].includes(
      job.status,
    )
  ) {
    return {
      restorable: false,
      idempotent: false,
      reason: "unsupported-status",
      recoverableUntil,
    };
  }
  return {
    restorable: true,
    idempotent: false,
    reason: "restorable",
    recoverableUntil,
  };
}

module.exports = {
  CLAIMABLE_DELETION_STATUSES,
  TERMINAL_DELETION_STATUSES,
  deletionClaimDecision,
  isClaimableDeletionJob,
  isDeletionLeaseStale,
  isStrictRetentionEligible,
  isTerminalDeletionStatus,
  restoreEligibility,
  retentionDecision,
  timestampMillis,
  validateTargetPurgeClaim,
};
