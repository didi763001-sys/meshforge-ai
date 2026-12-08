import "server-only";

import { PublicError } from "./fal";

/**
 * Protection CSRF : les requêtes qui modifient des données (POST, DELETE) doivent
 * venir de la page de l'application elle-même, pas d'un autre site qui utiliserait
 * le cookie du visiteur. Domaines supplémentaires autorisés : ALLOWED_ORIGINS
 * (liste séparée par des virgules, ex. « https://meshforge.fr,https://www.meshforge.fr »).
 */
export function assertSameOrigin(req: Request) {
  // Indice fourni par tous les navigateurs récents.
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    throw new PublicError(403, "forbidden_origin", "Requête refusée : origine non autorisée.");
  }

  const origin = req.headers.get("origin");
  if (!origin) return; // clients hors navigateur : pas de risque CSRF (ils n'ont pas le cookie du visiteur)

  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new PublicError(403, "forbidden_origin", "Requête refusée : origine invalide.");
  }
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  const allowed = (process.env.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean)
    .map((o) => {
      try {
        return new URL(o).host;
      } catch {
        return o;
      }
    });

  if (originHost !== host && !allowed.includes(originHost)) {
    throw new PublicError(403, "forbidden_origin", "Requête refusée : origine non autorisée.");
  }
}
