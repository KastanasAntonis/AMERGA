import React, { useMemo, useState } from "react";
import {
  Copy,
  Check,
  FileDown,
  Printer,
  Sparkles,
  Loader2,
  Save,
  Trash2,
  FileSpreadsheet,
} from "lucide-react";
import type {
  GeneratedDocRecord,
  OrganizationSettings,
  PublicWorkProject,
} from "../types/publicWorks";
import {
  buildPaginatedBudgetPages,
  calculateProjectFinancials,
  exportFullBudgetWorkbook,
  exportStudyDossierWord,
  exportTextToWordDoc,
  formatEuro,
  formatEuroInWords,
  formatMeasurementLineExpression,
  formatNumber,
  getQuantitySummaryMeta,
  getTierLabel,
  getUnitFullLabel,
  groupBoqItemsByCategory,
  toRomanNumeral,
  type StudyDossierType,
} from "../utils/calculations";

interface DocumentGeneratorProps {
  project: PublicWorkProject;
  organization: OrganizationSettings;
  onUpdateProject: (updated: PublicWorkProject) => void;
}

const DOSSIER_OPTIONS: Array<{ id: StudyDossierType; title: string; subtitle: string }> = [
  {
    id: "complete",
    title: "Πλήρες Πακέτο Μελέτης (Όλα τα Τεύχη)",
    subtitle: "Τεχνική Περιγραφή, Προμετρήσεις, Αναλυτικό Τιμολόγιο, Ανάλυση Τιμών & Προϋπολογισμός",
  },
  {
    id: "prometrisi",
    title: "Τεύχος Προμετρήσεων Μελέτης",
    subtitle: "Αναλυτικοί πίνακες διαστάσεων (Πλήθος × Μήκος × Πλάτος × Ύψος) ανά άρθρο",
  },
  {
    id: "tariff",
    title: "Τεύχος Αναλυτικού Τιμολογίου",
    subtitle: "Επίσημα κείμενα περιγραφής τιμολογίου & τιμές μονάδας για κάθε άρθρο",
  },
  {
    id: "analysis",
    title: "Τεύχος Ανάλυσης Τιμών Μονάδας",
    subtitle: "Αναλυτικοί πίνακες συντελεστών (Εργασία, Υλικά, Μηχανήματα, Μεταφορές)",
  },
  {
    id: "technical",
    title: "Τεύχος Τεχνικής Περιγραφής (ΕΤΕΠ)",
    subtitle: "Συγκεντρωμένες προδιαγραφές υλικών και εκτέλεσης εργασιών του έργου",
  },
  {
    id: "budget",
    title: "Τεύχος Προϋπολογισμού Μελέτης",
    subtitle: "Πίνακας δαπάνης εργασιών, Γ.Ε. & Ο.Ε. 18%, Απρόβλεπτα & Φ.Π.Α.",
  },
];

const AI_DOCUMENT_TYPES = [
  {
    id: "protocol-provisional",
    label: "Πρωτόκολλο Προσωρινής Παραλαβής (Άρθρο 170)",
    hint: "Αυτοψία επιτροπής, έλεγχος ποιοτικής εκτέλεσης και αποδέσμευση εγγύησης.",
  },
  {
    id: "completion-cert",
    label: "Βεβαίωση Περαίωσης Εργασιών (Άρθρο 168)",
    hint: "Επίσημη διαπίστωση εμπρόθεσμης ολοκλήρωσης του φυσικού αντικειμένου.",
  },
  {
    id: "ape-proposal",
    label: "Εισήγηση Έγκρισης 1ου Α.Π.Ε. (Άρθρο 156)",
    hint: "Αιτιολόγηση αυξομειώσεων ποσοτήτων ή νέων εργασιών χωρίς υπέρβαση ορίου.",
  },
  {
    id: "extension-report",
    label: "Έκθεση Επίβλεψης & Παράταση Προθεσμίας (Άρθρο 147)",
    hint: "Τεκμηρίωση ανυπαίτιων καθυστερήσεων (καιρικές συνθήκες, ΟΚΩ, εγκρίσεις).",
  },
  {
    id: "award-invitation",
    label: "Πρόσκληση Δικαιολογητικών Κατακύρωσης (Άρθρο 103)",
    hint: "Κλήση προσωρινού αναδόχου μέσω ΕΣΗΔΗΣ εντός 10 ημερών.",
  },
  {
    id: "technical-spec",
    label: "Ειδική Συγγραφή Υποχρεώσεων (ΕΣΥ)",
    hint: "Νομικοτεχνικό τεύχος όρων εκτέλεσης και επίβλεψης σύμβασης.",
  },
];

export const DocumentGenerator: React.FC<DocumentGeneratorProps> = ({
  project,
  organization,
  onUpdateProject,
}) => {
  const [mode, setMode] = useState<"dossiers" | "ai">("dossiers");
  const [selectedDossier, setSelectedDossier] = useState<StudyDossierType>("complete");

  // AI Doc State
  const [selectedDocType, setSelectedDocType] = useState(AI_DOCUMENT_TYPES[0].label);
  const [customNotes, setCustomNotes] = useState("");
  const [draftContent, setDraftContent] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const financials = useMemo(() => calculateProjectFinancials(project), [project]);
  const categoryGroups = useMemo(() => groupBoqItemsByCategory(project), [project]);
  const budgetPages = useMemo(() => buildPaginatedBudgetPages(project), [project]);
  const orderedEntries = useMemo(
    () => categoryGroups.flatMap((g) => g.items),
    [categoryGroups]
  );
  const measurements = project.measurements || [];

  const activeDossierMeta =
    DOSSIER_OPTIONS.find((d) => d.id === selectedDossier) || DOSSIER_OPTIONS[0];

  const handleGenerate = async () => {
    setIsGenerating(true);
    setError(null);
    try {
      const res = await fetch("/api/ai/generate-document", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          documentType: selectedDocType,
          project,
          organization,
          customNotes,
          financialSummary: financials,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Αποτυχία σύνταξης εγγράφου.");
      }
      setDraftContent(data.content || "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Άγνωστο σφάλμα.");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCopy = async () => {
    if (!draftContent) return;
    await navigator.clipboard.writeText(draftContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSaveToProject = () => {
    if (!draftContent.trim()) return;
    const record: GeneratedDocRecord = {
      id: `doc-${Date.now()}`,
      documentType: selectedDocType,
      createdAt: new Date().toLocaleString("el-GR"),
      content: draftContent,
    };
    onUpdateProject({
      ...project,
      savedDocuments: [record, ...project.savedDocuments],
    });
    setSavedNotice("Αποθηκεύτηκε στα Τεύχη του έργου — συγχρονίζεται αυτόματα στον φάκελο έργου.");
    window.setTimeout(() => setSavedNotice(null), 4000);
  };

  const handleDeleteSaved = (id: string) => {
    onUpdateProject({
      ...project,
      savedDocuments: project.savedDocuments.filter((d) => d.id !== id),
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between no-print">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Τεύχη Μελέτης & Γεννήτρια Εγγράφων
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Άμεση εξαγωγή Τευχών (Προμετρήσεις, Αναλυτικό Τιμολόγιο, Ανάλυση Τιμών, Τεχνική Περιγραφή) και σύνταξη επίσημων εγγράφων Ν. 4412/2016 για το έργο «{project.title}».
          </p>
        </div>

        <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setMode("dossiers")}
            className={`rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              mode === "dossiers"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            Τεύχη Μελέτης & Εξαγωγή
          </button>
          <button
            type="button"
            onClick={() => setMode("ai")}
            className={`rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              mode === "ai"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            Έγγραφα Ν. 4412/2016 (AI)
          </button>
        </div>
      </div>

      {mode === "dossiers" ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left Selector */}
          <div className="space-y-4 lg:col-span-4 no-print">
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2.5">
              <div className="text-xs font-semibold text-slate-500">
                Επιλογή Τεύχους προς Εξαγωγή
              </div>
              {DOSSIER_OPTIONS.map((opt) => {
                const active = selectedDossier === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSelectedDossier(opt.id)}
                    className={`w-full rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                      active
                        ? "border-blue-800 bg-blue-50/70"
                        : "border-slate-200 bg-white hover:bg-slate-50"
                    }`}
                  >
                    <div className="text-xs font-bold text-slate-900">{opt.title}</div>
                    <div className="mt-0.5 text-[11px] text-slate-500">{opt.subtitle}</div>
                  </button>
                );
              })}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2.5">
              <div className="text-xs font-bold text-slate-900">Άμεση Εξαγωγή Αρχείων</div>
              <button
                type="button"
                onClick={() =>
                  exportStudyDossierWord(
                    selectedDossier,
                    activeDossierMeta.title,
                    organization,
                    project,
                    financials
                  )
                }
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-800 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-900"
              >
                <FileDown className="h-4 w-4" />
                <span>Εξαγωγή σε Word (.doc)</span>
              </button>
              <button
                type="button"
                onClick={() => exportFullBudgetWorkbook(project, financials)}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <FileSpreadsheet className="h-4 w-4" />
                <span>Εξαγωγή Πλήρους Excel (.xlsx)</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Printer className="h-4 w-4" />
                <span>Εκτύπωση / Αποθήκευση PDF</span>
              </button>
            </div>
          </div>

          {/* Right Live Structured Study Dossier Preview (A4 Portrait Width, Calibri 10pt) */}
          <div className="lg:col-span-8 print-full-width">
            <div className="dossier-calibri-10 mx-auto w-full max-w-[210mm] rounded-xl border border-slate-200 bg-white p-6 sm:p-8 space-y-6">
              <div className="border-b-2 border-blue-900 pb-4">
                <div className="text-sm font-bold text-blue-900">
                  {organization.name} — {organization.department}
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  Έργο: {project.title} · ΚΗΜΔΗΣ: {project.khmdisCode || "—"}
                </div>
                <h2 className="mt-3 text-xl font-bold text-slate-900">
                  {activeDossierMeta.title}
                </h2>
              </div>

              {/* Technical Specs Preview */}
              {(selectedDossier === "technical" || selectedDossier === "complete") && (
                <section className="space-y-4">
                  <h3 className="border-b border-slate-200 pb-1.5 text-sm font-bold text-blue-900">
                    Τεχνική Περιγραφή & Προδιαγραφές Εργασιών (ΕΤΕΠ)
                  </h3>
                  {orderedEntries.map(({ item, categoryAa, globalAt }) => (
                    <div key={`tech-${item.id}`} className="space-y-1">
                      <div className="text-sm font-semibold text-slate-900">
                        Α/Α {categoryAa} · Α.Τ. {globalAt}: <span className="font-mono">{item.code}</span> — {item.description}
                      </div>
                      <p className="text-xs leading-relaxed text-slate-700">
                        {item.technicalDescription ||
                          "Εκτέλεση σύμφωνα με τους κανόνες της τέχνης και της επιστήμης, τις ισχύουσες ΕΤΕΠ και τις οδηγίες της Επίβλεψης."}
                      </p>
                    </div>
                  ))}
                </section>
              )}

              {/* Prometrisi Preview */}
              {(selectedDossier === "prometrisi" || selectedDossier === "complete") && (
                <section className="space-y-4">
                  <h3 className="border-b border-slate-200 pb-1.5 text-sm font-bold text-blue-900">
                    Αναλυτικές Προμετρήσεις Μελέτης
                  </h3>
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full table-fixed border-collapse text-left text-xs">
                      <colgroup>
                        <col className="w-[7%]" />
                        <col className="w-[71%]" />
                        <col className="w-[22%]" />
                      </colgroup>
                      <tbody className="divide-y divide-slate-200">
                        {categoryGroups.map((group) => (
                          <React.Fragment key={`prom-grp-${group.categoryNumber ?? "all"}-${group.name}`}>
                            {group.categoryNumber !== null && (
                              <tr className="bg-slate-200/80 font-bold text-slate-900">
                                <td className="px-2 py-2 text-center font-mono text-blue-900">
                                  Α/Α {group.categoryNumber}
                                </td>
                                <td colSpan={2} className="px-3 py-2 break-words">
                                  ΚΑΤΗΓΟΡΙΑ {group.categoryNumber}: {group.name}
                                </td>
                              </tr>
                            )}
                            {group.items.map(({ item, categoryAa, globalAt }) => {
                              const rows = measurements.filter(
                                (m) => m.boqItemId === item.id && m.phase === "prometrisi"
                              );
                              const { symbol, phrase } = getQuantitySummaryMeta(item.unit);
                              const refTrimmed = item.takeoffReference?.trim() || "";
                              const totalFormatted = `${symbol} = ${formatNumber(item.contractQty)} ${item.unit}`;

                              return (
                                <React.Fragment key={`prom-${item.id}`}>
                                  <tr className="bg-slate-50 font-bold text-slate-900">
                                    <td colSpan={3} className="px-3 py-2 break-words">
                                      {categoryAa}.{" "}
                                      <span className="font-mono text-blue-900">[{item.code}]</span>{" "}
                                      {item.description} ( Α.Τ. {globalAt} )
                                    </td>
                                  </tr>
                                  {refTrimmed && (
                                    <tr className="bg-white text-slate-800">
                                      <td colSpan={3} className="px-3 py-1.5 break-words">
                                        Επισυνάπτεται το Προμ. Σχέδιο ( {refTrimmed} ) και είναι :
                                      </td>
                                    </tr>
                                  )}
                                  {rows.map((r, rIdx) => (
                                    <tr key={r.id} className="hover:bg-slate-50/50">
                                      <td className="px-2 py-1.5 text-center font-mono text-slate-600">
                                        {toRomanNumeral(rIdx + 1)})
                                      </td>
                                      <td className="px-3 py-1.5 text-slate-800 break-words">
                                        {formatMeasurementLineExpression(r, item.unit)}
                                      </td>
                                      <td className="px-3 py-1.5 text-right font-mono tabular-nums" />
                                    </tr>
                                  ))}
                                  <tr className="bg-white font-medium text-slate-900">
                                    <td colSpan={2} className="px-3 py-2 text-slate-700 break-words">
                                      {refTrimmed ? (
                                        <>
                                          Από προμετρητικό σχέδιο ({refTrimmed}){" "}
                                          <span className="font-mono font-semibold text-slate-900">[{item.code}]</span>{" "}
                                          {phrase} :{" "}
                                          <span className="font-mono">{totalFormatted}</span>
                                        </>
                                      ) : (
                                        <>
                                          Από προμέτρηση, {phrase} (
                                          <span className="font-mono font-semibold text-slate-900">{item.code}</span>) :{" "}
                                          <span className="font-mono">{totalFormatted}</span>
                                        </>
                                      )}
                                    </td>
                                    <td className="px-3 py-2 text-right font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                                      {totalFormatted}
                                    </td>
                                  </tr>
                                </React.Fragment>
                              );
                            })}
                          </React.Fragment>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {/* Detailed Tariff Preview */}
              {(selectedDossier === "tariff" || selectedDossier === "complete") && (
                <section className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-1.5">
                    <h3 className="text-sm font-bold text-blue-900">
                      Αναλυτικό Τιμολόγιο Μελέτης
                    </h3>
                    <span className="text-xs font-semibold text-slate-600">
                      Ενεργή Κλίμακα: {getTierLabel(financials.effectiveTier)}
                    </span>
                  </div>
                  {orderedEntries.map(({ item, categoryAa, globalAt }) => {
                    const p1 = item.priceUnder1_5M ?? item.unitPrice;
                    const p2 = item.price1_5MTo5M ?? Number((item.unitPrice * 0.94).toFixed(2));
                    const p3 = item.priceOver5M ?? Number((item.unitPrice * 0.88).toFixed(2));
                    const p4 = item.priceOver10M;
                    const showOver10 = orderedEntries.some((e) => e.item.priceOver10M !== undefined);
                    const revP = item.revisionPrice ?? item.unitPrice;
                    const revCode = item.revisionCode || `ΑΝΑΘ-${item.code}`;
                    const tariffBody =
                      item.detailedTariffText ||
                      item.technicalDescription ||
                      `${item.description}. Στην τιμή περιλαμβάνεται η προμήθεια, προσκόμιση, εγκατάσταση, μικροϋλικά τοποθέτησης, εξοπλισμός και εργασία έως την πλήρη έντεχνη λειτουργία.`;
                    return (
                      <div
                        key={`tar-${item.id}`}
                        className="border-b border-slate-200 pb-5 last:border-none space-y-2.5"
                      >
                        <div className="space-y-0.5">
                          <div className="text-xs font-bold text-slate-900">
                            Α/Α {categoryAa} · Α.Τ. {globalAt}
                          </div>
                          <div className="text-sm font-bold text-slate-900">
                            <span className="font-mono">{item.code}</span> {item.description}
                          </div>
                          <div className="text-xs font-semibold text-blue-900">
                            Κωδικός Αναθεώρησης {revCode}
                          </div>
                        </div>

                        <p className="whitespace-pre-line text-xs leading-relaxed text-slate-800 text-justify">
                          {tariffBody}
                        </p>

                        <div className="pt-1 space-y-1">
                          <div className="text-xs font-bold text-slate-900">
                            Τιμή ανά {getUnitFullLabel(item.unit)}
                          </div>
                          <div className="flex flex-wrap items-baseline justify-between gap-2 border-y border-slate-200 bg-slate-50/70 px-3 py-2 text-xs font-bold text-slate-900">
                            <div>
                              <span className="font-mono tracking-wide">ΕΥΡΩ &nbsp;&nbsp;:</span>{" "}
                              <span className="ml-2">{formatEuroInWords(item.unitPrice)}</span>
                            </div>
                            <div className="font-mono text-sm font-extrabold text-slate-900 tabular-nums">
                              {formatNumber(item.unitPrice)} €
                            </div>
                          </div>
                        </div>

                        <div className="overflow-x-auto rounded-lg border border-slate-200">
                          <table className="w-full border-collapse text-left text-[11px]">
                            <thead>
                              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                                <th className="px-3 py-1.5">Έργα &lt; 1,5 εκ. €</th>
                                <th className="px-3 py-1.5">Έργα 1,5 – 5 εκ. €</th>
                                <th className="px-3 py-1.5">Έργα &gt; 5 εκ. €</th>
                                {showOver10 && <th className="px-3 py-1.5">Έργα &gt; 10 εκ. €</th>}
                                <th className="px-3 py-1.5">
                                  Τιμή Αναθεώρησης ({revCode})
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              <tr>
                                <td className="px-3 py-2 align-top">
                                  <div className="font-mono font-semibold text-slate-900 tabular-nums">
                                    {formatNumber(p1)} €
                                  </div>
                                  <div className="mt-0.5 text-slate-500">{formatEuroInWords(p1)}</div>
                                </td>
                                <td className="px-3 py-2 align-top">
                                  <div className="font-mono font-semibold text-slate-900 tabular-nums">
                                    {formatNumber(p2)} €
                                  </div>
                                  <div className="mt-0.5 text-slate-500">{formatEuroInWords(p2)}</div>
                                </td>
                                <td className="px-3 py-2 align-top">
                                  <div className="font-mono font-semibold text-slate-900 tabular-nums">
                                    {formatNumber(p3)} €
                                  </div>
                                  <div className="mt-0.5 text-slate-500">{formatEuroInWords(p3)}</div>
                                </td>
                                {showOver10 && (
                                  <td className="px-3 py-2 align-top">
                                    {p4 !== undefined ? (
                                      <>
                                        <div className="font-mono font-semibold text-slate-900 tabular-nums">
                                          {formatNumber(p4)} €
                                        </div>
                                        <div className="mt-0.5 text-slate-500">
                                          {formatEuroInWords(p4)}
                                        </div>
                                      </>
                                    ) : (
                                      <div className="text-slate-400">—</div>
                                    )}
                                  </td>
                                )}
                                <td className="px-3 py-2 align-top">
                                  <div className="font-mono font-semibold text-slate-900 tabular-nums">
                                    {formatNumber(revP)} €
                                  </div>
                                  <div className="mt-0.5 text-slate-500">{formatEuroInWords(revP)}</div>
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      </div>
                    );
                  })}
                </section>
              )}

              {/* Price Analysis Preview */}
              {(selectedDossier === "analysis" || selectedDossier === "complete") && (
                <section className="space-y-4">
                  <h3 className="border-b border-slate-200 pb-1.5 text-sm font-bold text-blue-900">
                    Ανάλυση Τιμών Μονάδας
                  </h3>
                  {orderedEntries.map(({ item, categoryAa, globalAt }) => {
                    const comps = item.priceAnalysis || [];
                    const total = comps.reduce((acc, c) => acc + c.quantity * c.unitCost, 0);
                    return (
                      <div key={`ana-${item.id}`} className="space-y-2">
                        <div className="text-xs font-bold text-slate-900">
                          Α/Α {categoryAa} · Α.Τ. {globalAt} (<span className="font-mono">{item.code}</span>): {item.description} — Τιμή:{" "}
                          <span className="font-mono">{formatEuro(item.unitPrice)}</span> / {item.unit}
                        </div>
                        {comps.length === 0 ? (
                          <div className="text-xs text-slate-500">
                            Δεν έχει καταχωρηθεί ανάλυση συντελεστών για αυτό το άρθρο.
                          </div>
                        ) : (
                          <div className="overflow-x-auto rounded-lg border border-slate-200">
                            <table className="w-full border-collapse text-left text-xs">
                              <thead>
                                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                                  <th className="px-3 py-2">Κατηγορία</th>
                                  <th className="px-3 py-2">Συντελεστής</th>
                                  <th className="px-2 py-2 text-center">Μ.Μ.</th>
                                  <th className="px-2 py-2 text-right">Ποσότητα</th>
                                  <th className="px-2 py-2 text-right">Κόστος</th>
                                  <th className="px-3 py-2 text-right">Δαπάνη</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {comps.map((c) => (
                                  <tr key={c.id}>
                                    <td className="px-3 py-1.5 text-slate-600">{c.category}</td>
                                    <td className="px-3 py-1.5 text-slate-900">{c.description}</td>
                                    <td className="px-2 py-1.5 text-center">{c.unit}</td>
                                    <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                                      {formatNumber(c.quantity, 3)}
                                    </td>
                                    <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                                      {formatEuro(c.unitCost)}
                                    </td>
                                    <td className="px-3 py-1.5 text-right font-mono font-medium tabular-nums">
                                      {formatEuro(c.quantity * c.unitCost)}
                                    </td>
                                  </tr>
                                ))}
                                <tr className="bg-slate-50 font-semibold">
                                  <td colSpan={5} className="px-3 py-1.5">
                                    Σύνολο Αναλυμένου Κόστους
                                  </td>
                                  <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                                    {formatEuro(total)}
                                  </td>
                                </tr>
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </section>
              )}

              {/* Budget Preview */}
              {(selectedDossier === "budget" || selectedDossier === "complete") && (
                <section
                  className={`space-y-4 ${
                    selectedDossier === "complete" ? "dossier-page-break-before" : ""
                  }`}
                >
                  <h3 className="border-b border-slate-200 pb-1.5 font-bold text-blue-900">
                    Προϋπολογισμός Μελέτης
                  </h3>
                  {budgetPages.map((page, pageIdx) => {
                    const isLastPage = pageIdx === budgetPages.length - 1;
                    return (
                      <div
                        key={`bud-page-${page.pageNumber}`}
                        className={`space-y-1.5 ${
                          !isLastPage ? "dossier-page-break-after" : ""
                        }`}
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
                                      key={`p${page.pageNumber}-cat-${row.categoryNumber}-${rIdx}`}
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
                                    <tr key={`p${page.pageNumber}-it-${row.globalAt}-${rIdx}`}>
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
                                    key={`p${page.pageNumber}-sub-${rIdx}`}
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
                  <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs sm:grid-cols-3">
                    <div>
                      <span className="text-slate-500">Δαπάνη Εργασιών:</span>{" "}
                      <span className="font-mono font-semibold">{formatEuro(financials.boqBaseContract)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">Γ.Ε. & Ο.Ε.:</span>{" "}
                      <span className="font-mono font-semibold">{formatEuro(financials.studyGeoe)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">Απρόβλεπτα:</span>{" "}
                      <span className="font-mono font-semibold">{formatEuro(financials.studyContingencies)}</span>
                    </div>
                    {financials.studyAekk > 0 && (
                      <div>
                        <span className="text-slate-500">Α.Ε.Κ.Κ.:</span>{" "}
                        <span className="font-mono font-semibold">{formatEuro(financials.studyAekk)}</span>
                      </div>
                    )}
                    {financials.studyArchaeology > 0 && (
                      <div>
                        <span className="text-slate-500">Αρχαιολογία:</span>{" "}
                        <span className="font-mono font-semibold">{formatEuro(financials.studyArchaeology)}</span>
                      </div>
                    )}
                    {financials.studyRevision > 0 && (
                      <div>
                        <span className="text-slate-500">
                          {project.revisionMode === "amount"
                            ? "Αναθεώρηση (Ποσό):"
                            : `Αναθεώρηση (${project.revisionPercent ?? 0}%):`}
                        </span>{" "}
                        <span className="font-mono font-semibold">{formatEuro(financials.studyRevision)}</span>
                      </div>
                    )}
                    <div>
                      <span className="text-slate-500">Προ Φ.Π.Α.:</span>{" "}
                      <span className="font-mono font-semibold">{formatEuro(financials.studyTotalNet)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">Φ.Π.Α. ({project.vatPercent}%):</span>{" "}
                      <span className="font-mono font-semibold">{formatEuro(financials.studyTotalVat)}</span>
                    </div>
                    <div className="col-span-2 sm:col-span-3 border-t border-slate-200 pt-2 mt-1">
                      <span className="text-slate-700 font-bold">Γενικό Σύνολο:</span>{" "}
                      <span className="font-mono font-bold text-blue-900">
                        {formatEuro(financials.studyTotalGross)}
                      </span>{" "}
                      <span className="text-slate-600">({formatEuroInWords(financials.studyTotalGross)})</span>
                    </div>
                  </div>
                </section>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* AI Official Documents Mode */
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-5 no-print">
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Επιλογή Τύπου Εγγράφου Ν. 4412/2016
                </label>
                <div className="mt-2 space-y-2">
                  {AI_DOCUMENT_TYPES.map((doc) => {
                    const active = selectedDocType === doc.label;
                    return (
                      <button
                        key={doc.id}
                        type="button"
                        onClick={() => setSelectedDocType(doc.label)}
                        className={`w-full rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                          active
                            ? "border-blue-800 bg-blue-50/70 text-slate-900"
                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <div className="text-xs font-semibold text-slate-900">{doc.label}</div>
                        <div className="mt-0.5 text-[11px] text-slate-500">{doc.hint}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Πραγματικά Περιστατικά / Ειδικές Παρατηρήσεις (Προαιρετικό)
                </label>
                <textarea
                  rows={4}
                  value={customNotes}
                  onChange={(e) => setCustomNotes(e.target.value)}
                  placeholder="π.χ. Ζητείται παράταση 45 ημερών λόγω καθυστέρησης μετατόπισης δικτύου ΔΕΔΔΗΕ στην οδό Αθηνών."
                  className="mt-1.5 w-full rounded-lg border border-slate-200 p-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none"
                />
              </div>

              {error && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                  {error}
                </div>
              )}

              <button
                type="button"
                onClick={handleGenerate}
                disabled={isGenerating}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-800 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-900 disabled:opacity-60"
              >
                {isGenerating ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                <span>{isGenerating ? "Σύνταξη Εγγράφου..." : "Δημιουργία Επίσημου Εγγράφου"}</span>
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h3 className="text-sm font-bold text-slate-900">
                Αποθηκευμένα Έγγραφα Έργου ({project.savedDocuments.length})
              </h3>
              {project.savedDocuments.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">
                  Δεν έχετε αποθηκεύσει ακόμη έγγραφα για αυτό το έργο.
                </p>
              ) : (
                <div className="mt-3 divide-y divide-slate-100">
                  {project.savedDocuments.map((doc) => (
                    <div key={doc.id} className="flex items-center justify-between py-2.5 gap-2">
                      <button
                        type="button"
                        onClick={() => setDraftContent(doc.content)}
                        className="text-left hover:text-blue-800 min-w-0"
                      >
                        <div className="truncate text-xs font-semibold text-slate-900">
                          {doc.documentType}
                        </div>
                        <div className="text-[11px] text-slate-500">{doc.createdAt}</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteSaved(doc.id)}
                        className="p-1 text-slate-400 hover:text-red-600 shrink-0"
                        title="Διαγραφή"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-7 print-full-width">
            <div className="flex h-full flex-col rounded-xl border border-slate-200 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5 no-print">
                <div className="text-sm font-bold text-slate-900">Προεπισκόπηση & Επεξεργασία Κειμένου</div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSaveToProject}
                    disabled={!draftContent.trim()}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>Αποθήκευση</span>
                  </button>
                  {savedNotice && (
                    <span className="text-[11px] font-semibold text-emerald-700">
                      {savedNotice}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={handleCopy}
                    disabled={!draftContent.trim()}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copied ? "Αντιγράφηκε" : "Αντιγραφή"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      exportTextToWordDoc(
                        `Eggrafo_${project.khmdisCode || project.id}`,
                        selectedDocType,
                        draftContent,
                        organization,
                        project
                      )
                    }
                    disabled={!draftContent.trim()}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <FileDown className="h-3.5 w-3.5" />
                    <span>Λήψη Word (.doc)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    disabled={!draftContent.trim()}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>Εκτύπωση</span>
                  </button>
                </div>
              </div>

              <div className="flex-1 p-5">
                {draftContent ? (
                  <textarea
                    value={draftContent}
                    onChange={(e) => setDraftContent(e.target.value)}
                    rows={24}
                    className="dossier-calibri-10 h-full min-h-[540px] w-full resize-y rounded-lg border border-slate-200 bg-slate-50/40 p-5 text-slate-900 focus:border-blue-800 focus:bg-white focus:outline-none print:border-none print:bg-white print:p-0"
                  />
                ) : (
                  <div className="flex min-h-[480px] flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/60 p-8 text-center">
                    <p className="text-sm font-semibold text-slate-900">
                      Έτοιμο για σύνταξη εγγράφου
                    </p>
                    <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-500">
                      Επιλέξτε τον τύπο εγγράφου στα αριστερά, προσθέστε τυχόν ειδικά περιστατικά και πατήστε «Δημιουργία Επίσημου Εγγράφου».
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
