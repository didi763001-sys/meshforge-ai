"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import TopBar from "@/components/TopBar";
import ControlPanel from "@/components/ControlPanel";
import HistoryPanel from "@/components/HistoryPanel";
import ViewerToolbar from "@/components/ViewerToolbar";
import ViewerOverlay from "@/components/ViewerOverlay";
import Toaster, { useToasts, type ToastInput } from "@/components/Toaster";
import type { ViewerHandle } from "@/components/Viewer";
import { seedHistory } from "@/lib/catalog";
import type { CreditsState } from "@/lib/credits";
import {
  GenerationError,
  cancelGeneration,
  fetchCredits,
  isBackendConfigured,
  rechargeCredits,
  startGeneration,
  trackGeneration,
  type GenerateParams,
  type GenerationUpdate,
  type StartedJob,
} from "@/lib/generate3d-client";
import { nameFromFile, type ImageInput } from "@/lib/image-input";
import { checkPrompt } from "@/lib/validation";
import {
  MAX_HISTORY,
  loadHistory,
  loadPendingJob,
  loadPrefs,
  saveHistory,
  savePendingJob,
  savePrefs,
  slugify,
} from "@/lib/storage";
import {
  RESOLUTIONS,
  type ArtStyle,
  type Engine,
  type EnvPreset,
  type ExportFormat,
  type Generation,
  type Mode,
  type ModelStats,
} from "@/lib/types";

// La visionneuse WebGL ne s'exécute que côté navigateur.
const Viewer = dynamic(() => import("@/components/Viewer"), {
  ssr: false,
  loading: () => (
    <div className="absolute inset-0 grid place-items-center text-sm text-zinc-500">Initialisation du moteur 3D…</div>
  ),
});

/** Infos nécessaires pour créer l'entrée d'historique une fois le .glb prêt. */
type JobMeta = Pick<Generation, "name" | "prompt" | "mode" | "style" | "resolution" | "engine" | "pbr">;

/** Un suivi interrompu (rechargement, réseau) peut être repris pendant ce délai. */
const RESUME_WINDOW_MS = 15 * 60_000;

/** Nom court affiché dans l'historique, tiré du prompt. */
function nameFromPrompt(text: string, fallback: string): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return fallback;
  const short = words.slice(0, 4).join(" ");
  return short.charAt(0).toUpperCase() + short.slice(1) + (words.length > 4 ? "…" : "");
}

/**
 * Studio complet. Rendu uniquement dans le navigateur (voir app/page.tsx) :
 * l'historique et les préférences sont donc lus directement depuis localStorage
 * à l'initialisation, sans second rendu.
 */
export default function Studio() {
  const [initial] = useState(() => {
    const stored = loadHistory();
    return { history: stored ?? seedHistory(), prefs: loadPrefs(), fallback: seedHistory()[0] };
  });

  /* ---------------- Paramètres de génération ---------------- */
  const [mode, setMode] = useState<Mode>("text");
  const [prompt, setPrompt] = useState("");
  const [negativePrompt, setNegativePrompt] = useState("");
  const [style, setStyle] = useState<ArtStyle>("realistic");
  const [resIndex, setResIndex] = useState(1);
  const [image, setImage] = useState<ImageInput | null>(null);
  const [engine, setEngine] = useState<Engine>(initial.prefs.engine ?? "trellis");
  const [pbr, setPbr] = useState(initial.prefs.pbr ?? true);
  const [exportFormat, setExportFormat] = useState<ExportFormat>(initial.prefs.exportFormat ?? "glb");

  /* ---------------- Génération en cours ---------------- */
  const [genStatus, setGenStatus] = useState<GenerationUpdate | null>(null);
  const [backendReady, setBackendReady] = useState<boolean | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const jobRef = useRef<StartedJob | null>(null);
  const isGenerating = genStatus !== null;

  /* ---------------- Crédits ---------------- */
  const [credits, setCredits] = useState<CreditsState | null>(null);
  const [recharging, setRecharging] = useState(false);
  const updateBalance = useCallback((balance: number | undefined) => {
    if (typeof balance === "number") setCredits((c) => (c ? { ...c, balance } : c));
  }, []);

  /* ---------------- Historique & modèle courant ---------------- */
  const [history, setHistory] = useState<Generation[]>(initial.history);
  const [currentId, setCurrentId] = useState(initial.history[0]?.id ?? initial.fallback.id);
  const current = history.find((g) => g.id === currentId) ?? history[0] ?? initial.fallback;
  /** Identifiant + variante du modèle affiché (lu par les callbacks de chargement). */
  const modelKey = `${current.id}|${current.url}|${current.pbr !== false}`;
  const currentIdRef = useRef(current.id);
  const modelKeyRef = useRef(modelKey);
  useEffect(() => {
    currentIdRef.current = current.id;
    modelKeyRef.current = modelKey;
  }, [current.id, modelKey]);

  /* ---------------- Visionneuse ---------------- */
  const viewerRef = useRef<ViewerHandle | null>(null);
  const [autoRotate, setAutoRotate] = useState(true);
  const [wireframe, setWireframe] = useState(false);
  const [showGrid, setShowGrid] = useState(true);
  const [environment, setEnvironment] = useState<EnvPreset>("studio");
  const [viewKey, setViewKey] = useState(0);
  // Statistiques liées au modèle pour lequel elles ont été calculées : changer de modèle les invalide sans effet.
  const [loadedStats, setLoadedStats] = useState<{ key: string; stats: ModelStats } | null>(null);
  const stats = loadedStats?.key === modelKey ? loadedStats.stats : null;
  const [exporting, setExporting] = useState(false);

  /* ---------------- Notifications ---------------- */
  const { toasts, push, dismiss } = useToasts();

  /* ================================================================== */
  /* Crédits                                                             */
  /* ================================================================== */

  const loadCredits = useCallback(async () => {
    const attempt = async (): Promise<void> => {
      try {
        setCredits(await fetchCredits());
      } catch {
        push({
          kind: "error",
          key: "credits",
          title: "Solde de crédits indisponible",
          message: "Le serveur ne répond pas. Tes crédits ne sont pas perdus.",
          action: { label: "Réessayer", onClick: () => void attempt() },
        });
      }
    };
    await attempt();
  }, [push]);

  const handleRecharge = useCallback(async () => {
    setRecharging(true);
    try {
      const next = await rechargeCredits();
      setCredits(next);
      dismiss("insufficient");
      push({ kind: "success", title: `+${next.rechargeAmount} crédits`, message: `Nouveau solde : ${next.balance} crédits.` });
    } catch (e) {
      push({ kind: "error", title: "Recharge impossible", message: e instanceof Error ? e.message : undefined });
    } finally {
      setRecharging(false);
    }
  }, [push, dismiss]);

  /* ================================================================== */
  /* Erreurs → notifications claires (jamais bloquantes)                 */
  /* ================================================================== */

  const showError = useCallback(
    (e: unknown, retry?: () => void) => {
      if (!(e instanceof GenerationError)) {
        push({ kind: "error", title: "Erreur inattendue", message: e instanceof Error ? e.message : undefined });
        return;
      }
      updateBalance(e.opts.balance);
      const retryAction = e.retryable && retry ? { label: "Réessayer", onClick: retry } : undefined;

      const byCode: Record<string, Partial<ToastInput>> = {
        insufficient_credits: {
          key: "insufficient",
          title: "Solde insuffisant",
          action: credits?.canRecharge ? { label: "Recharger les crédits", onClick: () => void handleRecharge() } : undefined,
        },
        offline: { kind: "offline", title: "Tu es hors ligne", duration: 8000 },
        timeout: { title: "Le service 3D met trop de temps à répondre" },
        network: { title: "Problème de connexion" },
        missing_key: { title: "Clé Fal.ai manquante" },
        invalid_key: { title: "Clé Fal.ai refusée" },
        forbidden: { title: "Accès refusé par Fal.ai" },
        rate_limited: { title: "Trop de générations d'affilée" },
        fal_rate_limited: { title: "Fal.ai est surchargé" },
        unsafe: { title: "Contenu refusé par le filtre" },
        generation_failed: { title: "La génération a échoué" },
      };
      const preset = byCode[e.code] ?? { title: "La génération a échoué" };
      push({ kind: "error", message: e.message, action: retryAction, ...preset } as ToastInput);

      if (e.code === "missing_key") setBackendReady(false);
    },
    [push, updateBalance, credits?.canRecharge, handleRecharge],
  );

  /* ================================================================== */
  /* Génération                                                          */
  /* ================================================================== */

  /** Suit une tâche lancée jusqu'au .glb, puis l'ajoute à l'historique. */
  const followJob = useCallback(
    async (job: StartedJob, meta: JobMeta, controller: AbortController, retry?: () => void) => {
      abortRef.current = controller;
      jobRef.current = job;
      try {
        const result = await trackGeneration(job, { onUpdate: setGenStatus, signal: controller.signal });
        const generation: Generation = {
          ...meta,
          id: result.requestId,
          url: result.glbUrl,
          previewUrl: result.previewUrl,
          createdAt: Date.now(),
        };
        // Le nouveau .glb remplace automatiquement l'objet dans la visionneuse.
        setHistory((h) => [generation, ...h.filter((g) => g.id !== generation.id)].slice(0, MAX_HISTORY));
        setCurrentId(generation.id);
        setViewKey((k) => k + 1);
        savePendingJob(null);
        push({ kind: "success", title: "Modèle 3D généré", message: generation.name });
      } catch (e) {
        if (e instanceof GenerationError && e.code === "cancelled") return; // géré par handleCancel ou démontage
        // Le serveur ne répond plus : on garde la tâche pour la reprendre plus tard.
        if (!(e instanceof GenerationError && e.code === "network" && !e.retryable)) savePendingJob(null);
        showError(e, retry);
      } finally {
        // Ne réinitialise l'état que si ce suivi est toujours le suivi actif.
        if (abortRef.current === controller) {
          abortRef.current = null;
          jobRef.current = null;
          setGenStatus(null);
        }
        void loadCredits();
      }
    },
    [push, showError, loadCredits],
  );

  // Référence vers la dernière version de handleGenerate, pour le bouton « Réessayer » des notifications.
  const handleGenerateRef = useRef<(() => Promise<void>) | null>(null);

  const handleGenerate = useCallback(async () => {
    if (abortRef.current) return;
    const promptCheck = checkPrompt(prompt);
    if (mode === "text" && !promptCheck.ok) {
      push({ kind: "info", title: promptCheck.reason });
      return;
    }
    if (mode === "image" && !image) {
      push({ kind: "info", title: "Ajoute une image de référence." });
      return;
    }
    if (credits && credits.balance < credits.cost) {
      return showError(new GenerationError(`Une génération coûte ${credits.cost} crédits, il t'en reste ${credits.balance}.`, "insufficient_credits"));
    }

    const resolution = RESOLUTIONS[resIndex];
    // Mode texte → JSON ; mode image → FormData (voir lib/generate3d-client.ts)
    const params: GenerateParams =
      mode === "image" && image
        ? { mode: "image", image: image.blob, imageName: image.name, style, resolution, engine, pbr }
        : { mode: "text", prompt, negativePrompt, style, resolution, engine, pbr };
    const meta: JobMeta = {
      name: params.mode === "image" ? nameFromFile(params.imageName) : nameFromPrompt(prompt, "Modèle 3D"),
      prompt: params.mode === "image" ? `Depuis l'image « ${params.imageName} »` : prompt.trim(),
      mode,
      style,
      resolution,
      engine,
      pbr,
    };

    const controller = new AbortController();
    abortRef.current = controller;
    const retry = () => void handleGenerateRef.current?.();

    setGenStatus({
      phase: "starting",
      message: mode === "text" ? "Création de l'image de référence" : "Envoi de l'image vers Fal.ai",
      progress: 4,
      estimated: true,
      elapsedSeconds: 0,
    });

    let job: StartedJob;
    try {
      const started = await startGeneration(params, controller.signal);
      updateBalance(started.balance); // crédits débités côté serveur
      job = { requestId: started.requestId, engine: started.engine, previewUrl: started.previewUrl, startedAt: started.startedAt };
      savePendingJob({ ...job, meta });
    } catch (e) {
      abortRef.current = null;
      setGenStatus(null);
      if (!(e instanceof GenerationError && e.code === "cancelled")) showError(e, retry);
      void loadCredits();
      return;
    }
    await followJob(job, meta, controller, retry);
  }, [mode, prompt, negativePrompt, style, resIndex, engine, pbr, image, credits, push, showError, updateBalance, followJob, loadCredits]);

  useEffect(() => {
    handleGenerateRef.current = handleGenerate;
  }, [handleGenerate]);

  const handleCancel = useCallback(async () => {
    const job = jobRef.current;
    abortRef.current?.abort();
    if (!job) return;
    savePendingJob(null);
    const r = await cancelGeneration(job.requestId);
    updateBalance(r.balance);
    push({
      kind: "info",
      title: "Génération annulée",
      message: r.refunded ? "Tes crédits ont été remboursés." : "La tâche était peut-être déjà terminée : aucun remboursement.",
    });
  }, [push, updateBalance]);

  /* ================================================================== */
  /* Effets : chargement initial, réseau, reprise                        */
  /* ================================================================== */

  // Sauvegarde de l'historique et des préférences (localStorage)
  useEffect(() => {
    saveHistory(history);
  }, [history]);
  useEffect(() => {
    savePrefs({ engine, pbr, exportFormat });
  }, [engine, pbr, exportFormat]);

  // Clé FAL + solde
  useEffect(() => {
    isBackendConfigured().then(setBackendReady);
    void loadCredits();
  }, [loadCredits]);

  // Reprise d'une génération interrompue (rechargement de page, coupure réseau…)
  const resumeJob = useEffectEvent((controller: AbortController) => {
    const pending = loadPendingJob<JobMeta>();
    if (!pending) return;
    if (Date.now() - pending.startedAt > RESUME_WINDOW_MS) {
      savePendingJob(null);
      return;
    }
    push({ kind: "info", key: "resume", title: "Reprise de ta génération en cours", message: pending.meta.name });
    void followJob(pending, pending.meta, controller);
  });
  useEffect(() => {
    const controller = new AbortController();
    // Lancé juste après le premier affichage (et annulé proprement si le composant est démonté).
    const timer = window.setTimeout(() => resumeJob(controller), 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, []);

  // Connexion perdue / rétablie
  useEffect(() => {
    const offline = () =>
      push({ kind: "offline", key: "offline", title: "Connexion perdue", message: "La génération reprendra automatiquement. Ton historique est conservé.", duration: 0 });
    const online = () => {
      dismiss("offline");
      push({ kind: "success", key: "online", title: "Connexion rétablie" });
    };
    if (!navigator.onLine) offline();
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
    };
  }, [push, dismiss]);

  // Libère l'aperçu (object URL) de l'image précédente quand elle change
  useEffect(() => {
    const url = image?.previewUrl;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [image]);

  // Quitter la page arrête le suivi, mais PAS la tâche : elle sera reprise au retour.
  useEffect(() => () => abortRef.current?.abort(), []);

  /* ================================================================== */
  /* Visionneuse, export, historique                                     */
  /* ================================================================== */

  const handleLoaded = useCallback((s: ModelStats) => {
    setLoadedStats({ key: modelKeyRef.current, stats: s });
    const id = currentIdRef.current;
    // Laisse le temps à l'éclairage HDRI de charger, puis capture une miniature.
    window.setTimeout(() => {
      if (currentIdRef.current !== id) return;
      const thumb = viewerRef.current?.capture(256);
      if (!thumb) return;
      setHistory((h) => h.map((g) => (g.id === id && !g.thumbnail ? { ...g, thumbnail: thumb } : g)));
    }, 1200);
  }, []);

  const handleViewerError = useCallback(
    () =>
      push({
        kind: "error",
        key: "viewer",
        title: "Impossible d'afficher ce modèle",
        message: "Le fichier n'est plus disponible ou le téléchargement a échoué. Ton historique est conservé.",
        action: { label: "Réessayer", onClick: () => setViewKey((k) => k + 1) },
      }),
    [push],
  );

  const handleExport = useCallback(
    async (format: ExportFormat) => {
      const viewer = viewerRef.current;
      if (!viewer) return;
      setExporting(true);
      const base = `${slugify(current.name)}-${current.resolution}`;
      try {
        if (format === "obj") await viewer.exportOBJ(`${base}-obj.zip`);
        else await viewer.exportGLB(`${base}.glb`);
        push({ kind: "success", title: `Export ${format.toUpperCase()} terminé`, message: format === "obj" ? "Archive .zip : .obj + .mtl + textures" : undefined });
      } catch (e) {
        push({ kind: "error", title: "Export impossible", message: e instanceof Error ? e.message : "Erreur inconnue." });
      } finally {
        setExporting(false);
      }
    },
    [current.name, current.resolution, push],
  );

  const handleSelect = (id: string) => {
    if (id === currentId) return;
    setCurrentId(id);
    setViewKey((k) => k + 1);
  };

  const handleDelete = (id: string) => {
    const next = history.filter((g) => g.id !== id);
    if (id === current.id && next[0]) {
      setCurrentId(next[0].id);
      setViewKey((k) => k + 1);
    }
    setHistory(next);
  };

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-ink-950 text-zinc-200">
      <TopBar
        mode={mode}
        onModeChange={setMode}
        credits={credits}
        recharging={recharging}
        onRecharge={handleRecharge}
        exportFormat={exportFormat}
        onExportFormatChange={setExportFormat}
        onExport={handleExport}
        exporting={exporting}
        canExport={!!stats && !isGenerating}
      />

      <div className="flex min-h-0 flex-1">
        <ControlPanel
          mode={mode}
          prompt={prompt}
          onPromptChange={setPrompt}
          negativePrompt={negativePrompt}
          onNegativePromptChange={setNegativePrompt}
          style={style}
          onStyleChange={setStyle}
          resIndex={resIndex}
          onResIndexChange={setResIndex}
          image={image}
          onImageChange={setImage}
          engine={engine}
          onEngineChange={setEngine}
          backendReady={backendReady}
          status={genStatus}
          onGenerate={handleGenerate}
          onCancel={handleCancel}
          pbr={pbr}
          onPbrChange={setPbr}
          exportFormat={exportFormat}
          onExportFormatChange={setExportFormat}
          credits={credits}
          recharging={recharging}
          onRecharge={handleRecharge}
        />

        <main className="viewer-bg relative min-w-0 flex-1">
          <Viewer
            url={current.url}
            untextured={current.pbr === false}
            autoRotate={autoRotate}
            wireframe={wireframe}
            environment={environment}
            showGrid={showGrid}
            viewKey={viewKey}
            handleRef={viewerRef}
            onLoaded={handleLoaded}
            onError={handleViewerError}
          />
          <ViewerOverlay current={current} stats={stats} status={genStatus} />
          <ViewerToolbar
            autoRotate={autoRotate}
            onToggleAutoRotate={() => setAutoRotate((v) => !v)}
            wireframe={wireframe}
            onToggleWireframe={() => setWireframe((v) => !v)}
            showGrid={showGrid}
            onToggleGrid={() => setShowGrid((v) => !v)}
            environment={environment}
            onEnvironmentChange={setEnvironment}
            onResetView={() => setViewKey((k) => k + 1)}
          />
        </main>

        <HistoryPanel
          items={history}
          currentId={current.id}
          onSelect={handleSelect}
          onDelete={handleDelete}
          onClear={() => setHistory([])}
        />
      </div>

      <Toaster toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
