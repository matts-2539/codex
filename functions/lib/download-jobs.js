"use strict";

function timestampMillis(value) {
  if (typeof value?.toMillis === "function") return value.toMillis();
  if (typeof value === "number") return value;
  return 0;
}

function downloadJobClaimDecision(job = {}, currentTime = Date.now()) {
  if (["completed", "expired", "cancelled"].includes(job.status)) {
    return { claimable: false, terminal: true, reason: job.status };
  }
  if (job.status === "running") {
    const leaseExpiresAt = timestampMillis(job.leaseExpiresAt);
    if (leaseExpiresAt > currentTime && typeof job.claimToken === "string") {
      return {
        claimable: false,
        terminal: false,
        reason: "active-lease",
        leaseExpiresAt,
      };
    }
    return {
      claimable: true,
      terminal: false,
      reason: "stale-lease",
    };
  }
  if (["queued", "failed"].includes(job.status)) {
    return {
      claimable: true,
      terminal: false,
      reason: job.status,
    };
  }
  return {
    claimable: false,
    terminal: false,
    reason: "invalid-state",
  };
}

function downloadJobClaimStillOwned(job = {}, claimToken) {
  return (
    job.status === "running" &&
    typeof claimToken === "string" &&
    claimToken.length > 0 &&
    job.claimToken === claimToken
  );
}

module.exports = {
  downloadJobClaimDecision,
  downloadJobClaimStillOwned,
};
