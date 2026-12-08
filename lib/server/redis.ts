import "server-only";

import { Redis } from "@upstash/redis";

/**
 * Client Upstash Redis, si configuré.
 * Accepte les noms de variables posés par l'intégration Vercel Marketplace
 * (KV_REST_API_URL / KV_REST_API_TOKEN) ou par Upstash directement
 * (UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN).
 */
let client: Redis | null | undefined;

export function getRedis(): Redis | null {
  if (client !== undefined) return client;
  const url = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;
  client = url && token ? new Redis({ url, token }) : null;
  return client;
}

/** true quand l'app tourne sur Vercel (disque non persistant). */
export const isVercel = Boolean(process.env.VERCEL);
