"use strict";

const crypto = require("crypto");

class InputError extends Error {
  constructor(message, field = "") {
    super(message);
    this.name = "InputError";
    this.field = field;
  }
}

const ID_PATTERN = /^[A-Za-z0-9_-]+$/;
const STORAGE_SEGMENT_PATTERN = /^[^/\\\u0000-\u001f\u007f]+$/;

function objectInput(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new InputError("A request object is required.");
  }
  return value;
}

function stringInput(value, field, options = {}) {
  const {
    min = 0,
    max = 256,
    trim = true,
    required = true,
    pattern,
  } = options;
  if (value === undefined || value === null) {
    if (!required) return "";
    throw new InputError(`${field} is required.`, field);
  }
  if (typeof value !== "string") {
    throw new InputError(`${field} must be a string.`, field);
  }
  const result = trim ? value.trim() : value;
  if (result.length < min || result.length > max) {
    throw new InputError(`${field} must be between ${min} and ${max} characters.`, field);
  }
  if (pattern && !pattern.test(result)) {
    throw new InputError(`${field} has an invalid format.`, field);
  }
  return result;
}

function optionalString(value, field, max = 512) {
  if (value === undefined || value === null || value === "") return "";
  return stringInput(value, field, { max, required: false });
}

function idInput(value, field = "id") {
  return stringInput(value, field, {
    min: 1,
    max: 128,
    pattern: ID_PATTERN,
  });
}

function booleanInput(value, field, defaultValue = false) {
  if (value === undefined) return defaultValue;
  if (typeof value !== "boolean") {
    throw new InputError(`${field} must be a boolean.`, field);
  }
  return value;
}

function numberInput(value, field, options = {}) {
  const { min = Number.MIN_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER, integer = false } = options;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new InputError(`${field} must be a finite number.`, field);
  }
  if (integer && !Number.isInteger(value)) {
    throw new InputError(`${field} must be an integer.`, field);
  }
  if (value < min || value > max) {
    throw new InputError(`${field} must be between ${min} and ${max}.`, field);
  }
  return value;
}

function enumInput(value, field, allowed) {
  if (!allowed.includes(value)) {
    throw new InputError(`${field} must be one of: ${allowed.join(", ")}.`, field);
  }
  return value;
}

function idArrayInput(value, field, options = {}) {
  const { max = 250, optional = true } = options;
  if (value === undefined && optional) return [];
  if (!Array.isArray(value)) {
    throw new InputError(`${field} must be an array.`, field);
  }
  if (value.length > max) {
    throw new InputError(`${field} may contain at most ${max} items.`, field);
  }
  return [...new Set(value.map((item) => idInput(item, field)))];
}

function normalizeEmail(value) {
  const email = stringInput(value, "email", { min: 3, max: 254 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new InputError("email has an invalid format.", "email");
  }
  return email;
}

function safeFilename(value, fallback = "download") {
  const source = typeof value === "string" && value.trim() ? value.trim() : fallback;
  return source
    .normalize("NFKC")
    .replace(/["'`\\\r\n\u0000-\u001f\u007f]/g, "_")
    .replace(/[/:]+/g, "-")
    .replace(/\s+/g, " ")
    .slice(0, 180) || fallback;
}

function isExactPhotoStoragePath(albumId, photoId, storagePath, kind) {
  if (typeof storagePath !== "string" || storagePath.length > 1024) return false;
  const expectedPrefix = `albums/${albumId}/photos/${photoId}/${kind}/`;
  if (!storagePath.startsWith(expectedPrefix)) return false;
  const remainder = storagePath.slice(expectedPrefix.length);
  return (
    remainder.length > 0 &&
    remainder.length <= 255 &&
    STORAGE_SEGMENT_PATTERN.test(remainder) &&
    !remainder.includes("..")
  );
}

function isExactCoverStoragePath(albumId, storagePath) {
  if (typeof storagePath !== "string" || storagePath.length > 1024) return false;
  const expectedPrefix = `albums/${albumId}/covers/`;
  const remainder = storagePath.startsWith(expectedPrefix) ? storagePath.slice(expectedPrefix.length) : "";
  return (
    remainder.length > 0 &&
    remainder.length <= 255 &&
    STORAGE_SEGMENT_PATTERN.test(remainder) &&
    !remainder.includes("..")
  );
}

function hashKey(value) {
  return crypto.createHash("sha256").update(String(value)).digest("hex");
}

function validateCursor(value) {
  if (value === undefined || value === null || value === "") return "";
  return idInput(value, "cursor");
}

function clientAddressFromRawRequest(rawRequest) {
  const value = typeof rawRequest?.ip === "string" ? rawRequest.ip.trim() : "";
  if (!value || value.length > 128 || !/^[A-Fa-f0-9:.]+$/.test(value)) return "unknown";
  return value;
}

module.exports = {
  InputError,
  booleanInput,
  clientAddressFromRawRequest,
  enumInput,
  hashKey,
  idArrayInput,
  idInput,
  isExactCoverStoragePath,
  isExactPhotoStoragePath,
  normalizeEmail,
  numberInput,
  objectInput,
  optionalString,
  safeFilename,
  stringInput,
  validateCursor,
};
