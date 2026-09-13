"use strict";

const crypto = require("crypto");
const { promisify } = require("util");

const scryptAsync = promisify(crypto.scrypt);
const SCRYPT_VERSION = "scrypt-v1";
const DEFAULT_SCRYPT_PARAMS = Object.freeze({
  cost: 16384,
  blockSize: 8,
  parallelization: 1,
  keyLength: 32,
});

function safeBufferEqual(left, right) {
  try {
    const leftBuffer = Buffer.isBuffer(left) ? left : Buffer.from(String(left), "hex");
    const rightBuffer = Buffer.isBuffer(right) ? right : Buffer.from(String(right), "hex");
    return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
  } catch {
    return false;
  }
}

function legacyPasscodeHash(passcode, salt) {
  return crypto.createHash("sha256").update(`${salt}:${passcode}`).digest("hex");
}

function safeScryptParams(value = {}) {
  const cost = Number(value.cost);
  const blockSize = Number(value.blockSize);
  const parallelization = Number(value.parallelization);
  const keyLength = Number(value.keyLength);
  const validCost = Number.isInteger(cost) && cost >= 4096 && cost <= 65536 && (cost & (cost - 1)) === 0;
  const validBlock = Number.isInteger(blockSize) && blockSize >= 8 && blockSize <= 16;
  const validParallel = Number.isInteger(parallelization) && parallelization >= 1 && parallelization <= 4;
  const validLength = Number.isInteger(keyLength) && keyLength >= 32 && keyLength <= 64;
  if (!validCost || !validBlock || !validParallel || !validLength) return null;
  return { cost, blockSize, parallelization, keyLength };
}

async function deriveScrypt(passcode, salt, params = DEFAULT_SCRYPT_PARAMS) {
  const checked = safeScryptParams(params);
  if (!checked) throw new Error("Unsupported scrypt parameters.");
  return scryptAsync(passcode, salt, checked.keyLength, {
    N: checked.cost,
    r: checked.blockSize,
    p: checked.parallelization,
    maxmem: 128 * 1024 * 1024,
  });
}

async function createPasscodeRecord(passcode) {
  const salt = crypto.randomBytes(24).toString("base64url");
  const derived = await deriveScrypt(passcode, salt, DEFAULT_SCRYPT_PARAMS);
  return {
    passcodeHashVersion: SCRYPT_VERSION,
    passcodeHash: derived.toString("hex"),
    passcodeSalt: salt,
    passcodeParams: { ...DEFAULT_SCRYPT_PARAMS },
  };
}

async function verifyPasscodeRecord(passcode, record) {
  if (!record || typeof record.passcodeHash !== "string" || typeof record.passcodeSalt !== "string") {
    return { valid: false, needsRehash: false };
  }

  if (record.passcodeHashVersion === SCRYPT_VERSION) {
    const params = safeScryptParams(record.passcodeParams);
    if (!params) return { valid: false, needsRehash: false };
    const derived = await deriveScrypt(passcode, record.passcodeSalt, params);
    return {
      valid: safeBufferEqual(derived, record.passcodeHash),
      needsRehash:
        params.cost !== DEFAULT_SCRYPT_PARAMS.cost ||
        params.blockSize !== DEFAULT_SCRYPT_PARAMS.blockSize ||
        params.parallelization !== DEFAULT_SCRYPT_PARAMS.parallelization ||
        params.keyLength !== DEFAULT_SCRYPT_PARAMS.keyLength,
    };
  }

  const candidate = legacyPasscodeHash(passcode, record.passcodeSalt);
  return {
    valid: safeBufferEqual(candidate, record.passcodeHash),
    needsRehash: safeBufferEqual(candidate, record.passcodeHash),
  };
}

function passcodeVerificationStillCurrent(observed, current) {
  if (
    !observed ||
    !current ||
    observed.active !== true ||
    current.active !== true
  ) {
    return false;
  }

  const observedParams = observed.passcodeParams || {};
  const currentParams = current.passcodeParams || {};
  return (
    observed.passcodeHash === current.passcodeHash &&
    observed.passcodeSalt === current.passcodeSalt &&
    (observed.passcodeHashVersion || "") ===
      (current.passcodeHashVersion || "") &&
    ["cost", "blockSize", "parallelization", "keyLength"].every(
      (field) => observedParams[field] === currentParams[field],
    )
  );
}

module.exports = {
  DEFAULT_SCRYPT_PARAMS,
  SCRYPT_VERSION,
  createPasscodeRecord,
  legacyPasscodeHash,
  passcodeVerificationStillCurrent,
  safeBufferEqual,
  safeScryptParams,
  verifyPasscodeRecord,
};
