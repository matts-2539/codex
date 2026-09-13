"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  SCRYPT_VERSION,
  createPasscodeRecord,
  legacyPasscodeHash,
  passcodeVerificationStillCurrent,
  verifyPasscodeRecord,
} = require("../lib/passcodes");

test("new passcodes use versioned native scrypt and verify", async () => {
  const record = await createPasscodeRecord("correct horse battery staple");
  assert.equal(record.passcodeHashVersion, SCRYPT_VERSION);
  assert.equal((await verifyPasscodeRecord("correct horse battery staple", record)).valid, true);
  assert.equal((await verifyPasscodeRecord("wrong passcode", record)).valid, false);
});

test("legacy salted SHA-256 passcodes verify and request rehash", async () => {
  const salt = "legacy-salt";
  const record = {
    passcodeSalt: salt,
    passcodeHash: legacyPasscodeHash("legacy-code", salt),
  };
  assert.deepEqual(await verifyPasscodeRecord("legacy-code", record), {
    valid: true,
    needsRehash: true,
  });
  assert.equal((await verifyPasscodeRecord("other-code", record)).valid, false);
});

test("malformed passcode records fail closed", async () => {
  assert.deepEqual(await verifyPasscodeRecord("anything", {}), {
    valid: false,
    needsRehash: false,
  });
  assert.equal(
    (
      await verifyPasscodeRecord("anything", {
        passcodeHashVersion: SCRYPT_VERSION,
        passcodeSalt: "salt",
        passcodeHash: "00",
        passcodeParams: { cost: 1, blockSize: 1, parallelization: 99, keyLength: 1 },
      })
    ).valid,
    false,
  );
});

test("passcode authorization requires the exact active verifier observed before KDF work", () => {
  const observed = {
    active: true,
    passcodeHashVersion: SCRYPT_VERSION,
    passcodeHash: "abc123",
    passcodeSalt: "salt",
    passcodeParams: {
      cost: 16384,
      blockSize: 8,
      parallelization: 1,
      keyLength: 32,
    },
    label: "Original label",
  };

  assert.equal(
    passcodeVerificationStillCurrent(observed, {
      ...observed,
      label: "A harmless concurrent label update",
    }),
    true,
  );
  assert.equal(
    passcodeVerificationStillCurrent(observed, {
      ...observed,
      active: false,
    }),
    false,
  );
  assert.equal(passcodeVerificationStillCurrent(observed, null), false);
  for (const patch of [
    { passcodeHash: "replacement-hash" },
    { passcodeSalt: "replacement-salt" },
    { passcodeHashVersion: "replacement-version" },
    {
      passcodeParams: {
        ...observed.passcodeParams,
        cost: 32768,
      },
    },
  ]) {
    assert.equal(
      passcodeVerificationStillCurrent(observed, {
        ...observed,
        ...patch,
      }),
      false,
    );
  }
});
