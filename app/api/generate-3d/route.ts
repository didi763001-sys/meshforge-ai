import { NextResponse } from "next/server";
import { ApiError } from "@fal-ai/client";
import { GENERATION_COST } from "@/lib/credits";
import { getStore } from "@/lib/server/credit-store";
import {
  ENGINE_ENDPOINTS,
  PublicError,
  TEXT_TO_IMAGE_ENDPOINT,
  buildEngineInput,
  buildImagePrompt,
  getFal,
  isEngine,
  isFalConfigured,
  progressFromLogs,
  toPublicError,
  validateUploadedImage,
  withTimeout,
} from "@/lib/server/fal";
import { clientIp, formatWait, rateLimit } from "@/lib/server/rate-limit";
import { assertSameOrigin } from "@/lib/server/security";
import { getUserId } from "@/lib/server/user";
import { checkPrompt, cleanText, PROMPT_MAX } from "@/lib/validation";
import {
  IMAGE_FORM_FIELDS,
  RESOLUTIONS,
  STYLES,
  type ApiErrorBody,
  type ArtStyle,
  type Engine,
  type Generate3DStarted,
  type Generate3DStatus,
  type Generate3DTextRequest,
  type Resolution,
} from "@/lib/types";

/**
 * /api/generate-3d — passerelle sécurisée vers Fal.ai, avec crédits
 *
 *   GET    /api/generate-3d                  → { configured } (la clé est-elle présente ?)
 *   POST   /api/generate-3d                  → débite 10 crédits, lance la génération
 *                                              → { requestId, engine, previewUrl, balance }
 *            • application/json      → Texte vers 3D  { mode: "text", prompt, negativePrompt, style, resolution, engine, pbr }
 *            • multipart/form-data   → Image vers 3D  champs : image (fichier), style, resolution, engine, pbr
 *   GET    /api/generate-3d?requestId=…      → état réel : IN_QUEUE / IN_PROGRESS / COMPLETED (+ URL du .glb)
 *   DELETE /api/generate-3d?requestId=…      → annule la tâche et rembourse
 *
 * Les crédits sont gérés ici, côté serveur : le navigateur ne peut pas les modifier.
 * Remboursement automatique si la génération ne démarre pas, échoue chez Fal ou est annulée.
 * Chaque tâche est liée à son utilisateur : impossible de suivre ou d'annuler celle d'un autre.
 *
 * Protections contre les abus (la clé FAL coûte de l'argent) :
 *  - origine vérifiée sur POST/DELETE (anti-CSRF) ;
 *  - prompts nettoyés (caractères invisibles) et refusés s'ils sont vides ou trop courts ;
 *  - limites par IP : 8 générations / 10 min et 30 / jour (Redis en production) ;
 *  - plafond global : MAX_GENERATIONS_PER_DAY (200 par défaut) pour borner la dépense Fal ;
 *  - corps limité à 4,5 Mo (limite des fonctions Vercel), image ≤ 4 Mo au format vérifié.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60; // secondes (Vercel) : la création d'image + l'envoi en file tiennent largement dedans

/** Limite de corps de requête des fonctions Vercel : 4,5 Mo. */
const MAX_BODY_BYTES = 4.5 * 1024 * 1024;

const LIMITS = {
  perIpBurst: { limit: 8, windowMs: 10 * 60_000 },
  perIpDaily: { limit: 30, windowMs: 24 * 3600_000 },
  /** Interrogations d'état : ~1 toutes les 2,5 s pendant 10 min. En mémoire (peu coûteux). */
  statusPerIp: { limit: 400, windowMs: 10 * 60_000 },
  cancelPerIp: { limit: 30, windowMs: 10 * 60_000 },
};

/** Plafond global de générations par jour (tous utilisateurs) : borne la dépense sur ton compte Fal. */
function dailyCap(): number {
  const n = Number(process.env.MAX_GENERATIONS_PER_DAY);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 200;
}
const REQUEST_ID = /^[A-Za-z0-9_-]{8,80}$/;

const TEXT_TO_IMAGE_TIMEOUT_MS = 60_000;
const UPLOAD_TIMEOUT_MS = 45_000;
const FAL_CALL_TIMEOUT_MS = 15_000;
/** Fal annule la tâche si elle n'a pas démarré dans ce délai (file d'attente comprise). */
const QUEUE_START_TIMEOUT_S = 300;

const NO_STORE = { "Cache-Control": "no-store" };

function errorResponse(err: unknown) {
  const e = toPublicError(err);
  if (e.status >= 500) console.error("[generate-3d]", err);
  return NextResponse.json<ApiErrorBody>({ error: e.message, code: e.code, ...e.extra }, { status: e.status, headers: NO_STORE });
}

/* ------------------------------------------------------------------ */
/* Lecture et validation de la requête POST (texte ou image)            */
/* ------------------------------------------------------------------ */

interface CommonParams {
  style: ArtStyle;
  resolution: Resolution;
  engine: Engine;
  pbr: boolean;
}

/** Paramètres communs aux deux modes, validés contre les listes autorisées. */
function validateCommon(raw: { style: unknown; resolution: unknown; engine: unknown; pbr: unknown }): CommonParams {
  const resolution = Number(raw.resolution);
  if (!STYLES.some((s) => s.id === raw.style)) throw new PublicError(400, "bad_style", "Style inconnu.");
  if (!RESOLUTIONS.includes(resolution as Resolution)) throw new PublicError(400, "bad_resolution", "Résolution invalide.");
  if (!isEngine(raw.engine)) throw new PublicError(400, "bad_engine", "Moteur inconnu.");
  // Booléen JSON ou chaîne "true"/"false" (FormData). Absent = textures activées.
  const pbr = raw.pbr === undefined || raw.pbr === null ? true : raw.pbr === true || raw.pbr === "true";
  if (raw.pbr !== undefined && raw.pbr !== null && ![true, false, "true", "false"].includes(raw.pbr as never)) {
    throw new PublicError(400, "bad_pbr", "Option PBR invalide.");
  }
  return { style: raw.style as ArtStyle, resolution: resolution as Resolution, engine: raw.engine, pbr };
}

type ParsedRequest =
  | ({ mode: "text"; prompt: string; negativePrompt: string } & CommonParams)
  | ({ mode: "image"; image: Blob } & CommonParams);

/** Détecte le type de requête d'après le Content-Type et valide son contenu. */
async function parseRequest(req: Request): Promise<ParsedRequest> {
  const contentType = req.headers.get("content-type")?.toLowerCase() ?? "";

  // ---- Image vers 3D : multipart/form-data ----
  if (contentType.startsWith("multipart/form-data")) {
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      throw new PublicError(400, "bad_form", "Formulaire multipart invalide.");
    }
    const common = validateCommon({
      style: form.get(IMAGE_FORM_FIELDS.style),
      resolution: form.get(IMAGE_FORM_FIELDS.resolution),
      engine: form.get(IMAGE_FORM_FIELDS.engine),
      pbr: form.get(IMAGE_FORM_FIELDS.pbr),
    });
    const image = await validateUploadedImage(form.get(IMAGE_FORM_FIELDS.image));
    return { mode: "image", image, ...common };
  }

  // ---- Texte vers 3D : application/json ----
  if (contentType.startsWith("application/json")) {
    let body: Partial<Generate3DTextRequest>;
    try {
      body = (await req.json()) as Partial<Generate3DTextRequest>;
    } catch {
      throw new PublicError(400, "bad_json", "JSON invalide.");
    }
    if (body.mode !== "text") {
      throw new PublicError(400, "bad_mode", "Les requêtes JSON sont réservées au mode texte. Envoie les images en multipart/form-data.");
    }
    const checked = checkPrompt(body.prompt);
    if (!checked.ok) throw new PublicError(400, checked.code, checked.reason);
    const negativePrompt = cleanText(body.negativePrompt).slice(0, PROMPT_MAX);
    return {
      mode: "text",
      prompt: checked.value,
      negativePrompt,
      ...validateCommon({ style: body.style, resolution: body.resolution, engine: body.engine, pbr: body.pbr }),
    };
  }

  throw new PublicError(415, "unsupported_media_type", "Content-Type attendu : application/json (texte) ou multipart/form-data (image).");
}

/* ------------------------------------------------------------------ */
/* POST : débiter puis démarrer une génération                          */
/* ------------------------------------------------------------------ */

export async function POST(req: Request) {
  let charged: { userId: string } | null = null;

  try {
    assertSameOrigin(req);
    const length = Number(req.headers.get("content-length") ?? 0);
    if (length > MAX_BODY_BYTES) throw new PublicError(413, "too_large", "Requête trop volumineuse (4,5 Mo maximum).");

    const userId = await getUserId();
    const input = await parseRequest(req);
    const fal = getFal();
    const store = getStore(); // vérifie que le stockage des crédits est configuré avant de compter quoi que ce soit

    // Seules les requêtes valides, qui partent réellement vers Fal (et coûtent des crédits), sont comptées.
    const ip = clientIp(req);
    for (const [key, rule, label] of [
      [`gen:burst:${ip}`, LIMITS.perIpBurst, "Trop de générations d'affilée"],
      [`gen:day:${ip}`, LIMITS.perIpDaily, "Limite quotidienne atteinte"],
    ] as const) {
      const limit = await rateLimit(key, rule.limit, rule.windowMs);
      if (!limit.ok) throw new PublicError(429, "rate_limited", `${label}. Réessaie dans ${formatWait(limit.retryAfter)}.`);
    }
    const day = new Date().toISOString().slice(0, 10);
    const global = await rateLimit(`gen:global:${day}`, dailyCap(), 26 * 3600_000);
    if (!global.ok) {
      throw new PublicError(503, "daily_cap", "Le service a atteint sa limite de générations pour aujourd'hui. Réessaie demain.");
    }

    // ---- Crédits : débit atomique AVANT tout appel payant ----
    const debit = await store.debit(userId, GENERATION_COST);
    if (!debit.ok) {
      throw new PublicError(
        402,
        "insufficient_credits",
        `Solde insuffisant : une génération coûte ${GENERATION_COST} crédits, il t'en reste ${debit.balance}.`,
        { balance: debit.balance },
      );
    }
    charged = { userId };

    // ---- 1. Image de référence (URL publique lisible par le modèle 3D) ----
    let previewUrl: string;
    if (input.mode === "text") {
      const result = await fal.subscribe(TEXT_TO_IMAGE_ENDPOINT, {
        input: {
          prompt: buildImagePrompt(input.prompt, input.style, input.negativePrompt),
          image_size: "square_hd",
          num_inference_steps: 4,
          num_images: 1,
          enable_safety_checker: true,
        },
        timeout: TEXT_TO_IMAGE_TIMEOUT_MS,
        startTimeout: 60,
      });
      if (result.data.has_nsfw_concepts?.[0]) {
        throw new PublicError(422, "unsafe", "Le prompt a été bloqué par le filtre de sécurité. Reformule-le.");
      }
      const image = result.data.images?.[0];
      if (!image?.url) throw new PublicError(502, "no_image", "Fal.ai n'a pas renvoyé d'image de référence.");
      previewUrl = image.url;
    } else {
      // L'image importée est déposée sur le stockage Fal, qui renvoie une URL utilisable par le modèle.
      previewUrl = await withTimeout(fal.storage.upload(input.image), UPLOAD_TIMEOUT_MS, "envoi de l'image vers Fal.ai");
    }

    // ---- 2. Génération 3D mise en file d'attente ----
    const queued = await withTimeout(
      fal.queue.submit(ENGINE_ENDPOINTS[input.engine], {
        input: buildEngineInput(input.engine, previewUrl, input.style, input.resolution, input.pbr),
        startTimeout: QUEUE_START_TIMEOUT_S,
      }),
      FAL_CALL_TIMEOUT_MS,
      "mise en file d'attente",
    );

    await store.createJob({ requestId: queued.request_id, userId, engine: input.engine, cost: GENERATION_COST });

    return NextResponse.json<Generate3DStarted>(
      { requestId: queued.request_id, engine: input.engine, previewUrl, balance: debit.balance },
      { status: 202, headers: NO_STORE },
    );
  } catch (err) {
    // La génération n'a pas pu démarrer : on rend les crédits.
    if (charged) {
      const balance = await getStore().credit(charged.userId, GENERATION_COST).catch(() => undefined);
      const e = toPublicError(err);
      return errorResponse(new PublicError(e.status, e.code, `${e.message} Tes ${GENERATION_COST} crédits ont été remboursés.`, { ...e.extra, refunded: true, balance }));
    }
    return errorResponse(err);
  }
}

/* ------------------------------------------------------------------ */
/* GET : configuration ou état d'une tâche                              */
/* ------------------------------------------------------------------ */

/** Retrouve la tâche demandée et vérifie qu'elle appartient à l'utilisateur. */
async function ownedJob(req: Request) {
  const requestId = new URL(req.url).searchParams.get("requestId");
  if (!requestId || !REQUEST_ID.test(requestId)) throw new PublicError(400, "bad_params", "Identifiant de tâche invalide.");
  const [userId, job] = await Promise.all([getUserId(), getStore().getJob(requestId)]);
  if (!job || job.userId !== userId) throw new PublicError(404, "not_found", "Tâche introuvable.");
  return { job, endpoint: ENGINE_ENDPOINTS[job.engine] };
}

/** Rembourse une tâche (idempotent) et renvoie le solde si un remboursement a eu lieu. */
async function refund(requestId: string) {
  const settled = await getStore().settleJob(requestId, "refunded");
  return settled ? { refunded: true, balance: settled.balance } : { refunded: false };
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  if (!searchParams.has("requestId")) {
    return NextResponse.json({ configured: isFalConfigured() }, { headers: NO_STORE });
  }

  try {
    const limit = await rateLimit(`status:${clientIp(req)}`, LIMITS.statusPerIp.limit, LIMITS.statusPerIp.windowMs, { durable: false });
    if (!limit.ok) throw new PublicError(429, "rate_limited", `Trop de requêtes. Réessaie dans ${formatWait(limit.retryAfter)}.`);
    const { job, endpoint } = await ownedJob(req);
    const fal = getFal();

    const status = await fal.queue.status(endpoint, {
      requestId: job.requestId,
      logs: true,
      abortSignal: AbortSignal.timeout(FAL_CALL_TIMEOUT_MS),
    });

    let payload: Generate3DStatus;
    if (status.status === "IN_QUEUE") {
      payload = { status: "IN_QUEUE", queuePosition: status.queue_position ?? 0 };
    } else if (status.status === "IN_PROGRESS") {
      const last = status.logs?.at(-1)?.message ?? null;
      payload = { status: "IN_PROGRESS", progress: progressFromLogs(status.logs), log: last ? last.slice(0, 160) : null };
    } else {
      // Tâche terminée : soit un résultat, soit un échec côté modèle.
      let mesh: { url?: string; file_size?: number } | undefined;
      try {
        const result = await fal.queue.result(endpoint, {
          requestId: job.requestId,
          abortSignal: AbortSignal.timeout(FAL_CALL_TIMEOUT_MS),
        });
        mesh = (result.data as { model_mesh?: { url?: string; file_size?: number } }).model_mesh;
      } catch (err) {
        // Erreur définitive renvoyée par le modèle (4xx/5xx de Fal) → remboursement.
        // Délai ou panne réseau → on laisse le navigateur réessayer, sans rembourser.
        if (err instanceof ApiError && err.status !== 429 && err.status !== 504) {
          const r = await refund(job.requestId);
          const e = toPublicError(err);
          throw new PublicError(502, "generation_failed", `La génération a échoué chez Fal.ai (${e.message})${r.refunded ? ` Tes ${job.cost} crédits ont été remboursés.` : ""}`, r);
        }
        throw err;
      }
      if (!mesh?.url) {
        const r = await refund(job.requestId);
        throw new PublicError(502, "no_mesh", `Aucun fichier .glb n'a été renvoyé.${r.refunded ? ` Tes ${job.cost} crédits ont été remboursés.` : ""}`, r);
      }
      await getStore().settleJob(job.requestId, "completed");
      payload = { status: "COMPLETED", glbUrl: mesh.url, fileSize: mesh.file_size ?? null };
    }

    return NextResponse.json(payload, { headers: NO_STORE });
  } catch (err) {
    return errorResponse(err);
  }
}

/* ------------------------------------------------------------------ */
/* DELETE : annuler et rembourser                                       */
/* ------------------------------------------------------------------ */

export async function DELETE(req: Request) {
  try {
    assertSameOrigin(req);
    const limit = await rateLimit(`cancel:${clientIp(req)}`, LIMITS.cancelPerIp.limit, LIMITS.cancelPerIp.windowMs);
    if (!limit.ok) throw new PublicError(429, "rate_limited", `Trop de requêtes. Réessaie dans ${formatWait(limit.retryAfter)}.`);
    const { job, endpoint } = await ownedJob(req);
    if (job.state !== "pending") {
      return NextResponse.json({ cancelled: false, refunded: false }, { headers: NO_STORE });
    }
    try {
      await withTimeout(getFal().queue.cancel(endpoint, { requestId: job.requestId }), FAL_CALL_TIMEOUT_MS, "annulation");
    } catch (err) {
      // Fal refuse d'annuler une tâche déjà terminée : pas de remboursement dans ce cas.
      if (err instanceof ApiError && err.status === 400) {
        return NextResponse.json({ cancelled: false, refunded: false }, { headers: NO_STORE });
      }
      throw err;
    }
    const r = await refund(job.requestId);
    return NextResponse.json({ cancelled: true, ...r }, { headers: NO_STORE });
  } catch (err) {
    return errorResponse(err);
  }
}
