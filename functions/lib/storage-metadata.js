"use strict";

function privateCopyOptions(sourceMetadata = {}) {
  const contentType =
    typeof sourceMetadata.contentType === "string" &&
    sourceMetadata.contentType.startsWith("image/")
      ? sourceMetadata.contentType
      : "image/jpeg";
  return {
    contentType,
    cacheControl: "private, max-age=0, no-store",
    // Explicitly replace custom metadata so a legacy Firebase bearer token
    // cannot survive a server-side copy into a revocable v2 object.
    metadata: {},
    preconditionOpts: { ifGenerationMatch: 0 },
  };
}

function hasFirebaseDownloadToken(metadata = {}) {
  const custom =
    metadata.metadata && typeof metadata.metadata === "object"
      ? metadata.metadata
      : {};
  return Object.entries(custom).some(
    ([key, value]) =>
      key.toLowerCase() === "firebasestoragedownloadtokens" &&
      typeof value === "string" &&
      value.trim().length > 0,
  );
}

module.exports = {
  hasFirebaseDownloadToken,
  privateCopyOptions,
};
