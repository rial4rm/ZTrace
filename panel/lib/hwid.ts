import crypto from "crypto";

/** Regex that matches a valid HWID hash: 64 hex chars */
const HWID_HASH_REGEX = /^[a-f0-9]{64}$/i;

/** Validate that a string looks like a 256-bit hex hash */
export function isValidHwidHash(hash: string): boolean {
  return HWID_HASH_REGEX.test(hash);
}

/** Constant-time comparison of two HWID hashes */
export function compareHwid(a: string, b: string): boolean {
  if (!isValidHwidHash(a) || !isValidHwidHash(b)) return false;
  try {
    return crypto.timingSafeEqual(
      Buffer.from(a.toLowerCase(), "hex"),
      Buffer.from(b.toLowerCase(), "hex")
    );
  } catch {
    return false;
  }
}
