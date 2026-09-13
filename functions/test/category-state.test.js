"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {
  categoryAcceptsReferences,
  categoryDeletionClaimDecision,
} = require("../lib/category-state");

test("only active categories accept album and managed-user references", () => {
  assert.equal(categoryAcceptsReferences({ name: "Live" }), true);
  assert.equal(
    categoryAcceptsReferences({
      name: "Deleting",
      deletionState: "deleting",
    }),
    false,
  );
  assert.equal(
    categoryAcceptsReferences({
      name: "Deleted",
      deletedAt: new Date(),
    }),
    false,
  );
  assert.equal(
    categoryAcceptsReferences({
      name: "Deleted marker",
      deletionState: "deleted",
    }),
    false,
  );
  assert.equal(categoryAcceptsReferences(null), false);
});

test("category deletion claims are retryable only after their lease expires", () => {
  const currentTime = 1_000;
  assert.deepEqual(
    categoryDeletionClaimDecision(null, currentTime),
    { claimable: false, status: "not-found" },
  );
  assert.deepEqual(
    categoryDeletionClaimDecision(
      { deletedAt: new Date(500) },
      currentTime,
    ),
    { claimable: false, status: "already-deleted" },
  );
  assert.deepEqual(
    categoryDeletionClaimDecision(
      {
        deletionState: "deleting",
        deletionLeaseExpiresAt: 1_001,
      },
      currentTime,
    ),
    { claimable: false, status: "active-claim" },
  );
  assert.deepEqual(
    categoryDeletionClaimDecision(
      {
        deletionState: "deleting",
        deletionLeaseExpiresAt: 999,
      },
      currentTime,
    ),
    { claimable: true, status: "stale-claim" },
  );
  assert.deepEqual(
    categoryDeletionClaimDecision({}, currentTime),
    { claimable: true, status: "active" },
  );
});
