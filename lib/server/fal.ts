import "server-only";

import { ApiError, ValidationError, createFalClient, type FalClient } from "@fal-ai/client";
import type { ArtStyle, Engine, Resolution } from "@/lib/types";

/* ------------------------------------------------------------------ */
/* Client Fal (côté serveur uniquement : la clé ne part jamais au navigateur) */
/* ------------------------------------------------------------------ */

let client: FalClient | null = null;

export function isFalConfigured(): boolean {
  return Boolean(process.env.FAL_KEY?.trim());
}

export function getFal(): FalClient {
  const key = process.env.FAL_KEY?.trim();
  if (!key) throw new PublicError(503, "missing_key", "FAL_KEY n'est pas configurée sur le serveur. Ajoute-la dans .env.local puis redémarre « npm run dev ».");
  if (!client) client = createFalClient({ credentials: key });
  return client;
}

/* ------------------------------------------------------------------ */
/* Modèles utilisés                                                    */
/* ------------------------------------------------------------------ */

export const TEXT_TO_IMAGE_ENDPOINT = "fal-ai/flux/schnell";

/** Liste blanche : le client ne choisit jamais l'endpoint, seulement une clé de cette table. */
export const ENGINE_ENDPOINTS: Record<Engine, string> = {
  trellis: "fal-ai/trellis",
  hunyuan3d: "fal-ai/hunyuan3d/v2",
};

export function isEngine(v: unknown): v is Engine {
  return typeof v === "string" && v in ENGINE_ENDPOINTS;
}

const STYLE_PROMPTS: Record<ArtStyle, string> = {
  realistic: "photorealistic 3D render, physically based materials, highly detailed surfaces",
  lowpoly: "low poly 3D model, flat shaded triangular facets, simple geometry, flat vibrant colors",
  stylized: "stylized 3D game asset, cartoon proportions, hand-painted textures, vibrant colors",
  sculpture: "sculpture, smooth organic forms, single matte stone material, museum statue",
};

/**
 * Prompt pour l'image de référence. Les modèles image→3D reconstruisent mieux
 * un objet unique, entier, centré, sur fond neutre.
 */
export function buildImagePrompt(prompt: string, style: ArtStyle, negativePrompt?: string): string {
  const parts = [
    prompt.trim(),
    STYLE_PROMPTS[style],
    "single object, centered, entire object visible, three-quarter view, plain light gray background, soft studio lighting, no text",
  ];
  // Flux schnell n'a pas de vrai prompt négatif : on l'exprime en consigne.
  if (negativePrompt?.trim()) parts.push(`avoid: ${negativePrompt.trim()}`);
  return parts.join(". ");
}

/** Entrées propres à chaque moteur image → 3D. */
export function buildEngineInput(engine: Engine, imageUrl: string, style: ArtStyle, resolution: Resolution, pbr: boolean) {
  if (engine === "trellis") {
    return {
      image_url: imageUrl,
      // TRELLIS texture toujours ; sans PBR on demande la plus petite (512) et l'interface la retire.
      // Il accepte 512, 1024 ou 2048 : 4096 est plafonné à 2048.
      texture_size: (pbr ? Math.min(resolution, 2048) : 512) as 512 | 1024 | 2048,
      // Part de triangles supprimés : plus agressif pour le style low-poly.
      mesh_simplify: style === "lowpoly" ? 0.98 : 0.95,
    };
  }
  return {
    input_image_url: imageUrl,
    // Hunyuan3D : false = maillage blanc (plus rapide, environ 3× moins cher chez Fal).
    textured_mesh: pbr,
  };
}

/* ------------------------------------------------------------------ */
/* Erreurs                                                             */
/* ------------------------------------------------------------------ */

/** Erreur dont le message peut être montré tel quel à l'utilisateur. */
export class PublicError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    /** Données sûres ajoutées à la réponse JSON (ex. { refunded, balance }). */
    public readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/** Convertit n'importe quelle erreur en message sûr (sans détails internes ni clé). */
export function toPublicError(err: unknown): PublicError {
  if (err instanceof PublicError) return err;

  if (err instanceof ValidationError) {
    const detail = Array.isArray(err.body?.detail) ? err.body.detail.map((d) => d?.msg).filter(Boolean).join(" · ") : "";
    return new PublicError(422, "rejected", `Fal.ai a refusé la requête${detail ? ` : ${detail.slice(0, 200)}` : "."}`);
  }

  if (err instanceof ApiError) {
    switch (err.status) {
      case 401:
        return new PublicError(502, "invalid_key", "Clé FAL invalide ou révoquée. Vérifie la valeur de FAL_KEY dans .env.local.");
      case 402:
      case 403:
        return new PublicError(502, "forbidden", "Fal.ai refuse l'accès : vérifie ton solde de crédits et les droits de ta clé.");
      case 404:
        return new PublicError(404, "not_found", "Tâche introuvable ou expirée chez Fal.ai.");
      case 429:
        return new PublicError(429, "fal_rate_limited", "Fal.ai reçoit trop de requêtes. Réessaie dans un instant.");
      case 504:
        return new PublicError(504, "timeout", "Fal.ai n'a pas répondu à temps.");
      default:
        return new PublicError(502, "upstream_error", `Le service de génération a renvoyé une erreur (${err.status}).`);
    }
  }

  if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
    return new PublicError(504, "timeout", "Délai dépassé en attendant Fal.ai.");
  }

  // Panne réseau (DNS, connexion coupée, pare-feu…) : fetch lève un TypeError.
  if (err instanceof TypeError && /fetch failed|network|ENOTFOUND|ECONNRE/i.test(`${err.message} ${String(err.cause ?? "")}`)) {
    return new PublicError(502, "network", "Impossible de joindre Fal.ai. Vérifie ta connexion internet.");
  }

  return new PublicError(500, "internal_error", "Erreur interne pendant la génération.");
}

/** Rejette la promesse si elle dépasse `ms`. */
export function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new PublicError(504, "timeout", `Délai dépassé : ${label}.`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/* ------------------------------------------------------------------ */
/* Images envoyées par le navigateur                                    */
/* ------------------------------------------------------------------ */

/** 4 Mo : laisse de la marge sous la limite de 4,5 Mo des fonctions Vercel. */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

/**
 * Identifie le vrai format d'après les premiers octets (« magic bytes »),
 * sans faire confiance au type MIME ni à l'extension envoyés par le client.
 */
export function sniffImageType(bytes: Uint8Array): "image/png" | "image/jpeg" | "image/webp" | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

/** Valide un fichier reçu en multipart et renvoie un Blob au type vérifié. */
export async function validateUploadedImage(value: FormDataEntryValue | null): Promise<Blob> {
  if (!value || typeof value === "string") {
    throw new PublicError(400, "no_image", "Aucun fichier image reçu (champ « image »).");
  }
  if (value.size === 0) throw new PublicError(400, "empty_image", "Le fichier image est vide.");
  if (value.size > MAX_IMAGE_BYTES) throw new PublicError(413, "image_too_large", "Image trop lourde (4 Mo maximum).");

  const bytes = new Uint8Array(await value.arrayBuffer());
  const type = sniffImageType(bytes);
  if (!type) throw new PublicError(415, "bad_image", "Format non pris en charge : envoie une image PNG, JPG ou WEBP.");
  return new Blob([bytes], { type });
}

/** Dernier pourcentage trouvé dans les logs du modèle (ex. « Sampling: 45% »), sinon null. */
export function progressFromLogs(logs: { message: string }[] | undefined): number | null {
  if (!logs?.length) return null;
  for (let i = logs.length - 1; i >= 0; i--) {
    const m = /(\d{1,3})\s?%/.exec(logs[i].message);
    if (m) return Math.min(100, Number(m[1]));
  }
  return null;
}
