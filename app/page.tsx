"use client";

import dynamic from "next/dynamic";

/**
 * Le studio (WebGL, localStorage, génération) ne fonctionne que dans le navigateur :
 * on le charge sans rendu serveur, avec un écran d'attente léger.
 */
const Studio = dynamic(() => import("@/components/Studio"), {
  ssr: false,
  loading: () => (
    <div className="grid h-dvh place-items-center bg-ink-950">
      <div className="flex flex-col items-center gap-3">
        <div className="h-9 w-9 animate-spin rounded-full border-2 border-white/10 border-t-violet-400" />
        <p className="text-sm text-zinc-500">Chargement du studio MeshForge…</p>
      </div>
    </div>
  ),
});

export default function Page() {
  return <Studio />;
}
