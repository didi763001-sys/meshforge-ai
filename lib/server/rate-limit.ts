import "server-only";

import { getRedis } from "./redis";

/**
 * Limitation de requêtes par fenêtre fixe.
 *  - durable: true  → compteur partagé dans Redis (indispensable sur Vercel, où chaque
 *                     instance serverless a sa propre mémoire). Sans Redis : repli en mémoire.
 *  - durable: false → compteur en mémoire seulement (pour les requêtes fréquentes et peu
 *                     coûteuses, comme le suivi d'état, afin d'économiser les appels Redis).
 */

export interface RateLimitResult {
  ok: boolean;
  /** Secondes avant de pouvoir réessayer. */
  retryAfter: number;
}

const memory = new Map<string, { count: number; resetAt: number }>();

function memoryLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  let entry = memory.get(key);
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + windowMs };
    memory.set(key, entry);
  }
  entry.count++;
  if (memory.size > 10_000) {
    for (const [k, v] of memory) if (v.resetAt <= now) memory.delete(k);
  }
  return entry.count > limit ? { ok: false, retryAfter: Math.ceil((entry.resetAt - now) / 1000) } : { ok: true, retryAfter: 0 };
}

// Incrément + expiration atomiques ; renvoie [compteur, ms restantes].
const INCR_WINDOW = `
local c = redis.call('INCR', KEYS[1])
if c == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
local ttl = redis.call('PTTL', KEYS[1])
return {c, ttl}
`;

export async function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
  { durable = true }: { durable?: boolean } = {},
): Promise<RateLimitResult> {
  const redis = durable ? getRedis() : null;
  if (!redis) return memoryLimit(key, limit, windowMs);

  try {
    const [count, ttl] = await redis.eval<[number], [number, number]>(INCR_WINDOW, [`mf:rl:${key}`], [windowMs]);
    return count > limit ? { ok: false, retryAfter: Math.max(1, Math.ceil(ttl / 1000)) } : { ok: true, retryAfter: 0 };
  } catch (err) {
    // Redis indisponible : on ne bloque pas tout le site, on se replie sur la mémoire.
    console.error("[rate-limit] Redis indisponible, repli en mémoire", err);
    return memoryLimit(key, limit, windowMs);
  }
}

/**
 * Adresse IP du client. Sur Vercel, x-real-ip et x-forwarded-for sont posés par la
 * plateforme (non falsifiables par le client). En local, ils peuvent l'être : sans gravité.
 */
export function clientIp(req: Request): string {
  const real = req.headers.get("x-real-ip");
  if (real) return real.trim();
  const fwd = req.headers.get("x-forwarded-for");
  return (fwd?.split(",")[0] ?? "local").trim() || "local";
}

/** Formate une durée d'attente lisible. */
export function formatWait(seconds: number): string {
  if (seconds < 90) return `${seconds} s`;
  const min = Math.ceil(seconds / 60);
  if (min < 90) return `${min} min`;
  return `${Math.ceil(min / 60)} h`;
}
