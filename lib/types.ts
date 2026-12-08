export type Mode = "text" | "image";

export type ArtStyle = "realistic" | "lowpoly" | "stylized" | "sculpture";

export type Resolution = 1024 | 2048 | 4096;

export type ExportFormat = "glb" | "obj";

export type EnvPreset = "studio" | "city" | "sunset" | "forest" | "night" | "warehouse";

/** Moteurs image → 3D disponibles sur Fal.ai. */
export type Engine = "trellis" | "hunyuan3d";

export const ENGINES: { id: Engine; label: string; hint: string; expectedSeconds: number; maxTexture: number | null }[] = [
  { id: "trellis", label: "TRELLIS", hint: "Rapide, texturé", expectedSeconds: 45, maxTexture: 2048 },
  { id: "hunyuan3d", label: "Hunyuan3D v2", hint: "Géométrie fine", expectedSeconds: 100, maxTexture: null },
];

export interface Generation {
  id: string;
  name: string;
  url: string;
  prompt: string;
  mode: Mode;
  style: ArtStyle;
  resolution: Resolution;
  createdAt: number;
  engine?: Engine;
  /** Textures PBR demandées (false = géométrie seule). Absent = true. */
  pbr?: boolean;
  /** Image de référence (générée par Flux en mode texte, ou image envoyée en mode image). */
  previewUrl?: string;
  /** Miniature (data URL webp) capturée depuis la visionneuse après le 1er chargement. */
  thumbnail?: string;
}

/* ---- Contrat de l'API /api/generate-3d ---- */

/**
 * Deux formats de requête POST, détectés par le serveur via Content-Type :
 *  - Texte → 3D : application/json, corps = Generate3DTextRequest
 *  - Image → 3D : multipart/form-data, champs = image (fichier), style, resolution, engine
 */
export interface Generate3DTextRequest {
  mode: "text";
  prompt: string;
  negativePrompt?: string;
  style: ArtStyle;
  resolution: Resolution;
  engine: Engine;
  /** Générer les textures PBR (Albedo, Roughness, Normal…). */
  pbr: boolean;
}

export const IMAGE_FORM_FIELDS = {
  image: "image",
  style: "style",
  resolution: "resolution",
  engine: "engine",
  pbr: "pbr",
} as const;

export interface Generate3DStarted {
  requestId: string;
  engine: Engine;
  previewUrl: string;
  /** Solde après débit du coût de la génération. */
  balance: number;
}

export type Generate3DStatus =
  | { status: "IN_QUEUE"; queuePosition: number }
  | { status: "IN_PROGRESS"; progress: number | null; log: string | null }
  | { status: "COMPLETED"; glbUrl: string; fileSize: number | null };

export interface ApiErrorBody {
  error: string;
  code: string;
  /** true si les crédits de la génération ont été rendus. */
  refunded?: boolean;
  /** Solde à jour, quand l'erreur touche aux crédits. */
  balance?: number;
}

export interface PbrMaps {
  albedo: boolean;
  roughness: boolean;
  metalness: boolean;
  normal: boolean;
  occlusion: boolean;
}

export interface ModelStats {
  triangles: number;
  vertices: number;
  meshes: number;
  materials: number;
  /** Cartes de texture réellement présentes dans le modèle chargé. */
  maps: PbrMaps;
}

export interface GenerateRequest {
  mode: Mode;
  prompt: string;
  negativePrompt?: string;
  style: ArtStyle;
  resolution: Resolution;
  imageName?: string;
}

export interface GenerateResponse {
  id: string;
  name: string;
  url: string;
}

export const STYLES: { id: ArtStyle; label: string; hint: string }[] = [
  { id: "realistic", label: "Réaliste", hint: "PBR, détails fins" },
  { id: "lowpoly", label: "Low-Poly", hint: "Facettes nettes" },
  { id: "stylized", label: "Stylisé", hint: "Cartoon, couleurs vives" },
  { id: "sculpture", label: "Sculpture", hint: "Formes organiques" },
];

export const RESOLUTIONS: Resolution[] = [1024, 2048, 4096];

export const ENVIRONMENTS: { id: EnvPreset; label: string }[] = [
  { id: "studio", label: "Studio" },
  { id: "city", label: "Ville" },
  { id: "sunset", label: "Coucher de soleil" },
  { id: "forest", label: "Forêt" },
  { id: "warehouse", label: "Entrepôt" },
  { id: "night", label: "Nuit" },
];

export const styleLabel = (s: ArtStyle) => STYLES.find((x) => x.id === s)?.label ?? s;
