import "server-only";

import { cookies } from "next/headers";

/**
 * Identité anonyme : un identifiant aléatoire dans un cookie httpOnly
 * (illisible par le JavaScript de la page, impossible à deviner).
 *
 * ⚠️ Effacer ses cookies = nouveau compte avec les crédits de départ.
 * Pour de vrais crédits payants, remplace cette fonction par ton système
 * d'authentification (NextAuth, Clerk, Supabase Auth…) et renvoie l'id du compte.
 */
const COOKIE = "mf_uid";
const ID_FORMAT = /^[0-9a-f-]{36}$/;

export async function getUserId(): Promise<string> {
  const jar = await cookies();
  const existing = jar.get(COOKIE)?.value;
  if (existing && ID_FORMAT.test(existing)) return existing;

  const id = crypto.randomUUID();
  jar.set(COOKIE, id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  return id;
}

/**
 * Recharge gratuite (bouton « Recharger les crédits »).
 * Par défaut : active en développement, DÉSACTIVÉE en production (Vercel, npm start).
 * Forçable avec CREDITS_FREE_RECHARGE=true ou false.
 */
export function freeRechargeEnabled(): boolean {
  const value = process.env.CREDITS_FREE_RECHARGE?.trim().toLowerCase();
  if (value === "true") return true;
  if (value === "false") return false;
  return process.env.NODE_ENV !== "production";
}
