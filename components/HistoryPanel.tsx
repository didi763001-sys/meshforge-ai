"use client";

import { Box, History, ImageIcon, Trash2, Type, X } from "lucide-react";
import { styleLabel, type Generation } from "@/lib/types";
import { timeAgo } from "@/lib/storage";

interface HistoryPanelProps {
  items: Generation[];
  currentId: string;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onClear: () => void;
}

export default function HistoryPanel({ items, currentId, onSelect, onDelete, onClear }: HistoryPanelProps) {
  return (
    <aside className="hidden w-[280px] shrink-0 flex-col border-l border-white/[0.06] bg-ink-900 lg:flex">
      <div className="flex h-12 items-center justify-between border-b border-white/[0.06] px-4">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-zinc-400" />
          <h3 className="text-[13px] font-semibold text-zinc-200">Historique</h3>
          <span className="rounded-md bg-white/5 px-1.5 text-[11px] tabular-nums text-zinc-500">{items.length}</span>
        </div>
        {items.length > 0 && (
          <button
            onClick={onClear}
            className="flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] text-zinc-500 transition hover:bg-white/5 hover:text-red-300"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Vider
          </button>
        )}
      </div>

      <div className="scroll-thin flex-1 overflow-y-auto p-3">
        {items.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
            <Box className="h-8 w-8 text-zinc-700" />
            <p className="text-xs text-zinc-500">Tes générations apparaîtront ici.</p>
          </div>
        ) : (
          <ul className="grid grid-cols-2 gap-2.5">
            {items.map((item) => {
              const active = item.id === currentId;
              const ModeIcon = item.mode === "image" ? ImageIcon : Type;
              return (
                <li key={item.id} className="group relative">
                  <button
                    onClick={() => onSelect(item.id)}
                    title={item.prompt}
                    className={`block w-full overflow-hidden rounded-xl border text-left transition ${
                      active
                        ? "border-violet-500/80 ring-2 ring-violet-500/25"
                        : "border-white/[0.07] hover:border-white/25"
                    }`}
                  >
                    <div className="relative aspect-square bg-[radial-gradient(circle_at_50%_35%,#1d1f2b,#0e1016)]">
                      {item.thumbnail || item.previewUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={item.thumbnail ?? item.previewUrl} alt={item.name} className="h-full w-full object-cover" />
                      ) : (
                        <div className="grid h-full w-full place-items-center">
                          <Box className="h-7 w-7 text-zinc-600" strokeWidth={1.5} />
                        </div>
                      )}
                      <span className="absolute left-1.5 top-1.5 grid h-5 w-5 place-items-center rounded-md bg-black/55 backdrop-blur">
                        <ModeIcon className="h-3 w-3 text-zinc-300" />
                      </span>
                      <span className="absolute bottom-1.5 right-1.5 rounded bg-black/55 px-1 text-[10px] font-medium tabular-nums text-zinc-300 backdrop-blur">
                        {item.resolution / 1024}K
                      </span>
                    </div>
                    <div className="bg-ink-850 px-2 py-1.5">
                      <p className="truncate text-xs font-medium text-zinc-200">{item.name}</p>
                      <p className="truncate text-[10px] text-zinc-500">
                        {styleLabel(item.style)} · {timeAgo(item.createdAt)}
                      </p>
                    </div>
                  </button>
                  <button
                    onClick={() => onDelete(item.id)}
                    aria-label={`Supprimer ${item.name}`}
                    className="absolute right-1.5 top-1.5 grid h-5 w-5 place-items-center rounded-md bg-black/60 text-zinc-300 opacity-0 backdrop-blur transition hover:text-white group-hover:opacity-100"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}
