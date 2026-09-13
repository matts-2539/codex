"use strict";

const SITE_CONTENT_SIZE_BOUNDS = Object.freeze({
  heroTitleSizeDesktop: Object.freeze([3, 8.5]),
  heroTitleSizeMobile: Object.freeze([2, 5.5]),
  aboutTitleSizeDesktop: Object.freeze([1.8, 5.5]),
  aboutTitleSizeMobile: Object.freeze([1.6, 4]),
});

function titleSizeDecision(field, input) {
  const bounds = SITE_CONTENT_SIZE_BOUNDS[field];
  if (!bounds) {
    return { valid: false, reason: "unsupported-field" };
  }
  if (typeof input !== "string") {
    return {
      valid: false,
      reason: "not-a-string",
      minimum: bounds[0],
      maximum: bounds[1],
    };
  }
  const value = input.trim();
  if (value.length > 8 || !/^\d+(?:\.\d+)?$/u.test(value)) {
    return {
      valid: false,
      reason: "invalid-format",
      minimum: bounds[0],
      maximum: bounds[1],
    };
  }
  const numericValue = Number(value);
  if (
    !Number.isFinite(numericValue) ||
    numericValue < bounds[0] ||
    numericValue > bounds[1]
  ) {
    return {
      valid: false,
      reason: "out-of-range",
      minimum: bounds[0],
      maximum: bounds[1],
    };
  }
  return {
    valid: true,
    reason: "valid",
    value: String(numericValue),
    minimum: bounds[0],
    maximum: bounds[1],
  };
}

module.exports = {
  SITE_CONTENT_SIZE_BOUNDS,
  titleSizeDecision,
};
