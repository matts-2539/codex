"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  deletionClaimDecision,
  isClaimableDeletionJob,
  isDeletionLeaseStale,
  isStrictRetentionEligible,
  isTerminalDeletionStatus,
  restoreEligibility,
  retentionDecision,
  validateTargetPurgeClaim,
} = require("../lib/deletion-policy");

const DAY_MS = 24 * 60 * 60 * 1000;
const RETENTION_MS = 30 * DAY_MS;
const DELETED_AT = 1_000_000;
const ELIGIBLE_AT = DELETED_AT + RETENTION_MS;

test("strict retention eligibility never permits an early purge", () => {
  assert.equal(
    isStrictRetentionEligible({
      deletedAt: DELETED_AT,
      eligibleAt: ELIGIBLE_AT,
      nowMillis: ELIGIBLE_AT - 1,
      retentionMs: RETENTION_MS,
    }),
    false,
  );
  assert.equal(
    isStrictRetentionEligible({
      deletedAt: DELETED_AT,
      eligibleAt: ELIGIBLE_AT,
      nowMillis: ELIGIBLE_AT,
      retentionMs: RETENTION_MS,
    }),
    true,
  );
  assert.deepEqual(
    retentionDecision({
      deletedAt: DELETED_AT,
      eligibleAt: ELIGIBLE_AT + DAY_MS,
      nowMillis: ELIGIBLE_AT,
      retentionMs: RETENTION_MS,
    }),
    {
      eligible: false,
      reason: "job-not-yet-eligible",
      recoverableUntil: ELIGIBLE_AT,
    },
  );
  assert.equal(
    isStrictRetentionEligible({
      deletedAt: null,
      eligibleAt: ELIGIBLE_AT,
      nowMillis: ELIGIBLE_AT,
      retentionMs: RETENTION_MS,
    }),
    false,
  );
});

test("terminal deletion jobs are idempotent and never claimable", () => {
  for (const status of ["completed", "cancelled", "expired"]) {
    const job = { status, eligibleAt: ELIGIBLE_AT };
    assert.equal(isTerminalDeletionStatus(status), true);
    assert.equal(isClaimableDeletionJob(job, ELIGIBLE_AT), false);
    assert.deepEqual(deletionClaimDecision(job, ELIGIBLE_AT), {
      claimable: false,
      terminal: true,
      reason: "terminal",
    });
  }
});

test("waiting and failed jobs claim only after eligibility", () => {
  assert.deepEqual(
    deletionClaimDecision(
      { status: "waiting-retention", eligibleAt: ELIGIBLE_AT },
      ELIGIBLE_AT - 1,
    ),
    {
      claimable: false,
      terminal: false,
      reason: "waiting-retention",
    },
  );
  for (const status of ["waiting-retention", "queued", "failed"]) {
    assert.equal(
      isClaimableDeletionJob(
        { status, eligibleAt: ELIGIBLE_AT },
        ELIGIBLE_AT,
      ),
      true,
    );
  }
});

test("an active lease blocks duplicate work and a stale lease is retryable", () => {
  const active = {
    status: "running",
    eligibleAt: ELIGIBLE_AT,
    leaseExpiresAt: ELIGIBLE_AT + 1,
  };
  assert.equal(isDeletionLeaseStale(active, ELIGIBLE_AT), false);
  assert.deepEqual(deletionClaimDecision(active, ELIGIBLE_AT), {
    claimable: false,
    terminal: false,
    reason: "active-lease",
  });

  const stale = {
    ...active,
    leaseExpiresAt: ELIGIBLE_AT,
  };
  assert.equal(isDeletionLeaseStale(stale, ELIGIBLE_AT), true);
  assert.deepEqual(deletionClaimDecision(stale, ELIGIBLE_AT), {
    claimable: true,
    terminal: false,
    reason: "stale-lease",
  });
  assert.equal(
    isDeletionLeaseStale(
      { status: "running", eligibleAt: ELIGIBLE_AT },
      ELIGIBLE_AT,
    ),
    true,
  );
});

test("target purge validation requires an exact active per-attempt claim", () => {
  const claimToken = "claim-attempt-2";
  const job = {
    status: "running",
    eligibleAt: ELIGIBLE_AT,
    leaseExpiresAt: ELIGIBLE_AT + 60_000,
    claimToken,
  };
  const target = {
    deletedAt: DELETED_AT,
    deletionState: "purging",
    purgeJobId: "job-1",
    purgeClaimToken: claimToken,
  };
  assert.deepEqual(
    validateTargetPurgeClaim({
      jobId: "job-1",
      claimToken,
      job,
      target,
      nowMillis: ELIGIBLE_AT,
      retentionMs: RETENTION_MS,
    }),
    {
      valid: true,
      reason: "valid",
      recoverableUntil: ELIGIBLE_AT,
    },
  );

  assert.equal(
    validateTargetPurgeClaim({
      jobId: "job-1",
      claimToken: "stale-attempt-1",
      job,
      target,
      nowMillis: ELIGIBLE_AT,
      retentionMs: RETENTION_MS,
    }).reason,
    "claim-mismatch",
  );
  assert.equal(
    validateTargetPurgeClaim({
      jobId: "job-1",
      claimToken,
      job: { ...job, leaseExpiresAt: ELIGIBLE_AT },
      target,
      nowMillis: ELIGIBLE_AT,
      retentionMs: RETENTION_MS,
    }).reason,
    "inactive-lease",
  );
  assert.equal(
    validateTargetPurgeClaim({
      jobId: "job-1",
      claimToken,
      job: { ...job, status: "completed" },
      target,
      nowMillis: ELIGIBLE_AT,
      retentionMs: RETENTION_MS,
    }).reason,
    "job-not-running",
  );
});

test("restored, cancelled, and protected owner targets fail closed for purge", () => {
  const claimToken = "claim-attempt";
  const job = {
    status: "running",
    eligibleAt: ELIGIBLE_AT,
    leaseExpiresAt: ELIGIBLE_AT + 60_000,
    claimToken,
  };
  const target = {
    deletedAt: DELETED_AT,
    deletionState: "purging",
    purgeJobId: "job-1",
    purgeClaimToken: claimToken,
  };
  const validate = (nextJob, nextTarget) =>
    validateTargetPurgeClaim({
      jobId: "job-1",
      claimToken,
      job: nextJob,
      target: nextTarget,
      nowMillis: ELIGIBLE_AT,
      retentionMs: RETENTION_MS,
    });

  assert.equal(validate(job, { ...target, deletedAt: null }).valid, false);
  assert.equal(
    validate({ ...job, status: "cancelled" }, target).valid,
    false,
  );
  assert.equal(
    validate(job, { ...target, role: "owner" }).reason,
    "protected-owner",
  );
});

test("a stale attempt cannot delete after a retry rotates the claim token", () => {
  const retriedJob = {
    status: "running",
    eligibleAt: ELIGIBLE_AT,
    leaseExpiresAt: ELIGIBLE_AT + 60_000,
    claimToken: "attempt-2",
  };
  const retriedTarget = {
    deletedAt: DELETED_AT,
    deletionState: "purging",
    purgeJobId: "job-1",
    purgeClaimToken: "attempt-2",
  };
  const staleAttempt = validateTargetPurgeClaim({
    jobId: "job-1",
    claimToken: "attempt-1",
    job: retriedJob,
    target: retriedTarget,
    nowMillis: ELIGIBLE_AT,
    retentionMs: RETENTION_MS,
  });
  const currentAttempt = validateTargetPurgeClaim({
    jobId: "job-1",
    claimToken: "attempt-2",
    job: retriedJob,
    target: retriedTarget,
    nowMillis: ELIGIBLE_AT,
    retentionMs: RETENTION_MS,
  });
  assert.equal(staleAttempt.valid, false);
  assert.equal(staleAttempt.reason, "claim-mismatch");
  assert.equal(currentAttempt.valid, true);
});

test("restore is allowed only inside retention and before a purge claim", () => {
  const recoverableTarget = {
    deletedAt: DELETED_AT,
    deletionState: "recoverable",
  };
  assert.deepEqual(
    restoreEligibility({
      target: recoverableTarget,
      job: { status: "waiting-retention" },
      nowMillis: ELIGIBLE_AT - 1,
      retentionMs: RETENTION_MS,
    }),
    {
      restorable: true,
      idempotent: false,
      reason: "restorable",
      recoverableUntil: ELIGIBLE_AT,
    },
  );
  assert.equal(
    restoreEligibility({
      target: recoverableTarget,
      job: { status: "cancelled" },
      nowMillis: ELIGIBLE_AT - 1,
      retentionMs: RETENTION_MS,
    }).restorable,
    true,
  );
  assert.equal(
    restoreEligibility({
      target: { ...recoverableTarget, deletionState: "purging" },
      job: { status: "running" },
      nowMillis: ELIGIBLE_AT - 1,
      retentionMs: RETENTION_MS,
    }).reason,
    "purge-in-progress",
  );
  assert.equal(
    restoreEligibility({
      target: recoverableTarget,
      job: { status: "completed" },
      nowMillis: ELIGIBLE_AT - 1,
      retentionMs: RETENTION_MS,
    }).reason,
    "terminal-purge",
  );
  assert.equal(
    restoreEligibility({
      target: recoverableTarget,
      job: { status: "waiting-retention" },
      nowMillis: ELIGIBLE_AT,
      retentionMs: RETENTION_MS,
    }).reason,
    "retention-expired",
  );
  assert.deepEqual(
    restoreEligibility({
      target: { ...recoverableTarget, deletedAt: null },
      job: { status: "cancelled" },
      nowMillis: ELIGIBLE_AT - 1,
      retentionMs: RETENTION_MS,
    }),
    {
      restorable: false,
      idempotent: true,
      reason: "already-active",
      recoverableUntil: null,
    },
  );
});
