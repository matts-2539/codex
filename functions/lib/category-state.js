"use strict";

function categoryAcceptsReferences(category) {
  return Boolean(
    category &&
      !category.deletedAt &&
      !["deleting", "deleted"].includes(category.deletionState),
  );
}

function timestampMillis(value) {
  if (typeof value?.toMillis === "function") return value.toMillis();
  if (value instanceof Date) return value.getTime();
  return Number.isFinite(value) ? Number(value) : 0;
}

function categoryDeletionClaimDecision(category, currentTime = Date.now()) {
  if (!category) {
    return { claimable: false, status: "not-found" };
  }
  if (category.deletedAt) {
    return { claimable: false, status: "already-deleted" };
  }
  if (
    category.deletionState === "deleting" &&
    timestampMillis(category.deletionLeaseExpiresAt) > currentTime
  ) {
    return { claimable: false, status: "active-claim" };
  }
  return {
    claimable: true,
    status:
      category.deletionState === "deleting"
        ? "stale-claim"
        : "active",
  };
}

module.exports = {
  categoryAcceptsReferences,
  categoryDeletionClaimDecision,
};
