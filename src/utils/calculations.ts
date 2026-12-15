import * as XLSXRaw from "xlsx-js-style";
import type {
  BoqItem,
  LibraryArticle,
  MeasurementRow,
  OrganizationSettings,
  PublicWorkProject,
} from "../types/publicWorks";

const XLSX: typeof XLSXRaw =
  (XLSXRaw as unknown as { default?: typeof XLSXRaw }).default?.utils
    ? (XLSXRaw as unknown as { default: typeof XLSXRaw }).default
    : XLSXRaw;

type ExcelCellStyle = NonNullable<XLSXRaw.CellObject["s"]>;

function styleWorksheet(
  ws: XLSXRaw.WorkSheet,
  opts: {
    headerRows?: number[];
    categoryRows?: number[];
    subtotalRows?: number[];
    carryRows?: number[];
    boldRows?: number[];
    centerCols?: number[];
    rightCols?: number[];
    currencyCols?: number[];
    borderedFromRow?: number;
  } = {}
): void {
  const ref = ws["!ref"];
  if (!ref) return;
  const range = XLSX.utils.decode_range(ref);
  const headerSet = new Set(opts.headerRows || []);
  const categorySet = new Set(opts.categoryRows || []);
  const subtotalSet = new Set(opts.subtotalRows || []);
  const carrySet = new Set(opts.carryRows || []);
  const boldSet = new Set(opts.boldRows || []);
  const centerSet = new Set(opts.centerCols || []);
  const rightSet = new Set(opts.rightCols || []);
  const currencySet = new Set(opts.currencyCols || []);
  const borderFrom = opts.borderedFromRow ?? 0;

  const thinBorder = { style: "thin" as const, color: { rgb: "CBD5E1" } };
  const fullBorder = {
    top: thinBorder,
    bottom: thinBorder,
    left: thinBorder,
    right: thinBorder,
  };

  for (let r = range.s.r; r <= range.e.r; r++) {
    for (let c = range.s.c; c <= range.e.c; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      let cell = ws[addr] as XLSXRaw.CellObject | undefined;
      const inBordered = r >= borderFrom;
      const isSpecialRow =
        headerSet.has(r) || categorySet.has(r) || subtotalSet.has(r) || carrySet.has(r);

      if (!cell) {
        if (!inBordered && !isSpecialRow) continue;
        cell = { t: "s", v: "" };
        ws[addr] = cell;
      }

      const isHeader = headerSet.has(r);
      const isCategory = categorySet.has(r);
      const isSubtotal = subtotalSet.has(r);
      const isCarry = carrySet.has(r);
      const isBold = isHeader || isCategory || isSubtotal || isCarry || boldSet.has(r);

      let fillColor: string | undefined;
      if (isCategory) fillColor = "E2E8F0";
      else if (isHeader || isCarry) fillColor = "F1F5F9";
      else if (isSubtotal) fillColor = "F8FAFC";

      const isNumericCell = cell.t === "n";
      const horizontal: "left" | "center" | "right" = isHeader
        ? centerSet.has(c)
          ? "center"
          : rightSet.has(c) || currencySet.has(c)
            ? "right"
            : "left"
        : centerSet.has(c)
          ? "center"
          : rightSet.has(c) || currencySet.has(c) || isNumericCell
            ? "right"
            : "left";

      const style: ExcelCellStyle = {
        font: {
          name: "Calibri",
          sz: 10,
          bold: isBold,
          color: { rgb: isCategory || isHeader ? "0F172A" : "111827" },
        },
        alignment: {
          wrapText: true,
          vertical: "center",
          horizontal,
        },
        ...(inBordered || isSpecialRow ? { border: fullBorder } : {}),
        ...(fillColor ? { fill: { patternType: "solid", fgColor: { rgb: fillColor } } } : {}),
        ...(isNumericCell && currencySet.has(c) ? { numFmt: "#,##0.00" } : {}),
      };
      cell.s = style;
    }
  }
}

export function computeMeasurementLineQty(row: MeasurementRow): number {
  const dims = [row.count, row.length, row.width, row.height].filter(
    (v): v is number => v !== null && !Number.isNaN(v)
  );
  if (dims.length === 0) return 0;
  const product = dims.reduce((acc, val) => acc * val, 1);
  return Number((row.sign * product).toFixed(4));
}

export function toRomanNumeral(num: number): string {
  const map: Array<[number, string]> = [
    [100, "c"],
    [90, "xc"],
    [50, "l"],
    [40, "xl"],
    [10, "x"],
    [9, "ix"],
    [5, "v"],
    [4, "iv"],
    [1, "i"],
  ];
  let n = Math.max(1, Math.floor(num));
  let res = "";
  for (const [val, sym] of map) {
    while (n >= val) {
      res += sym;
      n -= val;
    }
  }
  return res;
}

export interface BoqCategoryGroup {
  categoryNumber: number | null;
  name: string;
  isUncategorized: boolean;
  items: Array<{ item: BoqItem; categoryAa: number; globalAt: number }>;
  subtotalContract: number;
  subtotalCurrent: number;
}

export function getOrderedProjectCategories(project: PublicWorkProject): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const c of project.workCategories || []) {
    const trimmed = c.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      ordered.push(trimmed);
    }
  }
  for (const item of project.boqItems) {
    const trimmed = (item.workCategory || "").trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      ordered.push(trimmed);
    }
  }
  return ordered;
}

export function orderBoqItemsByCategories(
  boqItems: BoqItem[],
  workCategories: string[]
): BoqItem[] {
  const orderedCats: string[] = [];
  const seen = new Set<string>();
  for (const c of workCategories) {
    const t = c.trim();
    if (t && !seen.has(t)) {
      seen.add(t);
      orderedCats.push(t);
    }
  }
  for (const item of boqItems) {
    const t = (item.workCategory || "").trim();
    if (t && !seen.has(t)) {
      seen.add(t);
      orderedCats.push(t);
    }
  }

  if (orderedCats.length === 0) return boqItems;

  const grouped: BoqItem[] = [];
  for (const cat of orderedCats) {
    for (const item of boqItems) {
      if ((item.workCategory || "").trim() === cat) {
        grouped.push(item);
      }
    }
  }
  for (const item of boqItems) {
    if (!(item.workCategory || "").trim()) {
      grouped.push(item);
    }
  }
  return grouped;
}

export function groupBoqItemsByCategory(project: PublicWorkProject): BoqCategoryGroup[] {
  const orderedCats = getOrderedProjectCategories(project);
  const orderedItems = orderBoqItemsByCategories(project.boqItems, orderedCats);

  if (orderedCats.length === 0) {
    return [
      {
        categoryNumber: null,
        name: "",
        isUncategorized: true,
        items: orderedItems.map((item, idx) => ({
          item,
          categoryAa: idx + 1,
          globalAt: idx + 1,
        })),
        subtotalContract: orderedItems.reduce((acc, i) => acc + i.contractQty * i.unitPrice, 0),
        subtotalCurrent: orderedItems.reduce((acc, i) => acc + i.currentQty * i.unitPrice, 0),
      },
    ];
  }

  let runningAt = 1;
  const groups: BoqCategoryGroup[] = [];

  orderedCats.forEach((cat, idx) => {
    const catItems = orderedItems.filter((i) => (i.workCategory || "").trim() === cat);
    groups.push({
      categoryNumber: idx + 1,
      name: cat,
      isUncategorized: false,
      items: catItems.map((item, itemIdx) => ({
        item,
        categoryAa: itemIdx + 1,
        globalAt: runningAt++,
      })),
      subtotalContract: catItems.reduce((acc, i) => acc + i.contractQty * i.unitPrice, 0),
      subtotalCurrent: catItems.reduce((acc, i) => acc + i.currentQty * i.unitPrice, 0),
    });
  });

  const uncategorized = orderedItems.filter((i) => !(i.workCategory || "").trim());
  if (uncategorized.length > 0) {
    groups.push({
      categoryNumber: orderedCats.length + 1,
      name: "Λοιπές Εργασίες (Χωρίς Κατηγορία)",
      isUncategorized: true,
      items: uncategorized.map((item, itemIdx) => ({
        item,
        categoryAa: itemIdx + 1,
        globalAt: runningAt++,
      })),
      subtotalContract: uncategorized.reduce((acc, i) => acc + i.contractQty * i.unitPrice, 0),
      subtotalCurrent: uncategorized.reduce((acc, i) => acc + i.currentQty * i.unitPrice, 0),
    });
  }

  return groups;
}

export interface UnitOption {
  value: string;
  label: string;
}

export const UNIT_OPTIONS: UnitOption[] = [
  { value: "τεμ.", label: "τεμ. — Τεμάχια" },
  { value: "μ.μ.", label: "μ.μ. — Τρέχοντα μέτρα (Μήκος)" },
  { value: "m²", label: "m² — Τετραγωνικά μέτρα (Επιφάνεια)" },
  { value: "m³", label: "m³ — Κυβικά μέτρα (Όγκος)" },
  { value: "kg", label: "kg — Χιλιόγραμμα (Βάρος)" },
  { value: "tn", label: "tn — Τόνοι (Βάρος)" },
  { value: "ζεύγ.", label: "ζεύγ. — Ζεύγη" },
  { value: "ώρ.", label: "ώρ. — Ώρες" },
  { value: "ημ.", label: "ημ. — Ημέρες" },
  { value: "μήνας", label: "μήνας — Μήνες" },
  { value: "αποκ.", label: "αποκ. — Αποκοπή" },
];

export interface UnitTakeoffConfig {
  mode: "count" | "length" | "area" | "volume" | "weight";
  modeLabel: string;
  countLabel: string;
  showLength: boolean;
  lengthLabel: string;
  showWidth: boolean;
  widthLabel: string;
  showHeight: boolean;
  heightLabel: string;
  defaultNewRow: () => Pick<MeasurementRow, "count" | "length" | "width" | "height">;
}

export function getUnitTakeoffConfig(unit: string): UnitTakeoffConfig {
  const u = unit.trim().toLowerCase();

  if (u === "μ.μ." || u === "μ.μ" || u === "m" || u.includes("τρέχ")) {
    return {
      mode: "length",
      modeLabel: "Πλήθος × Μήκος (m)",
      countLabel: "Πλήθος",
      showLength: true,
      lengthLabel: "Μήκος (m)",
      showWidth: false,
      widthLabel: "",
      showHeight: false,
      heightLabel: "",
      defaultNewRow: () => ({ count: 1, length: 10, width: null, height: null }),
    };
  }

  if (u === "m²" || u === "m2" || u === "τ.μ.") {
    return {
      mode: "area",
      modeLabel: "Πλήθος × Μήκος × Πλάτος (m²)",
      countLabel: "Πλήθος",
      showLength: true,
      lengthLabel: "Μήκος (m)",
      showWidth: true,
      widthLabel: "Πλάτος (m)",
      showHeight: false,
      heightLabel: "",
      defaultNewRow: () => ({ count: 1, length: 5, width: 2, height: null }),
    };
  }

  if (u === "m³" || u === "m3" || u === "κ.μ.") {
    return {
      mode: "volume",
      modeLabel: "Πλήθος × Μήκος × Πλάτος × Ύψος (m³)",
      countLabel: "Πλήθος",
      showLength: true,
      lengthLabel: "Μήκος (m)",
      showWidth: true,
      widthLabel: "Πλάτος (m)",
      showHeight: true,
      heightLabel: "Ύψος/Πάχος (m)",
      defaultNewRow: () => ({ count: 1, length: 5, width: 2, height: 1 }),
    };
  }

  if (u === "kg" || u === "χγρ" || u === "κιλ." || u === "tn" || u === "t" || u === "τόν.") {
    const unitTag = u.startsWith("t") || u.includes("τόν") ? "tn" : "kg";
    return {
      mode: "weight",
      modeLabel: `Πλήθος × Μον. Βάρος (${unitTag})`,
      countLabel: "Πλήθος",
      showLength: true,
      lengthLabel: `Μον. Βάρος (${unitTag})`,
      showWidth: false,
      widthLabel: "",
      showHeight: false,
      heightLabel: "",
      defaultNewRow: () => ({ count: 1, length: 1, width: null, height: null }),
    };
  }

  if (u === "ζεύγ." || u === "ζευγ." || u === "ζεύγ" || u === "ζευγ") {
    return {
      mode: "count",
      modeLabel: "Απευθείας μέτρηση Ζευγών",
      countLabel: "Ζεύγη",
      showLength: false,
      lengthLabel: "",
      showWidth: false,
      widthLabel: "",
      showHeight: false,
      heightLabel: "",
      defaultNewRow: () => ({ count: 1, length: null, width: null, height: null }),
    };
  }

  if (u === "ώρ." || u === "ωρ." || u === "ώρ" || u === "ωρ" || u.includes("ώρ")) {
    return {
      mode: "count",
      modeLabel: "Απευθείας μέτρηση Ωρών",
      countLabel: "Ώρες",
      showLength: false,
      lengthLabel: "",
      showWidth: false,
      widthLabel: "",
      showHeight: false,
      heightLabel: "",
      defaultNewRow: () => ({ count: 1, length: null, width: null, height: null }),
    };
  }

  if (u === "ημ." || u === "ημ" || u.includes("ημέρ")) {
    return {
      mode: "count",
      modeLabel: "Απευθείας μέτρηση Ημερών",
      countLabel: "Ημέρες",
      showLength: false,
      lengthLabel: "",
      showWidth: false,
      widthLabel: "",
      showHeight: false,
      heightLabel: "",
      defaultNewRow: () => ({ count: 1, length: null, width: null, height: null }),
    };
  }

  if (u === "μήνας" || u === "μηνας" || u === "μήν." || u === "μην." || u === "μήνες") {
    return {
      mode: "count",
      modeLabel: "Απευθείας μέτρηση Μηνών",
      countLabel: "Μήνες",
      showLength: false,
      lengthLabel: "",
      showWidth: false,
      widthLabel: "",
      showHeight: false,
      heightLabel: "",
      defaultNewRow: () => ({ count: 1, length: null, width: null, height: null }),
    };
  }

  if (u === "αποκ." || u === "αποκ" || u.includes("αποκοπ")) {
    return {
      mode: "count",
      modeLabel: "Αποκοπή (Ποσότητα)",
      countLabel: "Ποσότητα",
      showLength: false,
      lengthLabel: "",
      showWidth: false,
      widthLabel: "",
      showHeight: false,
      heightLabel: "",
      defaultNewRow: () => ({ count: 1, length: null, width: null, height: null }),
    };
  }

  return {
    mode: "count",
    modeLabel: "Απευθείας μέτρηση Τεμαχίων",
    countLabel: "Τεμάχια",
    showLength: false,
    lengthLabel: "",
    showWidth: false,
    widthLabel: "",
    showHeight: false,
    heightLabel: "",
    defaultNewRow: () => ({ count: 1, length: null, width: null, height: null }),
  };
}

export function sanitizeMeasurementRowForUnit(
  row: MeasurementRow,
  unit: string
): MeasurementRow {
  const cfg = getUnitTakeoffConfig(unit);
  return {
    ...row,
    count: row.count ?? 1,
    length: cfg.showLength ? row.length : null,
    width: cfg.showWidth ? row.width : null,
    height: cfg.showHeight ? row.height : null,
  };
}

export function getQuantitySummaryMeta(unit: string): { symbol: string; phrase: string } {
  const u = unit.trim().toLowerCase();
  if (u === "μ.μ." || u === "μ.μ" || u === "m" || u.includes("τρέχ")) {
    return { symbol: "L", phrase: "προέκυψε μήκος" };
  }
  if (u === "m²" || u === "m2" || u === "τ.μ.") {
    return { symbol: "Ε", phrase: "προέκυψε επιφάνεια" };
  }
  if (u === "m³" || u === "m3" || u === "κ.μ.") {
    return { symbol: "V", phrase: "προέκυψε όγκος" };
  }
  if (u === "τεμ." || u === "τεμ" || u === "tem." || u === "tem") {
    return { symbol: "Ν", phrase: "προέκυψαν τεμάχια" };
  }
  if (u === "ζεύγ." || u === "ζευγ." || u === "ζεύγ" || u === "ζευγ") {
    return { symbol: "Ν", phrase: "προέκυψαν ζεύγη" };
  }
  if (u === "ώρ." || u === "ωρ." || u === "ώρ" || u === "ωρ" || u.includes("ώρ")) {
    return { symbol: "Τ", phrase: "προέκυψαν ώρες" };
  }
  if (u === "ημ." || u === "ημ" || u.includes("ημέρ")) {
    return { symbol: "Τ", phrase: "προέκυψαν ημέρες" };
  }
  if (u === "μήνας" || u === "μηνας" || u === "μήν." || u === "μην." || u === "μήνες") {
    return { symbol: "Τ", phrase: "προέκυψαν μήνες" };
  }
  if (u === "kg" || u === "χγρ" || u === "κιλ." || u === "tn" || u === "t" || u === "τόν.") {
    return { symbol: "Β", phrase: "προέκυψε βάρος" };
  }
  if (u === "αποκ." || u === "αποκ" || u.includes("αποκοπ")) {
    return { symbol: "Κ", phrase: "προέκυψε ποσότητα αποκοπής" };
  }
  return { symbol: "Ν", phrase: "προέκυψε ποσότητα" };
}

export function formatMeasurementLineExpression(row: MeasurementRow, unit: string): string {
  const cfg = getUnitTakeoffConfig(unit);
  const { symbol } = getQuantitySummaryMeta(unit);
  const dims: string[] = [];
  if (row.length !== null && !Number.isNaN(row.length)) dims.push(`${row.length}`);
  if (row.width !== null && !Number.isNaN(row.width)) dims.push(`${row.width}`);
  if (row.height !== null && !Number.isNaN(row.height)) dims.push(`${row.height}`);
  if (row.count !== null && !Number.isNaN(row.count)) {
    if (dims.length === 0 || row.count !== 1) {
      dims.push(`${row.count}`);
    }
  }
  const qty = computeMeasurementLineQty(row);
  const absQty = Math.abs(qty);
  const absQtyText = `${formatNumber(absQty, cfg.mode === "count" && Number.isInteger(absQty) ? 0 : 2)} ${unit}`;
  const signPrefix = row.sign === -1 ? "Αφαίρεση (-): " : "";
  if (dims.length <= 1) {
    if (cfg.mode === "count") {
      return `${signPrefix}${row.location} : ${cfg.countLabel} ${symbol} = ${row.sign === -1 ? "-" : ""}${absQtyText}`;
    }
    return `${signPrefix}${row.location} : ${symbol} = ${row.sign === -1 ? "-" : ""}${absQtyText}`;
  }
  return `${signPrefix}${row.location} : ${dims.join(" × ")} = ${row.sign === -1 ? "-" : ""}${absQtyText}`;
}

export type EffectiveBudgetTier = "under_1_5m" | "1_5m_to_5m" | "over_5m" | "over_10m";

export function resolveProjectTier(
  project: PublicWorkProject,
  estimatedNetTotal?: number
): EffectiveBudgetTier {
  if (project.budgetTier && project.budgetTier !== "auto") {
    return project.budgetTier;
  }
  const refAmount = estimatedNetTotal ?? project.studyBudget;
  if (refAmount > 10_000_000) return "over_10m";
  if (refAmount > 5_000_000) return "over_5m";
  if (refAmount >= 1_500_000) return "1_5m_to_5m";
  return "under_1_5m";
}

export function getTierLabel(tier: EffectiveBudgetTier): string {
  switch (tier) {
    case "under_1_5m":
      return "Έργα < 1,5 εκ. €";
    case "1_5m_to_5m":
      return "Έργα 1,5 – 5 εκ. €";
    case "over_5m":
      return "Έργα > 5 εκ. €";
    case "over_10m":
      return "Έργα > 10 εκ. €";
  }
}

export function getPriceForTier(
  item: {
    unitPrice: number;
    priceUnder1_5M?: number;
    price1_5MTo5M?: number;
    priceOver5M?: number;
    priceOver10M?: number;
  },
  tier: EffectiveBudgetTier
): number {
  if (tier === "under_1_5m") return item.priceUnder1_5M ?? item.unitPrice;
  if (tier === "1_5m_to_5m") return item.price1_5MTo5M ?? item.unitPrice;
  if (tier === "over_10m") return item.priceOver10M ?? item.priceOver5M ?? item.unitPrice;
  return item.priceOver5M ?? item.unitPrice;
}

export interface ProjectFinancialSummary {
  boqBaseContract: number;
  geoeContract: number;
  afterDiscountContract: number;
  contingenciesAmount: number;
  contractNet: number;
  contractVat: number;
  contractGross: number;
  studyGeoe: number;
  studyContingencies: number;
  studyAekk: number;
  studyArchaeology: number;
  studyRevision: number;
  studyTotalNet: number;
  studyTotalVat: number;
  studyTotalGross: number;
  effectiveTier: EffectiveBudgetTier;

  prevWorks: number;
  prevAfterDiscount: number;

  currentWorks: number;
  currentGeoe: number;
  currentAfterDiscount: number;
  currentWithholdings: number;
  currentVat: number;
  currentNetPayable: number;

  cumulativeWorks: number;
  cumulativeAfterDiscount: number;
  certifiedNet: number;
  certifiedPercent: number;
  remainingNet: number;
}

export function calculateProjectFinancials(project: PublicWorkProject): ProjectFinancialSummary {
  const geoeRate = project.geoeIncludedInPrices ? 0 : project.geoePercent / 100;
  const discountMultiplier = Math.max(0, 1 - project.discountPercent / 100);
  const vatRate = project.vatPercent / 100;
  const withholdingRate = project.withholdingPercent / 100;
  const contingenciesRate = project.contingenciesPercent / 100;
  const revisionRate = (project.revisionPercent ?? 0) / 100;

  let boqBaseContract = 0;
  let prevWorks = 0;
  let currentWorks = 0;

  for (const item of project.boqItems) {
    boqBaseContract += item.contractQty * item.unitPrice;
    prevWorks += item.prevCertifiedQty * item.unitPrice;
    currentWorks += item.currentQty * item.unitPrice;
  }

  const effectiveBaseContract = boqBaseContract > 0 ? boqBaseContract : project.studyBudget;
  const geoeContract = effectiveBaseContract * geoeRate;
  const studyGeoe = geoeContract;
  const studyWithGeoe = effectiveBaseContract + studyGeoe;
  const studyContingencies = studyWithGeoe * contingenciesRate;
  const studyAekk = Math.max(0, Number(project.aekkAmount ?? 0));
  const studyArchaeology = Math.max(0, Number(project.archaeologyAmount ?? 0));
  const revisionBase = studyWithGeoe + studyContingencies + studyAekk + studyArchaeology;
  const studyRevision =
    project.revisionMode === "amount"
      ? Math.max(0, Number(project.revisionAmount ?? 0))
      : revisionBase * revisionRate;
  const studyTotalNet = revisionBase + studyRevision;
  const studyTotalVat = studyTotalNet * vatRate;
  const studyTotalGross = studyTotalNet + studyTotalVat;
  const effectiveTier = resolveProjectTier(project, studyTotalNet);

  const afterDiscountContract = (effectiveBaseContract + geoeContract) * discountMultiplier;
  const contingenciesAmount = afterDiscountContract * contingenciesRate;
  const contractNet = afterDiscountContract + contingenciesAmount;
  const contractVat = contractNet * vatRate;
  const contractGross = contractNet + contractVat;

  const prevGeoe = prevWorks * geoeRate;
  const prevAfterDiscount = (prevWorks + prevGeoe) * discountMultiplier;

  const currentGeoe = currentWorks * geoeRate;
  const currentAfterDiscount = (currentWorks + currentGeoe) * discountMultiplier;
  const currentWithholdings = currentAfterDiscount * withholdingRate;
  const currentVat = currentAfterDiscount * vatRate;
  const currentNetPayable = currentAfterDiscount + currentVat - currentWithholdings;

  const cumulativeWorks = prevWorks + currentWorks;
  const cumulativeAfterDiscount = prevAfterDiscount + currentAfterDiscount;

  const baseForPercent = afterDiscountContract > 0 ? afterDiscountContract : 1;
  const certifiedPercent = Math.min(100, Math.round((cumulativeAfterDiscount / baseForPercent) * 1000) / 10);
  const remainingNet = Math.max(0, afterDiscountContract - cumulativeAfterDiscount);

  return {
    boqBaseContract: effectiveBaseContract,
    geoeContract,
    afterDiscountContract,
    contingenciesAmount,
    contractNet,
    contractVat,
    contractGross,
    studyGeoe,
    studyContingencies,
    studyAekk,
    studyArchaeology,
    studyRevision,
    studyTotalNet,
    studyTotalVat,
    studyTotalGross,
    effectiveTier,
    prevWorks,
    prevAfterDiscount,
    currentWorks,
    currentGeoe,
    currentAfterDiscount,
    currentWithholdings,
    currentVat,
    currentNetPayable,
    cumulativeWorks,
    cumulativeAfterDiscount,
    certifiedNet: cumulativeAfterDiscount,
    certifiedPercent,
    remainingNet,
  };
}

function intToGreekWords(n: number, gender: "neuter" | "feminine"): string {
  if (n === 0) return "μηδέν";

  const unitsNeuter = [
    "",
    "ένα",
    "δύο",
    "τρία",
    "τέσσερα",
    "πέντε",
    "έξι",
    "επτά",
    "οκτώ",
    "εννέα",
  ];
  const unitsFem = [
    "",
    "μία",
    "δύο",
    "τρεις",
    "τέσσερις",
    "πέντε",
    "έξι",
    "επτά",
    "οκτώ",
    "εννέα",
  ];
  const teens = [
    "δέκα",
    "έντεκα",
    "δώδεκα",
    "δεκατρία",
    "δεκατέσσερα",
    "δεκαπέντε",
    "δεκαέξι",
    "δεκαεπτά",
    "δεκαοκτώ",
    "δεκαεννέα",
  ];
  const teensFem = [
    "δέκα",
    "έντεκα",
    "δώδεκα",
    "δεκατρείς",
    "δεκατέσσερις",
    "δεκαπέντε",
    "δεκαέξι",
    "δεκαεπτά",
    "δεκαοκτώ",
    "δεκαεννέα",
  ];
  const tens = [
    "",
    "δέκα",
    "είκοσι",
    "τριάντα",
    "σαράντα",
    "πενήντα",
    "εξήντα",
    "εβδομήντα",
    "ογδόντα",
    "ενενήντα",
  ];
  const hundredsNeuter = [
    "",
    "εκατό",
    "διακόσια",
    "τριακόσια",
    "τετρακόσια",
    "πεντακόσια",
    "εξακόσια",
    "επτακόσια",
    "οκτακόσια",
    "εννιακόσια",
  ];
  const hundredsFem = [
    "",
    "εκατό",
    "διακόσιες",
    "τριακόσιες",
    "τετρακόσιες",
    "πεντακόσιες",
    "εξακόσιες",
    "επτακόσιες",
    "οκτακόσιες",
    "εννιακόσιες",
  ];

  const convertUnder1000 = (num: number, g: "neuter" | "feminine"): string => {
    const parts: string[] = [];
    const h = Math.floor(num / 100);
    const rem = num % 100;
    if (h > 0) {
      if (h === 1 && rem > 0) {
        parts.push("εκατόν");
      } else {
        parts.push(g === "feminine" ? hundredsFem[h] : hundredsNeuter[h]);
      }
    }
    if (rem >= 10 && rem < 20) {
      parts.push(g === "feminine" ? teensFem[rem - 10] : teens[rem - 10]);
    } else {
      const t = Math.floor(rem / 10);
      const u = rem % 10;
      if (t > 0) parts.push(tens[t]);
      if (u > 0) parts.push(g === "feminine" ? unitsFem[u] : unitsNeuter[u]);
    }
    return parts.join(" ");
  };

  const parts: string[] = [];
  const millions = Math.floor(n / 1_000_000);
  const thousands = Math.floor((n % 1_000_000) / 1_000);
  const rest = n % 1_000;

  if (millions > 0) {
    if (millions === 1) {
      parts.push("ένα εκατομμύριο");
    } else {
      parts.push(`${convertUnder1000(millions, "neuter")} εκατομμύρια`);
    }
  }
  if (thousands > 0) {
    if (thousands === 1) {
      parts.push("χίλια");
    } else {
      parts.push(`${convertUnder1000(thousands, "feminine")} χιλιάδες`);
    }
  }
  if (rest > 0) {
    parts.push(convertUnder1000(rest, gender));
  }
  return parts.join(" ");
}

export function formatEuroInWords(amount: number): string {
  const safe = Math.max(0, Number.isFinite(amount) ? amount : 0);
  const totalCents = Math.round(safe * 100);
  const euros = Math.floor(totalCents / 100);
  const cents = totalCents % 100;

  const euroWords = intToGreekWords(euros, "neuter");
  let result = `${euroWords} ευρώ`;
  if (cents > 0) {
    const centWords = intToGreekWords(cents, "neuter");
    const centUnit = cents === 1 ? "λεπτό" : "λεπτά";
    result += ` και ${centWords} ${centUnit}`;
  }
  return result.charAt(0).toUpperCase() + result.slice(1);
}

export function formatEuro(value: number): string {
  return new Intl.NumberFormat("el-GR", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatNumber(value: number, decimals = 2): string {
  return new Intl.NumberFormat("el-GR", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

export function exportBoqToCsv(project: PublicWorkProject, financials: ProjectFinancialSummary): void {
  const headers = [
    "Α/Α",
    "Α.Τ.",
    "Κωδικός Άρθρου",
    "Περιγραφή Εργασίας",
    "Μ.Μ.",
    "Συμβατική Ποσότητα",
    "Προηγούμενος Λογαριασμός",
    "Παρών Λογαριασμός",
    "Σύνολο Πιστοποιημένο",
    "Τιμή Μονάδας (€)",
    "Ποσό Παρόντος (€)",
    "Συνολικό Ποσό (€)",
  ];

  const categoryGroups = groupBoqItemsByCategory(project);
  const rows: string[] = [];
  categoryGroups.forEach((group) => {
    if (group.categoryNumber !== null) {
      rows.push(
        `"Α/Α ${group.categoryNumber}";"";"";"ΚΑΤΗΓΟΡΙΑ ${group.categoryNumber}: ${group.name.replace(/"/g, '""')}";;;;;;;;`
      );
    }
    group.items.forEach(({ item, categoryAa, globalAt }) => {
      const totalQty = item.prevCertifiedQty + item.currentQty;
      const currentAmount = item.currentQty * item.unitPrice;
      const totalAmount = totalQty * item.unitPrice;
      rows.push(
        [
          String(categoryAa),
          `"Α.Τ. ${globalAt}"`,
          `"${item.code.replace(/"/g, '""')}"`,
          `"${item.description.replace(/"/g, '""')}"`,
          `"${item.unit}"`,
          item.contractQty.toFixed(2),
          item.prevCertifiedQty.toFixed(2),
          item.currentQty.toFixed(2),
          totalQty.toFixed(2),
          item.unitPrice.toFixed(2),
          currentAmount.toFixed(2),
          totalAmount.toFixed(2),
        ].join(";")
      );
    });
  });

  const summaryRows = [
    "",
    `"";"";"";"Σύνολο Εργασιών Παρόντος Λογαριασμού";;;;;;;"${financials.currentWorks.toFixed(2)}"`,
    `"";"";"";"Γ.Ε. & Ο.Ε. (${project.geoeIncludedInPrices ? "Ενσωματωμένο" : project.geoePercent + "%"})";;;;;;;"${financials.currentGeoe.toFixed(2)}"`,
    `"";"";"";"Έκπτωση Αναδόχου (${project.discountPercent}%) — Καθαρό Ποσό";;;;;;;"${financials.currentAfterDiscount.toFixed(2)}"`,
    `"";"";"";"Φ.Π.Α. (${project.vatPercent}%)";;;;;;;"${financials.currentVat.toFixed(2)}"`,
    `"";"";"";"Κρατήσεις (${project.withholdingPercent}%)";;;;;;;"-${financials.currentWithholdings.toFixed(2)}"`,
    `"";"";"";"ΠΛΗΡΩΤΕΟ ΠΟΣΟ ΠΑΡΟΝΤΟΣ (${project.accountNumber}ος ΛΟΓΑΡΙΑΣΜΟΣ)";;;;;;;"${financials.currentNetPayable.toFixed(2)}"`,
  ];

  const csvContent = "\uFEFF" + [headers.join(";"), ...rows, ...summaryRows].join("\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `Logariasmos_${project.accountNumber}_${project.khmdisCode || project.id}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export type BudgetTableRow =
  | {
      kind: "catHeader";
      categoryNumber: number;
      name: string;
      estHeight: number;
    }
  | {
      kind: "item";
      categoryAa: number;
      globalAt: number;
      code: string;
      description: string;
      unit: string;
      contractQty: number;
      unitPrice: number;
      partialAmount: number;
      estHeight: number;
    }
  | {
      kind: "catSubtotal";
      label: string;
      subtotalAmount: number;
      estHeight: number;
    };

export interface BudgetPage {
  pageNumber: number;
  totalPages: number;
  rows: BudgetTableRow[];
  broughtForward: { partial: number; total: number } | null;
  carriedForward: { partial: number; total: number } | null;
}

export function buildPaginatedBudgetPages(project: PublicWorkProject): BudgetPage[] {
  const categoryGroups = groupBoqItemsByCategory(project);
  const hasNamedCategories = categoryGroups.some((g) => g.categoryNumber !== null);
  const logicalRows: BudgetTableRow[] = [];

  categoryGroups.forEach((group) => {
    if (group.items.length === 0 && group.categoryNumber === null) return;

    if (group.categoryNumber !== null) {
      const catLines = Math.max(1, Math.ceil(Math.max(1, group.name.length) / 68));
      logicalRows.push({
        kind: "catHeader",
        categoryNumber: group.categoryNumber,
        name: group.name,
        estHeight: Math.max(22, catLines * 14 + 8),
      });
    }

    let groupSum = 0;
    group.items.forEach(({ item, categoryAa, globalAt }) => {
      const partialAmount = Number((item.contractQty * item.unitPrice).toFixed(2));
      groupSum = Number((groupSum + partialAmount).toFixed(2));
      const descLines = Math.max(1, Math.ceil(Math.max(1, item.description.length) / 30));
      logicalRows.push({
        kind: "item",
        categoryAa,
        globalAt,
        code: item.code,
        description: item.description,
        unit: item.unit,
        contractQty: item.contractQty,
        unitPrice: item.unitPrice,
        partialAmount,
        estHeight: Math.max(22, descLines * 14 + 8),
      });
    });

    if (group.items.length > 0) {
      const label =
        group.categoryNumber !== null
          ? `Σύνολο Κατηγορίας ${group.categoryNumber} (${group.name})`
          : hasNamedCategories
            ? "Σύνολο Λοιπών Εργασιών (Χωρίς Κατηγορία)"
            : "Σύνολο Δαπάνης Εργασιών";
      logicalRows.push({
        kind: "catSubtotal",
        label,
        subtotalAmount: groupSum,
        estHeight: 24,
      });
    }
  });

  const FIRST_PAGE_PT = 400;
  const NEXT_PAGE_PT = 520;

  const pages: BudgetPage[] = [];
  let currentRows: BudgetTableRow[] = [];
  let usedHeight = 0;
  let runningPartial = 0;
  let runningTotal = 0;
  let pendingBroughtForward: { partial: number; total: number } | null = null;

  for (let i = 0; i < logicalRows.length; i++) {
    const row = logicalRows[i];
    const maxPt = pages.length === 0 ? FIRST_PAGE_PT : NEXT_PAGE_PT;
    const nextRow = logicalRows[i + 1];
    const lookaheadHeight =
      row.kind === "catHeader" && nextRow ? row.estHeight + nextRow.estHeight : row.estHeight;

    if (currentRows.length > 0 && usedHeight + lookaheadHeight > maxPt) {
      const carrySnapshot = {
        partial: Number(runningPartial.toFixed(2)),
        total: Number(runningTotal.toFixed(2)),
      };
      pages.push({
        pageNumber: pages.length + 1,
        totalPages: 0,
        rows: currentRows,
        broughtForward: pendingBroughtForward,
        carriedForward: carrySnapshot,
      });
      currentRows = [];
      usedHeight = 0;
      pendingBroughtForward = carrySnapshot;
    }

    currentRows.push(row);
    usedHeight += row.estHeight;

    if (row.kind === "item") {
      runningPartial = Number((runningPartial + row.partialAmount).toFixed(2));
    } else if (row.kind === "catSubtotal") {
      runningTotal = Number((runningTotal + row.subtotalAmount).toFixed(2));
      runningPartial = 0;
    }
  }

  pages.push({
    pageNumber: pages.length + 1,
    totalPages: 0,
    rows: currentRows,
    broughtForward: pendingBroughtForward,
    carriedForward: null,
  });

  const totalPages = pages.length;
  return pages.map((p) => ({ ...p, totalPages }));
}

export function exportFullBudgetWorkbook(
  project: PublicWorkProject,
  financials: ProjectFinancialSummary
): void {
  const wb = XLSX.utils.book_new();

  // Sheet 1: Προϋπολογισμός Μελέτης (Α/Α ανά κατηγορία, Α.Τ. 1..Ν, Μερική & Ολική Δαπάνη, Σε/Από Μεταφορά, Calibri 10pt & wrapText)
  const categoryGroups = groupBoqItemsByCategory(project);
  const budgetPages = buildPaginatedBudgetPages(project);

  const budgetRows: Array<Array<string | number>> = [
    ["ΠΡΟΥΠΟΛΟΓΙΣΜΟΣ ΜΕΛΕΤΗΣ ΔΗΜΟΣΙΟΥ ΕΡΓΟΥ", "", "", "", "", "", "", "", ""],
    ["Έργο:", project.title, "", "", "", "", "", "", ""],
    ["Φορέας:", project.authority, "", "", "", "ΚΗΜΔΗΣ:", project.khmdisCode || "—", "", ""],
    [],
  ];
  const budgetMerges: XLSXRaw.Range[] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 8 } },
    { s: { r: 1, c: 1 }, e: { r: 1, c: 8 } },
    { s: { r: 2, c: 1 }, e: { r: 2, c: 4 } },
    { s: { r: 2, c: 6 }, e: { r: 2, c: 8 } },
  ];
  const budgetRowHeights: XLSXRaw.RowInfo[] = [
    { hpt: 22 },
    { hpt: 24 },
    { hpt: 20 },
    { hpt: 8 },
  ];

  const budgetHeaderRows: number[] = [];
  const budgetCategoryRows: number[] = [];
  const budgetSubtotalRows: number[] = [];
  const budgetCarryRows: number[] = [];
  const budgetBoldRows: number[] = [0];

  const pushBudgetHeader = () => {
    budgetHeaderRows.push(budgetRows.length);
    budgetRows.push([
      "Α/Α",
      "Α.Τ.",
      "Κωδικός",
      "Περιγραφή Εργασίας",
      "Μ.Μ.",
      "Ποσότητα",
      "Τιμή Μον. (€)",
      "Μερική Δαπάνη (€)",
      "Ολική Δαπάνη (€)",
    ]);
    budgetRowHeights.push({ hpt: 24 });
  };

  budgetPages.forEach((page) => {
    if (page.pageNumber > 1) {
      budgetBoldRows.push(budgetRows.length);
      budgetRows.push([`Σελίδα ${page.pageNumber} από ${page.totalPages}`, "", "", "", "", "", "", "", ""]);
      budgetMerges.push({
        s: { r: budgetRows.length - 1, c: 0 },
        e: { r: budgetRows.length - 1, c: 8 },
      });
      budgetRowHeights.push({ hpt: 18 });
    }
    pushBudgetHeader();

    if (page.broughtForward) {
      const rIdx = budgetRows.length;
      budgetCarryRows.push(rIdx);
      budgetRows.push([
        "",
        "",
        "",
        "ΑΠΟ ΜΕΤΑΦΟΡΑ",
        "",
        "",
        "",
        page.broughtForward.partial > 0 ? Number(page.broughtForward.partial.toFixed(2)) : "",
        page.broughtForward.total > 0 ? Number(page.broughtForward.total.toFixed(2)) : "",
      ]);
      budgetMerges.push({ s: { r: rIdx, c: 0 }, e: { r: rIdx, c: 6 } });
      budgetRowHeights.push({ hpt: 20 });
    }

    page.rows.forEach((row) => {
      if (row.kind === "catHeader") {
        const rIdx = budgetRows.length;
        budgetCategoryRows.push(rIdx);
        budgetRows.push([
          `Α/Α ${row.categoryNumber}`,
          "",
          "",
          `ΚΑΤΗΓΟΡΙΑ ${row.categoryNumber}: ${row.name}`,
          "",
          "",
          "",
          "",
          "",
        ]);
        budgetMerges.push({ s: { r: rIdx, c: 0 }, e: { r: rIdx, c: 2 } });
        budgetMerges.push({ s: { r: rIdx, c: 3 }, e: { r: rIdx, c: 8 } });
        const catWrapped = Math.max(1, Math.ceil(row.name.length / 55));
        budgetRowHeights.push({ hpt: Math.max(21, catWrapped * 14 + 6) });
      } else if (row.kind === "item") {
        budgetRows.push([
          row.categoryAa,
          `Α.Τ. ${row.globalAt}`,
          row.code,
          row.description,
          row.unit,
          Number(row.contractQty.toFixed(2)),
          Number(row.unitPrice.toFixed(2)),
          Number(row.partialAmount.toFixed(2)),
          "",
        ]);
        const wrapped = Math.max(1, Math.ceil(row.description.length / 36));
        budgetRowHeights.push({ hpt: Math.max(20, wrapped * 14 + 6) });
      } else {
        const rIdx = budgetRows.length;
        budgetSubtotalRows.push(rIdx);
        budgetRows.push([
          "",
          "",
          "",
          row.label,
          "",
          "",
          "",
          "",
          Number(row.subtotalAmount.toFixed(2)),
        ]);
        budgetMerges.push({ s: { r: rIdx, c: 3 }, e: { r: rIdx, c: 6 } });
        budgetRowHeights.push({ hpt: 21 });
      }
    });

    if (page.carriedForward) {
      const rIdx = budgetRows.length;
      budgetCarryRows.push(rIdx);
      budgetRows.push([
        "",
        "",
        "",
        "ΣΕ ΜΕΤΑΦΟΡΑ",
        "",
        "",
        "",
        page.carriedForward.partial > 0 ? Number(page.carriedForward.partial.toFixed(2)) : "",
        page.carriedForward.total > 0 ? Number(page.carriedForward.total.toFixed(2)) : "",
      ]);
      budgetMerges.push({ s: { r: rIdx, c: 0 }, e: { r: rIdx, c: 6 } });
      budgetRowHeights.push({ hpt: 20 });
      budgetRows.push([]);
      budgetRowHeights.push({ hpt: 10 });
    }
  });

  budgetRows.push([]);
  budgetRowHeights.push({ hpt: 8 });
  const revisionRowLabel =
    project.revisionMode === "amount"
      ? "Αναθεώρηση (Ποσό Στρογγυλοποίησης)"
      : `Αναθεώρηση (${project.revisionPercent ?? 0}%)`;

  const summaryStartRows: Array<[string, string | number, boolean?]> = [
    ["Δαπάνη Εργασιών Μελέτης (Σύνολο Ολικών Δαπανών)", Number(financials.boqBaseContract.toFixed(2)), true],
    [
      `Γ.Ε. & Ο.Ε. (${project.geoeIncludedInPrices ? "Ενσωματωμένο" : project.geoePercent + "%"})`,
      Number(financials.studyGeoe.toFixed(2)),
    ],
    [`Απρόβλεπτα (${project.contingenciesPercent}%)`, Number(financials.studyContingencies.toFixed(2))],
    ...(financials.studyAekk > 0
      ? [["Α.Ε.Κ.Κ. (Απόβλητα Εκσκαφών, Κατασκευών & Κατεδαφίσεων)", Number(financials.studyAekk.toFixed(2))] as [string, number]]
      : []),
    ...(financials.studyArchaeology > 0
      ? [["Αρχαιολογία (Αρχαιολογικές Εργασίες)", Number(financials.studyArchaeology.toFixed(2))] as [string, number]]
      : []),
    ...(financials.studyRevision > 0
      ? [[revisionRowLabel, Number(financials.studyRevision.toFixed(2))] as [string, number]]
      : []),
    ["Σύνολο Προϋπολογισμού Μελέτης (χωρίς ΦΠΑ)", Number(financials.studyTotalNet.toFixed(2)), true],
    [`Φ.Π.Α. (${project.vatPercent}%)`, Number(financials.studyTotalVat.toFixed(2))],
    ["ΓΕΝΙΚΟ ΣΥΝΟΛΟ ΠΡΟΥΠΟΛΟΓΙΣΜΟΥ ΜΕΛΕΤΗΣ", Number(financials.studyTotalGross.toFixed(2)), true],
    ["Ολογράφως:", formatEuroInWords(financials.studyTotalGross), true],
  ];
  summaryStartRows.forEach(([label, val, bold]) => {
    const rIdx = budgetRows.length;
    if (bold) budgetSubtotalRows.push(rIdx);
    budgetRows.push(["", "", "", label, "", "", "", "", val]);
    budgetMerges.push({ s: { r: rIdx, c: 3 }, e: { r: rIdx, c: 7 } });
    budgetRowHeights.push({ hpt: 21 });
  });

  const wsBudget = XLSX.utils.aoa_to_sheet(budgetRows);
  wsBudget["!cols"] = [
    { wch: 6 },
    { wch: 9 },
    { wch: 11 },
    { wch: 36 },
    { wch: 7 },
    { wch: 11 },
    { wch: 11 },
    { wch: 13 },
    { wch: 13 },
  ];
  wsBudget["!merges"] = budgetMerges;
  wsBudget["!rows"] = budgetRowHeights;
  wsBudget["!margins"] = { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.25, footer: 0.25 };
  (wsBudget as Record<string, unknown>)["!pageSetup"] = {
    paperSize: 9,
    orientation: "portrait",
    fitToWidth: 1,
    fitToHeight: 0,
  };
  styleWorksheet(wsBudget, {
    headerRows: budgetHeaderRows,
    categoryRows: budgetCategoryRows,
    subtotalRows: budgetSubtotalRows,
    carryRows: budgetCarryRows,
    boldRows: budgetBoldRows,
    centerCols: [0, 1, 4],
    rightCols: [5, 6, 7, 8],
    currencyCols: [6, 7, 8],
    borderedFromRow: 4,
  });
  XLSX.utils.book_append_sheet(wb, wsBudget, "Προϋπολογισμός");

  const orderedEntries = categoryGroups.flatMap((g) => g.items);

  // Sheet 1b: Αναλυτικό Τιμολόγιο (με Α/Α ανά κατηγορία, Α.Τ. 1..Ν, Ολογράφως, Κλίμακες & Αναθεώρηση)
  const tariffRows: Array<Array<string | number>> = [
    ["ΑΝΑΛΥΤΙΚΟ ΤΙΜΟΛΟΓΙΟ ΜΕΛΕΤΗΣ — ΚΛΙΜΑΚΕΣ ΕΡΓΩΝ & ΑΝΑΘΕΩΡΗΣΗ"],
    ["Έργο:", project.title, "Ενεργή Κλίμακα:", getTierLabel(financials.effectiveTier)],
    [],
    [
      "Α/Α",
      "Α.Τ.",
      "Κωδικός",
      "Περιγραφή Εργασίας",
      "Μ.Μ.",
      "Ενεργή Τιμή (€)",
      "Επιγραμματικά (Ολογράφως)",
      "Έργα < 1,5 εκ. €",
      "Ολογράφως (<1,5εκ)",
      "Έργα 1,5–5 εκ. €",
      "Ολογράφως (1,5–5εκ)",
      "Έργα > 5 εκ. €",
      "Ολογράφως (>5εκ)",
      "Έργα > 10 εκ. €",
      "Ολογράφως (>10εκ)",
      "Κωδ. Αναθεώρησης",
      "Τιμή Αναθεώρησης (€)",
      "Ολογράφως Αναθεώρησης",
    ],
  ];
  const tariffRowHeights: XLSXRaw.RowInfo[] = [
    { hpt: 22 },
    { hpt: 22 },
    { hpt: 8 },
    { hpt: 26 },
  ];
  const tariffCategoryRows: number[] = [];
  const tariffMerges: XLSXRaw.Range[] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 17 } }];

  categoryGroups.forEach((group) => {
    if (group.categoryNumber !== null) {
      const rIdx = tariffRows.length;
      tariffCategoryRows.push(rIdx);
      tariffRows.push([
        `Α/Α ${group.categoryNumber}`,
        "",
        "",
        `ΚΑΤΗΓΟΡΙΑ ${group.categoryNumber}: ${group.name}`,
        "", "", "", "", "", "", "", "", "", "", "", "", "", "",
      ]);
      tariffMerges.push({ s: { r: rIdx, c: 3 }, e: { r: rIdx, c: 17 } });
      tariffRowHeights.push({ hpt: 21 });
    }
    group.items.forEach(({ item, categoryAa, globalAt }) => {
      const p1 = item.priceUnder1_5M ?? item.unitPrice;
      const p2 = item.price1_5MTo5M ?? Number((item.unitPrice * 0.94).toFixed(2));
      const p3 = item.priceOver5M ?? Number((item.unitPrice * 0.88).toFixed(2));
      const p4 = item.priceOver10M;
      const revP = item.revisionPrice ?? item.unitPrice;
      tariffRows.push([
        categoryAa,
        `Α.Τ. ${globalAt}`,
        item.code,
        item.description,
        item.unit,
        Number(item.unitPrice.toFixed(2)),
        formatEuroInWords(item.unitPrice),
        Number(p1.toFixed(2)),
        formatEuroInWords(p1),
        Number(p2.toFixed(2)),
        formatEuroInWords(p2),
        Number(p3.toFixed(2)),
        formatEuroInWords(p3),
        p4 !== undefined ? Number(p4.toFixed(2)) : "",
        p4 !== undefined ? formatEuroInWords(p4) : "",
        item.revisionCode || `ΑΝΑΘ-${item.code}`,
        Number(revP.toFixed(2)),
        formatEuroInWords(revP),
      ]);
      const wrapped = Math.max(1, Math.ceil(item.description.length / 40));
      tariffRowHeights.push({ hpt: Math.max(22, wrapped * 14 + 6) });
    });
  });

  const wsTariff = XLSX.utils.aoa_to_sheet(tariffRows);
  wsTariff["!cols"] = [
    { wch: 6 },
    { wch: 9 },
    { wch: 12 },
    { wch: 42 },
    { wch: 7 },
    { wch: 13 },
    { wch: 24 },
    { wch: 13 },
    { wch: 24 },
    { wch: 13 },
    { wch: 24 },
    { wch: 13 },
    { wch: 24 },
    { wch: 13 },
    { wch: 24 },
    { wch: 14 },
    { wch: 14 },
    { wch: 24 },
  ];
  wsTariff["!merges"] = tariffMerges;
  wsTariff["!rows"] = tariffRowHeights;
  styleWorksheet(wsTariff, {
    headerRows: [3],
    categoryRows: tariffCategoryRows,
    boldRows: [0],
    centerCols: [0, 1, 4],
    currencyCols: [5, 7, 9, 11, 13, 16],
    borderedFromRow: 3,
  });
  XLSX.utils.book_append_sheet(wb, wsTariff, "Αναλυτικό Τιμολόγιο");

  // Sheet 2: Αναλυτικές Προμετρήσεις (Μορφή Α4 σε πλάτος, ΠΡΟΜ.ΣΧ. στην αρχή, Α/Α ανά κατηγορία & Α.Τ. 1..Ν)
  const measurements = project.measurements || [];
  const measurementRows: Array<Array<string | number>> = [
    ["ΑΝΑΛΥΤΙΚΟΣ ΠΙΝΑΚΑΣ ΠΡΟΜΕΤΡΗΣΕΩΝ ΜΕΛΕΤΗΣ", "", ""],
    [`Έργο: ${project.title}`, "", ""],
    ["", "", ""],
  ];
  const measMerges: XLSXRaw.Range[] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 2 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 2 } },
  ];
  const measRowHeights: XLSXRaw.RowInfo[] = [
    { hpt: 22 },
    { hpt: 20 },
    { hpt: 8 },
  ];
  const measCategoryRows: number[] = [];
  const measHeaderItemRows: number[] = [];
  const measBoldRows: number[] = [0];

  categoryGroups.forEach((group) => {
    if (group.categoryNumber !== null) {
      const catRowIdx = measurementRows.length;
      measCategoryRows.push(catRowIdx);
      measurementRows.push([
        `Α/Α ${group.categoryNumber}`,
        `ΚΑΤΗΓΟΡΙΑ ${group.categoryNumber}: ${group.name}`,
        "",
      ]);
      measMerges.push({ s: { r: catRowIdx, c: 1 }, e: { r: catRowIdx, c: 2 } });
      measRowHeights.push({ hpt: 21 });
    }

    group.items.forEach(({ item, categoryAa, globalAt }) => {
      const promRows = measurements.filter(
        (m) => m.boqItemId === item.id && m.phase === "prometrisi"
      );
      const { symbol, phrase } = getQuantitySummaryMeta(item.unit);
      const refTrimmed = item.takeoffReference?.trim() || "";
      const totalFormatted = `${symbol} = ${formatNumber(item.contractQty)} ${item.unit}`;

      const headerRowIdx = measurementRows.length;
      measHeaderItemRows.push(headerRowIdx);
      const headerText = `${categoryAa}. [${item.code}] ${item.description} ( Α.Τ. ${globalAt} )`;
      measurementRows.push([headerText, "", ""]);
      measMerges.push({ s: { r: headerRowIdx, c: 0 }, e: { r: headerRowIdx, c: 2 } });
      const wrappedHeaderLines = Math.max(1, Math.ceil(headerText.length / 82));
      measRowHeights.push({ hpt: Math.max(20, wrappedHeaderLines * 15 + 5) });

      if (refTrimmed) {
        const refRowIdx = measurementRows.length;
        measurementRows.push([
          `Επισυνάπτεται το Προμ. Σχέδιο ( ${refTrimmed} ) και είναι :`,
          "",
          "",
        ]);
        measMerges.push({ s: { r: refRowIdx, c: 0 }, e: { r: refRowIdx, c: 2 } });
        measRowHeights.push({ hpt: 18 });
      }

      promRows.forEach((r, rIdx) => {
        const expr = formatMeasurementLineExpression(r, item.unit);
        measurementRows.push([`${toRomanNumeral(rIdx + 1)})`, expr, ""]);
        const wrappedExprLines = Math.max(1, Math.ceil(expr.length / 64));
        measRowHeights.push({ hpt: Math.max(18, wrappedExprLines * 14 + 4) });
      });

      const sumRowIdx = measurementRows.length;
      measBoldRows.push(sumRowIdx);
      const summaryLead = refTrimmed
        ? `Από προμετρητικό σχέδιο (${refTrimmed}) [${item.code}] ${phrase} : ${totalFormatted}`
        : `Από προμέτρηση, ${phrase} [${item.code}] : ${totalFormatted}`;
      measurementRows.push([summaryLead, "", totalFormatted]);
      measMerges.push({ s: { r: sumRowIdx, c: 0 }, e: { r: sumRowIdx, c: 1 } });
      const wrappedSumLines = Math.max(1, Math.ceil(summaryLead.length / 68));
      measRowHeights.push({ hpt: Math.max(19, wrappedSumLines * 14 + 5) });

      measurementRows.push(["", "", ""]);
      measRowHeights.push({ hpt: 8 });
    });
  });

  const wsMeas = XLSX.utils.aoa_to_sheet(measurementRows);
  wsMeas["!cols"] = [{ wch: 7 }, { wch: 68 }, { wch: 18 }];
  wsMeas["!merges"] = measMerges;
  wsMeas["!rows"] = measRowHeights;
  wsMeas["!margins"] = { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.25, footer: 0.25 };
  (wsMeas as Record<string, unknown>)["!pageSetup"] = {
    paperSize: 9,
    orientation: "portrait",
    fitToWidth: 1,
    fitToHeight: 0,
  };
  styleWorksheet(wsMeas, {
    categoryRows: measCategoryRows,
    subtotalRows: measHeaderItemRows,
    boldRows: measBoldRows,
    centerCols: [0],
    rightCols: [2],
    borderedFromRow: 3,
  });
  XLSX.utils.book_append_sheet(wb, wsMeas, "Προμετρήσεις");

  // Sheet 2b: Αναλυτικές Επιμετρήσεις (Διαστάσεις)
  const dimRows: Array<Array<string | number>> = [
    ["ΑΝΑΛΥΤΙΚΕΣ ΔΙΑΣΤΑΣΕΙΣ ΠΡΟΜΕΤΡΗΣΕΩΝ & ΕΠΙΜΕΤΡΗΣΕΩΝ"],
    ["Έργο:", project.title],
    [],
    [
      "Α/Α",
      "Α.Τ.",
      "Κωδικός Άρθρου",
      "Περιγραφή Άρθρου",
      "Φάση",
      "Θέση / Τμήμα",
      "Πρόσημο",
      "Πλήθος",
      "Μήκος",
      "Πλάτος",
      "Ύψος/Πάχος",
      "Μερικό Άθροισμα",
      "Μ.Μ.",
    ],
  ];
  const dimRowHeights: XLSXRaw.RowInfo[] = [
    { hpt: 22 },
    { hpt: 20 },
    { hpt: 8 },
    { hpt: 24 },
  ];
  const entryById = new Map(orderedEntries.map((entry) => [entry.item.id, entry]));
  for (const row of measurements) {
    const entry = entryById.get(row.boqItemId);
    if (!entry) continue;
    const { item, categoryAa, globalAt } = entry;
    dimRows.push([
      categoryAa,
      `Α.Τ. ${globalAt}`,
      item.code,
      item.description,
      row.phase === "prometrisi" ? "Προμέτρηση Μελέτης" : "Επιμέτρηση Έργου",
      row.location,
      row.sign === 1 ? "+" : "-",
      row.count ?? "",
      row.length ?? "",
      row.width ?? "",
      row.height ?? "",
      computeMeasurementLineQty(row),
      item.unit,
    ]);
    const wrapped = Math.max(
      1,
      Math.ceil(item.description.length / 36),
      Math.ceil(row.location.length / 26)
    );
    dimRowHeights.push({ hpt: Math.max(19, wrapped * 14 + 5) });
  }
  const wsDim = XLSX.utils.aoa_to_sheet(dimRows);
  wsDim["!cols"] = [
    { wch: 6 },
    { wch: 9 },
    { wch: 12 },
    { wch: 36 },
    { wch: 18 },
    { wch: 26 },
    { wch: 8 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 11 },
    { wch: 14 },
    { wch: 8 },
  ];
  wsDim["!rows"] = dimRowHeights;
  styleWorksheet(wsDim, {
    headerRows: [3],
    boldRows: [0],
    centerCols: [0, 1, 6, 12],
    rightCols: [7, 8, 9, 10, 11],
    borderedFromRow: 3,
  });
  XLSX.utils.book_append_sheet(wb, wsDim, "Διαστάσεις Αναλυτικά");

  // Sheet 3: Πιστοποίηση / Λογαριασμός
  const billingItemRows: Array<Array<string | number>> = [];
  const billCategoryRows: number[] = [];
  const billRowHeights: XLSXRaw.RowInfo[] = [
    { hpt: 22 },
    { hpt: 20 },
    { hpt: 8 },
    { hpt: 24 },
  ];
  const billMerges: XLSXRaw.Range[] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 10 } }];

  categoryGroups.forEach((group) => {
    if (group.categoryNumber !== null) {
      const rIdx = 4 + billingItemRows.length;
      billCategoryRows.push(rIdx);
      billingItemRows.push([
        `Α/Α ${group.categoryNumber}`,
        "",
        "",
        `ΚΑΤΗΓΟΡΙΑ ${group.categoryNumber}: ${group.name}`,
        "",
        "",
        "",
        "",
        "",
        "",
        "",
      ]);
      billMerges.push({ s: { r: rIdx, c: 3 }, e: { r: rIdx, c: 10 } });
      billRowHeights.push({ hpt: 21 });
    }
    group.items.forEach(({ item, categoryAa, globalAt }) => {
      billingItemRows.push([
        categoryAa,
        `Α.Τ. ${globalAt}`,
        item.code,
        item.description,
        item.unit,
        item.contractQty,
        item.prevCertifiedQty,
        item.currentQty,
        item.prevCertifiedQty + item.currentQty,
        item.unitPrice,
        Number((item.currentQty * item.unitPrice).toFixed(2)),
      ]);
      const wrapped = Math.max(1, Math.ceil(item.description.length / 36));
      billRowHeights.push({ hpt: Math.max(20, wrapped * 14 + 5) });
    });
  });

  const billingRows: Array<Array<string | number>> = [
    [`${project.accountNumber}ος ΛΟΓΑΡΙΑΣΜΟΣ — ΠΙΣΤΟΠΟΙΗΣΗ ΕΡΓΑΣΙΩΝ`],
    ["Έργο:", project.title, "", "Έκπτωση:", `${project.discountPercent}%`],
    [],
    [
      "Α/Α",
      "Α.Τ.",
      "Κωδικός",
      "Περιγραφή",
      "Μ.Μ.",
      "Συμβατική",
      "Προηγούμενος",
      "Παρών",
      "Σύνολο",
      "Τιμή Μον.",
      "Δαπάνη Παρόντος (€)",
    ],
    ...billingItemRows,
    [],
    ["", "", "", "Εργασίες Παρόντος", "", "", "", "", "", "", Number(financials.currentWorks.toFixed(2))],
    ["", "", "", "Γ.Ε. & Ο.Ε.", "", "", "", "", "", "", Number(financials.currentGeoe.toFixed(2))],
    ["", "", "", `Καθαρό Μετά Έκπτωση (${project.discountPercent}%)`, "", "", "", "", "", "", Number(financials.currentAfterDiscount.toFixed(2))],
    ["", "", "", `Φ.Π.Α. (${project.vatPercent}%)`, "", "", "", "", "", "", Number(financials.currentVat.toFixed(2))],
    ["", "", "", `Κρατήσεις (${project.withholdingPercent}%)`, "", "", "", "", "", "", Number((-financials.currentWithholdings).toFixed(2))],
    ["", "", "", "ΠΛΗΡΩΤΕΟ ΠΟΣΟ", "", "", "", "", "", "", Number(financials.currentNetPayable.toFixed(2))],
  ];
  const billBoldStart = 4 + billingItemRows.length + 1;
  const wsBill = XLSX.utils.aoa_to_sheet(billingRows);
  wsBill["!cols"] = [
    { wch: 6 },
    { wch: 9 },
    { wch: 11 },
    { wch: 36 },
    { wch: 7 },
    { wch: 11 },
    { wch: 11 },
    { wch: 11 },
    { wch: 11 },
    { wch: 11 },
    { wch: 14 },
  ];
  wsBill["!merges"] = billMerges;
  wsBill["!rows"] = billRowHeights;
  styleWorksheet(wsBill, {
    headerRows: [3],
    categoryRows: billCategoryRows,
    boldRows: [0, billBoldStart, billBoldStart + 5],
    centerCols: [0, 1, 4],
    currencyCols: [9, 10],
    borderedFromRow: 3,
  });
  XLSX.utils.book_append_sheet(wb, wsBill, `${project.accountNumber}ος Λογαριασμός`);

  // Sheet 4: Τεχνικές Προδιαγραφές & Ανάλυση Τιμών (Calibri 10pt & wrapText)
  const techSpecRows: Array<Array<string | number>> = [
    ["ΤΕΧΝΙΚΕΣ ΠΡΟΔΙΑΓΡΑΦΕΣ & ΑΝΑΛΥΣΗ ΤΙΜΩΝ ΜΟΝΑΔΑΣ"],
    ["Έργο:", project.title],
    [],
    ["Α/Α", "Α.Τ.", "Κωδικός", "Περιγραφή Εργασίας", "Τεχνική Προδιαγραφή (ΕΤΕΠ)", "Ανάλυση Τιμής (Συντελεστές)"],
  ];
  const techSpecRowHeights: XLSXRaw.RowInfo[] = [
    { hpt: 22 },
    { hpt: 20 },
    { hpt: 8 },
    { hpt: 24 },
  ];
  const techCatRows: number[] = [];
  const techMerges: XLSXRaw.Range[] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 5 } }];
  categoryGroups.forEach((group) => {
    if (group.categoryNumber !== null) {
      const rIdx = techSpecRows.length;
      techCatRows.push(rIdx);
      techSpecRows.push([
        `Α/Α ${group.categoryNumber}`,
        "",
        "",
        `ΚΑΤΗΓΟΡΙΑ ${group.categoryNumber}: ${group.name}`,
        "",
        "",
      ]);
      techMerges.push({ s: { r: rIdx, c: 3 }, e: { r: rIdx, c: 5 } });
      techSpecRowHeights.push({ hpt: 21 });
    }
    group.items.forEach(({ item, categoryAa, globalAt }) => {
      const techText =
        item.technicalDescription ||
        "Εκτέλεση σύμφωνα με τους κανόνες της τέχνης και της επιστήμης, τις ισχύουσες ΕΤΕΠ και τις οδηγίες της Επίβλεψης.";
      const analysisText =
        item.priceAnalysis && item.priceAnalysis.length > 0
          ? item.priceAnalysis
              .map(
                (c) =>
                  `${c.category}: ${c.description} (${c.quantity} ${c.unit} × ${formatEuro(c.unitCost)} = ${formatEuro(c.quantity * c.unitCost)})`
              )
              .join("\n")
          : "—";
      techSpecRows.push([categoryAa, `Α.Τ. ${globalAt}`, item.code, item.description, techText, analysisText]);
      const lines = Math.max(
        1,
        Math.ceil(item.description.length / 36),
        Math.ceil(techText.length / 46),
        analysisText.split("\n").length
      );
      techSpecRowHeights.push({ hpt: Math.max(22, lines * 14 + 6) });
    });
  });
  const wsTech = XLSX.utils.aoa_to_sheet(techSpecRows);
  wsTech["!cols"] = [
    { wch: 6 },
    { wch: 9 },
    { wch: 11 },
    { wch: 36 },
    { wch: 46 },
    { wch: 42 },
  ];
  wsTech["!merges"] = techMerges;
  wsTech["!rows"] = techSpecRowHeights;
  styleWorksheet(wsTech, {
    headerRows: [3],
    categoryRows: techCatRows,
    boldRows: [0],
    centerCols: [0, 1],
    borderedFromRow: 3,
  });
  XLSX.utils.book_append_sheet(wb, wsTech, "Προδιαγραφές & Ανάλυση");

  XLSX.writeFile(wb, `Proypologismos_Epimetrisi_${project.khmdisCode || project.id}.xlsx`);
}

export function exportLibraryTemplateXlsx(): void {
  const wb = XLSX.utils.book_new();
  const rows = [
    [
      "ΚΑΤΗΓΟΡΙΑ ΕΡΓΩΝ",
      "ΥΠΟΚΑΤΗΓΟΡΙΑ ΕΡΓΩΝ",
      "ΚΩΔ. ΟΜΑΔΑΣ",
      "ΥΠΟΚΩ. ΟΜΑΔΑΣ",
      "ΚΩΔΙΚΟΣ",
      "ΠΕΡΙΓΡΑΦΗ",
      "Κωδικός Αναθ/σης",
      "Μον. Μετρ.",
      "ΕΡΓΑ έως 1,5 εκ. €",
      "ΕΡΓΑ 1,5 - 5,0 εκ. €",
      "ΕΡΓΑ > 5,0 εκ. €",
      "ΕΡΓΑ > 10,0 εκ. €",
      "Μεταφορές",
      "Τιμή Αναθεώρησης",
      "Τεχνική Περιγραφή",
      "Αναλυτικό Τιμολόγιο",
    ],
    [
      "Ι. ΥΔΡΑΥΛΙΚΑ ΕΡΓΑ",
      "1. ΕΡΓΟΤΑΞΙΑΚΗ ΣΗΜΑΝΣΗ - ΠΡΟΣΤΑΤΕΥΤΙΚΕΣ ΚΑΤΑΣΚΕΥΕΣ",
      "1.01",
      "1.01",
      "1.01",
      "Χρήση πινακίδων εργοταξιακής σήμανσης.",
      "ΟΙΚ 6541",
      "μήνας",
      8.2,
      8.0,
      7.6,
      7.2,
      "",
      8.2,
      "Εργοταξιακή σήμανση κατά ΚΟΚ και τεχνικές προδιαγραφές ασφάλειας έργων.",
      "Χρήση πινακίδων εργοταξιακής σήμανσης επί τόπου του έργου. Τιμή ανά μήνα.",
    ],
    [
      "Ι. ΥΔΡΑΥΛΙΚΑ ΕΡΓΑ",
      "3. ΕΚΣΚΑΦΕΣ",
      "3.01",
      "3.01",
      "3.01.02",
      "Εκσκαφές τάφρων ή διωρύγων αρδευτικών ή αποστραγγιστικών δικτύων σε εδάφη γαιώδη - ημιβραχώδη με τη φόρτωση επί αυτοκινήτου και μεταφορά σε οποιαδήποτε απόσταση.",
      "ΥΔΡ 6054",
      "m³",
      0.82,
      0.8,
      0.76,
      0.72,
      "+ΜΕΤ",
      0.82,
      "Εκσκαφή τάφρων σύμφωνα με τα εγκεκριμένα σχέδια και την ΕΤΕΠ.",
      "Εκτέλεση εκσκαφής τάφρου, φόρτωση και μεταφορά προϊόντων. Τιμή ανά m³.",
    ],
  ];
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws["!cols"] = [
    { wch: 22 }, { wch: 28 }, { wch: 11 }, { wch: 11 }, { wch: 12 }, { wch: 42 },
    { wch: 15 }, { wch: 10 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 14 },
    { wch: 11 }, { wch: 14 }, { wch: 36 }, { wch: 36 },
  ];
  ws["!rows"] = [{ hpt: 24 }, { hpt: 28 }, { hpt: 48 }];
  styleWorksheet(ws, {
    headerRows: [0],
    centerCols: [7],
    currencyCols: [8, 9, 10, 11, 13],
    borderedFromRow: 0,
  });
  XLSX.utils.book_append_sheet(wb, ws, "Βιβλιοθήκη Άρθρων");

  const paRows = [
    ["Κωδικός Άρθρου", "Κατηγορία Συντελεστή", "Περιγραφή Συντελεστή", "Μ.Μ.", "Ποσότητα", "Κόστος Μονάδας"],
    ["3.01.02", "Μηχανήματα", "Εκσκαφέας & φορτηγό ανατρεπόμενο", "ώρ.", 0.04, 18.0],
    ["3.01.02", "Εργασία", "Χειριστής & εργάτης", "ώρ.", 0.02, 10.0],
  ];
  const wsPa = XLSX.utils.aoa_to_sheet(paRows);
  wsPa["!cols"] = [{ wch: 15 }, { wch: 20 }, { wch: 36 }, { wch: 8 }, { wch: 12 }, { wch: 14 }];
  wsPa["!rows"] = [{ hpt: 22 }, { hpt: 20 }, { hpt: 20 }];
  styleWorksheet(wsPa, {
    headerRows: [0],
    centerCols: [3],
    currencyCols: [5],
    borderedFromRow: 0,
  });
  XLSX.utils.book_append_sheet(wb, wsPa, "Ανάλυση Τιμών");

  XLSX.writeFile(wb, "Protypo_Vivliothikis_Arthron.xlsx");
}

export function exportLibraryToXlsx(articles: LibraryArticle[], filename = "Vivliothiki_Arthron_AMERGA.xlsx"): void {
  const wb = XLSX.utils.book_new();
  const rows: Array<Array<string | number>> = [
    [
      "ΚΑΤΗΓΟΡΙΑ ΕΡΓΩΝ",
      "ΥΠΟΚΑΤΗΓΟΡΙΑ ΕΡΓΩΝ",
      "ΚΩΔ. ΟΜΑΔΑΣ",
      "ΥΠΟΚΩ. ΟΜΑΔΑΣ",
      "ΚΩΔΙΚΟΣ",
      "ΠΕΡΙΓΡΑΦΗ",
      "Κωδικός Αναθ/σης",
      "Μον. Μετρ.",
      "ΕΡΓΑ έως 1,5 εκ. €",
      "ΕΡΓΑ 1,5 - 5,0 εκ. €",
      "ΕΡΓΑ > 5,0 εκ. €",
      "ΕΡΓΑ > 10,0 εκ. €",
      "Μεταφορές",
      "Τιμή Αναθεώρησης",
      "Τεχνική Περιγραφή",
      "Αναλυτικό Τιμολόγιο",
      "Πηγή Βιβλιοθήκης",
    ],
    ...articles.map((a) => [
      a.category || "",
      a.subcategory || "",
      a.groupCode || "",
      a.subgroupCode || "",
      a.code,
      a.description,
      a.revisionCode || "",
      a.unit,
      Number((a.priceUnder1_5M ?? a.unitPrice).toFixed(2)),
      Number((a.price1_5MTo5M ?? a.unitPrice).toFixed(2)),
      Number((a.priceOver5M ?? a.unitPrice).toFixed(2)),
      a.priceOver10M !== undefined ? Number(a.priceOver10M.toFixed(2)) : "",
      a.transportFlag || "",
      Number((a.revisionPrice ?? a.unitPrice).toFixed(2)),
      a.technicalDescription || "",
      a.detailedTariffText || "",
      a.sourceLibrary || "",
    ]),
  ];
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws["!cols"] = [
    { wch: 22 }, { wch: 26 }, { wch: 11 }, { wch: 11 }, { wch: 12 }, { wch: 42 },
    { wch: 15 }, { wch: 10 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 14 },
    { wch: 11 }, { wch: 14 }, { wch: 36 }, { wch: 36 }, { wch: 22 },
  ];
  ws["!rows"] = [
    { hpt: 24 },
    ...articles.map((a) => ({
      hpt: Math.max(20, Math.ceil((a.description || "").length / 40) * 14 + 6),
    })),
  ];
  styleWorksheet(ws, {
    headerRows: [0],
    centerCols: [7],
    currencyCols: [8, 9, 10, 11, 13],
    borderedFromRow: 0,
  });
  XLSX.utils.book_append_sheet(wb, ws, "Βιβλιοθήκη Άρθρων");

  const paRows: Array<Array<string | number>> = [
    ["Κωδικός Άρθρου", "Κατηγορία Συντελεστή", "Περιγραφή Συντελεστή", "Μ.Μ.", "Ποσότητα", "Κόστος Μονάδας", "Μερικό Κόστος"],
  ];
  for (const art of articles) {
    for (const comp of art.priceAnalysis || []) {
      paRows.push([
        art.code,
        comp.category,
        comp.description,
        comp.unit,
        comp.quantity,
        comp.unitCost,
        Number((comp.quantity * comp.unitCost).toFixed(2)),
      ]);
    }
  }
  const wsPa = XLSX.utils.aoa_to_sheet(paRows);
  wsPa["!cols"] = [{ wch: 15 }, { wch: 20 }, { wch: 36 }, { wch: 8 }, { wch: 12 }, { wch: 14 }, { wch: 14 }];
  styleWorksheet(wsPa, {
    headerRows: [0],
    centerCols: [3],
    currencyCols: [5, 6],
    borderedFromRow: 0,
  });
  XLSX.utils.book_append_sheet(wb, wsPa, "Ανάλυση Τιμών");

  XLSX.writeFile(wb, filename);
}

function parseGreekNumber(val: unknown): number {
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  if (typeof val !== "string") return 0;
  const cleaned = val
    .replace(/€/g, "")
    .replace(/\s+/g, "")
    .replace(/\.(?=.*?,)/g, "")
    .replace(",", ".");
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizeHeaderCell(val: unknown): string {
  return String(val || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export async function parseLibrarySpreadsheet(
  file: File,
  libraryLabel: string
): Promise<LibraryArticle[]> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: "array" });

  const analysisMap: Record<string, NonNullable<LibraryArticle["priceAnalysis"]>> = {};
  const paSheetName = wb.SheetNames.find(
    (name) =>
      normalizeHeaderCell(name).includes("αναλυ") ||
      normalizeHeaderCell(name).includes("analysis")
  );
  if (paSheetName && wb.Sheets[paSheetName]) {
    const paMatrix = XLSX.utils.sheet_to_json<Array<unknown>>(wb.Sheets[paSheetName], {
      header: 1,
      defval: "",
    });
    for (let r = 1; r < paMatrix.length; r++) {
      const row = paMatrix[r];
      const artCode = String(row[0] || "").trim();
      if (!artCode) continue;
      const rawCat = String(row[1] || "").trim();
      const validCat =
        rawCat === "Εργασία" || rawCat === "Υλικά" || rawCat === "Μηχανήματα" || rawCat === "Μεταφορές"
          ? rawCat
          : "Λοιπά";
      if (!analysisMap[artCode]) analysisMap[artCode] = [];
      analysisMap[artCode].push({
        id: `pa-imp-${Date.now()}-${r}`,
        category: validCat,
        description: String(row[2] || "").trim() || "Συντελεστής",
        unit: String(row[3] || "").trim() || "μονάδα",
        quantity: parseGreekNumber(row[4]),
        unitCost: parseGreekNumber(row[5]),
      });
    }
  }

  const results: LibraryArticle[] = [];

  for (const sheetName of wb.SheetNames) {
    if (sheetName === paSheetName) continue;
    const sheet = wb.Sheets[sheetName];
    if (!sheet) continue;

    const matrix = XLSX.utils.sheet_to_json<Array<unknown>>(sheet, {
      header: 1,
      defval: "",
    });
    if (matrix.length === 0) continue;

    let headerIdx = 0;
    let codeCol = -1;
    let groupCodeCol = -1;
    let subgroupCodeCol = -1;
    let catCol = -1;
    let subcatCol = -1;
    let descCol = -1;
    let unitCol = -1;
    let priceCol = -1;
    let priceTier1Col = -1;
    let priceTier2Col = -1;
    let priceTier3Col = -1;
    let priceTier4Col = -1;
    let revCodeCol = -1;
    let revPriceCol = -1;
    let transportCol = -1;
    let techCol = -1;
    let tariffCol = -1;

    for (let r = 0; r < Math.min(12, matrix.length); r++) {
      const row = matrix[r].map(normalizeHeaderCell);

      // Exact & specific column matching first to avoid ΚΩΔ. ΟΜΑΔΑΣ colliding with ΚΩΔΙΚΟΣ or ΥΠΟΚΑΤΗΓΟΡΙΑ colliding with ΚΑΤΗΓΟΡΙΑ
      const exactCode = row.findIndex(
        (c) => c === "κωδικος" || c === "code" || c === "κωδικος αρθρου"
      );
      const fallbackCode = row.findIndex(
        (c) =>
          (c.includes("κωδ") || c.includes("code") || c.includes("αρθ")) &&
          !c.includes("αναθ") &&
          !c.includes("ομαδ")
      );
      const foundCode = exactCode !== -1 ? exactCode : fallbackCode;

      const foundSubgroupCode = row.findIndex(
        (c) =>
          (c.includes("υποκω") || (c.includes("υπο") && c.includes("κωδ"))) &&
          (c.includes("ομαδ") || c.includes("ομ."))
      );
      const foundGroupCode = row.findIndex(
        (c, i) =>
          i !== foundSubgroupCode &&
          ((c.includes("κωδ") && (c.includes("ομαδ") || c.includes("ομ."))) || c === "ομαδα")
      );

      const foundSubcat = row.findIndex((c) => c.includes("υποκατηγ"));
      const foundCat = row.findIndex(
        (c, i) =>
          i !== foundSubcat &&
          (c === "κατηγορια εργων" ||
            c === "κατηγορια" ||
            (c.includes("κατηγ") && !c.includes("υποκατηγ")) ||
            c.includes("cat"))
      );

      const foundDesc = row.findIndex(
        (c) =>
          c === "περιγραφη" ||
          (c.includes("περιγρ") && !c.includes("τεχν")) ||
          c.includes("εργασ") ||
          c.includes("desc") ||
          c.includes("τιτλ")
      );

      const foundUnit = row.findIndex(
        (c) =>
          c === "μ.μ." ||
          c === "μμ" ||
          c.includes("μον. μετρ") ||
          c.includes("μον.μετρ") ||
          c.includes("μοναδ") ||
          c.includes("unit")
      );

      const foundRevCode = row.findIndex((c) => c.includes("κωδ") && c.includes("αναθ"));
      const foundRevPrice = row.findIndex((c) => c.includes("τιμ") && c.includes("αναθ"));

      const foundTier1 = row.findIndex(
        (c) =>
          (c.includes("1,5") || c.includes("1.5")) &&
          (c.includes("<") || c.includes("εως 1,5") || c.includes("εως 1.5") || (c.includes("εως") && !c.includes("5,0") && !c.includes("εως 5"))) &&
          !c.includes("-") &&
          !c.includes("–")
      );
      const foundTier2 = row.findIndex(
        (c, i) =>
          i !== foundTier1 &&
          (c.includes("1,5") || c.includes("1.5")) &&
          (c.includes("-") || c.includes("–") || c.includes("5,0") || c.includes("5εκ") || c.includes(" 5"))
      );
      const foundTier4 = row.findIndex(
        (c, i) =>
          i !== foundTier1 &&
          i !== foundTier2 &&
          (c.includes(">") || c.includes("ανω") || c.includes("υπερ")) &&
          c.includes("10") &&
          !c.includes("5-") &&
          !c.includes("5 -") &&
          !c.includes("5–") &&
          !c.includes("5 –")
      );
      const foundTier3 = row.findIndex(
        (c, i) =>
          i !== foundTier1 &&
          i !== foundTier2 &&
          i !== foundTier4 &&
          (c.includes(">") || c.includes("ανω") || c.includes("5-10") || c.includes("5 - 10") || c.includes("5–10") || c.includes("5 – 10")) &&
          c.includes("5") &&
          !c.includes("1,5") &&
          !c.includes("1.5")
      );
      const foundPrice = row.findIndex(
        (c, i) =>
          i !== foundTier1 &&
          i !== foundTier2 &&
          i !== foundTier3 &&
          i !== foundTier4 &&
          i !== foundRevPrice &&
          c.includes("τιμ") &&
          !c.includes("τιμολογ") &&
          !c.includes("αναθ")
      );

      const foundTransport = row.findIndex((c) => c.includes("μεταφορ"));
      const foundTech = row.findIndex((c) => c.includes("τεχν") || c.includes("προδιαγρ"));
      const foundTariff = row.findIndex((c) => c.includes("τιμολογ") || c.includes("αναλυτικ"));

      if (foundDesc !== -1 || foundPrice !== -1 || foundTier1 !== -1) {
        headerIdx = r + 1;
        codeCol = foundCode;
        groupCodeCol = foundGroupCode;
        subgroupCodeCol = foundSubgroupCode;
        catCol = foundCat;
        subcatCol = foundSubcat;
        descCol = foundDesc;
        unitCol = foundUnit;
        priceCol = foundPrice;
        priceTier1Col = foundTier1;
        priceTier2Col = foundTier2;
        priceTier3Col = foundTier3;
        priceTier4Col = foundTier4;
        revCodeCol = foundRevCode;
        revPriceCol = foundRevPrice;
        transportCol = foundTransport;
        techCol = foundTech;
        tariffCol = foundTariff;
        break;
      }
    }

    if (descCol === -1 && priceCol === -1 && priceTier1Col === -1) {
      headerIdx = 0;
      codeCol = 0;
      descCol = 1;
      unitCol = 2;
      priceCol = 3;
    }

    for (let r = headerIdx; r < matrix.length; r++) {
      const row = matrix[r];
      if (!row || row.every((c) => String(c || "").trim() === "")) continue;

      const description = descCol !== -1 ? String(row[descCol] || "").trim() : "";
      const code = codeCol !== -1 ? String(row[codeCol] || "").trim() : `ΑΡΘ-${r + 1}`;
      const rawUnit = unitCol !== -1 ? String(row[unitCol] || "").trim() : "";
      const unit = rawUnit ? normalizeParsedUnit(rawUnit, "") : "τεμ.";

      const p1 = priceTier1Col !== -1 ? parseGreekNumber(row[priceTier1Col]) : undefined;
      const p2 = priceTier2Col !== -1 ? parseGreekNumber(row[priceTier2Col]) : undefined;
      const p3 = priceTier3Col !== -1 ? parseGreekNumber(row[priceTier3Col]) : undefined;
      const p4 =
        priceTier4Col !== -1 && String(row[priceTier4Col] ?? "").trim() !== ""
          ? parseGreekNumber(row[priceTier4Col])
          : undefined;
      const basePrice =
        priceCol !== -1 ? parseGreekNumber(row[priceCol]) : (p1 ?? p2 ?? p3 ?? p4 ?? 0);

      const revCode = revCodeCol !== -1 ? String(row[revCodeCol] || "").trim() : "";
      const revPrice = revPriceCol !== -1 ? parseGreekNumber(row[revPriceCol]) : undefined;
      const category =
        catCol !== -1 ? String(row[catCol] || "").trim() || sheetName || "Εισαγόμενη" : sheetName || "Εισαγόμενη";
      const subcategory = subcatCol !== -1 ? String(row[subcatCol] || "").trim() : "";
      const groupCode = groupCodeCol !== -1 ? String(row[groupCodeCol] || "").trim() : "";
      const subgroupCode = subgroupCodeCol !== -1 ? String(row[subgroupCodeCol] || "").trim() : "";
      const transportFlag = transportCol !== -1 ? String(row[transportCol] || "").trim() : "";
      const technicalDescription = techCol !== -1 ? String(row[techCol] || "").trim() : "";
      const detailedTariffText = tariffCol !== -1 ? String(row[tariffCol] || "").trim() : "";

      if (!description && basePrice === 0) continue;

      results.push({
        id: `lib-imp-${Date.now()}-${results.length}-${r}`,
        code: code || `ΑΡΘ-${r + 1}`,
        category,
        subcategory: subcategory || undefined,
        groupCode: groupCode || undefined,
        subgroupCode: subgroupCode || undefined,
        transportFlag: transportFlag || undefined,
        description: description || `Άρθρο ${code}`,
        unit,
        unitPrice: basePrice,
        priceUnder1_5M: p1 ?? basePrice,
        price1_5MTo5M: p2 ?? Number((basePrice * 0.94).toFixed(2)),
        priceOver5M: p3 ?? Number((basePrice * 0.88).toFixed(2)),
        priceOver10M: p4,
        revisionCode: revCode || `ΑΝΑΘ-${code || r + 1}`,
        revisionPrice: revPrice ?? basePrice,
        sourceLibrary: libraryLabel,
        technicalDescription: technicalDescription || undefined,
        detailedTariffText: detailedTariffText || undefined,
        priceAnalysis: analysisMap[code] || undefined,
      });
    }
  }

  return results;
}

export function getUnitFullLabel(unit: string): string {
  const u = unit.trim().toLowerCase();
  if (u === "τεμ." || u === "τεμ" || u === "tem." || u === "tem") {
    return "τεμάχιο (ΤΕΜ.)";
  }
  if (u === "m²" || u === "m2" || u === "τ.μ.") {
    return "τετραγωνικό μέτρο (m²)";
  }
  if (u === "m³" || u === "m3" || u === "κ.μ.") {
    return "κυβικό μέτρο (m³)";
  }
  if (u === "μ.μ." || u === "μ.μ" || u === "m") {
    return "τρέχον μέτρο (μ.μ.)";
  }
  if (u === "kg" || u === "χγρ" || u === "κιλ.") {
    return "χιλιόγραμμο (kg)";
  }
  if (u === "tn" || u === "t" || u === "τόν.") {
    return "τόνο (tn)";
  }
  if (u === "ζεύγ." || u === "ζευγ." || u === "ζεύγ" || u === "ζευγ") {
    return "ζεύγος (ζεύγ.)";
  }
  if (u === "ώρ." || u === "ωρ." || u === "ώρ" || u === "ωρ") {
    return "ώρα (ώρ.)";
  }
  if (u === "ημ.") {
    return "ημέρα (ημ.)";
  }
  if (u === "μήνας" || u === "μηνας" || u === "μήν." || u === "μην." || u === "μήνες") {
    return "μήνα (ΜΗΝ.)";
  }
  if (u === "αποκ.") {
    return "κατ' αποκοπή (αποκ.)";
  }
  return `${unit} (${unit})`;
}

function normalizeParsedUnit(rawUnit: string, fallbackLine: string): string {
  const combined = `${rawUnit} ${fallbackLine}`.toLowerCase().trim();
  if (combined.includes("τεμ") || combined.includes("tem")) return "τεμ.";
  if (combined.includes("m²") || combined.includes("m2") || combined.includes("τετραγων") || combined.includes("τ.μ")) {
    return "m²";
  }
  if (combined.includes("m³") || combined.includes("m3") || combined.includes("κυβικ") || combined.includes("κ.μ")) {
    return "m³";
  }
  if (combined.includes("τρέχ") || combined.includes("μ.μ")) return "μ.μ.";
  if (combined.includes("kg") || combined.includes("χιλιογρ") || combined.includes("κιλ")) return "kg";
  if (combined.includes("tn") || combined.includes("τόν")) return "tn";
  if (combined.includes("ζεύγ") || combined.includes("ζευγ")) return "ζεύγ.";
  if (combined.includes("μήν") || combined.includes("μην")) return "μήνας";
  if (combined.includes("ώρ") || combined.includes("ωρ")) return "ώρ.";
  if (combined === "ημ." || combined === "ημ" || combined.includes("ημέρ")) return "ημ.";
  if (combined.includes("αποκ")) return "αποκ.";
  return rawUnit.trim() || "τεμ.";
}

export function parseTariffTextToArticles(
  rawText: string,
  libraryLabel = "Εισαγωγή από Κείμενο Α.Τ.",
  category = "Εισαγόμενη"
): LibraryArticle[] {
  const normalized = rawText.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  // Split blocks starting at Α.Τ.: N or Α.Τ. N
  const markerRegex = /(?:^|\n)\s*Α\.?\s*Τ\.?\s*[:.]?\s*\d+[^\n]*/gi;
  const matches = Array.from(normalized.matchAll(markerRegex));

  const chunks: string[] = [];
  if (matches.length > 0) {
    for (let i = 0; i < matches.length; i++) {
      const start = (matches[i].index ?? 0) + matches[i][0].length;
      const end = i + 1 < matches.length ? matches[i + 1].index ?? normalized.length : normalized.length;
      const body = normalized.slice(start, end).trim();
      if (body) chunks.push(body);
    }
  } else {
    chunks.push(normalized);
  }

  const parsed: LibraryArticle[] = [];

  chunks.forEach((chunk, idx) => {
    const lines = chunk
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length === 0) return;

    // First line: optional code + short description
    const headerLine = lines[0];
    const codeMatch = headerLine.match(
      /^((?:[Α-ΩA-Z]{2,8}[\s\-]*\d+(?:[.\-]\d+)*(?:[α-ωa-z]{1,4}\.?)?))\s*(.*)$/i
    );
    const code = codeMatch ? codeMatch[1].trim() : `ΑΡΘ-${String(idx + 1).padStart(3, "0")}`;
    const description = codeMatch && codeMatch[2].trim() ? codeMatch[2].trim() : headerLine;

    let revisionCode = `ΑΝΑΘ-${code}`;
    let revisionIdx = -1;
    let unitLineIdx = -1;
    let euroLineIdx = -1;
    let unit = "τεμ.";
    let unitPrice = 0;

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];

      if (revisionIdx === -1 && /Κωδικός\s+Αναθε[ώω]ρησης/i.test(line)) {
        revisionIdx = i;
        const revVal = line.replace(/.*Κωδικός\s+Αναθε[ώω]ρησης\s*[:\-]?\s*/i, "").trim();
        if (revVal) revisionCode = revVal;
        continue;
      }

      if (unitLineIdx === -1 && /Τιμή\s+ανά\s+/i.test(line)) {
        unitLineIdx = i;
        const parenMatch = line.match(/\(([^)]+)\)/);
        unit = normalizeParsedUnit(parenMatch ? parenMatch[1] : "", line);
        continue;
      }

      if (/ΕΥΡ[ΩΟ]\s*:/i.test(line) || /[\d.,]+\s*€/.test(line)) {
        const priceMatches = Array.from(line.matchAll(/(\d[\d.]*(?:,\d{1,2})|\d+(?:\.\d{1,2})?)\s*€/g));
        if (priceMatches.length > 0) {
          euroLineIdx = i;
          unitPrice = parseGreekNumber(priceMatches[priceMatches.length - 1][1]);
        }
      }
    }

    const bodyStart = revisionIdx === 1 ? 2 : 1;
    const bodyEndCandidates = [unitLineIdx, euroLineIdx].filter((n) => n !== -1);
    const bodyEnd = bodyEndCandidates.length > 0 ? Math.min(...bodyEndCandidates) : lines.length;
    const bodyLines = lines
      .slice(bodyStart, bodyEnd)
      .filter((l, idxInBody) => !(idxInBody === 0 && /Κωδικός\s+Αναθε[ώω]ρησης/i.test(l)));

    const detailedTariffText = bodyLines.length > 0 ? bodyLines.join("\n") : description;

    parsed.push({
      id: `lib-at-${Date.now()}-${idx}`,
      code,
      category,
      description,
      unit,
      unitPrice,
      priceUnder1_5M: unitPrice,
      price1_5MTo5M: Number((unitPrice * 0.94).toFixed(2)),
      priceOver5M: Number((unitPrice * 0.88).toFixed(2)),
      revisionCode,
      revisionPrice: Number((unitPrice * 0.96).toFixed(2)),
      sourceLibrary: libraryLabel,
      technicalDescription: detailedTariffText,
      detailedTariffText,
      priceAnalysis: [],
    });
  });

  return parsed;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export type StudyDossierType =
  | "prometrisi"
  | "tariff"
  | "analysis"
  | "technical"
  | "budget"
  | "complete";

export function buildStudyDossierInnerHtml(
  dossierType: StudyDossierType,
  project: PublicWorkProject,
  financials: ProjectFinancialSummary
): string {
  const measurements = project.measurements || [];
  const categoryGroups = groupBoqItemsByCategory(project);
  const orderedEntries = categoryGroups.flatMap((g) => g.items);

  const budgetPages = buildPaginatedBudgetPages(project);

  const budgetSection = `
    ${dossierType === "complete" ? `<br clear="all" style="page-break-before: always; mso-special-character: line-break;" />` : ""}
    <div>
    <h2>ΠΡΟΥΠΟΛΟΓΙΣΜΟΣ ΜΕΛΕΤΗΣ</h2>
    ${budgetPages
      .map((page, pageIdx) => {
        const isLastPage = pageIdx === budgetPages.length - 1;
        const broughtRow = page.broughtForward
          ? `<tr style="background-color: #f1f5f9; font-weight: bold;">
              <td colspan="7" style="text-align: right;">ΑΠΟ ΜΕΤΑΦΟΡΑ</td>
              <td class="num">${page.broughtForward.partial > 0 ? formatNumber(page.broughtForward.partial) : ""}</td>
              <td class="num">${page.broughtForward.total > 0 ? formatNumber(page.broughtForward.total) : ""}</td>
            </tr>`
          : "";
        const bodyRows = page.rows
          .map((row) => {
            if (row.kind === "catHeader") {
              return `<tr style="background-color: #e2e8f0; font-weight: bold;">
                <td colspan="2">Α/Α ${row.categoryNumber}</td>
                <td colspan="7">ΚΑΤΗΓΟΡΙΑ ${row.categoryNumber}: ${escapeHtml(row.name)}</td>
              </tr>`;
            }
            if (row.kind === "item") {
              return `<tr>
                <td style="text-align: center;">${row.categoryAa}</td>
                <td style="text-align: center; white-space: nowrap;">Α.Τ. ${row.globalAt}</td>
                <td>${escapeHtml(row.code)}</td>
                <td>${escapeHtml(row.description)}</td>
                <td style="text-align: center;">${escapeHtml(row.unit)}</td>
                <td class="num">${formatNumber(row.contractQty)}</td>
                <td class="num">${formatNumber(row.unitPrice)}</td>
                <td class="num">${formatNumber(row.partialAmount)}</td>
                <td class="num"></td>
              </tr>`;
            }
            return `<tr style="background-color: #f8fafc; font-weight: bold;">
              <td colspan="7" style="text-align: right;">${escapeHtml(row.label)}</td>
              <td class="num"></td>
              <td class="num">${formatNumber(row.subtotalAmount)}</td>
            </tr>`;
          })
          .join("");
        const carriedRow = page.carriedForward
          ? `<tr style="background-color: #f1f5f9; font-weight: bold;">
              <td colspan="7" style="text-align: right;">ΣΕ ΜΕΤΑΦΟΡΑ</td>
              <td class="num">${page.carriedForward.partial > 0 ? formatNumber(page.carriedForward.partial) : ""}</td>
              <td class="num">${page.carriedForward.total > 0 ? formatNumber(page.carriedForward.total) : ""}</td>
            </tr>`
          : "";
        const finalWorksTotalRow =
          isLastPage && page.rows.length > 0
            ? `<tr style="background-color: #e2e8f0; font-weight: bold;">
                <td colspan="8" style="text-align: right;">ΣΥΝΟΛΟ ΔΑΠΑΝΗΣ ΕΡΓΑΣΙΩΝ ΜΕΛΕΤΗΣ</td>
                <td class="num">${formatNumber(financials.boqBaseContract)}</td>
              </tr>`
            : "";

        return `
      <div>
        ${budgetPages.length > 1 ? `<p class="muted" style="text-align: right; margin-bottom: 4pt;">Σελίδα ${page.pageNumber} από ${page.totalPages}</p>` : ""}
        <table style="width: 100%; table-layout: fixed;">
          <colgroup>
            <col style="width: 5%;" />
            <col style="width: 7%;" />
            <col style="width: 10%;" />
            <col style="width: 31%;" />
            <col style="width: 6%;" />
            <col style="width: 10%;" />
            <col style="width: 10%;" />
            <col style="width: 10.5%;" />
            <col style="width: 10.5%;" />
          </colgroup>
          <thead>
            <tr>
              <th style="text-align: center;">Α/Α</th>
              <th style="text-align: center;">Α.Τ.</th>
              <th>Κωδικός</th>
              <th>Περιγραφή Εργασίας</th>
              <th style="text-align: center;">Μ.Μ.</th>
              <th class="num">Ποσότητα</th>
              <th class="num">Τιμή Μον. (€)</th>
              <th class="num">Μερική Δαπάνη (€)</th>
              <th class="num">Ολική Δαπάνη (€)</th>
            </tr>
          </thead>
          <tbody>
            ${broughtRow}
            ${bodyRows}
            ${carriedRow}
            ${finalWorksTotalRow}
          </tbody>
        </table>
      </div>${!isLastPage ? `<br clear="all" style="page-break-before: always; mso-special-character: line-break;" />` : ""}`;
      })
      .join("")}
    <table style="margin-top: 12pt; width: 100%; table-layout: fixed;">
      <colgroup>
        <col style="width: 75%;" />
        <col style="width: 25%;" />
      </colgroup>
      <tbody>
        <tr><td><strong>Δαπάνη Εργασιών Μελέτης</strong></td><td class="num"><strong>${formatEuro(financials.boqBaseContract)}</strong></td></tr>
        <tr><td>Γενικά Έξοδα & Όφελος Εργολάβου (${project.geoeIncludedInPrices ? "Ενσωμ." : project.geoePercent + "%"})</td><td class="num">${formatEuro(financials.studyGeoe)}</td></tr>
        <tr><td>Απρόβλεπτα (${project.contingenciesPercent}%)</td><td class="num">${formatEuro(financials.studyContingencies)}</td></tr>
        ${financials.studyAekk > 0 ? `<tr><td>Α.Ε.Κ.Κ. (Απόβλητα Εκσκαφών, Κατασκευών &amp; Κατεδαφίσεων)</td><td class="num">${formatEuro(financials.studyAekk)}</td></tr>` : ""}
        ${financials.studyArchaeology > 0 ? `<tr><td>Αρχαιολογία (Αρχαιολογικές Εργασίες)</td><td class="num">${formatEuro(financials.studyArchaeology)}</td></tr>` : ""}
        ${financials.studyRevision > 0 ? `<tr><td>${project.revisionMode === "amount" ? "Αναθεώρηση (Ποσό Στρογγυλοποίησης)" : `Αναθεώρηση (${project.revisionPercent ?? 0}%)`}</td><td class="num">${formatEuro(financials.studyRevision)}</td></tr>` : ""}
        <tr><td><strong>Σύνολο Προ Φ.Π.Α.</strong></td><td class="num"><strong>${formatEuro(financials.studyTotalNet)}</strong></td></tr>
        <tr><td>Φ.Π.Α. (${project.vatPercent}%)</td><td class="num">${formatEuro(financials.studyTotalVat)}</td></tr>
        <tr><td><strong>ΓΕΝΙΚΟ ΣΥΝΟΛΟ ΠΡΟΥΠΟΛΟΓΙΣΜΟΥ ΜΕΛΕΤΗΣ</strong></td><td class="num"><strong>${formatEuro(financials.studyTotalGross)}</strong></td></tr>
        <tr><td><strong>Ολογράφως</strong></td><td class="num"><strong>${escapeHtml(formatEuroInWords(financials.studyTotalGross))}</strong></td></tr>
      </tbody>
    </table>
    </div>`;

  const prometrisiSection = `
    <h2>ΑΝΑΛΥΤΙΚΕΣ ΠΡΟΜΕΤΡΗΣΕΙΣ ΜΕΛΕΤΗΣ</h2>
    <table style="width: 100%; table-layout: fixed;">
      <colgroup>
        <col style="width: 7%;" />
        <col style="width: 71%;" />
        <col style="width: 22%;" />
      </colgroup>
      <tbody>
        ${categoryGroups
          .map((group) => {
            const catHeader =
              group.categoryNumber !== null
                ? `<tr>
                    <td style="background-color: #e2e8f0; font-weight: bold;">Α/Α ${group.categoryNumber}</td>
                    <td colspan="2" style="background-color: #e2e8f0; font-weight: bold;">ΚΑΤΗΓΟΡΙΑ ${group.categoryNumber}: ${escapeHtml(group.name)}</td>
                  </tr>`
                : "";
            const itemsHtml = group.items
              .map(({ item, categoryAa, globalAt }) => {
                const rows = measurements.filter(
                  (m) => m.boqItemId === item.id && m.phase === "prometrisi"
                );
                const { symbol, phrase } = getQuantitySummaryMeta(item.unit);
                const refTrimmed = item.takeoffReference?.trim() || "";
                const totalFormatted = `${symbol} = ${formatNumber(item.contractQty)} ${escapeHtml(item.unit)}`;
                const refIntroRow = refTrimmed
                  ? `<tr>
                      <td colspan="3" style="background-color: #ffffff; color: #1e293b;">
                        Επισυνάπτεται το Προμ. Σχέδιο ( ${escapeHtml(refTrimmed)} ) και είναι :
                      </td>
                    </tr>`
                  : "";
                const summaryText = refTrimmed
                  ? `Από προμετρητικό σχέδιο (${escapeHtml(refTrimmed)}) [<span class="mono">${escapeHtml(item.code)}</span>] ${phrase} : ${totalFormatted}`
                  : `Από προμέτρηση, ${phrase} (<span class="mono">${escapeHtml(item.code)}</span>) : ${totalFormatted}`;
                return `
              <tr>
                <td colspan="3" style="background-color: #f8fafc; font-weight: bold;">
                  ${categoryAa}. <span class="mono">[${escapeHtml(item.code)}]</span> ${escapeHtml(item.description)} ( Α.Τ. ${globalAt} )
                </td>
              </tr>
              ${refIntroRow}
              ${rows
                .map(
                  (r, rIdx) => `
              <tr>
                <td style="text-align: center;">${toRomanNumeral(rIdx + 1)})</td>
                <td>${escapeHtml(formatMeasurementLineExpression(r, item.unit))}</td>
                <td class="num mono"></td>
              </tr>`
                )
                .join("")}
              <tr>
                <td colspan="2">${summaryText}</td>
                <td class="num mono"><strong>${totalFormatted}</strong></td>
              </tr>
              <tr><td colspan="3" style="border-left: none; border-right: none; height: 6pt;"></td></tr>`;
              })
              .join("");
            return `${catHeader}${itemsHtml}`;
          })
          .join("")}
      </tbody>
    </table>`;

  const hasAnyOver10M = orderedEntries.some((e) => e.item.priceOver10M !== undefined);
  const tariffSection = `
    <h2>ΑΝΑΛΥΤΙΚΟ ΤΙΜΟΛΟΓΙΟ ΜΕΛΕΤΗΣ</h2>
    <p class="muted">Ενεργή κλίμακα προϋπολογισμού έργου: <strong>${escapeHtml(getTierLabel(financials.effectiveTier))}</strong></p>
    ${orderedEntries
      .map(({ item, categoryAa, globalAt }) => {
        const p1 = item.priceUnder1_5M ?? item.unitPrice;
        const p2 = item.price1_5MTo5M ?? Number((item.unitPrice * 0.94).toFixed(2));
        const p3 = item.priceOver5M ?? Number((item.unitPrice * 0.88).toFixed(2));
        const p4 = item.priceOver10M;
        const revP = item.revisionPrice ?? item.unitPrice;
        const revCode = item.revisionCode || `ΑΝΑΘ-${item.code}`;
        const tariffBody =
          item.detailedTariffText ||
          item.technicalDescription ||
          `${item.description}. Στην τιμή περιλαμβάνεται η προμήθεια, προσκόμιση, εγκατάσταση, μικροϋλικά τοποθέτησης, εξοπλισμός και εργασία έως την πλήρη έντεχνη λειτουργία.`;
        return `
      <div class="article-block" style="border-bottom: 0.75pt solid #cbd5e1; padding-bottom: 10pt; margin-bottom: 14pt;">
        <div style="font-weight: bold; font-size: 10pt; color: #0f172a;">Α/Α ${categoryAa} · Α.Τ. ${globalAt}</div>
        <div style="font-weight: bold; font-size: 10pt; color: #0f172a; margin-top: 2pt;">${escapeHtml(item.code)} ${escapeHtml(item.description)}</div>
        <div style="font-weight: bold; font-size: 10pt; color: #1e3a8a; margin-top: 2pt; margin-bottom: 6pt;">Κωδικός Αναθεώρησης ${escapeHtml(revCode)}</div>
        <p style="text-align: justify;">${escapeHtml(tariffBody).replace(/\n/g, "<br />")}</p>
        <div style="font-weight: bold; font-size: 10pt; margin-top: 6pt;">Τιμή ανά ${escapeHtml(getUnitFullLabel(item.unit))}</div>
        <table style="border: none; margin: 4pt 0 8pt 0;">
          <tbody>
            <tr>
              <td style="border: none; padding: 2pt 0; font-weight: bold;">ΕΥΡΩ &nbsp;&nbsp;: &nbsp; ${escapeHtml(formatEuroInWords(item.unitPrice))}</td>
              <td class="num" style="border: none; padding: 2pt 0; font-weight: bold; font-size: 10pt;">${formatNumber(item.unitPrice)} €</td>
            </tr>
          </tbody>
        </table>
        <table>
          <thead>
            <tr>
              <th>Έργα &lt; 1,5 εκ. €</th>
              <th>Έργα 1,5 – 5 εκ. €</th>
              <th>Έργα &gt; 5 εκ. €</th>
              ${hasAnyOver10M ? `<th>Έργα &gt; 10 εκ. €</th>` : ""}
              <th>Τιμή Αναθεώρησης (${escapeHtml(revCode)})</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="mono">${formatNumber(p1)} €<br /><span class="muted">${escapeHtml(formatEuroInWords(p1))}</span></td>
              <td class="mono">${formatNumber(p2)} €<br /><span class="muted">${escapeHtml(formatEuroInWords(p2))}</span></td>
              <td class="mono">${formatNumber(p3)} €<br /><span class="muted">${escapeHtml(formatEuroInWords(p3))}</span></td>
              ${hasAnyOver10M ? `<td class="mono">${p4 !== undefined ? `${formatNumber(p4)} €<br /><span class="muted">${escapeHtml(formatEuroInWords(p4))}</span>` : "—"}</td>` : ""}
              <td class="mono">${formatNumber(revP)} €<br /><span class="muted">${escapeHtml(formatEuroInWords(revP))}</span></td>
            </tr>
          </tbody>
        </table>
      </div>`;
      })
      .join("")}`;

  const analysisSection = `
    <h2>ΑΝΑΛΥΣΗ ΤΙΜΩΝ ΜΟΝΑΔΑΣ</h2>
    ${orderedEntries
      .map(({ item, categoryAa, globalAt }) => {
        const comps = item.priceAnalysis || [];
        const sum = comps.reduce((acc, c) => acc + c.quantity * c.unitCost, 0);
        return `
        <div class="article-block">
          <h3>Α/Α ${categoryAa} · Α.Τ. ${globalAt} (${escapeHtml(item.code)}): ${escapeHtml(item.description)} — Τιμή: ${formatEuro(item.unitPrice)}/${escapeHtml(item.unit)}</h3>
          ${
            comps.length === 0
              ? `<p class="muted">Δεν έχει καταχωρηθεί αναλυτικός πίνακας συντελεστών για το άρθρο.</p>`
              : `<table>
                  <thead>
                    <tr><th>Κατηγορία</th><th>Συντελεστής</th><th>Μ.Μ.</th><th class="num">Ποσότητα</th><th class="num">Κόστος Μον. (€)</th><th class="num">Δαπάνη (€)</th></tr>
                  </thead>
                  <tbody>
                    ${comps
                      .map(
                        (c) => `
                      <tr>
                        <td>${escapeHtml(c.category)}</td>
                        <td>${escapeHtml(c.description)}</td>
                        <td>${escapeHtml(c.unit)}</td>
                        <td class="num mono">${formatNumber(c.quantity, 3)}</td>
                        <td class="num mono">${formatNumber(c.unitCost)}</td>
                        <td class="num mono">${formatNumber(c.quantity * c.unitCost)}</td>
                      </tr>`
                      )
                      .join("")}
                    <tr><td colspan="5"><strong>Σύνολο Αναλυμένου Κόστους</strong></td><td class="num mono"><strong>${formatEuro(sum)}</strong></td></tr>
                  </tbody>
                </table>`
          }
        </div>`;
      })
      .join("")}`;

  const technicalSection = `
    <h2>ΤΕΧΝΙΚΗ ΠΕΡΙΓΡΑΦΗ & ΠΡΟΔΙΑΓΡΑΦΕΣ ΕΡΓΑΣΙΩΝ (ΕΤΕΠ)</h2>
    <p>Το παρόν τεύχος αφορά την εκτέλεση του έργου <strong>«${escapeHtml(project.title)}»</strong> για λογαριασμό του φορέα <strong>${escapeHtml(project.authority)}</strong>, σύμφωνα με τις διατάξεις του Ν. 4412/2016 και τις ισχύουσες Ελληνικές Τεχνικές Προδιαγραφές (ΕΤΕΠ).</p>
    ${orderedEntries
      .map(
        ({ item, categoryAa, globalAt }) => `
      <div class="article-block">
        <h3>Α/Α ${categoryAa} · Α.Τ. ${globalAt}: ${escapeHtml(item.code)} — ${escapeHtml(item.description)}</h3>
        <p>${escapeHtml(item.technicalDescription || "Εκτέλεση σύμφωνα με τους κανόνες της τέχνης και της επιστήμης, τις ισχύουσες ΕΤΕΠ και τις οδηγίες της Επίβλεψης.")}</p>
      </div>`
      )
      .join("")}`;

  switch (dossierType) {
    case "budget":
      return budgetSection;
    case "prometrisi":
      return prometrisiSection;
    case "tariff":
      return tariffSection;
    case "analysis":
      return analysisSection;
    case "technical":
      return technicalSection;
    case "complete":
      return [technicalSection, prometrisiSection, tariffSection, analysisSection, budgetSection].join(
        `<hr style="margin: 24pt 0; border: 0; border-top: 1pt solid #cbd5e1;" />`
      );
  }
}

export function exportStudyDossierWord(
  dossierType: StudyDossierType,
  title: string,
  organization: OrganizationSettings,
  project: PublicWorkProject,
  financials: ProjectFinancialSummary
): void {
  const inner = buildStudyDossierInnerHtml(dossierType, project, financials);
  const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" lang="el">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page Section1 { size: 21cm 29.7cm; margin: 1.5cm; }
    div.Section1 { page: Section1; width: 100%; max-width: 18cm; }
    * { font-family: "Calibri", Arial, sans-serif; font-size: 10pt; mso-bidi-font-size: 10pt; mso-ansi-font-size: 10pt; }
    body, p, div, span, td, th, h1, h2, h3, strong, em, li, table { font-family: "Calibri", Arial, sans-serif; font-size: 10pt; mso-bidi-font-size: 10pt; mso-ansi-font-size: 10pt; }
    body { color: #111827; margin: 0; }
    .header-box { border-bottom: 1.5pt solid #1e3a8a; padding-bottom: 8pt; margin-bottom: 14pt; }
    .org-title { font-weight: bold; color: #1e3a8a; }
    .meta { color: #4b5563; margin-top: 3pt; }
    h1 { font-weight: bold; text-align: center; margin: 10pt 0 14pt 0; }
    h2 { font-weight: bold; color: #1e3a8a; border-bottom: 1pt solid #e2e8f0; padding-bottom: 4pt; margin: 14pt 0 8pt 0; }
    h3 { font-weight: bold; margin: 10pt 0 4pt 0; color: #0f172a; }
    p { margin: 0 0 6pt 0; line-height: 1.4; }
    .muted { color: #64748b; font-style: italic; }
    .article-block { margin-bottom: 10pt; }
    table { width: 100%; table-layout: fixed; border-collapse: collapse; margin: 6pt 0 12pt 0; }
    th, td { border: 0.5pt solid #cbd5e1; padding: 3.5pt 4pt; text-align: left; word-wrap: break-word; overflow-wrap: break-word; }
    th { background-color: #f1f5f9; font-weight: bold; }
    .num { text-align: right; }
    .mono { font-family: "Calibri", Arial, sans-serif; font-size: 10pt; }
  </style>
</head>
<body>
  <div class="Section1">
  <div class="header-box">
    <div class="org-title">${escapeHtml(organization.name)} — ${escapeHtml(organization.department)}</div>
    <div class="meta">${escapeHtml(organization.address)} · ΑΦΜ: ${escapeHtml(organization.afm)}</div>
    <div class="meta">Έργο: ${escapeHtml(project.title)} · ΚΗΜΔΗΣ: ${escapeHtml(project.khmdisCode || "—")}</div>
  </div>
  <h1>${escapeHtml(title)}</h1>
  ${inner}
  </div>
</body>
</html>`;

  const blob = new Blob(["\uFEFF", html], { type: "application/msword;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `Teyxos_${dossierType}_${project.khmdisCode || project.id}.doc`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportTextToWordDoc(
  filename: string,
  title: string,
  bodyText: string,
  organization: OrganizationSettings,
  project: PublicWorkProject
): void {
  const escapedBody = bodyText
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .split("\n")
    .map((line) => `<p style="margin: 0 0 8pt 0; line-height: 1.5; font-family: 'Calibri', Arial, sans-serif; font-size: 10pt; mso-bidi-font-size: 10pt; mso-ansi-font-size: 10pt;">${line || "&nbsp;"}</p>`)
    .join("");

  const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" lang="el">
<head>
  <meta charset="utf-8" />
  <title>${title}</title>
  <style>
    @page Section1 { size: 21cm 29.7cm; margin: 1.5cm; }
    div.Section1 { page: Section1; width: 100%; max-width: 18cm; }
    * { font-family: "Calibri", Arial, sans-serif; font-size: 10pt; mso-bidi-font-size: 10pt; mso-ansi-font-size: 10pt; }
    body, p, div, span, td, th, h1 { font-family: "Calibri", Arial, sans-serif; font-size: 10pt; mso-bidi-font-size: 10pt; mso-ansi-font-size: 10pt; }
    body { color: #111827; margin: 0; }
    .header-box { border-bottom: 1.5pt solid #1e3a8a; padding-bottom: 10pt; margin-bottom: 16pt; }
    .org-title { font-weight: bold; color: #1e3a8a; }
    .meta { color: #4b5563; margin-top: 4pt; }
    h1 { font-weight: bold; margin: 12pt 0; text-align: center; }
  </style>
</head>
<body>
  <div class="Section1">
  <div class="header-box">
    <div class="org-title">${organization.name} — ${organization.department}</div>
    <div class="meta">${organization.address} · ΑΦΜ: ${organization.afm}</div>
    <div class="meta">Έργο: ${project.title} (ΚΗΜΔΗΣ: ${project.khmdisCode || "—"})</div>
  </div>
  <h1>${title}</h1>
  <div>${escapedBody}</div>
  </div>
</body>
</html>`;

  const blob = new Blob(["\uFEFF", html], { type: "application/msword;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${filename}.doc`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
