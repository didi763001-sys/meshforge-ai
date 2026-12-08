"use client";

import { useState } from "react";
import { Aperture, ChevronDown, Coins, Cpu, Gem, KeyRound, LoaderCircle, Palette, Plus, Settings2, Sparkles, Square, Triangle, WandSparkles } from "lucide-react";
import type { CreditsState } from "@/lib/credits";
import { ENGINES, RESOLUTIONS, STYLES, type ArtStyle, type Engine, type ExportFormat, type Mode } from "@/lib/types";
import type { GenerationUpdate } from "@/lib/generate3d-client";
import type { ImageInput } from "@/lib/image-input";
import ImageDropzone from "./ImageDropzone";
import { checkPrompt } from "@/lib/validation";

interface ControlPanelProps {
  mode: Mode;
  prompt: string;
  onPromptChange: (v: string) => void;
  negativePrompt: string;
  onNegativePromptChange: (v: string) => void;
  style: ArtStyle;
  onStyleChange: (s: ArtStyle) => void;
  resIndex: number;
  onResIndexChange: (i: number) => void;
  image: ImageInput | null;
  onImageChange: (img: ImageInput | null) => void;
  engine: Engine;
  onEngineChange: (e: Engine) => void;
  /** null = vérification en cours */
  backendReady: boolean | null;
  status: GenerationUpdate | null;
  onGenerate: () => void;
  onCancel: () => void;
  /* Options avancées */
  pbr: boolean;
  onPbrChange: (v: boolean) => void;
  exportFormat: ExportFormat;
  onExportFormatChange: (f: ExportFormat) => void;
  /* Crédits */
  credits: CreditsState | null;
  recharging: boolean;
  onRecharge: () => void;
}

const STYLE_ICONS: Record<ArtStyle, typeof Aperture> = {
  realistic: Aperture,
  lowpoly: Triangle,
  stylized: Palette,
  sculpture: Gem,
};

const EXAMPLES = ["Renard low-poly", "Casque de pilote sci-fi", "Lanterne ancienne en laiton", "Dragon en verre"];

const MAX_PROMPT = 600;

function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${checked ? "bg-violet-500" : "bg-white/15"}`}
    >
      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${checked ? "left-[22px]" : "left-0.5"}`} />
    </button>
  );
}

function Section({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between">
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-500">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

export default function ControlPanel(props: ControlPanelProps) {
  const {
    mode,
    prompt,
    onPromptChange,
    negativePrompt,
    onNegativePromptChange,
    style,
    onStyleChange,
    resIndex,
    onResIndexChange,
    image,
    onImageChange,
    engine,
    onEngineChange,
    backendReady,
    status,
    onGenerate,
    onCancel,
    pbr,
    onPbrChange,
    exportFormat,
    onExportFormatChange,
    credits,
    recharging,
    onRecharge,
  } = props;
  const isGenerating = status !== null;
  const progress = status?.progress ?? 0;
  const engineInfo = ENGINES.find((e) => e.id === engine)!;

  const [negOpen, setNegOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const resolution = RESOLUTIONS[resIndex];
  const promptCheck = checkPrompt(prompt);
  const hasInput = mode === "text" ? promptCheck.ok : image !== null;
  const insufficient = credits !== null && credits.balance < credits.cost;
  const canGenerate = hasInput && !insufficient;

  const textareaClass =
    "w-full resize-none rounded-xl border border-white/[0.07] bg-ink-800 px-3.5 py-3 text-[13px] leading-relaxed text-zinc-100 placeholder:text-zinc-600 outline-none transition focus:border-violet-500/60 focus:ring-4 focus:ring-violet-500/10";

  return (
    <aside className="flex w-[320px] shrink-0 flex-col border-r border-white/[0.06] bg-ink-900">
      <div className="scroll-thin flex-1 space-y-6 overflow-y-auto px-4 py-5">
        {backendReady === false && (
          <div className="flex gap-2.5 rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs leading-relaxed text-amber-100">
            <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
            <p>
              <span className="font-semibold">Clé Fal.ai manquante.</span> Crée le fichier <code className="rounded bg-black/30 px-1">.env.local</code> avec{" "}
              <code className="rounded bg-black/30 px-1">FAL_KEY=…</code> puis redémarre <code className="rounded bg-black/30 px-1">npm run dev</code>.
            </p>
          </div>
        )}

        {/* Entrée : image (glisser-déposer) ou texte */}
        {mode === "image" ? (
          <Section title="Image de référence">
            <ImageDropzone image={image} onImageChange={onImageChange} disabled={isGenerating} />
          </Section>
        ) : (
        <Section
          title="Prompt"
          aside={
            <span className="text-[11px] tabular-nums text-zinc-600">
              {prompt.length}/{MAX_PROMPT}
            </span>
          }
        >
          <textarea
            value={prompt}
            maxLength={MAX_PROMPT}
            onChange={(e) => onPromptChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) onGenerate();
            }}
            rows={5}
            placeholder="Décris l'objet à créer : une lanterne ancienne en laiton avec une vitre fumée…"
            className={textareaClass}
          />
          <div className="flex flex-wrap gap-1.5">
              {EXAMPLES.map((ex) => (
                <button
                  key={ex}
                  onClick={() => onPromptChange(ex)}
                  className="rounded-full border border-white/[0.07] bg-white/[0.03] px-2.5 py-1 text-[11px] text-zinc-400 transition hover:border-violet-500/40 hover:text-zinc-100"
                >
                  {ex}
                </button>
              ))}
          </div>

          {/* Prompt négatif dépliable */}
          <div className="rounded-xl border border-white/[0.06] bg-white/[0.015]">
            <button
              onClick={() => setNegOpen((o) => !o)}
              aria-expanded={negOpen}
              className="flex w-full items-center justify-between px-3.5 py-2.5 text-[13px] text-zinc-300"
            >
              <span className="flex items-center gap-2">
                Prompt négatif
                {negativePrompt.trim() && <span className="h-1.5 w-1.5 rounded-full bg-violet-400" />}
              </span>
              <ChevronDown className={`h-4 w-4 text-zinc-500 transition-transform ${negOpen ? "rotate-180" : ""}`} />
            </button>
            <div className={`grid transition-all duration-200 ${negOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
              <div className="overflow-hidden">
                <div className="px-3 pb-3">
                  <textarea
                    value={negativePrompt}
                    onChange={(e) => onNegativePromptChange(e.target.value)}
                    rows={3}
                    placeholder="Éléments à éviter : flou, déformé, trop de polygones…"
                    className={textareaClass}
                  />
                </div>
              </div>
            </div>
          </div>
        </Section>
        )}

        <Section title="Style artistique">
          <div className="grid grid-cols-2 gap-2">
            {STYLES.map((s) => {
              const Icon = STYLE_ICONS[s.id];
              const active = s.id === style;
              return (
                <button
                  key={s.id}
                  onClick={() => onStyleChange(s.id)}
                  aria-pressed={active}
                  className={`flex flex-col items-start gap-2 rounded-xl border p-3 text-left transition ${
                    active
                      ? "border-violet-500/70 bg-violet-500/10 shadow-[0_0_0_3px_rgb(139_92_246/0.12)]"
                      : "border-white/[0.07] bg-ink-800 hover:border-white/20"
                  }`}
                >
                  <Icon className={`h-4.5 w-4.5 ${active ? "text-violet-300" : "text-zinc-400"}`} />
                  <span>
                    <span className={`block text-[13px] font-medium ${active ? "text-white" : "text-zinc-200"}`}>{s.label}</span>
                    <span className="block text-[11px] text-zinc-500">{s.hint}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </Section>

        {mode === "image" && (
          <p className="-mt-3 text-[11px] leading-snug text-zinc-500">
            En mode Image, l&apos;apparence suit ta photo ; « Low-Poly » simplifie davantage le maillage avec TRELLIS.
          </p>
        )}

        <Section title="Moteur IA">
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/[0.07] bg-ink-800 p-1">
            {ENGINES.map((e) => {
              const active = e.id === engine;
              return (
                <button
                  key={e.id}
                  onClick={() => onEngineChange(e.id)}
                  aria-pressed={active}
                  className={`rounded-lg px-2 py-2 text-left transition ${active ? "bg-white/10" : "hover:bg-white/[0.04]"}`}
                >
                  <span className={`flex items-center gap-1.5 text-[12px] font-medium ${active ? "text-white" : "text-zinc-300"}`}>
                    <Cpu className={`h-3.5 w-3.5 ${active ? "text-violet-300" : "text-zinc-500"}`} />
                    {e.label}
                  </span>
                  <span className="mt-0.5 block text-[10px] text-zinc-500">
                    {e.hint} · ~{e.expectedSeconds} s
                  </span>
                </button>
              );
            })}
          </div>
        </Section>

        <Section
          title="Qualité de texture"
          aside={<span className="rounded-md bg-white/5 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-zinc-200">{resolution} px</span>}
        >
          <input
            type="range"
            min={0}
            max={RESOLUTIONS.length - 1}
            step={1}
            value={resIndex}
            onChange={(e) => onResIndexChange(Number(e.target.value))}
            aria-label="Qualité de texture"
            aria-valuetext={`${resolution} pixels`}
            className="range"
            style={{ ["--fill" as string]: `${(resIndex / (RESOLUTIONS.length - 1)) * 100}%` }}
          />
          <div className="flex justify-between text-[11px] font-medium">
            {RESOLUTIONS.map((r, i) => (
              <button
                key={r}
                onClick={() => onResIndexChange(i)}
                className={i === resIndex ? "text-violet-300" : "text-zinc-600 hover:text-zinc-400"}
              >
                {r / 1024}K
              </button>
            ))}
          </div>
          {engineInfo.maxTexture === null ? (
            <p className="text-[11px] leading-snug text-zinc-500">Hunyuan3D choisit lui-même la résolution de texture.</p>
          ) : (
            resolution > engineInfo.maxTexture && (
              <p className="text-[11px] leading-snug text-zinc-500">
                {engineInfo.label} plafonne à {engineInfo.maxTexture} px : la texture sera générée en {engineInfo.maxTexture} px.
              </p>
            )
          )}
        </Section>

        {/* Options avancées */}
        <section className="rounded-xl border border-white/[0.06] bg-white/[0.015]">
          <button
            onClick={() => setAdvancedOpen((o) => !o)}
            aria-expanded={advancedOpen}
            className="flex w-full items-center justify-between px-3.5 py-3 text-[13px] font-medium text-zinc-200"
          >
            <span className="flex items-center gap-2">
              <Settings2 className="h-4 w-4 text-zinc-400" />
              Options avancées
            </span>
            <ChevronDown className={`h-4 w-4 text-zinc-500 transition-transform ${advancedOpen ? "rotate-180" : ""}`} />
          </button>
          <div className={`grid transition-all duration-200 ${advancedOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
            <div className="overflow-hidden">
              <div className="space-y-4 px-3.5 pb-4">
                {/* Textures PBR */}
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-[13px] text-zinc-200">Générer les textures PBR</p>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {["Albedo", "Roughness", "Normal"].map((m) => (
                          <span
                            key={m}
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-medium transition ${
                              pbr ? "border-violet-500/40 bg-violet-500/10 text-violet-200" : "border-white/10 text-zinc-600 line-through"
                            }`}
                          >
                            {m}
                          </span>
                        ))}
                      </div>
                    </div>
                    <Switch checked={pbr} onChange={onPbrChange} label="Générer les textures PBR" disabled={isGenerating} />
                  </div>
                  <p className="mt-2 text-[11px] leading-snug text-zinc-500">
                    {pbr
                      ? "Les cartes réellement produites par le modèle s'affichent sur la visionneuse après génération."
                      : engine === "hunyuan3d"
                        ? "Désactivé : Hunyuan3D produit un maillage blanc, plus rapide."
                        : "Désactivé : géométrie seule. TRELLIS produit quand même une petite texture (512 px), retirée à l'affichage et à l'export."}
                  </p>
                </div>

                {/* Format d'export */}
                <div>
                  <p className="mb-1.5 text-[13px] text-zinc-200">Format d&apos;export</p>
                  <div className="grid grid-cols-2 gap-1 rounded-lg border border-white/[0.07] bg-ink-800 p-1">
                    {(["glb", "obj"] as const).map((f) => (
                      <button
                        key={f}
                        onClick={() => onExportFormatChange(f)}
                        aria-pressed={exportFormat === f}
                        className={`rounded-md py-1.5 text-[12px] font-semibold transition ${
                          exportFormat === f ? "bg-white/10 text-white" : "text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        .{f.toUpperCase()}
                      </button>
                    ))}
                  </div>
                  <p className="mt-1.5 text-[11px] leading-snug text-zinc-500">
                    {exportFormat === "glb"
                      ? "Fichier unique avec textures et animations (Blender, Unity, Roblox, web)."
                      : "Archive .zip : .obj + .mtl + textures PNG. Pas d'animations."}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Bouton Générer */}
      <div className="border-t border-white/[0.06] p-4">
        {insufficient && !isGenerating && (
          <div role="alert" className="mb-3 rounded-xl border border-red-500/25 bg-red-500/10 p-3">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-red-200">
              <Coins className="h-3.5 w-3.5" />
              Solde insuffisant
            </p>
            <p className="mt-0.5 text-[11px] leading-snug text-red-100/80">
              Une génération coûte {credits.cost} crédits, il t&apos;en reste {credits.balance}.
            </p>
            {credits.canRecharge && (
              <button
                onClick={onRecharge}
                disabled={recharging}
                className="mt-2 flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-amber-400 to-orange-500 text-xs font-semibold text-zinc-950 transition hover:brightness-110 disabled:opacity-60"
              >
                {recharging ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                Recharger les crédits (+{credits.rechargeAmount})
              </button>
            )}
          </div>
        )}
        <div className="flex gap-2">
          <button
            onClick={onGenerate}
            disabled={isGenerating || backendReady === false || !canGenerate}
            className={`group relative h-12 flex-1 overflow-hidden rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 text-sm font-semibold text-white shadow-lg shadow-violet-900/40 transition hover:brightness-110 disabled:cursor-not-allowed ${(backendReady === false || !canGenerate) && !isGenerating ? "opacity-50" : ""}`}
            aria-busy={isGenerating}
          >
            {isGenerating && (
              <>
                <div className="absolute inset-0 bg-ink-800" />
                <div
                  className="absolute inset-y-0 left-0 bg-gradient-to-r from-violet-600 to-fuchsia-600 transition-[width] duration-700 ease-out"
                  style={{ width: `${progress}%` }}
                />
                <div className="absolute inset-0 animate-shimmer bg-[linear-gradient(110deg,transparent_25%,rgba(255,255,255,0.18)_50%,transparent_75%)] bg-[length:200%_100%]" />
              </>
            )}
            <span className="relative flex items-center justify-center gap-2 px-2">
              {isGenerating ? (
                <>
                  <Sparkles className="h-4 w-4 shrink-0 animate-pulse" />
                  <span className="min-w-0 truncate">{status.message}</span>
                  <span className="shrink-0 whitespace-nowrap tabular-nums">{progress} %</span>
                </>
              ) : (
                <>
                  <WandSparkles className="h-4 w-4" />
                  Générer le modèle 3D
                  {credits && (
                    <span className="ml-1 flex items-center gap-1 rounded-md bg-black/20 px-1.5 py-0.5 text-[11px] tabular-nums">
                      <Coins className="h-3 w-3" />
                      {credits.cost}
                    </span>
                  )}
                </>
              )}
            </span>
          </button>
          {isGenerating && (
            <button
              onClick={onCancel}
              disabled={status.phase === "starting"}
              aria-label="Annuler la génération"
              title={status.phase === "starting" ? "Disponible dès que la tâche est en file d'attente" : "Annuler (crédits remboursés)"}
              className="grid h-12 w-12 shrink-0 place-items-center rounded-xl border border-white/10 bg-ink-800 text-zinc-300 transition hover:border-red-500/40 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Square className="h-4 w-4 fill-current" />
            </button>
          )}
        </div>
        <p className="mt-2 text-center text-[11px] text-zinc-600">
          {isGenerating ? (
            <>
              {status.elapsedSeconds} s écoulées{status.estimated ? " · progression estimée" : ""}
            </>
          ) : insufficient ? (
            "Recharge tes crédits pour continuer"
          ) : !hasInput ? (
            mode === "image"
              ? "Importe une image pour lancer la génération"
              : !promptCheck.ok && promptCheck.code !== "empty_prompt"
                ? promptCheck.reason
                : "Écris un prompt pour lancer la génération"
          ) : (
            <>
              {engineInfo.label} · ~{engineInfo.expectedSeconds} s
              {mode === "text" && (
                <>
                  {" "}· <kbd className="font-sans">Ctrl</kbd>+<kbd className="font-sans">Entrée</kbd>
                </>
              )}
            </>
          )}
        </p>
      </div>
    </aside>
  );
}
