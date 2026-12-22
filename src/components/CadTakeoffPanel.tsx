import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Upload,
  Image as ImageIcon,
  Sparkles,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Minimize2,
  Focus,
  MousePointer2,
  Minus,
  Pentagon,
  MapPin,
  Ruler,
  Eye,
  EyeOff,
  Sun,
  Moon,
  ArrowRightCircle,
  CheckSquare,
  Square,
  Layers,
  Tag,
  Trash2,
  Plus,
  Search,
  SlidersHorizontal,
  ListChecks,
  X,
  Crosshair,
  CircleDot,
  Hash,
  RotateCcw,
  Palette,
  Combine,
  Split,
  ChevronRight,
  Zap,
} from "lucide-react";
import { ArticlePickerModal, type ArticlePickerSelection } from "./ArticlePickerModal";
import type {
  BoqItem,
  CadLayerMapping,
  CadMeasureMode,
  CadUnit,
  LibraryArticle,
  MeasurementRow,
  PublicWorkProject,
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
  buildMergedSegmentSummary,
  createSampleDxfContent,
  decodeDxfBuffer,
  distance2D,
  extractLayerSegments,
  extractPolylineNodes,
  parseDxfText,
  pointInPolygon,
  polygonSignedArea,
  polylineLength,
  transformPoint,
  type CadMergedGroup,
  type CadNodePoint,
  type CadSegment,
  type CadUserShape,
  type DxfEntity,
  type NodeNamingMode,
  type NodeOrderMode,
  type ParsedDxf,
  type Pt2D,
} from "../utils/dxfParser";
import {
  deleteCadWorkspaceFromDb,
  loadCadWorkspaceFromDb,
  saveCadWorkspaceToDb,
  type SavedCadWorkspace,
} from "../utils/projectFolderStorage";

const STORAGE_CAD_MAPPINGS_KEY = "ergon_cad_layer_mappings_v1";

type ToolMode = "select" | "merge" | "polyline" | "polygon" | "point" | "calibrate";
type SideTab = "layers" | "segments" | "settings";

interface SavedLayerPref {
  articleCode?: string;
  mode?: CadMeasureMode;
  widthOrFactor?: number;
  heightOrDepth?: number;
  segmentPrefix?: string;
}

interface SegmentOverride {
  label?: string;
  enabled?: boolean;
  sign?: 1 | -1;
  boqItemId?: string;
  articleCode?: string; // undefined = inherit from layer, "__NONE__" = unassigned
  mode?: CadMeasureMode;
  widthOrFactor?: number;
  heightOrDepth?: number;
}

const NODE_PREFIX_PRESETS = ["N", "K", "M", "P", "Φ", "Τ", "S", "Κ"];

function parseLabelPrefixAndNumber(label: string): { prefix: string; num: number } | null {
  const m = label.trim().match(/^([^\d]*?)(\d+)$/);
  if (!m) return null;
  return { prefix: m[1] || "N", num: parseInt(m[2], 10) };
}

function getRelativeLuminance(colorStr: string): number | null {
  const s = colorStr.trim();
  if (s.startsWith("#") && (s.length === 7 || s.length === 4)) {
    const hex =
      s.length === 4
        ? `${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`
        : s.slice(1);
    const r = parseInt(hex.slice(0, 2), 16) / 255;
    const g = parseInt(hex.slice(2, 4), 16) / 255;
    const b = parseInt(hex.slice(4, 6), 16) / 255;
    if (!Number.isFinite(r + g + b)) return null;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  return null;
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

function distToSegment(p: Pt2D, a: Pt2D, b: Pt2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) return distance2D(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function distanceToSinglePath(pt: Pt2D, points: Pt2D[], isClosed: boolean): number {
  if (points.length === 0) return Infinity;
  if (points.length === 1) return distance2D(pt, points[0]);
  if (isClosed && pointInPolygon(pt, points)) return 0;
  let best = Infinity;
  const limit = isClosed ? points.length : points.length - 1;
  for (let i = 0; i < limit; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const d = distToSegment(pt, a, b);
    if (d < best) best = d;
  }
  return best;
}

function distanceToEntityPoints(pt: Pt2D, seg: CadSegment): number {
  if (seg.mergedPaths && seg.mergedPaths.length > 0) {
    let best = Infinity;
    for (const path of seg.mergedPaths) {
      const d = distanceToSinglePath(pt, path, seg.kind === "area");
      if (d < best) best = d;
    }
    return best;
  }
  return distanceToSinglePath(pt, seg.points, seg.isClosed);
}

interface CadTakeoffPanelProps {
  project: PublicWorkProject;
  libraryArticles: LibraryArticle[];
  onUpdateProject: (updated: PublicWorkProject) => void;
  onNavigateToTakeoffs: () => void;
  onCadWorkspaceSaved?: (cadState: SavedCadWorkspace) => void;
}

export const CadTakeoffPanel: React.FC<CadTakeoffPanelProps> = ({
  project,
  libraryArticles,
  onUpdateProject,
  onNavigateToTakeoffs,
  onCadWorkspaceSaved,
}) => {
  const dxfInputRef = useRef<HTMLInputElement | null>(null);
  const imgInputRef = useRef<HTMLInputElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [dxf, setDxf] = useState<ParsedDxf | null>(null);
  const [dxfRawContent, setDxfRawContent] = useState<string | null>(null);
  const [dxfFileName, setDxfFileName] = useState<string>("");
  const hydratedProjectIdRef = useRef<string | null>(null);
  const [unit, setUnit] = useState<CadUnit>("m");
  const [nodeSearchRadiusM, setNodeSearchRadiusM] = useState<number>(5);
  const [splitPolylineAtNodes, setSplitPolylineAtNodes] = useState<boolean>(true);
  const [labelLayerFilter, setLabelLayerFilter] = useState<string>("ALL");
  const [targetPhase, setTargetPhase] = useState<"prometrisi" | "epimetrisi">("prometrisi");
  const [replaceExistingCadRows, setReplaceExistingCadRows] = useState<boolean>(true);
  const [groupBlocksByType, setGroupBlocksByType] = useState<boolean>(true);

  const [mappings, setMappings] = useState<Record<string, CadLayerMapping>>({});
  const [hiddenLayers, setHiddenLayers] = useState<Record<string, boolean>>({});
  const [selectedLayer, setSelectedLayer] = useState<string | null>(null);
  const [hoveredLayer, setHoveredLayer] = useState<string | null>(null);
  const [selectedSegmentId, setSelectedSegmentId] = useState<string | null>(null);
  const [selectedSegmentIds, setSelectedSegmentIds] = useState<string[]>([]);
  const [hoveredSegmentId, setHoveredSegmentId] = useState<string | null>(null);
  const [mergedGroups, setMergedGroups] = useState<CadMergedGroup[]>([]);
  const [articlePickerTarget, setArticlePickerTarget] = useState<
    | { kind: "layer"; layerName: string }
    | { kind: "segment"; segId: string }
    | { kind: "bulk-segments"; segIds: string[] }
    | null
  >(null);

  const [sideTab, setSideTab] = useState<SideTab>("layers");
  const [layerSearch, setLayerSearch] = useState<string>("");
  const [layerFilterMode, setLayerFilterMode] = useState<"all" | "enabled" | "mapped">("all");
  const [segmentSearch, setSegmentSearch] = useState<string>("");
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  const [segmentOverrides, setSegmentOverrides] = useState<Record<string, SegmentOverride>>({});

  // Auto Vertex Nodes (for every Polyline / 3D Polyline vertex)
  const [nodeNamingMode, setNodeNamingMode] = useState<NodeNamingMode>("auto-vertices");
  const [nodePrefix, setNodePrefix] = useState<string>("N");
  const [nodeStartNumber, setNodeStartNumber] = useState<number>(1);
  const [nodeOrderMode, setNodeOrderMode] = useState<NodeOrderMode>("file");
  const [nodeIncludeClosed, setNodeIncludeClosed] = useState<boolean>(false);
  const [nodeScopeLayer, setNodeScopeLayer] = useState<string>("ALL");
  const [nodeLayerPrefixes, setNodeLayerPrefixes] = useState<Record<string, string>>({});
  const [nodeCustomLabels, setNodeCustomLabels] = useState<Record<string, string>>({});
  const [deletedNodeKeys, setDeletedNodeKeys] = useState<string[]>([]);
  const [showNodeMarkers, setShowNodeMarkers] = useState<boolean>(true);
  const [splitAllVertices, setSplitAllVertices] = useState<boolean>(true);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [nodeModalOpen, setNodeModalOpen] = useState<boolean>(false);
  const [nodeSearch, setNodeSearch] = useState<string>("");

  // Canvas options
  const [darkBlueprint, setDarkBlueprint] = useState<boolean>(true);
  const [useTrueColors, setUseTrueColors] = useState<boolean>(true);
  const [showLabels, setShowLabels] = useState<boolean>(true);
  const [showSegmentBadges, setShowSegmentBadges] = useState<boolean>(true);
  const [snapEnabled, setSnapEnabled] = useState<boolean>(true);
  const [lightMode, setLightMode] = useState<boolean>(false);
  const [tool, setTool] = useState<ToolMode>("select");
  const [activeDrawLayer, setActiveDrawLayer] = useState<string>("ΣΧΕΔΙΑΣΗ_1");
  const [userShapes, setUserShapes] = useState<CadUserShape[]>([]);
  const [draftPoints, setDraftPoints] = useState<Pt2D[]>([]);
  const cursorWorldRef = useRef<Pt2D | null>(null);
  const cursorCoordsElRef = useRef<HTMLSpanElement | null>(null);
  const lastCanvasSizeRef = useRef<{ w: number; h: number; dpr: number }>({ w: 0, h: 0, dpr: 1 });
  const rafPanRef = useRef<number | null>(null);
  const pendingCamRef = useRef<{ x: number; y: number; zoom: number } | null>(null);
  const rafHoverRef = useRef<number | null>(null);
  const [draftCursorPt, setDraftCursorPt] = useState<Pt2D | null>(null);
  const [snappedPoint, setSnappedPoint] = useState<Pt2D | null>(null);

  // Optional background image
  const [bgImage, setBgImage] = useState<HTMLImageElement | null>(null);
  const [bgImageName, setBgImageName] = useState<string>("");
  const [bgMetersPerPixel, setBgMetersPerPixel] = useState<number>(0.05);
  const [calibPoints, setCalibPoints] = useState<Pt2D[]>([]);
  const [calibModalOpen, setCalibModalOpen] = useState<boolean>(false);
  const [calibRealDistance, setCalibRealDistance] = useState<string>("10");

  // Camera
  const [camera, setCamera] = useState({ x: 50, y: 5, zoom: 8 });
  const cameraRef = useRef(camera);
  cameraRef.current = camera;

  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    camX: number;
    camY: number;
  }>({
    active: false,
    moved: false,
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

  const allLayerNames = useMemo(() => {
    const names = new Set<string>();
    for (const l of dxf?.layers || []) names.add(l.name);
    for (const c of customLayerNames) names.add(c);
    for (const us of userShapes) names.add(us.layer);
    return Array.from(names);
  }, [dxf, customLayerNames, userShapes]);

  const fitCameraToContent = useCallback(
    (targetDxf: ParsedDxf | null, targetBg: HTMLImageElement | null, targetScaleMpp = bgMetersPerPixel) => {
      const container = containerRef.current;
      const w = container?.clientWidth || 800;
      const h = container?.clientHeight || 520;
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
      const zoom = Math.min((w * 0.88) / spanX, (h * 0.84) / spanY);
      setCamera({
        x: (minX + maxX) / 2,
        y: (minY + maxY) / 2,
        zoom: Number.isFinite(zoom) && zoom > 0 ? zoom : 8,
      });
    },
    [bgMetersPerPixel]
  );

  const initializeMappingsForDxf = useCallback(
    (parsed: ParsedDxf) => {
      const savedPrefs = loadSavedLayerPrefs();
      const next: Record<string, CadLayerMapping> = {};

      for (const layer of parsed.layers) {
        const pref = savedPrefs[layer.name.toUpperCase()];
        const normLayer = normalizeCodeMatch(layer.name);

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

        let matchedLibCode: string | undefined = pref?.articleCode;
        if (!matchedBoq && !matchedLibCode) {
          const libHit = libraryArticles.find((a) => {
            const nc = normalizeCodeMatch(a.code);
            return nc.length >= 3 && normLayer.includes(nc);
          });
          if (libHit) matchedLibCode = libHit.code;
        }

        const mode = matchedBoq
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
      setMergedGroups([]);
      setSelectedLayer(null);
      setSelectedSegmentId(null);
      setSelectedSegmentIds([]);
      setSideTab("layers");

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
            "Δεν βρέθηκαν σχεδιαστικά στοιχεία στο .DXF. Βεβαιωθείτε ότι είναι σε μορφή ASCII DXF (Model Space)."
          );
          return;
        }
        setDxf(parsed);
        setDxfRawContent(content);
        setDxfFileName(fileName);
        setUnit(parsed.detectedUnit);
        setLabelLayerFilter("ALL");
        setNodeCustomLabels({});
        setNodeLayerPrefixes({});
        setDeletedNodeKeys([]);
        setNodeScopeLayer("ALL");
        setSelectedNodeId(null);
        initializeMappingsForDxf(parsed);
        const polyCount = parsed.entities.filter(
          (e) => e.kind === "LWPOLYLINE" || e.kind === "POLYLINE"
        ).length;
        const poly3DCount = parsed.entities.filter(
          (e) => (e.kind === "LWPOLYLINE" || e.kind === "POLYLINE") && e.is3D
        ).length;
        const isHeavy = parsed.entities.length > 1500 || polyCount > 300;
        if (isHeavy) {
          setLightMode(true);
          setSplitAllVertices(false);
        } else {
          setLightMode(false);
        }
        setStatusMessage(
          `Φορτώθηκε & αποθηκεύτηκε: ${parsed.layers.length} layers, ${parsed.entities.length} στοιχεία` +
            (polyCount > 0
              ? `, ${polyCount} polylines${poly3DCount > 0 ? ` (${poly3DCount} 3D)` : ""}`
              : "") +
            ` (${parsed.detectedUnit})` +
            (isHeavy
              ? " · Ενεργοποιήθηκε αυτόματα Ελαφριά Λειτουργία CAD για ομαλή κίνηση."
              : ".")
        );
        window.setTimeout(() => fitCameraToContent(parsed, bgImage), 50);
        if (polyCount > 0 && !isHeavy) {
          window.setTimeout(() => setNodeModalOpen(true), 120);
        }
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
        setStatusMessage("Φορτώθηκε το υπόβαθρο. Πατήστε «Κλίμακα» για 2 γνωστά σημεία.");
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
    setSelectedLayer(clean);
    setNewCustomLayerName("");
  };

  // All DXF snap vertices (endpoints & block insertions) for crisp drawing over DXF
  const snapPoints = useMemo(() => {
    const pts: Pt2D[] = [];
    if (dxf) {
      for (const e of dxf.entities) {
        if (hiddenLayers[e.layer]) continue;
        if (e.kind === "LINE") {
          pts.push(e.start, e.end);
        } else if (e.kind === "LWPOLYLINE" || e.kind === "POLYLINE" || e.kind === "ARC" || e.kind === "SPLINE") {
          for (const p of e.points) pts.push(p);
        } else if (e.kind === "INSERT" || e.kind === "POINT") {
          pts.push(e.position);
        } else if (e.kind === "CIRCLE") {
          pts.push(e.center);
        }
        if (pts.length > 6000) break;
      }
    }
    for (const us of userShapes) {
      for (const p of us.points) pts.push(p);
    }
    return pts;
  }, [dxf, hiddenLayers, userShapes]);

  // Hydrate saved DXF & CAD workspace automatically whenever entering Σχεδιαστήριο or switching project!
  useEffect(() => {
    let cancelled = false;
    hydratedProjectIdRef.current = null;
    void (async () => {
      const saved = await loadCadWorkspaceFromDb(project.id);
      if (cancelled) return;
      if (saved) {
        setUnit(saved.unit || "m");
        setCustomLayerNames(saved.customLayerNames || []);
        setMappings(saved.mappings || {});
        setHiddenLayers(saved.hiddenLayers || {});
        setSegmentOverrides(saved.segmentOverrides || {});
        setMergedGroups(saved.mergedGroups || []);
        setNodeNamingMode(saved.nodeNamingMode || "auto-vertices");
        setNodePrefix(saved.nodePrefix || "N");
        setNodeStartNumber(saved.nodeStartNumber ?? 1);
        setNodeOrderMode(saved.nodeOrderMode || "file");
        setNodeIncludeClosed(Boolean(saved.nodeIncludeClosed));
        setNodeScopeLayer(saved.nodeScopeLayer || "ALL");
        setNodeLayerPrefixes(saved.nodeLayerPrefixes || {});
        setNodeCustomLabels(saved.nodeCustomLabels || {});
        setDeletedNodeKeys(saved.deletedNodeKeys || []);
        setShowNodeMarkers(saved.showNodeMarkers ?? true);
        setSplitAllVertices(saved.splitAllVertices ?? true);
        setSplitPolylineAtNodes(saved.splitPolylineAtNodes ?? true);
        setUserShapes(saved.userShapes || []);
        if (saved.camera && Number.isFinite(saved.camera.zoom) && saved.camera.zoom > 0) {
          setCamera(saved.camera);
        }
        if (saved.dxfRawContent) {
          try {
            const parsed = parseDxfText(saved.dxfRawContent, saved.dxfFileName || "sxedio.dxf");
            setDxf(parsed);
            setDxfRawContent(saved.dxfRawContent);
            setDxfFileName(saved.dxfFileName || "sxedio.dxf");
            const polyCount = parsed.entities.filter(
              (e) => e.kind === "LWPOLYLINE" || e.kind === "POLYLINE"
            ).length;
            const isHeavy = parsed.entities.length > 1500 || polyCount > 300;
            if (isHeavy) {
              setLightMode(true);
            }
            setStatusMessage(
              `Επαναφέρθηκε αυτόματα το σχέδιο «${saved.dxfFileName || "sxedio.dxf"}» (${parsed.layers.length} layers, ${parsed.entities.length} στοιχεία${isHeavy ? " · Ελαφριά λειτουργία" : ""}).`
            );
          } catch {
            setDxf(null);
            setDxfRawContent(null);
            setDxfFileName("");
          }
        } else {
          setDxf(null);
          setDxfRawContent(null);
          setDxfFileName("");
        }
      } else {
        setDxf(null);
        setDxfRawContent(null);
        setDxfFileName("");
        setMappings({});
        setHiddenLayers({});
        setSegmentOverrides({});
        setMergedGroups([]);
        setNodeCustomLabels({});
        setNodeLayerPrefixes({});
        setDeletedNodeKeys([]);
        setUserShapes([]);
        setCustomLayerNames([]);
      }
      setSelectedSegmentId(null);
      setSelectedSegmentIds([]);
      setSelectedNodeId(null);
      hydratedProjectIdRef.current = project.id;
    })();
    return () => {
      cancelled = true;
    };
  }, [project.id]);

  // Debounced auto-save DXF & CAD state to IndexedDB + notify parent (so project folder stays synced too!)
  useEffect(() => {
    if (hydratedProjectIdRef.current !== project.id) return;
    if (!dxfRawContent && userShapes.length === 0 && Object.keys(mappings).length === 0) return;
    const timer = window.setTimeout(() => {
      const payload: SavedCadWorkspace = {
        projectId: project.id,
        updatedAt: Date.now(),
        dxfRawContent,
        dxfFileName,
        unit,
        customLayerNames,
        mappings,
        hiddenLayers,
        segmentOverrides,
        mergedGroups,
        nodeNamingMode,
        nodePrefix,
        nodeStartNumber,
        nodeOrderMode,
        nodeIncludeClosed,
        nodeScopeLayer,
        nodeLayerPrefixes,
        nodeCustomLabels,
        deletedNodeKeys,
        showNodeMarkers,
        splitAllVertices,
        splitPolylineAtNodes,
        userShapes,
        camera,
      };
      void saveCadWorkspaceToDb(payload);
      onCadWorkspaceSaved?.(payload);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    camera,
    customLayerNames,
    deletedNodeKeys,
    dxfFileName,
    dxfRawContent,
    hiddenLayers,
    mappings,
    mergedGroups,
    nodeCustomLabels,
    nodeIncludeClosed,
    nodeLayerPrefixes,
    nodeNamingMode,
    nodeOrderMode,
    nodePrefix,
    nodeScopeLayer,
    nodeStartNumber,
    onCadWorkspaceSaved,
    project.id,
    segmentOverrides,
    showNodeMarkers,
    splitAllVertices,
    splitPolylineAtNodes,
    unit,
    userShapes,
  ]);

  const handleClearDxf = () => {
    setDxf(null);
    setDxfRawContent(null);
    setDxfFileName("");
    setMappings({});
    setHiddenLayers({});
    setSegmentOverrides({});
    setMergedGroups([]);
    setNodeCustomLabels({});
    setDeletedNodeKeys([]);
    setSelectedSegmentId(null);
    setSelectedSegmentIds([]);
    setSelectedNodeId(null);
    void deleteCadWorkspaceFromDb(project.id);
    setStatusMessage("Αφαιρέθηκε το DXF από αυτό το έργο.");
  };

  // Auto-generated nodes placed on every vertex of Polyline / 3D Polyline
  const autoNodes = useMemo(() => {
    const scale = UNIT_SCALE_TO_METERS[unit];
    const tolRaw = Math.max(0.02, 0.15 / scale);
    return extractPolylineNodes(dxf, userShapes, {
      prefix: nodePrefix,
      startNumber: nodeStartNumber,
      orderMode: nodeOrderMode,
      includeClosedPolylines: nodeIncludeClosed,
      scopeLayer: nodeScopeLayer,
      layerPrefixes: nodeLayerPrefixes,
      customLabels: nodeCustomLabels,
      deletedNodeKeys,
      toleranceRaw: tolRaw,
    });
  }, [
    deletedNodeKeys,
    dxf,
    nodeCustomLabels,
    nodeIncludeClosed,
    nodeLayerPrefixes,
    nodeOrderMode,
    nodePrefix,
    nodeScopeLayer,
    nodeStartNumber,
    unit,
    userShapes,
  ]);

  const selectedNodeObj = useMemo(
    () => (selectedNodeId ? autoNodes.find((n) => n.id === selectedNodeId) || null : null),
    [autoNodes, selectedNodeId]
  );

  const baseSegmentsByLayer = useMemo(() => {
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
        autoNodes,
        nodeNamingMode,
        splitAllVertices,
      });
    }
    return out;
  }, [
    allLayerNames,
    autoNodes,
    dxf,
    labelLayerFilter,
    mappings,
    nodeNamingMode,
    nodeSearchRadiusM,
    splitAllVertices,
    splitPolylineAtNodes,
    unit,
    userShapes,
  ]);

  const baseAllSegmentsFlat = useMemo(() => {
    const list: CadSegment[] = [];
    for (const ln of allLayerNames) {
      for (const seg of baseSegmentsByLayer[ln] || []) {
        list.push(seg);
      }
    }
    return list;
  }, [allLayerNames, baseSegmentsByLayer]);

  // Apply user-merged segment groups (labels keep ONLY Start + true junctions + End!)
  const segmentsByLayer = useMemo(() => {
    if (mergedGroups.length === 0) return baseSegmentsByLayer;
    const baseById = new Map<string, CadSegment>();
    for (const seg of baseAllSegmentsFlat) {
      baseById.set(seg.id, seg);
    }

    const hiddenMemberIds = new Set<string>();
    const mergedToAddByLayer = new Map<string, CadSegment[]>();

    for (const grp of mergedGroups) {
      const members: CadSegment[] = [];
      for (const sid of grp.segmentIds) {
        const hit = baseById.get(sid);
        if (hit) members.push(hit);
      }
      if (members.length < 2) continue;
      for (const m of members) hiddenMemberIds.add(m.id);

      const summary = buildMergedSegmentSummary(members, baseAllSegmentsFlat);
      const first = members[0];
      const mergedSeg: CadSegment = {
        id: grp.id,
        entityId: grp.id,
        layer: first.layer,
        kind: summary.kind,
        label: grp.customLabel ?? summary.label,
        autoLabel: summary.label,
        startNode: summary.startNode,
        endNode: summary.endNode,
        startNodeId: summary.startNodeId,
        endNodeId: summary.endNodeId,
        entityColor: first.entityColor,
        is3D: summary.is3D,
        rawLengthM: summary.totalLengthM,
        rawAreaM2: summary.totalAreaM2,
        count: summary.totalCount,
        points: first.points,
        mergedPaths: summary.mergedPaths,
        mergedFromIds: members.map((m) => m.id),
        isClosed: summary.isClosed,
        anchor: summary.anchor,
      };
      const arr = mergedToAddByLayer.get(first.layer) || [];
      arr.push(mergedSeg);
      mergedToAddByLayer.set(first.layer, arr);
    }

    const out: Record<string, CadSegment[]> = {};
    for (const ln of allLayerNames) {
      const filtered = (baseSegmentsByLayer[ln] || []).filter((s) => !hiddenMemberIds.has(s.id));
      const extras = mergedToAddByLayer.get(ln) || [];
      out[ln] = extras.length > 0 ? [...extras, ...filtered] : filtered;
    }
    return out;
  }, [allLayerNames, baseAllSegmentsFlat, baseSegmentsByLayer, mergedGroups]);

  const allSegmentsFlat = useMemo(() => {
    const list: CadSegment[] = [];
    const targetLayers = selectedLayer ? [selectedLayer] : allLayerNames;
    for (const ln of targetLayers) {
      for (const seg of segmentsByLayer[ln] || []) {
        list.push(seg);
      }
    }
    return list;
  }, [allLayerNames, segmentsByLayer, selectedLayer]);

  const segmentByIdMap = useMemo(() => {
    const map = new Map<string, CadSegment>();
    for (const ln of allLayerNames) {
      for (const seg of segmentsByLayer[ln] || []) {
        map.set(seg.id, seg);
      }
    }
    return map;
  }, [allLayerNames, segmentsByLayer]);

  const selectedSegmentObj = useMemo(
    () => (selectedSegmentId ? segmentByIdMap.get(selectedSegmentId) || null : null),
    [segmentByIdMap, selectedSegmentId]
  );

  const selectedSegmentsList = useMemo(() => {
    const list: CadSegment[] = [];
    for (const id of selectedSegmentIds) {
      const hit = segmentByIdMap.get(id);
      if (hit) list.push(hit);
    }
    return list;
  }, [segmentByIdMap, selectedSegmentIds]);

  const getArticleDisplayInfo = useCallback(
    (boqItemId?: string, articleCode?: string): { code: string; description: string; unit: string; source: "boq" | "lib" } | null => {
      if (articleCode === "__NONE__") return null;
      if (boqItemId) {
        const b = project.boqItems.find((x) => x.id === boqItemId);
        if (b) return { code: b.code, description: b.description, unit: b.unit, source: "boq" };
      }
      if (articleCode) {
        const b = project.boqItems.find(
          (x) => normalizeCodeMatch(x.code) === normalizeCodeMatch(articleCode)
        );
        if (b) return { code: b.code, description: b.description, unit: b.unit, source: "boq" };
        const l = libraryArticles.find(
          (x) => normalizeCodeMatch(x.code) === normalizeCodeMatch(articleCode)
        );
        if (l) return { code: l.code, description: l.description, unit: l.unit, source: "lib" };
        return { code: articleCode, description: "", unit: "", source: "lib" };
      }
      return null;
    },
    [libraryArticles, project.boqItems]
  );

  const resolveEffectiveSegmentTarget = useCallback(
    (seg: CadSegment, layerMapping: CadLayerMapping | undefined, ov: SegmentOverride | undefined) => {
      const isExplicitlyNone = ov?.articleCode === "__NONE__";
      const hasCustomArticle = !isExplicitlyNone && Boolean(ov?.boqItemId || ov?.articleCode);
      const boqItemId = isExplicitlyNone
        ? undefined
        : hasCustomArticle
          ? ov?.boqItemId
          : layerMapping?.boqItemId;
      const articleCode = isExplicitlyNone
        ? undefined
        : hasCustomArticle
          ? ov?.articleCode
          : layerMapping?.articleCode;
      const mode: CadMeasureMode = ov?.mode || layerMapping?.mode || (seg.kind === "area" ? "area" : seg.kind === "block" || seg.kind === "point" ? "count" : "length");
      const rawFactor = ov?.widthOrFactor ?? layerMapping?.widthOrFactor ?? 1;
      const rawDepth = ov?.heightOrDepth ?? layerMapping?.heightOrDepth ?? 1;
      const factor = Number.isFinite(rawFactor) && rawFactor > 0 ? rawFactor : 1;
      const depth = Number.isFinite(rawDepth) && rawDepth > 0 ? rawDepth : 1;
      return {
        boqItemId,
        articleCode,
        mode,
        factor,
        depth,
        hasCustomArticle,
        isExplicitlyNone,
      };
    },
    []
  );

  const computeSegmentQty = useCallback(
    (seg: CadSegment, mapping: CadLayerMapping | undefined): number => {
      const ov = segmentOverrides[seg.id];
      const sign = ov?.sign ?? 1;
      const t = resolveEffectiveSegmentTarget(seg, mapping, ov);
      if (t.mode === "count") return sign * seg.count;
      if (t.mode === "length") return sign * Number((seg.rawLengthM * t.factor).toFixed(3));
      if (t.mode === "area") {
        const base = seg.kind === "area" || seg.rawAreaM2 > 0 ? seg.rawAreaM2 : seg.rawLengthM;
        return sign * Number((base * t.factor).toFixed(3));
      }
      const base = seg.kind === "area" || seg.rawAreaM2 > 0 ? seg.rawAreaM2 : seg.rawLengthM;
      return sign * Number((base * t.factor * t.depth).toFixed(3));
    },
    [resolveEffectiveSegmentTarget, segmentOverrides]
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

  const worldToScreen = useCallback(
    (pt: Pt2D, width: number, height: number): Pt2D => ({
      x: (pt.x - camera.x) * camera.zoom + width / 2,
      y: -(pt.y - camera.y) * camera.zoom + height / 2,
    }),
    [camera]
  );

  const screenToWorld = useCallback(
    (sx: number, sy: number, width: number, height: number, cam = camera): Pt2D => ({
      x: (sx - width / 2) / cam.zoom + cam.x,
      y: -(sy - height / 2) / cam.zoom + cam.y,
    }),
    [camera]
  );

  const focusCameraOnSegment = useCallback((seg: CadSegment) => {
    if (seg.points.length === 0) return;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of seg.points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    const container = containerRef.current;
    const w = container?.clientWidth || 800;
    const h = container?.clientHeight || 520;
    const spanX = Math.max(4, (maxX - minX) * 2.4);
    const spanY = Math.max(4, (maxY - minY) * 2.4);
    const zoom = Math.min((w * 0.72) / spanX, (h * 0.72) / spanY);
    setCamera({
      x: (minX + maxX) / 2,
      y: (minY + maxY) / 2,
      zoom: Math.max(0.2, Math.min(400, zoom)),
    });
  }, []);

  const commitDraftShape = useCallback(
    (closeAsPolygon: boolean) => {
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
    },
    [activeDrawLayer, draftPoints, userShapes]
  );

  // Native non-passive wheel listener so zooming NEVER scrolls the page! (rAF coalesced)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const cam = pendingCamRef.current || cameraRef.current;
      const beforeX = (sx - rect.width / 2) / cam.zoom + cam.x;
      const beforeY = -(sy - rect.height / 2) / cam.zoom + cam.y;
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      const nextZoom = Math.max(0.02, Math.min(2000, cam.zoom * factor));
      pendingCamRef.current = {
        zoom: nextZoom,
        x: beforeX - (sx - rect.width / 2) / nextZoom,
        y: beforeY + (sy - rect.height / 2) / nextZoom,
      };
      if (rafPanRef.current === null) {
        rafPanRef.current = window.requestAnimationFrame(() => {
          rafPanRef.current = null;
          if (pendingCamRef.current) {
            setCamera(pendingCamRef.current);
            pendingCamRef.current = null;
          }
        });
      }
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      canvas.removeEventListener("wheel", onWheel);
      if (rafPanRef.current !== null) {
        window.cancelAnimationFrame(rafPanRef.current);
        rafPanRef.current = null;
      }
      if (rafHoverRef.current !== null) {
        window.cancelAnimationFrame(rafHoverRef.current);
        rafHoverRef.current = null;
      }
    };
  }, []);

  // Keyboard shortcuts for fast CAD work (Enter = finish, Esc = cancel/exit fullscreen, Backspace = undo point)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT");
      if (isTyping) return;

      if (e.key === "Escape") {
        if (draftPoints.length > 0) {
          setDraftPoints([]);
        } else if (calibPoints.length > 0) {
          setCalibPoints([]);
        } else if (tool !== "select") {
          setTool("select");
        } else if (selectedSegmentId || selectedSegmentIds.length > 0) {
          setSelectedSegmentId(null);
          setSelectedSegmentIds([]);
        } else if (isFullscreen) {
          setIsFullscreen(false);
        }
      } else if (e.key === "Enter" && (tool === "polyline" || tool === "polygon") && draftPoints.length > 0) {
        e.preventDefault();
        commitDraftShape(tool === "polygon");
      } else if (e.key === "Backspace" && draftPoints.length > 0) {
        e.preventDefault();
        setDraftPoints((prev) => prev.slice(0, -1));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [calibPoints.length, commitDraftShape, draftPoints.length, isFullscreen, selectedSegmentId, selectedSegmentIds.length, tool]);

  // Refit canvas when toggling fullscreen
  useEffect(() => {
    const id = window.setTimeout(() => {
      if (dxf || bgImage) fitCameraToContent(dxf, bgImage);
    }, 80);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFullscreen]);

  // Resize observer
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      setCamera((prev) => ({ ...prev }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Main Canvas Renderer (Optimized: persistent buffer, viewport culling, color-batched LINE draws, AutoCAD UCS)
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = container.clientWidth || 800;
    const height = container.clientHeight || 520;
    // Resize backing buffer ONLY when dimensions or DPR actually change (huge perf win!)
    if (
      lastCanvasSizeRef.current.w !== width ||
      lastCanvasSizeRef.current.h !== height ||
      lastCanvasSizeRef.current.dpr !== dpr
    ) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      lastCanvasSizeRef.current = { w: width, h: height, dpr };
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Classic AutoCAD Model Space background
    ctx.fillStyle = darkBlueprint ? "#0d1117" : "#f8fafc";
    ctx.fillRect(0, 0, width, height);

    // Compute visible world bounds once for culling
    const topLeftW = screenToWorld(0, 0, width, height);
    const botRightW = screenToWorld(width, height, width, height);
    const viewMinX = Math.min(topLeftW.x, botRightW.x);
    const viewMaxX = Math.max(topLeftW.x, botRightW.x);
    const viewMinY = Math.min(topLeftW.y, botRightW.y);
    const viewMaxY = Math.max(topLeftW.y, botRightW.y);
    const padWorld = 18 / Math.max(camera.zoom, 1e-6);

    const isPtVisible = (p: Pt2D) =>
      p.x >= viewMinX - padWorld &&
      p.x <= viewMaxX + padWorld &&
      p.y >= viewMinY - padWorld &&
      p.y <= viewMaxY + padWorld;

    const isSegBboxVisible = (pts: Pt2D[]) => {
      if (pts.length === 0) return false;
      let minX = pts[0].x;
      let maxX = pts[0].x;
      let minY = pts[0].y;
      let maxY = pts[0].y;
      for (let i = 1; i < pts.length; i++) {
        const p = pts[i];
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      return !(
        maxX < viewMinX - padWorld ||
        minX > viewMaxX + padWorld ||
        maxY < viewMinY - padWorld ||
        minY > viewMaxY + padWorld
      );
    };

    // Fast inline world->screen helpers (avoid object allocations inside tight loops)
    const halfW = width * 0.5;
    const halfH = height * 0.5;
    const zoom = camera.zoom;
    const camX = camera.x;
    const camY = camera.y;
    const wx = (x: number) => (x - camX) * zoom + halfW;
    const wy = (y: number) => -(y - camY) * zoom + halfH;

    // AutoCAD minor + major engineering grid
    const rawStepWorld = 72 / Math.max(zoom, 1e-6);
    const mag = Math.pow(10, Math.floor(Math.log10(rawStepWorld)));
    const gridStep = rawStepWorld / mag < 2 ? mag : rawStepWorld / mag < 5 ? 2 * mag : 5 * mag;
    const gxStart = Math.floor(viewMinX / gridStep) * gridStep;
    const gyStart = Math.floor(viewMinY / gridStep) * gridStep;

    ctx.lineWidth = 1;
    ctx.strokeStyle = darkBlueprint ? "rgba(148,163,184,0.065)" : "rgba(15,23,42,0.055)";
    ctx.beginPath();
    for (let gx = gxStart; gx <= viewMaxX; gx += gridStep) {
      const idx = Math.round(gx / gridStep);
      if (idx % 5 === 0) continue;
      const sx = wx(gx);
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, height);
    }
    for (let gy = gyStart; gy <= viewMaxY; gy += gridStep) {
      const idx = Math.round(gy / gridStep);
      if (idx % 5 === 0) continue;
      const sy = wy(gy);
      ctx.moveTo(0, sy);
      ctx.lineTo(width, sy);
    }
    ctx.stroke();

    ctx.strokeStyle = darkBlueprint ? "rgba(148,163,184,0.14)" : "rgba(15,23,42,0.11)";
    ctx.beginPath();
    for (let gx = gxStart; gx <= viewMaxX; gx += gridStep) {
      const idx = Math.round(gx / gridStep);
      if (idx % 5 !== 0) continue;
      const sx = wx(gx);
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, height);
    }
    for (let gy = gyStart; gy <= viewMaxY; gy += gridStep) {
      const idx = Math.round(gy / gridStep);
      if (idx % 5 !== 0) continue;
      const sy = wy(gy);
      ctx.moveTo(0, sy);
      ctx.lineTo(width, sy);
    }
    ctx.stroke();

    // Subtle origin crosslines (X=0, Y=0)
    if (viewMinX <= 0 && viewMaxX >= 0) {
      ctx.strokeStyle = darkBlueprint ? "rgba(34,197,94,0.28)" : "rgba(22,163,74,0.25)";
      ctx.beginPath();
      const ox = wx(0);
      ctx.moveTo(ox, 0);
      ctx.lineTo(ox, height);
      ctx.stroke();
    }
    if (viewMinY <= 0 && viewMaxY >= 0) {
      ctx.strokeStyle = darkBlueprint ? "rgba(239,68,68,0.28)" : "rgba(220,38,38,0.25)";
      ctx.beginPath();
      const oy = wy(0);
      ctx.moveTo(0, oy);
      ctx.lineTo(width, oy);
      ctx.stroke();
    }

    // Background image
    if (bgImage) {
      const imgW = bgImage.width * bgMetersPerPixel;
      const imgH = bgImage.height * bgMetersPerPixel;
      const px0 = wx(0);
      const py0 = wy(imgH);
      const px1 = wx(imgW);
      const py1 = wy(0);
      ctx.save();
      ctx.globalAlpha = darkBlueprint ? 0.72 : 0.94;
      ctx.drawImage(bgImage, px0, py0, px1 - px0, py1 - py0);
      ctx.restore();
    }

    const adaptContrast = (base: string): string => {
      const lum = getRelativeLuminance(base);
      if (lum !== null) {
        if (!darkBlueprint && lum > 0.86) return "#0f172a";
        if (darkBlueprint && lum < 0.14) return "#e2e8f0";
      }
      if (!darkBlueprint && (base === "#e2e8f0" || base === "#f8fafc" || base === "#f1f5f9")) {
        return "#0f172a";
      }
      return base;
    };

    const resolveStroke = (
      layerName: string,
      entColor?: string,
      colorByBlock?: boolean,
      parentInsertColor?: string
    ): string => {
      if (!useTrueColors) {
        return darkBlueprint ? "#94a3b8" : "#334155";
      }
      let base: string | undefined;
      if (colorByBlock && parentInsertColor) {
        base = parentInsertColor;
      } else if (entColor) {
        base = entColor;
      } else if (parentInsertColor && layerName === "0") {
        base = parentInsertColor;
      } else {
        base = dxf?.layerMap[layerName]?.color || parentInsertColor || "#38bdf8";
      }
      return adaptContrast(base);
    };

    const focusLayer = hoveredLayer || selectedLayer;
    const focusSeg = hoveredSegmentId || selectedSegmentId;

    // Color-batched simple LINE buckets (10x–30x faster on large DXFs!)
    const lineBatches = new Map<string, { color: string; alpha: number; lw: number; coords: number[] }>();
    const minSubPixelSq = lightMode ? 0.9 : 0.25;
    let drawnTexts = 0;
    const maxVisibleTexts = lightMode ? 140 : 450;

    const pushBatchedLine = (
      ax: number,
      ay: number,
      bx: number,
      by: number,
      color: string,
      alpha: number,
      lw: number
    ) => {
      // Quick screen-space reject
      if (
        (ax < -20 && bx < -20) ||
        (ax > width + 20 && bx > width + 20) ||
        (ay < -20 && by < -20) ||
        (ay > height + 20 && by > height + 20)
      ) {
        return;
      }
      const dx = bx - ax;
      const dy = by - ay;
      if (dx * dx + dy * dy < minSubPixelSq) return;
      const key = `${color}|${alpha.toFixed(2)}|${lw.toFixed(2)}`;
      let bucket = lineBatches.get(key);
      if (!bucket) {
        bucket = { color, alpha, lw, coords: [] };
        lineBatches.set(key, bucket);
      }
      bucket.coords.push(ax, ay, bx, by);
    };

    const drawEntity = (
      ent: DxfEntity,
      layerColor: string,
      alpha: number,
      lineWidth: number,
      parentTransform?: (p: Pt2D) => Pt2D
    ) => {
      if (ent.kind === "LINE") {
        const aW = parentTransform ? parentTransform(ent.start) : ent.start;
        const bW = parentTransform ? parentTransform(ent.end) : ent.end;
        pushBatchedLine(wx(aW.x), wy(aW.y), wx(bW.x), wy(bW.y), layerColor, alpha, lineWidth);
        return;
      }

      if (
        ent.kind === "LWPOLYLINE" ||
        ent.kind === "POLYLINE" ||
        ent.kind === "CIRCLE" ||
        ent.kind === "ARC" ||
        ent.kind === "ELLIPSE" ||
        ent.kind === "SPLINE"
      ) {
        if (ent.points.length < 2) return;
        const pts = parentTransform ? ent.points.map(parentTransform) : ent.points;
        if (!isSegBboxVisible(pts)) return;
        // Skip tiny zoomed-out shapes in lightMode
        if (lightMode) {
          const p0 = pts[0];
          const pMid = pts[pts.length >> 1];
          const pLast = pts[pts.length - 1];
          const span =
            (Math.abs(pLast.x - p0.x) + Math.abs(pLast.y - p0.y) + Math.abs(pMid.x - p0.x) + Math.abs(pMid.y - p0.y)) *
            zoom;
          if (span < 1.2) return;
        }
        const isClosed = ent.kind === "CIRCLE" || (ent.kind !== "ARC" && ent.closed);
        if (!isClosed && !lightMode && pts.length === 2) {
          pushBatchedLine(wx(pts[0].x), wy(pts[0].y), wx(pts[1].x), wy(pts[1].y), layerColor, alpha, lineWidth);
          return;
        }
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = layerColor;
        ctx.lineWidth = lineWidth;
        ctx.beginPath();
        ctx.moveTo(wx(pts[0].x), wy(pts[0].y));
        for (let i = 1; i < pts.length; i++) {
          ctx.lineTo(wx(pts[i].x), wy(pts[i].y));
        }
        if (isClosed) {
          ctx.closePath();
          if (!lightMode) {
            ctx.fillStyle = layerColor;
            ctx.globalAlpha = alpha * 0.12;
            ctx.fill();
            ctx.globalAlpha = alpha;
          }
        }
        ctx.stroke();
        ctx.restore();
      } else if (ent.kind === "HATCH") {
        if (lightMode && ent.loops.length > 20) return;
        ctx.save();
        ctx.strokeStyle = layerColor;
        ctx.fillStyle = layerColor;
        ctx.lineWidth = lineWidth;
        for (const loop of ent.loops) {
          if (loop.length < 3) continue;
          const pts = parentTransform ? loop.map(parentTransform) : loop;
          if (!isSegBboxVisible(pts)) continue;
          ctx.beginPath();
          ctx.moveTo(wx(pts[0].x), wy(pts[0].y));
          for (let i = 1; i < pts.length; i++) {
            ctx.lineTo(wx(pts[i].x), wy(pts[i].y));
          }
          ctx.closePath();
          ctx.globalAlpha = alpha * 0.2;
          ctx.fill();
          ctx.globalAlpha = alpha;
          ctx.stroke();
        }
        ctx.restore();
      } else if (ent.kind === "INSERT") {
        const blk = dxf?.blocks[ent.blockName];
        if (blk && blk.entities.length > 0 && !parentTransform) {
          const tx = (pt: Pt2D) => transformPoint(pt, ent, blk.basePoint);
          if (lightMode && !isPtVisible(ent.position) && blk.entities.length > 6) return;
          for (const child of blk.entities) {
            if (child.kind === "TEXT") continue;
            const childCol = resolveStroke(child.layer, child.color, child.colorByBlock, layerColor);
            drawEntity(child, childCol, alpha, lineWidth, tx);
          }
        } else {
          const pW = parentTransform ? parentTransform(ent.position) : ent.position;
          if (!isPtVisible(pW)) return;
          const px = wx(pW.x);
          const py = wy(pW.y);
          const r = Math.max(3.5, Math.min(7, lineWidth * 2.8));
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.strokeStyle = layerColor;
          ctx.lineWidth = lineWidth;
          ctx.beginPath();
          ctx.arc(px, py, r, 0, Math.PI * 2);
          ctx.moveTo(px - r - 2, py);
          ctx.lineTo(px + r + 2, py);
          ctx.moveTo(px, py - r - 2);
          ctx.lineTo(px, py + r + 2);
          ctx.stroke();
          ctx.restore();
        }
      } else if (ent.kind === "POINT") {
        const pW = parentTransform ? parentTransform(ent.position) : ent.position;
        if (!isPtVisible(pW)) return;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = layerColor;
        ctx.beginPath();
        ctx.arc(wx(pW.x), wy(pW.y), 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (ent.kind === "TEXT" && showLabels && drawnTexts < maxVisibleTexts) {
        const fontSize = ent.height * zoom * 0.95;
        if (lightMode && fontSize < 6.5) return;
        const pW = parentTransform ? parentTransform(ent.position) : ent.position;
        if (!isPtVisible(pW)) return;
        drawnTexts++;
        const clampedFont = Math.max(9, Math.min(14, fontSize));
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = `600 ${clampedFont}px Inter, system-ui, sans-serif`;
        ctx.textAlign = "left";
        ctx.textBaseline = "bottom";
        ctx.fillStyle = useTrueColors && ent.color
          ? adaptContrast(ent.color)
          : darkBlueprint
            ? "#fde68a"
            : "#1e293b";
        ctx.fillText(ent.text, wx(pW.x) + 2, wy(pW.y) - 2);
        ctx.restore();
      }
    };

    if (dxf) {
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (const ent of dxf.entities) {
        if (hiddenLayers[ent.layer]) continue;
        const isLayerHi = focusLayer === ent.layer;
        const dimmed = Boolean(focusLayer && !isLayerHi) || Boolean(focusSeg);
        const color = resolveStroke(ent.layer, ent.color, ent.colorByBlock);
        const alpha = dimmed ? 0.24 : 0.95;
        const lw = isLayerHi ? 2.4 : lightMode ? 1.15 : 1.5;
        drawEntity(ent, color, alpha, lw);
      }
      // Flush all color-batched LINE segments in minimal draw calls!
      for (const batch of lineBatches.values()) {
        const c = batch.coords;
        if (c.length === 0) continue;
        ctx.save();
        ctx.strokeStyle = batch.color;
        ctx.globalAlpha = batch.alpha;
        ctx.lineWidth = batch.lw;
        ctx.beginPath();
        for (let i = 0; i < c.length; i += 4) {
          ctx.moveTo(c[i], c[i + 1]);
          ctx.lineTo(c[i + 2], c[i + 3]);
        }
        ctx.stroke();
        ctx.restore();
      }
    }

    for (const us of userShapes) {
      if (hiddenLayers[us.layer]) continue;
      const isHi = focusLayer === us.layer || focusSeg === us.id;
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

    // Focused & multi-selected segments highlight (amber halo underneath + true color stroke on top!)
    const highlightIds = new Set<string>(selectedSegmentIds);
    if (selectedSegmentId) highlightIds.add(selectedSegmentId);
    if (hoveredSegmentId) highlightIds.add(hoveredSegmentId);
    if (highlightIds.size > 0) {
      for (const sid of highlightIds) {
        const hit = segmentByIdMap.get(sid);
        if (!hit) continue;
        const isPrimaryOrHover = sid === focusSeg;
        const trueCol = adaptContrast(hit.entityColor || dxf?.layerMap[hit.layer]?.color || "#f59e0b");
        const pathsToDraw =
          hit.mergedPaths && hit.mergedPaths.length > 0 ? hit.mergedPaths : [hit.points];
        ctx.save();
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        for (const pts of pathsToDraw) {
          if (pts.length === 1) {
            const p = worldToScreen(pts[0], width, height);
            ctx.strokeStyle = isPrimaryOrHover ? "#f59e0b" : "#38bdf8";
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.arc(p.x, p.y, 11, 0, Math.PI * 2);
            ctx.stroke();
          } else if (pts.length >= 2) {
            const tracePath = () => {
              ctx.beginPath();
              const p0 = worldToScreen(pts[0], width, height);
              ctx.moveTo(p0.x, p0.y);
              for (let i = 1; i < pts.length; i++) {
                const pi = worldToScreen(pts[i], width, height);
                ctx.lineTo(pi.x, pi.y);
              }
              if (hit.kind === "area" || (!hit.mergedPaths && hit.isClosed)) ctx.closePath();
            };
            tracePath();
            ctx.strokeStyle = isPrimaryOrHover ? "#f59e0b" : "#38bdf8";
            ctx.lineWidth = isPrimaryOrHover ? 7.5 : 6;
            ctx.globalAlpha = isPrimaryOrHover ? 0.78 : 0.68;
            if (hit.kind === "area" || (!hit.mergedPaths && hit.isClosed)) {
              ctx.fillStyle = isPrimaryOrHover ? "#f59e0b" : "#38bdf8";
              ctx.save();
              ctx.globalAlpha = 0.16;
              ctx.fill();
              ctx.restore();
            }
            ctx.stroke();
            tracePath();
            ctx.strokeStyle = useTrueColors ? trueCol : "#0f172a";
            ctx.lineWidth = 2.6;
            ctx.globalAlpha = 1;
            ctx.stroke();
          }
        }
        ctx.restore();
      }
    }

    // Auto Vertex Node Markers (N1, K1, M1...) on every Polyline / 3D Polyline vertex
    if (showNodeMarkers && nodeNamingMode === "auto-vertices" && autoNodes.length > 0) {
      ctx.save();
      ctx.font = "700 10px Inter, system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      const showAllText = autoNodes.length <= 220;
      for (const nd of autoNodes) {
        if (!nd.layers.some((ln) => !hiddenLayers[ln])) continue;
        const sp = worldToScreen({ x: nd.x, y: nd.y }, width, height);
        if (sp.x < -30 || sp.x > width + 30 || sp.y < -30 || sp.y > height + 30) continue;
        const isNodeSel = selectedNodeId === nd.id;
        const r = isNodeSel ? 6 : 4;

        ctx.beginPath();
        ctx.arc(sp.x, sp.y, r, 0, Math.PI * 2);
        ctx.fillStyle = isNodeSel ? "#f59e0b" : nd.is3D ? "#a855f7" : "#0ea5e9";
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = darkBlueprint ? "#0f172a" : "#ffffff";
        ctx.stroke();

        if (showAllText || isNodeSel || camera.zoom > 14) {
          const text = nd.label;
          const tw = ctx.measureText(text).width + 8;
          const th = 15;
          const lx = sp.x + 7;
          const ly = sp.y - 10;
          ctx.fillStyle = isNodeSel
            ? "#f59e0b"
            : darkBlueprint
              ? "rgba(15, 23, 42, 0.9)"
              : "rgba(255, 255, 255, 0.95)";
          ctx.strokeStyle = isNodeSel
            ? "#ffffff"
            : nd.is3D
              ? "rgba(168, 85, 247, 0.8)"
              : darkBlueprint
                ? "rgba(56, 189, 248, 0.7)"
                : "rgba(2, 132, 199, 0.55)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(lx, ly - th / 2, tw, th, 3);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = isNodeSel
            ? "#0f172a"
            : darkBlueprint
              ? "#bae6fd"
              : "#0c4a6e";
          ctx.fillText(text, lx + 4, ly + 0.5);
        }
      }
      ctx.restore();
    }

    // Segment badges (N1-N2: 28,00 μ.)
    if (showSegmentBadges) {
      const layersToBadge = focusLayer
        ? [focusLayer]
        : focusSeg
          ? allLayerNames
          : allLayerNames.filter((ln) => mappings[ln]?.enabled && !hiddenLayers[ln]);

      ctx.save();
      ctx.font = "600 10.5px Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const ln of layersToBadge) {
        const segs = segmentsByLayer[ln] || [];
        const mapping = mappings[ln];
        for (const seg of segs) {
          if (focusSeg && seg.id !== focusSeg) continue;
          if (!focusSeg && segs.length > 60) continue;
          const ov = segmentOverrides[seg.id];
          if (ov?.enabled === false) continue;
          const t = resolveEffectiveSegmentTarget(seg, mapping, ov);
          const displayLbl = ov?.label ?? seg.label;
          const val = computeSegmentQty(seg, mapping);
          const unitStr =
            t.mode === "area"
              ? "m²"
              : t.mode === "volume"
                ? "m³"
                : t.mode === "count"
                  ? "τεμ."
                  : "μ.";
          const text =
            seg.kind === "block" || seg.kind === "point"
              ? displayLbl
              : `${displayLbl}: ${formatNumber(Math.abs(val))} ${unitStr}`;
          const sp = worldToScreen(seg.anchor, width, height);
          const metrics = ctx.measureText(text);
          const bw = metrics.width + 10;
          const bh = 18;
          ctx.fillStyle =
            focusSeg === seg.id
              ? "#f59e0b"
              : t.hasCustomArticle
                ? darkBlueprint
                  ? "rgba(30, 58, 138, 0.94)"
                  : "rgba(219, 234, 254, 0.96)"
                : darkBlueprint
                  ? "rgba(15, 23, 42, 0.9)"
                  : "rgba(255, 255, 255, 0.94)";
          ctx.strokeStyle =
            focusSeg === seg.id
              ? "#ffffff"
              : t.hasCustomArticle
                ? "#3b82f6"
                : darkBlueprint
                  ? "rgba(56, 189, 248, 0.65)"
                  : "rgba(30, 64, 175, 0.45)";
          ctx.lineWidth = t.hasCustomArticle ? 1.5 : 1;
          ctx.beginPath();
          ctx.roundRect(sp.x - bw / 2, sp.y - bh / 2, bw, bh, 4);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle =
            focusSeg === seg.id
              ? "#0f172a"
              : t.hasCustomArticle
                ? darkBlueprint
                  ? "#dbeafe"
                  : "#1e3a8a"
                : darkBlueprint
                  ? "#e0f2fe"
                  : "#0f172a";
          ctx.fillText(text, sp.x, sp.y + 0.5);
        }
      }
      ctx.restore();
    }

    // Active drawing preview + live measurement HUD
    const activeTargetPt = snappedPoint || draftCursorPt || cursorWorldRef.current;
    if (draftPoints.length > 0 && (tool === "polyline" || tool === "polygon")) {
      ctx.save();
      ctx.strokeStyle = "#38bdf8";
      ctx.fillStyle = "#38bdf8";
      ctx.lineWidth = 2.2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      const p0 = worldToScreen(draftPoints[0], width, height);
      ctx.moveTo(p0.x, p0.y);
      for (let i = 1; i < draftPoints.length; i++) {
        const pi = worldToScreen(draftPoints[i], width, height);
        ctx.lineTo(pi.x, pi.y);
      }
      if (activeTargetPt) {
        const cp = worldToScreen(activeTargetPt, width, height);
        ctx.lineTo(cp.x, cp.y);
        if (tool === "polygon" && draftPoints.length >= 2) {
          ctx.lineTo(p0.x, p0.y);
        }
      }
      ctx.stroke();
      ctx.setLineDash([]);
      for (const dp of draftPoints) {
        const p = worldToScreen(dp, width, height);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
        ctx.fill();
      }

      if (activeTargetPt) {
        const previewPts = [...draftPoints, activeTargetPt];
        const scale = UNIT_SCALE_TO_METERS[unit];
        const label =
          tool === "polygon" && previewPts.length >= 3
            ? `${formatNumber(Math.abs(polygonSignedArea(previewPts)) * scale * scale)} m²`
            : `${formatNumber(polylineLength(previewPts, false) * scale)} m`;
        const cp = worldToScreen(activeTargetPt, width, height);
        ctx.font = "700 11px Inter, system-ui, sans-serif";
        const tw = ctx.measureText(label).width + 12;
        ctx.fillStyle = "#0284c7";
        ctx.beginPath();
        ctx.roundRect(cp.x + 10, cp.y - 24, tw, 20, 4);
        ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(label, cp.x + 16, cp.y - 14);
      }
      ctx.restore();
    }

    // Snap indicator square (AutoCAD style!)
    if (snappedPoint && tool !== "select") {
      const sp = worldToScreen(snappedPoint, width, height);
      ctx.save();
      ctx.strokeStyle = "#22c55e";
      ctx.lineWidth = 2;
      ctx.strokeRect(sp.x - 6, sp.y - 6, 12, 12);
      ctx.restore();
    }

    // Calibration line
    if (tool === "calibrate" && calibPoints.length > 0) {
      ctx.save();
      ctx.strokeStyle = "#f43f5e";
      ctx.fillStyle = "#f43f5e";
      ctx.lineWidth = 2;
      const p0 = worldToScreen(calibPoints[0], width, height);
      ctx.beginPath();
      ctx.arc(p0.x, p0.y, 5, 0, Math.PI * 2);
      ctx.fill();
      if (activeTargetPt && calibPoints.length === 1) {
        const cp = worldToScreen(activeTargetPt, width, height);
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(cp.x, cp.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Classic AutoCAD X/Y UCS icon at bottom-left corner
    const ucsX = 22;
    const ucsY = height - 48;
    ctx.save();
    ctx.lineWidth = 1.8;
    // X axis (red)
    ctx.strokeStyle = "#ef4444";
    ctx.beginPath();
    ctx.moveTo(ucsX, ucsY);
    ctx.lineTo(ucsX + 26, ucsY);
    ctx.stroke();
    // Y axis (green)
    ctx.strokeStyle = "#22c55e";
    ctx.beginPath();
    ctx.moveTo(ucsX, ucsY);
    ctx.lineTo(ucsX, ucsY - 26);
    ctx.stroke();
    // Origin box
    ctx.fillStyle = darkBlueprint ? "#0d1117" : "#f8fafc";
    ctx.strokeStyle = darkBlueprint ? "#e2e8f0" : "#334155";
    ctx.lineWidth = 1.2;
    ctx.fillRect(ucsX - 3.5, ucsY - 3.5, 7, 7);
    ctx.strokeRect(ucsX - 3.5, ucsY - 3.5, 7, 7);
    ctx.font = "700 9px monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ef4444";
    ctx.fillText("X", ucsX + 30, ucsY);
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillStyle = "#22c55e";
    ctx.fillText("Y", ucsX, ucsY - 29);
    ctx.restore();
  }, [
    allLayerNames,
    autoNodes,
    bgImage,
    bgMetersPerPixel,
    calibPoints,
    camera,
    computeSegmentQty,
    darkBlueprint,
    draftCursorPt,
    draftPoints,
    dxf,
    hiddenLayers,
    hoveredLayer,
    hoveredSegmentId,
    lightMode,
    mappings,
    nodeNamingMode,
    resolveEffectiveSegmentTarget,
    screenToWorld,
    segmentByIdMap,
    segmentOverrides,
    segmentsByLayer,
    selectedLayer,
    selectedNodeId,
    selectedSegmentId,
    selectedSegmentIds,
    showLabels,
    showNodeMarkers,
    showSegmentBadges,
    snappedPoint,
    tool,
    unit,
    useTrueColors,
    userShapes,
    worldToScreen,
  ]);

  const findNearestSnap = useCallback(
    (worldPt: Pt2D): Pt2D | null => {
      if (!snapEnabled || snapPoints.length === 0) return null;
      const maxDistWorld = 12 / Math.max(camera.zoom, 1e-6);
      let best: Pt2D | null = null;
      let bestD = maxDistWorld;
      for (const p of snapPoints) {
        const d = distance2D(worldPt, p);
        if (d < bestD) {
          bestD = d;
          best = p;
        }
      }
      return best;
    },
    [camera.zoom, snapEnabled, snapPoints]
  );

  const findNodeAtWorldPoint = useCallback(
    (worldPt: Pt2D): CadNodePoint | null => {
      if (!showNodeMarkers || nodeNamingMode !== "auto-vertices" || autoNodes.length === 0) return null;
      const hitTol = 11 / Math.max(camera.zoom, 1e-6);
      let best: CadNodePoint | null = null;
      let bestD = hitTol;
      for (const nd of autoNodes) {
        if (!nd.layers.some((ln) => !hiddenLayers[ln])) continue;
        const d = Math.hypot(nd.x - worldPt.x, nd.y - worldPt.y);
        if (d < bestD) {
          bestD = d;
          best = nd;
        }
      }
      return best;
    },
    [autoNodes, camera.zoom, hiddenLayers, nodeNamingMode, showNodeMarkers]
  );

  const findSegmentAtWorldPoint = useCallback(
    (worldPt: Pt2D): CadSegment | null => {
      const hitTolerance = 9 / Math.max(camera.zoom, 1e-6);
      let best: CadSegment | null = null;
      let bestDist = hitTolerance;
      for (const ln of allLayerNames) {
        if (hiddenLayers[ln]) continue;
        for (const seg of segmentsByLayer[ln] || []) {
          const d = distanceToEntityPoints(worldPt, seg);
          if (d < bestDist) {
            bestDist = d;
            best = seg;
          }
        }
      }
      return best;
    },
    [allLayerNames, camera.zoom, hiddenLayers, segmentsByLayer]
  );

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const rawPt = screenToWorld(sx, sy, rect.width, rect.height);
    const pt = findNearestSnap(rawPt) || rawPt;

    // Middle mouse button always pans
    if (e.button === 1) {
      e.preventDefault();
      dragRef.current = {
        active: true,
        moved: false,
        startX: e.clientX,
        startY: e.clientY,
        camX: camera.x,
        camY: camera.y,
      };
      return;
    }

    // Right click finishes polyline/polygon
    if (e.button === 2) {
      e.preventDefault();
      if (tool === "polyline" && draftPoints.length >= 2) commitDraftShape(false);
      else if (tool === "polygon" && draftPoints.length >= 3) commitDraftShape(true);
      return;
    }

    if (tool === "select" || tool === "merge") {
      dragRef.current = {
        active: true,
        moved: false,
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
          points: [pt],
        },
      ]);
      return;
    }

    if (tool === "polyline" || tool === "polygon") {
      setDraftPoints((prev) => [...prev, pt]);
      return;
    }

    if (tool === "calibrate") {
      if (calibPoints.length === 0) {
        setCalibPoints([pt]);
      } else {
        setCalibPoints([calibPoints[0], pt]);
        setCalibModalOpen(true);
      }
    }
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const wPt = screenToWorld(sx, sy, rect.width, rect.height);
    cursorWorldRef.current = wPt;

    // Direct DOM update for cursor coords (0 React re-renders!)
    if (cursorCoordsElRef.current) {
      const s = UNIT_SCALE_TO_METERS[unit];
      cursorCoordsElRef.current.textContent = `${(wPt.x * s).toFixed(2)}, ${(wPt.y * s).toFixed(2)} m`;
    }

    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragRef.current.moved = true;
      const curZoom = cameraRef.current.zoom;
      pendingCamRef.current = {
        zoom: curZoom,
        x: dragRef.current.camX - dx / curZoom,
        y: dragRef.current.camY + dy / curZoom,
      };
      if (rafPanRef.current === null) {
        rafPanRef.current = window.requestAnimationFrame(() => {
          rafPanRef.current = null;
          if (pendingCamRef.current) {
            setCamera(pendingCamRef.current);
            pendingCamRef.current = null;
          }
        });
      }
      return;
    }

    // Update live preview point only when actively drawing/calibrating
    if (
      (tool === "polyline" || tool === "polygon") && draftPoints.length > 0 ||
      (tool === "calibrate" && calibPoints.length === 1)
    ) {
      if (rafHoverRef.current === null) {
        rafHoverRef.current = window.requestAnimationFrame(() => {
          rafHoverRef.current = null;
          setDraftCursorPt(cursorWorldRef.current);
          setSnappedPoint(cursorWorldRef.current ? findNearestSnap(cursorWorldRef.current) : null);
        });
      }
      return;
    }

    // Throttle hover hit-testing with rAF; skip expensive per-pixel scan in heavy lightMode
    if (rafHoverRef.current === null) {
      rafHoverRef.current = window.requestAnimationFrame(() => {
        rafHoverRef.current = null;
        const pt = cursorWorldRef.current;
        if (!pt) return;
        if (tool === "select") {
          setSnappedPoint(null);
          if (lightMode && allSegmentsFlat.length > 3000) {
            return;
          }
          const hit = findSegmentAtWorldPoint(pt);
          setHoveredSegmentId((prev) => (prev === (hit?.id || null) ? prev : hit?.id || null));
        } else if (tool === "merge") {
          setSnappedPoint(null);
          const hit = findSegmentAtWorldPoint(pt);
          setHoveredSegmentId((prev) => (prev === (hit?.id || null) ? prev : hit?.id || null));
        } else {
          setHoveredSegmentId(null);
          setSnappedPoint(findNearestSnap(pt));
        }
      });
    }
  };

  const handleCanvasMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const wasClick = dragRef.current.active && !dragRef.current.moved;
    dragRef.current.active = false;
    if (wasClick && tool === "merge" && e.button === 0) {
      const rect = e.currentTarget.getBoundingClientRect();
      const wPt = screenToWorld(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height);
      const hit = findSegmentAtWorldPoint(wPt);
      if (hit) {
        setSelectedSegmentIds((prev) => {
          const exists = prev.includes(hit.id);
          const next = exists ? prev.filter((x) => x !== hit.id) : [...prev, hit.id];
          setSelectedSegmentId(next[next.length - 1] || null);
          return next;
        });
        setSelectedNodeId(null);
      }
      return;
    }
    if (wasClick && tool === "select" && e.button === 0) {
      const rect = e.currentTarget.getBoundingClientRect();
      const wPt = screenToWorld(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height);
      const hitNode = findNodeAtWorldPoint(wPt);
      if (hitNode) {
        setSelectedNodeId(hitNode.id);
        setSelectedSegmentId(null);
        setSideTab("settings");
        return;
      }
      const hit = findSegmentAtWorldPoint(wPt);
      if (hit) {
        const isMultiKey = e.shiftKey || e.ctrlKey || e.metaKey;
        if (isMultiKey) {
          setSelectedSegmentIds((prev) => {
            const exists = prev.includes(hit.id);
            const next = exists ? prev.filter((x) => x !== hit.id) : [...prev, hit.id];
            setSelectedSegmentId(next[next.length - 1] || null);
            return next;
          });
          setSelectedNodeId(null);
          setSideTab("segments");
        } else {
          setSelectedSegmentId(hit.id);
          setSelectedSegmentIds([hit.id]);
          setSelectedNodeId(null);
          setSelectedLayer(hit.layer);
          setSideTab("segments");
        }
      } else if (!e.shiftKey && !e.ctrlKey && !e.metaKey) {
        setSelectedSegmentId(null);
        setSelectedSegmentIds([]);
        setSelectedNodeId(null);
      }
    }
  };

  const handleCanvasDoubleClick = () => {
    if (tool === "polyline") commitDraftShape(false);
    else if (tool === "polygon") commitDraftShape(true);
  };

  const applyCalibration = () => {
    if (calibPoints.length < 2) return;
    const measuredWorldDist = distance2D(calibPoints[0], calibPoints[1]);
    const realDist = Number(calibRealDistance.replace(",", "."));
    if (measuredWorldDist > 0 && Number.isFinite(realDist) && realDist > 0) {
      const ratio = realDist / measuredWorldDist;
      const nextMpp = bgMetersPerPixel * ratio;
      setBgMetersPerPixel(nextMpp);
      setStatusMessage(`Η κλίμακα ρυθμίστηκε (1 px = ${nextMpp.toFixed(4)} m).`);
      window.setTimeout(() => fitCameraToContent(dxf, bgImage, nextMpp), 60);
    }
    setCalibPoints([]);
    setCalibModalOpen(false);
    setTool("select");
  };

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
      const boq = project.boqItems.find((b) => b.id === rawValue.slice(4));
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
      const lib = libraryArticles.find((a) => a.id === rawValue.slice(4));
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

  const handleSelectArticleForSegment = (segId: string, rawValue: string) => {
    setSegmentOverrides((prev) => {
      const existing = prev[segId] || {};
      if (!rawValue) {
        // Inherit back from layer
        const { boqItemId: _b, articleCode: _a, mode: _m, ...rest } = existing;
        return { ...prev, [segId]: rest };
      }
      if (rawValue === "__NONE__") {
        return {
          ...prev,
          [segId]: {
            ...existing,
            boqItemId: undefined,
            articleCode: "__NONE__",
          },
        };
      }
      if (rawValue.startsWith("boq:")) {
        const boq = project.boqItems.find((b) => b.id === rawValue.slice(4));
        if (!boq) return prev;
        return {
          ...prev,
          [segId]: {
            ...existing,
            enabled: true,
            boqItemId: boq.id,
            articleCode: boq.code,
            mode: unitToCadMode(boq.unit),
          },
        };
      }
      if (rawValue.startsWith("lib:")) {
        const lib = libraryArticles.find((a) => a.id === rawValue.slice(4));
        if (!lib) return prev;
        return {
          ...prev,
          [segId]: {
            ...existing,
            enabled: true,
            boqItemId: undefined,
            articleCode: lib.code,
            mode: unitToCadMode(lib.unit),
          },
        };
      }
      return prev;
    });
  };

  const handleBulkSelectArticleForSegments = (segIds: string[], rawValue: string) => {
    if (segIds.length === 0) return;
    setSegmentOverrides((prev) => {
      const next = { ...prev };
      for (const segId of segIds) {
        const existing = next[segId] || {};
        if (!rawValue) {
          const { boqItemId: _b, articleCode: _a, mode: _m, ...rest } = existing;
          next[segId] = rest;
        } else if (rawValue === "__NONE__") {
          next[segId] = {
            ...existing,
            boqItemId: undefined,
            articleCode: "__NONE__",
          };
        } else if (rawValue.startsWith("boq:")) {
          const boq = project.boqItems.find((b) => b.id === rawValue.slice(4));
          if (!boq) continue;
          next[segId] = {
            ...existing,
            enabled: true,
            boqItemId: boq.id,
            articleCode: boq.code,
            mode: unitToCadMode(boq.unit),
          };
        } else if (rawValue.startsWith("lib:")) {
          const lib = libraryArticles.find((a) => a.id === rawValue.slice(4));
          if (!lib) continue;
          next[segId] = {
            ...existing,
            enabled: true,
            boqItemId: undefined,
            articleCode: lib.code,
            mode: unitToCadMode(lib.unit),
          };
        }
      }
      return next;
    });
    if (!rawValue) {
      setStatusMessage(`Επαναφέρθηκαν ${segIds.length} τμήματα στην αυτόματη αντιστοίχιση του Layer.`);
    } else if (rawValue === "__NONE__") {
      setStatusMessage(`Εξαιρέθηκαν ${segIds.length} τμήματα από τη μεταφορά.`);
    } else {
      setStatusMessage(`Άλλαξε μαζικά το άρθρο σε ${segIds.length} τμήματα.`);
    }
  };

  const handleApplyArticlePickerSelection = (selection: ArticlePickerSelection) => {
    if (!articlePickerTarget) return;
    const rawValue =
      selection.type === "inherit"
        ? ""
        : selection.type === "none"
          ? "__NONE__"
          : selection.type === "boq" && selection.boqItem
            ? `boq:${selection.boqItem.id}`
            : selection.type === "library" && selection.libraryArticle
              ? `lib:${selection.libraryArticle.id}`
              : "";

    if (articlePickerTarget.kind === "layer") {
      handleSelectArticleForLayer(articlePickerTarget.layerName, rawValue);
    } else if (articlePickerTarget.kind === "segment") {
      handleSelectArticleForSegment(articlePickerTarget.segId, rawValue);
    } else if (articlePickerTarget.kind === "bulk-segments") {
      handleBulkSelectArticleForSegments(articlePickerTarget.segIds, rawValue);
    }
    setArticlePickerTarget(null);
  };

  const handleMergeSelectedSegments = () => {
    const validSelected = selectedSegmentIds
      .map((id) => segmentByIdMap.get(id))
      .filter((s): s is CadSegment => Boolean(s));
    if (validSelected.length < 2) return;

    // Flatten any already-merged segments inside the selection
    const flatMemberIds: string[] = [];
    const removedGroupIds = new Set<string>();
    for (const seg of validSelected) {
      if (seg.mergedFromIds && seg.mergedFromIds.length > 0) {
        removedGroupIds.add(seg.id);
        for (const mid of seg.mergedFromIds) {
          if (!flatMemberIds.includes(mid)) flatMemberIds.push(mid);
        }
      } else if (!flatMemberIds.includes(seg.id)) {
        flatMemberIds.push(seg.id);
      }
    }

    if (flatMemberIds.length < 2) return;

    const baseMembers = flatMemberIds
      .map((id) => baseAllSegmentsFlat.find((s) => s.id === id))
      .filter((s): s is CadSegment => Boolean(s));
    const preview = buildMergedSegmentSummary(baseMembers, baseAllSegmentsFlat);

    const newGroupId = `merged-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setMergedGroups((prev) => [
      ...prev.filter((g) => !removedGroupIds.has(g.id)),
      { id: newGroupId, segmentIds: flatMemberIds },
    ]);

    // Preserve article override from the first selected segment if any had a custom override
    const firstOv = validSelected.map((s) => segmentOverrides[s.id]).find((ov) => ov?.boqItemId || ov?.articleCode);
    if (firstOv) {
      setSegmentOverrides((prev) => ({
        ...prev,
        [newGroupId]: {
          enabled: true,
          boqItemId: firstOv.boqItemId,
          articleCode: firstOv.articleCode,
          mode: firstOv.mode,
          widthOrFactor: firstOv.widthOrFactor,
          heightOrDepth: firstOv.heightOrDepth,
        },
      }));
    }

    setSelectedSegmentIds([newGroupId]);
    setSelectedSegmentId(newGroupId);
    setTool("select");
    setSideTab("segments");
    setStatusMessage(
      `Συγχωνεύθηκαν ${validSelected.length} τμήματα σε 1: «${preview.label}» (${formatNumber(
        preview.kind === "area" ? preview.totalAreaM2 : preview.totalLengthM
      )} ${preview.kind === "area" ? "m²" : "m"}).`
    );
  };

  const handleUnmergeSegment = (groupId: string) => {
    const grp = mergedGroups.find((g) => g.id === groupId);
    if (!grp) return;
    setMergedGroups((prev) => prev.filter((g) => g.id !== groupId));
    setSelectedSegmentIds(grp.segmentIds);
    setSelectedSegmentId(grp.segmentIds[0] || null);
    setStatusMessage(`Διαχωρίστηκαν ξανά ${grp.segmentIds.length} τμήματα.`);
  };

  const handleDeleteNode = (nodeId: string) => {
    const targetNode = autoNodes.find((n) => n.id === nodeId);
    const oldLabel = targetNode?.label || nodeId;
    setDeletedNodeKeys((prev) => (prev.includes(nodeId) ? prev : [...prev, nodeId]));
    setNodeCustomLabels((prev) => {
      if (!prev[nodeId]) return prev;
      const copy = { ...prev };
      delete copy[nodeId];
      return copy;
    });
    if (selectedNodeId === nodeId) setSelectedNodeId(null);
    setStatusMessage(
      `Διαγράφηκε ο κόμβος ${oldLabel} — η αρίθμηση των υπόλοιπων κόμβων ενημερώθηκε αυτόματα.`
    );
  };

  const handleRestoreDeletedNodes = () => {
    const count = deletedNodeKeys.length;
    setDeletedNodeKeys([]);
    setStatusMessage(`Επαναφέρθηκαν ${count} διαγραμμένοι κόμβοι και ενημερώθηκε η αρίθμηση.`);
  };

  const handleRenumberFromNode = (nodeId: string, baseLabelInput?: string) => {
    const startIdx = autoNodes.findIndex((n) => n.id === nodeId);
    if (startIdx < 0) return;
    const raw = (baseLabelInput ?? autoNodes[startIdx].label).trim();
    const parsed = parseLabelPrefixAndNumber(raw);
    const prefix = parsed?.prefix || nodePrefix.trim() || "N";
    let num = parsed ? parsed.num : nodeStartNumber;
    setNodeCustomLabels((prev) => {
      const next = { ...prev };
      for (let i = startIdx; i < autoNodes.length; i++) {
        next[autoNodes[i].id] = `${prefix}${num}`;
        num += 1;
      }
      return next;
    });
    setStatusMessage(`Επαναριθμήθηκαν ${autoNodes.length - startIdx} κόμβοι από ${prefix}${parsed ? parsed.num : nodeStartNumber}.`);
  };

  const focusCameraOnNode = useCallback((nd: CadNodePoint) => {
    const container = containerRef.current;
    const w = container?.clientWidth || 800;
    const h = container?.clientHeight || 520;
    const nextZoom = Math.max(cameraRef.current.zoom, Math.min(80, Math.min(w, h) / 28));
    setCamera({ x: nd.x, y: nd.y, zoom: nextZoom });
  }, []);

  const handleTransferToTakeoffs = () => {
    setErrorMessage(null);
    setStatusMessage(null);

    interface PendingTransferItem {
      seg: CadSegment;
      layerName: string;
      layerMapping?: CadLayerMapping;
      boqItemId?: string;
      articleCode?: string;
      mode: CadMeasureMode;
      factor: number;
      depth: number;
      sign: 1 | -1;
      locLabel: string;
      customLabel?: string;
    }

    const pending: PendingTransferItem[] = [];
    const layersToReplace = new Set<string>();

    for (const ln of allLayerNames) {
      const layerMapping = mappings[ln];
      for (const seg of segmentsByLayer[ln] || []) {
        const ov = segmentOverrides[seg.id];
        if (ov?.enabled === false) continue;
        const t = resolveEffectiveSegmentTarget(seg, layerMapping, ov);
        if (t.isExplicitlyNone) continue;
        if (!t.boqItemId && !t.articleCode) continue;
        // Skip segments inheriting from a disabled layer unless explicitly assigned at segment level
        if (!t.hasCustomArticle && !layerMapping?.enabled) continue;

        pending.push({
          seg,
          layerName: ln,
          layerMapping,
          boqItemId: t.boqItemId,
          articleCode: t.articleCode,
          mode: t.mode,
          factor: t.factor,
          depth: t.depth,
          sign: ov?.sign ?? 1,
          locLabel: (ov?.label ?? seg.label).trim() || seg.autoLabel,
          customLabel: ov?.label?.trim(),
        });
        layersToReplace.add(ln);
      }
    }

    if (pending.length === 0) {
      setErrorMessage("Ενεργοποιήστε και συνδέστε τουλάχιστον 1 Layer ή Τμήμα με άρθρο (Α.Τ.).");
      return;
    }

    let nextBoq = [...project.boqItems];
    let nextCategories = getOrderedProjectCategories(project);
    let nextMeasurements: MeasurementRow[] = [...(project.measurements || [])];
    const prefs = loadSavedLayerPrefs();
    let totalRowsAdded = 0;
    const touchedBoqIds = new Set<string>();

    // Remove old CAD rows for all affected layers across all articles so reassigned segments don't duplicate
    if (replaceExistingCadRows) {
      for (const row of nextMeasurements) {
        if (row.phase === targetPhase && row.sourceTag && layersToReplace.has(row.sourceTag.replace(/^cad:/, ""))) {
          touchedBoqIds.add(row.boqItemId);
        }
      }
      nextMeasurements = nextMeasurements.filter(
        (row) => !(row.phase === targetPhase && row.sourceTag && layersToReplace.has(row.sourceTag.replace(/^cad:/, "")))
      );
    }

    const ensureTargetBoq = (boqItemId?: string, articleCode?: string): BoqItem | undefined => {
      let targetBoq = boqItemId
        ? nextBoq.find((b) => b.id === boqItemId)
        : nextBoq.find((b) => normalizeCodeMatch(b.code) === normalizeCodeMatch(articleCode || ""));

      if (!targetBoq && articleCode) {
        const libArt = libraryArticles.find(
          (a) => normalizeCodeMatch(a.code) === normalizeCodeMatch(articleCode)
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
      return targetBoq;
    };

    // Save layer-level preferences for reuse on future drawings
    for (const ln of allLayerNames) {
      const m = mappings[ln];
      if (m?.enabled && (m.boqItemId || m.articleCode)) {
        const boq = ensureTargetBoq(m.boqItemId, m.articleCode);
        if (boq) {
          prefs[ln.toUpperCase()] = {
            articleCode: boq.code,
            mode: m.mode,
            widthOrFactor: m.widthOrFactor,
            heightOrDepth: m.heightOrDepth,
            segmentPrefix: m.segmentPrefix,
          };
        }
      }
    }

    const blockGroups = new Map<
      string,
      { boqId: string; layerName: string; label: string; count: number; sign: 1 | -1 }
    >();

    let seqIdx = 0;
    for (const item of pending) {
      const targetBoq = ensureTargetBoq(item.boqItemId, item.articleCode);
      if (!targetBoq) continue;
      touchedBoqIds.add(targetBoq.id);
      const sourceTag = `cad:${item.layerName}`;

      if (item.mode === "count" && groupBlocksByType) {
        const key = item.customLabel
          ? `custom:${item.seg.id}:${targetBoq.id}`
          : item.seg.blockName
            ? `blk:${targetBoq.id}:${item.layerName}:${item.seg.blockName}:${item.sign}`
            : `pt:${targetBoq.id}:${item.layerName}:${item.seg.label}:${item.sign}`;
        const existing = blockGroups.get(key);
        if (existing) {
          existing.count += item.seg.count;
        } else {
          blockGroups.set(key, {
            boqId: targetBoq.id,
            layerName: item.layerName,
            label: item.customLabel || item.seg.blockName || item.seg.label,
            count: item.seg.count,
            sign: item.sign,
          });
        }
        continue;
      }

      let count: number | null = 1;
      let length: number | null = null;
      let width: number | null = null;
      let height: number | null = null;

      if (item.mode === "count") {
        count = item.seg.count;
      } else if (item.mode === "length") {
        length = Number((item.seg.rawLengthM * item.factor).toFixed(3));
      } else if (item.mode === "area") {
        length = Number((item.seg.kind === "area" || item.seg.rawAreaM2 > 0 ? item.seg.rawAreaM2 : item.seg.rawLengthM).toFixed(3));
        width = Number(item.factor.toFixed(3));
      } else {
        length = Number((item.seg.kind === "area" || item.seg.rawAreaM2 > 0 ? item.seg.rawAreaM2 : item.seg.rawLengthM).toFixed(3));
        width = Number(item.factor.toFixed(3));
        height = Number(item.depth.toFixed(3));
      }

      nextMeasurements.push({
        id: `mr-cad-${Date.now()}-${seqIdx++}-${Math.random().toString(36).slice(2, 5)}`,
        boqItemId: targetBoq.id,
        phase: targetPhase,
        location: `${item.locLabel} [${item.layerName}]`,
        sign: item.sign,
        count,
        length,
        width,
        height,
        sourceTag,
      });
      totalRowsAdded++;
    }

    for (const g of blockGroups.values()) {
      nextMeasurements.push({
        id: `mr-cad-${Date.now()}-${seqIdx++}-${Math.random().toString(36).slice(2, 5)}`,
        boqItemId: g.boqId,
        phase: targetPhase,
        location: `${g.label} [${g.layerName}]`,
        sign: g.sign,
        count: g.count,
        length: null,
        width: null,
        height: null,
        sourceTag: `cad:${g.layerName}`,
      });
      totalRowsAdded++;
    }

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
      `Μεταφέρθηκαν ${totalRowsAdded} γραμμές (${touchedBoqIds.size} άρθρα) στην ${
        targetPhase === "prometrisi" ? "Προμέτρηση" : "Επιμέτρηση"
      }.`
    );
  };

  const filteredLayerNames = useMemo(() => {
    const q = layerSearch.trim().toLowerCase();
    return allLayerNames.filter((ln) => {
      if (q && !ln.toLowerCase().includes(q)) return false;
      const m = mappings[ln];
      if (layerFilterMode === "enabled" && !m?.enabled) return false;
      if (layerFilterMode === "mapped" && !(m?.boqItemId || m?.articleCode)) return false;
      return true;
    });
  }, [allLayerNames, layerFilterMode, layerSearch, mappings]);

  const filteredSegments = useMemo(() => {
    const q = segmentSearch.trim().toLowerCase();
    if (!q) return allSegmentsFlat;
    return allSegmentsFlat.filter((s) => {
      const lbl = (segmentOverrides[s.id]?.label ?? s.label).toLowerCase();
      return lbl.includes(q) || s.layer.toLowerCase().includes(q) || (s.blockName?.toLowerCase().includes(q) ?? false);
    });
  }, [allSegmentsFlat, segmentOverrides, segmentSearch]);

  const filteredNodes = useMemo(() => {
    const q = nodeSearch.trim().toLowerCase();
    if (!q) return autoNodes;
    return autoNodes.filter(
      (n) =>
        n.label.toLowerCase().includes(q) ||
        n.layers.some((ln) => ln.toLowerCase().includes(q))
    );
  }, [autoNodes, nodeSearch]);

  const { totalSelectedSegments, targetArticlesCount } = useMemo(() => {
    let total = 0;
    const articles = new Set<string>();
    for (const ln of allLayerNames) {
      const m = mappings[ln];
      for (const s of segmentsByLayer[ln] || []) {
        const ov = segmentOverrides[s.id];
        if (ov?.enabled === false) continue;
        const t = resolveEffectiveSegmentTarget(s, m, ov);
        if (t.isExplicitlyNone) continue;
        if (!t.boqItemId && !t.articleCode) continue;
        if (!t.hasCustomArticle && !m?.enabled) continue;
        total++;
        articles.add(t.boqItemId || t.articleCode || "");
      }
    }
    return { totalSelectedSegments: total, targetArticlesCount: articles.size };
  }, [allLayerNames, mappings, resolveEffectiveSegmentTarget, segmentOverrides, segmentsByLayer]);

  const modeShort = (mode: CadMeasureMode) =>
    mode === "length" ? "μ.μ." : mode === "area" ? "m²" : mode === "volume" ? "m³" : "τεμ.";

  const setAllLayersVisibility = (visible: boolean) => {
    if (visible) {
      setHiddenLayers({});
    } else {
      const next: Record<string, boolean> = {};
      for (const ln of allLayerNames) next[ln] = true;
      setHiddenLayers(next);
    }
  };

  return (
    <div
      className={
        isFullscreen
          ? "fixed inset-0 z-50 flex flex-col bg-slate-100"
          : "flex h-[calc(100vh-88px)] min-h-[620px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
      }
    >
      {/* Hidden File Inputs */}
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

      {/* Slim Single-Row Studio Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2 shrink-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => dxfInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-900 whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Φόρτωση .DXF</span>
          </button>
          <button
            type="button"
            onClick={() => imgInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <ImageIcon className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Εικόνα</span>
          </button>
          <button
            type="button"
            onClick={handleLoadSampleDxf}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            title="Φόρτωση παραδείγματος με κόμβους, άσφαλτο και blocks φωτιστικών"
          >
            <Sparkles className="h-3.5 w-3.5 text-amber-600" />
            <span className="hidden sm:inline">Δοκιμή</span>
          </button>
          {dxf && (
            <button
              type="button"
              onClick={handleClearDxf}
              className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50/70 px-2 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 whitespace-nowrap"
              title="Αφαίρεση αποθηκευμένου σχεδίου DXF από αυτό το έργο"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}

          <span className="mx-1 hidden h-5 w-px bg-slate-200 sm:inline-block" />

          {/* Drawing Tools */}
          {[
            { id: "select" as ToolMode, label: "Επιλογή", icon: MousePointer2 },
            { id: "polyline" as ToolMode, label: "Γραμμή", icon: Minus },
            { id: "polygon" as ToolMode, label: "Πολύγωνο", icon: Pentagon },
            { id: "point" as ToolMode, label: "Σημείο", icon: MapPin },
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
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  active ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span className="hidden md:inline">{t.label}</span>
              </button>
            );
          })}

          {/* Dedicated Click-to-Merge Mode Button */}
          <button
            type="button"
            onClick={() => {
              setDraftPoints([]);
              setCalibPoints([]);
              if (tool === "merge") {
                setTool("select");
              } else {
                setSelectedNodeId(null);
                setTool("merge");
                setSideTab("segments");
                setStatusMessage(
                  "Λειτουργία Ένωσης: Κάντε κλικ στα τμήματα που θέλετε να ενώσετε και πατήστε «Ενοποίηση»."
                );
              }
            }}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
              tool === "merge"
                ? "bg-emerald-600 text-white ring-2 ring-emerald-300 shadow-sm"
                : "border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
            }`}
            title="Πατήστε εδώ και κλικάρετε όσα τμήματα θέλετε να ενώσετε σε ένα"
          >
            <Combine className="h-3.5 w-3.5" />
            <span>{tool === "merge" ? "Ένωση (Ενεργή)" : "Ένωση Τμημάτων"}</span>
          </button>

          {draftPoints.length > 0 && (
            <div className="ml-1 inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => commitDraftShape(tool === "polygon")}
                className="rounded-md bg-emerald-700 px-2 py-1 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                Τέλος ({draftPoints.length})
              </button>
              <button
                type="button"
                onClick={() => setDraftPoints([])}
                className="rounded-md border border-slate-200 bg-white px-1.5 py-1 text-xs text-slate-600 hover:bg-slate-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <select
            value={unit}
            onChange={(e) => setUnit(e.target.value as CadUnit)}
            className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-800"
            title="Μονάδες σχεδίου DXF"
          >
            <option value="m">m</option>
            <option value="cm">cm</option>
            <option value="mm">mm</option>
          </select>

          <button
            type="button"
            onClick={() => setNodeModalOpen(true)}
            className="inline-flex items-center gap-1 rounded-md border border-sky-300 bg-sky-50 px-2 py-1 text-[11px] font-bold text-sky-900 hover:bg-sky-100 whitespace-nowrap"
            title="Ονομασία & αρίθμηση κόμβων (N1, K1, M1...)"
          >
            <CircleDot className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Κόμβοι ({autoNodes.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setShowNodeMarkers((v) => !v)}
            className={`rounded-md border p-1.5 ${
              showNodeMarkers ? "border-sky-300 bg-sky-50 text-sky-900" : "border-slate-200 bg-white text-slate-500"
            }`}
            title="Εμφάνιση/Απόκρυψη κόμβων vertices"
          >
            <Hash className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setSnapEnabled((v) => !v)}
            className={`rounded-md border p-1.5 ${
              snapEnabled ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-white text-slate-500"
            }`}
            title="Snap σε γωνίες / άκρα DXF"
          >
            <Crosshair className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setUseTrueColors((v) => !v)}
            className={`rounded-md border p-1.5 ${
              useTrueColors ? "border-violet-300 bg-violet-50 text-violet-900" : "border-slate-200 bg-white text-slate-500"
            }`}
            title="Πραγματικά χρώματα γραμμών σχεδίου"
          >
            <Palette className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setShowLabels((v) => !v)}
            className={`rounded-md border p-1.5 ${
              showLabels ? "border-blue-300 bg-blue-50 text-blue-900" : "border-slate-200 bg-white text-slate-500"
            }`}
            title="Εμφάνιση/Απόκρυψη κειμένων DXF"
          >
            <Tag className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setShowSegmentBadges((v) => !v)}
            className={`rounded-md border px-2 py-1 text-[11px] font-bold ${
              showSegmentBadges ? "border-amber-300 bg-amber-50 text-amber-900" : "border-slate-200 bg-white text-slate-500"
            }`}
            title="Εμφάνιση ετικετών κόμβων & τμημάτων"
          >
            Κόμβοι
          </button>
          <button
            type="button"
            onClick={() => setLightMode((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-bold ${
              lightMode
                ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
            }`}
            title="Ελαφριά λειτουργία CAD για μεγάλα/βαριά σχέδια DXF"
          >
            <Zap className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Ελαφρύ</span>
          </button>
          <button
            type="button"
            onClick={() => setDarkBlueprint((v) => !v)}
            className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
            title="Σκούρο / Ανοιχτό σχεδιαστήριο"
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
            <Focus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setIsFullscreen((v) => !v)}
            className="rounded-md border border-slate-200 bg-slate-900 p-1.5 text-white hover:bg-slate-700"
            title={isFullscreen ? "Έξοδος από πλήρη οθόνη" : "Πλήρης οθόνη"}
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Inline notification banner (compact!) */}
      {(statusMessage || errorMessage) && (
        <div
          className={`flex items-center justify-between gap-3 border-b px-3 py-1.5 text-xs shrink-0 ${
            errorMessage
              ? "border-red-200 bg-red-50 text-red-700"
              : "border-emerald-200 bg-emerald-50 text-emerald-900"
          }`}
        >
          <span className="truncate">{errorMessage || statusMessage}</span>
          <div className="flex items-center gap-2 shrink-0">
            {!errorMessage && statusMessage?.startsWith("Μεταφέρθηκαν") && (
              <button
                type="button"
                onClick={onNavigateToTakeoffs}
                className="inline-flex items-center gap-1 rounded bg-emerald-700 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-emerald-800"
              >
                <span>Προβολή Προμετρήσεων</span>
                <ArrowRightCircle className="h-3 w-3" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setStatusMessage(null);
                setErrorMessage(null);
              }}
              className="opacity-70 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Split Workspace: HUGE Live Canvas (Left) + Persistent Inspector Panel (Right) */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* LEFT: Interactive CAD Canvas */}
        <div ref={containerRef} className="relative min-h-[360px] flex-1 select-none overflow-hidden">
          <canvas
            ref={canvasRef}
            onMouseDown={handleCanvasMouseDown}
            onMouseMove={handleCanvasMouseMove}
            onMouseUp={handleCanvasMouseUp}
            onMouseLeave={() => {
              dragRef.current.active = false;
              setHoveredSegmentId(null);
              setSnappedPoint(null);
            }}
            onDoubleClick={handleCanvasDoubleClick}
            onContextMenu={(e) => e.preventDefault()}
            className={`block h-full w-full ${
              tool === "select" ? "cursor-default active:cursor-grabbing" : "cursor-crosshair"
            }`}
          />

          {/* Floating quick draw-layer pill when drawing */}
          {allLayerNames.length > 0 && (tool === "polyline" || tool === "polygon" || tool === "point") && (
            <div className="absolute left-3 top-3 flex items-center gap-2 rounded-lg border border-slate-300/80 bg-white/95 px-2.5 py-1.5 text-xs shadow">
              <span className="font-semibold text-slate-600">Σχεδίαση στο Layer:</span>
              <select
                value={activeDrawLayer}
                onChange={(e) => setActiveDrawLayer(e.target.value)}
                className="rounded border border-slate-200 bg-white px-2 py-0.5 font-mono text-xs font-bold text-slate-900"
              >
                {allLayerNames.map((ln) => (
                  <option key={ln} value={ln}>
                    {ln}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Selected Node floating rename/renumber chip */}
          {selectedNodeObj && (
            <div className="absolute left-3 top-3 flex max-w-[94%] flex-wrap items-center gap-2 rounded-lg border border-sky-400 bg-slate-900/95 px-3 py-1.5 text-xs text-white shadow-lg">
              <CircleDot className="h-3.5 w-3.5 text-sky-400 shrink-0" />
              <span className="font-semibold text-sky-200">Κόμβος:</span>
              <input
                type="text"
                value={selectedNodeObj.label}
                onChange={(e) =>
                  setNodeCustomLabels((prev) => ({
                    ...prev,
                    [selectedNodeObj.id]: e.target.value,
                  }))
                }
                className="w-20 rounded border border-sky-400/60 bg-slate-800 px-2 py-0.5 font-mono text-xs font-bold text-white focus:border-sky-300 focus:outline-none"
                title="Όνομα κόμβου (π.χ. N1, K5, M2)"
              />
              {selectedNodeObj.is3D && selectedNodeObj.z !== undefined && (
                <span className="rounded bg-purple-500/30 px-1.5 py-0.5 font-mono text-[10px] font-bold text-purple-200">
                  Z={(selectedNodeObj.z * UNIT_SCALE_TO_METERS[unit]).toFixed(2)}m
                </span>
              )}
              <button
                type="button"
                onClick={() => handleRenumberFromNode(selectedNodeObj.id)}
                className="rounded bg-sky-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-sky-500"
                title="Συνεχής επαναρίθμηση όλων των επόμενων κόμβων από αυτόν"
              >
                Επαναρίθμηση από εδώ
              </button>
              <button
                type="button"
                onClick={() => handleDeleteNode(selectedNodeObj.id)}
                className="inline-flex items-center gap-1 rounded bg-red-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-red-500"
                title="Διαγραφή αυτού του κόμβου και αυτόματη ενημέρωση αρίθμησης"
              >
                <Trash2 className="h-3 w-3" />
                Διαγραφή
              </button>
              <button
                type="button"
                onClick={() => setSelectedNodeId(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Active Click-to-Merge Mode Floating Banner */}
          {tool === "merge" && (
            <div className="absolute left-1/2 top-3 z-30 flex max-w-[95%] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-xl border-2 border-emerald-400 bg-emerald-950/95 px-4 py-2 text-xs text-white shadow-2xl">
              <Combine className="h-4 w-4 text-emerald-300 shrink-0" />
              <span className="font-semibold">
                Κλικ στα τμήματα για ένωση ({selectedSegmentsList.length} επιλεγμένα)
              </span>
              {selectedSegmentsList.length >= 2 && (
                <button
                  type="button"
                  onClick={handleMergeSelectedSegments}
                  className="rounded-lg bg-emerald-500 px-3 py-1 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                >
                  Ενοποίηση σε 1 ({selectedSegmentsList.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => setTool("select")}
                className="rounded-lg border border-white/25 bg-white/10 px-2.5 py-1 text-xs font-semibold text-white hover:bg-white/20"
              >
                Άκυρο
              </button>
            </div>
          )}

          {/* Multi-selection floating chip (2+ segments selected on canvas or panel!) */}
          {tool !== "merge" && selectedSegmentsList.length >= 2 && (
            <div className="absolute left-3 top-3 z-20 flex max-w-[95%] flex-wrap items-center gap-2 rounded-xl border border-sky-400 bg-slate-900/95 px-3.5 py-2 text-xs text-white shadow-xl">
              <span className="rounded-md bg-sky-500/25 px-2 py-0.5 font-mono font-bold text-sky-200">
                {selectedSegmentsList.length} επιλεγμένα
              </span>
              <span className="font-mono text-[11px] font-bold text-amber-300">
                Σύνολο: {formatNumber(selectedSegmentsList.reduce((acc, s) => acc + (s.kind === "area" ? s.rawAreaM2 : s.rawLengthM), 0))}{" "}
                {selectedSegmentsList.every((s) => s.kind === "area") ? "m²" : "m"}
              </span>
              <button
                type="button"
                onClick={() =>
                  setArticlePickerTarget({
                    kind: "bulk-segments",
                    segIds: selectedSegmentsList.map((s) => s.id),
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-blue-500"
              >
                <Tag className="h-3 w-3" />
                Αλλαγή Άρθρου ({selectedSegmentsList.length})
              </button>
              <button
                type="button"
                onClick={handleMergeSelectedSegments}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-500"
                title="Ενοποίηση σε 1 τμήμα κρατώντας μόνο αρχή, κόμβους σύνδεσης με άλλα τμήματα και τέλος"
              >
                <Combine className="h-3 w-3" />
                Συγχώνευση σε 1
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedSegmentIds([]);
                  setSelectedSegmentId(null);
                }}
                className="text-slate-400 hover:text-white"
                title="Καθαρισμός επιλογής"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Selected single entity floating chip */}
          {tool !== "merge" && selectedSegmentsList.length <= 1 && selectedSegmentObj && (() => {
            const ov = segmentOverrides[selectedSegmentObj.id];
            const info =
              ov?.articleCode === "__NONE__"
                ? null
                : getArticleDisplayInfo(ov?.boqItemId, ov?.articleCode);
            const layerInfo = getArticleDisplayInfo(
              mappings[selectedSegmentObj.layer]?.boqItemId,
              mappings[selectedSegmentObj.layer]?.articleCode
            );
            return (
              <div className="absolute left-3 top-3 z-20 flex max-w-[95%] flex-wrap items-center gap-2 rounded-xl border border-amber-400 bg-slate-900/95 px-3 py-1.5 text-xs text-white shadow-lg">
                <span
                  className="h-3 w-3 shrink-0 rounded-full border border-white/60"
                  style={{
                    backgroundColor:
                      selectedSegmentObj.entityColor ||
                      dxf?.layerMap[selectedSegmentObj.layer]?.color ||
                      "#f59e0b",
                  }}
                />
                <span className="font-bold">
                  {ov?.label ?? selectedSegmentObj.label}
                </span>
                <span className="font-mono text-[11px] text-slate-300">[{selectedSegmentObj.layer}]</span>
                {selectedSegmentObj.is3D && (
                  <span className="rounded bg-purple-500/35 px-1.5 py-0.5 font-mono text-[10px] font-bold text-purple-200">
                    3D
                  </span>
                )}
                {selectedSegmentObj.mergedFromIds && (
                  <span className="rounded bg-emerald-500/30 px-1.5 py-0.5 text-[10px] font-bold text-emerald-200">
                    Συγχ. {selectedSegmentObj.mergedFromIds.length}
                  </span>
                )}
                <span className="font-mono font-bold text-amber-300">
                  {selectedSegmentObj.kind === "area"
                    ? `${formatNumber(selectedSegmentObj.rawAreaM2)} m²`
                    : selectedSegmentObj.kind === "segment"
                      ? `${formatNumber(selectedSegmentObj.rawLengthM)} m`
                      : `${selectedSegmentObj.count} τεμ.`}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setArticlePickerTarget({ kind: "segment", segId: selectedSegmentObj.id })
                  }
                  className="inline-flex max-w-[300px] items-center gap-1.5 rounded-lg border border-slate-600 bg-slate-800 px-2.5 py-1 text-left text-[11px] font-medium text-white hover:border-amber-400 hover:bg-slate-700"
                  title={
                    info
                      ? `${info.code} — ${info.description}`
                      : layerInfo
                        ? `Από Layer: ${layerInfo.code} — ${layerInfo.description}`
                        : "Κλικ για επιλογή άρθρου με πλήρη περιγραφή"
                  }
                >
                  <Tag className="h-3 w-3 shrink-0 text-amber-300" />
                  <span className="truncate">
                    {ov?.articleCode === "__NONE__"
                      ? "Χωρίς άρθρο (εξαίρεση)"
                      : info
                        ? `${info.code} — ${info.description}`
                        : layerInfo
                          ? `Layer: ${layerInfo.code} — ${layerInfo.description}`
                          : "Επιλογή άρθρου..."}
                  </span>
                </button>
                {selectedSegmentObj.mergedFromIds && (
                  <button
                    type="button"
                    onClick={() => handleUnmergeSegment(selectedSegmentObj.id)}
                    className="inline-flex items-center gap-1 rounded bg-emerald-600/30 px-2 py-0.5 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-600/50"
                    title="Διαχωρισμός πίσω στα αρχικά τμήματα"
                  >
                    <Split className="h-3 w-3" />
                    Διαχωρισμός
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => focusCameraOnSegment(selectedSegmentObj)}
                  className="rounded bg-white/10 px-1.5 py-0.5 text-[11px] hover:bg-white/20"
                  title="Ζουμ στο τμήμα"
                >
                  Ζουμ
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedSegmentId(null);
                    setSelectedSegmentIds([]);
                  }}
                  className="text-slate-400 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })()}

          {/* Empty state overlay */}
          {!dxf && !bgImage && userShapes.length === 0 && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
              <div
                className={`pointer-events-auto max-w-sm rounded-xl border p-6 text-center ${
                  darkBlueprint
                    ? "border-slate-700 bg-slate-900/92 text-slate-100"
                    : "border-slate-200 bg-white/95 text-slate-900"
                }`}
              >
                <Layers className="mx-auto h-8 w-8 text-blue-400" />
                <h2 className="mt-3 text-sm font-bold">
                  Ανεβάστε ένα σχέδιο .DXF ή εικόνα κάτοψης
                </h2>
                <p className={`mt-1 text-xs ${darkBlueprint ? "text-slate-300" : "text-slate-600"}`}>
                  Ροδέλα για ζουμ · Σύρσιμο για μετακίνηση · Κλικ σε γραμμή για να δείτε αμέσως το Layer & μήκος.
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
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

          {/* Classic AutoCAD Model Space Status Bar (zero-rerender live X,Y) */}
          <div
            className={`pointer-events-none absolute bottom-0 left-0 right-0 flex items-center justify-between gap-2 border-t px-3 py-1 text-[10.5px] font-mono ${
              darkBlueprint
                ? "border-slate-700/80 bg-[#161b22]/95 text-slate-300"
                : "border-slate-300 bg-slate-100/95 text-slate-700"
            }`}
          >
            <span className="truncate">
              {tool === "select" && "MODEL · Κλικ = επιλογή · Σύρσιμο = pan · Ροδέλα = zoom"}
              {tool === "merge" && "ΕΝΩΣΗ · Κάντε κλικ στα τμήματα προς ένωση"}
              {(tool === "polyline" || tool === "polygon") &&
                "DRAW · Κλικ = κορυφή · Διπλό/Δεξί κλικ ή Enter = τέλος · Esc = ακύρωση"}
              {tool === "point" && "POINT · Κλικ = προσθήκη σημείου μέτρησης"}
              {tool === "calibrate" && "SCALE · Επιλέξτε 2 σημεία γνωστής απόστασης"}
            </span>
            <div className="flex shrink-0 items-center gap-3 tabular-nums">
              {dxf && (
                <span className="hidden sm:inline opacity-80">
                  {dxf.entities.length} στοιχεία
                </span>
              )}
              <span className="hidden md:inline opacity-80">
                {Math.round(camera.zoom * 10) / 10}x
              </span>
              <span className={snapEnabled ? "text-emerald-400 font-bold" : "opacity-45"}>
                OSNAP
              </span>
              <span className={lightMode ? "text-amber-400 font-bold" : "opacity-45"}>
                {lightMode ? "LIGHT" : "HD"}
              </span>
              <span
                ref={cursorCoordsElRef}
                className={`min-w-[116px] text-right font-semibold ${
                  darkBlueprint ? "text-sky-300" : "text-blue-900"
                }`}
              >
                0.00, 0.00 m
              </span>
            </div>
          </div>
        </div>

        {/* RIGHT: Persistent Side Inspector Panel (always visible next to the drawing!) */}
        <aside className="flex w-full flex-col border-t border-slate-200 bg-white lg:w-[390px] xl:w-[430px] lg:shrink-0 lg:border-l lg:border-t-0">
          {/* Inspector Sub-Tabs */}
          <div className="grid grid-cols-3 border-b border-slate-200 bg-slate-50 text-xs font-semibold shrink-0">
            <button
              type="button"
              onClick={() => setSideTab("layers")}
              className={`flex items-center justify-center gap-1.5 border-b-2 px-2 py-2.5 transition-colors ${
                sideTab === "layers"
                  ? "border-blue-800 bg-white text-blue-900"
                  : "border-transparent text-slate-600 hover:text-slate-900"
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              <span>Layers ({allLayerNames.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setSideTab("segments")}
              className={`flex items-center justify-center gap-1.5 border-b-2 px-2 py-2.5 transition-colors ${
                sideTab === "segments"
                  ? "border-blue-800 bg-white text-blue-900"
                  : "border-transparent text-slate-600 hover:text-slate-900"
              }`}
            >
              <ListChecks className="h-3.5 w-3.5" />
              <span>Τμήματα ({allSegmentsFlat.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setSideTab("settings")}
              className={`flex items-center justify-center gap-1.5 border-b-2 px-2 py-2.5 transition-colors ${
                sideTab === "settings"
                  ? "border-blue-800 bg-white text-blue-900"
                  : "border-transparent text-slate-600 hover:text-slate-900"
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Κόμβοι</span>
            </button>
          </div>

          {/* Scrollable Body of Inspector */}
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {/* TAB 1: LAYERS */}
            {sideTab === "layers" && (
              <div className="space-y-2.5">
                <div className="flex items-center gap-1.5">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={layerSearch}
                      onChange={(e) => setLayerSearch(e.target.value)}
                      placeholder="Αναζήτηση layer..."
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-2 text-xs focus:border-blue-800 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setAllLayersVisibility(true)}
                    className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                    title="Εμφάνιση όλων των layers"
                  >
                    <Eye className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setAllLayersVisibility(false)}
                    className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                    title="Απόκρυψη όλων των layers"
                  >
                    <EyeOff className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-1 text-[11px]">
                  <div className="flex gap-1">
                    {[
                      { id: "all" as const, label: "Όλα" },
                      { id: "enabled" as const, label: "Ενεργά" },
                      { id: "mapped" as const, label: "Με Α.Τ." },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setLayerFilterMode(f.id)}
                        className={`rounded-md px-2 py-0.5 font-semibold ${
                          layerFilterMode === f.id
                            ? "bg-slate-900 text-white"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  {selectedLayer && (
                    <button
                      type="button"
                      onClick={() => setSelectedLayer(null)}
                      className="font-semibold text-blue-800 hover:underline"
                    >
                      Καθαρισμός εστίασης
                    </button>
                  )}
                </div>

                {/* Add custom sketch layer */}
                <div className="flex gap-1">
                  <input
                    type="text"
                    value={newCustomLayerName}
                    onChange={(e) => setNewCustomLayerName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleAddCustomLayer();
                    }}
                    placeholder="+ Νέο layer σχεδίασης..."
                    className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs focus:border-blue-800 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomLayer}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>

                {filteredLayerNames.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-400">
                    Δεν βρέθηκαν layers.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {filteredLayerNames.map((layerName) => {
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
                      const isSel = selectedLayer === layerName;
                      const isHidden = !!hiddenLayers[layerName];
                      const blockNames = Object.keys(info?.blockNames || {});

                      const layerArtInfo = getArticleDisplayInfo(m.boqItemId, m.articleCode);

                      return (
                        <div
                          key={layerName}
                          onMouseEnter={() => setHoveredLayer(layerName)}
                          onMouseLeave={() => setHoveredLayer((prev) => (prev === layerName ? null : prev))}
                          className={`rounded-lg border p-2.5 transition-colors ${
                            isSel
                              ? "border-amber-400 bg-amber-50/50"
                              : m.enabled
                                ? "border-slate-200 bg-white hover:border-slate-300"
                                : "border-slate-100 bg-slate-50 opacity-75"
                          }`}
                        >
                          {/* Row 1: Checkbox + Color + Name + Total + Eye */}
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setMappings((prev) => ({
                                    ...prev,
                                    [layerName]: { ...m, enabled: !m.enabled },
                                  }))
                                }
                                className="shrink-0 text-slate-500 hover:text-blue-800"
                              >
                                {m.enabled ? (
                                  <CheckSquare className="h-4 w-4 text-blue-800" />
                                ) : (
                                  <Square className="h-4 w-4" />
                                )}
                              </button>
                              <span
                                className="h-3 w-3 shrink-0 rounded-sm border border-slate-300"
                                style={{ backgroundColor: info?.color || "#38bdf8" }}
                              />
                              <button
                                type="button"
                                onClick={() => setSelectedLayer(isSel ? null : layerName)}
                                className="truncate font-mono text-xs font-bold text-slate-900 hover:text-blue-800"
                                title="Κλικ για εστίαση αυτού του layer"
                              >
                                {layerName}
                              </button>
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              <span className="font-mono text-xs font-bold text-slate-900 tabular-nums">
                                {formatNumber(totalVal)} {modeShort(m.mode)}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setHiddenLayers((prev) => ({ ...prev, [layerName]: !prev[layerName] }))
                                }
                                className="rounded p-0.5 text-slate-500 hover:bg-slate-200 hover:text-slate-900"
                              >
                                {isHidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                              </button>
                            </div>
                          </div>

                          {/* Row 2: Wide readable Article Picker button */}
                          <button
                            type="button"
                            onClick={() => setArticlePickerTarget({ kind: "layer", layerName })}
                            className={`mt-2 flex w-full items-start justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors ${
                              layerArtInfo
                                ? "border-blue-200 bg-blue-50/50 hover:border-blue-400"
                                : "border-slate-200 bg-slate-50 hover:border-blue-400 hover:bg-white"
                            }`}
                            title={
                              layerArtInfo
                                ? `${layerArtInfo.code} — ${layerArtInfo.description}`
                                : "Επιλογή άρθρου (Α.Τ.) με πλήρη εμφάνιση περιγραφής"
                            }
                          >
                            <div className="min-w-0 flex-1">
                              {layerArtInfo ? (
                                <>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                                      {layerArtInfo.code}
                                    </span>
                                    {layerArtInfo.unit && (
                                      <span className="font-mono text-[10px] font-semibold text-slate-600">
                                        ({layerArtInfo.unit})
                                      </span>
                                    )}
                                  </div>
                                  {layerArtInfo.description && (
                                    <p className="mt-1 line-clamp-2 whitespace-normal break-words text-[11px] leading-snug text-slate-700">
                                      {layerArtInfo.description}
                                    </p>
                                  )}
                                </>
                              ) : (
                                <span className="text-[11px] font-medium text-slate-500">
                                  — Σύνδεση με Άρθρο (Α.Τ.)...
                                </span>
                              )}
                            </div>
                            <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                          </button>

                          {/* Row 3: Mode chips + Quick segments link */}
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-1">
                            <div className="flex gap-1">
                              {(
                                [
                                  ["length", "μ.μ."],
                                  ["area", "m²"],
                                  ["volume", "m³"],
                                  ["count", "τεμ."],
                                ] as Array<[CadMeasureMode, string]>
                              ).map(([val, lbl]) => (
                                <button
                                  key={val}
                                  type="button"
                                  onClick={() =>
                                    setMappings((prev) => ({
                                      ...prev,
                                      [layerName]: { ...m, mode: val },
                                    }))
                                  }
                                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                    m.mode === val
                                      ? "bg-blue-800 text-white"
                                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                                  }`}
                                >
                                  {lbl}
                                </button>
                              ))}
                            </div>

                            <button
                              type="button"
                              onClick={() => {
                                setSelectedLayer(layerName);
                                setSideTab("segments");
                              }}
                              className="text-[11px] font-semibold text-blue-800 hover:underline"
                            >
                              {segs.length} τμήματα →
                            </button>
                          </div>

                          {/* Optional multipliers only when needed */}
                          {(m.mode === "volume" || m.mode === "area" || m.mode === "length") && (
                            <div className="mt-1.5 flex items-center gap-2 text-[11px] text-slate-600">
                              <label className="flex items-center gap-1">
                                <span>{m.mode === "length" ? "Συντ." : "Πλάτος/Συντ."}</span>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0.01"
                                  value={m.widthOrFactor}
                                  onChange={(e) =>
                                    setMappings((prev) => ({
                                      ...prev,
                                      [layerName]: {
                                        ...m,
                                        widthOrFactor: Math.max(0.01, Number(e.target.value) || 1),
                                      },
                                    }))
                                  }
                                  className="w-16 rounded border border-slate-200 px-1.5 py-0.5 text-right font-mono text-[11px]"
                                />
                              </label>
                              {m.mode === "volume" && (
                                <label className="flex items-center gap-1">
                                  <span>Ύψος/Βάθος</span>
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="0.01"
                                    value={m.heightOrDepth}
                                    onChange={(e) =>
                                      setMappings((prev) => ({
                                        ...prev,
                                        [layerName]: {
                                          ...m,
                                          heightOrDepth: Math.max(0.01, Number(e.target.value) || 1),
                                        },
                                      }))
                                    }
                                    className="w-16 rounded border border-slate-200 px-1.5 py-0.5 text-right font-mono text-[11px]"
                                  />
                                </label>
                              )}
                            </div>
                          )}

                          {blockNames.length > 1 && (
                            <select
                              value={m.blockFilter || "ALL"}
                              onChange={(e) =>
                                setMappings((prev) => ({
                                  ...prev,
                                  [layerName]: { ...m, blockFilter: e.target.value },
                                }))
                              }
                              className="mt-1.5 w-full rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] text-slate-700"
                            >
                              <option value="ALL">Όλα τα blocks ({info?.insertCount})</option>
                              {blockNames.map((bn) => (
                                <option key={bn} value={bn}>
                                  {bn} ({info?.blockNames[bn]})
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: SEGMENTS */}
            {sideTab === "segments" && (
              <div className="space-y-2.5">
                <div className="flex items-center gap-1.5">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={segmentSearch}
                      onChange={(e) => setSegmentSearch(e.target.value)}
                      placeholder="Αναζήτηση κόμβων ή τμήματος..."
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-2 text-xs focus:border-blue-800 focus:bg-white focus:outline-none"
                    />
                  </div>
                  {selectedLayer && (
                    <button
                      type="button"
                      onClick={() => setSelectedLayer(null)}
                      className="rounded-lg border border-amber-300 bg-amber-50 px-2 py-1.5 text-[11px] font-semibold text-amber-900 whitespace-nowrap"
                    >
                      {selectedLayer} ×
                    </button>
                  )}
                </div>

                {/* Bulk Selection, Article Change & Smart Merge Toolbar */}
                <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const allIds = filteredSegments.map((s) => s.id);
                          const allPicked =
                            allIds.length > 0 && allIds.every((id) => selectedSegmentIds.includes(id));
                          if (allPicked) {
                            setSelectedSegmentIds([]);
                            setSelectedSegmentId(null);
                          } else {
                            setSelectedSegmentIds(allIds);
                            setSelectedSegmentId(allIds[0] || null);
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:border-blue-600 hover:text-blue-800"
                      >
                        <CheckSquare className="h-3 w-3" />
                        {filteredSegments.length > 0 &&
                        filteredSegments.every((s) => selectedSegmentIds.includes(s.id))
                          ? "Αποεπιλογή όλων"
                          : `Επιλογή όλων (${filteredSegments.length})`}
                      </button>
                      {selectedSegmentIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedSegmentIds([]);
                            setSelectedSegmentId(null);
                          }}
                          className="rounded px-1.5 py-1 text-[11px] font-medium text-slate-500 hover:bg-slate-200 hover:text-slate-800"
                        >
                          Καθαρισμός
                        </button>
                      )}
                    </div>
                    <span className="text-[10px] font-medium text-slate-500">
                      {selectedSegmentIds.length > 0
                        ? `${selectedSegmentIds.length} επιλεγμένα`
                        : "Shift+Κλικ στον καμβά"}
                    </span>
                  </div>

                  {selectedSegmentIds.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-200">
                      <button
                        type="button"
                        onClick={() =>
                          setArticlePickerTarget({
                            kind: "bulk-segments",
                            segIds: selectedSegmentsList.map((s) => s.id),
                          })
                        }
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-md bg-blue-800 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-blue-900 whitespace-nowrap"
                      >
                        <Tag className="h-3 w-3" />
                        Αλλαγή Άρθρου ({selectedSegmentsList.length})
                      </button>
                      {selectedSegmentsList.length >= 2 && (
                        <button
                          type="button"
                          onClick={handleMergeSelectedSegments}
                          className="inline-flex flex-1 items-center justify-center gap-1 rounded-md bg-emerald-700 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-800 whitespace-nowrap"
                          title="Συγχώνευση επιλεγμένων τμημάτων σε 1, κρατώντας μόνο αρχή, κόμβους σύνδεσης με άλλα τμήματα και τέλος"
                        >
                          <Combine className="h-3 w-3" />
                          Συγχώνευση ({selectedSegmentsList.length})
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {filteredSegments.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-400">
                    Δεν βρέθηκαν τμήματα.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {filteredSegments.slice(0, 300).map((seg) => {
                      const m = mappings[seg.layer];
                      const ov = segmentOverrides[seg.id] || {};
                      const eff = resolveEffectiveSegmentTarget(seg, m, ov);
                      const segEnabled = ov.enabled !== false && !eff.isExplicitlyNone;
                      const segSign = ov.sign ?? 1;
                      const qty = computeSegmentQty(seg, m);
                      const isSel = selectedSegmentId === seg.id || selectedSegmentIds.includes(seg.id);
                      const isMerged = Boolean(seg.mergedFromIds && seg.mergedFromIds.length > 0);
                      const isUserShape = !isMerged && seg.entityId.startsWith("usr-");
                      const segColor = seg.entityColor || dxf?.layerMap[seg.layer]?.color || "#38bdf8";
                      const segCustomArtInfo = eff.hasCustomArticle
                        ? getArticleDisplayInfo(ov.boqItemId, ov.articleCode)
                        : null;
                      const segLayerArtInfo = getArticleDisplayInfo(m?.boqItemId, m?.articleCode);

                      return (
                        <div
                          key={seg.id}
                          onMouseEnter={() => setHoveredSegmentId(seg.id)}
                          onMouseLeave={() => setHoveredSegmentId((p) => (p === seg.id ? null : p))}
                          onClick={(e) => {
                            if (e.shiftKey || e.ctrlKey || e.metaKey) {
                              setSelectedSegmentIds((prev) => {
                                const exists = prev.includes(seg.id);
                                const next = exists ? prev.filter((x) => x !== seg.id) : [...prev, seg.id];
                                setSelectedSegmentId(next[next.length - 1] || null);
                                return next;
                              });
                            } else {
                              setSelectedSegmentId(seg.id);
                              setSelectedSegmentIds([seg.id]);
                              focusCameraOnSegment(seg);
                            }
                            setSelectedNodeId(null);
                          }}
                          className={`cursor-pointer rounded-lg border px-2 py-2 text-xs transition-colors ${
                            isSel
                              ? "border-amber-400 bg-amber-50 ring-1 ring-amber-300/60"
                              : eff.hasCustomArticle
                                ? "border-blue-300 bg-blue-50/40 hover:border-blue-400"
                                : segEnabled
                                  ? "border-slate-200 bg-white hover:border-blue-300"
                                  : "border-slate-100 bg-slate-50 opacity-55"
                          }`}
                        >
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedSegmentIds((prev) => {
                                  const exists = prev.includes(seg.id);
                                  const next = exists ? prev.filter((x) => x !== seg.id) : [...prev, seg.id];
                                  setSelectedSegmentId(next[next.length - 1] || null);
                                  return next;
                                });
                              }}
                              className={`shrink-0 rounded p-0.5 transition-colors ${
                                selectedSegmentIds.includes(seg.id)
                                  ? "text-amber-600"
                                  : "text-slate-300 hover:text-slate-600"
                              }`}
                              title="Επιλογή για μαζική αλλαγή άρθρου ή συγχώνευση"
                            >
                              {selectedSegmentIds.includes(seg.id) ? (
                                <CheckSquare className="h-3.5 w-3.5" />
                              ) : (
                                <Square className="h-3.5 w-3.5" />
                              )}
                            </button>
                            <input
                              type="checkbox"
                              checked={ov.enabled !== false}
                              title="Συμμετοχή στη μεταφορά προμέτρησης"
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) =>
                                setSegmentOverrides((prev) => ({
                                  ...prev,
                                  [seg.id]: { ...ov, enabled: e.target.checked },
                                }))
                              }
                              className="h-3.5 w-3.5 shrink-0 rounded border-slate-300"
                            />
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full border border-slate-400/60"
                              style={{ backgroundColor: segColor }}
                              title="Χρώμα γραμμής στο σχέδιο"
                            />
                            <div className="min-w-0 flex-1" onClick={(e) => e.stopPropagation()}>
                              <div className="flex items-center gap-1">
                                <input
                                  type="text"
                                  value={ov.label ?? seg.label}
                                  onChange={(e) =>
                                    setSegmentOverrides((prev) => ({
                                      ...prev,
                                      [seg.id]: { ...ov, label: e.target.value },
                                    }))
                                  }
                                  className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 py-0.5 text-xs font-semibold text-slate-900 hover:border-slate-200 focus:border-blue-800 focus:bg-white focus:outline-none"
                                />
                                {seg.is3D && (
                                  <span className="shrink-0 rounded bg-purple-100 px-1 py-0.5 font-mono text-[9px] font-bold text-purple-800">
                                    3D
                                  </span>
                                )}
                                {isMerged && (
                                  <span className="shrink-0 rounded bg-emerald-100 px-1 py-0.5 text-[9px] font-bold text-emerald-800">
                                    Συγχ. {seg.mergedFromIds?.length}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 px-1 font-mono text-[10px] text-slate-400 truncate">
                                <span className="truncate">{seg.layer}</span>
                                {eff.hasCustomArticle && (
                                  <span className="shrink-0 rounded bg-blue-100 px-1 font-sans text-[9px] font-bold text-blue-800">
                                    Ιδιαίτερο Α.Τ.
                                  </span>
                                )}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSegmentOverrides((prev) => ({
                                  ...prev,
                                  [seg.id]: { ...ov, sign: segSign === 1 ? -1 : 1 },
                                }));
                              }}
                              className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-bold ${
                                segSign === 1 ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"
                              }`}
                            >
                              {segSign === 1 ? "+" : "-"}
                            </button>
                            <span className="shrink-0 font-mono text-[11px] font-bold text-slate-900 tabular-nums">
                              {formatNumber(Math.abs(qty))} {modeShort(eff.mode)}
                            </span>
                            {isMerged && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleUnmergeSegment(seg.id);
                                }}
                                className="rounded bg-emerald-50 p-1 text-emerald-700 hover:bg-emerald-100"
                                title="Διαχωρισμός πίσω στα επιμέρους τμήματα"
                              >
                                <Split className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {isUserShape && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setUserShapes((prev) => prev.filter((u) => u.id !== seg.entityId));
                                }}
                                className="text-slate-400 hover:text-red-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>

                          {/* Per-segment article picker button (full readable text in modal!) */}
                          <div className="mt-1.5 flex items-center gap-1 pl-6" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => setArticlePickerTarget({ kind: "segment", segId: seg.id })}
                              className={`flex min-w-0 flex-1 items-start justify-between gap-1.5 rounded border px-2 py-1.5 text-left text-[10.5px] transition-colors ${
                                eff.hasCustomArticle
                                  ? "border-blue-300 bg-white text-blue-950 hover:border-blue-500"
                                  : eff.isExplicitlyNone
                                    ? "border-red-200 bg-red-50 text-red-700 hover:border-red-400"
                                    : "border-slate-200 bg-slate-50 text-slate-600 hover:border-blue-400 hover:bg-white"
                              }`}
                              title={
                                segCustomArtInfo
                                  ? `${segCustomArtInfo.code} — ${segCustomArtInfo.description}`
                                  : segLayerArtInfo
                                    ? `Από Layer: ${segLayerArtInfo.code} — ${segLayerArtInfo.description}`
                                    : "Κλικ για επιλογή άρθρου με πλήρη περιγραφή"
                              }
                            >
                              <div className="min-w-0 flex-1">
                                {eff.isExplicitlyNone ? (
                                  <span className="font-semibold">✕ Εξαίρεση (χωρίς άρθρο)</span>
                                ) : segCustomArtInfo ? (
                                  <>
                                    <span className="font-mono font-bold text-blue-900">
                                      {segCustomArtInfo.code}
                                    </span>
                                    {segCustomArtInfo.description && (
                                      <p className="line-clamp-2 whitespace-normal break-words text-[10.5px] leading-snug text-slate-700">
                                        {segCustomArtInfo.description}
                                      </p>
                                    )}
                                  </>
                                ) : segLayerArtInfo ? (
                                  <>
                                    <span className="font-medium text-slate-500">
                                      ↳ Layer: <strong className="font-mono text-slate-700">{segLayerArtInfo.code}</strong>
                                    </span>
                                    {segLayerArtInfo.description && (
                                      <p className="line-clamp-1 whitespace-normal break-words text-[10px] text-slate-500">
                                        {segLayerArtInfo.description}
                                      </p>
                                    )}
                                  </>
                                ) : (
                                  <span>↳ Από Layer (χωρίς Α.Τ.) — κλικ για αλλαγή</span>
                                )}
                              </div>
                              <ChevronRight className="mt-0.5 h-3 w-3 shrink-0 text-slate-400" />
                            </button>
                            {eff.hasCustomArticle && (
                              <select
                                value={eff.mode}
                                onChange={(e) =>
                                  setSegmentOverrides((prev) => ({
                                    ...prev,
                                    [seg.id]: { ...ov, mode: e.target.value as CadMeasureMode },
                                  }))
                                }
                                className="rounded border border-blue-200 bg-white px-1 py-1 text-[10px] font-bold text-blue-900"
                                title="Μονάδα μέτρησης για αυτό το τμήμα"
                              >
                                <option value="length">μ.μ.</option>
                                <option value="area">m²</option>
                                <option value="volume">m³</option>
                                <option value="count">τεμ.</option>
                              </select>
                            )}
                          </div>
                        </div>
                      );
                    })}
                    {filteredSegments.length > 300 && (
                      <div className="py-2 text-center text-[11px] text-slate-400">
                        Εμφανίζονται τα πρώτα 300 από {filteredSegments.length} — φιλτράρετε ανά Layer ή αναζήτηση.
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: ΚΟΜΒΟΙ, NUMBERING & TRANSFER SETTINGS */}
            {sideTab === "settings" && (
              <div className="space-y-4 text-xs">
                {/* Node source switcher */}
                <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-2.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sky-950 flex items-center gap-1.5">
                      <CircleDot className="h-3.5 w-3.5 text-sky-700" />
                      <span>Κόμβοι Polyline / 3D Polyline</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setNodeModalOpen(true)}
                      className="rounded bg-sky-700 px-2 py-0.5 text-[10.5px] font-semibold text-white hover:bg-sky-800"
                    >
                      Οδηγός
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => setNodeNamingMode("auto-vertices")}
                      className={`rounded-md px-2 py-1 text-[11px] font-bold ${
                        nodeNamingMode === "auto-vertices"
                          ? "bg-sky-700 text-white"
                          : "bg-white text-slate-700 border border-slate-200"
                      }`}
                    >
                      Vertices αυτόματα
                    </button>
                    <button
                      type="button"
                      onClick={() => setNodeNamingMode("dxf-text")}
                      className={`rounded-md px-2 py-1 text-[11px] font-bold ${
                        nodeNamingMode === "dxf-text"
                          ? "bg-sky-700 text-white"
                          : "bg-white text-slate-700 border border-slate-200"
                      }`}
                    >
                      Κείμενα DXF
                    </button>
                  </div>

                  {nodeNamingMode === "auto-vertices" && (
                    <div className="space-y-2 pt-1">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700">
                          Πρόθεμα κόμβων (π.χ. N, K, M...)
                        </label>
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          {NODE_PREFIX_PRESETS.slice(0, 7).map((p) => (
                            <button
                              key={p}
                              type="button"
                              onClick={() => {
                                setNodePrefix(p);
                                setNodeCustomLabels({});
                              }}
                              className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold ${
                                nodePrefix === p
                                  ? "bg-slate-900 text-white"
                                  : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-100"
                              }`}
                            >
                              {p}1
                            </button>
                          ))}
                          <input
                            type="text"
                            value={nodePrefix}
                            onChange={(e) => {
                              setNodePrefix(e.target.value);
                              setNodeCustomLabels({});
                            }}
                            placeholder="Άλλο..."
                            className="w-16 rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[11px] font-bold"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <label className="block">
                          <span className="text-[11px] font-semibold text-slate-700">Αρχικός αρ.</span>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={nodeStartNumber}
                            onChange={(e) => {
                              setNodeStartNumber(Math.max(0, parseInt(e.target.value, 10) || 1));
                              setNodeCustomLabels({});
                            }}
                            className="mt-0.5 w-full rounded border border-slate-200 bg-white px-2 py-1 font-mono font-semibold"
                          />
                        </label>
                        <label className="block">
                          <span className="text-[11px] font-semibold text-slate-700">Σειρά</span>
                          <select
                            value={nodeOrderMode}
                            onChange={(e) => {
                              setNodeOrderMode(e.target.value as NodeOrderMode);
                              setNodeCustomLabels({});
                            }}
                            className="mt-0.5 w-full rounded border border-slate-200 bg-white px-1.5 py-1 font-semibold"
                          >
                            <option value="file">Σχεδίασης</option>
                            <option value="x">Αριστερά → Δεξιά</option>
                            <option value="y">Πάνω → Κάτω</option>
                          </select>
                        </label>
                      </div>

                      <label className="flex cursor-pointer items-center gap-2 text-[11px] font-medium text-slate-700">
                        <input
                          type="checkbox"
                          checked={splitAllVertices}
                          onChange={(e) => setSplitAllVertices(e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-sky-700"
                        />
                        <span>Σπάσιμο Polyline σε κάθε vertex</span>
                      </label>
                      <label className="flex cursor-pointer items-center gap-2 text-[11px] font-medium text-slate-700">
                        <input
                          type="checkbox"
                          checked={nodeIncludeClosed}
                          onChange={(e) => setNodeIncludeClosed(e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-sky-700"
                        />
                        <span>Κόμβοι και στα κλειστά πολύγωνα</span>
                      </label>

                      {deletedNodeKeys.length > 0 && (
                        <button
                          type="button"
                          onClick={handleRestoreDeletedNodes}
                          className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>Επαναφορά διαγραμμένων κόμβων ({deletedNodeKeys.length})</span>
                        </button>
                      )}

                      {Object.keys(nodeCustomLabels).length > 0 && (
                        <button
                          type="button"
                          onClick={() => setNodeCustomLabels({})}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-800 hover:underline"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>Επαναφορά αυτόματης αρίθμησης</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Node List Editor */}
                {nodeNamingMode === "auto-vertices" && autoNodes.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-800">Λίστα Κόμβων ({autoNodes.length})</span>
                      <input
                        type="text"
                        value={nodeSearch}
                        onChange={(e) => setNodeSearch(e.target.value)}
                        placeholder="Αναζήτηση..."
                        className="w-28 rounded border border-slate-200 px-2 py-0.5 text-[11px]"
                      />
                    </div>
                    <div className="max-h-52 space-y-1 overflow-y-auto pr-0.5">
                      {filteredNodes.slice(0, 200).map((nd) => {
                        const isNodeSel = selectedNodeId === nd.id;
                        return (
                          <div
                            key={nd.id}
                            onClick={() => {
                              setSelectedNodeId(nd.id);
                              setSelectedSegmentId(null);
                              focusCameraOnNode(nd);
                            }}
                            className={`flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 ${
                              isNodeSel
                                ? "border-sky-400 bg-sky-50"
                                : "border-slate-200 bg-white hover:border-sky-300"
                            }`}
                          >
                            <span
                              className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                                nd.is3D ? "bg-purple-500" : "bg-sky-500"
                              }`}
                            />
                            <input
                              type="text"
                              value={nd.label}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) =>
                                setNodeCustomLabels((prev) => ({
                                  ...prev,
                                  [nd.id]: e.target.value,
                                }))
                              }
                              className="w-16 rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[11px] font-bold text-slate-900 focus:border-sky-600 focus:outline-none"
                            />
                            <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-slate-400">
                              {nd.layers[0]}
                              {nd.is3D && nd.z !== undefined
                                ? ` · Z=${(nd.z * UNIT_SCALE_TO_METERS[unit]).toFixed(2)}`
                                : ""}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRenumberFromNode(nd.id);
                              }}
                              className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-sky-100 hover:text-sky-900"
                              title="Επαναρίθμηση από αυτόν τον κόμβο και μετά"
                            >
                              Από εδώ
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteNode(nd.id);
                              }}
                              className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                              title="Διαγραφή κόμβου και αυτόματη επαναρίθμηση"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {nodeNamingMode === "dxf-text" && (
                  <div className="space-y-3">
                    <div>
                      <label className="block font-semibold text-slate-700">Ακτίνα αναζήτησης κόμβου (m)</label>
                      <input
                        type="number"
                        min="0.2"
                        step="0.5"
                        value={nodeSearchRadiusM}
                        onChange={(e) => setNodeSearchRadiusM(Math.max(0.2, Number(e.target.value) || 5))}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700">Layer ετικετών / κόμβων</label>
                      <select
                        value={labelLayerFilter}
                        onChange={(e) => setLabelLayerFilter(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold"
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
                  </div>
                )}

                <div className="border-t border-slate-200 pt-3">
                  <label className="block font-semibold text-slate-700">Μεταφορά σε φάση</label>
                  <select
                    value={targetPhase}
                    onChange={(e) => setTargetPhase(e.target.value as "prometrisi" | "epimetrisi")}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold"
                  >
                    <option value="prometrisi">Προμέτρηση (Μελέτη)</option>
                    <option value="epimetrisi">Επιμέτρηση (Κατασκευή)</option>
                  </select>
                </div>

                <div className="space-y-2 border-t border-slate-200 pt-3">
                  <label className="flex cursor-pointer items-center gap-2 font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={splitPolylineAtNodes}
                      onChange={(e) => setSplitPolylineAtNodes(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-blue-800"
                    />
                    <span>Σπάσιμο Polyline ανά κόμβο</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={replaceExistingCadRows}
                      onChange={(e) => setReplaceExistingCadRows(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-blue-800"
                    />
                    <span>Αντικατάσταση παλιών CAD γραμμών</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={groupBlocksByType}
                      onChange={(e) => setGroupBlocksByType(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-blue-800"
                    />
                    <span>Ομαδοποίηση όμοιων Blocks</span>
                  </label>
                </div>
              </div>
            )}
          </div>

          {/* Sticky Bottom Transfer Bar (always accessible!) */}
          <div className="border-t border-slate-200 bg-slate-50 p-3 shrink-0">
            <button
              type="button"
              onClick={handleTransferToTakeoffs}
              disabled={totalSelectedSegments === 0}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ArrowRightCircle className="h-4 w-4" />
              <span>
                Μεταφορά ({totalSelectedSegments} τμήματα / {targetArticlesCount} άρθρα)
              </span>
            </button>
          </div>
        </aside>
      </div>

      {/* 2-Point Scale Calibration Modal */}
      {calibModalOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-sm space-y-4 rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="text-base font-bold text-slate-900">Ορισμός Κλίμακας Υποβάθρου</h3>
            <p className="text-xs text-slate-600">
              Εισάγετε την πραγματική απόσταση σε <strong>μέτρα (m)</strong> ανάμεσα στα 2 σημεία που επιλέξατε.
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
                Εφαρμογή
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Node Naming Prompt Modal (auto-opens after DXF import with Polylines / 3D Polylines) */}
      {nodeModalOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-md space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
                  <CircleDot className="h-5 w-5 text-sky-700" />
                  <span>Ονομασία Κόμβων (Vertices)</span>
                </h3>
                <p className="mt-1 text-xs text-slate-600">
                  Πώς θέλετε να ονομαστούν οι κόμβοι που μπαίνουν σε κάθε vertex των Polyline &amp; 3D Polyline;
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNodeModalOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700">Επιλέξτε πρόθεμα (π.χ. N, K, M...)</label>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {["N", "K", "M", "P", "Φ", "Τ", "S"].map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => {
                        setNodeNamingMode("auto-vertices");
                        setNodePrefix(p);
                        setNodeCustomLabels({});
                      }}
                      className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-bold transition-colors ${
                        nodePrefix === p && nodeNamingMode === "auto-vertices"
                          ? "border-sky-700 bg-sky-700 text-white"
                          : "border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100"
                      }`}
                    >
                      {p}1
                    </button>
                  ))}
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <input
                    type="text"
                    value={nodePrefix}
                    onChange={(e) => {
                      setNodeNamingMode("auto-vertices");
                      setNodePrefix(e.target.value);
                      setNodeCustomLabels({});
                    }}
                    placeholder="Άλλο πρόθεμα (π.χ. ΚΟΜΒ-)"
                    className="flex-1 rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-xs font-bold focus:border-sky-700 focus:outline-none"
                  />
                  <label className="flex items-center gap-1.5 whitespace-nowrap">
                    <span className="font-semibold text-slate-600">Από το:</span>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={nodeStartNumber}
                      onChange={(e) => {
                        setNodeStartNumber(Math.max(0, parseInt(e.target.value, 10) || 1));
                        setNodeCustomLabels({});
                      }}
                      className="w-20 rounded-lg border border-slate-200 px-2 py-1.5 font-mono text-xs font-bold focus:border-sky-700 focus:outline-none"
                    />
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="block">
                  <span className="font-semibold text-slate-700">Σειρά αρίθμησης</span>
                  <select
                    value={nodeOrderMode}
                    onChange={(e) => {
                      setNodeOrderMode(e.target.value as NodeOrderMode);
                      setNodeCustomLabels({});
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold"
                  >
                    <option value="file">Κατά σειρά σχεδίασης</option>
                    <option value="x">Αριστερά → Δεξιά (X)</option>
                    <option value="y">Πάνω → Κάτω (Y)</option>
                  </select>
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-700">Εμβέλεια Layers</span>
                  <select
                    value={nodeScopeLayer}
                    onChange={(e) => {
                      setNodeScopeLayer(e.target.value);
                      setNodeCustomLabels({});
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold"
                  >
                    <option value="ALL">Όλα τα Layers</option>
                    {allLayerNames.map((ln) => (
                      <option key={ln} value={ln}>
                        {ln}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="space-y-1.5 pt-1">
                <label className="flex cursor-pointer items-center gap-2 font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={splitAllVertices}
                    onChange={(e) => setSplitAllVertices(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-sky-700"
                  />
                  <span>Σπάσιμο Polyline σε ξεχωριστά τμήματα σε κάθε vertex</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={nodeIncludeClosed}
                    onChange={(e) => setNodeIncludeClosed(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-sky-700"
                  />
                  <span>Βάλε κόμβους και στις γωνίες κλειστών πολυγώνων</span>
                </label>
              </div>

              <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 font-mono text-[11px] text-sky-950">
                <div>
                  Προεπισκόπηση: <strong>{nodePrefix || "N"}{nodeStartNumber}</strong> →{" "}
                  <strong>{nodePrefix || "N"}{nodeStartNumber + 1}</strong> →{" "}
                  <strong>{nodePrefix || "N"}{nodeStartNumber + 2}</strong>
                  {autoNodes.length > 0 && (
                    <span className="text-sky-700"> ({autoNodes.length} κόμβοι βρέθηκαν)</span>
                  )}
                </div>
                <div className="mt-0.5 text-[10.5px] text-sky-800">
                  Τμήματα: {nodePrefix || "N"}{nodeStartNumber}-{nodePrefix || "N"}{nodeStartNumber + 1},{" "}
                  {nodePrefix || "N"}{nodeStartNumber + 1}-{nodePrefix || "N"}{nodeStartNumber + 2}...
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setNodeNamingMode("dxf-text");
                  setNodeModalOpen(false);
                }}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Χρήση κειμένων DXF
              </button>
              <button
                type="button"
                onClick={() => {
                  setNodeNamingMode("auto-vertices");
                  setShowNodeMarkers(true);
                  setNodeModalOpen(false);
                  setStatusMessage(
                    `Εφαρμόστηκαν κόμβοι ${nodePrefix || "N"}${nodeStartNumber}... (${autoNodes.length} κόμβοι). Κάντε κλικ σε οποιονδήποτε κόμβο για μετονομασία.`
                  );
                }}
                className="rounded-lg bg-sky-700 px-4 py-1.5 text-xs font-bold text-white hover:bg-sky-800"
              >
                Εφαρμογή Κόμβων
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Roomy Full-Text Article Picker Modal */}
      <ArticlePickerModal
        open={articlePickerTarget !== null}
        onClose={() => setArticlePickerTarget(null)}
        title={
          articlePickerTarget?.kind === "layer"
            ? `Επιλογή Άρθρου για Layer «${articlePickerTarget.layerName}»`
            : articlePickerTarget?.kind === "bulk-segments"
              ? `Μαζική Αλλαγή Άρθρου (${articlePickerTarget.segIds.length} τμήματα)`
              : "Επιλογή Άρθρου για Τμήμα"
        }
        subtitle={
          articlePickerTarget?.kind === "layer"
            ? "Η αλλαγή εφαρμόζεται σε όλα τα τμήματα του Layer (όσα δεν έχουν ιδιαίτερο άρθρο)."
            : articlePickerTarget?.kind === "bulk-segments"
              ? "Όλα τα επιλεγμένα τμήματα θα μετακινηθούν ταυτόχρονα στο άρθρο που θα διαλέξετε."
              : articlePickerTarget?.kind === "segment"
                ? segmentOverrides[articlePickerTarget.segId]?.label ??
                  segmentByIdMap.get(articlePickerTarget.segId)?.label ??
                  ""
                : undefined
        }
        project={project}
        libraryArticles={libraryArticles}
        selectedBoqItemId={
          articlePickerTarget?.kind === "layer"
            ? mappings[articlePickerTarget.layerName]?.boqItemId
            : articlePickerTarget?.kind === "segment"
              ? segmentOverrides[articlePickerTarget.segId]?.boqItemId
              : undefined
        }
        selectedArticleCode={
          articlePickerTarget?.kind === "layer"
            ? mappings[articlePickerTarget.layerName]?.articleCode
            : articlePickerTarget?.kind === "segment"
              ? segmentOverrides[articlePickerTarget.segId]?.articleCode
              : undefined
        }
        allowInheritLayer={
          articlePickerTarget?.kind === "segment" ||
          articlePickerTarget?.kind === "bulk-segments"
        }
        allowUnassigned={true}
        unassignedLabel={
          articlePickerTarget?.kind === "layer"
            ? "Αποσύνδεση άρθρου από το Layer"
            : "Εξαίρεση (χωρίς άρθρο)"
        }
        onSelect={handleApplyArticlePickerSelection}
      />
    </div>
  );
};
