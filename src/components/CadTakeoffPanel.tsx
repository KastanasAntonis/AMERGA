import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Upload,
  Image as ImageIcon,
  Sparkles,
  ZoomIn,
  ZoomOut,
  Maximize2,
  MousePointer2,
  Minus,
  Pentagon,
  MapPin,
  Ruler,
  Eye,
  EyeOff,
  Sun,
  Moon,
  ChevronDown,
  ChevronRight,
  ArrowRightCircle,
  CheckSquare,
  Square,
  Layers,
  Tag,
  Trash2,
  Plus,
} from "lucide-react";
import type {
  BoqItem,
  CadLayerMapping,
  CadMeasureMode,
  CadUnit,
  MeasurementRow,
  PublicWorkProject,
  LibraryArticle,
} from "../types/publicWorks";
import {
  computeMeasurementLineQty,
  formatNumber,
  getOrderedProjectCategories,
  getPriceForTier,
  getUnitTakeoffConfig,
  orderBoqItemsByCategories,
  resolveProjectTier,
} from "../utils/calculations";
import {
  UNIT_SCALE_TO_METERS,
  createSampleDxfContent,
  decodeDxfBuffer,
  distance2D,
  extractLayerSegments,
  parseDxfText,
  transformPoint,
  type CadSegment,
  type CadUserShape,
  type DxfEntity,
  type ParsedDxf,
  type Pt2D,
} from "../utils/dxfParser";

const STORAGE_CAD_MAPPINGS_KEY = "ergon_cad_layer_mappings_v1";

type ToolMode = "pan" | "polyline" | "polygon" | "point" | "calibrate";

interface SavedLayerPref {
  articleCode?: string;
  mode?: CadMeasureMode;
  widthOrFactor?: number;
  heightOrDepth?: number;
  segmentPrefix?: string;
}

function loadSavedLayerPrefs(): Record<string, SavedLayerPref> {
  try {
    const raw = localStorage.getItem(STORAGE_CAD_MAPPINGS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveLayerPrefs(prefs: Record<string, SavedLayerPref>): void {
  try {
    localStorage.setItem(STORAGE_CAD_MAPPINGS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota
  }
}

function unitToCadMode(unit: string): CadMeasureMode {
  const mode = getUnitTakeoffConfig(unit).mode;
  if (mode === "length" || mode === "area" || mode === "volume" || mode === "count") {
    return mode;
  }
  return "count";
}

function normalizeCodeMatch(s: string): string {
  return s.toUpperCase().replace(/[^A-ZΑ-Ω0-9]/g, "");
}

interface CadTakeoffPanelProps {
  project: PublicWorkProject;
  libraryArticles: LibraryArticle[];
  onUpdateProject: (updated: PublicWorkProject) => void;
  onNavigateToTakeoffs: () => void;
}

export const CadTakeoffPanel: React.FC<CadTakeoffPanelProps> = ({
  project,
  libraryArticles,
  onUpdateProject,
  onNavigateToTakeoffs,
}) => {
  const dxfInputRef = useRef<HTMLInputElement | null>(null);
  const imgInputRef = useRef<HTMLInputElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [dxf, setDxf] = useState<ParsedDxf | null>(null);
  const [unit, setUnit] = useState<CadUnit>("m");
  const [nodeSearchRadiusM, setNodeSearchRadiusM] = useState<number>(5);
  const [splitPolylineAtNodes, setSplitPolylineAtNodes] = useState<boolean>(true);
  const [labelLayerFilter, setLabelLayerFilter] = useState<string>("ALL");
  const [targetPhase, setTargetPhase] = useState<"prometrisi" | "epimetrisi">("prometrisi");
  const [replaceExistingCadRows, setReplaceExistingCadRows] = useState<boolean>(true);
  const [groupBlocksByType, setGroupBlocksByType] = useState<boolean>(true);

  const [mappings, setMappings] = useState<Record<string, CadLayerMapping>>({});
  const [hiddenLayers, setHiddenLayers] = useState<Record<string, boolean>>({});
  const [expandedLayer, setExpandedLayer] = useState<string | null>(null);
  const [highlightedLayer, setHighlightedLayer] = useState<string | null>(null);
  const [highlightedSegmentId, setHighlightedSegmentId] = useState<string | null>(null);

  // Per-segment user overrides (label rename, enabled, sign)
  const [segmentOverrides, setSegmentOverrides] = useState<
    Record<string, { label?: string; enabled?: boolean; sign?: 1 | -1 }>
  >({});

  // Canvas state
  const [darkBlueprint, setDarkBlueprint] = useState<boolean>(true);
  const [showLabels, setShowLabels] = useState<boolean>(true);
  const [showSegmentBadges, setShowSegmentBadges] = useState<boolean>(true);
  const [tool, setTool] = useState<ToolMode>("pan");
  const [activeDrawLayer, setActiveDrawLayer] = useState<string>("ΣΧΕΔΙΑΣΗ_1");
  const [userShapes, setUserShapes] = useState<CadUserShape[]>([]);
  const [draftPoints, setDraftPoints] = useState<Pt2D[]>([]);
  const [cursorWorld, setCursorWorld] = useState<Pt2D | null>(null);

  // Optional background image (for users measuring over PNG/JPG plans)
  const [bgImage, setBgImage] = useState<HTMLImageElement | null>(null);
  const [bgImageName, setBgImageName] = useState<string>("");
  const [bgMetersPerPixel, setBgMetersPerPixel] = useState<number>(0.05);
  const [calibPoints, setCalibPoints] = useState<Pt2D[]>([]);
  const [calibModalOpen, setCalibModalOpen] = useState<boolean>(false);
  const [calibRealDistance, setCalibRealDistance] = useState<string>("10");

  // Pan & Zoom camera (world -> screen: sx = (wx - camX) * zoom + w/2, sy = -(wy - camY) * zoom + h/2)
  const [camera, setCamera] = useState({ x: 50, y: 5, zoom: 8 });
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; camX: number; camY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    camX: 0,
    camY: 0,
  });

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [newCustomLayerName, setNewCustomLayerName] = useState<string>("");
  const [customLayerNames, setCustomLayerNames] = useState<string[]>([]);

  const activeTier = useMemo(() => resolveProjectTier(project), [project]);

  // Combined list of all selectable layers (from DXF + custom sketch layers)
  const allLayerNames = useMemo(() => {
    const names = new Set<string>();
    for (const l of dxf?.layers || []) names.add(l.name);
    for (const c of customLayerNames) names.add(c);
    for (const us of userShapes) names.add(us.layer);
    return Array.from(names);
  }, [dxf, customLayerNames, userShapes]);

  // Auto-fit camera to loaded DXF or background image
  const fitCameraToContent = useCallback(
    (targetDxf: ParsedDxf | null, targetBg: HTMLImageElement | null, targetScaleMpp = bgMetersPerPixel) => {
      const canvas = canvasRef.current;
      const w = canvas?.clientWidth || 800;
      const h = canvas?.clientHeight || 480;
      let minX = 0, minY = 0, maxX = 100, maxY = 60;
      if (targetDxf && targetDxf.entities.length > 0) {
        minX = targetDxf.bounds.minX;
        minY = targetDxf.bounds.minY;
        maxX = targetDxf.bounds.maxX;
        maxY = targetDxf.bounds.maxY;
      } else if (targetBg) {
        minX = 0;
        minY = 0;
        maxX = targetBg.width * targetScaleMpp;
        maxY = targetBg.height * targetScaleMpp;
      }
      const spanX = Math.max(1e-3, maxX - minX);
      const spanY = Math.max(1e-3, maxY - minY);
      const zoom = Math.min((w * 0.86) / spanX, (h * 0.82) / spanY);
      setCamera({
        x: (minX + maxX) / 2,
        y: (minY + maxY) / 2,
        zoom: Number.isFinite(zoom) && zoom > 0 ? zoom : 8,
      });
    },
    [bgMetersPerPixel]
  );

  // Build initial mappings whenever a DXF is parsed
  const initializeMappingsForDxf = useCallback(
    (parsed: ParsedDxf) => {
      const savedPrefs = loadSavedLayerPrefs();
      const next: Record<string, CadLayerMapping> = {};

      for (const layer of parsed.layers) {
        const pref = savedPrefs[layer.name.toUpperCase()];
        const normLayer = normalizeCodeMatch(layer.name);

        // Try matching an existing project BOQ item first (saved pref or code in layer name)
        let matchedBoq: BoqItem | undefined;
        if (pref?.articleCode) {
          matchedBoq = project.boqItems.find(
            (b) => normalizeCodeMatch(b.code) === normalizeCodeMatch(pref.articleCode || "")
          );
        }
        if (!matchedBoq) {
          matchedBoq = project.boqItems.find((b) => {
            const nc = normalizeCodeMatch(b.code);
            return nc.length >= 3 && normLayer.includes(nc);
          });
        }

        // Otherwise check library article match
        let matchedLibCode: string | undefined = pref?.articleCode;
        if (!matchedBoq && !matchedLibCode) {
          const libHit = libraryArticles.find((a) => {
            const nc = normalizeCodeMatch(a.code);
            return nc.length >= 3 && normLayer.includes(nc);
          });
          if (libHit) matchedLibCode = libHit.code;
        }

        const mode =
          matchedBoq
            ? unitToCadMode(matchedBoq.unit)
            : pref?.mode || layer.suggestedMode;

        next[layer.name] = {
          layerName: layer.name,
          enabled: !layer.isAnnotationOnly && !layer.isOff,
          boqItemId: matchedBoq?.id,
          articleCode: matchedBoq?.code || matchedLibCode,
          mode,
          widthOrFactor: pref?.widthOrFactor ?? 1,
          heightOrDepth: pref?.heightOrDepth ?? 1,
          blockFilter: "ALL",
          segmentPrefix: pref?.segmentPrefix || "",
        };
      }

      setMappings(next);
      setHiddenLayers({});
      setSegmentOverrides({});
      setExpandedLayer(null);
      setHighlightedLayer(null);
      setHighlightedSegmentId(null);

      // Prefer first non-annotation layer as drawing layer
      const firstGeom = parsed.layers.find((l) => !l.isAnnotationOnly);
      if (firstGeom) setActiveDrawLayer(firstGeom.name);
    },
    [libraryArticles, project.boqItems]
  );

  const loadDxfContent = useCallback(
    (content: string, fileName: string) => {
      setErrorMessage(null);
      setStatusMessage(null);
      try {
        const parsed = parseDxfText(content, fileName);
        if (parsed.entities.length === 0) {
          setErrorMessage(
            "Δεν βρέθηκαν σχεδιαστικά στοιχεία στο αρχείο .DXF. Βεβαιωθείτε ότι είναι σε μορφή ASCII DXF (AutoCAD Model Space)."
          );
          return;
        }
        setDxf(parsed);
        setUnit(parsed.detectedUnit);
        setLabelLayerFilter("ALL");
        initializeMappingsForDxf(parsed);
        setStatusMessage(
          `Φορτώθηκε το «${fileName}»: ${parsed.layers.length} layers, ${parsed.entities.length} στοιχεία και ${parsed.labels.length} ετικέτες/κόμβοι (μονάδες: ${parsed.detectedUnit}).`
        );
        window.setTimeout(() => fitCameraToContent(parsed, bgImage), 60);
      } catch (err) {
        setErrorMessage(
          err instanceof Error
            ? `Αποτυχία ανάγνωσης DXF: ${err.message}`
            : "Αποτυχία ανάγνωσης αρχείου DXF."
        );
      }
    },
    [bgImage, fitCameraToContent, initializeMappingsForDxf]
  );

  const handleDxfFile = async (file: File) => {
    const buffer = await file.arrayBuffer();
    const text = decodeDxfBuffer(buffer);
    loadDxfContent(text, file.name);
  };

  const handleBgImageFile = (file: File) => {
    setErrorMessage(null);
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        setBgImage(img);
        setBgImageName(file.name);
        if (allLayerNames.length === 0) {
          setCustomLayerNames(["ΣΧΕΔΙΑΣΗ_1"]);
          setMappings((prev) => ({
            ...prev,
            ΣΧΕΔΙΑΣΗ_1: prev["ΣΧΕΔΙΑΣΗ_1"] || {
              layerName: "ΣΧΕΔΙΑΣΗ_1",
              enabled: true,
              mode: "length",
              widthOrFactor: 1,
              heightOrDepth: 1,
              blockFilter: "ALL",
              segmentPrefix: "",
            },
          }));
          setActiveDrawLayer("ΣΧΕΔΙΑΣΗ_1");
        }
        setStatusMessage(
          `Φορτώθηκε το υπόβαθρο «${file.name}». Πατήστε «Κλίμακα» για να ορίσετε 2 γνωστά σημεία πριν μετρήσετε.`
        );
        window.setTimeout(() => fitCameraToContent(dxf, img, bgMetersPerPixel), 60);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleLoadSampleDxf = () => {
    loadDxfContent(createSampleDxfContent(), "Παράδειγμα_Οδού_και_Αγωγού.dxf");
  };

  const handleAddCustomLayer = () => {
    const clean = newCustomLayerName.trim();
    if (!clean) return;
    if (!allLayerNames.includes(clean)) {
      setCustomLayerNames((prev) => [...prev, clean]);
      setMappings((prev) => ({
        ...prev,
        [clean]: {
          layerName: clean,
          enabled: true,
          mode: "length",
          widthOrFactor: 1,
          heightOrDepth: 1,
          blockFilter: "ALL",
          segmentPrefix: "",
        },
      }));
    }
    setActiveDrawLayer(clean);
    setNewCustomLayerName("");
  };

  // Extract segments live whenever DXF, unit, radius, split toggle, or user shapes change
  const segmentsByLayer = useMemo(() => {
    const out: Record<string, CadSegment[]> = {};
    for (const layerName of allLayerNames) {
      const m = mappings[layerName];
      out[layerName] = extractLayerSegments(dxf, layerName, {
        unit,
        nodeSearchRadiusM: Math.max(0.1, nodeSearchRadiusM || 5),
        splitPolylineAtNodes,
        labelLayerFilter,
        blockFilter: m?.blockFilter || "ALL",
        customPrefix: m?.segmentPrefix || "",
        userShapes,
      });
    }
    return out;
  }, [allLayerNames, dxf, labelLayerFilter, mappings, nodeSearchRadiusM, splitPolylineAtNodes, unit, userShapes]);

  const computeSegmentQty = useCallback(
    (seg: CadSegment, mapping: CadLayerMapping | undefined): number => {
      if (!mapping) return 0;
      const ov = segmentOverrides[seg.id];
      const sign = ov?.sign ?? 1;
      const factor = Number.isFinite(mapping.widthOrFactor) && mapping.widthOrFactor > 0 ? mapping.widthOrFactor : 1;
      const depth = Number.isFinite(mapping.heightOrDepth) && mapping.heightOrDepth > 0 ? mapping.heightOrDepth : 1;

      if (mapping.mode === "count") {
        return sign * seg.count;
      }
      if (mapping.mode === "length") {
        return sign * Number((seg.rawLengthM * factor).toFixed(3));
      }
      if (mapping.mode === "area") {
        if (seg.kind === "area" || seg.rawAreaM2 > 0) {
          return sign * Number((seg.rawAreaM2 * factor).toFixed(3));
        }
        return sign * Number((seg.rawLengthM * factor).toFixed(3));
      }
      // volume
      if (seg.kind === "area" || seg.rawAreaM2 > 0) {
        return sign * Number((seg.rawAreaM2 * factor * depth).toFixed(3));
      }
      return sign * Number((seg.rawLengthM * factor * depth).toFixed(3));
    },
    [segmentOverrides]
  );

  const getLayerTotal = useCallback(
    (layerName: string): number => {
      const m = mappings[layerName];
      const segs = segmentsByLayer[layerName] || [];
      return segs.reduce((acc, s) => {
        if (segmentOverrides[s.id]?.enabled === false) return acc;
        return acc + computeSegmentQty(s, m);
      }, 0);
    },
    [computeSegmentQty, mappings, segmentOverrides, segmentsByLayer]
  );

  // World <-> Screen conversions
  const worldToScreen = useCallback(
    (pt: Pt2D, width: number, height: number): Pt2D => ({
      x: (pt.x - camera.x) * camera.zoom + width / 2,
      y: -(pt.y - camera.y) * camera.zoom + height / 2,
    }),
    [camera]
  );

  const screenToWorld = useCallback(
    (sx: number, sy: number, width: number, height: number): Pt2D => ({
      x: (sx - width / 2) / camera.zoom + camera.x,
      y: -(sy - height / 2) / camera.zoom + camera.y,
    }),
    [camera]
  );

  // Main Canvas Renderer
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const dpr = window.devicePixelRatio || 1;
    const width = container.clientWidth || 800;
    const height = container.clientHeight || 480;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Background
    ctx.fillStyle = darkBlueprint ? "#0f172a" : "#f8fafc";
    ctx.fillRect(0, 0, width, height);

    // Subtle drafting grid
    const rawStepWorld = 80 / Math.max(camera.zoom, 1e-6);
    const mag = Math.pow(10, Math.floor(Math.log10(rawStepWorld)));
    const gridStep =
      rawStepWorld / mag < 2 ? mag : rawStepWorld / mag < 5 ? 2 * mag : 5 * mag;
    const topLeftW = screenToWorld(0, 0, width, height);
    const botRightW = screenToWorld(width, height, width, height);
    const gxStart = Math.floor(topLeftW.x / gridStep) * gridStep;
    const gyStart = Math.floor(botRightW.y / gridStep) * gridStep;
    ctx.strokeStyle = darkBlueprint ? "rgba(148,163,184,0.08)" : "rgba(15,23,42,0.07)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let gx = gxStart; gx <= botRightW.x; gx += gridStep) {
      const sx = worldToScreen({ x: gx, y: 0 }, width, height).x;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, height);
    }
    for (let gy = gyStart; gy <= topLeftW.y; gy += gridStep) {
      const sy = worldToScreen({ x: 0, y: gy }, width, height).y;
      ctx.moveTo(0, sy);
      ctx.lineTo(width, sy);
    }
    ctx.stroke();

    // Background plan image if loaded
    if (bgImage) {
      const imgW = bgImage.width * bgMetersPerPixel;
      const imgH = bgImage.height * bgMetersPerPixel;
      const pTopLeft = worldToScreen({ x: 0, y: imgH }, width, height);
      const pBotRight = worldToScreen({ x: imgW, y: 0 }, width, height);
      ctx.save();
      ctx.globalAlpha = darkBlueprint ? 0.72 : 0.92;
      ctx.drawImage(
        bgImage,
        pTopLeft.x,
        pTopLeft.y,
        pBotRight.x - pTopLeft.x,
        pBotRight.y - pTopLeft.y
      );
      ctx.restore();
    }

    const resolveStroke = (layerName: string, entColor?: string): string => {
      const base = entColor || dxf?.layerMap[layerName]?.color || "#38bdf8";
      if (!darkBlueprint && (base === "#e2e8f0" || base === "#f8fafc" || base === "#f1f5f9")) {
        return "#0f172a";
      }
      return base;
    };

    const drawEntity = (
      ent: DxfEntity,
      layerColor: string,
      alpha: number,
      lineWidth: number,
      parentTransform?: (p: Pt2D) => Pt2D
    ) => {
      const xf = (p: Pt2D) => worldToScreen(parentTransform ? parentTransform(p) : p, width, height);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = layerColor;
      ctx.fillStyle = layerColor;
      ctx.lineWidth = lineWidth;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      if (ent.kind === "LINE") {
        const a = xf(ent.start);
        const b = xf(ent.end);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      } else if (
        ent.kind === "LWPOLYLINE" ||
        ent.kind === "POLYLINE" ||
        ent.kind === "CIRCLE" ||
        ent.kind === "ARC" ||
        ent.kind === "ELLIPSE" ||
        ent.kind === "SPLINE"
      ) {
        if (ent.points.length >= 2) {
          ctx.beginPath();
          const p0 = xf(ent.points[0]);
          ctx.moveTo(p0.x, p0.y);
          for (let i = 1; i < ent.points.length; i++) {
            const pi = xf(ent.points[i]);
            ctx.lineTo(pi.x, pi.y);
          }
          const isClosed =
            ent.kind === "CIRCLE" ||
            (ent.kind !== "ARC" && ent.closed);
          if (isClosed) {
            ctx.closePath();
            ctx.save();
            ctx.globalAlpha = alpha * 0.14;
            ctx.fill();
            ctx.restore();
          }
          ctx.stroke();
        }
      } else if (ent.kind === "HATCH") {
        for (const loop of ent.loops) {
          if (loop.length < 3) continue;
          ctx.beginPath();
          const p0 = xf(loop[0]);
          ctx.moveTo(p0.x, p0.y);
          for (let i = 1; i < loop.length; i++) {
            const pi = xf(loop[i]);
            ctx.lineTo(pi.x, pi.y);
          }
          ctx.closePath();
          ctx.save();
          ctx.globalAlpha = alpha * 0.25;
          ctx.fill();
          ctx.restore();
          ctx.stroke();
        }
      } else if (ent.kind === "INSERT") {
        const blk = dxf?.blocks[ent.blockName];
        if (blk && blk.entities.length > 0 && !parentTransform) {
          const tx = (pt: Pt2D) => transformPoint(pt, ent, blk.basePoint);
          for (const child of blk.entities) {
            if (child.kind === "TEXT") continue;
            drawEntity(child, layerColor, alpha, lineWidth, tx);
          }
        } else {
          const p = xf(ent.position);
          const r = Math.max(4, Math.min(8, lineWidth * 3));
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(p.x - r - 2, p.y);
          ctx.lineTo(p.x + r + 2, p.y);
          ctx.moveTo(p.x, p.y - r - 2);
          ctx.lineTo(p.x, p.y + r + 2);
          ctx.stroke();
        }
      } else if (ent.kind === "POINT") {
        const p = xf(ent.position);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (ent.kind === "TEXT" && showLabels) {
        const p = xf(ent.position);
        const fontSize = Math.max(9, Math.min(14, ent.height * camera.zoom * 0.95));
        ctx.font = `600 ${fontSize}px Inter, system-ui, sans-serif`;
        ctx.textAlign = "left";
        ctx.textBaseline = "bottom";
        if (darkBlueprint) {
          ctx.fillStyle = "#fde68a";
        } else {
          ctx.fillStyle = "#1e293b";
        }
        ctx.fillText(ent.text, p.x + 2, p.y - 2);
      }

      ctx.restore();
    };

    // Draw DXF entities
    if (dxf) {
      for (const ent of dxf.entities) {
        if (hiddenLayers[ent.layer]) continue;
        const isLayerHi = highlightedLayer === ent.layer;
        const dimmed = Boolean(highlightedLayer && !isLayerHi) || Boolean(highlightedSegmentId);
        const color = isLayerHi ? "#f59e0b" : resolveStroke(ent.layer, ent.color);
        const alpha = dimmed ? 0.2 : 0.92;
        const lw = isLayerHi ? 2.8 : 1.5;
        drawEntity(ent, color, alpha, lw);
      }
    }

    // Draw user-sketched shapes
    for (const us of userShapes) {
      if (hiddenLayers[us.layer]) continue;
      const isHi = highlightedLayer === us.layer || highlightedSegmentId === us.id;
      const color = isHi ? "#f59e0b" : "#38bdf8";
      ctx.save();
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = isHi ? 3 : 2;
      if (us.kind === "point" && us.points[0]) {
        const p = worldToScreen(us.points[0], width, height);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
        ctx.fill();
      } else if (us.points.length >= 2) {
        ctx.beginPath();
        const p0 = worldToScreen(us.points[0], width, height);
        ctx.moveTo(p0.x, p0.y);
        for (let i = 1; i < us.points.length; i++) {
          const pi = worldToScreen(us.points[i], width, height);
          ctx.lineTo(pi.x, pi.y);
        }
        if (us.kind === "polygon") {
          ctx.closePath();
          ctx.save();
          ctx.globalAlpha = 0.2;
          ctx.fill();
          ctx.restore();
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    // Highlight specific selected segment (N1-N2 etc.)
    if (highlightedSegmentId) {
      for (const layerName of allLayerNames) {
        const hit = (segmentsByLayer[layerName] || []).find((s) => s.id === highlightedSegmentId);
        if (!hit) continue;
        ctx.save();
        ctx.strokeStyle = "#f59e0b";
        ctx.fillStyle = "#f59e0b";
        ctx.lineWidth = 4.5;
        ctx.lineCap = "round";
        if (hit.points.length === 1) {
          const p = worldToScreen(hit.points[0], width, height);
          ctx.beginPath();
          ctx.arc(p.x, p.y, 10, 0, Math.PI * 2);
          ctx.stroke();
        } else if (hit.points.length >= 2) {
          ctx.beginPath();
          const p0 = worldToScreen(hit.points[0], width, height);
          ctx.moveTo(p0.x, p0.y);
          for (let i = 1; i < hit.points.length; i++) {
            const pi = worldToScreen(hit.points[i], width, height);
            ctx.lineTo(pi.x, pi.y);
          }
          if (hit.isClosed) {
            ctx.closePath();
            ctx.save();
            ctx.globalAlpha = 0.22;
            ctx.fill();
            ctx.restore();
          }
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // Segment number badges overlay (N1-N2: 28,00 m)
    if (showSegmentBadges) {
      const layersToBadge = highlightedLayer
        ? [highlightedLayer]
        : highlightedSegmentId
          ? allLayerNames
          : allLayerNames.filter((ln) => mappings[ln]?.enabled && !hiddenLayers[ln]);

      ctx.save();
      ctx.font = "600 10px Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const ln of layersToBadge) {
        const segs = segmentsByLayer[ln] || [];
        const mapping = mappings[ln];
        for (const seg of segs) {
          if (highlightedSegmentId && seg.id !== highlightedSegmentId) continue;
          if (!highlightedSegmentId && segs.length > 60) continue; // avoid clutter on massive plans unless layer focused
          if (segmentOverrides[seg.id]?.enabled === false) continue;
          const displayLbl = segmentOverrides[seg.id]?.label ?? seg.label;
          const val = computeSegmentQty(seg, mapping);
          const unitStr =
            mapping?.mode === "area"
              ? "m²"
              : mapping?.mode === "volume"
                ? "m³"
                : mapping?.mode === "count"
                  ? "τεμ."
                  : "μ.";
          const text =
            seg.kind === "block" || seg.kind === "point"
              ? displayLbl
              : `${displayLbl}: ${formatNumber(Math.abs(val))} ${unitStr}`;
          const sp = worldToScreen(seg.anchor, width, height);
          const metrics = ctx.measureText(text);
          const padX = 5;
          const bw = metrics.width + padX * 2;
          const bh = 16;
          ctx.fillStyle =
            highlightedSegmentId === seg.id
              ? "#f59e0b"
              : darkBlueprint
                ? "rgba(15, 23, 42, 0.88)"
                : "rgba(255, 255, 255, 0.92)";
          ctx.strokeStyle =
            highlightedSegmentId === seg.id
              ? "#fff"
              : darkBlueprint
                ? "rgba(56, 189, 248, 0.6)"
                : "rgba(30, 64, 175, 0.45)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(sp.x - bw / 2, sp.y - bh / 2, bw, bh, 4);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle =
            highlightedSegmentId === seg.id
              ? "#0f172a"
              : darkBlueprint
                ? "#e0f2fe"
                : "#0f172a";
          ctx.fillText(text, sp.x, sp.y + 0.5);
        }
      }
      ctx.restore();
    }

    // Active drawing / calibration preview
    if (draftPoints.length > 0 && (tool === "polyline" || tool === "polygon")) {
      ctx.save();
      ctx.strokeStyle = "#38bdf8";
      ctx.fillStyle = "#38bdf8";
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      const p0 = worldToScreen(draftPoints[0], width, height);
      ctx.moveTo(p0.x, p0.y);
      for (let i = 1; i < draftPoints.length; i++) {
        const pi = worldToScreen(draftPoints[i], width, height);
        ctx.lineTo(pi.x, pi.y);
      }
      if (cursorWorld) {
        const cp = worldToScreen(cursorWorld, width, height);
        ctx.lineTo(cp.x, cp.y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      for (const dp of draftPoints) {
        const p = worldToScreen(dp, width, height);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    if (tool === "calibrate" && calibPoints.length > 0) {
      ctx.save();
      ctx.strokeStyle = "#f43f5e";
      ctx.fillStyle = "#f43f5e";
      ctx.lineWidth = 2;
      const p0 = worldToScreen(calibPoints[0], width, height);
      ctx.beginPath();
      ctx.arc(p0.x, p0.y, 5, 0, Math.PI * 2);
      ctx.fill();
      if (cursorWorld && calibPoints.length === 1) {
        const cp = worldToScreen(cursorWorld, width, height);
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(cp.x, cp.y);
        ctx.stroke();
      }
      ctx.restore();
    }
  }, [
    allLayerNames,
    bgImage,
    bgMetersPerPixel,
    calibPoints,
    camera,
    computeSegmentQty,
    cursorWorld,
    darkBlueprint,
    draftPoints,
    dxf,
    hiddenLayers,
    highlightedLayer,
    highlightedSegmentId,
    mappings,
    screenToWorld,
    segmentOverrides,
    segmentsByLayer,
    showLabels,
    showSegmentBadges,
    tool,
    userShapes,
    worldToScreen,
  ]);

  // Resize observer so canvas stays razor-sharp when window or sidebar resizes
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      setCamera((prev) => ({ ...prev }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const commitDraftShape = (closeAsPolygon: boolean) => {
    if (closeAsPolygon && draftPoints.length >= 3) {
      const nextIdx = userShapes.filter((u) => u.layer === activeDrawLayer).length + 1;
      setUserShapes((prev) => [
        ...prev,
        {
          id: `usr-${Date.now()}`,
          layer: activeDrawLayer,
          kind: "polygon",
          label: `Πολύγωνο ${nextIdx}`,
          points: draftPoints,
        },
      ]);
    } else if (!closeAsPolygon && draftPoints.length >= 2) {
      const nextIdx = userShapes.filter((u) => u.layer === activeDrawLayer).length + 1;
      setUserShapes((prev) => [
        ...prev,
        {
          id: `usr-${Date.now()}`,
          layer: activeDrawLayer,
          kind: "polyline",
          label: `Τμήμα N${nextIdx}-N${nextIdx + 1}`,
          points: draftPoints,
        },
      ]);
    }
    setDraftPoints([]);
  };

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const wPt = screenToWorld(sx, sy, rect.width, rect.height);

    if (tool === "pan") {
      dragRef.current = {
        active: true,
        startX: e.clientX,
        startY: e.clientY,
        camX: camera.x,
        camY: camera.y,
      };
      return;
    }

    if (tool === "point") {
      const nextIdx = userShapes.filter((u) => u.layer === activeDrawLayer).length + 1;
      setUserShapes((prev) => [
        ...prev,
        {
          id: `usr-${Date.now()}`,
          layer: activeDrawLayer,
          kind: "point",
          label: `Σημείο ${nextIdx}`,
          points: [wPt],
        },
      ]);
      return;
    }

    if (tool === "polyline" || tool === "polygon") {
      setDraftPoints((prev) => [...prev, wPt]);
      return;
    }

    if (tool === "calibrate") {
      if (calibPoints.length === 0) {
        setCalibPoints([wPt]);
      } else {
        setCalibPoints([calibPoints[0], wPt]);
        setCalibModalOpen(true);
      }
    }
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    setCursorWorld(screenToWorld(sx, sy, rect.width, rect.height));

    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      setCamera((prev) => ({
        ...prev,
        x: dragRef.current.camX - dx / prev.zoom,
        y: dragRef.current.camY + dy / prev.zoom,
      }));
    }
  };

  const handleCanvasMouseUp = () => {
    dragRef.current.active = false;
  };

  const handleCanvasDoubleClick = () => {
    if (tool === "polyline") commitDraftShape(false);
    else if (tool === "polygon") commitDraftShape(true);
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const before = screenToWorld(sx, sy, rect.width, rect.height);
    const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
    const nextZoom = Math.max(0.05, Math.min(2000, camera.zoom * factor));
    setCamera({
      zoom: nextZoom,
      x: before.x - (sx - rect.width / 2) / nextZoom,
      y: before.y + (sy - rect.height / 2) / nextZoom,
    });
  };

  const applyCalibration = () => {
    if (calibPoints.length < 2) return;
    const measuredWorldDist = distance2D(calibPoints[0], calibPoints[1]);
    const realDist = Number(calibRealDistance.replace(",", "."));
    if (measuredWorldDist > 0 && Number.isFinite(realDist) && realDist > 0) {
      const ratio = realDist / measuredWorldDist;
      const nextMpp = bgMetersPerPixel * ratio;
      setBgMetersPerPixel(nextMpp);
      setStatusMessage(
        `Η κλίμακα ρυθμίστηκε! Το υπόβαθρο αντιστοιχεί πλέον σε πραγματικά μέτρα (1 px = ${nextMpp.toFixed(4)} m).`
      );
      window.setTimeout(() => fitCameraToContent(dxf, bgImage, nextMpp), 60);
    }
    setCalibPoints([]);
    setCalibModalOpen(false);
    setTool("pan");
  };

  // Article selection handler: picks either existing Project BOQ item ("boq:<id>") or Library Article ("lib:<id>")
  const handleSelectArticleForLayer = (layerName: string, rawValue: string) => {
    if (!rawValue) {
      setMappings((prev) => ({
        ...prev,
        [layerName]: {
          ...prev[layerName],
          boqItemId: undefined,
          articleCode: undefined,
        },
      }));
      return;
    }

    if (rawValue.startsWith("boq:")) {
      const boqId = rawValue.slice(4);
      const boq = project.boqItems.find((b) => b.id === boqId);
      if (!boq) return;
      setMappings((prev) => ({
        ...prev,
        [layerName]: {
          ...prev[layerName],
          enabled: true,
          boqItemId: boq.id,
          articleCode: boq.code,
          mode: unitToCadMode(boq.unit),
        },
      }));
    } else if (rawValue.startsWith("lib:")) {
      const libId = rawValue.slice(4);
      const lib = libraryArticles.find((a) => a.id === libId);
      if (!lib) return;
      setMappings((prev) => ({
        ...prev,
        [layerName]: {
          ...prev[layerName],
          enabled: true,
          boqItemId: undefined,
          articleCode: lib.code,
          mode: unitToCadMode(lib.unit),
        },
      }));
    }
  };

  // Push all enabled & mapped layers into project.measurements!
  const handleTransferToTakeoffs = () => {
    setErrorMessage(null);
    setStatusMessage(null);

    const enabledMapped = allLayerNames
      .map((ln) => mappings[ln])
      .filter((m): m is CadLayerMapping => Boolean(m && m.enabled && (m.boqItemId || m.articleCode)));

    if (enabledMapped.length === 0) {
      setErrorMessage(
        "Επιλέξτε τουλάχιστον 1 ενεργό Layer και συνδέστε το με ένα άρθρο (Α.Τ.) πριν τη μεταφορά."
      );
      return;
    }

    let nextBoq = [...project.boqItems];
    let nextCategories = getOrderedProjectCategories(project);
    let nextMeasurements: MeasurementRow[] = [...(project.measurements || [])];
    const prefs = loadSavedLayerPrefs();
    let totalRowsAdded = 0;
    const touchedBoqIds = new Set<string>();

    for (const m of enabledMapped) {
      let targetBoq = m.boqItemId
        ? nextBoq.find((b) => b.id === m.boqItemId)
        : nextBoq.find((b) => normalizeCodeMatch(b.code) === normalizeCodeMatch(m.articleCode || ""));

      // Auto-create BOQ item from Price Library if chosen from library
      if (!targetBoq && m.articleCode) {
        const libArt = libraryArticles.find(
          (a) => normalizeCodeMatch(a.code) === normalizeCodeMatch(m.articleCode || "")
        );
        if (libArt) {
          const tierPrice = getPriceForTier(libArt, activeTier);
          const created: BoqItem = {
            id: `boq-cad-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            code: libArt.code,
            description: libArt.description,
            unit: libArt.unit,
            contractQty: 0,
            prevCertifiedQty: 0,
            currentQty: 0,
            unitPrice: tierPrice,
            priceUnder1_5M: libArt.priceUnder1_5M ?? libArt.unitPrice,
            price1_5MTo5M: libArt.price1_5MTo5M ?? libArt.unitPrice,
            priceOver5M: libArt.priceOver5M ?? libArt.unitPrice,
            priceOver10M: libArt.priceOver10M,
            revisionCode: libArt.revisionCode,
            revisionPrice: libArt.revisionPrice,
            workCategory: libArt.category || undefined,
            technicalDescription: libArt.technicalDescription,
            detailedTariffText: libArt.detailedTariffText,
            priceAnalysis: libArt.priceAnalysis ? libArt.priceAnalysis.map((p) => ({ ...p })) : undefined,
          };
          if (created.workCategory && !nextCategories.includes(created.workCategory)) {
            nextCategories = [...nextCategories, created.workCategory];
          }
          nextBoq = orderBoqItemsByCategories([...nextBoq, created], nextCategories);
          targetBoq = created;
        }
      }

      if (!targetBoq) continue;
      touchedBoqIds.add(targetBoq.id);

      // Remember this Layer -> Article mapping globally for future projects
      prefs[m.layerName.toUpperCase()] = {
        articleCode: targetBoq.code,
        mode: m.mode,
        widthOrFactor: m.widthOrFactor,
        heightOrDepth: m.heightOrDepth,
        segmentPrefix: m.segmentPrefix,
      };

      const sourceTag = `cad:${m.layerName}`;
      if (replaceExistingCadRows) {
        nextMeasurements = nextMeasurements.filter(
          (row) => !(row.boqItemId === targetBoq!.id && row.phase === targetPhase && row.sourceTag === sourceTag)
        );
      }

      const activeSegs = (segmentsByLayer[m.layerName] || []).filter(
        (s) => segmentOverrides[s.id]?.enabled !== false
      );

      const factor = Number.isFinite(m.widthOrFactor) && m.widthOrFactor > 0 ? m.widthOrFactor : 1;
      const depth = Number.isFinite(m.heightOrDepth) && m.heightOrDepth > 0 ? m.heightOrDepth : 1;

      if (m.mode === "count" && groupBlocksByType) {
        // Group identical block names cleanly (e.g. "FOT_LED (Layer: FOTISTIKA)") while preserving points
        const groups = new Map<string, { label: string; count: number; sign: 1 | -1 }>();
        for (const s of activeSegs) {
          const sign = segmentOverrides[s.id]?.sign ?? 1;
          const customLabel = segmentOverrides[s.id]?.label?.trim();
          const key = customLabel
            ? `custom:${s.id}`
            : s.blockName
              ? `blk:${s.blockName}:${sign}`
              : `pt:${s.label}:${sign}`;
          const existing = groups.get(key);
          if (existing) {
            existing.count += s.count;
          } else {
            groups.set(key, {
              label: customLabel || s.blockName || s.label,
              count: s.count,
              sign,
            });
          }
        }
        let gIdx = 0;
        for (const g of groups.values()) {
          nextMeasurements.push({
            id: `mr-cad-${Date.now()}-${gIdx++}-${Math.random().toString(36).slice(2, 5)}`,
            boqItemId: targetBoq.id,
            phase: targetPhase,
            location: `${g.label} [Layer: ${m.layerName}]`,
            sign: g.sign,
            count: g.count,
            length: null,
            width: null,
            height: null,
            sourceTag,
          });
          totalRowsAdded++;
        }
      } else {
        // One detailed MeasurementRow per segment (N1-N2, N2-N3, etc.)!
        let sIdx = 0;
        for (const s of activeSegs) {
          const sign = segmentOverrides[s.id]?.sign ?? 1;
          const locLabel = (segmentOverrides[s.id]?.label ?? s.label).trim() || s.autoLabel;
          let count: number | null = 1;
          let length: number | null = null;
          let width: number | null = null;
          let height: number | null = null;

          if (m.mode === "count") {
            count = s.count;
          } else if (m.mode === "length") {
            length = Number((s.rawLengthM * factor).toFixed(3));
          } else if (m.mode === "area") {
            if (s.kind === "area" || s.rawAreaM2 > 0) {
              length = Number(s.rawAreaM2.toFixed(3));
              width = Number(factor.toFixed(3));
            } else {
              length = Number(s.rawLengthM.toFixed(3));
              width = Number(factor.toFixed(3));
            }
          } else {
            // volume
            if (s.kind === "area" || s.rawAreaM2 > 0) {
              length = Number(s.rawAreaM2.toFixed(3));
              width = Number(factor.toFixed(3));
              height = Number(depth.toFixed(3));
            } else {
              length = Number(s.rawLengthM.toFixed(3));
              width = Number(factor.toFixed(3));
              height = Number(depth.toFixed(3));
            }
          }

          nextMeasurements.push({
            id: `mr-cad-${Date.now()}-${sIdx++}-${Math.random().toString(36).slice(2, 5)}`,
            boqItemId: targetBoq.id,
            phase: targetPhase,
            location: `${locLabel} [${m.layerName}]`,
            sign,
            count,
            length,
            width,
            height,
            sourceTag,
          });
          totalRowsAdded++;
        }
      }
    }

    // Recompute totals for every touched BOQ item
    const updatedBoq = nextBoq.map((item) => {
      if (!touchedBoqIds.has(item.id)) return item;
      const sum = nextMeasurements
        .filter((r) => r.boqItemId === item.id && r.phase === targetPhase)
        .reduce((acc, r) => acc + computeMeasurementLineQty(r), 0);
      const rounded = Math.max(0, Number(sum.toFixed(2)));
      return targetPhase === "prometrisi"
        ? { ...item, contractQty: rounded }
        : { ...item, currentQty: rounded };
    });

    saveLayerPrefs(prefs);
    onUpdateProject({
      ...project,
      workCategories: nextCategories,
      boqItems: updatedBoq,
      measurements: nextMeasurements,
    });

    setStatusMessage(
      `Μεταφέρθηκαν επιτυχώς ${totalRowsAdded} αναλυτικές γραμμές (${touchedBoqIds.size} άρθρα) στην ${
        targetPhase === "prometrisi" ? "Προμέτρηση" : "Επιμέτρηση"
      } του έργου «${project.title}»!`
    );
  };

  const mappedEnabledCount = allLayerNames.filter(
    (ln) => mappings[ln]?.enabled && (mappings[ln]?.boqItemId || mappings[ln]?.articleCode)
  ).length;

  const totalSelectedSegments = useMemo(() => {
    let total = 0;
    for (const ln of allLayerNames) {
      const m = mappings[ln];
      if (!m?.enabled || (!m.boqItemId && !m.articleCode)) continue;
      total += (segmentsByLayer[ln] || []).filter((s) => segmentOverrides[s.id]?.enabled !== false).length;
    }
    return total;
  }, [allLayerNames, mappings, segmentOverrides, segmentsByLayer]);

  const modeLabel = (mode: CadMeasureMode) =>
    mode === "length"
      ? "μ.μ."
      : mode === "area"
        ? "m²"
        : mode === "volume"
          ? "m³"
          : "τεμ.";

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Σχεδιαστήριο &amp; Προμετρήσεις ανά Layer
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Ανεβάστε αρχείο <span className="font-semibold text-slate-800">.DXF</span> (ή κάτοψη εικόνας), αντιστοιχίστε κάθε Layer σε άρθρο (Α.Τ.) και μεταφέρετε αυτόματα τα τμήματα (<span className="font-mono font-semibold text-slate-800">N1-N2</span>, <span className="font-mono font-semibold text-slate-800">N2-N3</span>...) στις Προμετρήσεις.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={dxfInputRef}
            type="file"
            accept=".dxf,.DXF"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleDxfFile(f);
              e.target.value = "";
            }}
          />
          <input
            ref={imgInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleBgImageFile(f);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            onClick={handleLoadSampleDxf}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Sparkles className="h-3.5 w-3.5 text-amber-600" />
            <span>Δοκιμαστικό .DXF</span>
          </button>
          <button
            type="button"
            onClick={() => imgInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <ImageIcon className="h-3.5 w-3.5 text-slate-600" />
            <span>Υπόβαθρο Εικόνας</span>
          </button>
          <button
            type="button"
            onClick={() => dxfInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-800 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-900 whitespace-nowrap shrink-0"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Φόρτωση .DXF</span>
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <span>{statusMessage}</span>
          <button
            type="button"
            onClick={onNavigateToTakeoffs}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap shrink-0"
          >
            <span>Μετάβαση στις Προμετρήσεις</span>
            <ArrowRightCircle className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {errorMessage && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {errorMessage}
        </div>
      )}

      {/* CAD Toolbar & Interactive Canvas */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2">
          <div className="flex flex-wrap items-center gap-1">
            {[
              { id: "pan" as ToolMode, label: "Μετακίνηση", icon: MousePointer2 },
              { id: "polyline" as ToolMode, label: "Γραμμή (μ.μ.)", icon: Minus },
              { id: "polygon" as ToolMode, label: "Πολύγωνο (m²)", icon: Pentagon },
              { id: "point" as ToolMode, label: "Σημείο (τεμ.)", icon: MapPin },
              { id: "calibrate" as ToolMode, label: "Κλίμακα", icon: Ruler },
            ].map((t) => {
              const Icon = t.icon;
              const active = tool === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setDraftPoints([]);
                    setCalibPoints([]);
                    setTool(t.id);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? "bg-slate-900 text-white"
                      : "text-slate-700 hover:bg-white hover:text-slate-900"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}

            {draftPoints.length > 0 && (
              <div className="ml-2 inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => commitDraftShape(tool === "polygon")}
                  className="rounded-md bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800"
                >
                  Ολοκλήρωση ({draftPoints.length})
                </button>
                <button
                  type="button"
                  onClick={() => setDraftPoints([])}
                  className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-600 hover:bg-slate-100"
                >
                  Ακύρωση
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {allLayerNames.length > 0 && (tool === "polyline" || tool === "polygon" || tool === "point") && (
              <select
                value={activeDrawLayer}
                onChange={(e) => setActiveDrawLayer(e.target.value)}
                className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-800"
                title="Ενεργό Layer σχεδίασης"
              >
                {allLayerNames.map((ln) => (
                  <option key={ln} value={ln}>
                    Layer: {ln}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => setShowLabels((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium ${
                showLabels
                  ? "border-blue-300 bg-blue-50 text-blue-900"
                  : "border-slate-200 bg-white text-slate-600"
              }`}
              title="Εμφάνιση/Απόκρυψη κειμένων DXF"
            >
              <Tag className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Κείμενα</span>
            </button>
            <button
              type="button"
              onClick={() => setShowSegmentBadges((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium ${
                showSegmentBadges
                  ? "border-amber-300 bg-amber-50 text-amber-900"
                  : "border-slate-200 bg-white text-slate-600"
              }`}
              title="Εμφάνιση ετικετών τμημάτων (N1-N2)"
            >
              <span>N1-N2</span>
            </button>
            <button
              type="button"
              onClick={() => setDarkBlueprint((v) => !v)}
              className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
              title="Εναλλαγή σκούρου / ανοιχτού σχεδιαστηρίου"
            >
              {darkBlueprint ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setCamera((c) => ({ ...c, zoom: c.zoom * 1.25 }))}
              className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
              title="Μεγέθυνση"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setCamera((c) => ({ ...c, zoom: Math.max(0.05, c.zoom / 1.25) }))}
              className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
              title="Σμίκρυνση"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => fitCameraToContent(dxf, bgImage)}
              className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
              title="Προσαρμογή σχεδίου στην οθόνη"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div ref={containerRef} className="relative h-[430px] w-full select-none">
          <canvas
            ref={canvasRef}
            onMouseDown={handleCanvasMouseDown}
            onMouseMove={handleCanvasMouseMove}
            onMouseUp={handleCanvasMouseUp}
            onMouseLeave={handleCanvasMouseUp}
            onDoubleClick={handleCanvasDoubleClick}
            onWheel={handleWheel}
            className={`block h-full w-full ${
              tool === "pan" ? "cursor-grab active:cursor-grabbing" : "cursor-crosshair"
            }`}
          />

          {!dxf && !bgImage && userShapes.length === 0 && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
              <div
                className={`pointer-events-auto max-w-md rounded-xl border p-6 ${
                  darkBlueprint
                    ? "border-slate-700 bg-slate-900/90 text-slate-100"
                    : "border-slate-200 bg-white/95 text-slate-900"
                }`}
              >
                <Layers className="mx-auto h-8 w-8 text-blue-400" />
                <h2 className="mt-3 text-base font-bold">
                  Φορτώστε ένα σχέδιο .DXF ή υπόβαθρο κάτοψης
                </h2>
                <p
                  className={`mt-1.5 text-xs leading-relaxed ${
                    darkBlueprint ? "text-slate-300" : "text-slate-600"
                  }`}
                >
                  Υποστηρίζονται <strong>Lines, Polylines (με τόξα), Circles, Arcs, Hatches, Blocks (INSERT)</strong> και αυτόματη αναγνώριση κόμβων/αρίθμησης (π.χ. <span className="font-mono font-semibold">N1-N2</span>).
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => dxfInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>Επιλογή .DXF</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleLoadSampleDxf}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold ${
                      darkBlueprint
                        ? "border-slate-600 bg-slate-800 text-slate-100 hover:bg-slate-700"
                        : "border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100"
                    }`}
                  >
                    <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                    <span>Δοκιμή Παραδείγματος</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Tiny coordinate / hint footer */}
          <div className="pointer-events-none absolute bottom-2 left-3 right-3 flex items-center justify-between text-[11px] font-mono">
            <span
              className={`rounded px-2 py-0.5 ${
                darkBlueprint
                  ? "bg-slate-900/80 text-slate-300"
                  : "bg-white/90 text-slate-600"
              }`}
            >
              {dxf
                ? `${dxf.fileName}${bgImageName ? ` · ${bgImageName}` : ""}`
                : bgImageName || "Κανένα αρχείο"}
              {tool === "polyline" && " · Κλικ για κορυφές, διπλό κλικ για τέλος"}
              {tool === "polygon" && " · Κλικ για κορυφές, διπλό κλικ για κλείσιμο"}
              {tool === "calibrate" && " · Κάντε κλικ σε 2 σημεία γνωστής απόστασης"}
            </span>
            {cursorWorld && (
              <span
                className={`rounded px-2 py-0.5 ${
                  darkBlueprint
                    ? "bg-slate-900/80 text-slate-300"
                    : "bg-white/90 text-slate-600"
                }`}
              >
                X: {(cursorWorld.x * UNIT_SCALE_TO_METERS[unit]).toFixed(2)}m · Y:{" "}
                {(cursorWorld.y * UNIT_SCALE_TO_METERS[unit]).toFixed(2)}m
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Detection & Numbering Settings */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-6">
        <div>
          <label className="block text-[11px] font-semibold text-slate-600">
            Μονάδες DXF
          </label>
          <select
            value={unit}
            onChange={(e) => setUnit(e.target.value as CadUnit)}
            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
          >
            <option value="m">Μέτρα (m)</option>
            <option value="cm">Εκατοστά (cm)</option>
            <option value="mm">Χιλιοστά (mm)</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-600">
            Ακτίνα κόμβου N1-N2 (m)
          </label>
          <input
            type="number"
            min="0.2"
            step="0.5"
            value={nodeSearchRadiusM}
            onChange={(e) => setNodeSearchRadiusM(Math.max(0.2, Number(e.target.value) || 5))}
            className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-mono font-semibold text-slate-900"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-600">
            Layer κειμένων / κόμβων
          </label>
          <select
            value={labelLayerFilter}
            onChange={(e) => setLabelLayerFilter(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
          >
            <option value="ALL">Όλα τα Layers ({dxf?.labels.length || 0})</option>
            {(dxf?.layers || [])
              .filter((l) => l.textCount > 0)
              .map((l) => (
                <option key={l.name} value={l.name}>
                  {l.name} ({l.textCount})
                </option>
              ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-600">
            Μεταφορά σε φάση
          </label>
          <select
            value={targetPhase}
            onChange={(e) => setTargetPhase(e.target.value as "prometrisi" | "epimetrisi")}
            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
          >
            <option value="prometrisi">Προμέτρηση (Μελέτη)</option>
            <option value="epimetrisi">Επιμέτρηση (Κατασκευή)</option>
          </select>
        </div>

        <div className="flex flex-col justify-end gap-1.5 sm:col-span-2">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={splitPolylineAtNodes}
              onChange={(e) => setSplitPolylineAtNodes(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-blue-800"
            />
            <span>Σπάσιμο Polyline ανά κόμβο (N1-N2, N2-N3...)</span>
          </label>
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={replaceExistingCadRows}
                onChange={(e) => setReplaceExistingCadRows(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-800"
              />
              <span>Αντικατάσταση παλιών CAD</span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={groupBlocksByType}
                onChange={(e) => setGroupBlocksByType(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-800"
              />
              <span>Ομαδοποίηση Blocks</span>
            </label>
          </div>
        </div>
      </div>

      {/* Layers Mapping Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Layers &amp; Αντιστοίχιση με Άρθρα (Α.Τ.) — {allLayerNames.length} Layers
            </h2>
            <p className="text-xs text-slate-500">
              Κάντε κλικ στο όνομα ενός Layer για να φωτιστεί στο σχέδιο. Πατήστε το βέλος αριστερά για έλεγχο/μετονομασία των τμημάτων (π.χ. N1-N2).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1">
              <input
                type="text"
                value={newCustomLayerName}
                onChange={(e) => setNewCustomLayerName(e.target.value)}
                placeholder="Νέο layer σχεδίασης..."
                className="w-36 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-blue-800 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleAddCustomLayer}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Προσθήκη</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleTransferToTakeoffs}
              disabled={mappedEnabledCount === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              <ArrowRightCircle className="h-3.5 w-3.5" />
              <span>
                Μεταφορά ({totalSelectedSegments} τμήματα / {mappedEnabledCount} layers)
              </span>
            </button>
          </div>
        </div>

        {allLayerNames.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-slate-500">
            Φορτώστε ένα αρχείο <strong>.DXF</strong> ή προσθέστε ένα layer σχεδίασης για να ξεκινήσετε.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 font-semibold text-slate-600">
                  <th className="w-9 px-3 py-2.5"></th>
                  <th className="px-3 py-2.5">Layer Σχεδίου</th>
                  <th className="px-3 py-2.5 min-w-[230px]">Σύνδεση με Άρθρο (Α.Τ.)</th>
                  <th className="px-2 py-2.5 w-28">Μέτρηση</th>
                  <th className="px-2 py-2.5 w-24 text-right">Συντ. / Πλ.</th>
                  <th className="px-2 py-2.5 w-24 text-right">Ύψος / Βάθος</th>
                  <th className="px-3 py-2.5 w-28 text-right">Σύνολο</th>
                  <th className="px-3 py-2.5 w-16 text-center">Ορατό</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {allLayerNames.map((layerName) => {
                  const info = dxf?.layerMap[layerName];
                  const m = mappings[layerName] || {
                    layerName,
                    enabled: true,
                    mode: "length" as CadMeasureMode,
                    widthOrFactor: 1,
                    heightOrDepth: 1,
                    blockFilter: "ALL",
                    segmentPrefix: "",
                  };
                  const segs = segmentsByLayer[layerName] || [];
                  const totalVal = getLayerTotal(layerName);
                  const isExpanded = expandedLayer === layerName;
                  const isHi = highlightedLayer === layerName;
                  const isHidden = !!hiddenLayers[layerName];
                  const blockNames = Object.keys(info?.blockNames || {});

                  const selectedValue = m.boqItemId
                    ? `boq:${m.boqItemId}`
                    : m.articleCode
                      ? (() => {
                          const b = project.boqItems.find(
                            (x) => normalizeCodeMatch(x.code) === normalizeCodeMatch(m.articleCode || "")
                          );
                          if (b) return `boq:${b.id}`;
                          const l = libraryArticles.find(
                            (x) => normalizeCodeMatch(x.code) === normalizeCodeMatch(m.articleCode || "")
                          );
                          return l ? `lib:${l.id}` : "";
                        })()
                      : "";

                  return (
                    <React.Fragment key={layerName}>
                      <tr
                        onMouseEnter={() => setHighlightedLayer(layerName)}
                        onMouseLeave={() => setHighlightedLayer((prev) => (prev === layerName ? null : prev))}
                        className={`transition-colors ${
                          isHi ? "bg-amber-50/70" : m.enabled ? "bg-white" : "bg-slate-50/60 opacity-75"
                        }`}
                      >
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                setMappings((prev) => ({
                                  ...prev,
                                  [layerName]: { ...m, enabled: !m.enabled },
                                }))
                              }
                              className="text-slate-500 hover:text-blue-800"
                              title="Συμπερίληψη στις προμετρήσεις"
                            >
                              {m.enabled ? (
                                <CheckSquare className="h-4 w-4 text-blue-800" />
                              ) : (
                                <Square className="h-4 w-4" />
                              )}
                            </button>
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <button
                            type="button"
                            onClick={() => setExpandedLayer(isExpanded ? null : layerName)}
                            className="flex items-center gap-2 text-left"
                          >
                            {isExpanded ? (
                              <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                            )}
                            <span
                              className="h-3 w-3 rounded-sm border border-slate-300 shrink-0"
                              style={{ backgroundColor: info?.color || "#38bdf8" }}
                            />
                            <div>
                              <div className="font-mono font-bold text-slate-900">{layerName}</div>
                              <div className="text-[11px] text-slate-500">
                                {segs.length} τμήματα
                                {info?.isAnnotationOnly ? " · μόνο κείμενα" : ""}
                                {blockNames.length > 0 ? ` · ${blockNames.length} τύπ. block` : ""}
                              </div>
                            </div>
                          </button>

                          {blockNames.length > 1 && (
                            <select
                              value={m.blockFilter || "ALL"}
                              onChange={(e) =>
                                setMappings((prev) => ({
                                  ...prev,
                                  [layerName]: { ...m, blockFilter: e.target.value },
                                }))
                              }
                              className="mt-1.5 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] text-slate-700"
                            >
                              <option value="ALL">Όλα τα blocks</option>
                              {blockNames.map((bn) => (
                                <option key={bn} value={bn}>
                                  {bn} ({info?.blockNames[bn]})
                                </option>
                              ))}
                            </select>
                          )}
                        </td>

                        <td className="px-3 py-2.5">
                          <select
                            value={selectedValue}
                            onChange={(e) => handleSelectArticleForLayer(layerName, e.target.value)}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-900 focus:border-blue-800 focus:outline-none"
                          >
                            <option value="">— Επιλογή άρθρου (Α.Τ.) —</option>
                            {project.boqItems.length > 0 && (
                              <optgroup label="Άρθρα Ενεργού Έργου">
                                {project.boqItems.map((b) => (
                                  <option key={b.id} value={`boq:${b.id}`}>
                                    {b.code} — {b.description.slice(0, 48)} ({b.unit})
                                  </option>
                                ))}
                              </optgroup>
                            )}
                            {libraryArticles.length > 0 && (
                              <optgroup label="Βιβλιοθήκη Άρθρων (Αυτόματη προσθήκη)">
                                {libraryArticles.slice(0, 200).map((a) => (
                                  <option key={a.id} value={`lib:${a.id}`}>
                                    {a.code} — {a.description.slice(0, 48)} ({a.unit})
                                  </option>
                                ))}
                              </optgroup>
                            )}
                          </select>
                        </td>

                        <td className="px-2 py-2.5">
                          <select
                            value={m.mode}
                            onChange={(e) =>
                              setMappings((prev) => ({
                                ...prev,
                                [layerName]: { ...m, mode: e.target.value as CadMeasureMode },
                              }))
                            }
                            className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-800"
                          >
                            <option value="length">Μήκος (μ.μ.)</option>
                            <option value="area">Εμβαδόν (m²)</option>
                            <option value="volume">Όγκος (m³)</option>
                            <option value="count">Τεμάχια (τεμ.)</option>
                          </select>
                        </td>

                        <td className="px-2 py-2.5">
                          <input
                            type="number"
                            step="0.01"
                            min="0.01"
                            value={m.widthOrFactor}
                            disabled={m.mode === "count"}
                            onChange={(e) =>
                              setMappings((prev) => ({
                                ...prev,
                                [layerName]: {
                                  ...m,
                                  widthOrFactor: Math.max(0.01, Number(e.target.value) || 1),
                                },
                              }))
                            }
                            className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-right font-mono text-xs disabled:bg-slate-100 disabled:text-slate-400"
                          />
                        </td>

                        <td className="px-2 py-2.5">
                          <input
                            type="number"
                            step="0.01"
                            min="0.01"
                            value={m.heightOrDepth}
                            disabled={m.mode !== "volume"}
                            onChange={(e) =>
                              setMappings((prev) => ({
                                ...prev,
                                [layerName]: {
                                  ...m,
                                  heightOrDepth: Math.max(0.01, Number(e.target.value) || 1),
                                },
                              }))
                            }
                            className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-right font-mono text-xs disabled:bg-slate-100 disabled:text-slate-400"
                          />
                        </td>

                        <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums text-slate-900 whitespace-nowrap">
                          {formatNumber(totalVal)} {modeLabel(m.mode)}
                        </td>

                        <td className="px-3 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() =>
                              setHiddenLayers((prev) => ({ ...prev, [layerName]: !prev[layerName] }))
                            }
                            className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                            title={isHidden ? "Εμφάνιση layer" : "Απόκρυψη layer"}
                          >
                            {isHidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </td>
                      </tr>

                      {/* Expanded segments drawer (N1-N2, N2-N3, etc.) */}
                      {isExpanded && (
                        <tr className="bg-slate-50/90">
                          <td colSpan={8} className="px-6 py-4">
                            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                              <div className="text-xs font-bold text-slate-800">
                                Αναλυτικά Τμήματα του Layer «{layerName}» ({segs.length})
                              </div>
                              <div className="flex items-center gap-2 text-xs">
                                <label className="text-slate-600">Πρόθεμα αυτόματης αρίθμησης:</label>
                                <input
                                  type="text"
                                  value={m.segmentPrefix || ""}
                                  onChange={(e) =>
                                    setMappings((prev) => ({
                                      ...prev,
                                      [layerName]: { ...m, segmentPrefix: e.target.value },
                                    }))
                                  }
                                  placeholder="π.χ. N"
                                  className="w-20 rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs"
                                />
                              </div>
                            </div>

                            {segs.length === 0 ? (
                              <div className="text-xs text-slate-500">
                                Δεν υπάρχουν μετρήσιμα γεωμετρικά στοιχεία σε αυτό το layer.
                              </div>
                            ) : (
                              <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-200 bg-white">
                                <table className="w-full text-xs">
                                  <thead className="sticky top-0 bg-slate-100 text-slate-600">
                                    <tr>
                                      <th className="w-8 px-2 py-1.5"></th>
                                      <th className="px-2 py-1.5 text-left">Θέση / Τμήμα (επεξεργάσιμο)</th>
                                      <th className="w-16 px-2 py-1.5 text-center">Πρόσημο</th>
                                      <th className="w-28 px-2 py-1.5 text-right">Μέτρηση</th>
                                      <th className="w-28 px-2 py-1.5 text-right">Ποσότητα</th>
                                      <th className="w-10 px-2 py-1.5"></th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {segs.map((seg) => {
                                      const ov = segmentOverrides[seg.id] || {};
                                      const segEnabled = ov.enabled !== false;
                                      const segSign = ov.sign ?? 1;
                                      const qty = computeSegmentQty(seg, m);
                                      const isSegHi = highlightedSegmentId === seg.id;
                                      const isUserShape = seg.entityId.startsWith("usr-");

                                      return (
                                        <tr
                                          key={seg.id}
                                          onClick={() =>
                                            setHighlightedSegmentId((prev) =>
                                              prev === seg.id ? null : seg.id
                                            )
                                          }
                                          className={`cursor-pointer ${
                                            isSegHi
                                              ? "bg-amber-50"
                                              : segEnabled
                                                ? "hover:bg-slate-50"
                                                : "opacity-50"
                                          }`}
                                        >
                                          <td className="px-2 py-1.5" onClick={(e) => e.stopPropagation()}>
                                            <input
                                              type="checkbox"
                                              checked={segEnabled}
                                              onChange={(e) =>
                                                setSegmentOverrides((prev) => ({
                                                  ...prev,
                                                  [seg.id]: { ...ov, enabled: e.target.checked },
                                                }))
                                              }
                                              className="h-3.5 w-3.5 rounded border-slate-300"
                                            />
                                          </td>
                                          <td className="px-2 py-1.5" onClick={(e) => e.stopPropagation()}>
                                            <input
                                              type="text"
                                              value={ov.label ?? seg.label}
                                              onChange={(e) =>
                                                setSegmentOverrides((prev) => ({
                                                  ...prev,
                                                  [seg.id]: { ...ov, label: e.target.value },
                                                }))
                                              }
                                              className="w-full rounded border border-transparent bg-transparent px-1.5 py-0.5 font-medium text-slate-900 hover:border-slate-200 focus:border-blue-800 focus:bg-white focus:outline-none"
                                            />
                                          </td>
                                          <td className="px-2 py-1.5 text-center" onClick={(e) => e.stopPropagation()}>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setSegmentOverrides((prev) => ({
                                                  ...prev,
                                                  [seg.id]: { ...ov, sign: segSign === 1 ? -1 : 1 },
                                                }))
                                              }
                                              className={`rounded px-2 py-0.5 font-mono font-bold ${
                                                segSign === 1
                                                  ? "bg-emerald-50 text-emerald-700"
                                                  : "bg-red-50 text-red-700"
                                              }`}
                                              title="Αλλαγή προσήμου (+ πρόσθεση / - αφαίρεση)"
                                            >
                                              {segSign === 1 ? "+" : "-"}
                                            </button>
                                          </td>
                                          <td className="px-2 py-1.5 text-right font-mono text-slate-500 whitespace-nowrap">
                                            {seg.kind === "area"
                                              ? `${formatNumber(seg.rawAreaM2)} m²`
                                              : seg.kind === "segment"
                                                ? `${formatNumber(seg.rawLengthM)} m`
                                                : `${seg.count} τεμ.`}
                                          </td>
                                          <td className="px-2 py-1.5 text-right font-mono font-semibold text-slate-900 whitespace-nowrap">
                                            {formatNumber(qty)} {modeLabel(m.mode)}
                                          </td>
                                          <td className="px-2 py-1.5 text-center" onClick={(e) => e.stopPropagation()}>
                                            {isUserShape && (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  setUserShapes((prev) =>
                                                    prev.filter((u) => u.id !== seg.entityId)
                                                  )
                                                }
                                                className="text-slate-400 hover:text-red-600"
                                                title="Διαγραφή σχήματος"
                                              >
                                                <Trash2 className="h-3.5 w-3.5" />
                                              </button>
                                            )}
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 2-Point Scale Calibration Modal */}
      {calibModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Ορισμός Κλίμακας Υποβάθρου</h3>
            <p className="text-xs text-slate-600">
              Εισάγετε την πραγματική απόσταση σε <strong>μέτρα (m)</strong> ανάμεσα στα 2 σημεία που επιλέξατε πάνω στο σχέδιο.
            </p>
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={calibRealDistance}
              onChange={(e) => setCalibRealDistance(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm font-semibold focus:border-blue-800 focus:outline-none"
              autoFocus
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setCalibPoints([]);
                  setCalibModalOpen(false);
                }}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Ακύρωση
              </button>
              <button
                type="button"
                onClick={applyCalibration}
                className="rounded-lg bg-blue-800 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-900"
              >
                Εφαρμογή Κλίμακας
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
