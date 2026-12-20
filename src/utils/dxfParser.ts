import type { CadMeasureMode, CadUnit } from "../types/publicWorks";

export interface Pt2D {
  x: number;
  y: number;
}

export interface PolyVertex {
  x: number;
  y: number;
  bulge?: number;
}

export interface DxfBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export type DxfEntity =
  | {
      id: string;
      kind: "LINE";
      layer: string;
      color?: string;
      start: Pt2D;
      end: Pt2D;
      length: number;
    }
  | {
      id: string;
      kind: "LWPOLYLINE" | "POLYLINE";
      layer: string;
      color?: string;
      vertices: PolyVertex[];
      points: Pt2D[];
      closed: boolean;
      length: number;
      area: number;
      centroid: Pt2D;
    }
  | {
      id: string;
      kind: "CIRCLE";
      layer: string;
      color?: string;
      center: Pt2D;
      radius: number;
      points: Pt2D[];
      length: number;
      area: number;
    }
  | {
      id: string;
      kind: "ARC";
      layer: string;
      color?: string;
      center: Pt2D;
      radius: number;
      startAngleDeg: number;
      endAngleDeg: number;
      points: Pt2D[];
      length: number;
    }
  | {
      id: string;
      kind: "ELLIPSE";
      layer: string;
      color?: string;
      center: Pt2D;
      points: Pt2D[];
      closed: boolean;
      length: number;
      area: number;
      centroid: Pt2D;
    }
  | {
      id: string;
      kind: "SPLINE";
      layer: string;
      color?: string;
      points: Pt2D[];
      closed: boolean;
      length: number;
      area: number;
      centroid: Pt2D;
    }
  | {
      id: string;
      kind: "HATCH";
      layer: string;
      color?: string;
      loops: Pt2D[][];
      area: number;
      centroid: Pt2D;
    }
  | {
      id: string;
      kind: "INSERT";
      layer: string;
      color?: string;
      blockName: string;
      position: Pt2D;
      scaleX: number;
      scaleY: number;
      rotationDeg: number;
      attribs: Array<{ tag: string; text: string; position: Pt2D }>;
    }
  | {
      id: string;
      kind: "POINT";
      layer: string;
      color?: string;
      position: Pt2D;
    }
  | {
      id: string;
      kind: "TEXT";
      layer: string;
      color?: string;
      text: string;
      position: Pt2D;
      height: number;
      rotationDeg: number;
    };

export interface DxfLayerInfo {
  name: string;
  color: string;
  isOff: boolean;
  entityCount: number;
  lineCount: number;
  polylineCount: number;
  closedAreaCount: number;
  hatchCount: number;
  insertCount: number;
  pointCount: number;
  textCount: number;
  blockNames: Record<string, number>;
  suggestedMode: CadMeasureMode;
  isAnnotationOnly: boolean;
}

export interface DxfBlockDef {
  name: string;
  basePoint: Pt2D;
  entities: DxfEntity[];
}

export interface DxfLabelAnchor {
  id: string;
  text: string;
  position: Pt2D;
  layer: string;
  source: "TEXT" | "ATTRIB";
}

export interface ParsedDxf {
  fileName: string;
  detectedUnit: CadUnit;
  layers: DxfLayerInfo[];
  layerMap: Record<string, DxfLayerInfo>;
  entities: DxfEntity[];
  blocks: Record<string, DxfBlockDef>;
  labels: DxfLabelAnchor[];
  bounds: DxfBounds;
}

export interface CadSegment {
  id: string;
  entityId: string;
  layer: string;
  kind: "segment" | "area" | "block" | "point";
  label: string;
  autoLabel: string;
  blockName?: string;
  startNode?: string;
  endNode?: string;
  rawLengthM: number;
  rawAreaM2: number;
  count: number;
  points: Pt2D[];
  isClosed: boolean;
  anchor: Pt2D;
}

export interface CadUserShape {
  id: string;
  layer: string;
  kind: "polyline" | "polygon" | "point";
  label: string;
  points: Pt2D[];
}

export const UNIT_SCALE_TO_METERS: Record<CadUnit, number> = {
  m: 1,
  cm: 0.01,
  mm: 0.001,
};

// Classic AutoCAD Color Index (ACI) subset + readable fallback colors
const ACI_COLORS: Record<number, string> = {
  1: "#ef4444", // Red
  2: "#eab308", // Yellow
  3: "#22c55e", // Green
  4: "#06b6d4", // Cyan
  5: "#3b82f6", // Blue
  6: "#d946ef", // Magenta
  7: "#e2e8f0", // White/Light on dark canvas
  8: "#94a3b8", // Gray
  9: "#cbd5e1", // Light gray
  10: "#f87171",
  20: "#fb923c",
  30: "#f97316",
  40: "#f59e0b",
  50: "#facc15",
  60: "#a3e635",
  70: "#84cc16",
  80: "#4ade80",
  90: "#10b981",
  100: "#34d399",
  110: "#2dd4bf",
  120: "#14b8a6",
  130: "#22d3ee",
  140: "#38bdf8",
  150: "#0ea5e9",
  160: "#60a5fa",
  170: "#818cf8",
  180: "#a78bfa",
  190: "#c084fc",
  200: "#e879f9",
  210: "#f472b6",
  220: "#fb7185",
  230: "#fda4af",
  240: "#fca5a5",
  250: "#64748b",
  251: "#94a3b8",
  252: "#cbd5e1",
  253: "#e2e8f0",
  254: "#f1f5f9",
  255: "#f8fafc",
};

export function aciToHex(aci: number): string {
  const idx = Math.abs(Math.round(aci));
  if (ACI_COLORS[idx]) return ACI_COLORS[idx];
  const rounded = Math.round(idx / 10) * 10;
  if (ACI_COLORS[rounded]) return ACI_COLORS[rounded];
  const hue = (idx * 37) % 360;
  return `hsl(${hue}, 78%, 62%)`;
}

export function decodeDxfBuffer(buffer: ArrayBuffer): string {
  // Try strict UTF-8 first; Greek AutoCAD files saved in ANSI use Windows-1253
  try {
    const utf8 = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    return utf8;
  } catch {
    try {
      return new TextDecoder("windows-1253").decode(buffer);
    } catch {
      return new TextDecoder("iso-8859-7").decode(buffer);
    }
  }
}

export function cleanDxfText(raw: string): string {
  if (!raw) return "";
  let s = raw;
  // Convert AutoCAD \U+XXXX unicode escapes
  s = s.replace(/\\U\+([0-9A-Fa-f]{4})/g, (_m, hex) =>
    String.fromCharCode(parseInt(hex, 16))
  );
  // Convert standard AutoCAD special symbols
  s = s.replace(/%%[cC]/g, "Ø").replace(/%%[dD]/g, "°").replace(/%%[pP]/g, "±");
  s = s.replace(/%%[uUoO]/g, "");
  // Convert paragraph breaks
  s = s.replace(/\\P/g, " ");
  // Remove MTEXT formatting blocks like \fArial|b0|i0; \H1.5x; \C2; \W0.8; \S...;
  s = s.replace(/\\S([^;^#]*)[\^#]([^;]*);/g, "$1/$2");
  s = s.replace(/\\[A-Za-z][^;\\{}]*;/g, "");
  s = s.replace(/\\[LlOoKk]/g, "");
  s = s.replace(/\\~/g, " ");
  s = s.replace(/[{}]/g, "");
  return s.replace(/\s+/g, " ").trim();
}

export function distance2D(a: Pt2D, b: Pt2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function tessellateBulgeSegment(
  p1: Pt2D,
  p2: Pt2D,
  bulge: number,
  segmentsPerArc = 12
): { points: Pt2D[]; length: number; chordArea: number } {
  if (!bulge || Math.abs(bulge) < 1e-6) {
    return {
      points: [p2],
      length: distance2D(p1, p2),
      chordArea: 0,
    };
  }
  const chord = distance2D(p1, p2);
  if (chord < 1e-9) {
    return { points: [p2], length: 0, chordArea: 0 };
  }
  const theta = 4 * Math.atan(bulge); // signed included angle
  const sinHalf = Math.sin(Math.abs(theta) / 2);
  const radius = chord / (2 * sinHalf);
  const arcLen = Math.abs(theta) * radius;

  // Signed circular segment area added to shoelace polygon area
  const chordArea = 0.5 * radius * radius * (theta - Math.sin(theta));

  // Center of arc
  const mx = (p1.x + p2.x) / 2;
  const my = (p1.y + p2.y) / 2;
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const nx = -dy / chord;
  const ny = dx / chord;
  const d = radius * Math.cos(theta / 2) * (bulge >= 0 ? 1 : -1);
  const cx = mx + nx * d;
  const cy = my + ny * d;

  const startAngle = Math.atan2(p1.y - cy, p1.x - cx);
  const steps = Math.max(4, Math.ceil((Math.abs(theta) / (Math.PI / 2)) * segmentsPerArc));
  const pts: Pt2D[] = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const ang = startAngle + theta * t;
    pts.push({ x: cx + radius * Math.cos(ang), y: cy + radius * Math.sin(ang) });
  }
  pts[pts.length - 1] = p2;
  return { points: pts, length: arcLen, chordArea };
}

export function polygonSignedArea(points: Pt2D[]): number {
  if (points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const p1 = points[i];
    const p2 = points[(i + 1) % points.length];
    sum += p1.x * p2.y - p2.x * p1.y;
  }
  return sum / 2;
}

export function polygonCentroid(points: Pt2D[]): Pt2D {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length < 3) {
    const sx = points.reduce((a, p) => a + p.x, 0);
    const sy = points.reduce((a, p) => a + p.y, 0);
    return { x: sx / points.length, y: sy / points.length };
  }
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < points.length; i++) {
    const p1 = points[i];
    const p2 = points[(i + 1) % points.length];
    const cross = p1.x * p2.y - p2.x * p1.y;
    a += cross;
    cx += (p1.x + p2.x) * cross;
    cy += (p1.y + p2.y) * cross;
  }
  if (Math.abs(a) < 1e-9) {
    const sx = points.reduce((acc, p) => acc + p.x, 0);
    const sy = points.reduce((acc, p) => acc + p.y, 0);
    return { x: sx / points.length, y: sy / points.length };
  }
  return { x: cx / (3 * a), y: cy / (3 * a) };
}

export function pointInPolygon(pt: Pt2D, polygon: Pt2D[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function polylineLength(points: Pt2D[], closed = false): number {
  let len = 0;
  for (let i = 0; i < points.length - 1; i++) {
    len += distance2D(points[i], points[i + 1]);
  }
  if (closed && points.length > 2) {
    len += distance2D(points[points.length - 1], points[0]);
  }
  return len;
}

function buildVerticesMetrics(vertices: PolyVertex[], closed: boolean): {
  points: Pt2D[];
  length: number;
  area: number;
  centroid: Pt2D;
} {
  if (vertices.length === 0) {
    return { points: [], length: 0, area: 0, centroid: { x: 0, y: 0 } };
  }
  const points: Pt2D[] = [{ x: vertices[0].x, y: vertices[0].y }];
  let length = 0;
  let bulgeAreaSum = 0;
  const count = closed ? vertices.length : vertices.length - 1;
  for (let i = 0; i < count; i++) {
    const v1 = vertices[i];
    const v2 = vertices[(i + 1) % vertices.length];
    const seg = tessellateBulgeSegment(
      { x: v1.x, y: v1.y },
      { x: v2.x, y: v2.y },
      v1.bulge || 0
    );
    for (const p of seg.points) {
      points.push(p);
    }
    length += seg.length;
    bulgeAreaSum += seg.chordArea;
  }
  if (closed && points.length > 1) {
    points.pop(); // avoid duplicate closing point
  }
  const basePoints = vertices.map((v) => ({ x: v.x, y: v.y }));
  const rawSigned = polygonSignedArea(basePoints);
  const area = closed ? Math.abs(rawSigned + bulgeAreaSum) : 0;
  const centroid = polygonCentroid(points);
  return { points, length, area, centroid };
}

function sampleArcPoints(
  center: Pt2D,
  radius: number,
  startDeg: number,
  endDeg: number,
  steps = 28
): { points: Pt2D[]; length: number } {
  let sweep = endDeg - startDeg;
  while (sweep <= 0) sweep += 360;
  while (sweep > 360) sweep -= 360;
  const count = Math.max(8, Math.ceil((sweep / 360) * steps));
  const points: Pt2D[] = [];
  for (let i = 0; i <= count; i++) {
    const rad = ((startDeg + (sweep * i) / count) * Math.PI) / 180;
    points.push({ x: center.x + radius * Math.cos(rad), y: center.y + radius * Math.sin(rad) });
  }
  const length = (sweep * Math.PI * radius) / 180;
  return { points, length };
}

type DxfPair = { code: number; value: string };

function tokenizeDxf(text: string): DxfPair[] {
  const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const pairs: DxfPair[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i].trim());
    if (!Number.isFinite(code)) continue;
    pairs.push({ code, value: lines[i + 1].trim() });
  }
  return pairs;
}

function parseNum(v: string | undefined, fallback = 0): number {
  if (v === undefined) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function parseSingleEntity(
  type: string,
  pairs: DxfPair[],
  id: string
): { entity: DxfEntity | null; hasAttribs: boolean; isPaperSpace: boolean } {
  let layer = "0";
  let color: string | undefined;
  let isPaperSpace = false;
  let hasAttribs = false;

  for (const p of pairs) {
    if (p.code === 8) layer = p.value || "0";
    if (p.code === 62) {
      const c = parseInt(p.value, 10);
      if (Number.isFinite(c) && c > 0 && c < 256) color = aciToHex(c);
    }
    if (p.code === 67 && parseInt(p.value, 10) === 1) isPaperSpace = true;
    if (p.code === 66 && parseInt(p.value, 10) === 1) hasAttribs = true;
  }

  if (type === "LINE") {
    let x1 = 0, y1 = 0, x2 = 0, y2 = 0;
    for (const p of pairs) {
      if (p.code === 10) x1 = parseNum(p.value);
      else if (p.code === 20) y1 = parseNum(p.value);
      else if (p.code === 11) x2 = parseNum(p.value);
      else if (p.code === 21) y2 = parseNum(p.value);
    }
    const start = { x: x1, y: y1 };
    const end = { x: x2, y: y2 };
    return {
      entity: { id, kind: "LINE", layer, color, start, end, length: distance2D(start, end) },
      hasAttribs: false,
      isPaperSpace,
    };
  }

  if (type === "LWPOLYLINE") {
    let flags = 0;
    const vertices: PolyVertex[] = [];
    let current: PolyVertex | null = null;
    for (const p of pairs) {
      if (p.code === 70) flags = parseInt(p.value, 10) || 0;
      else if (p.code === 10) {
        if (current) vertices.push(current);
        current = { x: parseNum(p.value), y: 0, bulge: 0 };
      } else if (p.code === 20 && current) {
        current.y = parseNum(p.value);
      } else if (p.code === 42 && current) {
        current.bulge = parseNum(p.value);
      }
    }
    if (current) vertices.push(current);
    const closed = (flags & 1) === 1;
    const metrics = buildVerticesMetrics(vertices, closed);
    return {
      entity:
        vertices.length >= 2
          ? {
              id,
              kind: "LWPOLYLINE",
              layer,
              color,
              vertices,
              points: metrics.points,
              closed,
              length: metrics.length,
              area: metrics.area,
              centroid: metrics.centroid,
            }
          : null,
      hasAttribs: false,
      isPaperSpace,
    };
  }

  if (type === "CIRCLE") {
    let cx = 0, cy = 0, r = 0;
    for (const p of pairs) {
      if (p.code === 10) cx = parseNum(p.value);
      else if (p.code === 20) cy = parseNum(p.value);
      else if (p.code === 40) r = parseNum(p.value);
    }
    if (r <= 0) return { entity: null, hasAttribs: false, isPaperSpace };
    const pts: Pt2D[] = [];
    const steps = 36;
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
    }
    return {
      entity: {
        id,
        kind: "CIRCLE",
        layer,
        color,
        center: { x: cx, y: cy },
        radius: r,
        points: pts,
        length: 2 * Math.PI * r,
        area: Math.PI * r * r,
      },
      hasAttribs: false,
      isPaperSpace,
    };
  }

  if (type === "ARC") {
    let cx = 0, cy = 0, r = 0, sa = 0, ea = 360;
    for (const p of pairs) {
      if (p.code === 10) cx = parseNum(p.value);
      else if (p.code === 20) cy = parseNum(p.value);
      else if (p.code === 40) r = parseNum(p.value);
      else if (p.code === 50) sa = parseNum(p.value);
      else if (p.code === 51) ea = parseNum(p.value);
    }
    if (r <= 0) return { entity: null, hasAttribs: false, isPaperSpace };
    const sampled = sampleArcPoints({ x: cx, y: cy }, r, sa, ea);
    return {
      entity: {
        id,
        kind: "ARC",
        layer,
        color,
        center: { x: cx, y: cy },
        radius: r,
        startAngleDeg: sa,
        endAngleDeg: ea,
        points: sampled.points,
        length: sampled.length,
      },
      hasAttribs: false,
      isPaperSpace,
    };
  }

  if (type === "ELLIPSE") {
    let cx = 0, cy = 0, mx = 1, my = 0, ratio = 1, sp = 0, ep = Math.PI * 2;
    for (const p of pairs) {
      if (p.code === 10) cx = parseNum(p.value);
      else if (p.code === 20) cy = parseNum(p.value);
      else if (p.code === 11) mx = parseNum(p.value);
      else if (p.code === 21) my = parseNum(p.value);
      else if (p.code === 40) ratio = parseNum(p.value, 1);
      else if (p.code === 41) sp = parseNum(p.value, 0);
      else if (p.code === 42) ep = parseNum(p.value, Math.PI * 2);
    }
    const a = Math.hypot(mx, my);
    const b = a * Math.abs(ratio);
    const rot = Math.atan2(my, mx);
    let sweep = ep - sp;
    if (sweep <= 0) sweep += Math.PI * 2;
    const closed = Math.abs(sweep - Math.PI * 2) < 0.01;
    const steps = 36;
    const pts: Pt2D[] = [];
    for (let i = 0; i <= (closed ? steps - 1 : steps); i++) {
      const t = sp + (sweep * i) / steps;
      const lx = a * Math.cos(t);
      const ly = b * Math.sin(t);
      pts.push({
        x: cx + lx * Math.cos(rot) - ly * Math.sin(rot),
        y: cy + lx * Math.sin(rot) + ly * Math.cos(rot),
      });
    }
    return {
      entity: {
        id,
        kind: "ELLIPSE",
        layer,
        color,
        center: { x: cx, y: cy },
        points: pts,
        closed,
        length: polylineLength(pts, closed),
        area: closed ? Math.PI * a * b : 0,
        centroid: { x: cx, y: cy },
      },
      hasAttribs: false,
      isPaperSpace,
    };
  }

  if (type === "SPLINE") {
    let flags = 0;
    const ctrlPts: Pt2D[] = [];
    const fitPts: Pt2D[] = [];
    let curCtrl: Pt2D | null = null;
    let curFit: Pt2D | null = null;
    for (const p of pairs) {
      if (p.code === 70) flags = parseInt(p.value, 10) || 0;
      else if (p.code === 10) {
        if (curCtrl) ctrlPts.push(curCtrl);
        curCtrl = { x: parseNum(p.value), y: 0 };
      } else if (p.code === 20 && curCtrl) {
        curCtrl.y = parseNum(p.value);
      } else if (p.code === 11) {
        if (curFit) fitPts.push(curFit);
        curFit = { x: parseNum(p.value), y: 0 };
      } else if (p.code === 21 && curFit) {
        curFit.y = parseNum(p.value);
      }
    }
    if (curCtrl) ctrlPts.push(curCtrl);
    if (curFit) fitPts.push(curFit);
    const pts = fitPts.length >= 2 ? fitPts : ctrlPts;
    if (pts.length < 2) return { entity: null, hasAttribs: false, isPaperSpace };
    const closed = (flags & 1) === 1 || (pts.length > 2 && distance2D(pts[0], pts[pts.length - 1]) < 1e-4);
    const cleanPts = closed && distance2D(pts[0], pts[pts.length - 1]) < 1e-4 ? pts.slice(0, -1) : pts;
    return {
      entity: {
        id,
        kind: "SPLINE",
        layer,
        color,
        points: cleanPts,
        closed,
        length: polylineLength(cleanPts, closed),
        area: closed ? Math.abs(polygonSignedArea(cleanPts)) : 0,
        centroid: polygonCentroid(cleanPts),
      },
      hasAttribs: false,
      isPaperSpace,
    };
  }

  if (type === "HATCH") {
    const loops: Pt2D[][] = [];
    const loopAreas: number[] = [];
    let i = 0;
    while (i < pairs.length) {
      if (pairs[i].code === 92) {
        const boundaryFlag = parseInt(pairs[i].value, 10) || 0;
        const isPolyline = (boundaryFlag & 2) === 2;
        i++;
        if (isPolyline) {
          let hasBulge = false;
          let isClosed = true;
          const verts: PolyVertex[] = [];
          let cur: PolyVertex | null = null;
          let expected = 0;
          while (i < pairs.length && pairs[i].code !== 92 && pairs[i].code !== 75) {
            const p = pairs[i];
            if (p.code === 72) hasBulge = parseInt(p.value, 10) === 1;
            else if (p.code === 73) isClosed = parseInt(p.value, 10) !== 0;
            else if (p.code === 93) expected = parseInt(p.value, 10) || 0;
            else if (p.code === 10) {
              if (cur) verts.push(cur);
              cur = { x: parseNum(p.value), y: 0, bulge: 0 };
            } else if (p.code === 20 && cur) {
              cur.y = parseNum(p.value);
            } else if (p.code === 42 && cur && hasBulge) {
              cur.bulge = parseNum(p.value);
            } else if (p.code === 97) {
              break;
            }
            i++;
            if (expected > 0 && verts.length >= expected && cur && p.code !== 10 && p.code !== 20 && p.code !== 42) {
              break;
            }
          }
          if (cur) verts.push(cur);
          if (verts.length >= 3) {
            const m = buildVerticesMetrics(verts, isClosed);
            loops.push(m.points);
            loopAreas.push(m.area);
          }
          continue;
        } else {
          // Edge boundary path
          const edgePts: Pt2D[] = [];
          while (i < pairs.length && pairs[i].code !== 92 && pairs[i].code !== 75 && pairs[i].code !== 97) {
            const p = pairs[i];
            if (p.code === 72) {
              const edgeType = parseInt(p.value, 10);
              i++;
              if (edgeType === 1) {
                let x1 = 0, y1 = 0, x2 = 0, y2 = 0;
                while (i < pairs.length && ![72, 92, 97, 75].includes(pairs[i].code)) {
                  if (pairs[i].code === 10) x1 = parseNum(pairs[i].value);
                  else if (pairs[i].code === 20) y1 = parseNum(pairs[i].value);
                  else if (pairs[i].code === 11) x2 = parseNum(pairs[i].value);
                  else if (pairs[i].code === 21) y2 = parseNum(pairs[i].value);
                  i++;
                }
                if (edgePts.length === 0 || distance2D(edgePts[edgePts.length - 1], { x: x1, y: y1 }) > 1e-4) {
                  edgePts.push({ x: x1, y: y1 });
                }
                edgePts.push({ x: x2, y: y2 });
                continue;
              } else if (edgeType === 2) {
                let cx = 0, cy = 0, r = 0, sa = 0, ea = 360, ccw = true;
                while (i < pairs.length && ![72, 92, 97, 75].includes(pairs[i].code)) {
                  if (pairs[i].code === 10) cx = parseNum(pairs[i].value);
                  else if (pairs[i].code === 20) cy = parseNum(pairs[i].value);
                  else if (pairs[i].code === 40) r = parseNum(pairs[i].value);
                  else if (pairs[i].code === 50) sa = parseNum(pairs[i].value);
                  else if (pairs[i].code === 51) ea = parseNum(pairs[i].value);
                  else if (pairs[i].code === 73) ccw = parseInt(pairs[i].value, 10) !== 0;
                  i++;
                }
                if (r > 0) {
                  const sampled = sampleArcPoints(
                    { x: cx, y: cy },
                    r,
                    ccw ? sa : ea,
                    ccw ? ea : sa,
                    18
                  );
                  const pts = ccw ? sampled.points : [...sampled.points].reverse();
                  for (const ep of pts) {
                    if (edgePts.length === 0 || distance2D(edgePts[edgePts.length - 1], ep) > 1e-4) {
                      edgePts.push(ep);
                    }
                  }
                }
                continue;
              }
            }
            i++;
          }
          if (edgePts.length >= 3) {
            loops.push(edgePts);
            loopAreas.push(Math.abs(polygonSignedArea(edgePts)));
          }
          continue;
        }
      }
      i++;
    }
    if (loops.length === 0) return { entity: null, hasAttribs: false, isPaperSpace };
    // Sort descending: largest outer area minus islands that sit inside it
    const sorted = loops
      .map((pts, idx) => ({ pts, area: loopAreas[idx], c: polygonCentroid(pts) }))
      .sort((a, b) => b.area - a.area);
    let totalArea = 0;
    for (let idx = 0; idx < sorted.length; idx++) {
      let depth = 0;
      for (let j = 0; j < idx; j++) {
        if (pointInPolygon(sorted[idx].c, sorted[j].pts)) depth++;
      }
      totalArea += depth % 2 === 0 ? sorted[idx].area : -sorted[idx].area;
    }
    return {
      entity: {
        id,
        kind: "HATCH",
        layer,
        color,
        loops: sorted.map((s) => s.pts),
        area: Math.max(0, totalArea),
        centroid: sorted[0].c,
      },
      hasAttribs: false,
      isPaperSpace,
    };
  }

  if (type === "INSERT") {
    let blockName = "";
    let x = 0, y = 0, sx = 1, sy = 1, rot = 0;
    for (const p of pairs) {
      if (p.code === 2) blockName = p.value;
      else if (p.code === 10) x = parseNum(p.value);
      else if (p.code === 20) y = parseNum(p.value);
      else if (p.code === 41) sx = parseNum(p.value, 1);
      else if (p.code === 42) sy = parseNum(p.value, 1);
      else if (p.code === 50) rot = parseNum(p.value, 0);
    }
    return {
      entity: {
        id,
        kind: "INSERT",
        layer,
        color,
        blockName: blockName || "BLOCK",
        position: { x, y },
        scaleX: sx || 1,
        scaleY: sy || 1,
        rotationDeg: rot,
        attribs: [],
      },
      hasAttribs,
      isPaperSpace,
    };
  }

  if (type === "POINT") {
    let x = 0, y = 0;
    for (const p of pairs) {
      if (p.code === 10) x = parseNum(p.value);
      else if (p.code === 20) y = parseNum(p.value);
    }
    return {
      entity: { id, kind: "POINT", layer, color, position: { x, y } },
      hasAttribs: false,
      isPaperSpace,
    };
  }

  if (type === "TEXT" || type === "MTEXT") {
    let textChunks = "";
    let finalText = "";
    let x = 0, y = 0, ax = 0, ay = 0, hasAlign = false;
    let height = 1;
    let rot = 0;
    for (const p of pairs) {
      if (p.code === 3) textChunks += p.value;
      else if (p.code === 1) finalText += p.value;
      else if (p.code === 10) x = parseNum(p.value);
      else if (p.code === 20) y = parseNum(p.value);
      else if (p.code === 11) {
        ax = parseNum(p.value);
        hasAlign = true;
      } else if (p.code === 21) ay = parseNum(p.value);
      else if (p.code === 40) height = parseNum(p.value, 1);
      else if (p.code === 50) rot = parseNum(p.value, 0);
    }
    const cleaned = cleanDxfText(textChunks + finalText);
    if (!cleaned) return { entity: null, hasAttribs: false, isPaperSpace };
    const useAlign = type === "TEXT" && hasAlign && (Math.abs(ax) > 1e-6 || Math.abs(ay) > 1e-6);
    return {
      entity: {
        id,
        kind: "TEXT",
        layer,
        color,
        text: cleaned,
        position: useAlign ? { x: ax, y: ay } : { x, y },
        height: Math.max(0.1, height),
        rotationDeg: rot,
      },
      hasAttribs: false,
      isPaperSpace,
    };
  }

  return { entity: null, hasAttribs: false, isPaperSpace };
}

function parseEntityStream(
  pairs: DxfPair[],
  idPrefix: string
): DxfEntity[] {
  const entities: DxfEntity[] = [];
  let i = 0;
  let seq = 0;

  while (i < pairs.length) {
    if (pairs[i].code !== 0) {
      i++;
      continue;
    }
    const type = pairs[i].value.toUpperCase();
    i++;
    const entityPairs: DxfPair[] = [];
    while (i < pairs.length && pairs[i].code !== 0) {
      entityPairs.push(pairs[i]);
      i++;
    }

    if (type === "POLYLINE") {
      let layer = "0";
      let color: string | undefined;
      let flags = 0;
      let isPaperSpace = false;
      for (const p of entityPairs) {
        if (p.code === 8) layer = p.value || "0";
        else if (p.code === 70) flags = parseInt(p.value, 10) || 0;
        else if (p.code === 67 && parseInt(p.value, 10) === 1) isPaperSpace = true;
        else if (p.code === 62) {
          const c = parseInt(p.value, 10);
          if (Number.isFinite(c) && c > 0 && c < 256) color = aciToHex(c);
        }
      }
      const skipPoly = (flags & 16) === 16 || (flags & 64) === 64;
      const verts: PolyVertex[] = [];
      while (i < pairs.length) {
        if (pairs[i].code === 0) {
          const sub = pairs[i].value.toUpperCase();
          i++;
          const subPairs: DxfPair[] = [];
          while (i < pairs.length && pairs[i].code !== 0) {
            subPairs.push(pairs[i]);
            i++;
          }
          if (sub === "SEQEND") break;
          if (sub === "VERTEX") {
            let vx = 0, vy = 0, bulge = 0;
            for (const sp of subPairs) {
              if (sp.code === 10) vx = parseNum(sp.value);
              else if (sp.code === 20) vy = parseNum(sp.value);
              else if (sp.code === 42) bulge = parseNum(sp.value);
            }
            verts.push({ x: vx, y: vy, bulge });
          }
        } else {
          i++;
        }
      }
      if (!skipPoly && !isPaperSpace && verts.length >= 2) {
        const closed = (flags & 1) === 1;
        const m = buildVerticesMetrics(verts, closed);
        entities.push({
          id: `${idPrefix}-${seq++}`,
          kind: "POLYLINE",
          layer,
          color,
          vertices: verts,
          points: m.points,
          closed,
          length: m.length,
          area: m.area,
          centroid: m.centroid,
        });
      }
      continue;
    }

    const parsed = parseSingleEntity(type, entityPairs, `${idPrefix}-${seq++}`);
    if (parsed.entity && parsed.entity.kind === "INSERT" && parsed.hasAttribs) {
      while (i < pairs.length) {
        if (pairs[i].code === 0) {
          const sub = pairs[i].value.toUpperCase();
          i++;
          const subPairs: DxfPair[] = [];
          while (i < pairs.length && pairs[i].code !== 0) {
            subPairs.push(pairs[i]);
            i++;
          }
          if (sub === "SEQEND") break;
          if (sub === "ATTRIB") {
            let tag = "";
            let text = "";
            let ax = parsed.entity.position.x;
            let ay = parsed.entity.position.y;
            for (const sp of subPairs) {
              if (sp.code === 2) tag = sp.value;
              else if (sp.code === 1) text = cleanDxfText(sp.value);
              else if (sp.code === 10) ax = parseNum(sp.value, ax);
              else if (sp.code === 20) ay = parseNum(sp.value, ay);
            }
            if (text) {
              parsed.entity.attribs.push({ tag, text, position: { x: ax, y: ay } });
            }
          }
        } else {
          i++;
        }
      }
    }
    if (parsed.entity && !parsed.isPaperSpace) {
      entities.push(parsed.entity);
    }
  }
  return entities;
}

function updateBounds(b: DxfBounds, x: number, y: number): void {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  if (x < b.minX) b.minX = x;
  if (y < b.minY) b.minY = y;
  if (x > b.maxX) b.maxX = x;
  if (y > b.maxY) b.maxY = y;
}

export function transformPoint(pt: Pt2D, ins: Extract<DxfEntity, { kind: "INSERT" }>, base: Pt2D): Pt2D {
  const lx = (pt.x - base.x) * ins.scaleX;
  const ly = (pt.y - base.y) * ins.scaleY;
  const rad = (ins.rotationDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return {
    x: ins.position.x + lx * c - ly * s,
    y: ins.position.y + lx * s + ly * c,
  };
}

export function parseDxfText(content: string, fileName: string): ParsedDxf {
  const pairs = tokenizeDxf(content);
  let detectedUnit: CadUnit = "m";
  const layerColors: Record<string, { color: string; isOff: boolean }> = {};
  const blocks: Record<string, DxfBlockDef> = {};
  let entities: DxfEntity[] = [];

  let i = 0;
  while (i < pairs.length) {
    if (pairs[i].code === 0 && pairs[i].value.toUpperCase() === "SECTION") {
      i++;
      const sectionName = pairs[i]?.code === 2 ? pairs[i].value.toUpperCase() : "";
      if (pairs[i]?.code === 2) i++;
      const sectionStart = i;
      while (i < pairs.length && !(pairs[i].code === 0 && pairs[i].value.toUpperCase() === "ENDSEC")) {
        i++;
      }
      const sectionPairs = pairs.slice(sectionStart, i);

      if (sectionName === "HEADER") {
        for (let k = 0; k < sectionPairs.length - 1; k++) {
          if (sectionPairs[k].code === 9 && sectionPairs[k].value === "$INSUNITS") {
            const u = parseInt(sectionPairs[k + 1].value, 10);
            if (u === 4) detectedUnit = "mm";
            else if (u === 5) detectedUnit = "cm";
            else if (u === 6) detectedUnit = "m";
          }
        }
      } else if (sectionName === "TABLES") {
        let k = 0;
        while (k < sectionPairs.length) {
          if (sectionPairs[k].code === 0 && sectionPairs[k].value.toUpperCase() === "LAYER") {
            k++;
            let name = "";
            let color = "#cbd5e1";
            let isOff = false;
            while (k < sectionPairs.length && sectionPairs[k].code !== 0) {
              const p = sectionPairs[k];
              if (p.code === 2) name = p.value;
              else if (p.code === 62) {
                const c = parseInt(p.value, 10);
                if (Number.isFinite(c)) {
                  if (c < 0) isOff = true;
                  color = aciToHex(c);
                }
              }
              k++;
            }
            if (name) layerColors[name] = { color, isOff };
            continue;
          }
          k++;
        }
      } else if (sectionName === "BLOCKS") {
        let k = 0;
        while (k < sectionPairs.length) {
          if (sectionPairs[k].code === 0 && sectionPairs[k].value.toUpperCase() === "BLOCK") {
            k++;
            let name = "";
            let bx = 0, by = 0;
            while (k < sectionPairs.length && sectionPairs[k].code !== 0) {
              const p = sectionPairs[k];
              if (p.code === 2) name = p.value;
              else if (p.code === 10) bx = parseNum(p.value);
              else if (p.code === 20) by = parseNum(p.value);
              k++;
            }
            const blkStart = k;
            while (k < sectionPairs.length && !(sectionPairs[k].code === 0 && sectionPairs[k].value.toUpperCase() === "ENDBLK")) {
              k++;
            }
            if (name && !name.toUpperCase().startsWith("*MODEL_SPACE") && !name.toUpperCase().startsWith("*PAPER_SPACE")) {
              blocks[name] = {
                name,
                basePoint: { x: bx, y: by },
                entities: parseEntityStream(sectionPairs.slice(blkStart, k), `blk-${name}`),
              };
            }
            k++; // skip ENDBLK
            continue;
          }
          k++;
        }
      } else if (sectionName === "ENTITIES") {
        entities = parseEntityStream(sectionPairs, "ent");
      }
    }
    i++;
  }

  // Fallback: if HEADER had no $INSUNITS, infer likely scale? Keep default 'm' (user can toggle easily)
  const layerMap: Record<string, DxfLayerInfo> = {};
  const ensureLayer = (name: string): DxfLayerInfo => {
    if (!layerMap[name]) {
      const meta = layerColors[name];
      layerMap[name] = {
        name,
        color: meta?.color || aciToHex(name.length * 17 + name.charCodeAt(0)),
        isOff: meta?.isOff || false,
        entityCount: 0,
        lineCount: 0,
        polylineCount: 0,
        closedAreaCount: 0,
        hatchCount: 0,
        insertCount: 0,
        pointCount: 0,
        textCount: 0,
        blockNames: {},
        suggestedMode: "length",
        isAnnotationOnly: false,
      };
    }
    return layerMap[name];
  };

  const bounds: DxfBounds = {
    minX: Infinity,
    minY: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
  };
  const labels: DxfLabelAnchor[] = [];

  for (const ent of entities) {
    const info = ensureLayer(ent.layer);
    info.entityCount++;
    if (ent.kind === "LINE") {
      info.lineCount++;
      updateBounds(bounds, ent.start.x, ent.start.y);
      updateBounds(bounds, ent.end.x, ent.end.y);
    } else if (ent.kind === "LWPOLYLINE" || ent.kind === "POLYLINE") {
      info.polylineCount++;
      if (ent.closed) info.closedAreaCount++;
      for (const p of ent.points) updateBounds(bounds, p.x, p.y);
    } else if (ent.kind === "CIRCLE") {
      info.closedAreaCount++;
      updateBounds(bounds, ent.center.x - ent.radius, ent.center.y - ent.radius);
      updateBounds(bounds, ent.center.x + ent.radius, ent.center.y + ent.radius);
    } else if (ent.kind === "ARC") {
      info.lineCount++;
      for (const p of ent.points) updateBounds(bounds, p.x, p.y);
    } else if (ent.kind === "ELLIPSE" || ent.kind === "SPLINE") {
      info.polylineCount++;
      if (ent.closed) info.closedAreaCount++;
      for (const p of ent.points) updateBounds(bounds, p.x, p.y);
    } else if (ent.kind === "HATCH") {
      info.hatchCount++;
      info.closedAreaCount++;
      for (const lp of ent.loops) {
        for (const p of lp) updateBounds(bounds, p.x, p.y);
      }
    } else if (ent.kind === "INSERT") {
      info.insertCount++;
      info.blockNames[ent.blockName] = (info.blockNames[ent.blockName] || 0) + 1;
      updateBounds(bounds, ent.position.x, ent.position.y);
      for (const attr of ent.attribs) {
        labels.push({
          id: `${ent.id}-attr-${attr.tag}`,
          text: attr.text,
          position: attr.position,
          layer: ent.layer,
          source: "ATTRIB",
        });
      }
    } else if (ent.kind === "POINT") {
      info.pointCount++;
      updateBounds(bounds, ent.position.x, ent.position.y);
    } else if (ent.kind === "TEXT") {
      info.textCount++;
      updateBounds(bounds, ent.position.x, ent.position.y);
      labels.push({
        id: ent.id,
        text: ent.text,
        position: ent.position,
        layer: ent.layer,
        source: "TEXT",
      });
    }
  }

  for (const info of Object.values(layerMap)) {
    const geomCount =
      info.lineCount + info.polylineCount + info.closedAreaCount + info.insertCount + info.pointCount;
    info.isAnnotationOnly = geomCount === 0 && info.textCount > 0;
    const countItems = info.insertCount + info.pointCount;
    const linearItems = info.lineCount + Math.max(0, info.polylineCount - info.closedAreaCount);
    if (countItems > 0 && countItems >= info.closedAreaCount && countItems >= linearItems) {
      info.suggestedMode = "count";
    } else if (info.closedAreaCount > 0 && info.closedAreaCount >= linearItems) {
      info.suggestedMode = "area";
    } else {
      info.suggestedMode = "length";
    }
  }

  if (!Number.isFinite(bounds.minX)) {
    bounds.minX = 0;
    bounds.minY = 0;
    bounds.maxX = 100;
    bounds.maxY = 100;
  }

  const layers = Object.values(layerMap).sort((a, b) => {
    if (a.isAnnotationOnly !== b.isAnnotationOnly) return a.isAnnotationOnly ? 1 : -1;
    return a.name.localeCompare(b.name, "el");
  });

  return {
    fileName,
    detectedUnit,
    layers,
    layerMap,
    entities,
    blocks,
    labels,
    bounds,
  };
}

function findNearestLabel(
  pt: Pt2D,
  labels: DxfLabelAnchor[],
  maxDistRaw: number
): DxfLabelAnchor | null {
  let best: DxfLabelAnchor | null = null;
  let bestDist = maxDistRaw;
  for (const lbl of labels) {
    // Prefer compact node labels like N1, Φ2, K3, Π1A, 12 over huge sentences
    if (lbl.text.length > 28) continue;
    const d = distance2D(pt, lbl.position);
    if (d <= bestDist) {
      bestDist = d;
      best = lbl;
    }
  }
  return best;
}

export interface ExtractSegmentsOptions {
  unit: CadUnit;
  nodeSearchRadiusM: number;
  splitPolylineAtNodes: boolean;
  labelLayerFilter?: string; // "ALL" or specific layer name
  blockFilter?: string;
  customPrefix?: string;
  userShapes?: CadUserShape[];
}

export function extractLayerSegments(
  dxf: ParsedDxf | null,
  layerName: string,
  options: ExtractSegmentsOptions
): CadSegment[] {
  const scale = UNIT_SCALE_TO_METERS[options.unit];
  const maxDistRaw = options.nodeSearchRadiusM / scale;
  const activeLabels = (dxf?.labels || []).filter(
    (l) => !options.labelLayerFilter || options.labelLayerFilter === "ALL" || l.layer === options.labelLayerFilter
  );

  const segments: CadSegment[] = [];
  let segSeq = 1;
  let areaSeq = 1;
  let ptSeq = 1;

  const prefix = options.customPrefix?.trim();
  const entities = (dxf?.entities || []).filter((e) => e.layer === layerName);

  const pushLinearEntity = (
    entityId: string,
    pts: Pt2D[],
    exactLenRaw: number
  ) => {
    if (pts.length < 2) return;
    const startLbl = findNearestLabel(pts[0], activeLabels, maxDistRaw);
    const endLbl = findNearestLabel(pts[pts.length - 1], activeLabels, maxDistRaw);

    let autoLabel: string;
    let startNode: string | undefined;
    let endNode: string | undefined;
    if (startLbl && endLbl && startLbl.text !== endLbl.text) {
      startNode = startLbl.text;
      endNode = endLbl.text;
      autoLabel = `Τμήμα ${startNode}-${endNode}`;
    } else if (startLbl) {
      startNode = startLbl.text;
      autoLabel = prefix
        ? `${prefix}${segSeq} (${startNode})`
        : `Τμήμα ${startNode} #${segSeq}`;
    } else if (endLbl) {
      endNode = endLbl.text;
      autoLabel = prefix
        ? `${prefix}${segSeq} (${endNode})`
        : `Τμήμα ${endNode} #${segSeq}`;
    } else {
      autoLabel = prefix ? `${prefix}${segSeq}-${prefix}${segSeq + 1}` : `Τμήμα ${segSeq}`;
    }
    const midIdx = Math.floor(pts.length / 2);
    const anchor =
      pts.length === 2
        ? { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 }
        : pts[midIdx];

    segments.push({
      id: `${entityId}-s${segSeq}`,
      entityId,
      layer: layerName,
      kind: "segment",
      label: autoLabel,
      autoLabel,
      startNode,
      endNode,
      rawLengthM: Number((exactLenRaw * scale).toFixed(3)),
      rawAreaM2: 0,
      count: 1,
      points: pts,
      isClosed: false,
      anchor,
    });
    segSeq++;
  };

  for (const ent of entities) {
    if (ent.kind === "LINE") {
      pushLinearEntity(ent.id, [ent.start, ent.end], ent.length);
    } else if (ent.kind === "ARC") {
      pushLinearEntity(ent.id, ent.points, ent.length);
    } else if (ent.kind === "LWPOLYLINE" || ent.kind === "POLYLINE") {
      if (ent.closed) {
        let lbl = findNearestLabel(ent.centroid, activeLabels, Math.max(maxDistRaw * 2, 1));
        if (!lbl) {
          lbl = activeLabels.find((l) => l.text.length <= 28 && pointInPolygon(l.position, ent.points)) || null;
        }
        const autoLabel = lbl
          ? `${lbl.text}`
          : prefix
            ? `${prefix}${areaSeq}`
            : `Πολύγωνο ${areaSeq}`;
        segments.push({
          id: `${ent.id}-a${areaSeq}`,
          entityId: ent.id,
          layer: layerName,
          kind: "area",
          label: autoLabel,
          autoLabel,
          rawLengthM: Number((ent.length * scale).toFixed(3)),
          rawAreaM2: Number((ent.area * scale * scale).toFixed(3)),
          count: 1,
          points: ent.points,
          isClosed: true,
          anchor: ent.centroid,
        });
        areaSeq++;
      } else if (options.splitPolylineAtNodes && ent.vertices.length >= 2) {
        // Split polyline at every vertex that sits near a node label (N1 -> N2 -> N3)
        // OR split into vertex-to-vertex legs when consecutive vertices are tagged
        const splits: number[] = [0];
        for (let vi = 1; vi < ent.vertices.length - 1; vi++) {
          const vp = { x: ent.vertices[vi].x, y: ent.vertices[vi].y };
          if (findNearestLabel(vp, activeLabels, maxDistRaw)) {
            splits.push(vi);
          }
        }
        splits.push(ent.vertices.length - 1);

        if (splits.length > 2) {
          for (let si = 0; si < splits.length - 1; si++) {
            const subVerts = ent.vertices.slice(splits[si], splits[si + 1] + 1);
            const m = buildVerticesMetrics(subVerts, false);
            pushLinearEntity(`${ent.id}-p${si}`, m.points, m.length);
          }
        } else {
          pushLinearEntity(ent.id, ent.points, ent.length);
        }
      } else {
        pushLinearEntity(ent.id, ent.points, ent.length);
      }
    } else if (ent.kind === "CIRCLE") {
      let lbl = findNearestLabel(ent.center, activeLabels, Math.max(maxDistRaw, ent.radius * 1.5));
      if (!lbl) {
        lbl = activeLabels.find((l) => l.text.length <= 28 && distance2D(l.position, ent.center) <= ent.radius) || null;
      }
      const autoLabel = lbl ? lbl.text : prefix ? `${prefix}${areaSeq}` : `Κύκλος ${areaSeq}`;
      segments.push({
        id: `${ent.id}-c${areaSeq}`,
        entityId: ent.id,
        layer: layerName,
        kind: "area",
        label: autoLabel,
        autoLabel,
        rawLengthM: Number((ent.length * scale).toFixed(3)),
        rawAreaM2: Number((ent.area * scale * scale).toFixed(3)),
        count: 1,
        points: ent.points,
        isClosed: true,
        anchor: ent.center,
      });
      areaSeq++;
    } else if (ent.kind === "ELLIPSE" || ent.kind === "SPLINE") {
      if (ent.closed) {
        const lbl = findNearestLabel(ent.centroid, activeLabels, Math.max(maxDistRaw * 2, 1));
        const autoLabel = lbl ? lbl.text : prefix ? `${prefix}${areaSeq}` : `Επιφάνεια ${areaSeq}`;
        segments.push({
          id: `${ent.id}-e${areaSeq}`,
          entityId: ent.id,
          layer: layerName,
          kind: "area",
          label: autoLabel,
          autoLabel,
          rawLengthM: Number((ent.length * scale).toFixed(3)),
          rawAreaM2: Number((ent.area * scale * scale).toFixed(3)),
          count: 1,
          points: ent.points,
          isClosed: true,
          anchor: ent.centroid,
        });
        areaSeq++;
      } else {
        pushLinearEntity(ent.id, ent.points, ent.length);
      }
    } else if (ent.kind === "HATCH") {
      let lbl = findNearestLabel(ent.centroid, activeLabels, Math.max(maxDistRaw * 2, 1));
      if (!lbl && ent.loops[0]) {
        lbl = activeLabels.find((l) => l.text.length <= 28 && pointInPolygon(l.position, ent.loops[0])) || null;
      }
      const autoLabel = lbl ? lbl.text : prefix ? `${prefix}${areaSeq}` : `Διαγράμμιση ${areaSeq}`;
      segments.push({
        id: `${ent.id}-h${areaSeq}`,
        entityId: ent.id,
        layer: layerName,
        kind: "area",
        label: autoLabel,
        autoLabel,
        rawLengthM: 0,
        rawAreaM2: Number((ent.area * scale * scale).toFixed(3)),
        count: 1,
        points: ent.loops[0] || [],
        isClosed: true,
        anchor: ent.centroid,
      });
      areaSeq++;
    } else if (ent.kind === "INSERT") {
      if (options.blockFilter && options.blockFilter !== "ALL" && ent.blockName !== options.blockFilter) {
        continue;
      }
      const attrLbl = ent.attribs[0]?.text;
      const nearLbl = attrLbl ? null : findNearestLabel(ent.position, activeLabels, maxDistRaw);
      const autoLabel = attrLbl
        ? `${ent.blockName} (${attrLbl})`
        : nearLbl
          ? `${ent.blockName} (${nearLbl.text})`
          : `${ent.blockName} #${ptSeq}`;
      segments.push({
        id: `${ent.id}-b${ptSeq}`,
        entityId: ent.id,
        layer: layerName,
        kind: "block",
        label: autoLabel,
        autoLabel,
        blockName: ent.blockName,
        rawLengthM: 0,
        rawAreaM2: 0,
        count: 1,
        points: [ent.position],
        isClosed: false,
        anchor: ent.position,
      });
      ptSeq++;
    } else if (ent.kind === "POINT") {
      const nearLbl = findNearestLabel(ent.position, activeLabels, maxDistRaw);
      const autoLabel = nearLbl
        ? nearLbl.text
        : prefix
          ? `${prefix}${ptSeq}`
          : `Σημείο ${ptSeq}`;
      segments.push({
        id: `${ent.id}-pt${ptSeq}`,
        entityId: ent.id,
        layer: layerName,
        kind: "point",
        label: autoLabel,
        autoLabel,
        rawLengthM: 0,
        rawAreaM2: 0,
        count: 1,
        points: [ent.position],
        isClosed: false,
        anchor: ent.position,
      });
      ptSeq++;
    }
  }

  // Also include user-sketched shapes on this layer
  for (const us of options.userShapes || []) {
    if (us.layer !== layerName) continue;
    if (us.kind === "polyline" && us.points.length >= 2) {
      const len = polylineLength(us.points, false) * scale;
      const mid = us.points[Math.floor(us.points.length / 2)];
      segments.push({
        id: us.id,
        entityId: us.id,
        layer: layerName,
        kind: "segment",
        label: us.label,
        autoLabel: us.label,
        rawLengthM: Number(len.toFixed(3)),
        rawAreaM2: 0,
        count: 1,
        points: us.points,
        isClosed: false,
        anchor: mid,
      });
    } else if (us.kind === "polygon" && us.points.length >= 3) {
      const area = Math.abs(polygonSignedArea(us.points)) * scale * scale;
      const perim = polylineLength(us.points, true) * scale;
      segments.push({
        id: us.id,
        entityId: us.id,
        layer: layerName,
        kind: "area",
        label: us.label,
        autoLabel: us.label,
        rawLengthM: Number(perim.toFixed(3)),
        rawAreaM2: Number(area.toFixed(3)),
        count: 1,
        points: us.points,
        isClosed: true,
        anchor: polygonCentroid(us.points),
      });
    } else if (us.kind === "point" && us.points.length >= 1) {
      segments.push({
        id: us.id,
        entityId: us.id,
        layer: layerName,
        kind: "point",
        label: us.label,
        autoLabel: us.label,
        rawLengthM: 0,
        rawAreaM2: 0,
        count: 1,
        points: us.points,
        isClosed: false,
        anchor: us.points[0],
      });
    }
  }

  return segments;
}

export function createSampleDxfContent(): string {
  // Valid ASCII DXF demonstrating Greek-style road/utility takeoff:
  // Nodes N1..N5, multi-node sewer/pipe polyline (split into N1-N2, N2-N3, N3-N4, N4-N5!),
  // asphalt closed polygon, curb lines, and LED luminaire blocks!
  return `0
SECTION
2
HEADER
9
$INSUNITS
70
6
0
ENDSEC
0
SECTION
2
TABLES
0
TABLE
2
LAYER
70
5
0
LAYER
2
AGOGOS_YDR
62
4
0
LAYER
2
ASFALTOS
62
8
0
LAYER
2
KRASPEDA
62
2
0
LAYER
2
FOTISTIKA
62
3
0
LAYER
2
KOMVOI_TEXT
62
7
0
ENDTAB
0
ENDSEC
0
SECTION
2
BLOCKS
0
BLOCK
2
FOT_LED
70
0
10
0.0
20
0.0
0
CIRCLE
8
FOTISTIKA
10
0.0
20
0.0
40
0.9
0
LINE
8
FOTISTIKA
10
-1.3
20
0.0
11
1.3
21
0.0
0
LINE
8
FOTISTIKA
10
0.0
20
-1.3
11
0.0
21
1.3
0
ENDBLK
0
ENDSEC
0
SECTION
2
ENTITIES
0
LWPOLYLINE
8
ASFALTOS
90
4
70
1
10
0.0
20
0.0
10
95.0
20
0.0
10
95.0
20
8.0
10
0.0
20
8.0
0
TEXT
8
KOMVOI_TEXT
10
44.0
20
4.2
40
1.6
1
ΟΔΟΣ Α - ΑΣΦΑΛΤΟΣ
0
LINE
8
KRASPEDA
10
0.0
20
8.0
11
30.0
21
8.0
0
LINE
8
KRASPEDA
10
30.0
20
8.0
11
62.0
21
8.0
0
LINE
8
KRASPEDA
10
62.0
20
8.0
11
95.0
21
8.0
0
LWPOLYLINE
8
AGOGOS_YDR
90
5
70
0
10
0.0
20
2.2
10
28.0
20
2.2
10
56.0
20
2.2
10
78.0
20
2.2
10
95.0
20
2.2
0
TEXT
8
KOMVOI_TEXT
10
-0.5
20
0.6
40
1.4
1
N1
0
TEXT
8
KOMVOI_TEXT
10
27.5
20
0.6
40
1.4
1
N2
0
TEXT
8
KOMVOI_TEXT
10
55.5
20
0.6
40
1.4
1
N3
0
TEXT
8
KOMVOI_TEXT
10
77.5
20
0.6
40
1.4
1
N4
0
TEXT
8
KOMVOI_TEXT
10
94.0
20
0.6
40
1.4
1
N5
0
INSERT
8
FOTISTIKA
2
FOT_LED
10
5.0
20
8.6
41
1
42
1
50
0
0
INSERT
8
FOTISTIKA
2
FOT_LED
10
25.0
20
8.6
41
1
42
1
50
0
0
INSERT
8
FOTISTIKA
2
FOT_LED
10
45.0
20
8.6
41
1
42
1
50
0
0
INSERT
8
FOTISTIKA
2
FOT_LED
10
65.0
20
8.6
41
1
42
1
50
0
0
INSERT
8
FOTISTIKA
2
FOT_LED
10
85.0
20
8.6
41
1
42
1
50
0
ENDSEC
0
EOF`;
}
