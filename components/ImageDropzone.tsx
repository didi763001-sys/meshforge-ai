"use client";

import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { CircleAlert, ImagePlus, Lightbulb, LoaderCircle, RefreshCw, Trash2 } from "lucide-react";
import { ACCEPT_ATTR, ImageInputError, formatBytes, prepareImage, type ImageInput } from "@/lib/image-input";

interface ImageDropzoneProps {
  image: ImageInput | null;
  onImageChange: (img: ImageInput | null) => void;
  disabled?: boolean;
}

/** Fond en damier pour voir la transparence des PNG détourés. */
const CHECKER =
  "bg-[conic-gradient(#1b1e27_90deg,#14161d_90deg_180deg,#1b1e27_180deg_270deg,#14161d_270deg)] bg-[length:20px_20px]";

export default function ImageDropzone({ image, onImageChange, disabled }: ImageDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (file: File | null | undefined) => {
      if (!file || disabled) return;
      setError(null);
      setBusy(true);
      try {
        onImageChange(await prepareImage(file));
      } catch (e) {
        setError(e instanceof ImageInputError ? e.message : "Impossible d'importer cette image.");
      } finally {
        setBusy(false);
      }
    },
    [disabled, onImageChange],
  );

  // Le message d'erreur disparaît de lui-même après quelques secondes
  useEffect(() => {
    if (!error) return;
    const t = window.setTimeout(() => setError(null), 6000);
    return () => window.clearTimeout(t);
  }, [error]);

  // Coller une image depuis le presse-papiers (Ctrl+V)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = Array.from(e.clipboardData?.files ?? []).find((f) => f.type.startsWith("image/"));
      if (file) {
        e.preventDefault();
        load(file);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [load]);

  // Gestion du survol avec compteur pour éviter le clignotement sur les éléments enfants
  const dragHandlers = {
    onDragEnter: (e: DragEvent) => {
      e.preventDefault();
      if (disabled) return;
      dragDepth.current++;
      setDragging(true);
    },
    onDragOver: (e: DragEvent) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = disabled ? "none" : "copy";
    },
    onDragLeave: () => {
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDragging(false);
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      const files = Array.from(e.dataTransfer.files);
      if (files.length > 1) setError("Une seule image à la fois : la première a été utilisée.");
      load(files[0]);
    },
  };

  const browse = () => inputRef.current?.click();

  return (
    <div className="space-y-2.5">
      {image ? (
        <div
          {...dragHandlers}
          className={`group relative overflow-hidden rounded-xl border transition ${
            dragging ? "border-violet-400 ring-4 ring-violet-500/15" : "border-white/[0.08]"
          }`}
        >
          <div className={`relative grid aspect-square place-items-center ${CHECKER}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={image.previewUrl} alt={`Aperçu : ${image.name}`} className="max-h-full max-w-full object-contain" draggable={false} />
            {dragging && (
              <div className="absolute inset-0 grid place-items-center bg-violet-950/70 text-[13px] font-medium text-violet-100 backdrop-blur-sm">
                Déposer pour remplacer
              </div>
            )}
            {busy && (
              <div className="absolute inset-0 grid place-items-center bg-black/50">
                <LoaderCircle className="h-6 w-6 animate-spin text-white" />
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 border-t border-white/[0.06] bg-ink-800 px-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium text-zinc-200" title={image.name}>
                {image.name}
              </p>
              <p className="text-[10px] tabular-nums text-zinc-500">
                {image.width}×{image.height} px · {formatBytes(image.blob.size)}
                {image.blob.size < image.originalBytes && <> (orig. {formatBytes(image.originalBytes)})</>}
              </p>
            </div>
            <button
              onClick={browse}
              disabled={disabled}
              title="Remplacer l'image"
              aria-label="Remplacer l'image"
              className="grid h-7 w-7 place-items-center rounded-lg text-zinc-400 transition hover:bg-white/[0.06] hover:text-white disabled:opacity-40"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => {
                setError(null);
                onImageChange(null);
              }}
              disabled={disabled}
              title="Supprimer l'image"
              aria-label="Supprimer l'image"
              className="grid h-7 w-7 place-items-center rounded-lg text-zinc-400 transition hover:bg-red-500/10 hover:text-red-300 disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={browse}
          disabled={disabled || busy}
          {...dragHandlers}
          className={`flex aspect-square w-full flex-col items-center justify-center gap-2.5 rounded-xl border-2 border-dashed px-6 text-center transition ${
            dragging
              ? "scale-[1.01] border-violet-400 bg-violet-500/10"
              : "border-white/12 bg-ink-800 hover:border-white/25 hover:bg-ink-700/60"
          } disabled:cursor-not-allowed disabled:opacity-60`}
        >
          <div className={`grid h-12 w-12 place-items-center rounded-full transition ${dragging ? "bg-violet-500/25" : "bg-white/5"}`}>
            {busy ? <LoaderCircle className="h-5 w-5 animate-spin text-zinc-300" /> : <ImagePlus className={`h-5 w-5 ${dragging ? "text-violet-200" : "text-zinc-300"}`} />}
          </div>
          <span className="text-[13px] font-medium text-zinc-100">{dragging ? "Dépose ton image" : "Glisse-dépose une image"}</span>
          <span className="text-xs leading-relaxed text-zinc-500">
            ou <span className="text-violet-300 underline-offset-2 group-hover:underline">parcours tes fichiers</span>, ou colle-la avec{" "}
            <kbd className="font-sans">Ctrl</kbd>+<kbd className="font-sans">V</kbd>
          </span>
          <span className="mt-1 flex gap-1">
            {["PNG", "JPG", "WEBP"].map((f) => (
              <span key={f} className="rounded border border-white/10 px-1.5 py-0.5 text-[10px] font-medium text-zinc-400">
                {f}
              </span>
            ))}
            <span className="rounded border border-white/10 px-1.5 py-0.5 text-[10px] font-medium text-zinc-400">≤ 20 Mo</span>
          </span>
        </button>
      )}

      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT_ATTR}
        className="hidden"
        onChange={(e) => {
          load(e.target.files?.[0]);
          e.target.value = "";
        }}
      />

      {error && (
        <p role="alert" className="flex items-start gap-1.5 text-[11px] leading-snug text-red-300">
          <CircleAlert className="mt-px h-3.5 w-3.5 shrink-0" />
          {error}
        </p>
      )}

      <div className="flex gap-2 rounded-lg bg-white/[0.02] px-3 py-2 text-[11px] leading-relaxed text-zinc-500">
        <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300/80" />
        <p>Un seul objet, entier, bien éclairé, sur fond uni ou détouré (PNG transparent) donne les meilleurs résultats.</p>
      </div>
    </div>
  );
}
