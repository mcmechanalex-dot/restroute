import { importPKCS8, SignJWT } from "jose";
import { env } from "@/lib/env.server";

type Cached = { token: string; exp: number };

const cache = globalThis as typeof globalThis & { __restrouteAppleMaps?: Cached };

function privateKeyPem() {
  const raw = env("APPLE_PRIVATE_KEY");
  if (!raw) return null;
  const pem = raw.includes("BEGIN PRIVATE KEY") ? raw : `-----BEGIN PRIVATE KEY-----\n${raw}\n-----END PRIVATE KEY-----`;
  return pem.replace(/\\n/g, "\n");
}

export function appleMapsConfigured() {
  return Boolean(env("APPLE_MAPS_TOKEN") || (env("APPLE_TEAM_ID") && env("APPLE_KEY_ID") && privateKeyPem()));
}

/** A fresh Apple Maps access token, or a pasted APPLE_MAPS_TOKEN if that is all that is set. */
export async function appleMapsToken(): Promise<string | null> {
  const pasted = env("APPLE_MAPS_TOKEN");
  if (pasted) return pasted;
  const teamId = env("APPLE_TEAM_ID");
  const keyId = env("APPLE_KEY_ID");
  const pem = privateKeyPem();
  if (!teamId || !keyId || !pem) return null;
  const now = Date.now();
  if (cache.__restrouteAppleMaps && cache.__restrouteAppleMaps.exp > now + 60_000) return cache.__restrouteAppleMaps.token;
  const key = await importPKCS8(pem, "ES256");
  const issued = Math.floor(now / 1000);
  const developer = await new SignJWT({ scope: "server_api" })
    .setProtectedHeader({ alg: "ES256", kid: keyId, typ: "JWT" })
    .setIssuer(teamId)
    .setIssuedAt(issued)
    .setExpirationTime(issued + 30 * 60)
    .sign(key);
  const response = await fetch("https://maps-api.apple.com/v1/token", {
    headers: { Authorization: `Bearer ${developer}` },
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) return null;
  const body = (await response.json()) as { accessToken?: string; token?: string; expiresInSeconds?: number; expiresIn?: number };
  const token = body.accessToken || body.token;
  if (!token) return null;
  const seconds = body.expiresInSeconds || body.expiresIn || 1800;
  cache.__restrouteAppleMaps = { token, exp: now + seconds * 1000 };
  return token;
}
