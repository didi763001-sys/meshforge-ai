"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CircleAlert, CircleCheck, Info, WifiOff, X } from "lucide-react";

export type ToastKind = "success" | "error" | "info" | "offline";

export interface ToastInput {
  kind: ToastKind;
  title: string;
  message?: string;
  action?: { label: string; onClick: () => void };
  /** ms ; 0 = reste affiché jusqu'à fermeture. */
  duration?: number;
  /** Un toast avec la même clé remplace le précédent (évite les doublons). */
  key?: string;
}

interface Toast extends ToastInput {
  id: number;
}

const DEFAULT_DURATION: Record<ToastKind, number> = { success: 3500, info: 5000, error: 9000, offline: 0 };
const MAX_TOASTS = 4;

/** File de notifications non bloquantes. */
export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((idOrKey: number | string) => {
    setToasts((list) => list.filter((t) => (typeof idOrKey === "number" ? t.id !== idOrKey : t.key !== idOrKey)));
  }, []);

  const push = useCallback((input: ToastInput) => {
    const id = nextId.current++;
    setToasts((list) => {
      const rest = input.key ? list.filter((t) => t.key !== input.key) : list;
      return [...rest, { ...input, id }].slice(-MAX_TOASTS);
    });
    return id;
  }, []);

  return { toasts, push, dismiss };
}

const STYLES: Record<ToastKind, { box: string; icon: typeof Info; iconClass: string }> = {
  success: { box: "border-emerald-500/25 bg-emerald-950/85", icon: CircleCheck, iconClass: "text-emerald-300" },
  error: { box: "border-red-500/30 bg-red-950/90", icon: CircleAlert, iconClass: "text-red-300" },
  info: { box: "border-sky-500/25 bg-sky-950/85", icon: Info, iconClass: "text-sky-300" },
  offline: { box: "border-amber-500/30 bg-amber-950/90", icon: WifiOff, iconClass: "text-amber-300" },
};

function ToastItem({ toast, onDismiss }: { toast: Toast; onDismiss: () => void }) {
  const duration = toast.duration ?? DEFAULT_DURATION[toast.kind];
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (!duration || paused) return;
    const t = window.setTimeout(onDismiss, duration);
    return () => window.clearTimeout(t);
  }, [duration, paused, onDismiss]);

  const s = STYLES[toast.kind];
  const Icon = s.icon;
  return (
    <div
      role={toast.kind === "error" ? "alert" : "status"}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className={`pointer-events-auto flex w-[340px] gap-3 rounded-xl border px-3.5 py-3 text-zinc-100 shadow-2xl shadow-black/40 backdrop-blur-md ${s.box}`}
    >
      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${s.iconClass}`} />
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-semibold leading-snug">{toast.title}</p>
        {toast.message && <p className="mt-0.5 text-xs leading-relaxed text-zinc-300">{toast.message}</p>}
        {toast.action && (
          <button
            onClick={() => {
              toast.action!.onClick();
              onDismiss();
            }}
            className="mt-2 rounded-md bg-white/10 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-white/20"
          >
            {toast.action.label}
          </button>
        )}
      </div>
      <button onClick={onDismiss} aria-label="Fermer la notification" className="-mr-1 -mt-1 grid h-6 w-6 shrink-0 place-items-center rounded-md text-zinc-400 hover:bg-white/10 hover:text-white">
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

export default function Toaster({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: number) => void }) {
  return (
    <div aria-live="polite" className="pointer-events-none fixed right-4 top-[68px] z-50 flex flex-col items-end gap-2">
      {toasts.map((t) => (
        <ToastItem key={t.id} toast={t} onDismiss={() => onDismiss(t.id)} />
      ))}
    </div>
  );
}
