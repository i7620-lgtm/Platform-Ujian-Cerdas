/**
 * scene3dLayout.ts
 *
 * Pure geometric helpers for Scene3DViewer:
 * 1. Auto-framing the camera based on subject bounding box so compact models fill the stage cleanly.
 * 2. Screen-space 2D label collision relaxation & clamping so projected 3D labels stay readable and never overlap.
 */

export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export interface AutoFramedCameraResult {
  position: [number, number, number];
  target: [number, number, number];
  gridY: number;
  gridSize: number;
  didReframe: boolean;
}

export interface LabelLayoutInput {
  index: number;
  sx: number;
  sy: number;
  width: number;
  height: number;
}

export interface LabelLayoutOutput {
  index: number;
  x: number;
  y: number;
}

const DEFAULT_CAM_POS: [number, number, number] = [5.5, 4.2, 6.2];

const approxEqualVec3 = (
  a: [number, number, number],
  b: [number, number, number],
  eps = 0.05,
): boolean =>
  Math.abs(a[0] - b[0]) < eps &&
  Math.abs(a[1] - b[1]) < eps &&
  Math.abs(a[2] - b[2]) < eps;

/**
 * Computes an optimal camera position/target and studio floor grid placement
 * from the subject bounding box (excluding helper grids/axes).
 */
export const computeAutoFramedCamera = (
  boundsMin: Vec3Tuple,
  boundsMax: Vec3Tuple,
  initPos: [number, number, number],
  initTarget: [number, number, number],
  fovDeg = 42,
  aspect = 1.5,
): AutoFramedCameraResult => {
  const validBounds =
    Number.isFinite(boundsMin.x) &&
    Number.isFinite(boundsMax.x) &&
    boundsMax.x >= boundsMin.x &&
    boundsMax.y >= boundsMin.y &&
    boundsMax.z >= boundsMin.z;

  if (!validBounds) {
    return {
      position: initPos,
      target: initTarget,
      gridY: -1.6,
      gridSize: 8,
      didReframe: false,
    };
  }

  const cx = (boundsMin.x + boundsMax.x) * 0.5;
  const cy = (boundsMin.y + boundsMax.y) * 0.5;
  const cz = (boundsMin.z + boundsMax.z) * 0.5;

  const sizeX = Math.max(0.25, boundsMax.x - boundsMin.x);
  const sizeY = Math.max(0.25, boundsMax.y - boundsMin.y);
  const sizeZ = Math.max(0.25, boundsMax.z - boundsMin.z);
  const maxSpan = Math.max(sizeX, sizeY, sizeZ);
  const radius = Math.max(0.35, maxSpan * 0.58);

  const gridY = Number((boundsMin.y - 0.08).toFixed(3));
  const footprint = Math.max(sizeX, sizeZ, radius * 1.5);
  const gridSize = Number(Math.max(4, Math.min(12, footprint * 2.4)).toFixed(2));

  // Direction from requested target to requested camera position
  let dx = initPos[0] - initTarget[0];
  let dy = initPos[1] - initTarget[1];
  let dz = initPos[2] - initTarget[2];
  let dirLen = Math.hypot(dx, dy, dz);
  if (dirLen < 0.001) {
    dx = DEFAULT_CAM_POS[0];
    dy = DEFAULT_CAM_POS[1];
    dz = DEFAULT_CAM_POS[2];
    dirLen = Math.hypot(dx, dy, dz);
  }
  const ux = dx / dirLen;
  const uy = dy / dirLen;
  const uz = dz / dirLen;

  const halfFovV = ((fovDeg * Math.PI) / 180) * 0.5;
  const tanHalfV = Math.max(0.15, Math.tan(halfFovV));
  const safeAspect = Math.max(0.6, aspect);
  const tanHalfH = tanHalfV * safeAspect;
  const limitingTan = Math.min(tanHalfV, tanHalfH);

  // Fit model comfortably inside ~68% of the limiting viewport dimension
  const idealDist = (radius / limitingTan) * 1.34;
  const clampedIdealDist = Math.max(2.6, Math.min(22, idealDist));

  const targetOffsetDist = Math.hypot(
    initTarget[0] - cx,
    initTarget[1] - cy,
    initTarget[2] - cz,
  );
  const isDefaultCamera =
    approxEqualVec3(initPos, DEFAULT_CAM_POS) &&
    approxEqualVec3(initTarget, [0, 0, 0]);
  const isOriginTarget = approxEqualVec3(initTarget, [0, 0, 0]);

  const tooFarAway = dirLen > clampedIdealDist * 1.5;
  const tooClose = dirLen < clampedIdealDist * 0.5;
  const targetMisaligned =
    targetOffsetDist >
    (isOriginTarget ? Math.max(0.28, radius * 0.28) : Math.max(0.6, radius * 0.65));

  const shouldReframe =
    isDefaultCamera || tooFarAway || tooClose || targetMisaligned;

  if (!shouldReframe) {
    return {
      position: initPos,
      target: initTarget,
      gridY,
      gridSize,
      didReframe: false,
    };
  }

  const nextTarget: [number, number, number] =
    isDefaultCamera || targetMisaligned
      ? [Number(cx.toFixed(3)), Number(cy.toFixed(3)), Number(cz.toFixed(3))]
      : initTarget;

  const finalDist = tooFarAway || tooClose || isDefaultCamera ? clampedIdealDist : Math.max(clampedIdealDist * 0.9, dirLen);
  const nextPos: [number, number, number] = [
    Number((nextTarget[0] + ux * finalDist).toFixed(3)),
    Number((nextTarget[1] + uy * finalDist).toFixed(3)),
    Number((nextTarget[2] + uz * finalDist).toFixed(3)),
  ];

  return {
    position: nextPos,
    target: nextTarget,
    gridY,
    gridSize,
    didReframe: true,
  };
};

/**
 * Resolves 2D screen-space label pill overlaps while keeping every pill clamped inside
 * the visible canvas bounds so labels never clip or float over each other.
 */
export const resolveLabelPositions = (
  items: readonly LabelLayoutInput[],
  viewW: number,
  viewH: number,
): LabelLayoutOutput[] => {
  if (items.length === 0) return [];

  const safeW = Math.max(180, viewW);
  const safeH = Math.max(140, viewH);
  const edgePadX = 10;
  const edgePadTop = 10;
  const edgePadBottom = 14;
  const gapX = 6;
  const gapY = 6;

  const nodes = items.map((item) => {
    const w = Math.max(24, Math.min(safeW - edgePadX * 2, item.width || 80));
    const h = Math.max(18, Math.min(48, item.height || 24));
    const minX = edgePadX + w * 0.5;
    const maxX = Math.max(minX, safeW - edgePadX - w * 0.5);
    const minY = edgePadTop + h * 0.5;
    const maxY = Math.max(minY, safeH - edgePadBottom - h * 0.5);
    return {
      index: item.index,
      x: Math.max(minX, Math.min(maxX, item.sx)),
      y: Math.max(minY, Math.min(maxY, item.sy)),
      w,
      h,
      minX,
      maxX,
      minY,
      maxY,
    };
  });

  // Deterministic lightweight relaxation passes (max 6 iterations for O(N^2) with N <= 16)
  for (let iter = 0; iter < 6; iter++) {
    let moved = false;
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        const reqX = (a.w + b.w) * 0.5 + gapX;
        const reqY = (a.h + b.h) * 0.5 + gapY;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const overlapX = reqX - Math.abs(dx);
        const overlapY = reqY - Math.abs(dy);

        if (overlapX > 0 && overlapY > 0) {
          moved = true;
          // Prefer vertical separation for stacked labels unless horizontal separation is much smaller
          if (overlapY <= overlapX * 1.35) {
            const signY = dy >= 0 ? 1 : -1;
            const shift = overlapY * 0.55;
            a.y -= signY * shift;
            b.y += signY * shift;
          } else {
            const signX = dx >= 0 ? 1 : -1;
            const shift = overlapX * 0.55;
            a.x -= signX * shift;
            b.x += signX * shift;
          }

          a.x = Math.max(a.minX, Math.min(a.maxX, a.x));
          a.y = Math.max(a.minY, Math.min(a.maxY, a.y));
          b.x = Math.max(b.minX, Math.min(b.maxX, b.x));
          b.y = Math.max(b.minY, Math.min(b.maxY, b.y));
        }
      }
    }
    if (!moved) break;
  }

  return nodes.map((n) => ({
    index: n.index,
    x: Number(n.x.toFixed(1)),
    y: Number(n.y.toFixed(1)),
  }));
};
