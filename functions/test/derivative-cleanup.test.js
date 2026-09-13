"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  cleanupGeneratedDerivativeObjects,
  cleanupTargets,
  derivativeProcessingReconciled,
} = require("../lib/derivative-cleanup");

test("derivative cleanup selects only generation-bound safe object targets", () => {
  assert.deepEqual(
    cleanupTargets([
      { storagePath: "albums/a/photos/p/previews/one.jpg", generation: "101" },
      { storagePath: "albums/a/photos/p/previews/two.webp", generation: "" },
      { storagePath: "../unsafe.jpg", generation: "102" },
      { storagePath: "albums/a/photos/p/previews/three.avif", generation: "not-a-generation" },
    ]),
    [
      {
        storagePath: "albums/a/photos/p/previews/one.jpg",
        generation: "101",
      },
    ],
  );
});

test("only a ready session with committed derivative ids suppresses failure cleanup", () => {
  assert.equal(
    derivativeProcessingReconciled({
      processingState: "ready",
      derivativeMediaIds: { jpeg: "media-jpeg" },
    }),
    true,
  );
  assert.equal(
    derivativeProcessingReconciled({
      processingState: "ready",
      derivativeMediaIds: null,
    }),
    false,
  );
  for (const processingState of [
    "processing",
    "failed",
    "superseded",
    undefined,
  ]) {
    assert.equal(
      derivativeProcessingReconciled({
        processingState,
        derivativeMediaIds: { jpeg: "media-jpeg" },
      }),
      false,
    );
  }
  assert.equal(derivativeProcessingReconciled(null), false);
});

test("derivative cleanup deletes every tracked object with a generation precondition", async () => {
  const calls = [];
  const bucket = {
    file(storagePath, options) {
      return {
        async delete(deleteOptions) {
          calls.push({ storagePath, options, deleteOptions });
          if (storagePath.endsWith("two.webp")) {
            throw new Error("synthetic cleanup failure");
          }
        },
      };
    },
  };

  const result = await cleanupGeneratedDerivativeObjects(bucket, [
    { storagePath: "albums/a/photos/p/previews/one.jpg", generation: "101" },
    { storagePath: "albums/a/photos/p/previews/two.webp", generation: "102" },
  ]);

  assert.deepEqual(result, { attempted: 2, failed: 1 });
  assert.deepEqual(calls, [
    {
      storagePath: "albums/a/photos/p/previews/one.jpg",
      options: { preconditionOpts: { ifGenerationMatch: "101" } },
      deleteOptions: { ignoreNotFound: true },
    },
    {
      storagePath: "albums/a/photos/p/previews/two.webp",
      options: { preconditionOpts: { ifGenerationMatch: "102" } },
      deleteOptions: { ignoreNotFound: true },
    },
  ]);
});
