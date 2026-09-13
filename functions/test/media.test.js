"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  MAX_INPUT_PIXELS,
  buildImageSource,
  isHeicContentType,
} = require("../lib/media");

test("HEIC content-type detection is exact and case-insensitive", () => {
  assert.equal(isHeicContentType("image/heic"), true);
  assert.equal(isHeicContentType(" IMAGE/HEIF "), true);
  assert.equal(isHeicContentType("image/jpeg"), false);
  assert.equal(isHeicContentType("image/heic; charset=binary"), false);
});

test("ordinary image bytes remain a bounded Sharp input", async () => {
  const bytes = Buffer.from("image");
  const source = await buildImageSource(bytes, "image/jpeg");
  assert.equal(source.input, bytes);
  assert.equal(source.decodedHeic, false);
  assert.equal(source.options.limitInputPixels, MAX_INPUT_PIXELS);
});

test("HEIC bytes are decoded into an exact RGBA Sharp input", async () => {
  const pixels = new Uint8ClampedArray([
    255, 0, 0, 255,
    0, 255, 0, 255,
  ]);
  const source = await buildImageSource(Buffer.from("heic"), "image/heic", {
    decoder: async () => ({ width: 2, height: 1, data: pixels }),
  });
  assert.equal(source.decodedHeic, true);
  assert.equal(source.width, 2);
  assert.equal(source.height, 1);
  assert.deepEqual(source.options.raw, { width: 2, height: 1, channels: 4 });
  assert.deepEqual([...source.input], [...pixels]);
});

test("HEIC decode rejects excessive dimensions and malformed pixel data", async () => {
  await assert.rejects(
    buildImageSource(Buffer.from("heic"), "image/heif", {
      decoder: async () => ({
        width: MAX_INPUT_PIXELS + 1,
        height: 1,
        data: new Uint8ClampedArray(4),
      }),
    }),
    /dimensions/,
  );
  await assert.rejects(
    buildImageSource(Buffer.from("heic"), "image/heic", {
      decoder: async () => ({
        width: 2,
        height: 2,
        data: new Uint8ClampedArray(4),
      }),
    }),
    /RGBA/,
  );
});
