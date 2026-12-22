import type { CadLayerMapping, CadUnit, PublicWorkProject } from "../types/publicWorks";
import type {
  CadMergedGroup,
  CadUserShape,
  NodeNamingMode,
  NodeOrderMode,
} from "./dxfParser";
import {
  buildStudyDossierInnerHtml,
  calculateProjectFinancials,
  computeMeasurementLineQty,
  getPriceForTier,
  resolveProjectTier,
} from "./calculations";

export interface SavedCadWorkspace {
  projectId: string;
  updatedAt: number;
  dxfRawContent: string | null;
  dxfFileName: string;
  unit: CadUnit;
  customLayerNames: string[];
  mappings: Record<string, CadLayerMapping>;
  hiddenLayers: Record<string, boolean>;
  segmentOverrides: Record<
    string,
    {
      label?: string;
      enabled?: boolean;
      sign?: 1 | -1;
      boqItemId?: string;
      articleCode?: string;
      mode?: "length" | "area" | "volume" | "count";
      widthOrFactor?: number;
      heightOrDepth?: number;
    }
  >;
  mergedGroups: CadMergedGroup[];
  nodeNamingMode: NodeNamingMode;
  nodePrefix: string;
  nodeStartNumber: number;
  nodeOrderMode: NodeOrderMode;
  nodeIncludeClosed: boolean;
  nodeScopeLayer: string;
  nodeLayerPrefixes: Record<string, string>;
  nodeCustomLabels: Record<string, string>;
  deletedNodeKeys: string[];
  showNodeMarkers: boolean;
  splitAllVertices: boolean;
  splitPolylineAtNodes: boolean;
  userShapes: CadUserShape[];
  camera: { x: number; y: number; zoom: number };
}

// Type-safe wrapper for the browser File System Access API
interface FsDirHandleWithPerm extends FileSystemDirectoryHandle {
  queryPermission?: (desc: { mode: "read" | "readwrite" }) => Promise<PermissionState>;
  requestPermission?: (desc: { mode: "read" | "readwrite" }) => Promise<PermissionState>;
}

const DB_NAME = "amerga_workspace_v1";
const DB_VERSION = 1;
const STORE_CAD = "cad_workspaces";
const STORE_SETTINGS = "settings";
const DIR_HANDLE_KEY = "workspace_dir_handle";

function openWorkspaceDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("Ο browser δεν υποστηρίζει IndexedDB."));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_CAD)) {
        db.createObjectStore(STORE_CAD, { keyPath: "projectId" });
      }
      if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
        db.createObjectStore(STORE_SETTINGS, { keyPath: "key" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Αποτυχία ανοίγματος IndexedDB."));
  });
}

// ---------- Per-Project DXF & CAD Workspace Persistence (IndexedDB) ----------

export async function saveCadWorkspaceToDb(state: SavedCadWorkspace): Promise<void> {
  try {
    const db = await openWorkspaceDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_CAD, "readwrite");
      tx.objectStore(STORE_CAD).put(state);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Gracefully ignore storage errors (e.g., private browsing quota)
  }
}

export async function loadCadWorkspaceFromDb(
  projectId: string
): Promise<SavedCadWorkspace | null> {
  if (!projectId) return null;
  try {
    const db = await openWorkspaceDb();
    const record = await new Promise<SavedCadWorkspace | null>((resolve, reject) => {
      const tx = db.transaction(STORE_CAD, "readonly");
      const req = tx.objectStore(STORE_CAD).get(projectId);
      req.onsuccess = () => resolve((req.result as SavedCadWorkspace) || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return record;
  } catch {
    return null;
  }
}

export async function deleteCadWorkspaceFromDb(projectId: string): Promise<void> {
  if (!projectId) return;
  try {
    const db = await openWorkspaceDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_CAD, "readwrite");
      tx.objectStore(STORE_CAD).delete(projectId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

// ---------- Working Folder Management (File System Access API) ----------

export function isInIframe(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function supportsDirectoryPicker(): boolean {
  return (
    typeof window !== "undefined" &&
    !isInIframe() &&
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === "function"
  );
}

export function sanitizeFolderName(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
    .replace(/\.+$/g, "")
    .replace(/\s+/g, " ")
    .slice(0, 80);
  return cleaned || "Έργο_AMERGA";
}

export async function getStoredWorkspaceDirectory(): Promise<{
  name: string;
  handle: FileSystemDirectoryHandle;
} | null> {
  try {
    const db = await openWorkspaceDb();
    const entry = await new Promise<{ key: string; handle?: FileSystemDirectoryHandle } | null>(
      (resolve, reject) => {
        const tx = db.transaction(STORE_SETTINGS, "readonly");
        const req = tx.objectStore(STORE_SETTINGS).get(DIR_HANDLE_KEY);
        req.onsuccess = () =>
          resolve((req.result as { key: string; handle?: FileSystemDirectoryHandle }) || null);
        req.onerror = () => reject(req.error);
      }
    );
    db.close();
    if (!entry?.handle) return null;
    return { name: entry.handle.name, handle: entry.handle };
  } catch {
    return null;
  }
}

export async function pickAndSaveWorkspaceDirectory(): Promise<{
  name: string;
  handle: FileSystemDirectoryHandle;
}> {
  const win = window as unknown as {
    showDirectoryPicker?: (opts?: { mode?: "read" | "readwrite" }) => Promise<FileSystemDirectoryHandle>;
  };
  if (isInIframe()) {
    throw new Error(
      "Η επιλογή τοπικού φακέλου δεν επιτρέπεται μέσα στο παράθυρο προεπισκόπησης. Ανοίξτε την εφαρμογή κανονικά (π.χ. στο amerga.gr) για αυτόματη αποθήκευση σε φάκελο."
    );
  }
  if (typeof win.showDirectoryPicker !== "function") {
    throw new Error(
      "Ο browser σας δεν υποστηρίζει άμεση πρόσβαση σε τοπικό φάκελο. Χρησιμοποιήστε Chrome ή Edge ή την επιλογή Λήψης Αντιγράφου."
    );
  }
  let handle: FileSystemDirectoryHandle;
  try {
    handle = await win.showDirectoryPicker({ mode: "readwrite" });
  } catch (err) {
    if (err instanceof DOMException && err.name === "SecurityError") {
      throw new Error(
        "Ο browser μπλόκαρε την επιλογή φακέλου σε αυτό το παράθυρο. Ανοίξτε την εφαρμογή απευθείας στο amerga.gr για αυτόματη αποθήκευση σε φάκελο."
      );
    }
    throw err;
  }
  const db = await openWorkspaceDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_SETTINGS, "readwrite");
    tx.objectStore(STORE_SETTINGS).put({ key: DIR_HANDLE_KEY, handle });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  return { name: handle.name, handle };
}

export async function clearStoredWorkspaceDirectory(): Promise<void> {
  try {
    const db = await openWorkspaceDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_SETTINGS, "readwrite");
      tx.objectStore(STORE_SETTINGS).delete(DIR_HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

async function ensureDirPermission(
  handle: FileSystemDirectoryHandle,
  requestIfNeeded: boolean
): Promise<boolean> {
  const h = handle as FsDirHandleWithPerm;
  if (typeof h.queryPermission !== "function") return true;
  try {
    const current = await h.queryPermission({ mode: "readwrite" });
    if (current === "granted") return true;
    if (!requestIfNeeded || typeof h.requestPermission !== "function") return false;
    const requested = await h.requestPermission({ mode: "readwrite" });
    return requested === "granted";
  } catch {
    return false;
  }
}

async function writeTextFile(
  dir: FileSystemDirectoryHandle,
  fileName: string,
  content: string
): Promise<void> {
  const fileHandle = await dir.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(content);
  await writable.close();
}

export interface SaveProjectFolderResult {
  saved: boolean;
  folderName?: string;
  needsPermission?: boolean;
  noFolderSelected?: boolean;
  error?: string;
}


function csvCell(value: string | number | null | undefined): string {
  const s = value === null || value === undefined ? "" : String(value);
  if (/[;"\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

const GREEK_MONTHS_UPPER = [
  "ΙΑΝΟΥΑΡΙΟΣ",
  "ΦΕΒΡΟΥΑΡΙΟΣ",
  "ΜΑΡΤΙΟΣ",
  "ΑΠΡΙΛΙΟΣ",
  "ΜΑΪΟΣ",
  "ΙΟΥΝΙΟΣ",
  "ΙΟΥΛΙΟΣ",
  "ΑΥΓΟΥΣΤΟΣ",
  "ΣΕΠΤΕΜΒΡΙΟΣ",
  "ΟΚΤΩΒΡΙΟΣ",
  "ΝΟΕΜΒΡΙΟΣ",
  "ΔΕΚΕΜΒΡΙΟΣ",
];

function buildBudgetCsv(project: PublicWorkProject): string {
  const financials = calculateProjectFinancials(project);
  const tier = resolveProjectTier(project);
  const rows: string[] = [
    ["Α/Α", "Κωδικός", "Ομάδα", "Περιγραφή", "Μονάδα", "Ποσότητα", "Τιμή Μονάδας (€)", "Δαπάνη (€)"]
      .map(csvCell)
      .join(";"),
  ];
  project.boqItems.forEach((item, idx) => {
    const unitPrice = getPriceForTier(item, tier);
    const amount = item.contractQty * unitPrice;
    rows.push(
      [
        idx + 1,
        item.code,
        item.workCategory || "",
        item.description,
        item.unit,
        item.contractQty.toFixed(3).replace(".", ","),
        unitPrice.toFixed(2).replace(".", ","),
        amount.toFixed(2).replace(".", ","),
      ]
        .map(csvCell)
        .join(";")
    );
  });
  rows.push("");
  rows.push(["", "", "", "Σύνολο Δαπάνης Εργασιών", "", "", "", financials.boqBaseContract.toFixed(2).replace(".", ",")].map(csvCell).join(";"));
  rows.push(["", "", "", `Γ.Ε. & Ο.Ε. (${project.geoePercent}%)`, "", "", "", financials.studyGeoe.toFixed(2).replace(".", ",")].map(csvCell).join(";"));
  rows.push(["", "", "", `Απρόβλεπτα (${project.contingenciesPercent}%)`, "", "", "", financials.studyContingencies.toFixed(2).replace(".", ",")].map(csvCell).join(";"));
  if (financials.studyAekk > 0) {
    rows.push(["", "", "", "Δαπάνη Α.Ε.Κ.Κ.", "", "", "", financials.studyAekk.toFixed(2).replace(".", ",")].map(csvCell).join(";"));
  }
  if (financials.studyArchaeology > 0) {
    rows.push(["", "", "", "Αρχαιολογικές Εργασίες", "", "", "", financials.studyArchaeology.toFixed(2).replace(".", ",")].map(csvCell).join(";"));
  }
  rows.push(["", "", "", "Αναθεώρηση", "", "", "", financials.studyRevision.toFixed(2).replace(".", ",")].map(csvCell).join(";"));
  rows.push(["", "", "", "Καθαρό Σύνολο (προ Φ.Π.Α.)", "", "", "", financials.studyTotalNet.toFixed(2).replace(".", ",")].map(csvCell).join(";"));
  rows.push(["", "", "", `Φ.Π.Α. (${project.vatPercent}%)`, "", "", "", financials.studyTotalVat.toFixed(2).replace(".", ",")].map(csvCell).join(";"));
  rows.push(["", "", "", "ΓΕΝΙΚΟ ΣΥΝΟΛΟ ΠΡΟΥΠΟΛΟΓΙΣΜΟΥ", "", "", "", financials.studyTotalGross.toFixed(2).replace(".", ",")].map(csvCell).join(";"));
  return "\uFEFF" + rows.join("\r\n");
}

function buildMeasurementsCsv(project: PublicWorkProject): string {
  const boqMap = new Map(project.boqItems.map((b) => [b.id, b]));
  const rows: string[] = [
    ["Φάση", "Κωδικός Άρθρου", "Άρθρο", "Θέση / Τμήμα", "Πρόσημο", "Πλήθος", "Μήκος", "Πλάτος", "Ύψος", "Ποσότητα", "Μονάδα", "Πηγή"]
      .map(csvCell)
      .join(";"),
  ];
  (project.measurements || []).forEach((m) => {
    const item = boqMap.get(m.boqItemId);
    const qty = computeMeasurementLineQty(m);
    rows.push(
      [
        m.phase === "epimetrisi" ? "Επιμέτρηση" : "Προμέτρηση",
        item?.code || "",
        item?.description || "",
        m.location,
        m.sign === -1 ? "-" : "+",
        m.count ?? "",
        m.length ?? "",
        m.width ?? "",
        m.height ?? "",
        qty.toFixed(3).replace(".", ","),
        item?.unit || "",
        m.sourceTag || "",
      ]
        .map(csvCell)
        .join(";")
    );
  });
  return "\uFEFF" + rows.join("\r\n");
}

function buildTariffText(project: PublicWorkProject): string {
  const tier = resolveProjectTier(project);
  const lines: string[] = [
    `ΑΝΑΛΥΤΙΚΟ ΤΙΜΟΛΟΓΙΟ ΜΕΛΕΤΗΣ`,
    `ΕΡΓΟ: ${project.title}`,
    `ΦΟΡΕΑΣ: ${project.authority || "—"}`,
    `ΗΜΕΡΟΜΗΝΙΑ ΕΝΗΜΕΡΩΣΗΣ: ${new Date().toLocaleString("el-GR")}`,
    "=".repeat(64),
    "",
  ];
  project.boqItems.forEach((item, idx) => {
    const unitPrice = getPriceForTier(item, tier);
    lines.push(`${idx + 1}. [${item.code}] ${item.description}`);
    if (item.workCategory) lines.push(`   Ομάδα: ${item.workCategory}`);
    lines.push(`   Μονάδα: ${item.unit} | Τιμή Μονάδας: ${unitPrice.toFixed(2)} € | Ποσότητα: ${item.contractQty.toFixed(3)}`);
    if (item.detailedTariffText) {
      lines.push(`   ${item.detailedTariffText}`);
    }
    lines.push("-".repeat(48));
  });
  return lines.join("\r\n");
}

function buildTechnicalText(project: PublicWorkProject): string {
  const lines: string[] = [
    `ΤΕΧΝΙΚΗ ΠΕΡΙΓΡΑΦΗ ΕΡΓΟΥ`,
    `ΕΡΓΟ: ${project.title}`,
    `ΦΟΡΕΑΣ: ${project.authority || "—"}`,
    `ΚΑΤΗΓΟΡΙΑ: ${project.category}`,
    `ΗΜΕΡΟΜΗΝΙΑ ΕΝΗΜΕΡΩΣΗΣ: ${new Date().toLocaleString("el-GR")}`,
    "=".repeat(64),
    "",
  ];
  project.boqItems.forEach((item, idx) => {
    lines.push(`${idx + 1}. [${item.code}] ${item.description}`);
    if (item.technicalDescription) {
      lines.push(`   ${item.technicalDescription}`);
    } else if (item.detailedTariffText) {
      lines.push(`   ${item.detailedTariffText}`);
    }
    lines.push("");
  });
  return lines.join("\r\n");
}

function buildArticleScheduleCsv(project: PublicWorkProject): string | null {
  const cfg = project.articleSchedule;
  if (!cfg) return null;
  const cols = Array.from({ length: cfg.totalCols }, (_, i) => i);
  const unitLabel =
    cfg.unit === "days" ? "Ημ." : cfg.unit === "weeks" ? "Εβδ." : "Μήν.";
  const monthLabel = (colIdx: number): string => {
    if (cfg.unit === "months") {
      return GREEK_MONTHS_UPPER[(cfg.startMonthIndex + colIdx) % 12];
    }
    if (cfg.unit === "weeks") {
      const mOffset = Math.floor(colIdx / 4);
      return GREEK_MONTHS_UPPER[(cfg.startMonthIndex + mOffset) % 12];
    }
    const dayOffset = cfg.startDay - 1 + colIdx;
    return GREEK_MONTHS_UPPER[(cfg.startMonthIndex + Math.floor(dayOffset / 30)) % 12];
  };
  const colNumber = (colIdx: number): string => {
    if (cfg.unit === "days") return String(((cfg.startDay - 1 + colIdx) % 30) + 1);
    return `${unitLabel} ${colIdx + 1}`;
  };

  const rows: string[] = [
    ["Κατηγορία", "Κωδικός", "Άρθρο / Εργασία", ...cols.map(monthLabel)].map(csvCell).join(";"),
    ["", "", "", ...cols.map(colNumber)].map(csvCell).join(";"),
  ];
  const addRow = (group: string, code: string, label: string, activeSet: Set<number>, mark: string) => {
    rows.push(
      [group, code, label, ...cols.map((c) => (activeSet.has(c) ? mark : ""))].map(csvCell).join(";")
    );
  };
  addRow("ΠΡΟΕΤΟΙΜΑΣΙΑ", "Π1", "Μελέτη / Προετοιμασία", new Set(cfg.prepCells), "■");
  addRow("ΠΡΟΕΤΟΙΜΑΣΙΑ", "Π2", "Αδειοδοτήσεις / Οργάνωση", new Set(cfg.prepSecondaryCells), "■");
  for (const item of project.boqItems) {
    addRow(
      item.workCategory || "ΕΡΓΑΣΙΕΣ",
      item.code,
      item.description,
      new Set(cfg.articleCells[item.id] || []),
      "■"
    );
  }
  addRow("ΕΛΕΓΧΟΣ", "Δ1", "Διορθώσεις / Επιμετρήσεις", new Set(cfg.correctionCells), "■");
  addRow("ΟΙΚΟΝΟΜΙΚΑ", "ΠΛ", "Πληρωμές / Λογαριασμοί", new Set(cfg.paymentCells), "■");
  return "\uFEFF" + rows.join("\r\n");
}

function buildDossierHtmlDocument(project: PublicWorkProject): string {
  const financials = calculateProjectFinancials(project);
  const inner = buildStudyDossierInnerHtml("complete", project, financials);
  return `<!DOCTYPE html>
<html lang="el">
<head>
<meta charset="utf-8" />
<title>Τεύχη Μελέτης — ${project.title.replace(/</g, "&lt;")}</title>
<style>
  body { font-family: Arial, "Segoe UI", sans-serif; color: #0f172a; margin: 24px; line-height: 1.45; }
  table { border-collapse: collapse; width: 100%; }
  th, td { border: 1px solid #cbd5e1; padding: 5px 7px; font-size: 11px; }
  th { background: #f1f5f9; }
</style>
</head>
<body>
${inner}
</body>
</html>`;
}

export async function saveProjectToWorkspaceFolder(
  project: PublicWorkProject,
  cadState?: SavedCadWorkspace | null,
  options?: { requestPermission?: boolean; overrideHandle?: FileSystemDirectoryHandle }
): Promise<SaveProjectFolderResult> {
  try {
    let dirHandle = options?.overrideHandle || null;
    if (!dirHandle) {
      const stored = await getStoredWorkspaceDirectory();
      if (!stored) return { saved: false, noFolderSelected: true };
      dirHandle = stored.handle;
    }

    const ok = await ensureDirPermission(dirHandle, Boolean(options?.requestPermission));
    if (!ok) {
      return { saved: false, needsPermission: true, folderName: dirHandle.name };
    }

    const folderName = sanitizeFolderName(project.title);
    const projectDir = await dirHandle.getDirectoryHandle(folderName, { create: true });
    const drawingsDir = await projectDir.getDirectoryHandle("drawings", { create: true });
    const tefhiDir = await projectDir.getDirectoryHandle("τευχη", { create: true });

    const effectiveCad = cadState ?? (await loadCadWorkspaceFromDb(project.id));

    // Write main project JSON
    const payload = {
      app: "AMERGA",
      exportedAt: new Date().toISOString(),
      project,
      cadSettings: effectiveCad
        ? {
            ...effectiveCad,
            dxfRawContent: undefined, // stored separately as actual .dxf file in drawings/
          }
        : null,
    };
    await writeTextFile(projectDir, "project.json", JSON.stringify(payload, null, 2));

    // Write actual DXF drawing into drawings/ if present
    if (effectiveCad?.dxfRawContent) {
      const safeDxfName = sanitizeFolderName(effectiveCad.dxfFileName || "sxedio.dxf").replace(
        /(\.dxf)?$/i,
        ".dxf"
      );
      await writeTextFile(drawingsDir, safeDxfName, effectiveCad.dxfRawContent);
    }

    // Auto-save & auto-update all study dossiers (τευχη/)
    const writtenTefhi: string[] = [];
    await writeTextFile(tefhiDir, "00_Πλήρες_Τεύχος_Μελέτης.html", buildDossierHtmlDocument(project));
    writtenTefhi.push("τευχη/00_Πλήρες_Τεύχος_Μελέτης.html");

    await writeTextFile(tefhiDir, "01_Προϋπολογισμός_Μελέτης.csv", buildBudgetCsv(project));
    writtenTefhi.push("τευχη/01_Προϋπολογισμός_Μελέτης.csv");

    await writeTextFile(tefhiDir, "02_Προμετρήσεις.csv", buildMeasurementsCsv(project));
    writtenTefhi.push("τευχη/02_Προμετρήσεις.csv");

    await writeTextFile(tefhiDir, "03_Αναλυτικό_Τιμολόγιο.txt", buildTariffText(project));
    writtenTefhi.push("τευχη/03_Αναλυτικό_Τιμολόγιο.txt");

    await writeTextFile(tefhiDir, "04_Τεχνική_Περιγραφή.txt", buildTechnicalText(project));
    writtenTefhi.push("τευχη/04_Τεχνική_Περιγραφή.txt");

    const scheduleCsv = buildArticleScheduleCsv(project);
    if (scheduleCsv) {
      await writeTextFile(tefhiDir, "05_Χρονοδιάγραμμα_Άρθρων.csv", scheduleCsv);
      writtenTefhi.push("τευχη/05_Χρονοδιάγραμμα_Άρθρων.csv");
    }

    // Save every generated/saved document from the project into τευχη/
    for (let i = 0; i < project.savedDocuments.length; i++) {
      const doc = project.savedDocuments[i];
      const safeDocName = sanitizeFolderName(doc.documentType || `έγγραφο_${i + 1}`).slice(0, 60);
      const fileName = `έγγραφο_${String(i + 1).padStart(2, "0")}_${safeDocName}.txt`;
      const docText = [
        doc.documentType,
        `Ημερομηνία: ${doc.createdAt}`,
        `Έργο: ${project.title}`,
        "=".repeat(64),
        "",
        doc.content,
      ].join("\r\n");
      await writeTextFile(tefhiDir, fileName, docText);
      writtenTefhi.push(`τευχη/${fileName}`);
    }

    // Write human-readable summary README
    const readme = [
      `ΕΡΓΟ: ${project.title}`,
      `ΦΟΡΕΑΣ: ${project.authority || "—"}`,
      `ΦΑΣΗ: ${project.phase || project.status}`,
      `ΠΛΗΘΟΣ ΑΡΘΡΩΝ: ${project.boqItems.length}`,
      `ΓΡΑΜΜΕΣ ΠΡΟΜΕΤΡΗΣΗΣ: ${(project.measurements || []).length}`,
      `ΑΠΟΘΗΚΕΥΜΕΝΑ ΕΓΓΡΑΦΑ: ${project.savedDocuments.length}`,
      effectiveCad?.dxfFileName ? `ΣΧΕΔΙΟ DXF: drawings/${effectiveCad.dxfFileName}` : "ΣΧΕΔΙΟ DXF: —",
      `ΤΕΛΕΥΤΑΙΑ ΕΝΗΜΕΡΩΣΗ: ${new Date().toLocaleString("el-GR")}`,
      "",
      "ΑΡΧΕΙΑ ΤΕΥΧΩΝ (ενημερώνονται αυτόματα):",
      ...writtenTefhi.map((f) => `  - ${f}`),
      "",
      "Ο φάκελος αυτός δημιουργήθηκε και ενημερώνεται αυτόματα από το AMERGA.",
    ].join("\n");
    await writeTextFile(projectDir, "Πληροφορίες_Έργου.txt", readme);

    return { saved: true, folderName: `${dirHandle.name}/${folderName}` };
  } catch (err) {
    return {
      saved: false,
      error: err instanceof Error ? err.message : "Αποτυχία εγγραφής στον φάκελο.",
    };
  }
}

export async function downloadProjectBundleFallback(
  project: PublicWorkProject,
  cadState?: SavedCadWorkspace | null
): Promise<void> {
  const effectiveCad = cadState ?? (await loadCadWorkspaceFromDb(project.id));
  const payload = {
    app: "AMERGA",
    exportedAt: new Date().toISOString(),
    project,
    cadWorkspace: effectiveCad,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${sanitizeFolderName(project.title)}.amerga.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
