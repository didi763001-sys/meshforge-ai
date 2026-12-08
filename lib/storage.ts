import type { Generation } from "./types";

const KEY = "meshforge-history-v1";
export const MAX_HISTORY = 30;

export function loadHistory(): Generation[] | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Generation[]) : null;
  } catch {
    return null;
  }
}

export function saveHistory(items: Generation[]) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(items.slice(0, MAX_HISTORY)));
  } catch {
    // Quota dépassé ou stockage indisponible : on retente sans les miniatures.
    try {
      const light = items.slice(0, MAX_HISTORY).map((g) => ({ ...g, thumbnail: undefined }));
      window.localStorage.setItem(KEY, JSON.stringify(light));
    } catch {
      /* stockage indisponible : l'historique reste en mémoire */
    }
  }
}

export function timeAgo(ts: number): string {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 45) return "à l'instant";
  const m = Math.round(s / 60);
  if (m < 60) return `il y a ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `il y a ${h} h`;
  const d = Math.round(h / 24);
  return `il y a ${d} j`;
}

export function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "modele"
  );
}

/* ---------------- Préférences ---------------- */

const PREFS_KEY = "meshforge-prefs-v1";

export interface Prefs {
  engine?: "trellis" | "hunyuan3d";
  pbr?: boolean;
  exportFormat?: "glb" | "obj";
}

export function loadPrefs(): Prefs {
  try {
    return JSON.parse(window.localStorage.getItem(PREFS_KEY) ?? "{}") as Prefs;
  } catch {
    return {};
  }
}

export function savePrefs(prefs: Prefs) {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* stockage indisponible */
  }
}

/* ---------------- Génération en cours ----------------
 * Mémorisée pour pouvoir reprendre le suivi après un rechargement de page
 * (la tâche continue chez Fal.ai et les crédits sont déjà débités).
 */

const PENDING_KEY = "meshforge-pending-job-v1";

export interface PendingJob<Meta> {
  requestId: string;
  engine: "trellis" | "hunyuan3d";
  previewUrl: string;
  startedAt: number;
  meta: Meta;
}

export function loadPendingJob<Meta>(): PendingJob<Meta> | null {
  try {
    const raw = window.localStorage.getItem(PENDING_KEY);
    return raw ? (JSON.parse(raw) as PendingJob<Meta>) : null;
  } catch {
    return null;
  }
}

export function savePendingJob<Meta>(job: PendingJob<Meta> | null) {
  try {
    if (job) window.localStorage.setItem(PENDING_KEY, JSON.stringify(job));
    else window.localStorage.removeItem(PENDING_KEY);
  } catch {
    /* stockage indisponible */
  }
}
