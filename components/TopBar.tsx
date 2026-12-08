"use client";

import { useEffect, useRef, useState } from "react";
import { Box, Check, ChevronDown, Coins, Download, ImageIcon, LoaderCircle, Plus, Type } from "lucide-react";
import type { CreditsState } from "@/lib/credits";
import type { ExportFormat, Mode } from "@/lib/types";

interface TopBarProps {
  mode: Mode;
  onModeChange: (m: Mode) => void;
  credits: CreditsState | null;
  recharging: boolean;
  onRecharge: () => void;
  exportFormat: ExportFormat;
  onExportFormatChange: (f: ExportFormat) => void;
  onExport: (format: ExportFormat) => void;
  exporting: boolean;
  canExport: boolean;
}

const MODES: { id: Mode; label: string; Icon: typeof Type }[] = [
  { id: "text", label: "Texte vers 3D", Icon: Type },
  { id: "image", label: "Image vers 3D", Icon: ImageIcon },
];

export const EXPORT_FORMATS: { id: ExportFormat; label: string; hint: string }[] = [
  { id: "glb", label: ".GLB", hint: "Un seul fichier, textures et animations incluses" },
  { id: "obj", label: ".OBJ", hint: "Archive .zip : .obj + .mtl + textures PNG" },
];

/** Ferme un menu au clic extérieur ou sur Échap. */
function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, close]);
  return ref;
}

function CreditsMenu({ credits, recharging, onRecharge }: Pick<TopBarProps, "credits" | "recharging" | "onRecharge">) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  const low = credits !== null && credits.balance < credits.cost;

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Crédits"
        className={`flex h-9 items-center gap-2 rounded-lg border px-3 text-[13px] font-semibold tabular-nums transition ${
          low
            ? "border-red-500/40 bg-red-500/10 text-red-200 hover:bg-red-500/15"
            : "border-white/[0.08] bg-ink-800 text-zinc-100 hover:border-white/20"
        }`}
      >
        <Coins className={`h-4 w-4 ${low ? "text-red-300" : "text-amber-300"}`} />
        {credits === null ? <LoaderCircle className="h-3.5 w-3.5 animate-spin text-zinc-500" /> : credits.balance}
        <span className="hidden font-normal text-zinc-400 lg:inline">crédits</span>
      </button>

      {open && credits && (
        <div role="dialog" aria-label="Crédits" className="absolute right-0 top-11 w-64 rounded-xl border border-white/[0.08] bg-ink-850/95 p-4 shadow-2xl backdrop-blur-md">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Solde</p>
          <p className="mt-1 flex items-baseline gap-1.5 text-2xl font-semibold tabular-nums text-white">
            {credits.balance}
            <span className="text-sm font-normal text-zinc-400">crédits</span>
          </p>
          <p className="mt-1 text-xs text-zinc-400">
            1 génération = {credits.cost} crédits · soit {Math.floor(credits.balance / credits.cost)} génération
            {Math.floor(credits.balance / credits.cost) > 1 ? "s" : ""}
          </p>
          <p className="mt-1 text-[11px] text-zinc-500">Crédits remboursés automatiquement si une génération échoue ou est annulée.</p>
          {credits.canRecharge ? (
            <button
              onClick={onRecharge}
              disabled={recharging}
              className="mt-3 flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-amber-400 to-orange-500 text-[13px] font-semibold text-zinc-950 transition hover:brightness-110 disabled:opacity-60"
            >
              {recharging ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              Recharger les crédits (+{credits.rechargeAmount})
            </button>
          ) : (
            <p className="mt-3 rounded-lg bg-white/5 px-3 py-2 text-xs text-zinc-400">La recharge est désactivée sur ce serveur.</p>
          )}
        </div>
      )}
    </div>
  );
}

function ExportButton({
  exportFormat,
  onExportFormatChange,
  onExport,
  exporting,
  canExport,
}: Pick<TopBarProps, "exportFormat" | "onExportFormatChange" | "onExport" | "exporting" | "canExport">) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  const current = EXPORT_FORMATS.find((f) => f.id === exportFormat)!;

  return (
    <div ref={ref} className="relative flex">
      <button
        onClick={() => onExport(exportFormat)}
        disabled={!canExport || exporting}
        className="flex h-9 items-center gap-2 rounded-l-lg bg-white pl-3.5 pr-3 text-[13px] font-semibold text-zinc-900 transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {exporting ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
        <span className="hidden md:inline">Exporter ({current.label})</span>
      </button>
      <button
        onClick={() => setOpen((o) => !o)}
        disabled={!canExport || exporting}
        aria-label="Choisir le format d'export"
        aria-haspopup="menu"
        aria-expanded={open}
        className="grid h-9 w-8 place-items-center rounded-r-lg border-l border-zinc-300 bg-white text-zinc-700 transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div role="menu" className="absolute right-0 top-11 w-72 rounded-xl border border-white/[0.08] bg-ink-850/95 p-1.5 shadow-2xl backdrop-blur-md">
          <p className="px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">Format d&apos;export</p>
          {EXPORT_FORMATS.map((f) => (
            <button
              key={f.id}
              role="menuitem"
              onClick={() => {
                onExportFormatChange(f.id);
                setOpen(false);
                onExport(f.id);
              }}
              className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-white/[0.06]"
            >
              <Download className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-medium text-zinc-100">Exporter en {f.label}</span>
                <span className="block text-[11px] text-zinc-500">{f.hint}</span>
              </span>
              {f.id === exportFormat && <Check className="mt-0.5 h-4 w-4 text-violet-300" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function TopBar(props: TopBarProps) {
  const { mode, onModeChange } = props;
  return (
    <header className="relative z-30 flex h-14 shrink-0 items-center justify-between border-b border-white/[0.06] bg-ink-900/90 px-4 backdrop-blur">
      {/* Logo */}
      <div className="flex items-center gap-2.5">
        <div className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-violet-500 to-fuchsia-500 shadow-lg shadow-violet-500/25">
          <Box className="h-4.5 w-4.5 text-white" strokeWidth={2.2} />
        </div>
        <span className="text-[15px] font-semibold tracking-tight text-white">
          MeshForge <span className="bg-gradient-to-r from-violet-300 to-fuchsia-300 bg-clip-text text-transparent">AI</span>
        </span>
        <span className="ml-1 hidden rounded-md border border-white/10 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-zinc-400 sm:inline">
          Beta
        </span>
      </div>

      {/* Sélecteur de mode */}
      <div
        role="tablist"
        aria-label="Mode de génération"
        className="absolute left-1/2 flex -translate-x-1/2 items-center rounded-xl border border-white/[0.06] bg-ink-800 p-1"
      >
        {MODES.map(({ id, label, Icon }) => {
          const active = mode === id;
          return (
            <button
              key={id}
              role="tab"
              aria-selected={active}
              onClick={() => onModeChange(id)}
              className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-[13px] font-medium transition ${
                active ? "bg-white/10 text-white shadow-inner" : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Icon className="h-4 w-4" />
              <span className="hidden sm:inline">{label}</span>
            </button>
          );
        })}
      </div>

      {/* Crédits + export */}
      <div className="flex items-center gap-2">
        <CreditsMenu credits={props.credits} recharging={props.recharging} onRecharge={props.onRecharge} />
        <ExportButton
          exportFormat={props.exportFormat}
          onExportFormatChange={props.onExportFormatChange}
          onExport={props.onExport}
          exporting={props.exporting}
          canExport={props.canExport}
        />
      </div>
    </header>
  );
}
