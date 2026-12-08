"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Focus, Grid3x3, Hexagon, RotateCw, Sun } from "lucide-react";
import { ENVIRONMENTS, type EnvPreset } from "@/lib/types";

interface ViewerToolbarProps {
  autoRotate: boolean;
  onToggleAutoRotate: () => void;
  wireframe: boolean;
  onToggleWireframe: () => void;
  showGrid: boolean;
  onToggleGrid: () => void;
  environment: EnvPreset;
  onEnvironmentChange: (e: EnvPreset) => void;
  onResetView: () => void;
}

function ToolButton({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      className={`group relative grid h-9 w-9 place-items-center rounded-lg transition ${
        active ? "bg-violet-500/20 text-violet-200" : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
      }`}
    >
      {children}
      <span className="pointer-events-none absolute -top-9 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md bg-black/90 px-2 py-1 text-[11px] font-medium text-zinc-200 opacity-0 transition group-hover:opacity-100">
        {label}
      </span>
    </button>
  );
}

export default function ViewerToolbar(p: ViewerToolbarProps) {
  const [envOpen, setEnvOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!envOpen) return;
    const close = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setEnvOpen(false);
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [envOpen]);

  const envLabel = ENVIRONMENTS.find((e) => e.id === p.environment)?.label;

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-5 z-10 flex justify-center">
      <div className="pointer-events-auto flex items-center gap-1 rounded-2xl border border-white/[0.08] bg-ink-850/85 p-1.5 shadow-2xl shadow-black/50 backdrop-blur-md">
        <ToolButton label="Rotation automatique" active={p.autoRotate} onClick={p.onToggleAutoRotate}>
          <RotateCw className="h-4.5 w-4.5" />
        </ToolButton>
        <ToolButton label="Fil de fer (wireframe)" active={p.wireframe} onClick={p.onToggleWireframe}>
          <Hexagon className="h-4.5 w-4.5" />
        </ToolButton>
        <ToolButton label="Grille" active={p.showGrid} onClick={p.onToggleGrid}>
          <Grid3x3 className="h-4.5 w-4.5" />
        </ToolButton>

        <div className="mx-1 h-6 w-px bg-white/10" />

        {/* Éclairage environnemental */}
        <div ref={menuRef} className="relative">
          <button
            onClick={() => setEnvOpen((o) => !o)}
            aria-haspopup="menu"
            aria-expanded={envOpen}
            className={`flex h-9 items-center gap-2 rounded-lg px-2.5 text-[13px] transition ${
              envOpen ? "bg-white/[0.08] text-white" : "text-zinc-300 hover:bg-white/[0.06]"
            }`}
          >
            <Sun className="h-4.5 w-4.5 text-amber-300" />
            <span className="hidden sm:inline">{envLabel}</span>
          </button>
          {envOpen && (
            <div
              role="menu"
              className="absolute bottom-12 left-1/2 w-48 -translate-x-1/2 overflow-hidden rounded-xl border border-white/[0.08] bg-ink-850/95 p-1 shadow-2xl backdrop-blur-md"
            >
              <p className="px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">Éclairage HDRI</p>
              {ENVIRONMENTS.map((env) => (
                <button
                  key={env.id}
                  role="menuitemradio"
                  aria-checked={env.id === p.environment}
                  onClick={() => {
                    p.onEnvironmentChange(env.id);
                    setEnvOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[13px] text-zinc-300 hover:bg-white/[0.06] hover:text-white"
                >
                  {env.label}
                  {env.id === p.environment && <Check className="h-4 w-4 text-violet-300" />}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="mx-1 h-6 w-px bg-white/10" />

        <ToolButton label="Recadrer la vue" onClick={p.onResetView}>
          <Focus className="h-4.5 w-4.5" />
        </ToolButton>
      </div>
    </div>
  );
}
