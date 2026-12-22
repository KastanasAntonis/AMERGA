import React, { useMemo, useRef, useState } from "react";
import {
  Plus,
  Trash2,
  Download,
  Printer,
  BookOpen,
  FolderPlus,
  Folder,
  FolderOpen,
  ArrowUp,
  ArrowDown,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Search,
  CheckSquare,
  Square,
  X,
  FileText,
  FileUp,
  ArrowRightLeft,
} from "lucide-react";
import { ArticlePickerModal, type ArticlePickerSelection } from "./ArticlePickerModal";
import type {
  BoqItem,
  BudgetTier,
  LibraryArticle,
  MeasurementRow,
  PriceAnalysisComponent,
  PublicWorkProject,
} from "../types/publicWorks";
import {
  UNIT_OPTIONS,
  buildPaginatedBudgetPages,
  calculateProjectFinancials,
  computeMeasurementLineQty,
  exportFullBudgetWorkbook,
  formatEuro,
  formatEuroInWords,
  formatNumber,
  getOrderedProjectCategories,
  getPriceForTier,
  getTierLabel,
  getUnitTakeoffConfig,
  groupBoqItemsByCategory,
  orderBoqItemsByCategories,
  resolveProjectTier,
  sanitizeMeasurementRowForUnit,
  toRomanNumeral,
} from "../utils/calculations";

interface TakeoffsAndBudgetsProps {
  project: PublicWorkProject;
  libraryArticles: LibraryArticle[];
  onUpdateProject: (updated: PublicWorkProject) => void;
  onNavigateToLibraries: () => void;
}

export const TakeoffsAndBudgets: React.FC<TakeoffsAndBudgetsProps> = ({
  project,
  libraryArticles,
  onUpdateProject,
  onNavigateToLibraries,
}) => {
  const [activePhase, setActivePhase] = useState<"prometrisi" | "epimetrisi">("prometrisi");
  const [newCategoryName, setNewCategoryName] = useState("");
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});
  const [collapsedItems, setCollapsedItems] = useState<Record<string, boolean>>({});
  const [showBudgetTable, setShowBudgetTable] = useState(true);

  // Direct Technical Spec / Tariff / Price Analysis Editor modal state for Project BOQ Items
  const [editingSpecsItem, setEditingSpecsItem] = useState<BoqItem | null>(null);
  const [specsTab, setSpecsTab] = useState<"technical" | "tariff" | "analysis">("technical");
  const specsFileInputRef = useRef<HTMLInputElement | null>(null);

  // Library Article Picker modal state
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerTargetCategory, setPickerTargetCategory] = useState<string>("__NONE__");
  const [pickerSearch, setPickerSearch] = useState("");
  const [pickerLibFilter, setPickerLibFilter] = useState<string>("ALL");
  const [pickerSelectedIds, setPickerSelectedIds] = useState<Record<string, boolean>>({});

  // Bulk Move Rows to Another Article state
  const [selectedRowIds, setSelectedRowIds] = useState<Record<string, boolean>>({});
  const [movePickerTarget, setMovePickerTarget] = useState<{
    title: string;
    subtitle: string;
    rowIds: string[];
    excludeBoqId?: string;
  } | null>(null);
  const [moveNotice, setMoveNotice] = useState<string | null>(null);

  const measurements = project.measurements || [];
  const financials = useMemo(() => calculateProjectFinancials(project), [project]);
  const budgetPages = useMemo(() => buildPaginatedBudgetPages(project), [project]);

  const orderedCategories = useMemo(() => getOrderedProjectCategories(project), [project]);
  const categoryGroups = useMemo(() => groupBoqItemsByCategory(project), [project]);

  // Calculate total takeoff per BOQ item per phase
  const sumsByItem = useMemo(() => {
    const map: Record<string, { prometrisi: number; epimetrisi: number }> = {};
    for (const item of project.boqItems) {
      map[item.id] = { prometrisi: 0, epimetrisi: 0 };
    }
    for (const row of measurements) {
      if (!map[row.boqItemId]) continue;
      const qty = computeMeasurementLineQty(row);
      map[row.boqItemId][row.phase] += qty;
    }
    return map;
  }, [measurements, project.boqItems]);

  const syncMeasurementsAndProject = (
    nextMeasurements: MeasurementRow[],
    targetBoqId: string,
    phase: "prometrisi" | "epimetrisi"
  ) => {
    const totalForPhase = nextMeasurements
      .filter((m) => m.boqItemId === targetBoqId && m.phase === phase)
      .reduce((acc, row) => acc + computeMeasurementLineQty(row), 0);

    const roundedTotal = Math.max(0, Number(totalForPhase.toFixed(2)));
    const nextBoq = project.boqItems.map((item) => {
      if (item.id !== targetBoqId) return item;
      if (phase === "prometrisi") {
        return { ...item, contractQty: roundedTotal };
      }
      return { ...item, currentQty: roundedTotal };
    });

    onUpdateProject({
      ...project,
      measurements: nextMeasurements,
      boqItems: nextBoq,
    });
  };

  const handleChangeBoqItemUnit = (boqItemId: string, nextUnit: string) => {
    const nextMeasurements = measurements.map((row) =>
      row.boqItemId === boqItemId ? sanitizeMeasurementRowForUnit(row, nextUnit) : row
    );

    const promRows = nextMeasurements.filter(
      (m) => m.boqItemId === boqItemId && m.phase === "prometrisi"
    );
    const epimRows = nextMeasurements.filter(
      (m) => m.boqItemId === boqItemId && m.phase === "epimetrisi"
    );

    const nextBoq = project.boqItems.map((item) => {
      if (item.id !== boqItemId) return item;
      return {
        ...item,
        unit: nextUnit,
        contractQty:
          promRows.length > 0
            ? Math.max(
                0,
                Number(
                  promRows.reduce((acc, r) => acc + computeMeasurementLineQty(r), 0).toFixed(2)
                )
              )
            : item.contractQty,
        currentQty:
          epimRows.length > 0
            ? Math.max(
                0,
                Number(
                  epimRows.reduce((acc, r) => acc + computeMeasurementLineQty(r), 0).toFixed(2)
                )
              )
            : item.currentQty,
      };
    });

    onUpdateProject({
      ...project,
      measurements: nextMeasurements,
      boqItems: nextBoq,
    });
  };

  const handleAddRow = (item: BoqItem) => {
    const cfg = getUnitTakeoffConfig(item.unit || "τεμ.");
    const defaults = cfg.defaultNewRow();
    const newRow: MeasurementRow = {
      id: `meas-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      boqItemId: item.id,
      phase: activePhase,
      location:
        activePhase === "prometrisi" ? "Νέα γραμμή προμέτρησης" : "Νέα γραμμή επιμέτρησης",
      sign: 1,
      ...defaults,
    };
    setCollapsedItems((prev) => ({ ...prev, [item.id]: false }));
    const next = [...measurements, newRow];
    syncMeasurementsAndProject(next, item.id, activePhase);
  };

  const handleUpdateRow = (
    boqItemId: string,
    rowId: string,
    field: keyof MeasurementRow,
    value: string | number | null
  ) => {
    const next = measurements.map((r) => (r.id === rowId ? { ...r, [field]: value } : r));
    syncMeasurementsAndProject(next, boqItemId, activePhase);
  };

  const handleDeleteRow = (boqItemId: string, rowId: string) => {
    const next = measurements.filter((r) => r.id !== rowId);
    setSelectedRowIds((prev) => {
      if (!prev[rowId]) return prev;
      const copy = { ...prev };
      delete copy[rowId];
      return copy;
    });
    syncMeasurementsAndProject(next, boqItemId, activePhase);
  };

  const activePhaseRowIds = useMemo(
    () => measurements.filter((m) => m.phase === activePhase).map((m) => m.id),
    [activePhase, measurements]
  );

  const selectedActiveRowIds = useMemo(
    () => activePhaseRowIds.filter((id) => Boolean(selectedRowIds[id])),
    [activePhaseRowIds, selectedRowIds]
  );

  const toggleRowSelected = (rowId: string) => {
    setSelectedRowIds((prev) => {
      const next = { ...prev };
      if (next[rowId]) delete next[rowId];
      else next[rowId] = true;
      return next;
    });
  };

  const toggleManyRowsSelected = (rowIds: string[]) => {
    setSelectedRowIds((prev) => {
      const allSelected = rowIds.length > 0 && rowIds.every((id) => Boolean(prev[id]));
      const next = { ...prev };
      for (const id of rowIds) {
        if (allSelected) delete next[id];
        else next[id] = true;
      }
      return next;
    });
  };

  const handleBulkMoveRowsToArticle = (rowIds: string[], selection: ArticlePickerSelection) => {
    if (rowIds.length === 0) return;
    if (selection.type !== "boq" && selection.type !== "library") return;

    const projectTier = resolveProjectTier(project);
    let nextCategories = [...orderedCategories];
    let nextBoq = [...project.boqItems];
    let targetBoq: BoqItem | undefined;

    if (selection.type === "boq" && selection.boqItem) {
      targetBoq = nextBoq.find((b) => b.id === selection.boqItem!.id);
    } else if (selection.type === "library" && selection.libraryArticle) {
      const art = selection.libraryArticle;
      targetBoq = nextBoq.find(
        (b) => b.code.trim().toUpperCase() === art.code.trim().toUpperCase()
      );
      if (!targetBoq) {
        const cat = (art.category || "ΓΕΝΙΚΕΣ ΕΡΓΑΣΙΕΣ").trim();
        if (!nextCategories.some((c) => c.toLowerCase() === cat.toLowerCase())) {
          nextCategories = [...nextCategories, cat];
        }
        const price = getPriceForTier(art, projectTier);
        const createdBoq: BoqItem = {
          id: `boq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          code: art.code,
          description: art.description,
          unit: art.unit,
          unitPrice: price,
          contractQty: 0,
          prevCertifiedQty: 0,
          currentQty: 0,
          workCategory: cat,
          priceAnalysis: art.priceAnalysis ? art.priceAnalysis.map((c) => ({ ...c })) : undefined,
        };
        targetBoq = createdBoq;
        nextBoq = orderBoqItemsByCategories([...nextBoq, createdBoq], nextCategories);
      }
    }

    if (!targetBoq) return;
    const destBoq = targetBoq;

    const rowIdSet = new Set(rowIds);
    const touchedBoqIds = new Set<string>([destBoq.id]);
    const nextMeasurements = measurements.map((row) => {
      if (!rowIdSet.has(row.id)) return row;
      touchedBoqIds.add(row.boqItemId);
      const moved: MeasurementRow = { ...row, boqItemId: destBoq.id };
      return sanitizeMeasurementRowForUnit(moved, destBoq.unit);
    });

    const updatedBoq = nextBoq.map((item) => {
      if (!touchedBoqIds.has(item.id)) return item;
      const promSum = nextMeasurements
        .filter((m) => m.boqItemId === item.id && m.phase === "prometrisi")
        .reduce((acc, r) => acc + computeMeasurementLineQty(r), 0);
      const epimSum = nextMeasurements
        .filter((m) => m.boqItemId === item.id && m.phase === "epimetrisi")
        .reduce((acc, r) => acc + computeMeasurementLineQty(r), 0);
      return {
        ...item,
        contractQty: Math.max(0, Number(promSum.toFixed(2))),
        currentQty: Math.max(0, Number(epimSum.toFixed(2))),
      };
    });

    onUpdateProject({
      ...project,
      workCategories: nextCategories,
      boqItems: updatedBoq,
      measurements: nextMeasurements,
    });

    setCollapsedItems((prev) => ({ ...prev, [destBoq.id]: false }));
    setSelectedRowIds({});
    setMoveNotice(
      `Μεταφέρθηκαν ${rowIds.length} γραμμές στο άρθρο ${destBoq.code} (${destBoq.unit}).`
    );
    window.setTimeout(() => setMoveNotice(null), 5000);
  };

  const parseDimInput = (raw: string): number | null => {
    if (raw.trim() === "") return null;
    const val = Number(raw);
    return Number.isFinite(val) ? val : null;
  };

  const handleAddCategory = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = newCategoryName.trim();
    if (!trimmed) return;
    if (orderedCategories.some((c) => c.toLowerCase() === trimmed.toLowerCase())) {
      setNewCategoryName("");
      return;
    }
    const nextCategories = [...orderedCategories, trimmed];
    onUpdateProject({
      ...project,
      workCategories: nextCategories,
      boqItems: orderBoqItemsByCategories(project.boqItems, nextCategories),
    });
    setCollapsedCategories((prev) => ({ ...prev, [trimmed]: false }));
    setNewCategoryName("");
  };

  const handleMoveCategory = (catName: string, direction: -1 | 1) => {
    const idx = orderedCategories.indexOf(catName);
    if (idx === -1) return;
    const swapIdx = idx + direction;
    if (swapIdx < 0 || swapIdx >= orderedCategories.length) return;
    const nextCategories = [...orderedCategories];
    [nextCategories[idx], nextCategories[swapIdx]] = [
      nextCategories[swapIdx],
      nextCategories[idx],
    ];
    onUpdateProject({
      ...project,
      workCategories: nextCategories,
      boqItems: orderBoqItemsByCategories(project.boqItems, nextCategories),
    });
  };

  const handleDeleteCategory = (catName: string) => {
    const nextCategories = orderedCategories.filter((c) => c !== catName);
    const updatedItems = project.boqItems.map((item) =>
      (item.workCategory || "").trim() === catName ? { ...item, workCategory: undefined } : item
    );
    onUpdateProject({
      ...project,
      workCategories: nextCategories,
      boqItems: orderBoqItemsByCategories(updatedItems, nextCategories),
    });
  };

  const handleAssignItemCategory = (boqItemId: string, nextCategory: string) => {
    const trimmed = nextCategory.trim();
    const nextCategories =
      trimmed && !orderedCategories.includes(trimmed)
        ? [...orderedCategories, trimmed]
        : orderedCategories;
    const updatedItems = project.boqItems.map((item) =>
      item.id === boqItemId ? { ...item, workCategory: trimmed || undefined } : item
    );
    if (trimmed) {
      setCollapsedCategories((prev) => ({ ...prev, [trimmed]: false }));
    }
    onUpdateProject({
      ...project,
      workCategories: nextCategories,
      boqItems: orderBoqItemsByCategories(updatedItems, nextCategories),
    });
  };

  const handleDeleteBoqItem = (boqItemId: string) => {
    const nextBoq = project.boqItems.filter((item) => item.id !== boqItemId);
    const nextMeasurements = measurements.filter((m) => m.boqItemId !== boqItemId);
    onUpdateProject({
      ...project,
      boqItems: nextBoq,
      measurements: nextMeasurements,
    });
  };

  const existingProjectCodes = useMemo(
    () => new Set(project.boqItems.map((b) => b.code.trim().toLowerCase())),
    [project.boqItems]
  );

  const libraryFilterOptions = useMemo(() => {
    const cats = new Set<string>();
    libraryArticles.forEach((a) => {
      if (a.category?.trim()) cats.add(a.category.trim());
    });
    return Array.from(cats).sort((a, b) => a.localeCompare(b, "el"));
  }, [libraryArticles]);

  const filteredLibraryArticles = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return libraryArticles.filter((art) => {
      if (pickerLibFilter !== "ALL" && (art.category?.trim() || "") !== pickerLibFilter) {
        return false;
      }
      if (!q) return true;
      return (
        art.code.toLowerCase().includes(q) ||
        art.description.toLowerCase().includes(q) ||
        (art.category || "").toLowerCase().includes(q) ||
        (art.subcategory || "").toLowerCase().includes(q) ||
        (art.sourceLibrary || "").toLowerCase().includes(q)
      );
    });
  }, [libraryArticles, pickerSearch, pickerLibFilter]);

  const selectedLibraryCount = useMemo(
    () => Object.values(pickerSelectedIds).filter(Boolean).length,
    [pickerSelectedIds]
  );

  const openArticlePicker = (targetCategory?: string) => {
    if (targetCategory && targetCategory.trim()) {
      setPickerTargetCategory(targetCategory.trim());
    } else if (orderedCategories.length > 0) {
      setPickerTargetCategory(orderedCategories[0]);
    } else {
      setPickerTargetCategory("__LIB_CAT__");
    }
    setPickerSearch("");
    setPickerLibFilter("ALL");
    setPickerSelectedIds({});
    setPickerOpen(true);
  };

  const togglePickerSelection = (articleId: string) => {
    setPickerSelectedIds((prev) => ({ ...prev, [articleId]: !prev[articleId] }));
  };

  const handleSelectAllFiltered = () => {
    const next: Record<string, boolean> = { ...pickerSelectedIds };
    filteredLibraryArticles.forEach((a) => {
      next[a.id] = true;
    });
    setPickerSelectedIds(next);
  };

  const handleClearPickerSelection = () => {
    setPickerSelectedIds({});
  };

  const handleConfirmLibrarySelection = () => {
    const chosen = libraryArticles.filter((a) => pickerSelectedIds[a.id]);
    if (chosen.length === 0) return;

    const effective = resolveProjectTier(project, financials.studyTotalNet);
    const nextCategories = [...orderedCategories];
    const nextCollapsedCats = { ...collapsedCategories };
    const nextCollapsedItems = { ...collapsedItems };

    const timestamp = Date.now();
    const newBoqItems: BoqItem[] = chosen.map((art, idx) => {
      let resolvedCategory: string | undefined;
      if (pickerTargetCategory === "__NONE__") {
        resolvedCategory = undefined;
      } else if (pickerTargetCategory === "__LIB_CAT__") {
        resolvedCategory = art.category?.trim() || undefined;
      } else {
        resolvedCategory = pickerTargetCategory.trim() || undefined;
      }

      if (resolvedCategory && !nextCategories.includes(resolvedCategory)) {
        nextCategories.push(resolvedCategory);
      }

      const id = `boq-lib-${timestamp}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
      nextCollapsedItems[id] = false;

      return {
        id,
        code: art.code,
        description: art.description,
        unit: art.unit || "τεμ.",
        contractQty: 0,
        prevCertifiedQty: 0,
        currentQty: 0,
        unitPrice: getPriceForTier(art, effective),
        priceUnder1_5M: art.priceUnder1_5M ?? art.unitPrice,
        price1_5MTo5M: art.price1_5MTo5M ?? Number((art.unitPrice * 0.94).toFixed(2)),
        priceOver5M: art.priceOver5M ?? Number((art.unitPrice * 0.88).toFixed(2)),
        priceOver10M: art.priceOver10M,
        revisionCode: art.revisionCode,
        revisionPrice: art.revisionPrice,
        transportFlag: art.transportFlag,
        technicalDescription: art.technicalDescription,
        detailedTariffText: art.detailedTariffText,
        priceAnalysis: art.priceAnalysis,
        workCategory: resolvedCategory,
      };
    });

    nextCategories.forEach((cat, idx) => {
      nextCollapsedCats[`${idx + 1}-${cat}`] = false;
    });

    const nextBoq = orderBoqItemsByCategories([...project.boqItems, ...newBoqItems], nextCategories);
    onUpdateProject({
      ...project,
      workCategories: nextCategories,
      boqItems: nextBoq,
    });
    setCollapsedCategories(nextCollapsedCats);
    setCollapsedItems(nextCollapsedItems);
    setPickerOpen(false);
    setPickerSelectedIds({});
  };

  const handleApplyTierPrices = (nextTierSelection?: BudgetTier) => {
    const tierMode = nextTierSelection ?? project.budgetTier ?? "auto";
    const tempProject: PublicWorkProject = { ...project, budgetTier: tierMode };
    const effective = resolveProjectTier(tempProject, financials.studyTotalNet);
    const updatedBoq = project.boqItems.map((item) => ({
      ...item,
      unitPrice: getPriceForTier(item, effective),
    }));
    onUpdateProject({
      ...tempProject,
      boqItems: updatedBoq,
    });
  };

  const getCategoryKey = (group: { categoryNumber: number | null; name: string }) =>
    `${group.categoryNumber ?? "root"}-${group.name}`;

  const toggleCategoryCollapse = (key: string) => {
    setCollapsedCategories((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleItemCollapse = (itemId: string) => {
    setCollapsedItems((prev) => ({ ...prev, [itemId]: !prev[itemId] }));
  };

  const expandAll = () => {
    setCollapsedCategories({});
    setCollapsedItems({});
  };

  const collapseAll = () => {
    const nextCats: Record<string, boolean> = {};
    categoryGroups.forEach((g) => {
      if (g.categoryNumber !== null) {
        nextCats[getCategoryKey(g)] = true;
      }
    });
    const nextItems: Record<string, boolean> = {};
    project.boqItems.forEach((b) => {
      nextItems[b.id] = true;
    });
    setCollapsedCategories(nextCats);
    setCollapsedItems(nextItems);
  };

  const renderArticleBranch = (item: BoqItem, categoryAa: number, globalAt: number) => {
    const isItemCollapsed = !!collapsedItems[item.id];
    const cfg = getUnitTakeoffConfig(item.unit || "τεμ.");
    const rows = measurements.filter(
      (m) => m.boqItemId === item.id && m.phase === activePhase
    );
    const activeQty = activePhase === "prometrisi" ? item.contractQty : item.currentQty;
    const sumForPhase =
      activePhase === "prometrisi"
        ? sumsByItem[item.id]?.prometrisi || 0
        : sumsByItem[item.id]?.epimetrisi || 0;
    const hasTechSpec = Boolean(item.technicalDescription?.trim());
    const paCount = item.priceAnalysis?.length || 0;

    return (
      <div key={item.id} className="relative pl-6 pt-2.5">
        {/* Horizontal branch tick connecting to parent tree spine */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-0 top-6 h-px w-5 bg-slate-300"
        />

        <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
          {/* Article Tree Node Header */}
          <div className="flex flex-col gap-2.5 bg-slate-50/70 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 flex-1 items-start gap-2">
              <button
                type="button"
                onClick={() => toggleItemCollapse(item.id)}
                className="mt-0.5 rounded p-0.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 shrink-0"
                title={isItemCollapsed ? "Ανάπτυξη προμετρήσεων" : "Σύμπτυξη προμετρήσεων"}
              >
                {isItemCollapsed ? (
                  <ChevronRight className="h-4 w-4" />
                ) : (
                  <ChevronDown className="h-4 w-4" />
                )}
              </button>

              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => toggleItemCollapse(item.id)}
                  className="text-left group"
                >
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-mono text-xs font-bold text-slate-700">
                      Α/Α {categoryAa}
                    </span>
                    <span className="font-mono text-xs font-bold text-blue-900">
                      Α.Τ. {globalAt}
                    </span>
                    <span className="font-mono text-xs font-semibold text-slate-700">
                      [{item.code}]
                    </span>
                    <span className="text-xs sm:text-sm font-semibold text-slate-900 group-hover:text-blue-900">
                      {item.description}
                    </span>
                  </div>
                </button>

                {/* Inline Article Metadata Controls */}
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] no-print">
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-500">Κατηγορία:</span>
                    <select
                      value={item.workCategory || ""}
                      onChange={(e) => handleAssignItemCategory(item.id, e.target.value)}
                      className="rounded border border-slate-200 bg-white px-2 py-0.5 font-medium text-slate-800 focus:border-blue-800 focus:outline-none"
                    >
                      <option value="">Χωρίς κατηγορία</option>
                      {orderedCategories.map((cat, cIdx) => (
                        <option key={cat} value={cat}>
                          Α/Α {cIdx + 1}. {cat}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-500">Μ.Μ.:</span>
                    <select
                      value={item.unit}
                      onChange={(e) => handleChangeBoqItemUnit(item.id, e.target.value)}
                      className="rounded border border-slate-200 bg-white px-2 py-0.5 font-medium text-slate-800 focus:border-blue-800 focus:outline-none"
                    >
                      {!UNIT_OPTIONS.some((opt) => opt.value === item.unit) &&
                        item.unit.trim() !== "" && (
                          <option value={item.unit}>{item.unit} (Υπάρχουσα)</option>
                        )}
                      {UNIT_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-500">Σχέδιο:</span>
                    <input
                      type="text"
                      value={item.takeoffReference || ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        onUpdateProject({
                          ...project,
                          boqItems: project.boqItems.map((b) =>
                            b.id === item.id ? { ...b, takeoffReference: val } : b
                          ),
                        });
                      }}
                      placeholder="π.χ. ΠΡΟΜ.ΣΧ.3"
                      className="w-28 rounded border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px] text-slate-800 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Right Article Summary & Actions */}
            <div className="flex flex-wrap items-center gap-2.5 pl-6 sm:pl-0 shrink-0">
              <div className="text-right">
                <div className="font-mono text-xs font-bold text-slate-900 tabular-nums whitespace-nowrap">
                  {formatNumber(activeQty)} {item.unit} × {formatEuro(item.unitPrice)} ={" "}
                  <span className="text-blue-900">{formatEuro(activeQty * item.unitPrice)}</span>
                </div>
                <div className="text-[11px] text-slate-500">
                  {rows.length > 0
                    ? `${rows.length} γραμμές (${cfg.modeLabel})`
                    : `Χωρίς γραμμές (${cfg.modeLabel})`}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setEditingSpecsItem({
                    ...item,
                    priceAnalysis: item.priceAnalysis
                      ? item.priceAnalysis.map((c) => ({ ...c }))
                      : [],
                  });
                  setSpecsTab("technical");
                }}
                title="Επεξεργασία Τεχνικής Προδιαγραφής, Αναλυτικού Τιμολογίου & Ανάλυσης Τιμών"
                className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap shrink-0 no-print ${
                  hasTechSpec || paCount > 0
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                    : "border-slate-200 bg-white text-slate-700 hover:border-blue-800 hover:text-blue-900"
                }`}
              >
                <FileText className="h-3 w-3" />
                <span>
                  Προδιαγραφές & Ανάλυση
                  {paCount > 0 ? ` (${paCount})` : ""}
                </span>
              </button>

              {rows.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setMovePickerTarget({
                      title: `Μεταφορά όλων των γραμμών από «${item.code}»`,
                      subtitle: `Θα μεταφερθούν ${rows.length} γραμμές ${activePhase === "prometrisi" ? "προμέτρησης" : "επιμέτρησης"} στο άρθρο που θα επιλέξετε.`,
                      rowIds: rows.map((r) => r.id),
                      excludeBoqId: item.id,
                    })
                  }
                  title="Μετακίνηση όλων των γραμμών αυτού του άρθρου σε άλλο άρθρο"
                  className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-semibold text-blue-900 hover:bg-blue-100 whitespace-nowrap shrink-0 no-print"
                >
                  <ArrowRightLeft className="h-3 w-3" />
                  <span>Αλλαγή Άρθρου ({rows.length})</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => handleAddRow(item)}
                className="inline-flex items-center gap-1 rounded-md bg-blue-800 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-900 whitespace-nowrap shrink-0 no-print"
              >
                <Plus className="h-3 w-3" />
                <span>Γραμμή</span>
              </button>

              <button
                type="button"
                onClick={() => handleDeleteBoqItem(item.id)}
                title="Διαγραφή άρθρου από το έργο"
                className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-600 no-print"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Level 3: Nested Measurement Rows Branch */}
          {!isItemCollapsed && (
            <div className="border-t border-slate-200 pl-6 pr-3 py-3 bg-white">
              <div className="border-l-2 border-blue-200 pl-4 space-y-2.5">
                {rows.length === 0 ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs text-slate-500">
                    <span>
                      Δεν υπάρχουν γραμμές{" "}
                      {activePhase === "prometrisi" ? "προμέτρησης" : "επιμέτρησης"} ({cfg.modeLabel}).
                    </span>
                    <button
                      type="button"
                      onClick={() => handleAddRow(item)}
                      className="inline-flex items-center gap-1 rounded border border-blue-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-50 no-print"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Προσθήκη Γραμμής</span>
                    </button>
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full border-collapse text-left">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                          <th className="px-2 py-2 w-8 text-center no-print">
                            <button
                              type="button"
                              onClick={() => toggleManyRowsSelected(rows.map((r) => r.id))}
                              className="inline-flex items-center justify-center text-slate-400 hover:text-blue-800"
                              title="Επιλογή / αποεπιλογή όλων των γραμμών αυτού του άρθρου"
                            >
                              {rows.length > 0 && rows.every((r) => Boolean(selectedRowIds[r.id])) ? (
                                <CheckSquare className="h-3.5 w-3.5 text-amber-600" />
                              ) : (
                                <Square className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </th>
                          <th className="px-2 py-2 w-10 text-center">Α/Α</th>
                          <th className="px-3 py-2 min-w-[200px]">Θέση / Περιγραφή Τμήματος</th>
                          <th className="px-2 py-2 w-16 text-center">+ / -</th>
                          <th className="px-2 py-2 w-24 text-right">{cfg.countLabel}</th>
                          {cfg.showLength && (
                            <th className="px-2 py-2 w-24 text-right">{cfg.lengthLabel}</th>
                          )}
                          {cfg.showWidth && (
                            <th className="px-2 py-2 w-24 text-right">{cfg.widthLabel}</th>
                          )}
                          {cfg.showHeight && (
                            <th className="px-2 py-2 w-24 text-right">{cfg.heightLabel}</th>
                          )}
                          <th className="px-3 py-2 w-28 text-right">Άθροισμα ({item.unit})</th>
                          <th className="px-2 py-2 w-8 no-print"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {rows.map((row, rIdx) => {
                          const rowQty = computeMeasurementLineQty(row);
                          const isRowSelected = Boolean(selectedRowIds[row.id]);
                          return (
                            <tr
                              key={row.id}
                              className={isRowSelected ? "bg-amber-50/80 hover:bg-amber-50" : "hover:bg-slate-50/70"}
                            >
                              <td className="px-2 py-1.5 text-center no-print">
                                <button
                                  type="button"
                                  onClick={() => toggleRowSelected(row.id)}
                                  className={`inline-flex items-center justify-center ${
                                    isRowSelected ? "text-amber-600" : "text-slate-300 hover:text-slate-600"
                                  }`}
                                  title="Επιλογή γραμμής για μαζική μεταφορά σε άλλο άρθρο"
                                >
                                  {isRowSelected ? (
                                    <CheckSquare className="h-3.5 w-3.5" />
                                  ) : (
                                    <Square className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              </td>
                              <td className="px-2 py-1.5 text-center font-mono text-[11px] text-slate-500">
                                {toRomanNumeral(rIdx + 1)})
                              </td>
                              <td className="px-3 py-1.5">
                                <input
                                  type="text"
                                  value={row.location}
                                  onChange={(e) =>
                                    handleUpdateRow(item.id, row.id, "location", e.target.value)
                                  }
                                  className="w-full rounded border border-transparent bg-transparent px-1.5 py-1 text-xs text-slate-900 hover:border-slate-200 focus:border-blue-800 focus:bg-white focus:outline-none"
                                />
                              </td>
                              <td className="px-2 py-1.5 text-center">
                                <select
                                  value={row.sign}
                                  onChange={(e) =>
                                    handleUpdateRow(
                                      item.id,
                                      row.id,
                                      "sign",
                                      Number(e.target.value) === -1 ? -1 : 1
                                    )
                                  }
                                  className={`rounded border border-slate-200 px-1.5 py-1 font-mono text-xs font-bold ${
                                    row.sign === -1
                                      ? "text-red-700 bg-red-50"
                                      : "text-slate-900 bg-white"
                                  }`}
                                >
                                  <option value={1}>+</option>
                                  <option value={-1}>-</option>
                                </select>
                              </td>
                              <td className="px-2 py-1.5">
                                <input
                                  type="number"
                                  step="0.01"
                                  value={row.count ?? ""}
                                  placeholder="—"
                                  onChange={(e) =>
                                    handleUpdateRow(
                                      item.id,
                                      row.id,
                                      "count",
                                      parseDimInput(e.target.value)
                                    )
                                  }
                                  className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-right font-mono text-xs tabular-nums focus:border-blue-800 focus:outline-none"
                                />
                              </td>
                              {cfg.showLength && (
                                <td className="px-2 py-1.5">
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={row.length ?? ""}
                                    placeholder="—"
                                    onChange={(e) =>
                                      handleUpdateRow(
                                        item.id,
                                        row.id,
                                        "length",
                                        parseDimInput(e.target.value)
                                      )
                                    }
                                    className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-right font-mono text-xs tabular-nums focus:border-blue-800 focus:outline-none"
                                  />
                                </td>
                              )}
                              {cfg.showWidth && (
                                <td className="px-2 py-1.5">
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={row.width ?? ""}
                                    placeholder="—"
                                    onChange={(e) =>
                                      handleUpdateRow(
                                        item.id,
                                        row.id,
                                        "width",
                                        parseDimInput(e.target.value)
                                      )
                                    }
                                    className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-right font-mono text-xs tabular-nums focus:border-blue-800 focus:outline-none"
                                  />
                                </td>
                              )}
                              {cfg.showHeight && (
                                <td className="px-2 py-1.5">
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={row.height ?? ""}
                                    placeholder="—"
                                    onChange={(e) =>
                                      handleUpdateRow(
                                        item.id,
                                        row.id,
                                        "height",
                                        parseDimInput(e.target.value)
                                      )
                                    }
                                    className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-right font-mono text-xs tabular-nums focus:border-blue-800 focus:outline-none"
                                  />
                                </td>
                              )}
                              <td
                                className={`px-3 py-1.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                                  rowQty < 0 ? "text-red-700" : "text-slate-900"
                                }`}
                              >
                                {formatNumber(rowQty)}
                              </td>
                              <td className="px-2 py-1.5 text-center no-print">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteRow(item.id, row.id)}
                                  className="p-1 text-slate-400 hover:text-red-600"
                                  title="Διαγραφή γραμμής"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {rows.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-0.5">
                    <button
                      type="button"
                      onClick={() => handleAddRow(item)}
                      className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-blue-800 hover:text-blue-900 no-print"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Προσθήκη Γραμμής</span>
                    </button>
                    <div className="font-mono text-xs font-bold text-slate-900 tabular-nums">
                      Σύνολο {activePhase === "prometrisi" ? "Προμέτρησης" : "Επιμέτρησης"}:{" "}
                      {formatNumber(sumForPhase)} {item.unit} ({formatEuro(activeQty * item.unitPrice)})
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between no-print">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Προμετρήσεις, Επιμετρήσεις & Προϋπολογισμός
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Δενδρική δομή Κατηγορίες → Άρθρα → Γραμμές Προμέτρησης. Οι αλλαγές υπολογίζουν αυτόματα τον Προϋπολογισμό Μελέτης και τους Λογαριασμούς.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openArticlePicker()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <BookOpen className="h-3.5 w-3.5 text-blue-800" />
            <span>Επιλογή από Βιβλιοθήκη</span>
          </button>
          <button
            type="button"
            onClick={() => exportFullBudgetWorkbook(project, financials)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-800 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-900 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Εξαγωγή Πλήρους Excel (.xlsx)</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Εκτύπωση</span>
          </button>
        </div>
      </div>

      {/* Phase Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setActivePhase("prometrisi")}
            className={`rounded-md px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              activePhase === "prometrisi"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            Προμετρήσεις Μελέτης (Βγάζει Προϋπολογισμό)
          </button>
          <button
            type="button"
            onClick={() => setActivePhase("epimetrisi")}
            className={`rounded-md px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              activePhase === "epimetrisi"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            Επιμετρήσεις Έργου (Ενημερώνει {project.accountNumber}ο Λογαριασμό)
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={expandAll}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <ChevronsUpDown className="h-3.5 w-3.5" />
            <span>Ανάπτυξη Όλων</span>
          </button>
          <button
            type="button"
            onClick={collapseAll}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <ChevronsDownUp className="h-3.5 w-3.5" />
            <span>Σύμπτυξη Όλων</span>
          </button>
        </div>
      </div>

      {/* Tree Workspace Card */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        {/* Tree Toolbar: Create Category & Add Article */}
        <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between no-print">
          <form onSubmit={handleAddCategory} className="flex flex-1 items-center gap-2 max-w-xl">
            <input
              type="text"
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              placeholder="Νέα κατηγορία δέντρου (π.χ. ΧΩΜΑΤΟΥΡΓΙΚΑ)..."
              className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!newCategoryName.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              <span>Νέα Κατηγορία</span>
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {activePhaseRowIds.length > 0 && (
              <button
                type="button"
                onClick={() => toggleManyRowsSelected(activePhaseRowIds)}
                className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 whitespace-nowrap"
                title="Επιλογή όλων των γραμμών προμέτρησης για μαζική μεταφορά σε άλλο άρθρο"
              >
                <CheckSquare className="h-3.5 w-3.5" />
                <span>
                  {selectedActiveRowIds.length === activePhaseRowIds.length
                    ? "Αποεπιλογή όλων"
                    : `Επιλογή όλων (${activePhaseRowIds.length})`}
                </span>
              </button>
            )}
            <span className="text-xs font-medium text-slate-500">
              {orderedCategories.length > 0
                ? `${orderedCategories.length} Κατηγορίες · ${project.boqItems.length} Άρθρα`
                : `${project.boqItems.length} Άρθρα`}
            </span>
            <button
              type="button"
              onClick={() => openArticlePicker()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:border-blue-800 hover:text-blue-900 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Προσθήκη Άρθρου</span>
            </button>
          </div>
        </div>

        {moveNotice && (
          <div className="flex items-center justify-between gap-2 border-b border-emerald-200 bg-emerald-50 px-5 py-2.5 text-xs font-semibold text-emerald-900 no-print">
            <span>{moveNotice}</span>
            <button
              type="button"
              onClick={() => setMoveNotice(null)}
              className="text-emerald-700 hover:text-emerald-950"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Hierarchical Tree Body */}
        <div className="p-4 sm:p-5 space-y-4">
          {project.boqItems.length === 0 && orderedCategories.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-6 py-12 text-center space-y-3">
              <p className="text-sm font-semibold text-slate-900">
                Το δέντρο προμετρήσεων είναι κενό
              </p>
              <p className="text-xs text-slate-500">
                Δημιουργήστε μια κατηγορία επάνω ή επιλέξτε άρθρα από τις Βιβλιοθήκες σας για να χτίσετε τις προμετρήσεις του έργου.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => openArticlePicker()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-800 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-900"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Επιλογή Άρθρων από Βιβλιοθήκη</span>
                </button>
                <button
                  type="button"
                  onClick={onNavigateToLibraries}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  <span>Διαχείριση Βιβλιοθηκών</span>
                </button>
              </div>
            </div>
          ) : (
            categoryGroups.map((group) => {
              const catKey = getCategoryKey(group);
              const isCatCollapsed = !!collapsedCategories[catKey];
              const groupSubtotal =
                activePhase === "prometrisi" ? group.subtotalContract : group.subtotalCurrent;

              if (group.categoryNumber === null) {
                return (
                  <div key={catKey} className="border-l-2 border-slate-300 space-y-1">
                    {group.items.map(({ item, categoryAa, globalAt }) =>
                      renderArticleBranch(item, categoryAa, globalAt)
                    )}
                  </div>
                );
              }

              return (
                <div
                  key={catKey}
                  className="rounded-xl border border-slate-200 bg-slate-50/40 overflow-hidden"
                >
                  {/* Level 1: Category Folder Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-100/90 px-3.5 py-2.5">
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => toggleCategoryCollapse(catKey)}
                        className="rounded p-0.5 text-slate-600 hover:bg-white hover:text-slate-900 shrink-0"
                        title={isCatCollapsed ? "Ανάπτυξη κατηγορίας" : "Σύμπτυξη κατηγορίας"}
                      >
                        {isCatCollapsed ? (
                          <ChevronRight className="h-4 w-4" />
                        ) : (
                          <ChevronDown className="h-4 w-4" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => toggleCategoryCollapse(catKey)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        {isCatCollapsed ? (
                          <Folder className="h-4 w-4 text-blue-800 shrink-0" />
                        ) : (
                          <FolderOpen className="h-4 w-4 text-blue-800 shrink-0" />
                        )}
                        <span className="font-mono text-xs font-bold text-blue-900 whitespace-nowrap">
                          Α/Α {group.categoryNumber}.
                        </span>
                        <span className="truncate text-xs sm:text-sm font-bold text-slate-900">
                          {group.name}
                        </span>
                        <span className="font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                          ({group.items.length} άρθρα · {formatEuro(groupSubtotal)})
                        </span>
                      </button>
                    </div>

                    <div className="flex items-center gap-1 no-print">
                      {!group.isUncategorized && (
                        <>
                          <button
                            type="button"
                            onClick={() => openArticlePicker(group.name)}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:border-blue-800 hover:text-blue-900 whitespace-nowrap"
                          >
                            <Plus className="h-3 w-3" />
                            <span>Άρθρο</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveCategory(group.name, -1)}
                            disabled={group.categoryNumber === 1}
                            title="Μετακίνηση επάνω"
                            className="rounded p-1 text-slate-500 hover:bg-white hover:text-slate-900 disabled:opacity-30"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveCategory(group.name, 1)}
                            disabled={group.categoryNumber === orderedCategories.length}
                            title="Μετακίνηση κάτω"
                            className="rounded p-1 text-slate-500 hover:bg-white hover:text-slate-900 disabled:opacity-30"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteCategory(group.name)}
                            title="Διαγραφή κατηγορίας (τα άρθρα μένουν χωρίς κατηγορία)"
                            className="rounded p-1 text-slate-400 hover:bg-white hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Level 2: Articles inside Category Tree Spine */}
                  {!isCatCollapsed && (
                    <div className="px-4 pb-3.5 pt-1">
                      {group.items.length === 0 ? (
                        <div className="ml-2 border-l-2 border-slate-200 pl-5 py-3 text-xs text-slate-400">
                          Κενή κατηγορία — πατήστε «+ Άρθρο» επάνω για να προσθέσετε άρθρο εδώ.
                        </div>
                      ) : (
                        <div className="ml-2 border-l-2 border-slate-300 space-y-1">
                          {group.items.map(({ item, categoryAa, globalAt }) =>
                            renderArticleBranch(item, categoryAa, globalAt)
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Study Budget Recap (Ανακεφαλαίωση Προϋπολογισμού Μελέτης) */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between border-b border-slate-100 pb-4">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Ανακεφαλαίωση Προϋπολογισμού Μελέτης (Ν. 4412/2016)
            </h3>
            <p className="text-xs text-slate-500">
              Υπολογίζεται αυτόματα από τις ποσότητες προμέτρησης και τις τιμές της ενεργής κλίμακας έργου ({getTierLabel(financials.effectiveTier)}).
            </p>
          </div>
          <div className="sm:text-right">
            <div className="text-xs text-slate-500">Γενικό Σύνολο Μελέτης (με ΦΠΑ)</div>
            <div className="font-mono text-xl font-extrabold text-blue-900 tabular-nums">
              {formatEuro(financials.studyTotalGross)}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              {formatEuroInWords(financials.studyTotalGross)}
            </div>
          </div>
        </div>

        {/* Scale Tier, ΑΕΚΚ, Αρχαιολογία & Revision Reserve Controls */}
        <div className="flex flex-wrap items-end gap-4 border-b border-slate-100 pb-4 no-print">
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Κλίμακα Προϋπολογισμού Έργου
            </label>
            <select
              value={project.budgetTier ?? "auto"}
              onChange={(e) => handleApplyTierPrices(e.target.value as BudgetTier)}
              className="mt-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 focus:border-blue-800 focus:outline-none"
            >
              <option value="auto">Αυτόματη επιλογή ({getTierLabel(financials.effectiveTier)})</option>
              <option value="under_1_5m">Έργα &lt; 1,5 εκ. €</option>
              <option value="1_5m_to_5m">Έργα 1,5 – 5 εκ. €</option>
              <option value="over_5m">Έργα &gt; 5 εκ. €</option>
              <option value="over_10m">Έργα &gt; 10 εκ. €</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Α.Ε.Κ.Κ. (€)
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={project.aekkAmount ?? 0}
              onChange={(e) =>
                onUpdateProject({
                  ...project,
                  aekkAmount: Math.max(0, Number(e.target.value) || 0),
                })
              }
              className="mt-1 w-28 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs font-semibold tabular-nums focus:border-blue-800 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Αρχαιολογία (€)
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={project.archaeologyAmount ?? 0}
              onChange={(e) =>
                onUpdateProject({
                  ...project,
                  archaeologyAmount: Math.max(0, Number(e.target.value) || 0),
                })
              }
              className="mt-1 w-28 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs font-semibold tabular-nums focus:border-blue-800 focus:outline-none"
            />
          </div>

          <div>
            <div className="flex items-center justify-between gap-2">
              <label className="block text-xs font-semibold text-slate-700">
                Αναθεώρηση
              </label>
              <div className="inline-flex rounded border border-slate-200 bg-slate-50 p-0.5 text-[10px] font-semibold">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateProject({
                      ...project,
                      revisionMode: "percent",
                    })
                  }
                  className={`rounded px-1.5 py-0.5 transition-colors ${
                    (project.revisionMode ?? "percent") === "percent"
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  %
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateProject({
                      ...project,
                      revisionMode: "amount",
                      revisionAmount:
                        project.revisionMode === "amount"
                          ? project.revisionAmount ?? 0
                          : Number(financials.studyRevision.toFixed(2)),
                    })
                  }
                  className={`rounded px-1.5 py-0.5 transition-colors ${
                    project.revisionMode === "amount"
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  € Ποσό
                </button>
              </div>
            </div>
            {project.revisionMode === "amount" ? (
              <input
                type="number"
                min="0"
                step="0.01"
                value={project.revisionAmount ?? 0}
                onChange={(e) =>
                  onUpdateProject({
                    ...project,
                    revisionMode: "amount",
                    revisionAmount: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                placeholder="Ποσό (€)"
                className="mt-1 w-32 rounded-lg border border-blue-300 bg-white px-3 py-1.5 font-mono text-xs font-semibold tabular-nums focus:border-blue-800 focus:outline-none"
              />
            ) : (
              <input
                type="number"
                min="0"
                max="30"
                step="0.5"
                value={project.revisionPercent ?? 0}
                onChange={(e) =>
                  onUpdateProject({
                    ...project,
                    revisionMode: "percent",
                    revisionPercent: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="mt-1 w-28 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs font-semibold tabular-nums focus:border-blue-800 focus:outline-none"
              />
            )}
          </div>

          <button
            type="button"
            onClick={() => handleApplyTierPrices()}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-xs font-semibold text-slate-800 hover:border-blue-800 hover:text-blue-900 whitespace-nowrap"
          >
            Εφαρμογή Τιμών Κλίμακας στα Άρθρα
          </button>
        </div>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          <div>
            <div className="text-xs text-slate-500">1. Δαπάνη Εργασιών</div>
            <div className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums">
              {formatEuro(financials.boqBaseContract)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">
              2. Γ.Ε. & Ο.Ε. ({project.geoeIncludedInPrices ? "0%" : `${project.geoePercent}%`})
            </div>
            <div className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums">
              {formatEuro(financials.studyGeoe)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">
              3. Απρόβλεπτα ({project.contingenciesPercent}%)
            </div>
            <div className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums">
              {formatEuro(financials.studyContingencies)}
            </div>
          </div>
          {financials.studyAekk > 0 && (
            <div>
              <div className="text-xs text-slate-500">Α.Ε.Κ.Κ.</div>
              <div className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                {formatEuro(financials.studyAekk)}
              </div>
            </div>
          )}
          {financials.studyArchaeology > 0 && (
            <div>
              <div className="text-xs text-slate-500">Αρχαιολογία</div>
              <div className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                {formatEuro(financials.studyArchaeology)}
              </div>
            </div>
          )}
          <div>
            <div className="text-xs text-slate-500">
              {project.revisionMode === "amount"
                ? "Αναθεώρηση (Ποσό Στρογγυλοποίησης)"
                : `Αναθεώρηση (${project.revisionPercent ?? 0}%)`}
            </div>
            <div className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums">
              {formatEuro(financials.studyRevision)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Σύνολο Προ Φ.Π.Α.</div>
            <div className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums">
              {formatEuro(financials.studyTotalNet)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Φ.Π.Α. ({project.vatPercent}%)</div>
            <div className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums">
              {formatEuro(financials.studyTotalVat)}
            </div>
          </div>
        </div>
      </div>

      {/* Paginated Study Budget Table Preview (Μερική / Ολική Δαπάνη & Σε Μεταφορά / Από Μεταφορά) */}
      {project.boqItems.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5 no-print">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Πίνακας Προϋπολογισμού Μελέτης (Μερική & Ολική Δαπάνη · Σελίδες Α4)
              </h3>
              <p className="text-xs text-slate-500">
                Προεπισκόπηση σελιδοποίησης Α4 με «ΣΕ ΜΕΤΑΦΟΡΑ» / «ΑΠΟ ΜΕΤΑΦΟΡΑ» ({budgetPages.length}{" "}
                {budgetPages.length === 1 ? "σελίδα" : "σελίδες"}).
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowBudgetTable((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              {showBudgetTable ? (
                <>
                  <ChevronDown className="h-3.5 w-3.5" />
                  <span>Απόκρυψη Πίνακα</span>
                </>
              ) : (
                <>
                  <ChevronRight className="h-3.5 w-3.5" />
                  <span>Εμφάνιση Πίνακα</span>
                </>
              )}
            </button>
          </div>

          {showBudgetTable && (
            <div className="dossier-calibri-10 p-5 space-y-5">
              {budgetPages.map((page, pageIdx) => {
                const isLastPage = pageIdx === budgetPages.length - 1;
                return (
                  <div
                    key={`tk-bud-page-${page.pageNumber}`}
                    className={`space-y-1.5 ${!isLastPage ? "dossier-page-break-after" : ""}`}
                  >
                    {budgetPages.length > 1 && (
                      <div className="flex items-center justify-between text-slate-500">
                        <span className="font-semibold">
                          Σελίδα {page.pageNumber} από {page.totalPages}
                        </span>
                        {page.carriedForward && (
                          <span className="no-print italic text-slate-400">
                            Αλλαγή σελίδας Α4 (ΣΕ ΜΕΤΑΦΟΡΑ)
                          </span>
                        )}
                      </div>
                    )}
                    <div className="overflow-x-auto rounded-lg border border-slate-200">
                      <table className="w-full table-fixed border-collapse text-left">
                        <colgroup>
                          <col className="w-[5%]" />
                          <col className="w-[7%]" />
                          <col className="w-[10%]" />
                          <col className="w-[31%]" />
                          <col className="w-[6%]" />
                          <col className="w-[10%]" />
                          <col className="w-[10%]" />
                          <col className="w-[10.5%]" />
                          <col className="w-[10.5%]" />
                        </colgroup>
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-slate-700 font-bold">
                            <th className="px-1 py-2 text-center">Α/Α</th>
                            <th className="px-1 py-2 text-center">Α.Τ.</th>
                            <th className="px-1.5 py-2">Κωδικός</th>
                            <th className="px-2 py-2">Περιγραφή Εργασίας</th>
                            <th className="px-1 py-2 text-center">Μ.Μ.</th>
                            <th className="px-1.5 py-2 text-right">Ποσότητα</th>
                            <th className="px-1.5 py-2 text-right">Τιμή Μον. (€)</th>
                            <th className="px-1.5 py-2 text-right">Μερική Δαπάνη (€)</th>
                            <th className="px-1.5 py-2 text-right">Ολική Δαπάνη (€)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {page.broughtForward && (
                            <tr className="bg-slate-100 font-bold text-slate-900">
                              <td colSpan={7} className="px-2 py-1.5 text-right">
                                ΑΠΟ ΜΕΤΑΦΟΡΑ
                              </td>
                              <td className="px-2 py-1.5 text-right tabular-nums">
                                {page.broughtForward.partial > 0
                                  ? formatNumber(page.broughtForward.partial)
                                  : ""}
                              </td>
                              <td className="px-2 py-1.5 text-right tabular-nums">
                                {page.broughtForward.total > 0
                                  ? formatNumber(page.broughtForward.total)
                                  : ""}
                              </td>
                            </tr>
                          )}

                          {page.rows.map((row, rIdx) => {
                            if (row.kind === "catHeader") {
                              return (
                                <tr
                                  key={`tk-p${page.pageNumber}-cat-${row.categoryNumber}-${rIdx}`}
                                  className="bg-slate-200/80 font-bold text-slate-900"
                                >
                                  <td colSpan={2} className="px-2 py-1.5 text-blue-900">
                                    Α/Α {row.categoryNumber}
                                  </td>
                                  <td colSpan={7} className="px-2 py-1.5 break-words">
                                    ΚΑΤΗΓΟΡΙΑ {row.categoryNumber}: {row.name}
                                  </td>
                                </tr>
                              );
                            }
                            if (row.kind === "item") {
                              return (
                                <tr key={`tk-p${page.pageNumber}-it-${row.globalAt}-${rIdx}`}>
                                  <td className="px-1.5 py-1.5 text-center tabular-nums">
                                    {row.categoryAa}
                                  </td>
                                  <td className="px-1.5 py-1.5 text-center font-semibold whitespace-nowrap">
                                    Α.Τ. {row.globalAt}
                                  </td>
                                  <td className="px-2 py-1.5 font-semibold break-words">
                                    {row.code}
                                  </td>
                                  <td className="px-2 py-1.5 break-words">{row.description}</td>
                                  <td className="px-1.5 py-1.5 text-center">{row.unit}</td>
                                  <td className="px-2 py-1.5 text-right tabular-nums">
                                    {formatNumber(row.contractQty)}
                                  </td>
                                  <td className="px-2 py-1.5 text-right tabular-nums">
                                    {formatNumber(row.unitPrice)}
                                  </td>
                                  <td className="px-2 py-1.5 text-right font-semibold tabular-nums">
                                    {formatNumber(row.partialAmount)}
                                  </td>
                                  <td className="px-2 py-1.5 text-right tabular-nums" />
                                </tr>
                              );
                            }
                            return (
                              <tr
                                key={`tk-p${page.pageNumber}-sub-${rIdx}`}
                                className="bg-slate-50 font-bold text-slate-900"
                              >
                                <td colSpan={7} className="px-2 py-1.5 text-right break-words">
                                  {row.label}
                                </td>
                                <td className="px-2 py-1.5 text-right tabular-nums" />
                                <td className="px-2 py-1.5 text-right tabular-nums">
                                  {formatNumber(row.subtotalAmount)}
                                </td>
                              </tr>
                            );
                          })}

                          {page.carriedForward && (
                            <tr className="bg-slate-100 font-bold text-slate-900">
                              <td colSpan={7} className="px-2 py-1.5 text-right">
                                ΣΕ ΜΕΤΑΦΟΡΑ
                              </td>
                              <td className="px-2 py-1.5 text-right tabular-nums">
                                {page.carriedForward.partial > 0
                                  ? formatNumber(page.carriedForward.partial)
                                  : ""}
                              </td>
                              <td className="px-2 py-1.5 text-right tabular-nums">
                                {page.carriedForward.total > 0
                                  ? formatNumber(page.carriedForward.total)
                                  : ""}
                              </td>
                            </tr>
                          )}

                          {isLastPage && page.rows.length > 0 && (
                            <tr className="bg-slate-200/80 font-bold text-slate-900">
                              <td colSpan={8} className="px-2 py-1.5 text-right">
                                ΣΥΝΟΛΟ ΔΑΠΑΝΗΣ ΕΡΓΑΣΙΩΝ ΜΕΛΕΤΗΣ
                              </td>
                              <td className="px-2 py-1.5 text-right tabular-nums">
                                {formatNumber(financials.boqBaseContract)}
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Library Article Picker Modal */}
      {pickerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 bg-slate-50 px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Επιλογή Άρθρων από Βιβλιοθήκες Τιμών
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  Επιλέξτε ένα ή περισσότερα άρθρα από αυτά που έχετε καταχωρήσει/εισάγει για να προστεθούν στο έργο.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/60 hover:text-slate-800"
                title="Κλείσιμο"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Target Category & Search Filters */}
            <div className="border-b border-slate-200 bg-white px-5 py-3.5 space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-1">
                  <label className="block text-[11px] font-semibold text-slate-600">
                    Τοποθέτηση στην Κατηγορία Έργου
                  </label>
                  <select
                    value={pickerTargetCategory}
                    onChange={(e) => setPickerTargetCategory(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:border-blue-800 focus:outline-none"
                  >
                    <option value="__LIB_CAT__">Κατηγορία από Βιβλιοθήκη (αυτόματα)</option>
                    <option value="__NONE__">Χωρίς κατηγορία</option>
                    {orderedCategories.map((cat, idx) => (
                      <option key={cat} value={cat}>
                        Α/Α {idx + 1}. {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-1">
                  <label className="block text-[11px] font-semibold text-slate-600">
                    Φίλτρο Κατηγορίας Βιβλιοθήκης
                  </label>
                  <select
                    value={pickerLibFilter}
                    onChange={(e) => setPickerLibFilter(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-blue-800 focus:outline-none"
                  >
                    <option value="ALL">Όλες οι κατηγορίες ({libraryArticles.length})</option>
                    {libraryFilterOptions.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-1">
                  <label className="block text-[11px] font-semibold text-slate-600">
                    Αναζήτηση Κωδικού / Περιγραφής
                  </label>
                  <div className="relative mt-1">
                    <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={pickerSearch}
                      onChange={(e) => setPickerSearch(e.target.value)}
                      placeholder="π.χ. 3.01, φωτιστικό, ΟΙΚ..."
                      className="w-full rounded-lg border border-slate-200 bg-white pl-8 pr-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {libraryArticles.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-500">
                    Εμφανίζονται {filteredLibraryArticles.length} από {libraryArticles.length} άρθρα · Επιλεγμένα:{" "}
                    <strong className="text-blue-900">{selectedLibraryCount}</strong>
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSelectAllFiltered}
                      disabled={filteredLibraryArticles.length === 0}
                      className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                    >
                      Επιλογή Εμφανιζόμενων
                    </button>
                    <button
                      type="button"
                      onClick={handleClearPickerSelection}
                      disabled={selectedLibraryCount === 0}
                      className="rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                    >
                      Καθαρισμός
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Modal Body List */}
            <div className="flex-1 overflow-y-auto p-5">
              {libraryArticles.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-6 py-10 text-center space-y-3">
                  <p className="text-sm font-semibold text-slate-900">
                    Δεν έχετε καταχωρημένα άρθρα στις Βιβλιοθήκες Τιμών
                  </p>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    Εισάγετε πρώτα το αρχείο Excel/CSV της βιβλιοθήκης σας ή προσθέστε άρθρα στην ενότητα «Βιβλιοθήκες Τιμών», ώστε να μπορείτε να τα επιλέγετε στις προμετρήσεις.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setPickerOpen(false);
                      onNavigateToLibraries();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-800 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-900"
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    <span>Μετάβαση στις Βιβλιοθήκες</span>
                  </button>
                </div>
              ) : filteredLibraryArticles.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  Δεν βρέθηκαν άρθρα που να ταιριάζουν με τα κριτήρια αναζήτησης.
                </div>
              ) : (
                <div className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                  {filteredLibraryArticles.map((art) => {
                    const checked = !!pickerSelectedIds[art.id];
                    const tierPrice = getPriceForTier(art, financials.effectiveTier);
                    const alreadyInProject = existingProjectCodes.has(art.code.trim().toLowerCase());
                    return (
                      <button
                        key={art.id}
                        type="button"
                        onClick={() => togglePickerSelection(art.id)}
                        className={`flex w-full items-start gap-3 px-4 py-3 text-left transition-colors ${
                          checked ? "bg-blue-50/70" : "bg-white hover:bg-slate-50"
                        }`}
                      >
                        <span className="mt-0.5 shrink-0 text-blue-800">
                          {checked ? (
                            <CheckSquare className="h-4 w-4" />
                          ) : (
                            <Square className="h-4 w-4 text-slate-400" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="font-mono text-xs font-bold text-slate-900">
                              {art.code}
                            </span>
                            <span className="text-[11px] font-medium text-slate-500">
                              [{art.unit}]
                            </span>
                            {art.category && (
                              <span className="text-[11px] text-slate-500">
                                · {art.category}
                              </span>
                            )}
                            {alreadyInProject && (
                              <span className="text-[11px] font-semibold text-amber-700">
                                (Ήδη στο έργο)
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-slate-800 leading-relaxed">
                            {art.description}
                          </p>
                        </div>
                        <div className="shrink-0 text-right font-mono text-xs font-bold text-blue-900 tabular-nums whitespace-nowrap">
                          {formatEuro(tierPrice)}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
              <button
                type="button"
                onClick={() => {
                  setPickerOpen(false);
                  onNavigateToLibraries();
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-800 hover:text-blue-900"
              >
                <BookOpen className="h-3.5 w-3.5" />
                <span>Άνοιγμα Βιβλιοθηκών Τιμών</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPickerOpen(false)}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Ακύρωση
                </button>
                <button
                  type="button"
                  onClick={handleConfirmLibrarySelection}
                  disabled={selectedLibraryCount === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-800 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-900 disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Προσθήκη Επιλεγμένων ({selectedLibraryCount})</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Direct Project Article Technical Specs / Tariff / Price Analysis Editor Modal */}
      {editingSpecsItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 bg-slate-50 px-6 py-4">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-slate-900">
                  Τεχνικές Προδιαγραφές, Τιμολόγιο & Ανάλυση Τιμής —{" "}
                  <span className="font-mono text-blue-900">[{editingSpecsItem.code}]</span>
                </h2>
                <p className="mt-0.5 truncate text-xs text-slate-600">
                  {editingSpecsItem.description}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingSpecsItem(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/60 hover:text-slate-800"
                title="Κλείσιμο"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Modal Tabs */}
            <div className="flex flex-wrap gap-1 border-b border-slate-200 bg-slate-50/70 px-6 pt-2.5">
              {[
                { id: "technical" as const, label: "1. Τεχνική Προδιαγραφή (ΕΤΕΠ)" },
                { id: "tariff" as const, label: "2. Αναλυτικό Τιμολόγιο" },
                {
                  id: "analysis" as const,
                  label: `3. Ανάλυση Τιμής (${editingSpecsItem.priceAnalysis?.length || 0})`,
                },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSpecsTab(t.id)}
                  className={`rounded-t-lg px-4 py-2 text-xs font-semibold transition-colors ${
                    specsTab === t.id
                      ? "border border-b-white border-slate-200 bg-white text-blue-900"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {specsTab === "technical" && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-slate-700">
                      Τεχνική Περιγραφή & Προδιαγραφές Εργασίας (Εμφανίζεται στο Τεύχος Τεχνικής Περιγραφής)
                    </label>
                    <input
                      ref={specsFileInputRef}
                      type="file"
                      accept=".txt,.md"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const text = await file.text();
                        setEditingSpecsItem((prev) =>
                          prev ? { ...prev, technicalDescription: text } : null
                        );
                        e.target.value = "";
                      }}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => specsFileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <FileUp className="h-3.5 w-3.5" />
                      <span>Φόρτωση από αρχείο (.txt)</span>
                    </button>
                  </div>
                  <textarea
                    rows={10}
                    value={editingSpecsItem.technicalDescription || ""}
                    onChange={(e) =>
                      setEditingSpecsItem({
                        ...editingSpecsItem,
                        technicalDescription: e.target.value,
                      })
                    }
                    placeholder="Επικολλήστε ή γράψτε την αναλυτική τεχνική περιγραφή, τα πρότυπα ΕΛΟΤ/ΕΝ, τις απαιτήσεις υλικών και τον τρόπο εκτέλεσης..."
                    className="w-full rounded-lg border border-slate-200 p-3.5 text-sm leading-relaxed focus:border-blue-800 focus:outline-none"
                  />
                </div>
              )}

              {specsTab === "tariff" && (
                <div className="space-y-3">
                  <label className="block text-xs font-semibold text-slate-700">
                    Κείμενο Αναλυτικού Τιμολογίου Μελέτης (Τι περιλαμβάνεται στην τιμή μονάδας)
                  </label>
                  <textarea
                    rows={10}
                    value={editingSpecsItem.detailedTariffText || ""}
                    onChange={(e) =>
                      setEditingSpecsItem({
                        ...editingSpecsItem,
                        detailedTariffText: e.target.value,
                      })
                    }
                    placeholder="π.χ. Προμήθεια, μεταφορά, τοποθέτηση, μικροϋλικά, εξοπλισμός και εργασία έως την πλήρη έντεχνη λειτουργία..."
                    className="w-full rounded-lg border border-slate-200 p-3.5 text-sm leading-relaxed focus:border-blue-800 focus:outline-none"
                  />
                </div>
              )}

              {specsTab === "analysis" && (
                <div className="space-y-4">
                  {(() => {
                    const comps = editingSpecsItem.priceAnalysis || [];
                    const analysisTotal = comps.reduce(
                      (acc, c) => acc + c.quantity * c.unitCost,
                      0
                    );
                    return (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <div className="text-sm font-bold text-slate-900">
                              Ανάλυση Τιμής Μονάδας (Εργατικά, Υλικά, Μηχανήματα)
                            </div>
                            <div className="text-xs text-slate-500">
                              Αναλυόμενο σύνολο:{" "}
                              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                                {formatEuro(analysisTotal)}
                              </span>{" "}
                              / {editingSpecsItem.unit} (Τρέχουσα Τιμή Άρθρου:{" "}
                              <span className="font-mono font-semibold text-blue-900 tabular-nums">
                                {formatEuro(editingSpecsItem.unitPrice)}
                              </span>
                              )
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                const base = Number(analysisTotal.toFixed(2));
                                setEditingSpecsItem({
                                  ...editingSpecsItem,
                                  unitPrice: base,
                                  priceUnder1_5M: base,
                                });
                              }}
                              className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                            >
                              Εφαρμογή Συνόλου ως Τιμή Άρθρου
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const nextRow: PriceAnalysisComponent = {
                                  id: `pa-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                                  category: "Υλικά",
                                  description: "Νέος συντελεστής κόστους",
                                  unit: "τεμ.",
                                  quantity: 1,
                                  unitCost: 0,
                                };
                                setEditingSpecsItem({
                                  ...editingSpecsItem,
                                  priceAnalysis: [...comps, nextRow],
                                });
                              }}
                              className="inline-flex items-center gap-1 rounded-md bg-blue-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-900"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              <span>Συντελεστής</span>
                            </button>
                          </div>
                        </div>

                        <div className="overflow-x-auto rounded-lg border border-slate-200">
                          <table className="w-full border-collapse text-left text-xs">
                            <thead>
                              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                                <th className="px-3 py-2.5 w-28">Κατηγορία</th>
                                <th className="px-3 py-2.5">Περιγραφή Συντελεστή</th>
                                <th className="px-2 py-2.5 w-20 text-center">Μ.Μ.</th>
                                <th className="px-2 py-2.5 w-24 text-right">Ποσότητα</th>
                                <th className="px-2 py-2.5 w-28 text-right">Κόστος Μον. (€)</th>
                                <th className="px-3 py-2.5 w-28 text-right">Μερικό (€)</th>
                                <th className="px-2 py-2.5 w-10"></th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {comps.length === 0 ? (
                                <tr>
                                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                                    Δεν υπάρχουν συντελεστές ανάλυσης. Πατήστε «+ Συντελεστής» επάνω για προσθήκη.
                                  </td>
                                </tr>
                              ) : (
                                comps.map((comp) => (
                                  <tr key={comp.id}>
                                    <td className="px-2 py-2">
                                      <select
                                        value={comp.category}
                                        onChange={(e) =>
                                          setEditingSpecsItem({
                                            ...editingSpecsItem,
                                            priceAnalysis: comps.map((c) =>
                                              c.id === comp.id
                                                ? {
                                                    ...c,
                                                    category: e.target.value as PriceAnalysisComponent["category"],
                                                  }
                                                : c
                                            ),
                                          })
                                        }
                                        className="w-full rounded border border-slate-200 bg-white px-1.5 py-1 text-xs"
                                      >
                                        <option value="Εργασία">Εργασία</option>
                                        <option value="Υλικά">Υλικά</option>
                                        <option value="Μηχανήματα">Μηχανήματα</option>
                                        <option value="Μεταφορές">Μεταφορές</option>
                                        <option value="Λοιπά">Λοιπά</option>
                                      </select>
                                    </td>
                                    <td className="px-2 py-2">
                                      <input
                                        type="text"
                                        value={comp.description}
                                        onChange={(e) =>
                                          setEditingSpecsItem({
                                            ...editingSpecsItem,
                                            priceAnalysis: comps.map((c) =>
                                              c.id === comp.id
                                                ? { ...c, description: e.target.value }
                                                : c
                                            ),
                                          })
                                        }
                                        className="w-full rounded border border-slate-200 px-2 py-1 text-xs"
                                      />
                                    </td>
                                    <td className="px-2 py-2">
                                      <input
                                        type="text"
                                        value={comp.unit}
                                        onChange={(e) =>
                                          setEditingSpecsItem({
                                            ...editingSpecsItem,
                                            priceAnalysis: comps.map((c) =>
                                              c.id === comp.id ? { ...c, unit: e.target.value } : c
                                            ),
                                          })
                                        }
                                        className="w-full rounded border border-slate-200 px-1.5 py-1 text-center text-xs"
                                      />
                                    </td>
                                    <td className="px-2 py-2">
                                      <input
                                        type="number"
                                        step="0.001"
                                        min="0"
                                        value={comp.quantity}
                                        onChange={(e) =>
                                          setEditingSpecsItem({
                                            ...editingSpecsItem,
                                            priceAnalysis: comps.map((c) =>
                                              c.id === comp.id
                                                ? { ...c, quantity: Math.max(0, Number(e.target.value) || 0) }
                                                : c
                                            ),
                                          })
                                        }
                                        className="w-full rounded border border-slate-200 px-2 py-1 text-right font-mono text-xs tabular-nums"
                                      />
                                    </td>
                                    <td className="px-2 py-2">
                                      <input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        value={comp.unitCost}
                                        onChange={(e) =>
                                          setEditingSpecsItem({
                                            ...editingSpecsItem,
                                            priceAnalysis: comps.map((c) =>
                                              c.id === comp.id
                                                ? { ...c, unitCost: Math.max(0, Number(e.target.value) || 0) }
                                                : c
                                            ),
                                          })
                                        }
                                        className="w-full rounded border border-slate-200 px-2 py-1 text-right font-mono text-xs tabular-nums"
                                      />
                                    </td>
                                    <td className="px-3 py-2 text-right font-mono font-semibold text-slate-900 tabular-nums">
                                      {formatEuro(comp.quantity * comp.unitCost)}
                                    </td>
                                    <td className="px-2 py-2 text-center">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setEditingSpecsItem({
                                            ...editingSpecsItem,
                                            priceAnalysis: comps.filter((c) => c.id !== comp.id),
                                          })
                                        }
                                        className="p-1 text-slate-400 hover:text-red-600"
                                        title="Διαγραφή συντελεστή"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </td>
                                  </tr>
                                ))
                              )}
                            </tbody>
                          </table>
                        </div>
                      </>
                    );
                  })()}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
              <button
                type="button"
                onClick={() => setEditingSpecsItem(null)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Ακύρωση
              </button>
              <button
                type="button"
                onClick={() => {
                  onUpdateProject({
                    ...project,
                    boqItems: project.boqItems.map((b) =>
                      b.id === editingSpecsItem.id ? editingSpecsItem : b
                    ),
                  });
                  setEditingSpecsItem(null);
                }}
                className="rounded-lg bg-blue-800 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-900"
              >
                Αποθήκευση στο Άρθρο
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating Bulk Move Bar when 1+ measurement rows are selected */}
      {selectedActiveRowIds.length > 0 && (
        <div className="fixed bottom-5 left-1/2 z-[90] flex -translate-x-1/2 flex-wrap items-center gap-3 rounded-2xl border border-amber-400 bg-slate-900/95 px-5 py-3 text-xs text-white shadow-2xl no-print">
          <span className="rounded-lg bg-amber-400/20 px-2.5 py-1 font-mono font-bold text-amber-300">
            {selectedActiveRowIds.length} επιλεγμένες γραμμές
          </span>
          <button
            type="button"
            onClick={() =>
              setMovePickerTarget({
                title: `Μαζική Μεταφορά ${selectedActiveRowIds.length} Γραμμών σε Άλλο Άρθρο`,
                subtitle: "Όλες οι επιλεγμένες προμετρήσεις θα μετακινηθούν ταυτόχρονα και τα σύνολα όλων των άρθρων θα ενημερωθούν αυτόματα.",
                rowIds: selectedActiveRowIds,
              })
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-500"
          >
            <ArrowRightLeft className="h-3.5 w-3.5" />
            <span>Αλλαγή Άρθρου ({selectedActiveRowIds.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSelectedRowIds({})}
            className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-white/10 hover:text-white"
          >
            Καθαρισμός
          </button>
        </div>
      )}

      {/* Wide Full-Text Article Picker Modal for Bulk Moving Measurement Rows */}
      <ArticlePickerModal
        open={movePickerTarget !== null}
        onClose={() => setMovePickerTarget(null)}
        title={movePickerTarget?.title || "Επιλογή Άρθρου"}
        subtitle={movePickerTarget?.subtitle}
        project={project}
        libraryArticles={libraryArticles}
        selectedBoqItemId={movePickerTarget?.excludeBoqId}
        onSelect={(selection) => {
          if (movePickerTarget) {
            handleBulkMoveRowsToArticle(movePickerTarget.rowIds, selection);
          }
          setMovePickerTarget(null);
        }}
      />
    </div>
  );
};
