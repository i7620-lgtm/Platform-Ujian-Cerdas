import { describe, expect, it } from "vitest";
import {
  computeAutoFramedCamera,
  resolveLabelPositions,
} from "../utils/scene3dLayout";
import { webglContextCoordinator } from "../utils/webglContextCoordinator";

describe("Scene3D Auto-Framing & Label De-Overlapping", () => {
  it("auto-frames compact models closer when default camera leaves them tiny", () => {
    const res = computeAutoFramedCamera(
      { x: -0.9, y: -0.6, z: -0.9 },
      { x: 0.9, y: 1.4, z: 0.9 },
      [5.5, 4.2, 6.2],
      [0, 0, 0],
      42,
      1.6,
    );

    expect(res.didReframe).toBe(true);
    // Target centered on model bounds center (0, 0.4, 0)
    expect(res.target[1]).toBeCloseTo(0.4, 2);
    // Distance is tightened from ~9.3 to a comfortable fit
    const dist = Math.hypot(
      res.position[0] - res.target[0],
      res.position[1] - res.target[1],
      res.position[2] - res.target[2],
    );
    expect(dist).toBeGreaterThan(2.5);
    expect(dist).toBeLessThan(6.8);
    expect(res.gridY).toBeCloseTo(-0.68, 2);
  });

  it("preserves explicit well-framed custom camera pose", () => {
    const res = computeAutoFramedCamera(
      { x: -2, y: -1, z: -2 },
      { x: 2, y: 2, z: 2 },
      [4.2, 3.1, 4.8],
      [0, 0.5, 0],
      42,
      1.5,
    );
    expect(res.didReframe).toBe(false);
    expect(res.position).toEqual([4.2, 3.1, 4.8]);
    expect(res.target).toEqual([0, 0.5, 0]);
  });

  it("separates overlapping 2D projected labels and clamps inside viewport bounds", () => {
    const resolved = resolveLabelPositions(
      [
        { index: 0, sx: 220, sy: 150, width: 120, height: 26 },
        { index: 1, sx: 224, sy: 154, width: 110, height: 26 },
        { index: 2, sx: 5, sy: 2, width: 100, height: 24 },
      ],
      480,
      320,
    );

    expect(resolved).toHaveLength(3);
    const l0 = resolved[0];
    const l1 = resolved[1];
    // Vertical or horizontal separation prevents overlap
    const dy = Math.abs(l1.y - l0.y);
    const dx = Math.abs(l1.x - l0.x);
    expect(dy >= 24 || dx >= 110).toBe(true);

    // Clamped label 2 stays inside visible area
    const l2 = resolved[2];
    expect(l2.x).toBeGreaterThanOrEqual(60);
    expect(l2.y).toBeGreaterThanOrEqual(22);
  });
});

describe("WebGL Context Coordinator", () => {
  it("grants at most 1 active WebGL slot and prioritizes fullscreen immediately", async () => {
    const states: Record<string, boolean> = {};

    const unregA = webglContextCoordinator.register("q-a", (g) => {
      states["q-a"] = g;
    });
    const unregB = webglContextCoordinator.register("q-b", (g) => {
      states["q-b"] = g;
    });

    webglContextCoordinator.updateCandidate("q-a", {
      inViewport: true,
      centerDistance: 20,
    });
    webglContextCoordinator.updateCandidate("q-b", {
      inViewport: true,
      centerDistance: 100,
    });

    await Promise.resolve();
    expect(states["q-a"]).toBe(true);
    expect(Boolean(states["q-b"])).toBe(false);

    // Fullscreen on q-b takes over immediately
    webglContextCoordinator.updateCandidate("q-b", { isFullscreen: true });
    await Promise.resolve();
    expect(states["q-a"]).toBe(false);
    expect(states["q-b"]).toBe(true);

    unregA();
    unregB();
  });
});
