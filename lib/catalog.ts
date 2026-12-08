import type { ArtStyle, Generation } from "./types";

/**
 * Catalogue de modèles GLB publics utilisés pour SIMULER la génération.
 * Remplace cette logique par un vrai fournisseur (voir app/api/generate/route.ts).
 */
const KHRONOS = "https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models";
const khronos = (name: string) => `${KHRONOS}/${name}/glTF-Binary/${name}.glb`;

export const ASTRONAUT_URL = "https://modelviewer.dev/shared-assets/models/Astronaut.glb";

export interface DemoModel {
  id: string;
  name: string;
  url: string;
  styles: ArtStyle[];
  keywords: string[];
}

export const DEMO_MODELS: DemoModel[] = [
  { id: "astronaut", name: "Astronaute", url: ASTRONAUT_URL, styles: ["realistic", "stylized"], keywords: ["astronaute", "astronaut", "espace", "space", "cosmonaute"] },
  { id: "helmet", name: "Casque de pilote", url: khronos("DamagedHelmet"), styles: ["realistic", "sculpture"], keywords: ["casque", "helmet", "sci-fi", "scifi", "pilote", "armure"] },
  { id: "fox", name: "Renard", url: khronos("Fox"), styles: ["lowpoly"], keywords: ["renard", "fox", "animal", "loup", "chien"] },
  { id: "duck", name: "Canard", url: khronos("Duck"), styles: ["lowpoly", "stylized"], keywords: ["canard", "duck", "oiseau", "bird"] },
  { id: "character", name: "Personnage", url: khronos("CesiumMan"), styles: ["lowpoly", "stylized"], keywords: ["personnage", "homme", "humain", "character", "avatar", "robot"] },
  { id: "toycar", name: "Voiture jouet", url: khronos("ToyCar"), styles: ["stylized"], keywords: ["voiture", "car", "auto", "jouet", "toy", "vehicule"] },
  { id: "lantern", name: "Lanterne", url: khronos("Lantern"), styles: ["realistic", "stylized"], keywords: ["lanterne", "lantern", "lampe", "lamp", "lumiere"] },
  { id: "camera", name: "Appareil photo ancien", url: khronos("AntiqueCamera"), styles: ["realistic"], keywords: ["appareil", "camera", "photo", "vintage"] },
  { id: "watch", name: "Chronographe", url: khronos("ChronographWatch"), styles: ["realistic"], keywords: ["montre", "watch", "chronographe", "horloge"] },
  { id: "chair", name: "Fauteuil", url: khronos("SheenChair"), styles: ["realistic", "stylized"], keywords: ["chaise", "fauteuil", "chair", "meuble", "siege", "canape"] },
  { id: "boombox", name: "Boombox", url: khronos("BoomBox"), styles: ["realistic", "stylized"], keywords: ["boombox", "radio", "musique", "enceinte", "speaker"] },
  { id: "bottle", name: "Gourde", url: khronos("WaterBottle"), styles: ["realistic"], keywords: ["bouteille", "gourde", "bottle", "eau", "flacon"] },
  { id: "avocado", name: "Avocat", url: khronos("Avocado"), styles: ["stylized", "realistic"], keywords: ["avocat", "avocado", "fruit", "nourriture", "food"] },
  { id: "dragon", name: "Dragon de verre", url: khronos("DragonAttenuation"), styles: ["sculpture"], keywords: ["dragon", "statue", "sculpture", "verre", "glass", "creature"] },
];

/** Minuscules + suppression des accents pour comparer les mots-clés. */
const normalize = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

export function pickDemoModel(prompt: string, style: ArtStyle): DemoModel {
  const text = normalize(prompt);
  const byKeyword = DEMO_MODELS.find((m) => m.keywords.some((k) => text.includes(normalize(k))));
  if (byKeyword) return byKeyword;
  const pool = DEMO_MODELS.filter((m) => m.styles.includes(style));
  const list = pool.length ? pool : DEMO_MODELS;
  return list[Math.floor(Math.random() * list.length)];
}

const minutes = (n: number) => n * 60_000;

/** Historique initial (avant toute génération) pour que la grille ne soit pas vide. */
export function seedHistory(now = Date.now()): Generation[] {
  return [
    { id: "demo-astronaut", name: "Astronaute", url: ASTRONAUT_URL, prompt: "Astronaute en combinaison spatiale blanche", mode: "text", style: "realistic", resolution: 2048, createdAt: now - minutes(4) },
    { id: "demo-helmet", name: "Casque de pilote", url: khronos("DamagedHelmet"), prompt: "Casque de pilote sci-fi usé par les combats", mode: "text", style: "realistic", resolution: 4096, createdAt: now - minutes(26) },
    { id: "demo-fox", name: "Renard", url: khronos("Fox"), prompt: "Renard low-poly qui marche", mode: "text", style: "lowpoly", resolution: 1024, createdAt: now - minutes(95) },
    { id: "demo-toycar", name: "Voiture jouet", url: khronos("ToyCar"), prompt: "Petite voiture jouet rétro", mode: "text", style: "stylized", resolution: 2048, createdAt: now - minutes(60 * 26) },
  ];
}
