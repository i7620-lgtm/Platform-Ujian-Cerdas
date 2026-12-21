import { useState, useCallback, useRef } from "react";

export interface CanvasElement {
  id: string;
  type: "pencil" | "arrow" | "preset";
  points?: { x: number; y: number }[]; // for freehand pencil
  x1?: number;
  y1?: number; // start of measurement arrow
  x2?: number;
  y2?: number; // end of measurement arrow
  label?: string; // arrow length text
  color: string;
  strokeWidth: number;
  rotate?: number; // rotation in degrees
  tx?: number;
  ty?: number; // translation offset
  presetSvgHtml?: string; // raw preset SVG path body
}

export function useGeometryCanvas() {
  const [elements, setElements] = useState<CanvasElement[]>([]);
  const [history, setHistory] = useState<CanvasElement[][]>([[]]);
  const [historyIndex, setHistoryIndex] = useState<number>(0);

  const [currentTool, setCurrentTool] = useState<
    "pencil" | "arrow" | "rotate" | "pan"
  >("pencil");
  const [strokeColor, setStrokeColor] = useState<string>("#4f46e5"); // indigo default
  const [strokeWidth, setStrokeWidth] = useState<number>(3);

  // Tracking current interaction states
  const [cursorCoords, setCursorCoords] = useState<{ x: number; y: number }>({
    x: 0,
    y: 0,
  });
  const [isDrawing, setIsDrawing] = useState<boolean>(false);
  const [activeElementId, setActiveElementId] = useState<string | null>(null);
  const [selectedElementId, setSelectedElementId] = useState<string | null>(
    null,
  );

  // Temp references for interactive rotation math & avoiding duplicate undo snapshots
  const dragStartCoords = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const initialElementAngle = useRef<number>(0);
  const initialElementPosition = useRef<{ tx: number; ty: number }>({
    tx: 0,
    ty: 0,
  });
  const latestElementsRef = useRef<CanvasElement[]>(elements);
  const interactionMutatedRef = useRef<boolean>(false);

  // History undo/redo wrappers
  const pushState = useCallback(
    (newElements: CanvasElement[]) => {
      const nextHistory = history.slice(0, historyIndex + 1);
      setHistory([...nextHistory, newElements]);
      setHistoryIndex(nextHistory.length);
      latestElementsRef.current = newElements;
      setElements(newElements);
    },
    [history, historyIndex],
  );

  const undo = useCallback(() => {
    if (historyIndex > 0) {
      const prevIndex = historyIndex - 1;
      setHistoryIndex(prevIndex);
      latestElementsRef.current = history[prevIndex];
      setElements(history[prevIndex]);
    }
  }, [history, historyIndex]);

  const redo = useCallback(() => {
    if (historyIndex < history.length - 1) {
      const nextIndex = historyIndex + 1;
      setHistoryIndex(nextIndex);
      latestElementsRef.current = history[nextIndex];
      setElements(history[nextIndex]);
    }
  }, [history, historyIndex]);

  const clearAll = useCallback(() => {
    pushState([]);
    setSelectedElementId(null);
  }, [pushState]);

  const selectTool = useCallback(
    (tool: "pencil" | "arrow" | "rotate" | "pan") => {
      setCurrentTool(tool);
      setSelectedElementId(null);
    },
    [],
  );

  // Trigonometric distance formula for measurement labels
  const calculateDistance = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
  ): number => {
    return Math.round(Math.hypot(x2 - x1, y2 - y1));
  };

  // Trigonometric angle calculation relative to element center
  const calculateAngle = (
    x: number,
    y: number,
    cx: number,
    cy: number,
  ): number => {
    const dy = y - cy;
    const dx = x - cx;
    const radian = Math.atan2(dy, dx);
    let angle = radian * (180 / Math.PI);
    if (angle < 0) angle += 360;
    return Math.round(angle);
  };

  // Insert a preset geometric shape node on the canvas to move/rotate it freely
  const addPresetShape = useCallback(
    (svgPathHtml: string, title?: string) => {
      const id = `preset-${Date.now()}`;
      // Smart offset so multiple shapes don't obscure each other initially
      const presetCount = elements.filter((e) => e.type === "preset").length;
      const initialTx = 100 + (presetCount % 3) * 50;
      const initialTy = 80 + Math.floor(presetCount / 3) * 50;

      const newElem: CanvasElement = {
        id,
        type: "preset",
        presetSvgHtml: svgPathHtml,
        rotate: 0,
        tx: initialTx,
        ty: initialTy,
        color: strokeColor,
        strokeWidth,
        label: title || "Preset Shape",
      };
      const nextElements = [...elements, newElem];
      pushState(nextElements);
      setSelectedElementId(id);
    },
    [elements, strokeColor, strokeWidth, pushState],
  );

  // Snap and attach shapes flush together so they never separate or leave gaps
  const snapAttachShapes = useCallback(
    (direction: "top" | "bottom" | "left" | "right" = "top") => {
      const presets = elements.filter((e) => e.type === "preset");
      if (presets.length < 2) return;

      const target = presets[0]; // base shape
      const toAttach =
        presets.find((p) => p.id === selectedElementId && p.id !== target.id) ||
        presets[presets.length - 1];
      if (!toAttach || toAttach.id === target.id) return;

      let newTx = target.tx ?? 100;
      let newTy = target.ty ?? 80;

      if (direction === "top") {
        newTy = (target.ty ?? 80) - 115;
        newTx = target.tx ?? 100;
      } else if (direction === "bottom") {
        newTy = (target.ty ?? 80) + 115;
        newTx = target.tx ?? 100;
      } else if (direction === "left") {
        newTx = (target.tx ?? 100) - 115;
        newTy = target.ty ?? 80;
      } else if (direction === "right") {
        newTx = (target.tx ?? 100) + 115;
        newTy = target.ty ?? 80;
      }

      const updated = elements.map((el) => {
        if (el.id === toAttach.id) {
          return { ...el, tx: newTx, ty: newTy, rotate: 0 };
        }
        return el;
      });

      pushState(updated);
    },
    [elements, selectedElementId, pushState],
  );

  // Track mouse-down action depending on key Tool
  const handleCanvasMouseDown = useCallback(
    (x: number, y: number) => {
      setIsDrawing(true);
      interactionMutatedRef.current = false;
      dragStartCoords.current = { x, y };

      if (currentTool === "pencil") {
        const id = `pencil-${Date.now()}`;
        const newElem: CanvasElement = {
          id,
          type: "pencil",
          points: [{ x, y }],
          color: strokeColor,
          strokeWidth,
        };
        interactionMutatedRef.current = true;
        setActiveElementId(id);
        setElements((prev) => {
          const next = [...prev, newElem];
          latestElementsRef.current = next;
          return next;
        });
      } else if (currentTool === "arrow") {
        const id = `arrow-${Date.now()}`;
        const newElem: CanvasElement = {
          id,
          type: "arrow",
          x1: x,
          y1: y,
          x2: x,
          y2: y,
          color: strokeColor,
          strokeWidth,
          label: "0 cm",
        };
        interactionMutatedRef.current = true;
        setActiveElementId(id);
        setElements((prev) => {
          const next = [...prev, newElem];
          latestElementsRef.current = next;
          return next;
        });
      } else if (currentTool === "rotate" || currentTool === "pan") {
        // Find clicked element
        // Simple proximity lookup: presets or arrows
        const clicked = [...elements].reverse().find((elem) => {
          if (elem.type === "preset") {
            // Check bounding hit box roughly around offset
            const tx = elem.tx ?? 0;
            const ty = elem.ty ?? 0;
            return Math.hypot(x - tx, y - ty) < 100;
          } else if (elem.type === "arrow") {
            const cx = ((elem.x1 ?? 0) + (elem.x2 ?? 0)) / 2;
            const cy = ((elem.y1 ?? 0) + (elem.y2 ?? 0)) / 2;
            return Math.hypot(x - cx, y - cy) < 40;
          }
          return false;
        });

        if (clicked) {
          setSelectedElementId(clicked.id);
          initialElementAngle.current = clicked.rotate ?? 0;
          initialElementPosition.current = {
            tx: clicked.tx ?? 0,
            ty: clicked.ty ?? 0,
          };
        } else {
          setSelectedElementId(null);
        }
      }
    },
    [currentTool, strokeColor, strokeWidth, elements],
  );

  // Drag-move active brush pathing or rotation trigonometry action
  const handleCanvasMouseMove = useCallback(
    (x: number, y: number) => {
      setCursorCoords({ x, y });
      if (!isDrawing) return;

      if (currentTool === "pencil" && activeElementId) {
        interactionMutatedRef.current = true;
        setElements((prev) => {
          const next = prev.map((elem) => {
            if (elem.id === activeElementId && elem.points) {
              return { ...elem, points: [...elem.points, { x, y }] };
            }
            return elem;
          });
          latestElementsRef.current = next;
          return next;
        });
      } else if (currentTool === "arrow" && activeElementId) {
        interactionMutatedRef.current = true;
        setElements((prev) => {
          const next = prev.map((elem) => {
            if (elem.id === activeElementId) {
              const dist = calculateDistance(elem.x1 ?? 0, elem.y1 ?? 0, x, y);
              // Map distance roughly to simulated coordinate scales
              const distanceLabel = `${(dist / 14).toFixed(1)} cm`;
              return {
                ...elem,
                x2: x,
                y2: y,
                label: distanceLabel,
              };
            }
            return elem;
          });
          latestElementsRef.current = next;
          return next;
        });
      } else if (selectedElementId) {
        const dx = x - dragStartCoords.current.x;
        const dy = y - dragStartCoords.current.y;
        if (dx === 0 && dy === 0) return;

        interactionMutatedRef.current = true;
        setElements((prev) => {
          const next = prev.map((elem) => {
            if (elem.id === selectedElementId) {
              if (currentTool === "pan") {
                return {
                  ...elem,
                  tx: initialElementPosition.current.tx + dx,
                  ty: initialElementPosition.current.ty + dy,
                };
              } else if (currentTool === "rotate") {
                // Center is roughly at tx, ty for preset, or bounding centroid
                const cx = elem.tx ?? 100;
                const cy = elem.ty ?? 100;
                const currentAngle = calculateAngle(x, y, cx, cy);
                const startAngle = calculateAngle(
                  dragStartCoords.current.x,
                  dragStartCoords.current.y,
                  cx,
                  cy,
                );
                const angleDiff = currentAngle - startAngle;

                return {
                  ...elem,
                  rotate: (initialElementAngle.current + angleDiff + 360) % 360,
                };
              }
            }
            return elem;
          });
          latestElementsRef.current = next;
          return next;
        });
      }
    },
    [isDrawing, currentTool, activeElementId, selectedElementId],
  );

  // End drawing state — only record undo snapshot if canvas elements actually changed
  const handleCanvasMouseUp = useCallback(() => {
    const didMutate = interactionMutatedRef.current;
    interactionMutatedRef.current = false;
    setIsDrawing(false);
    setActiveElementId(null);
    if (didMutate) {
      pushState(latestElementsRef.current);
    }
  }, [pushState]);

  return {
    elements,
    undo,
    redo,
    historyIndex,
    historyLength: history.length,
    clearAll,
    currentTool,
    selectTool,
    strokeColor,
    setStrokeColor,
    strokeWidth,
    setStrokeWidth,
    cursorCoords,
    selectedElementId,
    setSelectedElementId,
    addPresetShape,
    snapAttachShapes,
    handleCanvasMouseDown,
    handleCanvasMouseMove,
    handleCanvasMouseUp,
  };
}
