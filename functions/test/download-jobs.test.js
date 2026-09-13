"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {
  downloadJobClaimDecision,
  downloadJobClaimStillOwned,
} = require("../lib/download-jobs");

const NOW = 10_000;

test("queued, failed, and stale-running download jobs are claimable", () => {
  assert.equal(downloadJobClaimDecision({ status: "queued" }, NOW).claimable, true);
  assert.equal(downloadJobClaimDecision({ status: "failed" }, NOW).claimable, true);
  assert.equal(
    downloadJobClaimDecision(
      {
        status: "running",
        claimToken: "old",
        leaseExpiresAt: { toMillis: () => NOW - 1 },
      },
      NOW,
    ).reason,
    "stale-lease",
  );
});

test("a live lease prevents duplicate processing and terminal jobs stay terminal", () => {
  assert.equal(
    downloadJobClaimDecision(
      {
        status: "running",
        claimToken: "active",
        leaseExpiresAt: { toMillis: () => NOW + 1 },
      },
      NOW,
    ).reason,
    "active-lease",
  );
  assert.equal(
    downloadJobClaimDecision({ status: "completed" }, NOW).terminal,
    true,
  );
});

test("only the active claim token owns running-job updates", () => {
  const job = { status: "running", claimToken: "winner" };
  assert.equal(downloadJobClaimStillOwned(job, "winner"), true);
  assert.equal(downloadJobClaimStillOwned(job, "loser"), false);
  assert.equal(
    downloadJobClaimStillOwned({ ...job, status: "failed" }, "winner"),
    false,
  );
});
