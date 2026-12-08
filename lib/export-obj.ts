import * as THREE from "three";
import { OBJExporter } from "three/examples/jsm/exporters/OBJExporter.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { strToU8, zipSync } from "three/examples/jsm/libs/fflate.module.js";

/**
 * Export OBJ complet dans un .zip :
 *   modele.obj  +  modele.mtl  +  textures/*.png
 *
 * L'OBJExporter de three.js n'écrit que la géométrie (un seul matériau par mesh,
 * pas de .mtl). On complète donc ici :
 *  - découpage des meshes multi-matériaux (un sous-mesh par groupe),
 *  - inversion de l'axe V des UV (convention glTF → convention OBJ),
 *  - écriture du .mtl (couleur, opacité, rugosité, métal + cartes),
 *  - extraction des textures en PNG ; la texture glTF combinée « métal/rugosité »
 *    est séparée en deux cartes en niveaux de gris (rugosité = canal G, métal = canal B).
 */

type PbrMaterial = THREE.MeshStandardMaterial & Partial<THREE.MeshPhysicalMaterial>;
type Channel = "rgba" | "g" | "b";

const MAX_TEXTURE_SIDE = 4096;

function safeName(s: string) {
  return s.replace(/[^\w-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 48) || "modele";
}

/** Dessine une texture dans un canvas ; extrait un canal en niveaux de gris si demandé. */
async function textureToPng(texture: THREE.Texture, channel: Channel): Promise<Uint8Array | null> {
  const image = texture.image as (CanvasImageSource & { width: number; height: number }) | undefined;
  if (!image || !image.width || !image.height) return null;

  const scale = Math.min(1, MAX_TEXTURE_SIDE / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const ctx = canvas.getContext("2d", { willReadFrequently: channel !== "rgba" });
  if (!ctx) return null;
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);

  if (channel !== "rgba") {
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const px = data.data;
    const offset = channel === "g" ? 1 : 2;
    for (let i = 0; i < px.length; i += 4) {
      const v = px[i + offset];
      px[i] = px[i + 1] = px[i + 2] = v;
      px[i + 3] = 255;
    }
    ctx.putImageData(data, 0, 0);
  }

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}

/** Copie de géométrie avec V inversé, restreinte à un groupe si besoin. */
function prepareGeometry(source: THREE.BufferGeometry, group?: { start: number; count: number }): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(source.attributes)) {
    if (name === "position" || name === "normal" || name === "uv") geo.setAttribute(name, attr.clone());
  }
  const uv = geo.getAttribute("uv") as THREE.BufferAttribute | undefined;
  if (uv) for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));

  if (group) {
    const indices: number[] = [];
    const src = source.index;
    for (let i = group.start; i < group.start + group.count; i++) indices.push(src ? src.getX(i) : i);
    geo.setIndex(indices);
  } else if (source.index) {
    geo.setIndex(source.index.clone());
  }
  return geo;
}

export async function exportObjZip(root: THREE.Object3D, baseName: string): Promise<Blob> {
  const base = safeName(baseName);
  const source = cloneSkinned(root);
  source.updateMatrixWorld(true);

  const exportRoot = new THREE.Group();
  const materialNames = new Map<string, string>(); // uuid → nom MTL
  const materials: { name: string; material: PbrMaterial }[] = [];

  const nameFor = (m: THREE.Material) => {
    let name = materialNames.get(m.uuid);
    if (!name) {
      name = `${safeName(m.name || "materiau")}_${materials.length}`;
      materialNames.set(m.uuid, name);
      materials.push({ name, material: m as PbrMaterial });
    }
    return name;
  };

  const addMesh = (geometry: THREE.BufferGeometry, material: THREE.Material, matrixWorld: THREE.Matrix4) => {
    const proxy = new THREE.MeshBasicMaterial();
    proxy.name = nameFor(material); // OBJExporter écrit « usemtl <nom> »
    const mesh = new THREE.Mesh(geometry, proxy);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(matrixWorld);
    exportRoot.add(mesh);
  };

  source.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.visible) return;
    const geo = mesh.geometry as THREE.BufferGeometry;
    if (Array.isArray(mesh.material)) {
      const groups = geo.groups.length ? geo.groups : [{ start: 0, count: geo.index?.count ?? geo.getAttribute("position").count, materialIndex: 0 }];
      for (const g of groups) {
        const mat = mesh.material[g.materialIndex ?? 0];
        if (mat) addMesh(prepareGeometry(geo, g), mat, mesh.matrixWorld);
      }
    } else {
      addMesh(prepareGeometry(geo), mesh.material, mesh.matrixWorld);
    }
  });

  if (!exportRoot.children.length) throw new Error("Aucune géométrie à exporter.");
  exportRoot.updateMatrixWorld(true);

  // ---- .obj ----
  const obj = `# Exporté par MeshForge AI\nmtllib ${base}.mtl\n` + new OBJExporter().parse(exportRoot);

  // ---- textures + .mtl ----
  const files: Record<string, Uint8Array> = {};
  const written = new Map<string, string>(); // `${uuid}:${canal}` → chemin

  const writeTexture = async (tex: THREE.Texture | null | undefined, channel: Channel, suffix: string, matName: string) => {
    if (!tex) return null;
    const key = `${tex.uuid}:${channel}`;
    const existing = written.get(key);
    if (existing) return existing;
    const png = await textureToPng(tex, channel);
    if (!png) return null;
    const path = `textures/${matName}_${suffix}.png`;
    files[path] = png;
    written.set(key, path);
    return path;
  };

  const lines: string[] = ["# Matériaux exportés par MeshForge AI", ""];
  for (const { name, material: m } of materials) {
    const c = m.color ?? new THREE.Color(1, 1, 1);
    lines.push(`newmtl ${name}`);
    lines.push(`Kd ${c.r.toFixed(4)} ${c.g.toFixed(4)} ${c.b.toFixed(4)}`);
    lines.push("Ka 0 0 0", "Ks 0.04 0.04 0.04");
    lines.push(`d ${(m.opacity ?? 1).toFixed(3)}`);
    if (typeof m.roughness === "number") {
      lines.push(`Ns ${Math.round((1 - m.roughness) ** 2 * 1000)}`);
      lines.push(`Pr ${m.roughness.toFixed(3)}`);
    }
    if (typeof m.metalness === "number") lines.push(`Pm ${m.metalness.toFixed(3)}`);
    if (m.emissive && m.emissive.getHex() !== 0) lines.push(`Ke ${m.emissive.r.toFixed(4)} ${m.emissive.g.toFixed(4)} ${m.emissive.b.toFixed(4)}`);
    lines.push("illum 2");

    const albedo = await writeTexture(m.map, "rgba", "albedo", name);
    if (albedo) lines.push(`map_Kd ${albedo}`);
    // glTF : rugosité (G) et métal (B) partagent souvent la même texture → deux cartes séparées.
    const rough = await writeTexture(m.roughnessMap, "g", "roughness", name);
    if (rough) lines.push(`map_Pr ${rough}`);
    const metal = await writeTexture(m.metalnessMap, "b", "metalness", name);
    if (metal) lines.push(`map_Pm ${metal}`);
    const normal = await writeTexture(m.normalMap, "rgba", "normal", name);
    if (normal) lines.push(`map_Bump ${normal}`, `norm ${normal}`);
    const emissive = await writeTexture(m.emissiveMap, "rgba", "emissive", name);
    if (emissive) lines.push(`map_Ke ${emissive}`);
    if (m.alphaMap) {
      const alpha = await writeTexture(m.alphaMap, "g", "alpha", name);
      if (alpha) lines.push(`map_d ${alpha}`);
    }
    lines.push("");
  }

  files[`${base}.obj`] = strToU8(obj);
  files[`${base}.mtl`] = strToU8(lines.join("\n"));

  const zipped = zipSync(files, { level: 6 });
  return new Blob([zipped as BlobPart], { type: "application/zip" });
}
