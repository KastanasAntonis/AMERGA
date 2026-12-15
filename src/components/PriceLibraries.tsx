import React, { useMemo, useRef, useState } from "react";
import {
  Upload,
  Download,
  Search,
  Plus,
  Trash2,
  CheckSquare,
  Square,
  ArrowRightCircle,
  SlidersHorizontal,
  X,
  FileUp,
  FileText,
} from "lucide-react";
import type {
  BoqItem,
  LibraryArticle,
  PriceAnalysisComponent,
  PublicWorkProject,
} from "../types/publicWorks";
import {
  UNIT_OPTIONS,
  exportLibraryTemplateXlsx,
  exportLibraryToXlsx,
  formatEuro,
  formatEuroInWords,
  formatNumber,
  getPriceForTier,
  getTierLabel,
  getUnitTakeoffConfig,
  parseLibrarySpreadsheet,
  parseTariffTextToArticles,
  resolveProjectTier,
} from "../utils/calculations";

interface PriceLibrariesProps {
  articles: LibraryArticle[];
  activeProject: PublicWorkProject;
  onUpdateArticles: (next: LibraryArticle[]) => void;
  onAddArticlesToProject: (items: BoqItem[]) => void;
  onNavigateToTakeoffs: () => void;
}

export const PriceLibraries: React.FC<PriceLibrariesProps> = ({
  articles,
  activeProject,
  onUpdateArticles,
  onAddArticlesToProject,
  onNavigateToTakeoffs,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const techFileInputRef = useRef<HTMLInputElement | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  // Article Detail / Editor Modal State
  const [editingArticle, setEditingArticle] = useState<LibraryArticle | null>(null);
  const [editorTab, setEditorTab] = useState<"basic" | "technical" | "tariff" | "analysis">("basic");

  // Paste Α.Τ. Text Importer Modal State
  const [showAtImportModal, setShowAtImportModal] = useState(false);
  const [rawAtText, setRawAtText] = useState("");
  const [atImportCategory, setAtImportCategory] = useState("Η/Μ & Φωτισμός");
  const [atAlsoAddToProject, setAtAlsoAddToProject] = useState(true);

  const activeTier = useMemo(() => resolveProjectTier(activeProject), [activeProject]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const a of articles) {
      if (a.category) set.add(a.category);
    }
    return ["ALL", ...Array.from(set)];
  }, [articles]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return articles.filter((a) => {
      const matchCat = categoryFilter === "ALL" || a.category === categoryFilter;
      const matchQuery =
        !q ||
        a.code.toLowerCase().includes(q) ||
        a.description.toLowerCase().includes(q) ||
        a.sourceLibrary.toLowerCase().includes(q) ||
        (a.subcategory?.toLowerCase().includes(q) ?? false) ||
        (a.groupCode?.toLowerCase().includes(q) ?? false) ||
        (a.subgroupCode?.toLowerCase().includes(q) ?? false) ||
        (a.revisionCode?.toLowerCase().includes(q) ?? false) ||
        (a.transportFlag?.toLowerCase().includes(q) ?? false);
      return matchCat && matchQuery;
    });
  }, [articles, categoryFilter, searchQuery]);

  const selectedCount = useMemo(
    () => Object.values(selectedIds).filter(Boolean).length,
    [selectedIds]
  );

  const handleFileUpload = async (file: File) => {
    setImportError(null);
    setStatusMessage(null);
    try {
      const label = file.name.replace(/\.(xlsx|xls|csv)$/i, "");
      const parsed = await parseLibrarySpreadsheet(file, label);
      if (parsed.length === 0) {
        throw new Error(
          "Δεν βρέθηκαν άρθρα στο αρχείο. Κατεβάστε το Πρότυπο Excel για να δείτε τη σωστή μορφή στηλών."
        );
      }
      onUpdateArticles([...parsed, ...articles]);
      setStatusMessage(
        `Εισήχθησαν επιτυχώς ${parsed.length} άρθρα από το αρχείο «${file.name}» στη βιβλιοθήκη σας.`
      );
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "Σφάλμα ανάγνωσης αρχείου Excel/CSV.");
    }
  };

  const openNewArticleEditor = () => {
    const nextCode = `ΑΡΘ-${String(articles.length + 1).padStart(3, "0")}`;
    setEditingArticle({
      id: `lib-custom-${Date.now()}`,
      code: nextCode,
      category: "Εταιρικό",
      description: "",
      unit: "m²",
      unitPrice: 0,
      priceUnder1_5M: 0,
      price1_5MTo5M: 0,
      priceOver5M: 0,
      priceOver10M: undefined,
      revisionCode: `ΑΝΑΘ-${nextCode}`,
      revisionPrice: 0,
      sourceLibrary: "Προσωπική Βιβλιοθήκη",
      technicalDescription: "",
      detailedTariffText: "",
      priceAnalysis: [],
    });
    setEditorTab("basic");
  };

  const saveEditingArticle = () => {
    if (!editingArticle || !editingArticle.description.trim()) return;
    const normalized: LibraryArticle = {
      ...editingArticle,
      unitPrice: editingArticle.priceUnder1_5M ?? editingArticle.unitPrice,
    };
    const exists = articles.some((a) => a.id === normalized.id);
    const next = exists
      ? articles.map((a) => (a.id === normalized.id ? normalized : a))
      : [normalized, ...articles];
    onUpdateArticles(next);
    setStatusMessage(
      `Το άρθρο ${normalized.code} αποθηκεύτηκε μαζί με τις 3 κλίμακες τιμών, την αναθεώρηση, την τεχνική περιγραφή και την ανάλυση τιμών.`
    );
    setEditingArticle(null);
  };

  const handleLoadTextFileToField = async (file: File, field: "technicalDescription" | "detailedTariffText") => {
    if (!editingArticle) return;
    const text = await file.text();
    setEditingArticle({ ...editingArticle, [field]: text.trim() });
  };

  const addAnalysisRow = () => {
    if (!editingArticle) return;
    const nextRow: PriceAnalysisComponent = {
      id: `pa-${Date.now()}`,
      category: "Υλικά",
      description: "Νέος συντελεστής κόστους",
      unit: "μονάδα",
      quantity: 1,
      unitCost: 10,
    };
    setEditingArticle({
      ...editingArticle,
      priceAnalysis: [...(editingArticle.priceAnalysis || []), nextRow],
    });
  };

  const updateAnalysisRow = (
    rowId: string,
    field: keyof PriceAnalysisComponent,
    value: string | number
  ) => {
    if (!editingArticle) return;
    setEditingArticle({
      ...editingArticle,
      priceAnalysis: (editingArticle.priceAnalysis || []).map((r) =>
        r.id === rowId ? { ...r, [field]: value } : r
      ),
    });
  };

  const deleteAnalysisRow = (rowId: string) => {
    if (!editingArticle) return;
    setEditingArticle({
      ...editingArticle,
      priceAnalysis: (editingArticle.priceAnalysis || []).filter((r) => r.id !== rowId),
    });
  };

  const analysisTotal = useMemo(() => {
    if (!editingArticle?.priceAnalysis) return 0;
    return editingArticle.priceAnalysis.reduce((acc, c) => acc + c.quantity * c.unitCost, 0);
  }, [editingArticle]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const pushToProject = (itemsToAdd: LibraryArticle[]) => {
    if (itemsToAdd.length === 0) return;
    const boqItems: BoqItem[] = itemsToAdd.map((art, idx) => {
      const tierPrice = getPriceForTier(art, activeTier);
      return {
        id: `boq-lib-${Date.now()}-${idx}`,
        code: art.code,
        description: art.description,
        unit: art.unit,
        contractQty: 0,
        prevCertifiedQty: 0,
        currentQty: 0,
        unitPrice: tierPrice,
        priceUnder1_5M: art.priceUnder1_5M ?? art.unitPrice,
        price1_5MTo5M: art.price1_5MTo5M ?? Number((art.unitPrice * 0.94).toFixed(2)),
        priceOver5M: art.priceOver5M ?? Number((art.unitPrice * 0.88).toFixed(2)),
        priceOver10M: art.priceOver10M,
        revisionCode: art.revisionCode || `ΑΝΑΘ-${art.code}`,
        revisionPrice: art.revisionPrice ?? art.unitPrice,
        transportFlag: art.transportFlag,
        workCategory: art.category || undefined,
        technicalDescription: art.technicalDescription,
        detailedTariffText: art.detailedTariffText,
        priceAnalysis: art.priceAnalysis ? art.priceAnalysis.map((p) => ({ ...p })) : undefined,
      };
    });
    onAddArticlesToProject(boqItems);
    setSelectedIds({});
    setStatusMessage(
      `Προστέθηκαν ${boqItems.length} άρθρα (με τιμή κλίμακας «${getTierLabel(activeTier)}», τιμές αναθεώρησης & τεχνικά στοιχεία) στο έργο «${activeProject.title}».`
    );
  };

  const handleDeleteArticle = (id: string) => {
    onUpdateArticles(articles.filter((a) => a.id !== id));
  };

  const handleImportAtText = () => {
    setImportError(null);
    setStatusMessage(null);
    const parsed = parseTariffTextToArticles(
      rawAtText,
      "Εισαγωγή Τιμολογίου (Α.Τ.)",
      atImportCategory
    );
    if (parsed.length === 0) {
      setImportError(
        "Δεν εντοπίστηκαν άρθρα Α.Τ. στο κείμενο. Βεβαιωθείτε ότι υπάρχει κωδικός/περιγραφή και τιμή σε ευρώ (€)."
      );
      return;
    }
    onUpdateArticles([...parsed, ...articles]);
    if (atAlsoAddToProject) {
      pushToProject(parsed);
      setStatusMessage(
        `Εισήχθησαν ${parsed.length} άρθρα Α.Τ. στη βιβλιοθήκη και προστέθηκαν αυτόματα στο έργο «${activeProject.title}».`
      );
    } else {
      setStatusMessage(
        `Εισήχθησαν επιτυχώς ${parsed.length} άρθρα Α.Τ. στη βιβλιοθήκη σας.`
      );
    }
    setRawAtText("");
    setShowAtImportModal(false);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Βιβλιοθήκες Άρθρων, Τεχνικών Περιγραφών & Αναλύσεων Τιμών
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Δημιουργήστε δικά σας άρθρα, φορτώστε τεχνικές περιγραφές, αναλύσεις τιμών και αναλυτικά τιμολόγια, εξάγετε τη βιβλιοθήκη σε Excel ή στείλτε άρθρα στο έργο «{activeProject.title}».
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={exportLibraryTemplateXlsx}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Πρότυπο Excel</span>
          </button>
          <button
            type="button"
            onClick={() => exportLibraryToXlsx(articles)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Εξαγωγή Βιβλιοθήκης (.xlsx)</span>
          </button>
          <button
            type="button"
            onClick={openNewArticleEditor}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Δημιουργία Άρθρου</span>
          </button>
          <button
            type="button"
            onClick={() => setShowAtImportModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:border-blue-800 hover:text-blue-900 whitespace-nowrap shrink-0"
          >
            <FileText className="h-3.5 w-3.5 text-blue-800" />
            <span>Επικόλληση Κειμένου Α.Τ.</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleFileUpload(file);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-800 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-900 whitespace-nowrap shrink-0"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Φόρτωση Excel / CSV</span>
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <span>{statusMessage}</span>
          <button
            type="button"
            onClick={onNavigateToTakeoffs}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap"
          >
            <span>Μετάβαση σε Προμετρήσεις & Προϋπολογισμό</span>
            <ArrowRightCircle className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {importError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {importError}
        </div>
      )}

      {/* Search & Filter */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
          {categories.map((cat) => {
            const active = categoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                {cat === "ALL" ? `Όλες (${articles.length})` : cat}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Αναζήτηση κωδικού ή εργασίας..."
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none"
            />
          </div>

          {articles.length > 0 &&
            (confirmClearAll ? (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onUpdateArticles([]);
                    setSelectedIds({});
                    setCategoryFilter("ALL");
                    setConfirmClearAll(false);
                    setStatusMessage("Όλα τα άρθρα της βιβλιοθήκης αφαιρέθηκαν.");
                  }}
                  className="rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-700 whitespace-nowrap shrink-0"
                >
                  Επιβεβαίωση Διαγραφής Όλων
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(false)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  Ακύρωση
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClearAll(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 hover:border-red-200 hover:text-red-700 whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Εκκαθάριση Όλων</span>
              </button>
            ))}

          {selectedCount > 0 && (
            <button
              type="button"
              onClick={() => pushToProject(articles.filter((a) => selectedIds[a.id]))}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Προσθήκη {selectedCount} στο Έργο</span>
            </button>
          )}
        </div>
      </div>

      {/* Articles Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {articles.length === 0 ? (
          <div className="px-6 py-14 text-center space-y-3">
            <div className="text-base font-bold text-slate-900">
              Η βιβλιοθήκη άρθρων είναι κενή
            </div>
            <p className="mx-auto max-w-xl text-xs leading-relaxed text-slate-600">
              Δεν υπάρχουν προφορτωμένα άρθρα. Ανεβάστε τη δική σας βιβλιοθήκη από{" "}
              <span className="font-semibold text-slate-900">Excel / CSV</span>, κατεβάστε το{" "}
              <span className="font-semibold text-slate-900">Πρότυπο Excel</span>, κάντε{" "}
              <span className="font-semibold text-slate-900">Επικόλληση Κειμένου Α.Τ.</span> ή
              πατήστε <span className="font-semibold text-slate-900">Δημιουργία Άρθρου</span>.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-800 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-900"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Φόρτωση Excel / CSV</span>
              </button>
              <button
                type="button"
                onClick={exportLibraryTemplateXlsx}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Λήψη Προτύπου Excel</span>
              </button>
              <button
                type="button"
                onClick={openNewArticleEditor}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Δημιουργία Άρθρου</span>
              </button>
            </div>
          </div>
        ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3.5 w-10"></th>
                <th className="px-3 py-3.5 w-24">Κωδικός</th>
                <th className="px-4 py-3.5">Περιγραφή Άρθρου & Περιεχόμενα</th>
                <th className="px-2 py-3.5 w-16 text-center">Μ.Μ.</th>
                <th className="px-3 py-3.5 w-24 text-right">&lt; 1,5 εκ. €</th>
                <th className="px-3 py-3.5 w-24 text-right">1,5–5 εκ. €</th>
                <th className="px-3 py-3.5 w-24 text-right">&gt; 5 εκ. €</th>
                <th className="px-3 py-3.5 w-24 text-right">&gt; 10 εκ. €</th>
                <th className="px-3 py-3.5 w-28 text-right">Αναθεώρηση</th>
                <th className="px-4 py-3.5 w-52 text-right">Ενέργειες</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-6 py-12 text-center text-sm text-slate-500">
                    Δεν βρέθηκαν άρθρα με τα επιλεγμένα κριτήρια.
                  </td>
                </tr>
              ) : (
                filtered.map((art) => {
                  const checked = !!selectedIds[art.id];
                  const hasTech = Boolean(art.technicalDescription?.trim());
                  const hasTariff = Boolean(art.detailedTariffText?.trim());
                  const paCount = art.priceAnalysis?.length || 0;
                  const p1 = art.priceUnder1_5M ?? art.unitPrice;
                  const p2 = art.price1_5MTo5M ?? art.unitPrice;
                  const p3 = art.priceOver5M ?? art.unitPrice;
                  const p4 = art.priceOver10M;
                  const revP = art.revisionPrice ?? art.unitPrice;

                  return (
                    <tr
                      key={art.id}
                      className={`transition-colors ${checked ? "bg-blue-50/50" : "hover:bg-slate-50"}`}
                    >
                      <td className="px-4 py-3 align-top">
                        <button
                          type="button"
                          onClick={() => toggleSelect(art.id)}
                          className="text-slate-500 hover:text-blue-800"
                          aria-label="Επιλογή άρθρου"
                        >
                          {checked ? (
                            <CheckSquare className="h-4 w-4 text-blue-800" />
                          ) : (
                            <Square className="h-4 w-4" />
                          )}
                        </button>
                      </td>
                      <td className="px-3 py-3 align-top font-mono text-xs font-semibold text-slate-800 whitespace-nowrap">
                        {art.code}
                      </td>
                      <td className="px-4 py-3 align-top">
                        <div className="font-medium text-slate-900">{art.description}</div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                          <span className="font-medium text-slate-700">{art.category}</span>
                          {art.subcategory && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{art.subcategory}</span>
                            </>
                          )}
                          {art.groupCode && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono">
                                Ομ. {art.groupCode}
                                {art.subgroupCode && art.subgroupCode !== art.groupCode
                                  ? ` / ${art.subgroupCode}`
                                  : ""}
                              </span>
                            </>
                          )}
                          {art.transportFlag && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono font-semibold text-amber-700">
                                {art.transportFlag}
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{art.sourceLibrary}</span>
                          <span aria-hidden="true">·</span>
                          <span className={hasTech ? "text-emerald-700 font-medium" : "text-slate-400"}>
                            {hasTech ? "Τεχν. Περιγραφή" : "Χωρίς Τεχν."}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className={hasTariff ? "text-emerald-700 font-medium" : "text-slate-400"}>
                            {hasTariff ? "Τιμολόγιο" : "Χωρίς Τιμολόγιο"}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className={paCount > 0 ? "text-emerald-700 font-medium" : "text-slate-400"}>
                            {paCount > 0 ? `Ανάλυση (${paCount})` : "Χωρίς Ανάλυση"}
                          </span>
                        </div>
                      </td>
                      <td className="px-2 py-3 align-top text-center text-xs text-slate-700 whitespace-nowrap">
                        {art.unit}
                      </td>
                      <td
                        className={`px-3 py-3 align-top text-right font-mono text-xs tabular-nums whitespace-nowrap ${
                          activeTier === "under_1_5m" ? "font-bold text-blue-900" : "text-slate-700"
                        }`}
                      >
                        {formatEuro(p1)}
                      </td>
                      <td
                        className={`px-3 py-3 align-top text-right font-mono text-xs tabular-nums whitespace-nowrap ${
                          activeTier === "1_5m_to_5m" ? "font-bold text-blue-900" : "text-slate-700"
                        }`}
                      >
                        {formatEuro(p2)}
                      </td>
                      <td
                        className={`px-3 py-3 align-top text-right font-mono text-xs tabular-nums whitespace-nowrap ${
                          activeTier === "over_5m" ? "font-bold text-blue-900" : "text-slate-700"
                        }`}
                      >
                        {formatEuro(p3)}
                      </td>
                      <td
                        className={`px-3 py-3 align-top text-right font-mono text-xs tabular-nums whitespace-nowrap ${
                          activeTier === "over_10m" ? "font-bold text-blue-900" : "text-slate-700"
                        }`}
                      >
                        {p4 !== undefined ? formatEuro(p4) : "—"}
                      </td>
                      <td className="px-3 py-3 align-top text-right font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                        <div>{formatEuro(revP)}</div>
                        <div className="text-[10px] text-slate-400">
                          {art.revisionCode || `ΑΝΑΘ-${art.code}`}
                        </div>
                      </td>
                      <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingArticle({
                                ...art,
                                priceUnder1_5M: p1,
                                price1_5MTo5M: p2,
                                priceOver5M: p3,
                                priceOver10M: p4,
                                revisionCode: art.revisionCode || `ΑΝΑΘ-${art.code}`,
                                revisionPrice: revP,
                                priceAnalysis: art.priceAnalysis
                                  ? art.priceAnalysis.map((p) => ({ ...p }))
                                  : [],
                              });
                              setEditorTab("basic");
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-blue-800 hover:text-blue-800"
                            title="Επεξεργασία Τεχνικής Προδιαγραφής, Αναλυτικού Τιμολογίου & Ανάλυσης Τιμών"
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5" />
                            <span>Προδιαγραφές & Ανάλυση</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => pushToProject([art])}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:border-blue-800 hover:text-blue-800"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>Στο Έργο</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteArticle(art.id)}
                            title="Διαγραφή από βιβλιοθήκη"
                            className="rounded-md p-1.5 text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        )}
      </div>

      {/* Article Complete Editor Modal (Basic + Technical Spec + Detailed Tariff + Price Analysis) */}
      {editingArticle && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4">
          <div className="flex max-h-[92vh] w-full max-w-4xl flex-col rounded-xl border border-slate-200 bg-white">
            {/* Modal Header */}
            <div className="flex items-start justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Καρτέλα Άρθρου: <span className="font-mono">{editingArticle.code}</span>
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Περιλαμβάνει βασικά στοιχεία, Τεχνική Περιγραφή, Αναλυτικό Τιμολόγιο και Ανάλυση Τιμών.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingArticle(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Sub-tabs inside Article Card */}
            <div className="flex flex-wrap gap-1 border-b border-slate-200 bg-slate-50 px-6 py-2">
              {[
                { id: "basic", label: "1. Βασικά Στοιχεία" },
                { id: "technical", label: "2. Τεχνική Περιγραφή" },
                { id: "tariff", label: "3. Αναλυτικό Τιμολόγιο" },
                { id: "analysis", label: `4. Ανάλυση Τιμών (${editingArticle.priceAnalysis?.length || 0})` },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setEditorTab(t.id as typeof editorTab)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    editorTab === t.id
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:bg-white hover:text-slate-900"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* Tab Content */}
            <div className="flex-1 overflow-y-auto p-6">
              {editorTab === "basic" && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Κωδικός Άρθρου</label>
                      <input
                        type="text"
                        value={editingArticle.code}
                        onChange={(e) =>
                          setEditingArticle({ ...editingArticle, code: e.target.value })
                        }
                        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm focus:border-blue-800 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Κατηγορία</label>
                      <input
                        type="text"
                        value={editingArticle.category}
                        onChange={(e) =>
                          setEditingArticle({ ...editingArticle, category: e.target.value })
                        }
                        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-800 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Πηγή / Βιβλιοθήκη</label>
                      <input
                        type="text"
                        value={editingArticle.sourceLibrary}
                        onChange={(e) =>
                          setEditingArticle({ ...editingArticle, sourceLibrary: e.target.value })
                        }
                        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-800 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700">Υποκατηγορία Έργων</label>
                      <input
                        type="text"
                        value={editingArticle.subcategory || ""}
                        onChange={(e) =>
                          setEditingArticle({ ...editingArticle, subcategory: e.target.value })
                        }
                        placeholder="π.χ. 3. ΕΚΣΚΑΦΕΣ"
                        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-800 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Κωδ. / Υποκωδ. Ομάδας</label>
                      <div className="mt-1 grid grid-cols-2 gap-1.5">
                        <input
                          type="text"
                          value={editingArticle.groupCode || ""}
                          onChange={(e) =>
                            setEditingArticle({ ...editingArticle, groupCode: e.target.value })
                          }
                          placeholder="3.01"
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-2 font-mono text-sm focus:border-blue-800 focus:outline-none"
                        />
                        <input
                          type="text"
                          value={editingArticle.subgroupCode || ""}
                          onChange={(e) =>
                            setEditingArticle({ ...editingArticle, subgroupCode: e.target.value })
                          }
                          placeholder="3.01"
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-2 font-mono text-sm focus:border-blue-800 focus:outline-none"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Μεταφορές</label>
                      <input
                        type="text"
                        value={editingArticle.transportFlag || ""}
                        onChange={(e) =>
                          setEditingArticle({ ...editingArticle, transportFlag: e.target.value })
                        }
                        placeholder="π.χ. +ΜΕΤ"
                        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm focus:border-blue-800 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Σύντομη Περιγραφή Άρθρου *</label>
                    <input
                      type="text"
                      required
                      value={editingArticle.description}
                      onChange={(e) =>
                        setEditingArticle({ ...editingArticle, description: e.target.value })
                      }
                      placeholder="π.χ. Σκυρόδεμα C25/30 ανωδομής μετά ξυλοτύπων"
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-800 focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Μονάδα Μέτρησης (Μ.Μ.)</label>
                      <select
                        value={editingArticle.unit}
                        onChange={(e) =>
                          setEditingArticle({ ...editingArticle, unit: e.target.value })
                        }
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
                      >
                        {!UNIT_OPTIONS.some((opt) => opt.value === editingArticle.unit) &&
                          editingArticle.unit.trim() !== "" && (
                            <option value={editingArticle.unit}>
                              {editingArticle.unit} (Υπάρχουσα)
                            </option>
                          )}
                        {UNIT_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <div className="mt-1 text-[11px] text-slate-500">
                        Τρόπος προμέτρησης: {getUnitTakeoffConfig(editingArticle.unit).modeLabel}
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Κωδικός Αναθεώρησης</label>
                      <input
                        type="text"
                        value={editingArticle.revisionCode || ""}
                        onChange={(e) =>
                          setEditingArticle({ ...editingArticle, revisionCode: e.target.value })
                        }
                        placeholder="π.χ. ΑΝΑΘ-ΟΔΟ-101"
                        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm focus:border-blue-800 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">Τιμή Αναθεώρησης (€)</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={editingArticle.revisionPrice ?? editingArticle.unitPrice}
                        onChange={(e) =>
                          setEditingArticle({
                            ...editingArticle,
                            revisionPrice: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm font-semibold tabular-nums focus:border-blue-800 focus:outline-none"
                      />
                      <div className="mt-1 text-[11px] text-slate-500">
                        Ολογράφως: {formatEuroInWords(editingArticle.revisionPrice ?? editingArticle.unitPrice)}
                      </div>
                    </div>
                  </div>

                  <div className="border-t border-slate-200 pt-4">
                    <div className="mb-3 text-xs font-bold text-slate-800">
                      Τιμές Μονάδας ανά Κλίμακα Προϋπολογισμού Έργου
                    </div>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700">
                          1. Έργα &lt; 1,5 εκ. €
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={editingArticle.priceUnder1_5M ?? editingArticle.unitPrice}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value) || 0);
                            setEditingArticle({
                              ...editingArticle,
                              unitPrice: val,
                              priceUnder1_5M: val,
                            });
                          }}
                          className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm font-semibold tabular-nums focus:border-blue-800 focus:outline-none"
                        />
                        <div className="mt-1 text-[11px] text-slate-500">
                          {formatEuroInWords(editingArticle.priceUnder1_5M ?? editingArticle.unitPrice)}
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700">
                          2. Έργα 1,5 – 5 εκ. €
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={editingArticle.price1_5MTo5M ?? editingArticle.unitPrice}
                          onChange={(e) =>
                            setEditingArticle({
                              ...editingArticle,
                              price1_5MTo5M: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm font-semibold tabular-nums focus:border-blue-800 focus:outline-none"
                        />
                        <div className="mt-1 text-[11px] text-slate-500">
                          {formatEuroInWords(editingArticle.price1_5MTo5M ?? editingArticle.unitPrice)}
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700">
                          3. Έργα &gt; 5 εκ. €
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={editingArticle.priceOver5M ?? editingArticle.unitPrice}
                          onChange={(e) =>
                            setEditingArticle({
                              ...editingArticle,
                              priceOver5M: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm font-semibold tabular-nums focus:border-blue-800 focus:outline-none"
                        />
                        <div className="mt-1 text-[11px] text-slate-500">
                          {formatEuroInWords(editingArticle.priceOver5M ?? editingArticle.unitPrice)}
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700">
                          4. Έργα &gt; 10 εκ. € (Προαιρετικό)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={editingArticle.priceOver10M ?? ""}
                          placeholder="—"
                          onChange={(e) => {
                            const raw = e.target.value.trim();
                            setEditingArticle({
                              ...editingArticle,
                              priceOver10M: raw === "" ? undefined : Math.max(0, Number(raw) || 0),
                            });
                          }}
                          className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm font-semibold tabular-nums focus:border-blue-800 focus:outline-none"
                        />
                        <div className="mt-1 text-[11px] text-slate-500">
                          {editingArticle.priceOver10M !== undefined
                            ? formatEuroInWords(editingArticle.priceOver10M)
                            : "Χρήση τιμής >5 εκ. € αν κενό"}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {editorTab === "technical" && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-slate-700">
                      Τεχνική Περιγραφή / Προδιαγραφές ΕΤΕΠ για το Άρθρο
                    </label>
                    <input
                      ref={techFileInputRef}
                      type="file"
                      accept=".txt,.md,.csv"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleLoadTextFileToField(f, "technicalDescription");
                        e.target.value = "";
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => techFileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <FileUp className="h-3.5 w-3.5" />
                      <span>Φόρτωση από αρχείο (.txt)</span>
                    </button>
                  </div>
                  <textarea
                    rows={11}
                    value={editingArticle.technicalDescription || ""}
                    onChange={(e) =>
                      setEditingArticle({ ...editingArticle, technicalDescription: e.target.value })
                    }
                    placeholder="Επικολλήστε ή γράψτε την αναλυτική τεχνική περιγραφή, τα πρότυπα ΕΛΟΤ/ΕΝ, τις απαιτήσεις υλικών και τον τρόπο εκτέλεσης..."
                    className="w-full rounded-lg border border-slate-200 p-3.5 text-sm leading-relaxed focus:border-blue-800 focus:outline-none"
                  />
                </div>
              )}

              {editorTab === "tariff" && (
                <div className="space-y-3">
                  <label className="block text-xs font-semibold text-slate-700">
                    Κείμενο Αναλυτικού Τιμολογίου Μελέτης (Τι περιλαμβάνει η τιμή μονάδας)
                  </label>
                  <textarea
                    rows={11}
                    value={editingArticle.detailedTariffText || ""}
                    onChange={(e) =>
                      setEditingArticle({ ...editingArticle, detailedTariffText: e.target.value })
                    }
                    placeholder="π.χ. Προμήθεια, μεταφορά, τοποθέτηση..., συμπεριλαμβανομένων ικριωμάτων, μικροϋλικών και αποκομιδής αχρήστων. Τιμή ανά..."
                    className="w-full rounded-lg border border-slate-200 p-3.5 text-sm leading-relaxed focus:border-blue-800 focus:outline-none"
                  />
                </div>
              )}

              {editorTab === "analysis" && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-bold text-slate-900">
                        Ανάλυση Τιμής Μονάδας (Εργατικά, Υλικά, Μηχανήματα)
                      </div>
                      <div className="text-xs text-slate-500">
                        Αναλυόμενο σύνολο:{" "}
                        <span className="font-mono font-semibold text-slate-900">
                          {formatEuro(analysisTotal)}
                        </span>{" "}
                        / {editingArticle.unit}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const base = Number(analysisTotal.toFixed(2));
                          setEditingArticle({
                            ...editingArticle,
                            unitPrice: base,
                            priceUnder1_5M: base,
                            price1_5MTo5M: Number((base * 0.94).toFixed(2)),
                            priceOver5M: Number((base * 0.88).toFixed(2)),
                            priceOver10M:
                              editingArticle.priceOver10M !== undefined
                                ? Number((base * 0.84).toFixed(2))
                                : undefined,
                            revisionPrice:
                              editingArticle.revisionPrice && editingArticle.revisionPrice > 0
                                ? editingArticle.revisionPrice
                                : Number((base * 0.96).toFixed(2)),
                          });
                        }}
                        className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                      >
                        Εφαρμογή Συνόλου ως Τιμή Άρθρου
                      </button>
                      <button
                        type="button"
                        onClick={addAnalysisRow}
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
                        <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                          <th className="px-3 py-2.5 w-32">Κατηγορία</th>
                          <th className="px-3 py-2.5">Περιγραφή Συντελεστή</th>
                          <th className="px-2 py-2.5 w-20 text-center">Μ.Μ.</th>
                          <th className="px-2 py-2.5 w-24 text-right">Ποσότητα</th>
                          <th className="px-2 py-2.5 w-24 text-right">Κόστος (€)</th>
                          <th className="px-3 py-2.5 w-24 text-right">Δαπάνη</th>
                          <th className="px-2 py-2.5 w-8"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(editingArticle.priceAnalysis || []).length === 0 ? (
                          <tr>
                            <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                              Δεν υπάρχουν συντελεστές. Πατήστε «+ Συντελεστής» για να αναλύσετε το κόστος του άρθρου.
                            </td>
                          </tr>
                        ) : (
                          (editingArticle.priceAnalysis || []).map((row) => (
                            <tr key={row.id}>
                              <td className="px-2 py-2">
                                <select
                                  value={row.category}
                                  onChange={(e) =>
                                    updateAnalysisRow(
                                      row.id,
                                      "category",
                                      e.target.value as PriceAnalysisComponent["category"]
                                    )
                                  }
                                  className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs"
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
                                  value={row.description}
                                  onChange={(e) =>
                                    updateAnalysisRow(row.id, "description", e.target.value)
                                  }
                                  className="w-full rounded border border-slate-200 px-2 py-1 text-xs"
                                />
                              </td>
                              <td className="px-2 py-2">
                                <input
                                  type="text"
                                  value={row.unit}
                                  onChange={(e) =>
                                    updateAnalysisRow(row.id, "unit", e.target.value)
                                  }
                                  className="w-full rounded border border-slate-200 px-2 py-1 text-center text-xs"
                                />
                              </td>
                              <td className="px-2 py-2">
                                <input
                                  type="number"
                                  step="0.001"
                                  value={row.quantity}
                                  onChange={(e) =>
                                    updateAnalysisRow(
                                      row.id,
                                      "quantity",
                                      Math.max(0, Number(e.target.value) || 0)
                                    )
                                  }
                                  className="w-full rounded border border-slate-200 px-2 py-1 text-right font-mono text-xs tabular-nums"
                                />
                              </td>
                              <td className="px-2 py-2">
                                <input
                                  type="number"
                                  step="0.01"
                                  value={row.unitCost}
                                  onChange={(e) =>
                                    updateAnalysisRow(
                                      row.id,
                                      "unitCost",
                                      Math.max(0, Number(e.target.value) || 0)
                                    )
                                  }
                                  className="w-full rounded border border-slate-200 px-2 py-1 text-right font-mono text-xs tabular-nums"
                                />
                              </td>
                              <td className="px-3 py-2 text-right font-mono font-semibold text-slate-900 tabular-nums">
                                {formatNumber(row.quantity * row.unitCost)} €
                              </td>
                              <td className="px-2 py-2 text-center">
                                <button
                                  type="button"
                                  onClick={() => deleteAnalysisRow(row.id)}
                                  className="text-slate-400 hover:text-red-600"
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
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-end gap-3 border-t border-slate-200 px-6 py-4">
              <button
                type="button"
                onClick={() => setEditingArticle(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Ακύρωση
              </button>
              <button
                type="button"
                onClick={saveEditingArticle}
                disabled={!editingArticle.description.trim()}
                className="rounded-lg bg-blue-800 px-5 py-2 text-xs font-semibold text-white hover:bg-blue-900 disabled:opacity-50"
              >
                Αποθήκευση Άρθρου
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Paste Α.Τ. Tariff Text Importer Modal */}
      {showAtImportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4">
          <div className="flex max-h-[92vh] w-full max-w-3xl flex-col rounded-xl border border-slate-200 bg-white">
            <div className="flex items-start justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Εισαγωγή Άρθρων από Κείμενο Αναλυτικού Τιμολογίου (Α.Τ.)
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Επικολλήστε έτοιμο κείμενο Α.Τ. (με «Α.Τ.: 1», «Κωδικός Αναθεώρησης», «Τιμή ανά ...», «ΕΥΡΩ : ... €») για να δημιουργηθούν αυτόματα τα άρθρα.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAtImportModal(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Κατηγορία Άρθρων
                  </label>
                  <select
                    value={atImportCategory}
                    onChange={(e) => setAtImportCategory(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-blue-800 focus:outline-none"
                  >
                    <option value="Η/Μ & Φωτισμός">Η/Μ & Φωτισμός</option>
                    <option value="Οικοδομικά">Οικοδομικά</option>
                    <option value="Οδοποιία">Οδοποιία</option>
                    <option value="Υδραυλικά">Υδραυλικά</option>
                    <option value="Εταιρικό">Εταιρικό</option>
                  </select>
                </div>
                <div className="flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={atAlsoAddToProject}
                      onChange={(e) => setAtAlsoAddToProject(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-blue-800 focus:ring-blue-800"
                    />
                    <span>Προσθήκη αυτόματα και στο ενεργό έργο («{activeProject.title}»)</span>
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Κείμενο Αναλυτικού Τιμολογίου (ένα ή περισσότερα Α.Τ.)
                </label>
                <textarea
                  rows={13}
                  value={rawAtText}
                  onChange={(e) => setRawAtText(e.target.value)}
                  placeholder={`Α.Τ.: 1\nΑΤΗΕ 8975.2.1σχ. Φωτιστικό σώμα σκαφάκι αλουμινίου...\nΚωδικός Αναθεώρησης ΗΛΜ 59\nΑναλυτική περιγραφή εργασίας και υλικών...\nΤιμή ανά τεμάχιο (ΤΕΜ.)\nΕΥΡΩ : Ενενήντα Ευρώ   90,00 €`}
                  className="mt-1 w-full rounded-lg border border-slate-200 p-3.5 text-xs leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-slate-200 px-6 py-4">
              <button
                type="button"
                onClick={() => setShowAtImportModal(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Ακύρωση
              </button>
              <button
                type="button"
                onClick={handleImportAtText}
                disabled={!rawAtText.trim()}
                className="rounded-lg bg-blue-800 px-5 py-2 text-xs font-semibold text-white hover:bg-blue-900 disabled:opacity-50"
              >
                Ανάγνωση & Εισαγωγή Άρθρων
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
