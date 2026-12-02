import crypto from "crypto";

function getTokenSecret(): string {
  const secret = process.env.TOKEN_SECRET;
  if (!secret || secret.trim().length < 32) {
    throw new Error("TOKEN_SECRET is missing or too short. Set a strong TOKEN_SECRET in your environment.");
  }
  return secret;
}

/**
 * Generate a raw random token and its SHA-256 hash.
 * The raw token is sent to the client; only the hash is stored in the DB.
 */
export function generateClientToken(): { raw: string; hash: string } {
  const raw  = crypto.randomBytes(32).toString("hex");
  const hash = hashToken(raw);
  return { raw, hash };
}

/** Hash a raw token with SHA-256 */
export function hashToken(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

export interface DownloadTokenPayload {
  licenseId: string;
  userId:    string;
  iat:       number;
  exp:       number;
  jti:       string;
}

/**
 * Generate a short-lived signed download token (HMAC-SHA256).
 * Returns an opaque token string valid for `ttlMs` milliseconds.
 */
export function generateDownloadToken(
  payload: Omit<DownloadTokenPayload, "exp" | "iat" | "jti">,
  ttlMs = 10 * 60 * 1000
): string {
  const now = Date.now();
  const full: DownloadTokenPayload = {
    ...payload,
    iat: now,
    exp: now + ttlMs,
    jti: crypto.randomBytes(16).toString("hex"),
  };
  const data = JSON.stringify(full);
  const sig  = crypto
    .createHmac("sha256", getTokenSecret())
    .update(data)
    .digest("hex");
  return Buffer.from(JSON.stringify({ data, sig })).toString("base64url");
}

/** Alias used by dashboard page */
export const createDownloadToken = generateDownloadToken;

/**
 * Verify a download token; returns the typed payload.
 * Throws if the token is invalid or expired.
 */
export function verifyDownloadToken(token: string): DownloadTokenPayload {
  let parsed: { data: string; sig: string };
  try {
    parsed = JSON.parse(Buffer.from(token, "base64url").toString());
  } catch {
    throw new Error("Malformed token");
  }
  const expected = crypto
    .createHmac("sha256", getTokenSecret())
    .update(parsed.data)
    .digest("hex");
  if (!crypto.timingSafeEqual(Buffer.from(parsed.sig, "hex"), Buffer.from(expected, "hex"))) {
    throw new Error("Invalid token signature");
  }
  const payload = JSON.parse(parsed.data) as DownloadTokenPayload;
  if (!payload || typeof payload !== "object") throw new Error("Invalid token payload");
  if (typeof payload.licenseId !== "string" || payload.licenseId.length < 4) throw new Error("Invalid licenseId");
  if (typeof payload.userId !== "string" || payload.userId.length < 4) throw new Error("Invalid userId");
  if (typeof payload.iat !== "number" || !Number.isFinite(payload.iat)) throw new Error("Invalid iat");
  if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) throw new Error("Invalid exp");
  if (typeof payload.jti !== "string" || payload.jti.length < 16) throw new Error("Invalid jti");
  if (payload.exp < Date.now()) throw new Error("Token expired");
  return payload;
}
