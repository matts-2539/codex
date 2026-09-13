"use strict";

const MAX_INPUT_PIXELS = 80_000_000;
const HEIC_CONTENT_TYPES = new Set(["image/heic", "image/heif"]);
let defaultHeicDecoder;

function isHeicContentType(contentType) {
  return (
    typeof contentType === "string" &&
    HEIC_CONTENT_TYPES.has(contentType.trim().toLowerCase())
  );
}

function sharpInputOptions() {
  return {
    failOn: "error",
    limitInputPixels: MAX_INPUT_PIXELS,
  };
}

async function buildImageSource(bytes, contentType, options = {}) {
  if (!Buffer.isBuffer(bytes)) {
    throw new TypeError("Image bytes must be provided as a Buffer.");
  }
  if (!isHeicContentType(contentType)) {
    return {
      input: bytes,
      options: sharpInputOptions(),
      decodedHeic: false,
    };
  }

  // Loading libheif initializes a sizeable WASM bundle. Keep that cost out of
  // unrelated public/admin callable cold starts and ordinary JPEG uploads.
  const decoder =
    options.decoder ||
    (defaultHeicDecoder ??= require("heic-decode"));
  const decoded = await decoder({ buffer: bytes });
  const width = Number(decoded?.width);
  const height = Number(decoded?.height);
  const pixels = width * height;
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1 ||
    !Number.isSafeInteger(pixels) ||
    pixels > MAX_INPUT_PIXELS
  ) {
    throw new Error("The HEIC image dimensions exceed the supported limit.");
  }
  if (
    !ArrayBuffer.isView(decoded?.data) ||
    decoded.data.BYTES_PER_ELEMENT !== 1 ||
    decoded.data.byteLength !== pixels * 4
  ) {
    throw new Error("The HEIC decoder returned invalid RGBA image data.");
  }

  return {
    input: Buffer.from(
      decoded.data.buffer,
      decoded.data.byteOffset,
      decoded.data.byteLength,
    ),
    options: {
      ...sharpInputOptions(),
      raw: { width, height, channels: 4 },
    },
    width,
    height,
    decodedHeic: true,
  };
}

module.exports = {
  MAX_INPUT_PIXELS,
  buildImageSource,
  isHeicContentType,
  sharpInputOptions,
};
