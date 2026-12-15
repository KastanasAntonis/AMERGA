import React, { useState } from "react";
import { Sparkles, Loader2, AlertTriangle, CheckSquare, Square } from "lucide-react";
import type { TenderAnalysisResult } from "../types/publicWorks";

const SAMPLE_TENDER = `ΔΙΑΚΗΡΥΞΗ ΑΝΟΙΚΤΟΥ ΗΛΕΚΤΡΟΝΙΚΟΥ ΔΙΑΓΩΝΙΣΜΟΥ (ΕΣΗΔΗΣ)
Έργο: «Συντήρηση και Αποκατάσταση Σχολικών Αυλών & Αθλητικών Εγκαταστάσεων Δήμου»
Εκτιμώμενη αξία σύμβασης: 285.000,00 € (πλέον Φ.Π.Α. 24%, συνολικά 353.400,00 €).
Κριτήριο ανάθεσης: Η πλέον συμφέρουσα από οικονομική άποψη προσφορά αποκλειστικά βάσει τιμής.
Καταληκτική ημερομηνία υποβολής προσφορών: 18/12/2026, ώρα 15:00 μέσω ΕΣΗΔΗΣ.
Αποσφράγιση προσφορών: 22/12/2026, ώρα 10:00.
Δικαίωμα συμμετοχής: Εργοληπτικές επιχειρήσεις εγγεγραμμένες στο ΜΗ.Ε.Ε.Δ.Ε. (πρώην ΜΕΕΠ) Τάξης Α2 ή ανώτερης για έργα κατηγορίας ΟΙΚΟΔΟΜΙΚΑ. Απαιτείται πιστοποιητικό ISO 9001:2015 και ISO 14001:2015 σε ισχύ κατά την ημερομηνία υποβολής.
Εγγύηση συμμετοχής: 2% επί της εκτιμώμενης αξίας (5.700,00 €), ισχύος τουλάχιστον 180 ημερών + 30 ημερών.
Εγγύηση καλής εκτέλεσης: 5% επί της εκτιμώμενης αξίας προ ΦΠΑ.
Συμβατική προθεσμία εκτέλεσης: 120 ημερολογιακές ημέρες. Ποινική ρήτρα καθυστέρησης: 0,10% ημερησίως.
Υποχρεωτική αυτοψία εργοταξίου με θεώρηση από την Τεχνική Υπηρεσία τουλάχιστον 5 ημέρες πριν την υποβολή, επί ποινή αποκλεισμού.`;

export const TenderAnalyzer: React.FC = () => {
  const [tenderText, setTenderText] = useState("");
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TenderAnalysisResult | null>(null);
  const [checkedItems, setCheckedItems] = useState<Record<number, boolean>>({});

  const handleAnalyze = async () => {
    if (!tenderText.trim()) return;
    setIsAnalyzing(true);
    setError(null);
    setCheckedItems({});
    try {
      const res = await fetch("/api/ai/analyze-tender", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenderText }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Αποτυχία ανάλυσης διακήρυξης.");
      }
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Άγνωστο σφάλμα.");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const toggleCheck = (idx: number) => {
    setCheckedItems((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Έλεγχος Διακήρυξης & ΕΣΥ (AI)
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Επικολλήστε αποσπάσματα διακήρυξης ή συγγραφής υποχρεώσεων για άμεση εξαγωγή προθεσμιών, εγγυητικών, παγίδων αποκλεισμού και λίστας ελέγχου.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setTenderText(SAMPLE_TENDER)}
          className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          Φόρτωση Δείγματος Διακήρυξης
        </button>
      </div>

      {/* Input Panel */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <label className="block text-xs font-semibold text-slate-700">
          Κείμενο Διακήρυξης / Τεχνικών Προδιαγραφών
        </label>
        <textarea
          rows={7}
          value={tenderText}
          onChange={(e) => setTenderText(e.target.value)}
          placeholder="Επικολλήστε εδώ το κείμενο από το PDF της διακήρυξης (άρθρα συμμετοχής, προϋπολογισμό, εγγυητικές, προθεσμίες, ΕΣΥ)..."
          className="mt-2 w-full rounded-lg border border-slate-200 p-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none"
        />

        {error && (
          <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-700">
            {error}
          </div>
        )}

        <div className="mt-4 flex items-center justify-between">
          <span className="text-xs text-slate-500">
            Εντοπισμός κριτηρίων Ν. 4412/2016 & ΕΣΗΔΗΣ
          </span>
          <button
            type="button"
            onClick={handleAnalyze}
            disabled={isAnalyzing || tenderText.trim().length < 20}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-800 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-900 disabled:opacity-50"
          >
            {isAnalyzing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            <span>{isAnalyzing ? "Ανάλυση σε εξέλιξη..." : "Ανάλυση Διακήρυξης"}</span>
          </button>
        </div>
      </div>

      {/* Results */}
      {result && (
        <div className="space-y-6">
          {/* Summary & Core Terms */}
          <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-5 lg:grid-cols-4">
            <div className="lg:col-span-4 border-b border-slate-100 pb-4">
              <div className="text-xs font-semibold text-slate-500">Σύνοψη Αντικειμένου</div>
              <p className="mt-1 text-sm leading-relaxed text-slate-900">{result.summary}</p>
            </div>
            <div>
              <div className="text-xs font-medium text-slate-500">Εκτιμώμενη Αξία</div>
              <div className="mt-1 text-sm font-semibold text-slate-900">{result.estimatedBudget}</div>
            </div>
            <div>
              <div className="text-xs font-medium text-slate-500">Κριτήριο Ανάθεσης</div>
              <div className="mt-1 text-sm font-semibold text-slate-900">{result.awardCriterion}</div>
            </div>
            <div>
              <div className="text-xs font-medium text-slate-500">Εγγύηση Συμμετοχής</div>
              <div className="mt-1 text-sm font-semibold text-slate-900">{result.guaranteeParticipation}</div>
            </div>
            <div>
              <div className="text-xs font-medium text-slate-500">Εγγύηση Καλής Εκτέλεσης</div>
              <div className="mt-1 text-sm font-semibold text-slate-900">{result.guaranteePerformance}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Risks & Traps */}
            <div className="rounded-xl border border-red-200 bg-white p-5">
              <div className="flex items-center gap-2 text-sm font-bold text-red-700">
                <AlertTriangle className="h-4 w-4" />
                <span>Σημεία Προσοχής & Παγίδες Αποκλεισμού</span>
              </div>
              <ul className="mt-3 space-y-2.5 text-sm text-slate-800">
                {result.risksAndTraps.map((item, idx) => (
                  <li key={idx} className="border-b border-slate-100 pb-2 last:border-none last:pb-0">
                    {item}
                  </li>
                ))}
              </ul>
            </div>

            {/* Interactive Submission Checklist */}
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="text-sm font-bold text-slate-900">
                Λίστα Ελέγχου Φακέλου Προσφοράς
              </div>
              <div className="mt-3 space-y-2">
                {result.submissionChecklist.map((item, idx) => {
                  const done = !!checkedItems[idx];
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => toggleCheck(idx)}
                      className="flex w-full items-start gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-slate-50"
                    >
                      {done ? (
                        <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                      ) : (
                        <Square className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                      )}
                      <span className={done ? "text-slate-400 line-through" : "text-slate-800"}>
                        {item}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Deadlines */}
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="text-sm font-bold text-slate-900">Κρίσιμες Προθεσμίες</div>
              <ul className="mt-3 space-y-2 text-sm text-slate-700">
                {result.deadlines.map((d, idx) => (
                  <li key={idx} className="border-b border-slate-100 pb-2 last:border-none last:pb-0">
                    {d}
                  </li>
                ))}
              </ul>
            </div>

            {/* Qualifications */}
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="text-sm font-bold text-slate-900">
                Απαιτούμενη Τάξη ΜΕΕΠ / Πιστοποιήσεις
              </div>
              <ul className="mt-3 space-y-2 text-sm text-slate-700">
                {result.requiredQualifications.map((q, idx) => (
                  <li key={idx} className="border-b border-slate-100 pb-2 last:border-none last:pb-0">
                    {q}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
