"use client";

import * as THREE from "three";
import { Component, Suspense, useEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { ContactShadows, Environment, Grid, Html, Lightformer, OrbitControls, useAnimations, useGLTF, useProgress } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { exportObjZip } from "@/lib/export-obj";
import type { EnvPreset, ModelStats } from "@/lib/types";

/** API impérative exposée à la page (miniature + export). */
export interface ViewerHandle {
  capture: (size?: number) => string | null;
  exportGLB: (filename: string) => Promise<void>;
  /** Archive .zip contenant .obj + .mtl + textures PNG. */
  exportOBJ: (filename: string) => Promise<void>;
}

interface ViewerProps {
  url: string;
  /** true = retire les textures (option « Générer les textures PBR » désactivée). */
  untextured: boolean;
  autoRotate: boolean;
  wireframe: boolean;
  environment: EnvPreset;
  showGrid: boolean;
  /** Incrémenter pour recadrer la caméra. */
  viewKey: number;
  handleRef: RefObject<ViewerHandle | null>;
  onLoaded: (stats: ModelStats) => void;
  onError: (message: string) => void;
}

const CAMERA_POSITION = new THREE.Vector3(3.4, 2.1, 4.4);
const CAMERA_TARGET = new THREE.Vector3(0, 0.85, 0);
/** Taille max (en unités) à laquelle chaque modèle est normalisé pour l'affichage. */
const FIT_SIZE = 2;

type MeshLike = THREE.Mesh & { material: THREE.Material | THREE.Material[] };
const materialsOf = (m: MeshLike) => (Array.isArray(m.material) ? m.material : [m.material]);

function computeStats(root: THREE.Object3D): ModelStats {
  let triangles = 0;
  let vertices = 0;
  let meshes = 0;
  const mats = new Set<string>();
  const maps = { albedo: false, roughness: false, metalness: false, normal: false, occlusion: false };
  root.traverse((o) => {
    const mesh = o as MeshLike;
    if (!mesh.isMesh) return;
    meshes++;
    const geo = mesh.geometry as THREE.BufferGeometry;
    const pos = geo.getAttribute("position");
    if (pos) vertices += pos.count;
    triangles += geo.index ? geo.index.count / 3 : pos ? pos.count / 3 : 0;
    materialsOf(mesh).forEach((m) => {
      mats.add(m.uuid);
      const std = m as THREE.MeshStandardMaterial;
      maps.albedo ||= Boolean(std.map);
      maps.roughness ||= Boolean(std.roughnessMap);
      maps.metalness ||= Boolean(std.metalnessMap);
      maps.normal ||= Boolean(std.normalMap);
      maps.occlusion ||= Boolean(std.aoMap);
    });
  });
  return { triangles: Math.round(triangles), vertices, meshes, materials: mats.size, maps };
}

/** Retire toutes les textures : rendu « argile » (géométrie seule). */
function stripTextures(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as MeshLike;
    if (!mesh.isMesh) return;
    materialsOf(mesh).forEach((m) => {
      const std = m as THREE.MeshStandardMaterial;
      for (const key of ["map", "roughnessMap", "metalnessMap", "normalMap", "aoMap", "emissiveMap", "bumpMap", "alphaMap"] as const) {
        if (key in std) (std as unknown as Record<string, unknown>)[key] = null;
      }
      std.color?.set("#b9bdc7");
      if ("roughness" in std) std.roughness = 0.75;
      if ("metalness" in std) std.metalness = 0;
      std.needsUpdate = true;
    });
  });
}

function download(blob: Blob, filename: string) {
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

/* ------------------------------------------------------------------ */
/* Modèle chargé                                                       */
/* ------------------------------------------------------------------ */

function Model({
  url,
  untextured,
  wireframe,
  onReady,
}: {
  url: string;
  untextured: boolean;
  wireframe: boolean;
  onReady: (object: THREE.Object3D, clips: THREE.AnimationClip[]) => void;
}) {
  const gltf = useGLTF(url);

  // Clone (compatible squelettes) + matériaux propres pour ne pas polluer le cache.
  const object = useMemo(() => {
    const root = cloneSkinned(gltf.scene);
    root.traverse((o) => {
      const mesh = o as MeshLike;
      if (!mesh.isMesh) return;
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map((m) => m.clone()) : mesh.material.clone();
    });
    if (untextured) stripTextures(root);
    return root;
  }, [gltf.scene, untextured]);

  // Normalisation : centré en X/Z, posé sur le sol, taille max = FIT_SIZE.
  const { scale, offset } = useMemo(() => {
    const box = new THREE.Box3().setFromObject(object);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const max = Math.max(size.x, size.y, size.z) || 1;
    return {
      scale: FIT_SIZE / max,
      offset: [-center.x, -box.min.y, -center.z] as [number, number, number],
    };
  }, [object]);

  const { actions, names } = useAnimations(gltf.animations, object);
  useEffect(() => {
    const action = names[0] ? actions[names[0]] : null;
    action?.reset().fadeIn(0.3).play();
    return () => {
      action?.fadeOut(0.2);
    };
  }, [actions, names]);

  useEffect(() => {
    object.traverse((o) => {
      const mesh = o as MeshLike;
      if (!mesh.isMesh) return;
      materialsOf(mesh).forEach((m) => {
        (m as THREE.MeshStandardMaterial).wireframe = wireframe;
      });
    });
  }, [object, wireframe]);

  useEffect(() => {
    onReady(object, gltf.animations);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [object]);

  return (
    <group scale={scale}>
      <group position={offset}>
        <primitive object={object} />
      </group>
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* Pont entre la scène R3F et la page (capture, export, caméra)        */
/* ------------------------------------------------------------------ */

function SceneBridge({
  handleRef,
  objectRef,
  clipsRef,
  controlsRef,
  viewKey,
}: {
  handleRef: RefObject<ViewerHandle | null>;
  objectRef: RefObject<THREE.Object3D | null>;
  clipsRef: RefObject<THREE.AnimationClip[]>;
  controlsRef: RefObject<OrbitControlsImpl | null>;
  viewKey: number;
}) {
  const { gl, scene, camera } = useThree();

  useEffect(() => {
    handleRef.current = {
      capture: (size = 256) => {
        gl.render(scene, camera);
        const src = gl.domElement;
        const side = Math.min(src.width, src.height) * 0.72; // recadrage serré sur le modèle
        const out = document.createElement("canvas");
        out.width = size;
        out.height = size;
        const ctx = out.getContext("2d");
        if (!ctx || side === 0) return null;
        ctx.fillStyle = "#0e1016";
        ctx.fillRect(0, 0, size, size);
        ctx.drawImage(src, (src.width - side) / 2, (src.height - side) / 2, side, side, 0, 0, size, size);
        return out.toDataURL("image/webp", 0.82);
      },
      exportGLB: async (filename: string) => {
        const object = objectRef.current;
        if (!object) throw new Error("Aucun modèle chargé.");
        const exporter = new GLTFExporter();
        const result = await exporter.parseAsync(object, {
          binary: true,
          animations: clipsRef.current ?? [],
          onlyVisible: true,
        });
        download(new Blob([result as ArrayBuffer], { type: "model/gltf-binary" }), filename);
      },
      exportOBJ: async (filename: string) => {
        const object = objectRef.current;
        if (!object) throw new Error("Aucun modèle chargé.");
        download(await exportObjZip(object, filename.replace(/(-obj)?\.zip$/i, "")), filename);
      },
    };
    return () => {
      handleRef.current = null;
    };
  }, [gl, scene, camera, handleRef, objectRef, clipsRef]);

  // Recadrage de la caméra.
  useEffect(() => {
    camera.position.copy(CAMERA_POSITION);
    const controls = controlsRef.current;
    if (controls) {
      controls.target.copy(CAMERA_TARGET);
      controls.update();
    } else {
      camera.lookAt(CAMERA_TARGET);
    }
  }, [viewKey, camera, controlsRef]);

  return null;
}

/* ------------------------------------------------------------------ */
/* Chargement / erreurs                                                */
/* ------------------------------------------------------------------ */

function Loader() {
  const { progress } = useProgress();
  return (
    <Html center>
      <div className="flex flex-col items-center gap-3 select-none">
        <div className="h-10 w-10 animate-spin rounded-full border-2 border-white/10 border-t-violet-400" />
        <span className="text-xs font-medium tabular-nums text-zinc-400">Chargement du modèle… {Math.round(progress)} %</span>
      </div>
    </Html>
  );
}

class ModelErrorBoundary extends Component<
  { children: ReactNode; onError: (msg: string) => void },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    this.props.onError(error instanceof Error ? error.message : "Erreur de chargement du modèle.");
  }
  render() {
    if (this.state.failed) {
      return (
        <Html center>
          <div className="w-64 rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-center text-xs text-red-200">
            Impossible de charger ce modèle. Vérifie ta connexion ou l&apos;URL du fichier .glb.
          </div>
        </Html>
      );
    }
    return this.props.children;
  }
}

/** Environnement de studio généré localement (aucun téléchargement). */
function LocalStudioEnvironment() {
  return (
    <Environment resolution={256} frames={1}>
      <color attach="background" args={["#0d0f14"]} />
      <Lightformer form="rect" intensity={3} position={[0, 5, -2]} scale={[10, 3, 1]} />
      <Lightformer form="rect" intensity={2} position={[-5, 1, 0]} rotation-y={Math.PI / 2} scale={[8, 2, 1]} />
      <Lightformer form="rect" intensity={1.5} position={[5, 1, 1]} rotation-y={-Math.PI / 2} scale={[8, 2, 1]} />
      <Lightformer form="ring" color="#c4b5fd" intensity={1.2} position={[0, 2, 6]} scale={3} />
    </Environment>
  );
}

/** Boundary générique : affiche `fallback` si un enfant lève une erreur. */
class SafeBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.warn("[MeshForge] Éclairage HDRI indisponible, studio local utilisé.", error);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/* ------------------------------------------------------------------ */
/* Visionneuse                                                         */
/* ------------------------------------------------------------------ */

export default function Viewer({
  url,
  untextured,
  autoRotate,
  wireframe,
  environment,
  showGrid,
  viewKey,
  handleRef,
  onLoaded,
  onError,
}: ViewerProps) {
  const objectRef = useRef<THREE.Object3D | null>(null);
  const clipsRef = useRef<THREE.AnimationClip[]>([]);
  const controlsRef = useRef<OrbitControlsImpl | null>(null);

  const handleReady = (object: THREE.Object3D, clips: THREE.AnimationClip[]) => {
    objectRef.current = object;
    clipsRef.current = clips;
    onLoaded(computeStats(object));
  };

  return (
    <Canvas
      className="!absolute inset-0"
      dpr={[1, 2]}
      camera={{ position: CAMERA_POSITION.toArray(), fov: 38, near: 0.01, far: 200 }}
      gl={{ antialias: true, alpha: true, preserveDrawingBuffer: true }}
    >
      <SceneBridge
        handleRef={handleRef}
        objectRef={objectRef}
        clipsRef={clipsRef}
        controlsRef={controlsRef}
        viewKey={viewKey}
      />

      <hemisphereLight intensity={0.25} groundColor="#0b0b12" />

      <ModelErrorBoundary key={`${url}#${viewKey}`} onError={onError}>
        <Suspense fallback={<Loader />}>
          <Model url={url} untextured={untextured} wireframe={wireframe} onReady={handleReady} />
        </Suspense>
      </ModelErrorBoundary>

      {/* HDRI distant ; si le CDN est injoignable, on bascule sur un studio procédural local. */}
      <SafeBoundary key={environment} fallback={<LocalStudioEnvironment />}>
        <Suspense fallback={<LocalStudioEnvironment />}>
          <Environment preset={environment} environmentIntensity={1} />
        </Suspense>
      </SafeBoundary>

      <ContactShadows position={[0, 0.001, 0]} opacity={0.55} scale={8} blur={2.4} far={3} resolution={512} color="#000000" />

      {showGrid && (
        <Grid
          position={[0, -0.002, 0]}
          infiniteGrid
          cellSize={0.25}
          cellThickness={0.6}
          cellColor="#262b38"
          sectionSize={1}
          sectionThickness={1}
          sectionColor="#3a3f52"
          fadeDistance={16}
          fadeStrength={1.5}
        />
      )}

      <OrbitControls
        ref={controlsRef}
        makeDefault
        target={CAMERA_TARGET.toArray()}
        autoRotate={autoRotate}
        autoRotateSpeed={1.1}
        enableDamping
        dampingFactor={0.08}
        minDistance={1.2}
        maxDistance={14}
        maxPolarAngle={Math.PI * 0.95}
      />
    </Canvas>
  );
}
