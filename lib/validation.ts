/**
 * Validation des prompts, partagée entre le navigateur (retour immédiat)
 * et le serveur (seule vérification qui fait foi).
 */

export const PROMPT_MAX = 600;
export const PROMPT_MIN_MEANINGFUL = 3;

/**
 * Nettoie un texte saisi : retire les caractères de contrôle et invisibles
 * (zero-width, BOM, marques de direction…) et compacte les espaces.
 */
export function cleanText(input: unknown): string {
  if (typeof input !== "string") return "";
  return input
    .normalize("NFC")
    .replace(/[​-‏‪-‮⁠-⁤﻿]/g, "") // invisibles
    .replace(/\p{Cc}/gu, " ") // contrôle (dont retours à la ligne) → espace
    .replace(/\s+/g, " ")
    .trim();
}

export type PromptCheck = { ok: true; value: string } | { ok: false; reason: string; code: string };

/** Vérifie un prompt : non vide, assez de lettres/chiffres, longueur maximale. */
export function checkPrompt(input: unknown): PromptCheck {
  const value = cleanText(input);
  if (!value) return { ok: false, code: "empty_prompt", reason: "Le prompt est vide." };
  if (value.length > PROMPT_MAX) {
    return { ok: false, code: "prompt_too_long", reason: `Prompt limité à ${PROMPT_MAX} caractères (actuellement ${value.length}).` };
  }
  const meaningful = value.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
  if (meaningful < PROMPT_MIN_MEANINGFUL) {
    return { ok: false, code: "prompt_too_short", reason: "Décris l'objet avec au moins quelques mots." };
  }
  return { ok: true, value };
}
