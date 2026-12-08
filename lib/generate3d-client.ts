import type { CreditsState } from "./credits";
import {
  ENGINES,
  IMAGE_FORM_FIELDS,
  type ApiErrorBody,
  type ArtStyle,
  type Engine,
  type Generate3DStarted,
  type Generate3DStatus,
  type Generate3DTextRequest,
  type Resolution,
} from "./types";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

/** Paramètres d'une génération, en mode texte ou image. */
export type GenerateParams =
  | Generate3DTextRequest
  | { mode: "image"; image: Blob; imageName: string; style: ArtStyle; resolution: Resolution; engine: Engine; pbr: boolean };

export type GenerationPhase = "starting" | "queued" | "running" | "offline" | "retrying" | "finishing";

export interface GenerationUpdate {
  phase: GenerationPhase;
  message: string;
  /** 0–100. Réel si le modèle l'indique dans ses logs, sinon estimé d'après le temps écoulé. */
  progress: number;
  estimated: boolean;
  queuePosition?: number;
  previewUrl?: string;
  elapsedSeconds: number;
}

export interface GenerationResult {
  requestId: string;
  glbUrl: string;
  previewUrl: string;
}

/** Tâche lancée côté serveur, de quoi reprendre le suivi (même après rechargement de la page). */
export interface StartedJob {
  requestId: string;
  engine: Engine;
  previewUrl: string;
  startedAt: number;
}

export class GenerationError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly opts: { retryable?: boolean; refunded?: boolean; balance?: number } = {},
  ) {
    super(message);
  }
  get retryable() {
    return this.opts.retryable ?? false;
  }
}

/* ------------------------------------------------------------------ */
/* Réglages                                                            */
/* ------------------------------------------------------------------ */

const ENDPOINT = "/api/generate-3d";
const START_TIMEOUT_MS = 120_000; // image Flux + envoi en file
const POLL_TIMEOUT_MS = 20_000;
const POLL_INTERVAL_MS = 2500;
const MAX_DURATION_MS = 15 * 60_000;
const MAX_CONSECUTIVE_ERRORS = 6;

/** Codes serveur qu'on peut réessayer sans risque pendant le suivi. */
const TRANSIENT_CODES = new Set(["http_error", "timeout", "fal_rate_limited", "upstream_error", "network"]);
/** Codes serveur pour lesquels un nouvel essai a du sens côté utilisateur. */
const RETRYABLE_START_CODES = new Set(["timeout", "network", "fal_rate_limited", "upstream_error", "internal_error", "generation_failed", "no_mesh", "no_image"]);

/* ------------------------------------------------------------------ */
/* Outils                                                              */
/* ------------------------------------------------------------------ */

const cancelled = () => new GenerationError("Génération annulée.", "cancelled");

/** Combine le signal d'annulation de l'utilisateur et un délai maximum. */
function withDeadline(signal: AbortSignal, ms: number): AbortSignal {
  const timeout = AbortSignal.timeout(ms);
  if (typeof AbortSignal.any === "function") return AbortSignal.any([signal, timeout]);
  const ctrl = new AbortController();
  const abort = () => ctrl.abort();
  signal.addEventListener("abort", abort, { once: true });
  timeout.addEventListener("abort", abort, { once: true });
  return ctrl.signal;
}

async function readJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (data ?? {}) as Partial<ApiErrorBody>;
    const code = err.code ?? (res.status >= 500 ? "http_error" : "bad_request");
    throw new GenerationError(err.error ?? `Erreur serveur (${res.status}).`, code, {
      retryable: RETRYABLE_START_CODES.has(code) || res.status >= 500,
      refunded: err.refunded,
      balance: err.balance,
    });
  }
  return data as T;
}

/** fetch qui transforme les erreurs réseau et les délais en GenerationError lisibles. */
async function safeFetch(input: string, init: RequestInit, userSignal: AbortSignal, timeoutMs: number, what: string) {
  try {
    return await fetch(input, { ...init, signal: withDeadline(userSignal, timeoutMs) });
  } catch (e) {
    if (userSignal.aborted) throw cancelled();
    if (e instanceof DOMException && e.name === "TimeoutError") {
      throw new GenerationError(`Le serveur met trop de temps à répondre (${what}).`, "timeout", { retryable: true });
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      throw new GenerationError("Tu es hors ligne. Vérifie ta connexion internet.", "offline", { retryable: true });
    }
    throw new GenerationError("Impossible de joindre le serveur.", "network", { retryable: true });
  }
}

function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(cancelled());
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => (clearTimeout(t), reject(cancelled())), { once: true });
  });
}

/** Attend le retour du réseau (ou l'annulation). */
function waitForOnline(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (navigator.onLine) return resolve();
    const done = () => (window.removeEventListener("online", done), resolve());
    window.addEventListener("online", done);
    signal.addEventListener("abort", () => (window.removeEventListener("online", done), reject(cancelled())), { once: true });
  });
}

/* ------------------------------------------------------------------ */
/* API                                                                 */
/* ------------------------------------------------------------------ */

export async function isBackendConfigured(): Promise<boolean> {
  try {
    const res = await fetch(ENDPOINT, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    const data = (await res.json()) as { configured?: boolean };
    return Boolean(data.configured);
  } catch {
    return false;
  }
}

export async function fetchCredits(): Promise<CreditsState> {
  const res = await fetch("/api/credits", { cache: "no-store", signal: AbortSignal.timeout(8000) });
  return readJson<CreditsState>(res);
}

export async function rechargeCredits(): Promise<CreditsState> {
  const res = await fetch("/api/credits", { method: "POST", signal: AbortSignal.timeout(8000) });
  return readJson<CreditsState>(res);
}

/**
 * Construit la requête POST :
 *  - texte → JSON
 *  - image → multipart/form-data (le navigateur fixe lui-même le Content-Type et la frontière)
 */
function buildStartRequest(params: GenerateParams): RequestInit {
  if (params.mode === "image") {
    const form = new FormData();
    const ext = params.image.type === "image/jpeg" ? "jpg" : "png";
    const base = params.imageName.replace(/\.[^.]+$/, "").replace(/[^\w.-]+/g, "_").slice(0, 60) || "image";
    form.append(IMAGE_FORM_FIELDS.image, params.image, `${base}.${ext}`);
    form.append(IMAGE_FORM_FIELDS.style, params.style);
    form.append(IMAGE_FORM_FIELDS.resolution, String(params.resolution));
    form.append(IMAGE_FORM_FIELDS.engine, params.engine);
    form.append(IMAGE_FORM_FIELDS.pbr, String(params.pbr));
    return { method: "POST", body: form };
  }
  return { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(params) };
}

/** Étape 1 : débite les crédits et lance la génération côté serveur. */
export async function startGeneration(params: GenerateParams, signal: AbortSignal): Promise<Generate3DStarted & { startedAt: number }> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    throw new GenerationError("Tu es hors ligne : la génération n'a pas été lancée et aucun crédit n'a été débité.", "offline", { retryable: true });
  }
  const res = await safeFetch(ENDPOINT, buildStartRequest(params), signal, START_TIMEOUT_MS, "lancement de la génération");
  const started = await readJson<Generate3DStarted>(res);
  return { ...started, startedAt: Date.now() };
}

/** Annule une tâche côté serveur (et donc chez Fal) ; renvoie le nouveau solde si remboursé. */
export async function cancelGeneration(requestId: string): Promise<{ refunded: boolean; balance?: number }> {
  try {
    const res = await fetch(`${ENDPOINT}?requestId=${encodeURIComponent(requestId)}`, {
      method: "DELETE",
      keepalive: true,
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await res.json().catch(() => ({}))) as { refunded?: boolean; balance?: number };
    return { refunded: Boolean(data.refunded), balance: data.balance };
  } catch {
    return { refunded: false };
  }
}

/**
 * Étape 2 : suit l'état réel de la tâche jusqu'au .glb.
 * - pause automatique si le navigateur passe hors ligne, reprise au retour du réseau ;
 * - nouvelles tentatives espacées en cas d'erreur passagère ;
 * - annulation (et remboursement) après MAX_DURATION_MS ou sur demande.
 */
export async function trackGeneration(
  job: StartedJob,
  { onUpdate, signal }: { onUpdate: (u: GenerationUpdate) => void; signal: AbortSignal },
): Promise<GenerationResult> {
  const { requestId, previewUrl, startedAt } = job;
  const expected = ENGINES.find((e) => e.id === job.engine)?.expectedSeconds ?? 60;
  const elapsed = () => Math.round((Date.now() - startedAt) / 1000);
  const statusUrl = `${ENDPOINT}?requestId=${encodeURIComponent(requestId)}`;

  let lastProgress = 12;
  let runningSince: number | null = null;
  let errors = 0;

  onUpdate({ phase: "queued", message: "En file d'attente", progress: lastProgress, estimated: true, previewUrl, elapsedSeconds: elapsed() });

  while (true) {
    if (Date.now() - startedAt > MAX_DURATION_MS) {
      const r = await cancelGeneration(requestId);
      throw new GenerationError(
        `La génération a dépassé ${MAX_DURATION_MS / 60_000} minutes et a été annulée.${r.refunded ? " Tes crédits ont été remboursés." : ""}`,
        "timeout",
        { retryable: true, refunded: r.refunded, balance: r.balance },
      );
    }

    // Hors ligne : on met le suivi en pause sans compter d'erreur.
    if (!navigator.onLine) {
      onUpdate({ phase: "offline", message: "Connexion perdue, en attente du réseau", progress: lastProgress, estimated: true, previewUrl, elapsedSeconds: elapsed() });
      await waitForOnline(signal);
    }

    // Délai entre deux interrogations, allongé après des erreurs (2,5 s → 20 s max).
    await sleep(Math.min(20_000, POLL_INTERVAL_MS * 2 ** errors), signal);

    let status: Generate3DStatus;
    try {
      const res = await safeFetch(statusUrl, { cache: "no-store" }, signal, POLL_TIMEOUT_MS, "suivi de la génération");
      status = await readJson<Generate3DStatus>(res);
      errors = 0;
    } catch (e) {
      if (!(e instanceof GenerationError)) throw e;
      if (e.code === "cancelled") throw e;
      if (e.code === "offline") continue; // la boucle attendra le retour du réseau sans compter d'erreur
      const transient = TRANSIENT_CODES.has(e.code) || e.code === "offline";
      if (!transient) throw e; // erreur définitive (tâche échouée, introuvable…)
      if (++errors >= MAX_CONSECUTIVE_ERRORS) {
        throw new GenerationError(
          "Le serveur ne répond plus. Ta génération continue peut-être chez Fal.ai : recharge la page dans un moment pour la récupérer.",
          "network",
          { retryable: false },
        );
      }
      onUpdate({
        phase: "retrying",
        message: `Réseau instable, nouvel essai (${errors}/${MAX_CONSECUTIVE_ERRORS - 1})`,
        progress: lastProgress,
        estimated: true,
        previewUrl,
        elapsedSeconds: elapsed(),
      });
      continue;
    }

    if (status.status === "IN_QUEUE") {
      lastProgress = 14;
      onUpdate({
        phase: "queued",
        message: status.queuePosition > 0 ? `En file d'attente · position ${status.queuePosition}` : "Démarrage du GPU",
        progress: lastProgress,
        estimated: true,
        queuePosition: status.queuePosition,
        previewUrl,
        elapsedSeconds: elapsed(),
      });
    } else if (status.status === "IN_PROGRESS") {
      runningSince ??= Date.now();
      const runSeconds = (Date.now() - runningSince) / 1000;
      const estimate = 1 - Math.exp(-runSeconds / (expected * 0.6));
      const real = status.progress;
      lastProgress = Math.max(lastProgress, real !== null ? Math.round(15 + real * 0.8) : Math.round(15 + estimate * 78));
      onUpdate({
        phase: "running",
        message: "Génération du maillage 3D",
        progress: lastProgress,
        estimated: real === null,
        previewUrl,
        elapsedSeconds: elapsed(),
      });
    } else {
      onUpdate({ phase: "finishing", message: "Téléchargement du modèle", progress: 97, estimated: false, previewUrl, elapsedSeconds: elapsed() });
      return { requestId, glbUrl: status.glbUrl, previewUrl };
    }
  }
}
