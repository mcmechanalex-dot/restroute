import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const USERNAME = "alex";
const PASSWORD_SHA256 = "2a11c1ad22a75689768a31c426ff11e0e981eb27faf1ecb56ddeca663c1db51f";
const SECRET = "rr-owner-desk-7c1e9a4b6d28f0";
const MONTH = 30 * 24 * 60 * 60 * 1000;

function same(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function sign(expires: number) {
  return createHmac("sha256", SECRET).update(`${USERNAME}.${expires}`).digest("hex");
}

export function ownerLogin(username: string, password: string, stay: boolean) {
  const nameOk = same(username.trim().toLowerCase(), USERNAME);
  const passOk = same(createHash("sha256").update(password).digest("hex"), PASSWORD_SHA256);
  if (!nameOk || !passOk) return { ok: false as const };
  const expires = Date.now() + (stay ? MONTH : 12 * 60 * 60 * 1000);
  return { ok: true as const, token: `${expires}.${sign(expires)}`, expires };
}

export function ownerTokenOk(token: string) {
  const [expiresText, mac] = token.split(".");
  const expires = Number(expiresText);
  if (!mac || !Number.isFinite(expires) || expires < Date.now()) return false;
  const expected = sign(expires);
  return same(mac, expected);
}
