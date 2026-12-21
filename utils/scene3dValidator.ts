/**
 * scene3dValidator.ts
 *
 * Validator skema JSON 3D deklaratif Three.js yang fail-closed dan generator
 * proyeksi SVG isometrik statis untuk cetak PDF & fallback non-WebGL.
 */

import type {
  Scene3DAnimationType,
  Scene3DCameraPreset,
  Scene3DLabelSpec,
  Scene3DMaterialPreset,
  Scene3DObjectSpec,
  Scene3DPrimitiveType,
  Scene3DSpec,
} from "../types";

const MAX_OBJECTS = 48;
const MAX_LABELS = 16;
const MAX_PRESETS = 6;
const MAX_TUBE_POINTS = 32;

const VALID_PRIMITIVES = new Set<Scene3DPrimitiveType>([
  "box",
  "cylinder",
  "cone",
  "sphere",
  "torus",
  "prism",
  "pyramid",
  "capsule",
  "tube_curve",
  "plane",
  "wireframe_edges",
  "axis_helper",
  "grid_floor",
  "vector_arrow",
  "orbit_ring",
]);

const VALID_MATERIALS = new Set<Scene3DMaterialPreset>([
  "matte",
  "glossy",
  "metallic",
  "glass",
  "wood",
  "wireframe",
]);

const VALID_ANIMATIONS = new Set<Scene3DAnimationType>([
  "none",
  "rotate_y",
  "rotate_x",
  "orbit",
  "oscillate",
  "pulse_scale",
]);

const VALID_ENVIRONMENTS = new Set(["studio", "science_lab", "solar_space"]);
const VALID_BACKGROUNDS = new Set(["light_studio", "neutral_grid", "space_dark"]);
const VALID_CONTEXTS = new Set([
  "geometry",
  "chemistry",
  "physics",
  "astronomy",
  "biology",
  "general",
]);

const clampNum = (val: unknown, min: number, max: number, fallback: number): number => {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
};

const clampVec3 = (
  raw: unknown,
  min: number,
  max: number,
  fallback: [number, number, number],
): [number, number, number] => {
  if (!Array.isArray(raw) || raw.length < 3) return fallback;
  return [
    clampNum(raw[0], min, max, fallback[0]),
    clampNum(raw[1], min, max, fallback[1]),
    clampNum(raw[2], min, max, fallback[2]),
  ];
};

const sanitizePlainText = (raw: unknown, maxLen = 80): string => {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
};

const sanitizeHexColor = (raw: unknown, fallback = "#4F46E5"): string => {
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(trimmed)) {
    return trimmed;
  }
  return fallback;
};

const DEFAULT_CAMERA_PRESETS: Scene3DCameraPreset[] = [
  { label: "Isometrik", position: [5.5, 4.2, 6.2], target: [0, 0, 0] },
  { label: "Depan", position: [0, 1.2, 7.5], target: [0, 0, 0] },
  { label: "Samping", position: [7.5, 1.2, 0], target: [0, 0, 0] },
  { label: "Atas", position: [0, 8.0, 0.01], target: [0, 0, 0] },
];

export const validateAndNormalizeScene3D = (
  raw: unknown,
): Scene3DSpec | undefined => {
  if (!raw || typeof raw !== "object") return undefined;
  const data = raw as Record<string, any>;

  const rawObjects = Array.isArray(data.objects) ? data.objects : [];
  if (rawObjects.length === 0) return undefined;

  const objects: Scene3DObjectSpec[] = [];
  for (const item of rawObjects.slice(0, MAX_OBJECTS)) {
    if (!item || typeof item !== "object") continue;
    const rawType = String(item.type || "").toLowerCase().trim() as Scene3DPrimitiveType;
    if (!VALID_PRIMITIVES.has(rawType)) continue;

    const rawDims = item.dimensions && typeof item.dimensions === "object" ? item.dimensions : {};
    const rawMat = item.material && typeof item.material === "object" ? item.material : {};
    const rawAnim = item.animation && typeof item.animation === "object" ? item.animation : {};

    const matPreset = String(rawMat.preset || "glossy").toLowerCase().trim() as Scene3DMaterialPreset;
    const animType = String(rawAnim.type || "none").toLowerCase().trim() as Scene3DAnimationType;

    let points: [number, number, number][] | undefined;
    if (Array.isArray(rawDims.points)) {
      points = rawDims.points
        .slice(0, MAX_TUBE_POINTS)
        .map((pt: unknown) => clampVec3(pt, -25, 25, [0, 0, 0]));
    }

    const obj: Scene3DObjectSpec = {
      id: sanitizePlainText(item.id, 32) || undefined,
      name: sanitizePlainText(item.name, 48) || undefined,
      type: rawType,
      position: clampVec3(item.position, -25, 25, [0, 0, 0]),
      rotation: clampVec3(item.rotation, -Math.PI * 4, Math.PI * 4, [0, 0, 0]),
      scale: clampVec3(item.scale, 0.05, 20, [1, 1, 1]),
      dimensions: {
        width: rawDims.width !== undefined ? clampNum(rawDims.width, 0.05, 25, 2) : undefined,
        height: rawDims.height !== undefined ? clampNum(rawDims.height, 0.05, 25, 2) : undefined,
        depth: rawDims.depth !== undefined ? clampNum(rawDims.depth, 0.05, 25, 2) : undefined,
        radius: rawDims.radius !== undefined ? clampNum(rawDims.radius, 0.03, 20, 1) : undefined,
        radiusTop:
          rawDims.radiusTop !== undefined
            ? clampNum(rawDims.radiusTop, 0, 20, 1)
            : undefined,
        radiusBottom:
          rawDims.radiusBottom !== undefined
            ? clampNum(rawDims.radiusBottom, 0.03, 20, 1)
            : undefined,
        tube: rawDims.tube !== undefined ? clampNum(rawDims.tube, 0.02, 5, 0.25) : undefined,
        sides:
          rawDims.sides !== undefined
            ? Math.round(clampNum(rawDims.sides, 3, 32, 6))
            : undefined,
        points,
        length: rawDims.length !== undefined ? clampNum(rawDims.length, 0.1, 25, 2) : undefined,
        direction: rawDims.direction
          ? clampVec3(rawDims.direction, -10, 10, [0, 1, 0])
          : undefined,
      },
      material: {
        preset: VALID_MATERIALS.has(matPreset) ? matPreset : "glossy",
        color: sanitizeHexColor(rawMat.color ?? item.color, "#4F46E5"),
        opacity:
          rawMat.opacity !== undefined ? clampNum(rawMat.opacity, 0.08, 1, 1) : undefined,
        wireframe: Boolean(rawMat.wireframe),
        emissive: rawMat.emissive ? sanitizeHexColor(rawMat.emissive, "#000000") : undefined,
        emissiveIntensity:
          rawMat.emissiveIntensity !== undefined
            ? clampNum(rawMat.emissiveIntensity, 0, 3, 0.4)
            : undefined,
      },
      animation: VALID_ANIMATIONS.has(animType) && animType !== "none"
        ? {
            type: animType,
            speed: clampNum(rawAnim.speed, -4, 4, 1),
            amplitude:
              rawAnim.amplitude !== undefined
                ? clampNum(rawAnim.amplitude, -5, 5, 0.35)
                : 0.35,
            axis:
              rawAnim.axis === "x" || rawAnim.axis === "y" || rawAnim.axis === "z"
                ? rawAnim.axis
                : "y",
            phase:
              rawAnim.phase !== undefined
                ? clampNum(rawAnim.phase, -Math.PI * 2, Math.PI * 2, 0)
                : 0,
            syncGroup: sanitizePlainText(rawAnim.syncGroup, 24) || undefined,
            orbitRadius:
              rawAnim.orbitRadius !== undefined
                ? clampNum(rawAnim.orbitRadius, 0.2, 20, 3)
                : undefined,
            center: rawAnim.center
              ? clampVec3(rawAnim.center, -20, 20, [0, 0, 0])
              : undefined,
          }
        : undefined,
      showEdges: item.showEdges !== undefined ? Boolean(item.showEdges) : undefined,
      edgeColor: item.edgeColor ? sanitizeHexColor(item.edgeColor, "#0F172A") : undefined,
      dashedEdges: Boolean(item.dashedEdges),
    };

    objects.push(obj);
  }

  if (objects.length === 0) return undefined;

  const envStr = String(data.environment || "studio").toLowerCase().trim();
  const bgStr = String(data.background || "light_studio").toLowerCase().trim();
  const ctxStr = String(data.subjectContext || "general").toLowerCase().trim();
  const safeTitle = sanitizePlainText(data.title, 90) || undefined;
  const safeCaption = sanitizePlainText(data.caption, 180) || undefined;

  // 1. Sinkronisasi kecepatan berdasarkan syncGroup eksplisit
  const groupSpeedMap = new Map<string, number>();
  objects.forEach((obj) => {
    const g = obj.animation?.syncGroup;
    if (g && obj.animation && !groupSpeedMap.has(g)) {
      groupSpeedMap.set(g, obj.animation.speed ?? 1);
    }
  });
  objects.forEach((obj) => {
    const g = obj.animation?.syncGroup;
    if (g && obj.animation && groupSpeedMap.has(g)) {
      obj.animation.speed = groupSpeedMap.get(g);
    }
  });

  // 2. Penyelarasan otomatis untuk model siklus terkopel (mis. pernapasan paru-paru + diafragma, piston + gas)
  if (ctxStr !== "astronomy") {
    const cyclicObjects = objects.filter(
      (o) =>
        o.animation &&
        (o.animation.type === "pulse_scale" || o.animation.type === "oscillate") &&
        !o.animation.syncGroup,
    );
    const hasPulse = cyclicObjects.some((o) => o.animation?.type === "pulse_scale");
    const hasOscillate = cyclicObjects.some((o) => o.animation?.type === "oscillate");

    if (hasPulse && hasOscillate) {
      const baseSpeed = Math.abs(
        cyclicObjects.find((o) => o.animation?.type === "pulse_scale")?.animation?.speed ??
          cyclicObjects[0].animation?.speed ??
          1,
      ) || 1;

      cyclicObjects.forEach((o) => {
        if (!o.animation) return;
        const s = Math.abs(o.animation.speed ?? baseSpeed);
        if (s > 0) {
          const sign = (o.animation.speed ?? 1) < 0 ? -1 : 1;
          o.animation.speed = sign * baseSpeed;
        }
      });

      const respiratoryText = `${safeTitle || ""} ${safeCaption || ""} ${objects
        .map((o) => `${o.name || ""} ${o.id || ""}`)
        .join(" ")}`.toLowerCase();
      const isRespiratoryModel =
        /napas|pernapasan|paru|diafragma|inspirasi|ekspirasi|breath|lung|diaphragm|respirat/i.test(
          respiratoryText,
        );

      if (isRespiratoryModel) {
        cyclicObjects.forEach((o) => {
          if (!o.animation || o.animation.type !== "oscillate") return;
          const labelHint = `${o.name || ""} ${o.id || ""}`.toLowerCase();
          const isDiaphragm = /diafragma|diaphragm|sekat|perut/i.test(labelHint);
          const hasCustomPhase = Math.abs(o.animation.phase ?? 0) > 0.1;
          const hasNegativeAmp = (o.animation.amplitude ?? 0) < 0;
          if ((isDiaphragm || o.position?.[1] !== undefined && o.position[1] < 0) && !hasCustomPhase && !hasNegativeAmp) {
            // Saat paru-paru mengembang (wave > 0), diafragma berkontraksi turun (-Y) beriringan
            o.animation.phase = Math.PI;
          }
        });
      }
    }
  }

  const labels: Scene3DLabelSpec[] = [];
  if (Array.isArray(data.labels)) {
    for (const lbl of data.labels.slice(0, MAX_LABELS)) {
      if (!lbl || typeof lbl !== "object") continue;
      const text = sanitizePlainText(lbl.text, 44);
      if (!text) continue;
      labels.push({
        text,
        position: clampVec3(lbl.position, -25, 25, [0, 0, 0]),
        color: lbl.color ? sanitizeHexColor(lbl.color, "#0F172A") : undefined,
      });
    }
  }

  const rawCam = data.camera && typeof data.camera === "object" ? data.camera : {};
  const customPresets: Scene3DCameraPreset[] = [];
  if (Array.isArray(rawCam.presets)) {
    for (const p of rawCam.presets.slice(0, MAX_PRESETS)) {
      if (!p || typeof p !== "object") continue;
      const label = sanitizePlainText(p.label, 24);
      if (!label) continue;
      customPresets.push({
        label,
        position: clampVec3(p.position, -30, 30, [5, 4, 6]),
        target: p.target ? clampVec3(p.target, -20, 20, [0, 0, 0]) : [0, 0, 0],
      });
    }
  }

  const camPos = clampVec3(rawCam.position, -30, 30, [5.5, 4.2, 6.2]);
  const camTarget = clampVec3(rawCam.target, -20, 20, [0, 0, 0]);

  return {
    title: safeTitle,
    caption: safeCaption,
    subjectContext: (VALID_CONTEXTS.has(ctxStr) ? ctxStr : "general") as Scene3DSpec["subjectContext"],
    environment: (VALID_ENVIRONMENTS.has(envStr) ? envStr : "studio") as Scene3DSpec["environment"],
    background: (VALID_BACKGROUNDS.has(bgStr) ? bgStr : "light_studio") as Scene3DSpec["background"],
    autoRotate: Boolean(data.autoRotate),
    camera: {
      position: camPos,
      target: camTarget,
      minDistance: clampNum(rawCam.minDistance, 1.5, 15, 2.5),
      maxDistance: clampNum(rawCam.maxDistance, 6, 40, 22),
      presets: customPresets.length > 0 ? customPresets : DEFAULT_CAMERA_PRESETS,
    },
    objects,
    labels: labels.length > 0 ? labels : undefined,
  };
};

const escapeXml = (str: string): string =>
  str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/**
 * Projects a 3D point into 2D isometric coordinates.
 */
const projectIso = (
  [x, y, z]: [number, number, number],
): [number, number] => {
  const cos30 = 0.8660254;
  const sin30 = 0.5;
  return [(x - z) * cos30, -y + (x + z) * sin30];
};

/**
 * Generates a crisp orthographic/isometric SVG projection of a Scene3DSpec
 * for static PDF printing or non-WebGL fallback.
 */
export const buildStaticScene3DBlueprintSvg = (scene: Scene3DSpec): string => {
  const projectedPts: [number, number][] = [];
  const collectPt = (pt: [number, number, number]) => {
    projectedPts.push(projectIso(pt));
  };

  scene.objects.forEach((obj) => {
    if (obj.type === "grid_floor" || obj.type === "axis_helper") return;
    const [px, py, pz] = obj.position || [0, 0, 0];
    const [sx, sy, sz] = obj.scale || [1, 1, 1];
    const d = obj.dimensions || {};
    const hw = ((d.width ?? (d.radius ?? 1) * 2) * sx) / 2;
    const hh = ((d.height ?? (d.radius ?? 1) * 2) * sy) / 2;
    const hd = ((d.depth ?? (d.radius ?? 1) * 2) * sz) / 2;
    collectPt([px - hw, py - hh, pz - hd]);
    collectPt([px + hw, py + hh, pz + hd]);
    if (d.points) {
      d.points.forEach((pt) => collectPt([px + pt[0], py + pt[1], pz + pt[2]]));
    }
  });
  (scene.labels || []).forEach((l) => collectPt(l.position));

  if (projectedPts.length === 0) {
    projectedPts.push([-2, -2], [2, 2]);
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  projectedPts.forEach(([x, y]) => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  });

  const spanX = Math.max(2, maxX - minX);
  const spanY = Math.max(2, maxY - minY);
  const canvasW = 420;
  const canvasH = 260;
  const pad = 42;
  const scale = Math.min((canvasW - pad * 2) / spanX, (canvasH - pad * 2) / spanY);
  const cx = canvasW / 2 - ((minX + maxX) / 2) * scale;
  const cy = canvasH / 2 - ((minY + maxY) / 2) * scale;

  const toSvg = (pt: [number, number, number]): [number, number] => {
    const [ix, iy] = projectIso(pt);
    return [Number((cx + ix * scale).toFixed(1)), Number((cy + iy * scale).toFixed(1))];
  };

  const parts: string[] = [];
  parts.push(
    `<rect x="0" y="0" width="${canvasW}" height="${canvasH}" rx="10" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.2"/>`,
  );

  // Subtle floor grid reference
  const gridLines: string[] = [];
  for (let g = -3; g <= 3; g++) {
    const [x1, y1] = toSvg([g, 0, -3]);
    const [x2, y2] = toSvg([g, 0, 3]);
    const [x3, y3] = toSvg([-3, 0, g]);
    const [x4, y4] = toSvg([3, 0, g]);
    gridLines.push(
      `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#E2E8F0" stroke-width="0.7"/>`,
      `<line x1="${x3}" y1="${y3}" x2="${x4}" y2="${y4}" stroke="#E2E8F0" stroke-width="0.7"/>`,
    );
  }
  parts.push(`<g opacity="0.75">${gridLines.join("")}</g>`);

  // Draw objects sorted loosely back-to-front by (x + z - y)
  const sorted = [...scene.objects].sort((a, b) => {
    const pa = a.position || [0, 0, 0];
    const pb = b.position || [0, 0, 0];
    return pa[0] + pa[2] - pb[0] - pb[2];
  });

  sorted.forEach((obj) => {
    if (obj.type === "grid_floor" || obj.type === "axis_helper") return;
    const [px, py, pz] = obj.position || [0, 0, 0];
    const [sx, sy, sz] = obj.scale || [1, 1, 1];
    const d = obj.dimensions || {};
    const color = obj.material?.color || "#4F46E5";
    const stroke = obj.edgeColor || "#0F172A";
    const fillOpacity = obj.material?.preset === "glass" ? "0.22" : "0.78";

    if (obj.type === "box" || obj.type === "wireframe_edges" || obj.type === "plane") {
      const hw = ((d.width ?? 2) * sx) / 2;
      const hh = ((obj.type === "plane" ? 0.04 : d.height ?? 2) * sy) / 2;
      const hd = ((d.depth ?? 2) * sz) / 2;
      const corners: [number, number, number][] = [
        [px - hw, py - hh, pz - hd], // 0 back-bottom-left
        [px + hw, py - hh, pz - hd], // 1 back-bottom-right
        [px + hw, py - hh, pz + hd], // 2 front-bottom-right
        [px - hw, py - hh, pz + hd], // 3 front-bottom-left
        [px - hw, py + hh, pz - hd], // 4 back-top-left
        [px + hw, py + hh, pz - hd], // 5 back-top-right
        [px + hw, py + hh, pz + hd], // 6 front-top-right
        [px - hw, py + hh, pz + hd], // 7 front-top-left
      ];
      const p = corners.map(toSvg);
      const poly = (idxs: number[]) =>
        idxs.map((i) => `${p[i][0]},${p[i][1]}`).join(" ");
      if (obj.type !== "wireframe_edges") {
        parts.push(
          `<polygon points="${poly([4, 5, 6, 7])}" fill="${color}" fill-opacity="${fillOpacity}" stroke="${stroke}" stroke-width="1.4" stroke-linejoin="round"/>`,
          `<polygon points="${poly([3, 2, 6, 7])}" fill="${color}" fill-opacity="${fillOpacity}" stroke="${stroke}" stroke-width="1.4" stroke-linejoin="round"/>`,
          `<polygon points="${poly([1, 2, 6, 5])}" fill="${color}" fill-opacity="${Number(fillOpacity) * 0.85}" stroke="${stroke}" stroke-width="1.4" stroke-linejoin="round"/>`,
        );
      }
      // Hidden dashed back edges
      parts.push(
        `<line x1="${p[0][0]}" y1="${p[0][1]}" x2="${p[1][0]}" y2="${p[1][1]}" stroke="${stroke}" stroke-width="1.1" stroke-dasharray="4 3"/>`,
        `<line x1="${p[0][0]}" y1="${p[0][1]}" x2="${p[3][0]}" y2="${p[3][1]}" stroke="${stroke}" stroke-width="1.1" stroke-dasharray="4 3"/>`,
        `<line x1="${p[0][0]}" y1="${p[0][1]}" x2="${p[4][0]}" y2="${p[4][1]}" stroke="${stroke}" stroke-width="1.1" stroke-dasharray="4 3"/>`,
      );
      if (obj.type === "wireframe_edges") {
        const solidEdges = [
          [1, 2], [2, 3], [4, 5], [5, 6], [6, 7], [7, 4], [1, 5], [2, 6], [3, 7],
        ];
        solidEdges.forEach(([a, b]) => {
          parts.push(
            `<line x1="${p[a][0]}" y1="${p[a][1]}" x2="${p[b][0]}" y2="${p[b][1]}" stroke="${stroke}" stroke-width="1.5"/>`,
          );
        });
      }
    } else if (obj.type === "sphere" || obj.type === "capsule") {
      const [cx2, cy2] = toSvg([px, py, pz]);
      const r = Math.max(8, (d.radius ?? 0.9) * sx * scale * 0.9);
      parts.push(
        `<circle cx="${cx2}" cy="${cy2}" r="${r.toFixed(1)}" fill="${color}" fill-opacity="${fillOpacity}" stroke="${stroke}" stroke-width="1.4"/>`,
        `<ellipse cx="${cx2}" cy="${cy2}" rx="${r.toFixed(1)}" ry="${(r * 0.35).toFixed(1)}" fill="none" stroke="${stroke}" stroke-width="0.9" stroke-dasharray="3 2" opacity="0.65"/>`,
      );
    } else if (obj.type === "cylinder" || obj.type === "prism") {
      const rTop = (d.radiusTop ?? d.radius ?? 1) * sx;
      const rBot = (d.radiusBottom ?? d.radius ?? 1) * sx;
      const h = (d.height ?? 2.4) * sy;
      const [tx, ty] = toSvg([px, py + h / 2, pz]);
      const [bx, by] = toSvg([px, py - h / 2, pz]);
      const rxTop = Math.max(8, rTop * scale * 0.92);
      const rxBot = Math.max(8, rBot * scale * 0.92);
      parts.push(
        `<path d="M ${tx - rxTop} ${ty} L ${bx - rxBot} ${by} A ${rxBot} ${rxBot * 0.38} 0 0 0 ${bx + rxBot} ${by} L ${tx + rxTop} ${ty} Z" fill="${color}" fill-opacity="${fillOpacity}" stroke="${stroke}" stroke-width="1.4"/>`,
        `<ellipse cx="${tx}" cy="${ty}" rx="${rxTop}" ry="${(rxTop * 0.38).toFixed(1)}" fill="${color}" fill-opacity="0.55" stroke="${stroke}" stroke-width="1.4"/>`,
      );
    } else if (obj.type === "cone" || obj.type === "pyramid") {
      const r = (d.radius ?? (d.width ? d.width / 2 : 1.2)) * sx;
      const h = (d.height ?? 2.4) * sy;
      const [apexX, apexY] = toSvg([px, py + h / 2, pz]);
      const [bx, by] = toSvg([px, py - h / 2, pz]);
      const rx = Math.max(10, r * scale * 0.92);
      parts.push(
        `<polygon points="${apexX},${apexY} ${bx - rx},${by} ${bx + rx},${by}" fill="${color}" fill-opacity="${fillOpacity}" stroke="${stroke}" stroke-width="1.4" stroke-linejoin="round"/>`,
        `<ellipse cx="${bx}" cy="${by}" rx="${rx}" ry="${(rx * 0.36).toFixed(1)}" fill="${color}" fill-opacity="0.35" stroke="${stroke}" stroke-width="1.2" stroke-dasharray="4 3"/>`,
        `<line x1="${apexX}" y1="${apexY}" x2="${bx}" y2="${by}" stroke="${stroke}" stroke-width="1" stroke-dasharray="3 3"/>`,
      );
    } else if (obj.type === "torus" || obj.type === "orbit_ring") {
      const [cx2, cy2] = toSvg([px, py, pz]);
      const rx = Math.max(12, (d.radius ?? 1.8) * sx * scale * 0.9);
      parts.push(
        `<ellipse cx="${cx2}" cy="${cy2}" rx="${rx.toFixed(1)}" ry="${(rx * 0.42).toFixed(1)}" fill="none" stroke="${color}" stroke-width="${obj.type === "orbit_ring" ? "1.3" : "5"}" ${obj.type === "orbit_ring" ? 'stroke-dasharray="5 3"' : ""}/>`,
      );
    } else if (obj.type === "vector_arrow") {
      const dir = d.direction || [0, 1, 0];
      const len = d.length ?? 2;
      const mag = Math.hypot(dir[0], dir[1], dir[2]) || 1;
      const [x1, y1] = toSvg([px, py, pz]);
      const [x2, y2] = toSvg([
        px + (dir[0] / mag) * len,
        py + (dir[1] / mag) * len,
        pz + (dir[2] / mag) * len,
      ]);
      parts.push(
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="2.4" stroke-linecap="round"/>`,
        `<circle cx="${x2}" cy="${y2}" r="3.5" fill="${color}"/>`,
      );
    } else if (obj.type === "tube_curve" && d.points && d.points.length >= 2) {
      const pathPts = d.points.map((pt) => toSvg([px + pt[0], py + pt[1], pz + pt[2]]));
      const dAttr = pathPts
        .map(([x, y], i) => `${i === 0 ? "M" : "L"} ${x} ${y}`)
        .join(" ");
      parts.push(
        `<path d="${dAttr}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`,
      );
    }
  });

  // Render 3D labels projected onto blueprint
  (scene.labels || []).forEach((lbl) => {
    const [lx, ly] = toSvg(lbl.position);
    const safeText = escapeXml(lbl.text);
    parts.push(
      `<circle cx="${lx}" cy="${ly}" r="3" fill="${lbl.color || "#0F172A"}" stroke="#FFFFFF" stroke-width="1"/>`,
      `<text x="${lx}" y="${ly - 7}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="11" font-weight="700" fill="${lbl.color || "#0F172A"}" paint-order="stroke" stroke="#FFFFFF" stroke-width="3.5">${safeText}</text>`,
    );
  });

  if (scene.title) {
    parts.push(
      `<text x="14" y="20" font-family="system-ui, sans-serif" font-size="11" font-weight="800" fill="#334155">[Visual 3D] ${escapeXml(scene.title)}</text>`,
    );
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${canvasW} ${canvasH}" style="width:100%;max-width:420px;height:auto;display:block;margin:8px auto;" preserveAspectRatio="xMidYMid meet">${parts.join("")}</svg>`;
};
