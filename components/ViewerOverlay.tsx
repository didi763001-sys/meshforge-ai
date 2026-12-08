"use client";

import { useState } from "react";
import { Check, MousePointer2, Minus } from "lucide-react";
import { ENGINES, styleLabel, type Generation, type ModelStats } from "@/lib/types";
import type { GenerationUpdate } from "@/lib/generate3d-client";

const fmt = new Intl.NumberFormat("fr-FR");

interface ViewerOverlayProps {
  current: Generation;
  stats: ModelStats | null;
  status: GenerationUpdate | null;
}

const chip = "rounded-md border border-white/[0.08] bg-black/30 px-2 py-0.5 text-[11px] tabular-nums text-zinc-300 backdrop-blur";

export default function ViewerOverlay({ current, stats, status }: ViewerOverlayProps) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const engineLabel = current.engine ? ENGINES.find((e) => e.id === current.engine)?.label : null;
  const progress = status?.progress ?? 0;

  return (
    <>
      {/* Infos du modèle */}
      <div className="pointer-events-none absolute left-4 top-4 z-10 max-w-sm space-y-2">
        <div>
          <h2 className="text-[15px] font-semibold text-white">{current.name}</h2>
          <p className="line-clamp-1 text-xs text-zinc-500">{current.prompt}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <span className={chip}>{styleLabel(current.style)}</span>
          {engineLabel && <span className={chip}>{engineLabel}</span>}
          <span className={chip}>{current.pbr === false ? "Sans textures" : `Texture ${current.resolution} px`}</span>
          {stats && (
            <>
              <span className={chip}>{fmt.format(stats.triangles)} triangles</span>
              <span className={chip}>{fmt.format(stats.vertices)} sommets</span>
            </>
          )}
        </div>

        {/* Cartes PBR réellement présentes dans le modèle chargé */}
        {stats && (
          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-0.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">PBR</span>
            {(
              [
                ["Albedo", stats.maps.albedo],
                ["Roughness", stats.maps.roughness],
                ["Metalness", stats.maps.metalness],
                ["Normal", stats.maps.normal],
              ] as const
            ).map(([label, on]) => (
              <span
                key={label}
                title={on ? `Carte ${label} présente` : `Pas de carte ${label} dans ce modèle`}
                className={`flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium backdrop-blur ${
                  on ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200" : "border-white/[0.06] bg-black/30 text-zinc-500"
                }`}
              >
                {on ? <Check className="h-2.5 w-2.5" /> : <Minus className="h-2.5 w-2.5" />}
                {label}
              </span>
            ))}
          </div>
        )}

        {/* Image de référence du modèle affiché */}
        {current.previewUrl && !status && (
          <button
            onClick={() => setPreviewOpen((o) => !o)}
            className="pointer-events-auto block overflow-hidden rounded-lg border border-white/[0.1] bg-black/30 transition hover:border-white/30"
            title="Image de référence"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={current.previewUrl}
              alt="Image de référence"
              className={`object-cover transition-all ${previewOpen ? "h-48 w-48" : "h-14 w-14"}`}
            />
          </button>
        )}
      </div>

      {/* Aide navigation */}
      <div className="pointer-events-none absolute right-4 top-4 z-10 hidden items-center gap-1.5 rounded-lg border border-white/[0.06] bg-black/30 px-2.5 py-1.5 text-[11px] text-zinc-400 backdrop-blur lg:flex">
        <MousePointer2 className="h-3.5 w-3.5" />
        Glisser : pivoter · Molette : zoom · Clic droit : déplacer
      </div>

      {/* Génération en cours : état réel renvoyé par Fal.ai */}
      {status && (
        <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center bg-ink-950/60 backdrop-blur-[2px]">
          <div className="relative flex w-80 flex-col items-center gap-4 overflow-hidden rounded-2xl border border-white/[0.08] bg-ink-850/90 px-6 py-6 shadow-2xl">
            <div className="absolute inset-x-0 top-1/2 h-24 animate-scan bg-gradient-to-b from-transparent via-violet-500/15 to-transparent" />

            {status.previewUrl ? (
              <div className="relative h-36 w-36 overflow-hidden rounded-xl border border-white/10">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={status.previewUrl} alt="Image de référence" className="h-full w-full object-cover" />
                <div className="absolute inset-x-0 bottom-0 h-1 bg-white/10">
                  <div className="h-full bg-gradient-to-r from-violet-500 to-fuchsia-500 transition-[width] duration-700" style={{ width: `${progress}%` }} />
                </div>
              </div>
            ) : (
              <div className="relative h-16 w-16">
                <svg viewBox="0 0 64 64" className="h-16 w-16 -rotate-90">
                  <circle cx="32" cy="32" r="28" fill="none" stroke="rgb(255 255 255 / 0.08)" strokeWidth="5" />
                  <circle
                    cx="32"
                    cy="32"
                    r="28"
                    fill="none"
                    stroke="url(#g)"
                    strokeWidth="5"
                    strokeLinecap="round"
                    strokeDasharray={2 * Math.PI * 28}
                    strokeDashoffset={2 * Math.PI * 28 * (1 - progress / 100)}
                    className="transition-[stroke-dashoffset] duration-700"
                  />
                  <defs>
                    <linearGradient id="g" x1="0" x2="1">
                      <stop offset="0" stopColor="#8b5cf6" />
                      <stop offset="1" stopColor="#d946ef" />
                    </linearGradient>
                  </defs>
                </svg>
                <span className="absolute inset-0 grid place-items-center text-sm font-semibold tabular-nums text-white">{progress}%</span>
              </div>
            )}

            <div className="relative text-center">
              <p className="text-sm font-medium text-white">{status.message}…</p>
              <p className="mt-0.5 text-xs tabular-nums text-zinc-500">
                {progress} % · {status.elapsedSeconds} s{status.estimated ? " · estimation" : ""}
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
