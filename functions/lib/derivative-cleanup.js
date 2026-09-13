"use strict";

function cleanupTargets(derivatives) {
  if (!Array.isArray(derivatives)) return [];
  return derivatives.flatMap((derivative) => {
    const storagePath =
      typeof derivative?.storagePath === "string"
        ? derivative.storagePath
        : "";
    const generation =
      typeof derivative?.generation === "string"
        ? derivative.generation
        : "";
    if (
      !storagePath ||
      storagePath.startsWith("/") ||
      storagePath.includes("\\") ||
      storagePath.includes("..") ||
      !/^\d+$/u.test(generation)
    ) {
      return [];
    }
    return [{ storagePath, generation }];
  });
}

function derivativeProcessingReconciled(session) {
  return Boolean(
    session &&
      session.processingState === "ready" &&
      session.derivativeMediaIds &&
      typeof session.derivativeMediaIds === "object",
  );
}

async function cleanupGeneratedDerivativeObjects(bucket, derivatives) {
  const targets = cleanupTargets(derivatives);
  const results = await Promise.allSettled(
    targets.map(async ({ storagePath, generation }) => {
      await bucket
        .file(storagePath, {
          preconditionOpts: { ifGenerationMatch: generation },
        })
        .delete({ ignoreNotFound: true });
    }),
  );
  return {
    attempted: targets.length,
    failed: results.filter((result) => result.status === "rejected").length,
  };
}

module.exports = {
  cleanupGeneratedDerivativeObjects,
  cleanupTargets,
  derivativeProcessingReconciled,
};
