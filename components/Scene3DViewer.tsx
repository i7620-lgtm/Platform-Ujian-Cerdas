import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  Box,
  ChevronDown,
  ChevronUp,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Tag,
} from "lucide-react";
import type {
  Scene3DCameraPreset,
  Scene3DObjectSpec,
  Scene3DSpec,
} from "../types";
import {
  buildStaticScene3DBlueprintSvg,
  validateAndNormalizeScene3D,
} from "../utils/scene3dValidator";
import {
  isLowMemoryOrMobileDevice,
  webglContextCoordinator,
} from "../utils/webglContextCoordinator";
import {
  computeAutoFramedCamera,
  resolveLabelPositions,
  type LabelLayoutInput,
} from "../utils/scene3dLayout";
import { useIsPrinting } from "../utils/viewportStore";

interface Scene3DViewerProps {
  scene: Scene3DSpec;
  forPrint?: boolean;
  compact?: boolean;
  className?: string;
}

interface AnimatedEntry {
  object3d: THREE.Object3D;
  basePosition: THREE.Vector3;
  baseScale: THREE.Vector3;
  anim: NonNullable<Scene3DObjectSpec["animation"]>;
}

const TARGET_FRAME_INTERVAL_MS = 1000 / 28; // Hemat RAM & CPU/GPU
const SOFTWARE_GL_FRAME_INTERVAL_MS = 1000 / 15;
const IDLE_AUTO_PAUSE_MS = 20_000;
const DEFAULT_CAMERA_POS: [number, number, number] = [5.5, 4.2, 6.2];

const detectSoftwareWebGL = (
  gl: WebGLRenderingContext | WebGL2RenderingContext | null,
): boolean => {
  if (!gl) return true;
  try {
    const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = debugInfo
      ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) || "")
      : String(gl.getParameter(gl.RENDERER) || "");
    return /SwiftShader|llvmpipe|Mesa|Software Rasterizer/i.test(renderer);
  } catch {
    return false;
  }
};

/**
 * Material shading ringan bebas render pass ganda & tanpa reflection cubemap berat.
 */
const buildThreeMaterial = (
  spec: Scene3DObjectSpec["material"],
): THREE.Material => {
  const color = new THREE.Color(spec?.color || "#4F46E5");
  const preset = spec?.preset || "glossy";
  const opacity =
    spec?.opacity !== undefined
      ? spec.opacity
      : preset === "glass"
        ? 0.28
        : 1;
  const transparent = opacity < 0.99 || preset === "glass";
  const emissive = spec?.emissive
    ? new THREE.Color(spec.emissive)
    : new THREE.Color(0x000000);
  const emissiveIntensity =
    spec?.emissiveIntensity ?? (spec?.emissive ? 0.4 : 0);

  if (preset === "wireframe" || spec?.wireframe) {
    return new THREE.MeshBasicMaterial({
      color,
      wireframe: true,
    });
  }

  // Kaca ringan tanpa transmission (menghindari render pass penuh 2x per frame)
  if (preset === "glass") {
    return new THREE.MeshLambertMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      emissive,
      emissiveIntensity,
    });
  }

  if (preset === "metallic") {
    return new THREE.MeshStandardMaterial({
      color,
      roughness: 0.32,
      metalness: 0.62,
      transparent,
      opacity,
      emissive,
      emissiveIntensity,
    });
  }

  if (preset === "wood" || preset === "matte") {
    return new THREE.MeshLambertMaterial({
      color,
      transparent,
      opacity,
      emissive,
      emissiveIntensity,
    });
  }

  // Glossy default menggunakan Phong ringan (specular bersih tanpa overhead PBR clearcoat)
  return new THREE.MeshPhongMaterial({
    color,
    shininess: 48,
    specular: 0x334155,
    transparent,
    opacity,
    emissive,
    emissiveIntensity,
  });
};

const addEdgesOverlay = (
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  edgeColor = "#0F172A",
  dashed = false,
) => {
  const edgesGeo = new THREE.EdgesGeometry(geometry, 20);
  const lineMat = dashed
    ? new THREE.LineDashedMaterial({
        color: edgeColor,
        dashSize: 0.18,
        gapSize: 0.12,
        transparent: true,
        opacity: 0.85,
      })
    : new THREE.LineBasicMaterial({
        color: edgeColor,
        transparent: true,
        opacity: 0.88,
      });
  const lineSeg = new THREE.LineSegments(edgesGeo, lineMat);
  if (dashed) {
    lineSeg.computeLineDistances();
  }
  parent.add(lineSeg);
};

const buildObjectFromSpec = (spec: Scene3DObjectSpec): THREE.Object3D | null => {
  const d = spec.dimensions || {};
  const [px, py, pz] = spec.position || [0, 0, 0];
  const [rx, ry, rz] = spec.rotation || [0, 0, 0];
  const [sx, sy, sz] = spec.scale || [1, 1, 1];

  const applyTransform = (obj: THREE.Object3D) => {
    obj.position.set(px, py, pz);
    obj.rotation.set(rx, ry, rz);
    obj.scale.set(sx, sy, sz);
  };

  if (spec.type === "grid_floor") {
    const size = d.width ?? 10;
    const divisions = Math.max(4, Math.min(14, Math.round(size * 1.1)));
    const grid = new THREE.GridHelper(size, divisions, 0xcbd5e1, 0xe2e8f0);
    const mats = Array.isArray(grid.material) ? grid.material : [grid.material];
    mats.forEach((m) => {
      m.transparent = true;
      m.opacity = 0.45;
    });
    applyTransform(grid);
    return grid;
  }

  if (spec.type === "axis_helper") {
    const axes = new THREE.AxesHelper(d.length ?? 3);
    applyTransform(axes);
    return axes;
  }

  if (spec.type === "vector_arrow") {
    const dirArr = d.direction || [0, 1, 0];
    const dir = new THREE.Vector3(dirArr[0], dirArr[1], dirArr[2]);
    if (dir.lengthSq() < 0.0001) dir.set(0, 1, 0);
    dir.normalize();
    const len = d.length ?? 2;
    const color = new THREE.Color(spec.material?.color || "#EF4444");
    return new THREE.ArrowHelper(
      dir,
      new THREE.Vector3(px, py, pz),
      len,
      color,
      Math.min(0.45, len * 0.28),
      Math.min(0.24, len * 0.16),
    );
  }

  if (spec.type === "orbit_ring") {
    const r = d.radius ?? 2.4;
    const points: THREE.Vector3[] = [];
    const segs = 40;
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      points.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(points);
    const mat = new THREE.LineDashedMaterial({
      color: spec.material?.color || "#64748B",
      dashSize: 0.22,
      gapSize: 0.14,
      transparent: true,
      opacity: spec.material?.opacity ?? 0.72,
    });
    const ring = new THREE.LineLoop(geo, mat);
    ring.computeLineDistances();
    applyTransform(ring);
    return ring;
  }

  let geometry: THREE.BufferGeometry | null = null;
  let forceEdges = Boolean(spec.showEdges);

  switch (spec.type) {
    case "box": {
      geometry = new THREE.BoxGeometry(d.width ?? 2, d.height ?? 2, d.depth ?? 2);
      break;
    }
    case "wireframe_edges": {
      const boxGeo = new THREE.BoxGeometry(
        d.width ?? 2,
        d.height ?? 2,
        d.depth ?? 2,
      );
      const edgesGeo = new THREE.EdgesGeometry(boxGeo);
      boxGeo.dispose();
      const mat = spec.dashedEdges
        ? new THREE.LineDashedMaterial({
            color: spec.edgeColor || spec.material?.color || "#0F172A",
            dashSize: 0.2,
            gapSize: 0.12,
          })
        : new THREE.LineBasicMaterial({
            color: spec.edgeColor || spec.material?.color || "#0F172A",
          });
      const lines = new THREE.LineSegments(edgesGeo, mat);
      if (spec.dashedEdges) lines.computeLineDistances();
      applyTransform(lines);
      return lines;
    }
    case "cylinder": {
      const rTop = d.radiusTop ?? d.radius ?? 1;
      const rBot = d.radiusBottom ?? d.radius ?? 1;
      geometry = new THREE.CylinderGeometry(rTop, rBot, d.height ?? 2.4, 22);
      break;
    }
    case "prism": {
      const sides = Math.max(3, Math.min(12, d.sides ?? 6));
      const r = d.radius ?? 1.2;
      geometry = new THREE.CylinderGeometry(r, r, d.height ?? 2.4, sides);
      forceEdges = spec.showEdges !== false;
      break;
    }
    case "cone": {
      geometry = new THREE.ConeGeometry(d.radius ?? 1.2, d.height ?? 2.5, 22);
      break;
    }
    case "pyramid": {
      const sides = Math.max(3, Math.min(8, d.sides ?? 4));
      const r = d.radius ?? (d.width ? d.width * 0.707 : 1.4);
      geometry = new THREE.ConeGeometry(r, d.height ?? 2.4, sides);
      if (sides === 4) {
        geometry.rotateY(Math.PI / 4);
      }
      forceEdges = spec.showEdges !== false;
      break;
    }
    case "sphere": {
      geometry = new THREE.SphereGeometry(d.radius ?? 1, 18, 14);
      break;
    }
    case "torus": {
      geometry = new THREE.TorusGeometry(
        d.radius ?? 1.4,
        d.tube ?? 0.28,
        12,
        28,
      );
      break;
    }
    case "capsule": {
      geometry = new THREE.CapsuleGeometry(
        d.radius ?? 0.6,
        d.height ?? 1.4,
        6,
        14,
      );
      break;
    }
    case "plane": {
      geometry = new THREE.PlaneGeometry(
        d.width ?? 4,
        d.depth ?? d.height ?? 4,
      );
      geometry.rotateX(-Math.PI / 2);
      break;
    }
    case "tube_curve": {
      const pts = (d.points && d.points.length >= 2
        ? d.points
        : [
            [-1.5, 0, 0],
            [0, 1, 0],
            [1.5, 0, 0],
          ]
      ).map((p) => new THREE.Vector3(p[0], p[1], p[2]));
      const curve = new THREE.CatmullRomCurve3(pts);
      geometry = new THREE.TubeGeometry(curve, 22, d.tube ?? 0.14, 10, false);
      break;
    }
    default:
      return null;
  }

  if (!geometry) return null;

  const material = buildThreeMaterial(spec.material);
  const mesh = new THREE.Mesh(geometry, material);

  if (forceEdges) {
    addEdgesOverlay(
      mesh,
      geometry,
      spec.edgeColor || "#0F172A",
      Boolean(spec.dashedEdges),
    );
  }

  applyTransform(mesh);
  return mesh;
};

const disposeObject3D = (root: THREE.Object3D) => {
  root.traverse((child) => {
    const anyChild = child as unknown as {
      geometry?: THREE.BufferGeometry;
      material?: THREE.Material | THREE.Material[];
    };
    if (anyChild.geometry && typeof anyChild.geometry.dispose === "function") {
      anyChild.geometry.dispose();
    }
    if (anyChild.material) {
      if (Array.isArray(anyChild.material)) {
        anyChild.material.forEach((m) => m.dispose());
      } else if (typeof anyChild.material.dispose === "function") {
        anyChild.material.dispose();
      }
    }
  });
};

export const StaticScene3DPrintCard: React.FC<{
  scene: Scene3DSpec;
  snapshotDataUrl?: string;
  className?: string;
}> = ({ scene, snapshotDataUrl, className = "" }) => {
  const blueprintSvg = useMemo(
    () => buildStaticScene3DBlueprintSvg(scene),
    [scene],
  );

  return (
    <div
      translate="no"
      className={`notranslate my-2 p-2.5 bg-white border border-slate-300 rounded-lg text-center break-inside-avoid ${className}`}
      style={{ breakInside: "avoid", pageBreakInside: "avoid" }}
    >
      {snapshotDataUrl ? (
        <img
          key="snapshot-img"
          src={snapshotDataUrl}
          alt={scene.title || "Visualisasi 3D"}
          className="mx-auto max-w-[380px] max-h-[240px] object-contain rounded"
        />
      ) : (
        <div
          key="blueprint-svg"
          className="mx-auto max-w-[420px]"
          dangerouslySetInnerHTML={{ __html: blueprintSvg }}
        />
      )}
      {(scene.title || scene.caption) && (
        <div className="mt-1.5 text-[10.5px] text-slate-700 leading-snug">
          <span className="font-bold">{scene.title || ""}</span>
          <span>{scene.title && scene.caption ? " — " : ""}</span>
          <span>{scene.caption || ""}</span>
        </div>
      )}
    </div>
  );
};

export const Scene3DViewer: React.FC<Scene3DViewerProps> = ({
  scene: rawScene,
  forPrint = false,
  compact = false,
  className = "",
}) => {
  const viewerId = useId();
  const scene = useMemo(
    () => validateAndNormalizeScene3D(rawScene),
    [rawScene],
  );

  const outerWrapperRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const labelElsRef = useRef<(HTMLDivElement | null)[]>([]);
  const labelSizesRef = useRef<{ w: number; h: number }[]>([]);
  const labelScratchRef = useRef<LabelLayoutInput[]>([]);
  const requestRenderRef = useRef<() => void>(() => {});
  const defaultCameraPoseRef = useRef<{
    pos: [number, number, number];
    target: [number, number, number];
  }>({
    pos: DEFAULT_CAMERA_POS,
    target: [0, 0, 0],
  });
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const transitionTargetRef = useRef<{
    pos: THREE.Vector3;
    target: THREE.Vector3;
    active: boolean;
  }>({
    pos: new THREE.Vector3(...DEFAULT_CAMERA_POS),
    target: new THREE.Vector3(0, 0, 0),
    active: false,
  });

  const isPrinting = useIsPrinting();

  const [isPaused, setIsPaused] = useState<boolean>(() => {
    if (typeof window !== "undefined" && window.matchMedia) {
      return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    }
    return false;
  });
  const [autoIdlePaused, setAutoIdlePaused] = useState(false);
  const isPausedRef = useRef(isPaused);

  const [showLabels, setShowLabels] = useState(true);
  const showLabelsRef = useRef(showLabels);

  useEffect(() => {
    isPausedRef.current = isPaused;
    requestRenderRef.current();
  }, [isPaused]);

  useEffect(() => {
    showLabelsRef.current = showLabels;
    requestRenderRef.current();
  }, [showLabels]);

  const [dockExpanded, setDockExpanded] = useState(!compact);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isSlotGranted, setIsSlotGranted] = useState(false);
  const [webglError, setWebglError] = useState(false);
  const [printSnapshot, setPrintSnapshot] = useState<string | undefined>(
    undefined,
  );
  const [prevRawScene, setPrevRawScene] = useState(rawScene);
  if (rawScene !== prevRawScene) {
    setPrevRawScene(rawScene);
    setPrintSnapshot(undefined);
  }

  useEffect(() => {
    if (!isFullscreen || typeof window === "undefined") return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsFullscreen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isFullscreen]);

  const hasMotion = useMemo(() => {
    if (!scene) return false;
    return (
      Boolean(scene.autoRotate) ||
      scene.objects.some((o) => o.animation && o.animation.type !== "none")
    );
  }, [scene]);

  // Registrasi pada koordinator WebGL & pantau visibilitas layar (IntersectionObserver)
  useEffect(() => {
    if (forPrint || !scene || typeof window === "undefined") return;

    const unregister = webglContextCoordinator.register(viewerId, (granted) => {
      setIsSlotGranted(granted);
    });

    const el = outerWrapperRef.current;
    let observer: IntersectionObserver | null = null;
    let enterTimer: ReturnType<typeof setTimeout> | null = null;

    if (el && typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(
        (entries) => {
          const entry = entries[entries.length - 1];
          if (!entry) return;
          if (enterTimer !== null) {
            clearTimeout(enterTimer);
            enterTimer = null;
          }
          if (!entry.isIntersecting) {
            webglContextCoordinator.updateCandidate(viewerId, {
              inViewport: false,
              centerDistance: Number.POSITIVE_INFINITY,
            });
            return;
          }
          const rect = entry.boundingClientRect;
          const centerDist = Math.abs(
            rect.top + rect.height / 2 - window.innerHeight / 2,
          );
          enterTimer = setTimeout(() => {
            enterTimer = null;
            webglContextCoordinator.updateCandidate(viewerId, {
              inViewport: true,
              centerDistance: centerDist,
            });
          }, 150);
        },
        { rootMargin: "24px 0px", threshold: [0, 0.08, 0.25] },
      );
      observer.observe(el);
    } else {
      webglContextCoordinator.updateCandidate(viewerId, {
        inViewport: true,
        centerDistance: 0,
      });
    }

    return () => {
      if (enterTimer !== null) {
        clearTimeout(enterTimer);
      }
      observer?.disconnect();
      unregister();
    };
  }, [viewerId, forPrint, scene]);

  // Prioritaskan penuh slot WebGL ketika mode layar penuh dibuka
  useEffect(() => {
    if (forPrint || !scene) return;
    webglContextCoordinator.updateCandidate(viewerId, {
      isFullscreen,
      ...(isFullscreen ? { inViewport: true, centerDistance: 0 } : {}),
    });
  }, [viewerId, isFullscreen, forPrint, scene]);

  // Siklus hidup renderer Three.js (hanya aktif saat slot WebGL diberikan)
  useEffect(() => {
    if (forPrint || !scene || !isSlotGranted || typeof window === "undefined") {
      return;
    }
    const container = containerRef.current;
    if (!container) return;

    let isDisposing = false;
    const lowMem = isLowMemoryOrMobileDevice();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !lowMem,
        alpha: false,
        stencil: false,
        depth: true,
        powerPreference: lowMem ? "low-power" : "default",
        preserveDrawingBuffer: false,
      });
    } catch {
      queueMicrotask(() => setWebglError(true));
      return;
    }

    const gl = renderer.getContext();
    const isSoftwareGl = detectSoftwareWebGL(gl);
    const frameIntervalMs =
      isSoftwareGl || lowMem
        ? SOFTWARE_GL_FRAME_INTERVAL_MS
        : TARGET_FRAME_INTERVAL_MS;

    renderer.setPixelRatio(
      isSoftwareGl || lowMem ? 1 : Math.min(window.devicePixelRatio || 1, 1.25),
    );
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = false;

    const width = Math.max(220, container.clientWidth || 440);
    const height = Math.max(180, container.clientHeight || 280);
    renderer.setSize(width, height, false);

    while (container.firstChild) {
      container.removeChild(container.firstChild);
    }
    renderer.domElement.setAttribute("data-scene3d-canvas", "true");
    renderer.domElement.className = "block w-full h-full outline-none";
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.outline = "none";
    container.appendChild(renderer.domElement);

    const threeScene = new THREE.Scene();
    const bgHex =
      scene.background === "space_dark"
        ? 0x0b1120
        : scene.background === "neutral_grid"
          ? 0xf1f5f9
          : 0xf8fafc;
    threeScene.background = new THREE.Color(bgHex);

    // Pencahayaan ringan hemat shader (tanpa PMREM cubemap dan tanpa shadowMap)
    const ambientLight = new THREE.AmbientLight(
      0xffffff,
      scene.background === "space_dark" ? 0.48 : 0.64,
    );
    threeScene.add(ambientLight);

    const hemiLight = new THREE.HemisphereLight(
      scene.background === "space_dark" ? 0x93c5fd : 0xffffff,
      scene.background === "space_dark" ? 0x1e293b : 0xcbd5e1,
      scene.environment === "solar_space" ? 0.52 : 0.72,
    );
    threeScene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(
      scene.environment === "solar_space" ? 0xfff3d6 : 0xffffff,
      scene.environment === "solar_space" ? 1.55 : 1.2,
    );
    keyLight.position.set(6, 10, 7);
    threeScene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xc7d2fe, 0.5);
    rimLight.position.set(-7, 5, -6);
    threeScene.add(rimLight);

    // Bangun objek 3D ke grup subjek & grup bantu terpisah agar auto-framing presisi
    const animatedEntries: AnimatedEntry[] = [];
    const subjectGroup = new THREE.Group();
    const helperGroup = new THREE.Group();
    scene.objects.forEach((spec) => {
      const obj = buildObjectFromSpec(spec);
      if (!obj) return;
      if (spec.type === "grid_floor" || spec.type === "axis_helper") {
        helperGroup.add(obj);
      } else {
        subjectGroup.add(obj);
      }
      if (spec.animation && spec.animation.type !== "none") {
        animatedEntries.push({
          object3d: obj,
          basePosition: obj.position.clone(),
          baseScale: obj.scale.clone(),
          anim: spec.animation,
        });
      }
    });
    threeScene.add(subjectGroup);
    threeScene.add(helperGroup);

    const boundsBox = new THREE.Box3();
    if (subjectGroup.children.length > 0) {
      boundsBox.setFromObject(subjectGroup);
    } else {
      boundsBox.setFromObject(helperGroup);
    }

    const initPos = scene.camera?.position || DEFAULT_CAMERA_POS;
    const initTarget = scene.camera?.target || [0, 0, 0];
    const framed = computeAutoFramedCamera(
      boundsBox.min,
      boundsBox.max,
      initPos,
      initTarget,
      42,
      width / height,
    );

    defaultCameraPoseRef.current = {
      pos: framed.position,
      target: framed.target,
    };

    // Grid lantai halus proporsional tepat di bawah model (tanpa garis abu-abu mencolok)
    const hasCustomGrid = scene.objects.some((o) => o.type === "grid_floor");
    if (
      scene.background !== "space_dark" &&
      !hasCustomGrid &&
      scene.subjectContext !== "astronomy"
    ) {
      const gridDivs = Math.max(6, Math.min(12, Math.round(framed.gridSize)));
      const helper = new THREE.GridHelper(
        framed.gridSize,
        gridDivs,
        0xcbd5e1,
        0xe2e8f0,
      );
      const gridMats = Array.isArray(helper.material)
        ? helper.material
        : [helper.material];
      gridMats.forEach((m) => {
        m.transparent = true;
        m.opacity = 0.4;
      });
      helper.position.set(framed.target[0], framed.gridY, framed.target[2]);
      helperGroup.add(helper);
    }

    const subjectSize = new THREE.Vector3();
    boundsBox.getSize(subjectSize);
    const subjectRadius = Math.max(0.5, subjectSize.length() * 0.5);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(
      framed.position[0],
      framed.position[1],
      framed.position[2],
    );

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(
      framed.target[0],
      framed.target[1],
      framed.target[2],
    );
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.minDistance = Math.max(
      0.8,
      Math.min(scene.camera?.minDistance ?? 2.2, subjectRadius * 0.8),
    );
    controls.maxDistance = Math.max(
      scene.camera?.maxDistance ?? 24,
      subjectRadius * 6,
    );
    controls.autoRotate = Boolean(scene.autoRotate) && !isPausedRef.current;
    controls.autoRotateSpeed = 1.1;
    controls.update();

    const tempVec = new THREE.Vector3();
    const labelScratch = labelScratchRef.current;
    let currentViewW = width;
    let currentViewH = height;

    const measureLabelSizes = () => {
      const labels = scene.labels;
      if (!labels || labels.length === 0) return;
      for (let i = 0; i < labels.length; i++) {
        const el = labelElsRef.current[i];
        labelSizesRef.current[i] = el
          ? {
              w: Math.max(28, el.offsetWidth || 84),
              h: Math.max(20, el.offsetHeight || 24),
            }
          : { w: 84, h: 24 };
      }
    };
    measureLabelSizes();

    // Update posisi pin label langsung pada DOM + anti-tumpang-tindih tanpa memicu re-render React
    const syncLabelsDirect = () => {
      const labels = scene.labels;
      if (!labels || labels.length === 0) return;
      const visibleEnabled = showLabelsRef.current;
      const scratch = labelScratch;
      scratch.length = 0;

      for (let i = 0; i < labels.length; i++) {
        const el = labelElsRef.current[i];
        if (!el) continue;
        if (!visibleEnabled) {
          el.style.opacity = "0";
          continue;
        }
        const lbl = labels[i];
        tempVec.set(lbl.position[0], lbl.position[1], lbl.position[2]);
        tempVec.project(camera);
        const isBehind = tempVec.z > 1 || tempVec.z < -1;
        if (isBehind) {
          el.style.opacity = "0";
          continue;
        }
        const sx = (tempVec.x * 0.5 + 0.5) * currentViewW;
        const sy = (-tempVec.y * 0.5 + 0.5) * currentViewH;
        const dims = labelSizesRef.current[i] || { w: 84, h: 24 };
        scratch.push({
          index: i,
          sx,
          sy,
          width: dims.w,
          height: dims.h,
        });
      }

      if (scratch.length === 0) return;
      const resolved = resolveLabelPositions(
        scratch,
        currentViewW,
        currentViewH,
      );
      for (let k = 0; k < resolved.length; k++) {
        const item = resolved[k];
        const el = labelElsRef.current[item.index];
        if (!el) continue;
        el.style.transform = `translate3d(${item.x}px, ${item.y}px, 0) translate(-50%, -50%)`;
        el.style.opacity = "1";
      }
    };

    const advanceAnimationsAndCamera = (deltaSec: number, elapsedSec: number) => {
      if (!isPausedRef.current && animatedEntries.length > 0) {
        animatedEntries.forEach(({ object3d, basePosition, baseScale, anim }) => {
          const speed = anim.speed ?? 1;
          const amp = anim.amplitude ?? 0.35;
          const phase = anim.phase ?? 0;
          const t = elapsedSec * speed;
          const harmonicWave = Math.sin(t * 2 + phase);

          if (anim.type === "rotate_y") {
            object3d.rotation.y += deltaSec * speed;
          } else if (anim.type === "rotate_x") {
            object3d.rotation.x += deltaSec * speed;
          } else if (anim.type === "orbit") {
            const radius =
              anim.orbitRadius ?? (Math.hypot(basePosition.x, basePosition.z) || 2.4);
            const c = anim.center || [0, basePosition.y, 0];
            object3d.position.set(
              c[0] + Math.cos(t + phase) * radius,
              basePosition.y,
              c[2] + Math.sin(t + phase) * radius,
            );
          } else if (anim.type === "oscillate") {
            const offset = harmonicWave * amp;
            if (anim.axis === "x") object3d.position.x = basePosition.x + offset;
            else if (anim.axis === "z") object3d.position.z = basePosition.z + offset;
            else object3d.position.y = basePosition.y + offset;
          } else if (anim.type === "pulse_scale") {
            const scaleAmp = Math.max(-0.35, Math.min(0.35, amp * 0.45));
            const factor = Math.max(0.25, 1 + harmonicWave * scaleAmp);
            object3d.scale.set(
              baseScale.x * factor,
              baseScale.y * factor,
              baseScale.z * factor,
            );
          }
        });
      }

      if (transitionTargetRef.current.active) {
        const lerpAlpha = 1 - Math.exp(-9 * Math.max(deltaSec, 0.016));
        camera.position.lerp(transitionTargetRef.current.pos, lerpAlpha);
        controls.target.lerp(transitionTargetRef.current.target, lerpAlpha);
        if (
          camera.position.distanceTo(transitionTargetRef.current.pos) < 0.03 &&
          controls.target.distanceTo(transitionTargetRef.current.target) < 0.03
        ) {
          camera.position.copy(transitionTargetRef.current.pos);
          controls.target.copy(transitionTargetRef.current.target);
          transitionTargetRef.current.active = false;
        }
      }
    };

    const resetIdleAutoPause = () => {
      if (idleTimerRef.current !== null) {
        clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
      if (!hasMotion || isPausedRef.current || isDisposing) return;
      idleTimerRef.current = setTimeout(() => {
        idleTimerRef.current = null;
        if (isDisposing || isPausedRef.current) return;
        setAutoIdlePaused(true);
        setIsPaused(true);
      }, IDLE_AUTO_PAUSE_MS);
    };

    let rafId = 0;
    let lastFrameTimestamp = 0;
    let elapsedTotal = 0;

    const runLoopStep = (now: number) => {
      rafId = 0;
      if (isDisposing) return;

      const playingMotion = hasMotion && !isPausedRef.current && !document.hidden;
      const activelyTransitioning = transitionTargetRef.current.active;

      // Kunci maksimal 28 FPS (15 FPS di software GL/mobile) saat animasi berjalan
      if (lastFrameTimestamp > 0 && now - lastFrameTimestamp < frameIntervalMs) {
        if (playingMotion || activelyTransitioning) {
          rafId = requestAnimationFrame(runLoopStep);
        }
        return;
      }

      const rawDelta =
        lastFrameTimestamp > 0 ? (now - lastFrameTimestamp) / 1000 : 0.016;
      const delta = Math.min(Math.max(rawDelta, 0.001), 0.06);
      lastFrameTimestamp = now;

      if (playingMotion) {
        elapsedTotal += delta;
      }

      controls.autoRotate = Boolean(scene.autoRotate) && !isPausedRef.current;
      advanceAnimationsAndCamera(delta, elapsedTotal);

      const controlsChanged = controls.update();
      renderer.render(threeScene, camera);
      syncLabelsDirect();

      // Hanya lanjutkan loop jika animasi aktif, transisi preset berjalan, atau damping masih bergerak
      if (playingMotion || transitionTargetRef.current.active || controlsChanged) {
        rafId = requestAnimationFrame(runLoopStep);
      }
    };

    const requestRender = () => {
      if (isDisposing || rafId !== 0) return;
      rafId = requestAnimationFrame(runLoopStep);
    };
    requestRenderRef.current = requestRender;

    const onControlStart = () => {
      transitionTargetRef.current.active = false;
      resetIdleAutoPause();
      requestRender();
    };
    const onControlChange = () => {
      requestRender();
    };
    controls.addEventListener("start", onControlStart);
    controls.addEventListener("change", onControlChange);

    const onVisibilityChange = () => {
      if (!document.hidden) {
        lastFrameTimestamp = 0;
        resetIdleAutoPause();
        requestRender();
      } else if (idleTimerRef.current !== null) {
        clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      if (!isDisposing) {
        setWebglError(true);
      }
    };
    const handleContextRestored = () => {
      if (!isDisposing) {
        setWebglError(false);
        requestRender();
      }
    };
    renderer.domElement.addEventListener("webglcontextlost", handleContextLost);
    renderer.domElement.addEventListener(
      "webglcontextrestored",
      handleContextRestored,
    );

    // Render 1 frame sinkron sesaat sebelum dialog cetak PDF dibuka
    const handleBeforePrint = () => {
      try {
        renderer.render(threeScene, camera);
        const dataUrl = renderer.domElement.toDataURL("image/png");
        flushSync(() => {
          setPrintSnapshot(dataUrl);
        });
      } catch {
        // fallback ke blueprint SVG statis
      }
    };
    window.addEventListener("beforeprint", handleBeforePrint);

    let resizeRafId = 0;
    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (!entry) return;
      const w = Math.max(200, Math.round(entry.contentRect.width));
      const h = Math.max(160, Math.round(entry.contentRect.height));
      if (w === currentViewW && h === currentViewH) return;
      currentViewW = w;
      currentViewH = h;
      if (resizeRafId) cancelAnimationFrame(resizeRafId);
      resizeRafId = requestAnimationFrame(() => {
        resizeRafId = 0;
        if (isDisposing) return;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
        measureLabelSizes();
        renderer.render(threeScene, camera);
        syncLabelsDirect();
      });
    });
    resizeObserver.observe(container);

    // Render frame perdana
    renderer.render(threeScene, camera);
    syncLabelsDirect();
    if (hasMotion && !isPausedRef.current) {
      resetIdleAutoPause();
      requestRender();
    }

    return () => {
      isDisposing = true;
      requestRenderRef.current = () => {};
      if (idleTimerRef.current !== null) {
        clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
      if (rafId) cancelAnimationFrame(rafId);
      if (resizeRafId) cancelAnimationFrame(resizeRafId);
      resizeObserver.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("beforeprint", handleBeforePrint);
      controls.removeEventListener("start", onControlStart);
      controls.removeEventListener("change", onControlChange);
      renderer.domElement.removeEventListener(
        "webglcontextlost",
        handleContextLost,
      );
      renderer.domElement.removeEventListener(
        "webglcontextrestored",
        handleContextRestored,
      );
      controls.dispose();
      animatedEntries.length = 0;
      labelScratch.length = 0;
      disposeObject3D(threeScene);
      threeScene.clear();
      renderer.renderLists?.dispose();
      renderer.dispose();
      try {
        gl?.getExtension("WEBGL_lose_context")?.loseContext();
      } catch {
        // Ignore loseContext failures
      }
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [scene, forPrint, isSlotGranted, hasMotion]);

  if (!scene) return null;

  if (forPrint) {
    return <StaticScene3DPrintCard scene={scene} className={className} />;
  }

  const presets: Scene3DCameraPreset[] =
    scene.camera?.presets && scene.camera.presets.length > 0
      ? scene.camera.presets
      : [{ label: "Isometrik", position: [5.5, 4.2, 6.2], target: [0, 0, 0] }];

  const applyCameraPreset = (preset: Scene3DCameraPreset) => {
    transitionTargetRef.current = {
      pos: new THREE.Vector3(
        preset.position[0],
        preset.position[1],
        preset.position[2],
      ),
      target: new THREE.Vector3(
        preset.target?.[0] ?? 0,
        preset.target?.[1] ?? 0,
        preset.target?.[2] ?? 0,
      ),
      active: true,
    };
    requestRenderRef.current();
  };

  const resetCamera = () => {
    const pose = defaultCameraPoseRef.current;
    applyCameraPreset({
      label: "Reset",
      position: pose.pos,
      target: pose.target,
    });
  };

  const handleTogglePlay = () => {
    setAutoIdlePaused(false);
    setIsPaused((prev) => !prev);
  };

  const showLiveCanvas = isSlotGranted && !webglError;

  const viewportContent = (
    <div
      data-scene3d-viewer="true"
      className={`no-lightbox relative rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-slate-50 dark:bg-slate-900 select-none ${
        isFullscreen ? "w-full h-full flex flex-col shadow-2xl" : `my-3 ${className}`
      }`}
    >
      {/* Fallback cetak PDF hanya dirender saat mencetak agar tidak menggandakan SVG DOM di RAM */}
      {isPrinting && (
        <div className="hidden print:block">
          <StaticScene3DPrintCard scene={scene} snapshotDataUrl={printSnapshot} />
        </div>
      )}

      {/* Panggung Interaktif Layar */}
      <div className="print:hidden relative flex-1 flex flex-col min-h-0">
        <div className="flex items-center justify-between gap-2 px-3 py-2 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Box className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
              {scene.title || "Model Interaktif 3D"}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="hidden sm:inline text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Seret untuk putar · Gulir untuk zoom
            </span>
            <button
              type="button"
              onClick={() => setIsFullscreen((v) => !v)}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
              aria-label={
                isFullscreen ? "Keluar layar penuh 3D" : "Perbesar tampilan 3D"
              }
              title={
                isFullscreen ? "Keluar layar penuh (Esc)" : "Perbesar tampilan 3D"
              }
            >
              {isFullscreen ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* Kontainer Kanvas WebGL / Blueprint Ringan saat di luar layar */}
        <div
          className={`relative w-full bg-slate-50 dark:bg-slate-950 ${
            isFullscreen
              ? "flex-1 min-h-[340px]"
              : compact
                ? "h-[240px] sm:h-[280px]"
                : "h-[300px] sm:h-[360px]"
          }`}
        >
          {/* Kontainer host kanvas WebGL tetap terpasang stabil agar tidak bentrok dengan DOM React */}
          <div
            key="webgl-canvas-host"
            ref={containerRef}
            className={`w-full h-full cursor-grab active:cursor-grabbing ${
              showLiveCanvas ? "block" : "hidden"
            }`}
          />

          {/* Pin label terproyeksi 3D diperbarui langsung via DOM ref */}
          {showLiveCanvas && scene.labels && scene.labels.length > 0 && (
            <div
              key="webgl-labels-overlay"
              className="pointer-events-none absolute inset-0 overflow-hidden"
            >
              {scene.labels.map((lbl, idx) => (
                <div
                  key={`${lbl.text}-${idx}`}
                  ref={(el) => {
                    labelElsRef.current[idx] = el;
                  }}
                  className="pointer-events-none absolute top-0 left-0 px-2 py-0.5 rounded-md bg-white/95 dark:bg-slate-900/95 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 shadow-xs text-[11px] font-bold whitespace-nowrap tabular-nums"
                  style={{
                    opacity: 0,
                    transform: "translate3d(-9999px, -9999px, 0)",
                    borderLeftColor: lbl.color || "#4F46E5",
                    borderLeftWidth: "3px",
                  }}
                >
                  {lbl.text}
                </div>
              ))}
            </div>
          )}

          {!showLiveCanvas && (
            <div
              key="static-blueprint-fallback"
              className="absolute inset-0 w-full h-full flex flex-col items-center justify-center p-2 bg-white dark:bg-slate-900 overflow-hidden"
            >
              <StaticScene3DPrintCard
                scene={scene}
                className="my-0 border-0 w-full max-w-[400px]"
              />
            </div>
          )}
        </div>

        {/* Kontrol Kamera Bawah */}
        <div className="bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 px-3 py-1.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setDockExpanded((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
            >
              {dockExpanded ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronUp className="w-3.5 h-3.5" />
              )}
              <span>Kontrol Kamera 3D</span>
            </button>

            <div className="flex items-center gap-1.5">
              {hasMotion && (
                <button
                  type="button"
                  onClick={handleTogglePlay}
                  title={
                    isPaused && autoIdlePaused
                      ? "Animasi dijeda otomatis untuk menghemat memori — klik Putar untuk melanjutkan"
                      : isPaused
                        ? "Putar animasi 3D"
                        : "Jeda animasi 3D"
                  }
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                >
                  {isPaused ? (
                    <Play className="w-3 h-3" />
                  ) : (
                    <Pause className="w-3 h-3" />
                  )}
                  <span>{isPaused ? "Putar" : "Jeda"}</span>
                </button>
              )}
              {scene.labels && scene.labels.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowLabels((s) => !s)}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-semibold cursor-pointer transition-colors ${
                    showLabels
                      ? "border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                      : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"
                  }`}
                >
                  <Tag className="w-3 h-3" />
                  <span>Label</span>
                </button>
              )}
              <button
                type="button"
                onClick={resetCamera}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                title="Kembalikan posisi kamera awal"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            </div>
          </div>

          {dockExpanded && (
            <div className="mt-1.5 pt-1.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                {presets.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => applyCameraPreset(preset)}
                    className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 text-[11px] font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              {scene.caption && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                  {scene.caption}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div
      ref={outerWrapperRef}
      translate="no"
      data-scene3d-viewer="true"
      className="notranslate w-full"
    >
      {isFullscreen && (
        <div
          key="fullscreen-placeholder"
          className="my-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-4 text-center text-xs font-medium text-slate-500"
        >
          Menampilkan {scene.title || "Model 3D"} dalam layar penuh...
        </div>
      )}
      <div
        data-scene3d-viewer="true"
        onClick={
          isFullscreen
            ? (e) => {
                if (e.target === e.currentTarget) {
                  setIsFullscreen(false);
                }
              }
            : undefined
        }
        className={
          isFullscreen
            ? "fixed inset-0 z-[200] bg-slate-950/90 p-3 sm:p-6 flex items-center justify-center"
            : "w-full"
        }
        role={isFullscreen ? "dialog" : undefined}
        aria-modal={isFullscreen ? true : undefined}
        aria-label={isFullscreen ? scene.title || "Tampilan 3D Layar Penuh" : undefined}
      >
        <div className={isFullscreen ? "w-full max-w-5xl h-[88vh]" : "w-full"}>
          {viewportContent}
        </div>
      </div>
    </div>
  );
};
