"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { titleSizeDecision } = require("../lib/site-content");

test("title sizes accept their documented inclusive rem bounds", () => {
  assert.deepEqual(
    titleSizeDecision("heroTitleSizeDesktop", "3.0"),
    {
      valid: true,
      reason: "valid",
      value: "3",
      minimum: 3,
      maximum: 8.5,
    },
  );
  assert.equal(
    titleSizeDecision("heroTitleSizeDesktop", "8.5").valid,
    true,
  );
  assert.equal(
    titleSizeDecision("aboutTitleSizeMobile", "1.6").valid,
    true,
  );
  assert.equal(
    titleSizeDecision("aboutTitleSizeMobile", "4").valid,
    true,
  );
});

test("title sizes reject values outside the UI contract", () => {
  assert.equal(
    titleSizeDecision("heroTitleSizeDesktop", "2.9").reason,
    "out-of-range",
  );
  assert.equal(
    titleSizeDecision("aboutTitleSizeMobile", "4.1").reason,
    "out-of-range",
  );
  assert.equal(
    titleSizeDecision("unknown", "4").reason,
    "unsupported-field",
  );
});

test("title sizes reject CSS units, expressions, and non-string input", () => {
  for (const input of ["3rem", "calc(8rem)", "3; color:red", "NaN", ""]) {
    assert.equal(
      titleSizeDecision("heroTitleSizeDesktop", input).valid,
      false,
    );
  }
  assert.equal(
    titleSizeDecision("heroTitleSizeDesktop", 3).reason,
    "not-a-string",
  );
});
