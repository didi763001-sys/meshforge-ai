/**
 * Préparation côté navigateur de l'image envoyée en mode « Image vers 3D ».
 * L'image est vérifiée, décodée, réduite (1536 px max) et ré-encodée en Blob :
 * elle part ensuite en multipart/form-data vers /api/generate-3d.
 */

export const ACCEPTED_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export const ACCEPT_ATTR = ACCEPTED_TYPES.join(",");
/** Taille max du fichier choisi par l'utilisateur (avant réduction). */
export const MAX_SOURCE_BYTES = 20 * 1024 * 1024;
const MAX_SIDE = 1536;
const MIN_SIDE = 128;
/** Poids max envoyé au serveur (limite Vercel : 4,5 Mo pour toute la requête). */
const MAX_UPLOAD_BYTES = 3.5 * 1024 * 1024;

export interface ImageInput {
  name: string;
  /** Image réduite prête à l'envoi. */
  blob: Blob;
  /** Object URL pour la prévisualisation (à révoquer quand l'image change). */
  previewUrl: string;
  width: number;
  height: number;
  originalBytes: number;
}

export class ImageInputError extends Error {}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} o`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} Ko`;
  return `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} Mo`;
}

export async function prepareImage(file: File): Promise<ImageInput> {
  if (!(ACCEPTED_TYPES as readonly string[]).includes(file.type)) {
    throw new ImageInputError("Format non pris en charge. Utilise une image PNG, JPG ou WEBP.");
  }
  if (file.size > MAX_SOURCE_BYTES) {
    throw new ImageInputError(`Image trop lourde (${formatBytes(file.size)}). Maximum : ${formatBytes(MAX_SOURCE_BYTES)}.`);
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file); // respecte l'orientation EXIF
  } catch {
    throw new ImageInputError("Impossible de lire cette image : le fichier est peut-être corrompu.");
  }

  if (Math.min(bitmap.width, bitmap.height) < MIN_SIDE) {
    bitmap.close();
    throw new ImageInputError(`Image trop petite (${bitmap.width}×${bitmap.height}). Minimum : ${MIN_SIDE} px de côté.`);
  }

  const encode = async (maxSide: number, type: string) => {
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new ImageInputError("Canvas indisponible dans ce navigateur.");
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.9));
    if (!blob) throw new ImageInputError("La conversion de l'image a échoué.");
    return { blob, width: canvas.width, height: canvas.height };
  };

  // PNG garde la transparence (objet détouré = meilleure reconstruction 3D).
  // Si l'image est trop lourde, on bascule en JPEG puis on réduit sa taille.
  const preferred = file.type === "image/jpeg" ? "image/jpeg" : "image/png";
  const attempts: [number, string][] = [
    [MAX_SIDE, preferred],
    [MAX_SIDE, "image/jpeg"],
    [1280, "image/jpeg"],
    [1024, "image/jpeg"],
  ];
  let result: { blob: Blob; width: number; height: number } | null = null;
  try {
    for (const [side, type] of attempts) {
      result = await encode(side, type);
      if (result.blob.size <= MAX_UPLOAD_BYTES) break;
    }
  } finally {
    bitmap.close();
  }
  if (!result || result.blob.size > MAX_UPLOAD_BYTES) {
    throw new ImageInputError("Impossible de réduire cette image sous 3,5 Mo. Essaie une image plus simple.");
  }
  const { blob, width, height } = result;

  return {
    name: file.name,
    blob,
    previewUrl: URL.createObjectURL(blob),
    width,
    height,
    originalBytes: file.size,
  };
}

/** Nom lisible tiré du nom de fichier (« photo_vase-bleu.png » → « Photo vase bleu »). */
export function nameFromFile(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
  if (!base) return "Modèle depuis image";
  const short = base.length > 32 ? `${base.slice(0, 31)}…` : base;
  return short.charAt(0).toUpperCase() + short.slice(1);
}
