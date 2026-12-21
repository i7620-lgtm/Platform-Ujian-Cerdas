import { describe, expect, it } from "vitest";
import {
  buildStaticScene3DBlueprintSvg,
  validateAndNormalizeScene3D,
} from "../utils/scene3dValidator";

describe("Scene3D Validator & Static Print Blueprint", () => {
  it("fails closed for malformed or empty Scene3D specifications", () => {
    expect(validateAndNormalizeScene3D(null)).toBeUndefined();
    expect(validateAndNormalizeScene3D({})).toBeUndefined();
    expect(validateAndNormalizeScene3D({ objects: [] })).toBeUndefined();
    expect(
      validateAndNormalizeScene3D({
        objects: [{ type: "unknown_mesh" }],
      }),
    ).toBeUndefined();
  });

  it("normalizes values, strips HTML injection, and clamps extremes", () => {
    const spec = validateAndNormalizeScene3D({
      title: "<b>Kubus</b> ABCD.EFGH",
      caption: "<script>xss</script>Bangun Ruang",
      environment: "invalid_env",
      background: "light_studio",
      objects: [
        {
          id: "cube-1",
          type: "box",
          position: [100, -50, 2],
          dimensions: { width: 99, height: 0.001, depth: 4 },
          material: { preset: "matte", color: "not-a-color" },
        },
      ],
      labels: [
        { text: "<i>Titik A</i>", position: [1, 2, 3], color: "#123456" },
        { text: "   ", position: [0, 0, 0] },
      ],
    });

    expect(spec).toBeDefined();
    expect(spec?.title).toBe("Kubus ABCD.EFGH");
    expect(spec?.caption).toBe("xssBangun Ruang");
    expect(spec?.environment).toBe("studio");
    expect(spec?.objects[0].position).toEqual([25, -25, 2]);
    expect(spec?.objects[0].dimensions.width).toBe(25);
    expect(spec?.objects[0].dimensions.height).toBe(0.05);
    expect(spec?.objects[0].material.color).toBe("#4F46E5");
    expect(spec?.labels).toHaveLength(1);
    expect(spec?.labels?.[0].text).toBe("Titik A");
  });

  it("synchronizes explicit syncGroup speeds and respiratory lung/diaphragm motion", () => {
    const respiratory = validateAndNormalizeScene3D({
      title: "Mekanisme Pernapasan Manusia",
      subjectContext: "biology",
      objects: [
        {
          id: "lung-left",
          name: "Paru-paru Kiri",
          type: "sphere",
          position: [-1, 1, 0],
          animation: { type: "pulse_scale", speed: 1.5, amplitude: 0.2 },
        },
        {
          id: "diaphragm",
          name: "Diafragma",
          type: "plane",
          position: [0, -1.2, 0],
          animation: { type: "oscillate", speed: 3.8, amplitude: 0.3, axis: "y" },
        },
      ],
    });

    expect(respiratory).toBeDefined();
    expect(respiratory?.objects[0].animation?.speed).toBe(1.5);
    expect(respiratory?.objects[1].animation?.speed).toBe(1.5);
    // Diafragma otomatis berfase terbalik (Math.PI) agar turun saat paru-paru mengembang
    expect(respiratory?.objects[1].animation?.phase).toBeCloseTo(Math.PI, 4);

    const grouped = validateAndNormalizeScene3D({
      subjectContext: "astronomy",
      objects: [
        {
          id: "p1",
          type: "sphere",
          animation: { type: "orbit", speed: 0.8, syncGroup: "planet_sys" },
        },
        {
          id: "p2",
          type: "torus",
          animation: { type: "rotate_y", speed: 2.5, syncGroup: "planet_sys" },
        },
      ],
    });

    expect(grouped?.objects[0].animation?.speed).toBe(0.8);
    expect(grouped?.objects[1].animation?.speed).toBe(0.8);
  });

  it("builds valid static SVG blueprint for PDF print and non-WebGL fallback", () => {
    const scene = validateAndNormalizeScene3D({
      title: "Tabung & Kerucut <uji>",
      objects: [
        { type: "cylinder", position: [0, 0, 0], dimensions: { radius: 1.2, height: 3 } },
        { type: "cone", position: [2, 0, 0], dimensions: { radius: 1, height: 2 } },
        { type: "vector_arrow", position: [0, 1.5, 0], dimensions: { direction: [0, 1, 0], length: 2 } },
      ],
      labels: [{ text: "t = 3 cm & r = 1,2 cm", position: [0, 1.5, 0] }],
    })!;

    const svg = buildStaticScene3DBlueprintSvg(scene);
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg.endsWith("</svg>")).toBe(true);
    expect(svg).toContain("[Visual 3D] Tabung &amp; Kerucut");
    expect(svg).toContain("t = 3 cm &amp; r = 1,2 cm");

    const directSvg = buildStaticScene3DBlueprintSvg({
      ...scene,
      title: "Kubus <uji> & Balok",
    });
    expect(directSvg).toContain("[Visual 3D] Kubus &lt;uji&gt; &amp; Balok");
  });

  it("preserves updated material.color and falls back to legacy top-level color", () => {
    const updated = validateAndNormalizeScene3D({
      objects: [
        {
          type: "box",
          material: { preset: "glossy", color: "#EF4444" },
        },
        {
          type: "sphere",
          color: "#10B981",
        },
      ],
    });

    expect(updated?.objects[0].material.color).toBe("#EF4444");
    expect(updated?.objects[1].material.color).toBe("#10B981");
  });
});

