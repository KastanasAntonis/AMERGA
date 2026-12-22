import React, { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Briefcase, Check, Search, X, Ban, Layers } from "lucide-react";
import type { BoqItem, LibraryArticle } from "../types/publicWorks";
import { formatEuro, getPriceForTier, resolveProjectTier } from "../utils/calculations";
import type { PublicWorkProject } from "../types/publicWorks";

export interface ArticlePickerSelection {
  type: "boq" | "library" | "inherit" | "none";
  boqItem?: BoqItem;
  libraryArticle?: LibraryArticle;
  articleCode?: string;
}

interface ArticlePickerModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  project: PublicWorkProject;
  libraryArticles: LibraryArticle[];
  selectedBoqItemId?: string;
  selectedArticleCode?: string;
  allowInheritLayer?: boolean;
  allowUnassigned?: boolean;
  unassignedLabel?: string;
  inheritLabel?: string;
  preferProjectOnly?: boolean;
  onSelect: (selection: ArticlePickerSelection) => void;
}

interface UnifiedOption {
  key: string;
  source: "project" | "library";
  code: string;
  description: string;
  unit: string;
  price: number;
  category: string;
  boqItem?: BoqItem;
  libraryArticle?: LibraryArticle;
}

export const ArticlePickerModal: React.FC<ArticlePickerModalProps> = ({
  open,
  onClose,
  title,
  subtitle,
  project,
  libraryArticles,
  selectedBoqItemId,
  selectedArticleCode,
  allowInheritLayer = false,
  allowUnassigned = false,
  unassignedLabel = "Χωρίς άρθρο (Εξαίρεση)",
  inheritLabel = "Όπως το Layer (Αυτόματα)",
  preferProjectOnly = false,
  onSelect,
}) => {
  const [search, setSearch] = useState("");
  const [sourceTab, setSourceTab] = useState<"all" | "project" | "library">(
    preferProjectOnly ? "project" : "all"
  );
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const projectTier = useMemo(() => resolveProjectTier(project), [project]);

  useEffect(() => {
    if (open) {
      setSearch("");
      setCategoryFilter("ALL");
      setSourceTab(preferProjectOnly ? "project" : "all");
      const timer = window.setTimeout(() => {
        searchInputRef.current?.focus();
      }, 40);
      return () => window.clearTimeout(timer);
    }
  }, [open, preferProjectOnly]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const allOptions = useMemo<UnifiedOption[]>(() => {
    const list: UnifiedOption[] = [];
    const seenCodes = new Set<string>();

    for (const item of project.boqItems) {
      const code = (item.code || "").trim();
      if (code) seenCodes.add(code.toUpperCase());
      list.push({
        key: `boq:${item.id}`,
        source: "project",
        code: item.code || item.id,
        description: item.description || "Χωρίς περιγραφή",
        unit: item.unit || "",
        price: item.unitPrice || 0,
        category: item.workCategory || "Άρθρα Έργου",
        boqItem: item,
      });
    }

    for (const art of libraryArticles) {
      const code = art.code.trim();
      // Keep library items even if same code is missing; avoid confusing duplicate rows of exact same code
      if (seenCodes.has(code.toUpperCase())) continue;
      list.push({
        key: `lib:${art.id}`,
        source: "library",
        code: art.code,
        description: art.description || "Χωρίς περιγραφή",
        unit: art.unit || "",
        price: getPriceForTier(art, projectTier),
        category: art.sourceLibrary || art.category || "Βιβλιοθήκη",
        libraryArticle: art,
      });
    }

    return list;
  }, [project.boqItems, libraryArticles, projectTier]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const opt of allOptions) {
      if (sourceTab === "project" && opt.source !== "project") continue;
      if (sourceTab === "library" && opt.source !== "library") continue;
      if (opt.category) set.add(opt.category);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "el"));
  }, [allOptions, sourceTab]);

  const filteredOptions = useMemo(() => {
    const tokens = search
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    return allOptions.filter((opt) => {
      if (sourceTab === "project" && opt.source !== "project") return false;
      if (sourceTab === "library" && opt.source !== "library") return false;
      if (categoryFilter !== "ALL" && opt.category !== categoryFilter) return false;
      if (tokens.length === 0) return true;
      const haystack = `${opt.code} ${opt.description} ${opt.category} ${opt.unit}`.toLowerCase();
      return tokens.every((t) => haystack.includes(t));
    });
  }, [allOptions, sourceTab, categoryFilter, search]);

  const projectCount = useMemo(
    () => allOptions.filter((o) => o.source === "project").length,
    [allOptions]
  );
  const libraryCount = useMemo(
    () => allOptions.filter((o) => o.source === "library").length,
    [allOptions]
  );

  if (!open) return null;

  const isSelectedOption = (opt: UnifiedOption) => {
    if (selectedBoqItemId && opt.boqItem && opt.boqItem.id === selectedBoqItemId) {
      return true;
    }
    if (
      selectedArticleCode &&
      selectedArticleCode !== "__NONE__" &&
      opt.code.trim().toUpperCase() === selectedArticleCode.trim().toUpperCase()
    ) {
      return true;
    }
    return false;
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/60 p-3 sm:p-5 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 bg-slate-50 px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-slate-900 leading-snug">{title}</h2>
            {subtitle && (
              <p className="mt-0.5 text-xs sm:text-sm text-slate-600 leading-snug">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 shrink-0"
            title="Κλείσιμο (Esc)"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Search + Source Tabs + Category Filter */}
        <div className="space-y-3 border-b border-slate-200 bg-white px-5 py-3.5">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Αναζήτηση με κωδικό Α.Τ. ή λέξεις από την περιγραφή (π.χ. εκσκαφή, σκυρόδεμα, κράσπεδο, σωλήνας)..."
                className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pl-9 pr-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700"
                  title="Καθαρισμός αναζήτησης"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setSourceTab("all");
                  setCategoryFilter("ALL");
                }}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  sourceTab === "all"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Όλα ({allOptions.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setSourceTab("project");
                  setCategoryFilter("ALL");
                }}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  sourceTab === "project"
                    ? "bg-white text-blue-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Briefcase className="h-3 w-3" />
                Στο Έργο ({projectCount})
              </button>
              <button
                type="button"
                onClick={() => {
                  setSourceTab("library");
                  setCategoryFilter("ALL");
                }}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  sourceTab === "library"
                    ? "bg-white text-emerald-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <BookOpen className="h-3 w-3" />
                Βιβλιοθήκη ({libraryCount})
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="max-w-xs rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-700 focus:outline-none"
              >
                <option value="ALL">Όλες οι κατηγορίες / τιμολόγια</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              {allowInheritLayer && (
                <button
                  type="button"
                  onClick={() => {
                    onSelect({ type: "inherit" });
                    onClose();
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    !selectedArticleCode && !selectedBoqItemId
                      ? "border-blue-700 bg-blue-50 text-blue-900"
                      : "border-slate-200 bg-white text-slate-700 hover:border-blue-400 hover:bg-blue-50/50"
                  }`}
                >
                  <Layers className="h-3.5 w-3.5" />
                  {inheritLabel}
                </button>
              )}

              {allowUnassigned && (
                <button
                  type="button"
                  onClick={() => {
                    onSelect({ type: "none", articleCode: "__NONE__" });
                    onClose();
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    selectedArticleCode === "__NONE__"
                      ? "border-red-600 bg-red-50 text-red-800"
                      : "border-slate-200 bg-white text-slate-700 hover:border-red-300 hover:bg-red-50/60"
                  }`}
                >
                  <Ban className="h-3.5 w-3.5" />
                  {unassignedLabel}
                </button>
              )}
            </div>

            <span className="text-xs font-medium text-slate-500">
              Εμφάνιση {filteredOptions.length} από {allOptions.length} άρθρα
            </span>
          </div>
        </div>

        {/* Full-text readable list */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 bg-slate-50/40 px-3 py-2 sm:px-5">
          {filteredOptions.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-14 text-center">
              <Search className="h-8 w-8 text-slate-300 mb-2" />
              <p className="text-sm font-semibold text-slate-700">Δεν βρέθηκαν άρθρα</p>
              <p className="mt-1 text-xs text-slate-500">
                Δοκιμάστε λιγότερες λέξεις ή αλλάξτε την καρτέλα «Όλα / Στο Έργο / Βιβλιοθήκη».
              </p>
            </div>
          ) : (
            <div className="space-y-2 py-1">
              {filteredOptions.map((opt) => {
                const selected = isSelectedOption(opt);
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      if (opt.source === "project" && opt.boqItem) {
                        onSelect({
                          type: "boq",
                          boqItem: opt.boqItem,
                          articleCode: opt.code,
                        });
                      } else if (opt.source === "library" && opt.libraryArticle) {
                        onSelect({
                          type: "library",
                          libraryArticle: opt.libraryArticle,
                          articleCode: opt.code,
                        });
                      }
                      onClose();
                    }}
                    className={`group w-full rounded-xl border p-3.5 text-left transition-all ${
                      selected
                        ? "border-blue-700 bg-blue-50/80 ring-1 ring-blue-700/30 shadow-sm"
                        : "border-slate-200 bg-white hover:border-blue-400 hover:bg-blue-50/30 hover:shadow-sm"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="rounded-md bg-slate-900 px-2 py-0.5 font-mono text-xs font-bold text-white">
                          {opt.code}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            opt.source === "project"
                              ? "bg-blue-100 text-blue-900"
                              : "bg-emerald-100 text-emerald-900"
                          }`}
                        >
                          {opt.source === "project" ? "Στο Έργο" : "Βιβλιοθήκη"}
                        </span>
                        <span className="text-[11px] font-medium text-slate-500">
                          {opt.category}
                        </span>
                        {selected && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-blue-700 px-1.5 py-0.5 text-[10px] font-bold text-white">
                            <Check className="h-3 w-3" />
                            Τρέχον
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0 text-right">
                        <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-800">
                          {opt.unit}
                        </span>
                        <span className="font-mono text-xs font-bold text-slate-900 tabular-nums">
                          {formatEuro(opt.price)}/{opt.unit}
                        </span>
                      </div>
                    </div>

                    {/* FULL, WRAPPED, READABLE DESCRIPTION */}
                    <p className="mt-2 whitespace-normal break-words text-sm leading-relaxed text-slate-800 group-hover:text-slate-950">
                      {opt.description}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-2.5 text-xs text-slate-500">
          <span>Κλικ σε οποιοδήποτε άρθρο για άμεση ανάθεση • Πλήρης εμφάνιση περιγραφής</span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            Άκυρο
          </button>
        </div>
      </div>
    </div>
  );
};
