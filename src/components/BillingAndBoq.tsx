import React, { useMemo, useState } from "react";
import { Download, Printer, Plus, Trash2, CheckCircle2, Sparkles, Loader2 } from "lucide-react";
import type { BoqItem, PublicWorkProject } from "../types/publicWorks";
import {
  UNIT_OPTIONS,
  calculateProjectFinancials,
  computeMeasurementLineQty,
  exportBoqToCsv,
  formatEuro,
  formatNumber,
  groupBoqItemsByCategory,
  sanitizeMeasurementRowForUnit,
} from "../utils/calculations";

interface BillingAndBoqProps {
  project: PublicWorkProject;
  onUpdateProject: (updated: PublicWorkProject) => void;
}

export const BillingAndBoq: React.FC<BillingAndBoqProps> = ({ project, onUpdateProject }) => {
  const [showAiImport, setShowAiImport] = useState(false);
  const [rawImportText, setRawImportText] = useState("");
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [finalizedNotice, setFinalizedNotice] = useState<string | null>(null);

  const financials = useMemo(() => calculateProjectFinancials(project), [project]);
  const categoryGroups = useMemo(() => groupBoqItemsByCategory(project), [project]);

  const updateItem = (itemId: string, field: keyof BoqItem, value: string | number) => {
    if (field === "unit" && typeof value === "string") {
      const measurements = project.measurements || [];
      const nextMeasurements = measurements.map((row) =>
        row.boqItemId === itemId ? sanitizeMeasurementRowForUnit(row, value) : row
      );
      const promRows = nextMeasurements.filter(
        (m) => m.boqItemId === itemId && m.phase === "prometrisi"
      );
      const epimRows = nextMeasurements.filter(
        (m) => m.boqItemId === itemId && m.phase === "epimetrisi"
      );
      const nextItems = project.boqItems.map((item) => {
        if (item.id !== itemId) return item;
        return {
          ...item,
          unit: value,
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
      onUpdateProject({ ...project, boqItems: nextItems, measurements: nextMeasurements });
      return;
    }

    const nextItems = project.boqItems.map((item) => {
      if (item.id !== itemId) return item;
      return { ...item, [field]: value };
    });
    onUpdateProject({ ...project, boqItems: nextItems });
  };

  const addEmptyItem = () => {
    const nextIndex = project.boqItems.length + 1;
    const newItem: BoqItem = {
      id: `boq-${Date.now()}`,
      code: `ΑΡΘ-${String(nextIndex).padStart(2, "0")}`,
      description: "Νέα εργασία τιμολογίου",
      unit: "m²",
      contractQty: 100,
      prevCertifiedQty: 0,
      currentQty: 0,
      unitPrice: 10,
    };
    onUpdateProject({ ...project, boqItems: [...project.boqItems, newItem] });
  };

  const deleteItem = (itemId: string) => {
    onUpdateProject({
      ...project,
      boqItems: project.boqItems.filter((item) => item.id !== itemId),
      measurements: (project.measurements || []).filter((m) => m.boqItemId !== itemId),
    });
  };

  const handleFinalizeAccount = () => {
    const hasCurrentWork = project.boqItems.some((item) => item.currentQty > 0);
    if (!hasCurrentWork) return;

    const rolledItems = project.boqItems.map((item) => ({
      ...item,
      prevCertifiedQty: Number((item.prevCertifiedQty + item.currentQty).toFixed(4)),
      currentQty: 0,
    }));

    const closedAccount = project.accountNumber;
    onUpdateProject({
      ...project,
      accountNumber: project.accountNumber + 1,
      boqItems: rolledItems,
    });
    setFinalizedNotice(
      `Ο ${closedAccount}ος Λογαριασμός οριστικοποιήθηκε. Οι ποσότητες μεταφέρθηκαν στους προηγούμενους λογαριασμούς και άνοιξε ο ${closedAccount + 1}ος Λογαριασμός.`
    );
  };

  const handleAiExtractBoq = async () => {
    if (!rawImportText.trim()) return;
    setIsExtracting(true);
    setExtractError(null);
    try {
      const res = await fetch("/api/ai/extract-boq", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawText: rawImportText }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Αποτυχία εξαγωγής άρθρων.");
      }
      const extracted: BoqItem[] = (data.items || []).map(
        (raw: { code?: string; description?: string; unit?: string; contractQty?: number; unitPrice?: number }, idx: number) => ({
          id: `boq-ai-${Date.now()}-${idx}`,
          code: raw.code || `ΑΡΘ-${idx + 1}`,
          description: raw.description || "Εργασία",
          unit: raw.unit || "τεμ.",
          contractQty: Number(raw.contractQty) || 0,
          prevCertifiedQty: 0,
          currentQty: 0,
          unitPrice: Number(raw.unitPrice) || 0,
        })
      );
      if (extracted.length === 0) {
        throw new Error("Δεν εντοπίστηκαν έγκυρα άρθρα στο κείμενο.");
      }
      onUpdateProject({
        ...project,
        boqItems: [...project.boqItems, ...extracted],
      });
      setRawImportText("");
      setShowAiImport(false);
    } catch (err) {
      setExtractError(err instanceof Error ? err.message : "Άγνωστο σφάλμα");
    } finally {
      setIsExtracting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between no-print">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Αυτοματοποίηση Επιμετρήσεων & {project.accountNumber}ος Λογαριασμός
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {project.title} · ΚΗΜΔΗΣ: <span className="font-mono">{project.khmdisCode || "—"}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAiImport((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Sparkles className="h-3.5 w-3.5 text-blue-800" />
            <span>Αυτόματη Εισαγωγή Άρθρων (AI)</span>
          </button>
          <button
            type="button"
            onClick={() => exportBoqToCsv(project, financials)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Εξαγωγή Excel (CSV)</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Εκτύπωση / PDF</span>
          </button>
          <button
            type="button"
            onClick={handleFinalizeAccount}
            disabled={!project.boqItems.some((i) => i.currentQty > 0)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-800 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-900 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>Οριστικοποίηση {project.accountNumber}ου Λογαριασμού</span>
          </button>
        </div>
      </div>

      {/* Print-only Official Header */}
      <div className="hidden print:block border-b-2 border-slate-900 pb-4 mb-6">
        <div className="text-lg font-bold">{project.authority}</div>
        <div className="text-base font-semibold mt-1">
          {project.accountNumber}ος ΛΟΓΑΡΙΑΣΜΟΣ — ΠΙΣΤΟΠΟΙΗΣΗ ΕΚΤΕΛΕΣΘΕΙΣΩΝ ΕΡΓΑΣΙΩΝ
        </div>
        <div className="text-xs mt-2">
          Έργο: {project.title} · ΚΗΜΔΗΣ: {project.khmdisCode || "—"} · Ανάδοχος: {project.contractor || "Δεν έχει οριστεί"} (Έκπτωση {project.discountPercent}%)
        </div>
      </div>

      {finalizedNotice && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 no-print">
          <span>{finalizedNotice}</span>
          <button
            type="button"
            onClick={() => setFinalizedNotice(null)}
            className="text-xs font-semibold underline"
          >
            Κλείσιμο
          </button>
        </div>
      )}

      {/* AI BOQ Extractor Drawer */}
      {showAiImport && (
        <div className="rounded-xl border border-blue-200 bg-white p-5 no-print">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">
              Αυτόματη Μετατροπή Κειμένου σε Άρθρα Προϋπολογισμού
            </h2>
            <button
              type="button"
              onClick={() => setShowAiImport(false)}
              className="text-xs font-medium text-slate-500 hover:text-slate-900"
            >
              Κλείσιμο
            </button>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            Επικολλήστε γραμμές από προμέτρηση, τεχνική έκθεση ή πίνακα Word/PDF και το σύστημα θα δημιουργήσει αυτόματα τα άρθρα με κωδικούς, μονάδες μέτρησης, ποσότητες και τιμές.
          </p>
          <textarea
            rows={4}
            value={rawImportText}
            onChange={(e) => setRawImportText(e.target.value)}
            placeholder="Παράδειγμα: 1. Εκσκαφή θεμελίων 450 m3 με τιμή 14,50 €/m3. 2. Σκυρόδεμα C20/25 ποσότητα 120 m3 προς 118 ευρώ."
            className="mt-3 w-full rounded-lg border border-slate-200 p-3 text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
          />
          {extractError && (
            <p className="mt-2 text-xs font-medium text-red-600">{extractError}</p>
          )}
          <div className="mt-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={handleAiExtractBoq}
              disabled={isExtracting || !rawImportText.trim()}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-800 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-900 disabled:opacity-50"
            >
              {isExtracting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{isExtracting ? "Ανάγνωση άρθρων..." : "Προσθήκη στον Πίνακα"}</span>
            </button>
          </div>
        </div>
      )}

      {/* Contractor & Contract Parameters Strip */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4 no-print">
        <div className="grid grid-cols-1 gap-4 border-b border-slate-100 pb-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-slate-500">Ανάδοχος Εταιρεία</label>
            <input
              type="text"
              value={project.contractor}
              onChange={(e) => onUpdateProject({ ...project, contractor: e.target.value })}
              placeholder="π.χ. ΤΕΧΝΙΚΗ ΚΑΤΑΣΚΕΥΩΝ Α.Ε."
              className="mt-1 w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-500">ΑΦΜ Αναδόχου</label>
            <input
              type="text"
              value={project.contractorAfm}
              onChange={(e) => onUpdateProject({ ...project, contractorAfm: e.target.value })}
              placeholder="9 ψηφία"
              className="mt-1 w-full rounded-md border border-slate-200 px-2.5 py-1.5 font-mono text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none"
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
        <div>
          <label className="block text-xs font-medium text-slate-500">Έκπτωση Αναδόχου (%)</label>
          <input
            type="number"
            min="0"
            max="99"
            step="0.1"
            value={project.discountPercent}
            onChange={(e) =>
              onUpdateProject({ ...project, discountPercent: Math.max(0, Number(e.target.value) || 0) })
            }
            className="mt-1 w-full rounded-md border border-slate-200 px-2.5 py-1.5 font-mono text-sm font-semibold text-slate-900 tabular-nums focus:border-blue-800 focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500">Γ.Ε. & Ο.Ε. (%)</label>
          <div className="mt-1 flex items-center gap-2">
            <input
              type="number"
              min="0"
              max="30"
              step="1"
              disabled={project.geoeIncludedInPrices}
              value={project.geoePercent}
              onChange={(e) =>
                onUpdateProject({ ...project, geoePercent: Math.max(0, Number(e.target.value) || 0) })
              }
              className="w-20 rounded-md border border-slate-200 px-2.5 py-1.5 font-mono text-sm font-semibold text-slate-900 tabular-nums disabled:bg-slate-100 disabled:text-slate-400 focus:border-blue-800 focus:outline-none"
            />
            <label className="flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={project.geoeIncludedInPrices}
                onChange={(e) =>
                  onUpdateProject({ ...project, geoeIncludedInPrices: e.target.checked })
                }
                className="rounded border-slate-300 text-blue-800"
              />
              <span>Ενσωμ.</span>
            </label>
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500">Φ.Π.Α. (%)</label>
          <select
            value={project.vatPercent}
            onChange={(e) => onUpdateProject({ ...project, vatPercent: Number(e.target.value) })}
            className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-sm font-semibold text-slate-900 focus:border-blue-800 focus:outline-none"
          >
            <option value={24}>24% (Κανονικό)</option>
            <option value={17}>17% (Νησιωτικό)</option>
            <option value={13}>13%</option>
            <option value={0}>0% (Απαλλαγή)</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500">Κρατήσεις (%)</label>
          <input
            type="number"
            min="0"
            max="10"
            step="0.01"
            value={project.withholdingPercent}
            onChange={(e) =>
              onUpdateProject({ ...project, withholdingPercent: Math.max(0, Number(e.target.value) || 0) })
            }
            className="mt-1 w-full rounded-md border border-slate-200 px-2.5 py-1.5 font-mono text-sm font-semibold text-slate-900 tabular-nums focus:border-blue-800 focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500">Απρόβλεπτα (%)</label>
          <select
            value={project.contingenciesPercent}
            onChange={(e) =>
              onUpdateProject({ ...project, contingenciesPercent: Number(e.target.value) })
            }
            className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-sm font-semibold text-slate-900 focus:border-blue-800 focus:outline-none"
          >
            <option value={9}>9% (Συνήθη Έργα)</option>
            <option value={15}>15% (Ειδικά/Ανακαίνιση)</option>
            <option value={0}>0%</option>
          </select>
        </div>
        </div>
      </div>

      {/* Main BOQ Editable Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white print-full-width">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div className="text-sm font-bold text-slate-900">
            Αναλυτικός Πίνακας Επιμετρήσεων ({project.boqItems.length} Άρθρα)
          </div>
          <button
            type="button"
            onClick={addEmptyItem}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 no-print"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Προσθήκη Άρθρου</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-2 py-3 w-12 text-center">Α/Α</th>
                <th className="px-2 py-3 w-16 text-center">Α.Τ.</th>
                <th className="px-3 py-3 w-24">Κωδικός</th>
                <th className="px-3 py-3 min-w-[260px]">Περιγραφή Εργασίας</th>
                <th className="px-2 py-3 w-20 text-center">Μ.Μ.</th>
                <th className="px-3 py-3 w-28 text-right">Συμβ. Ποσ.</th>
                <th className="px-3 py-3 w-28 text-right">Προηγ. Λογ.</th>
                <th className="px-3 py-3 w-32 text-right bg-blue-50/60 text-blue-900">Παρών Λογ.</th>
                <th className="px-3 py-3 w-28 text-right">Τιμή Μον. (€)</th>
                <th className="px-4 py-3 w-32 text-right">Δαπάνη Παρ. (€)</th>
                <th className="px-2 py-3 w-10 no-print"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs sm:text-sm">
              {categoryGroups.map((group) => (
                <React.Fragment key={`bill-grp-${group.categoryNumber ?? "all"}-${group.name}`}>
                  {group.categoryNumber !== null && (
                    <tr className="bg-slate-100 font-bold text-slate-900">
                      <td colSpan={2} className="px-3 py-2 text-center font-mono text-xs text-blue-900 tabular-nums">
                        Α/Α {group.categoryNumber}
                      </td>
                      <td colSpan={9} className="px-3 py-2 text-xs text-slate-900">
                        ΚΑΤΗΓΟΡΙΑ {group.categoryNumber}: {group.name}
                      </td>
                    </tr>
                  )}
                  {group.items.map(({ item, categoryAa, globalAt }) => {
                    const totalCertified = item.prevCertifiedQty + item.currentQty;
                    const exceedsContract = totalCertified > item.contractQty;
                    const currentAmount = item.currentQty * item.unitPrice;
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/70">
                        <td className="px-2 py-2.5 align-top text-center font-mono text-xs font-semibold text-slate-600 tabular-nums">
                          {categoryAa}
                        </td>
                        <td className="px-2 py-2.5 align-top text-center font-mono text-xs font-bold text-blue-900 tabular-nums whitespace-nowrap">
                          Α.Τ. {globalAt}
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          <input
                            type="text"
                            value={item.code}
                            onChange={(e) => updateItem(item.id, "code", e.target.value)}
                            className="w-full rounded border border-transparent bg-transparent px-1.5 py-1 font-mono text-xs font-semibold text-slate-800 hover:border-slate-200 focus:border-blue-800 focus:bg-white focus:outline-none"
                          />
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          <input
                            type="text"
                            value={item.description}
                            onChange={(e) => updateItem(item.id, "description", e.target.value)}
                            className="w-full rounded border border-transparent bg-transparent px-1.5 py-1 text-xs sm:text-sm text-slate-900 hover:border-slate-200 focus:border-blue-800 focus:bg-white focus:outline-none"
                          />
                          {exceedsContract && (
                            <div className="mt-1 px-1.5 text-[11px] font-medium text-amber-700">
                              Υπέρβαση συμβατικής ποσότητας ({formatNumber(totalCertified)} / {formatNumber(item.contractQty)}) — Απαιτείται Α.Π.Ε.
                            </div>
                          )}
                        </td>
                        <td className="px-2 py-2.5 align-top">
                          <select
                            value={item.unit}
                            onChange={(e) => updateItem(item.id, "unit", e.target.value)}
                            className="w-full rounded border border-transparent bg-transparent px-1 py-1 text-center text-xs font-medium text-slate-700 hover:border-slate-200 focus:border-blue-800 focus:bg-white focus:outline-none"
                          >
                            {!UNIT_OPTIONS.some((opt) => opt.value === item.unit) &&
                              item.unit.trim() !== "" && (
                                <option value={item.unit}>{item.unit}</option>
                              )}
                            {UNIT_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.value}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-3 py-2.5 align-top text-right">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={item.contractQty}
                            onChange={(e) => updateItem(item.id, "contractQty", Math.max(0, Number(e.target.value) || 0))}
                            className="w-full rounded border border-transparent bg-transparent px-1.5 py-1 text-right font-mono text-xs sm:text-sm text-slate-800 tabular-nums hover:border-slate-200 focus:border-blue-800 focus:bg-white focus:outline-none"
                          />
                        </td>
                        <td className="px-3 py-2.5 align-top text-right">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={item.prevCertifiedQty}
                            onChange={(e) =>
                              updateItem(item.id, "prevCertifiedQty", Math.max(0, Number(e.target.value) || 0))
                            }
                            className="w-full rounded border border-transparent bg-transparent px-1.5 py-1 text-right font-mono text-xs sm:text-sm text-slate-500 tabular-nums hover:border-slate-200 focus:border-blue-800 focus:bg-white focus:outline-none"
                          />
                        </td>
                        <td className="px-3 py-2.5 align-top text-right bg-blue-50/40">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={item.currentQty}
                            onChange={(e) =>
                              updateItem(item.id, "currentQty", Math.max(0, Number(e.target.value) || 0))
                            }
                            className="w-full rounded border border-blue-200 bg-white px-2 py-1 text-right font-mono text-xs sm:text-sm font-semibold text-blue-900 tabular-nums focus:border-blue-800 focus:outline-none"
                          />
                        </td>
                        <td className="px-3 py-2.5 align-top text-right">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={item.unitPrice}
                            onChange={(e) =>
                              updateItem(item.id, "unitPrice", Math.max(0, Number(e.target.value) || 0))
                            }
                            className="w-full rounded border border-transparent bg-transparent px-1.5 py-1 text-right font-mono text-xs sm:text-sm text-slate-800 tabular-nums hover:border-slate-200 focus:border-blue-800 focus:bg-white focus:outline-none"
                          />
                        </td>
                        <td className="px-4 py-3 align-top text-right font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap">
                          {formatEuro(currentAmount)}
                        </td>
                        <td className="px-2 py-2.5 align-top text-center no-print">
                          <button
                            type="button"
                            onClick={() => deleteItem(item.id)}
                            title="Διαγραφή άρθρου"
                            className="rounded p-1 text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Financial Summary Ledger (2 Columns: Contract Overview vs Current Payment Certificate) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-bold text-slate-900">Συνολική Εικόνα Σύμβασης</h3>
          <dl className="mt-4 divide-y divide-slate-100 text-sm">
            <div className="flex justify-between py-2.5">
              <dt className="text-slate-600">Δαπάνη Εργασιών Μελέτης</dt>
              <dd className="font-mono font-medium text-slate-900 tabular-nums">
                {formatEuro(financials.boqBaseContract)}
              </dd>
            </div>
            <div className="flex justify-between py-2.5">
              <dt className="text-slate-600">
                Γ.Ε. & Ο.Ε. ({project.geoeIncludedInPrices ? "Ενσωματωμένο" : `${project.geoePercent}%`})
              </dt>
              <dd className="font-mono font-medium text-slate-900 tabular-nums">
                {formatEuro(financials.geoeContract)}
              </dd>
            </div>
            <div className="flex justify-between py-2.5">
              <dt className="text-slate-600">Καθαρό Μετά Έκπτωση ({project.discountPercent}%)</dt>
              <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                {formatEuro(financials.afterDiscountContract)}
              </dd>
            </div>
            <div className="flex justify-between py-2.5">
              <dt className="text-slate-600">Απρόβλεπτα ({project.contingenciesPercent}%)</dt>
              <dd className="font-mono text-slate-700 tabular-nums">
                {formatEuro(financials.contingenciesAmount)}
              </dd>
            </div>
            <div className="flex justify-between py-2.5">
              <dt className="text-slate-600">Υπόλοιπο Προς Πιστοποίηση (χωρίς ΦΠΑ)</dt>
              <dd className="font-mono font-semibold text-blue-800 tabular-nums">
                {formatEuro(financials.remainingNet)}
              </dd>
            </div>
            <div className="flex justify-between py-2.5 font-semibold">
              <dt className="text-slate-900">Συνολική Σύμβαση με Φ.Π.Α. ({project.vatPercent}%)</dt>
              <dd className="font-mono text-slate-900 tabular-nums">
                {formatEuro(financials.contractGross)}
              </dd>
            </div>
          </dl>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              Εκκαθάριση {project.accountNumber}ου Λογαριασμού
            </h3>
            <span className="font-mono text-xs font-semibold text-slate-600 tabular-nums">
              Πρόοδος: {financials.certifiedPercent.toFixed(1)}%
            </span>
          </div>
          <dl className="mt-4 divide-y divide-slate-100 text-sm">
            <div className="flex justify-between py-2.5">
              <dt className="text-slate-600">Εργασίες Παρόντος Λογαριασμού</dt>
              <dd className="font-mono font-medium text-slate-900 tabular-nums">
                {formatEuro(financials.currentWorks)}
              </dd>
            </div>
            <div className="flex justify-between py-2.5">
              <dt className="text-slate-600">
                Αναλογούντα Γ.Ε. & Ο.Ε. ({project.geoeIncludedInPrices ? "0%" : `${project.geoePercent}%`})
              </dt>
              <dd className="font-mono font-medium text-slate-900 tabular-nums">
                {formatEuro(financials.currentGeoe)}
              </dd>
            </div>
            <div className="flex justify-between py-2.5">
              <dt className="text-slate-600">Καθαρό Ποσό Μετά Έκπτωση ({project.discountPercent}%)</dt>
              <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                {formatEuro(financials.currentAfterDiscount)}
              </dd>
            </div>
            <div className="flex justify-between py-2.5">
              <dt className="text-slate-600">Φ.Π.Α. ({project.vatPercent}%)</dt>
              <dd className="font-mono text-slate-900 tabular-nums">
                + {formatEuro(financials.currentVat)}
              </dd>
            </div>
            <div className="flex justify-between py-2.5">
              <dt className="text-slate-600">Κρατήσεις Υπέρ Τρίτων ({project.withholdingPercent}%)</dt>
              <dd className="font-mono text-red-700 tabular-nums">
                - {formatEuro(financials.currentWithholdings)}
              </dd>
            </div>
            <div className="flex justify-between pt-3 text-base font-bold">
              <dt className="text-slate-900">Καθαρό Πληρωτέο Ποσό</dt>
              <dd className="font-mono text-emerald-700 tabular-nums">
                {formatEuro(financials.currentNetPayable)}
              </dd>
            </div>
          </dl>
        </div>
      </div>
    </div>
  );
};
