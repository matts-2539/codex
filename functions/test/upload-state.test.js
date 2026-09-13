"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  homepageUploadTargetDecision,
  uploadCleanupClaimDecision,
  uploadFinalizeClaimDecision,
} = require("../lib/upload-state");

const NOW = 10_000;

test("an active finalize lease blocks both duplicate finalization and cleanup", () => {
  const session = {
    status: "finalizing",
    expiresAt: NOW - 1,
    cleanupAt: NOW,
    finalizeLeaseExpiresAt: NOW + 5_000,
  };
  assert.equal(
    uploadFinalizeClaimDecision(session, NOW).reason,
    "active-finalize-lease",
  );
  assert.deepEqual(uploadCleanupClaimDecision(session, NOW), {
    claimable: false,
    deleteTarget: false,
    reason: "active-finalize-lease",
    deferUntil: NOW + 5_000,
  });
});

test("a stale finalize lease is resumable even after the original upload expiry", () => {
  assert.deepEqual(
    uploadFinalizeClaimDecision(
      {
        status: "finalizing",
        expiresAt: NOW - 5_000,
        finalizeLeaseExpiresAt: NOW,
      },
      NOW,
    ),
    {
      claimable: true,
      completed: false,
      reason: "resumable",
    },
  );
});

test("pending uploads cannot begin finalization after expiry", () => {
  assert.deepEqual(
    uploadFinalizeClaimDecision(
      { status: "pending", expiresAt: NOW, cleanupAt: NOW },
      NOW,
    ),
    {
      claimable: false,
      completed: false,
      reason: "expired",
    },
  );
});

test("cleanup never authorizes target deletion for completed sessions", () => {
  assert.deepEqual(
    uploadCleanupClaimDecision(
      {
        status: "completed",
        processingState: "ready",
        cleanupAt: NOW,
      },
      NOW,
    ),
    {
      claimable: true,
      deleteTarget: false,
      reason: "due",
      sourceStatus: "completed",
    },
  );
  assert.equal(
    uploadCleanupClaimDecision(
      {
        status: "cleaning",
        cleanupSourceStatus: "completed",
        cleanupLeaseExpiresAt: NOW,
        cleanupAt: NOW,
      },
      NOW,
    ).deleteTarget,
    false,
  );
});

test("cleanup defers a completed session while derivative work owns a live lease", () => {
  assert.deepEqual(
    uploadCleanupClaimDecision(
      {
        status: "completed",
        processingState: "processing",
        cleanupAt: NOW,
        derivativeLeaseExpiresAt: NOW + 9_000,
      },
      NOW,
    ),
    {
      claimable: false,
      deleteTarget: false,
      reason: "active-derivative-lease",
      deferUntil: NOW + 9_000,
    },
  );
});

test("retryable promoted sessions are retained until their retry window ends", () => {
  assert.deepEqual(
    uploadCleanupClaimDecision(
      {
        status: "retryable",
        cleanupAt: NOW,
        retryUntil: NOW + 20_000,
      },
      NOW,
    ),
    {
      claimable: false,
      deleteTarget: false,
      reason: "retry-window-active",
      deferUntil: NOW + 20_000,
    },
  );
  assert.equal(
    uploadCleanupClaimDecision(
      {
        status: "retryable",
        cleanupAt: NOW,
        retryUntil: NOW,
      },
      NOW,
    ).deleteTarget,
    true,
  );
});

test("homepage replacement fails closed during deletion and purge lifecycles", () => {
  assert.deepEqual(homepageUploadTargetDecision(null), {
    allowed: true,
    reason: "new-target",
  });
  assert.equal(
    homepageUploadTargetDecision({ deletedAt: NOW }).allowed,
    false,
  );
  for (const deletionState of ["recoverable", "purging", "restoring"]) {
    assert.equal(
      homepageUploadTargetDecision({ deletionState }).allowed,
      false,
    );
  }
  assert.equal(
    homepageUploadTargetDecision({ purgeClaimToken: "claim" }).allowed,
    false,
  );
  assert.deepEqual(homepageUploadTargetDecision({ active: false }), {
    allowed: true,
    reason: "active",
  });
});
