import React, { useEffect, useMemo, useState } from "react";
import {
  Sparkles,
  Loader2,
  AlertTriangle,
  CheckSquare,
  Square,
  Eye,
  ExternalLink,
  Trash2,
  Copy,
  Check,
  Search,
} from "lucide-react";
import type { TenderAnalysisResult } from "../types/publicWorks";

const WATCHLIST_STORAGE_KEY = "amerga_watched_tenders_v1";

type WatchStatus =
  | "Υπό Παρακολούθηση"
  | "Επικείμενη Προθεσμία"
  | "Σε Αξιολόγηση"
  | "Υπογράφηκε"
  | "Ολοκληρώθηκε";

const WATCH_STATUSES: WatchStatus[] = [
  "Υπό Παρακολούθηση",
  "Επικείμενη Προθεσμία",
  "Σε Αξιολόγηση",
  "Υπογράφηκε",
  "Ολοκληρώθηκε",
];

interface WatchedTender {
  id: string;
  tenderNumber: string;
  contractNumber: string;
  title: string;
  authority: string;
  deadline: string;
  url: string;
  notes: string;
  status: WatchStatus;
  createdAt: string;
}

function loadWatchedTenders(): WatchedTender[] {
  try {
    const raw = localStorage.getItem(WATCHLIST_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function getSafeExternalUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function getDaysUntil(dateStr: string): number | null {
  if (!dateStr) return null;
  const target = new Date(dateStr);
  if (Number.isNaN(target.getTime())) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  target.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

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
  const [activeMode, setActiveMode] = useState<"watch" | "ai">("watch");

  // Watchlist state
  const [watched, setWatched] = useState<WatchedTender[]>(loadWatchedTenders);
  const [tenderNumber, setTenderNumber] = useState("");
  const [contractNumber, setContractNumber] = useState("");
  const [watchTitle, setWatchTitle] = useState("");
  const [watchAuthority, setWatchAuthority] = useState("");
  const [watchDeadline, setWatchDeadline] = useState("");
  const [watchUrl, setWatchUrl] = useState("");
  const [watchNotes, setWatchNotes] = useState("");
  const [watchError, setWatchError] = useState<string | null>(null);
  const [watchSearch, setWatchSearch] = useState("");
  const [watchStatusFilter, setWatchStatusFilter] = useState<string>("ALL");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // AI analyzer state
  const [tenderText, setTenderText] = useState("");
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TenderAnalysisResult | null>(null);
  const [checkedItems, setCheckedItems] = useState<Record<number, boolean>>({});

  useEffect(() => {
    try {
      localStorage.setItem(WATCHLIST_STORAGE_KEY, JSON.stringify(watched));
    } catch {
      // ignore storage errors
    }
  }, [watched]);

  const handleAddWatch = (e: React.FormEvent) => {
    e.preventDefault();
    setWatchError(null);
    const tNum = tenderNumber.trim();
    const cNum = contractNumber.trim();
    if (!tNum && !cNum) {
      setWatchError("Συμπληρώστε Αρ. Διακήρυξης ή Αρ. Σύμβασης για να ξεκινήσει η παρακολούθηση.");
      return;
    }
    if (watchUrl.trim() && !getSafeExternalUrl(watchUrl)) {
      setWatchError("Ο σύνδεσμος πρέπει να ξεκινά με https:// ή http://");
      return;
    }
    const entry: WatchedTender = {
      id: `wt-${Date.now()}`,
      tenderNumber: tNum,
      contractNumber: cNum,
      title: watchTitle.trim() || (tNum ? `Διακήρυξη ${tNum}` : `Σύμβαση ${cNum}`),
      authority: watchAuthority.trim(),
      deadline: watchDeadline,
      url: watchUrl.trim(),
      notes: watchNotes.trim(),
      status: cNum && !tNum ? "Υπογράφηκε" : "Υπό Παρακολούθηση",
      createdAt: new Date().toLocaleDateString("el-GR"),
    };
    setWatched((prev) => [entry, ...prev]);
    setTenderNumber("");
    setContractNumber("");
    setWatchTitle("");
    setWatchAuthority("");
    setWatchDeadline("");
    setWatchUrl("");
    setWatchNotes("");
  };

  const handleCopyCode = async (id: string, value: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // ignore
    }
  };

  const filteredWatched = useMemo(() => {
    const q = watchSearch.trim().toLowerCase();
    return watched.filter((item) => {
      if (watchStatusFilter !== "ALL" && item.status !== watchStatusFilter) return false;
      if (!q) return true;
      return (
        item.tenderNumber.toLowerCase().includes(q) ||
        item.contractNumber.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.authority.toLowerCase().includes(q) ||
        item.notes.toLowerCase().includes(q)
      );
    });
  }, [watched, watchSearch, watchStatusFilter]);

  const upcomingCount = useMemo(
    () =>
      watched.filter((w) => {
        if (w.status === "Ολοκληρώθηκε") return false;
        const d = getDaysUntil(w.deadline);
        return d !== null && d >= 0 && d <= 14;
      }).length,
    [watched]
  );

  const signedCount = useMemo(
    () => watched.filter((w) => w.status === "Υπογράφηκε").length,
    [watched]
  );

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

  const statusTone = (status: WatchStatus) => {
    switch (status) {
      case "Επικείμενη Προθεσμία":
        return "text-amber-800 border-amber-300 bg-amber-50";
      case "Υπογράφηκε":
        return "text-emerald-800 border-emerald-300 bg-emerald-50";
      case "Ολοκληρώθηκε":
        return "text-slate-600 border-slate-300 bg-slate-100";
      case "Σε Αξιολόγηση":
        return "text-violet-800 border-violet-300 bg-violet-50";
      default:
        return "text-blue-900 border-blue-200 bg-blue-50";
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Έλεγχος & Παρακολούθηση Διακηρύξεων
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Καταχωρίστε Αρ. Διακήρυξης (ΕΣΗΔΗΣ) ή Αρ. Σύμβασης (ΚΗΜΔΗΣ) για παρακολούθηση υφιστάμενων διαδικασιών ή αναλύστε κείμενο διακήρυξης με AI.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setActiveMode("watch")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeMode === "watch"
                ? "bg-blue-800 text-white"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <Eye className="h-3.5 w-3.5" />
            <span>Παρακολούθηση ({watched.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveMode("ai")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeMode === "ai"
                ? "bg-blue-800 text-white"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Ανάλυση Κειμένου (AI)</span>
          </button>
        </div>
      </div>

      {activeMode === "watch" ? (
        <div className="space-y-5">
          {/* Add Existing Tender / Contract Form */}
          <form
            onSubmit={handleAddWatch}
            className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">
                Προσθήκη Υφιστάμενης Διακήρυξης ή Σύμβασης σε Παρακολούθηση
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <a
                  href="https://portal.eprocurement.gov.gr"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <span>ΚΗΜΔΗΣ</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
                <a
                  href="https://www.promitheus.gov.gr"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <span>ΕΣΗΔΗΣ</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Αρ. Διακήρυξης (ΕΣΗΔΗΣ)
                </label>
                <input
                  type="text"
                  value={tenderNumber}
                  onChange={(e) => setTenderNumber(e.target.value)}
                  placeholder="π.χ. 345129"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Αρ. Σύμβασης / ΑΔΑΜ (ΚΗΜΔΗΣ)
                </label>
                <input
                  type="text"
                  value={contractNumber}
                  onChange={(e) => setContractNumber(e.target.value)}
                  placeholder="π.χ. 26SYMV014829..."
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Τίτλος / Αντικείμενο
                </label>
                <input
                  type="text"
                  value={watchTitle}
                  onChange={(e) => setWatchTitle(e.target.value)}
                  placeholder="π.χ. Ασφαλτόστρωση Οδών..."
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Αναθέτουσα Αρχή / Φορέας
                </label>
                <input
                  type="text"
                  value={watchAuthority}
                  onChange={(e) => setWatchAuthority(e.target.value)}
                  placeholder="π.χ. Δήμος..."
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="sm:col-span-3">
                <label className="block text-xs font-semibold text-slate-700">
                  Προθεσμία / Ημ/νία Λήξης
                </label>
                <input
                  type="date"
                  value={watchDeadline}
                  onChange={(e) => setWatchDeadline(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="block text-xs font-semibold text-slate-700">
                  Σύνδεσμος URL (προαιρετικό)
                </label>
                <input
                  type="url"
                  value={watchUrl}
                  onChange={(e) => setWatchUrl(e.target.value)}
                  placeholder="https://..."
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs font-semibold text-slate-700">
                  Σημειώσεις
                </label>
                <input
                  type="text"
                  value={watchNotes}
                  onChange={(e) => setWatchNotes(e.target.value)}
                  placeholder="π.χ. Αυτοψία, εγγυητική..."
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2 flex items-end">
                <button
                  type="submit"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-900 whitespace-nowrap"
                >
                  <Eye className="h-4 w-4" />
                  <span>Παρακολούθηση</span>
                </button>
              </div>
            </div>

            {watchError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-700">
                {watchError}
              </div>
            )}
          </form>

          {/* Compact Summary Strip */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
              <div className="text-xs font-medium text-slate-500">Σύνολο σε Παρακολούθηση</div>
              <div className="mt-0.5 text-2xl font-bold text-slate-900 tabular-nums">
                {watched.length}
              </div>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/50 px-4 py-3">
              <div className="text-xs font-medium text-amber-800">Επικείμενες Προθεσμίες (≤14 ημ.)</div>
              <div className="mt-0.5 text-2xl font-bold text-amber-900 tabular-nums">
                {upcomingCount}
              </div>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 px-4 py-3">
              <div className="text-xs font-medium text-emerald-800">Υπογεγραμμένες Συμβάσεις</div>
              <div className="mt-0.5 text-2xl font-bold text-emerald-900 tabular-nums">
                {signedCount}
              </div>
            </div>
          </div>

          {/* Search & Filter */}
          {watched.length > 0 && (
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={watchSearch}
                  onChange={(e) => setWatchSearch(e.target.value)}
                  placeholder="Αναζήτηση με Αρ. Διακήρυξης, Αρ. Σύμβασης, τίτλο ή φορέα..."
                  className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
                />
              </div>
              <select
                value={watchStatusFilter}
                onChange={(e) => setWatchStatusFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
              >
                <option value="ALL">Όλες οι καταστάσεις</option>
                {WATCH_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Watchlist Table */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            {filteredWatched.length === 0 ? (
              <div className="px-6 py-10 text-center text-sm text-slate-500">
                {watched.length === 0
                  ? "Δεν παρακολουθείτε ακόμη καμία διακήρυξη ή σύμβαση. Συμπληρώστε παραπάνω τον Αρ. Διακήρυξης ή τον Αρ. Σύμβασης και πατήστε «Παρακολούθηση»."
                  : "Δεν βρέθηκαν εγγραφές με τα τρέχοντα φίλτρα."}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="px-4 py-3">Κωδικοί</th>
                      <th className="px-4 py-3">Τίτλος / Φορέας & Σημειώσεις</th>
                      <th className="px-4 py-3 whitespace-nowrap">Προθεσμία</th>
                      <th className="px-4 py-3">Κατάσταση</th>
                      <th className="px-4 py-3 text-right">Σύνδεσμοι</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-sm">
                    {filteredWatched.map((item) => {
                      const days = getDaysUntil(item.deadline);
                      const safeUrl = getSafeExternalUrl(item.url);
                      return (
                        <tr key={item.id} className="hover:bg-slate-50/70 align-top">
                          <td className="px-4 py-3 space-y-1.5 whitespace-nowrap">
                            {item.tenderNumber && (
                              <div className="flex items-center gap-1.5">
                                <span className="text-[11px] font-semibold text-slate-500">
                                  Διακ.:
                                </span>
                                <span className="font-mono text-xs font-bold text-slate-900">
                                  {item.tenderNumber}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleCopyCode(`${item.id}-t`, item.tenderNumber)
                                  }
                                  className="text-slate-400 hover:text-blue-800"
                                  title="Αντιγραφή Αρ. Διακήρυξης"
                                >
                                  {copiedId === `${item.id}-t` ? (
                                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              </div>
                            )}
                            {item.contractNumber && (
                              <div className="flex items-center gap-1.5">
                                <span className="text-[11px] font-semibold text-slate-500">
                                  Σύμβ.:
                                </span>
                                <span className="font-mono text-xs font-bold text-emerald-800">
                                  {item.contractNumber}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleCopyCode(`${item.id}-c`, item.contractNumber)
                                  }
                                  className="text-slate-400 hover:text-blue-800"
                                  title="Αντιγραφή Αρ. Σύμβασης"
                                >
                                  {copiedId === `${item.id}-c` ? (
                                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              </div>
                            )}
                            <div className="text-[10.5px] text-slate-400">
                              Καταχώριση: {item.createdAt}
                            </div>
                          </td>
                          <td className="px-4 py-3 min-w-[220px]">
                            <div className="font-semibold text-slate-900">{item.title}</div>
                            {item.authority && (
                              <div className="text-xs text-slate-600">{item.authority}</div>
                            )}
                            <input
                              type="text"
                              value={item.notes}
                              onChange={(e) =>
                                setWatched((prev) =>
                                  prev.map((w) =>
                                    w.id === item.id ? { ...w, notes: e.target.value } : w
                                  )
                                )
                              }
                              placeholder="Προσθήκη σημείωσης..."
                              className="mt-1.5 w-full rounded border border-transparent bg-transparent px-1.5 py-0.5 text-xs text-slate-600 hover:border-slate-200 hover:bg-white focus:border-blue-800 focus:bg-white focus:outline-none"
                            />
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            {item.deadline ? (
                              <div>
                                <div className="font-mono text-xs font-semibold text-slate-800">
                                  {new Date(item.deadline).toLocaleDateString("el-GR")}
                                </div>
                                {days !== null && item.status !== "Ολοκληρώθηκε" && (
                                  <div
                                    className={`mt-0.5 text-[11px] font-semibold ${
                                      days < 0
                                        ? "text-red-700"
                                        : days <= 7
                                          ? "text-amber-700"
                                          : "text-slate-500"
                                    }`}
                                  >
                                    {days < 0
                                      ? `Έληξε πριν ${Math.abs(days)} ημ.`
                                      : days === 0
                                        ? "Λήγει σήμερα!"
                                        : `Σε ${days} ημέρες`}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <select
                              value={item.status}
                              onChange={(e) =>
                                setWatched((prev) =>
                                  prev.map((w) =>
                                    w.id === item.id
                                      ? { ...w, status: e.target.value as WatchStatus }
                                      : w
                                  )
                                )
                              }
                              className={`rounded-md border px-2 py-1 text-xs font-semibold focus:outline-none ${statusTone(
                                item.status
                              )}`}
                            >
                              {WATCH_STATUSES.map((st) => (
                                <option key={st} value={st}>
                                  {st}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {safeUrl && (
                                <a
                                  href={safeUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="rounded border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-900 hover:bg-blue-100"
                                >
                                  Άνοιγμα
                                </a>
                              )}
                              <a
                                href="https://portal.eprocurement.gov.gr"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                                title="Αναζήτηση στο ΚΗΜΔΗΣ"
                              >
                                ΚΗΜΔΗΣ
                              </a>
                              <a
                                href="https://www.promitheus.gov.gr"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                                title="Αναζήτηση στο ΕΣΗΔΗΣ"
                              >
                                ΕΣΗΔΗΣ
                              </a>
                              <button
                                type="button"
                                onClick={() =>
                                  setWatched((prev) => prev.filter((w) => w.id !== item.id))
                                }
                                className="p-1.5 text-slate-400 hover:text-red-600"
                                title="Αφαίρεση από παρακολούθηση"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="flex justify-end">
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
                {isAnalyzing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                <span>{isAnalyzing ? "Ανάλυση σε εξέλιξη..." : "Ανάλυση Διακήρυξης"}</span>
              </button>
            </div>
          </div>

          {/* Results */}
          {result && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-5 lg:grid-cols-4">
                <div className="lg:col-span-4 border-b border-slate-100 pb-4">
                  <div className="text-xs font-semibold text-slate-500">Σύνοψη Αντικειμένου</div>
                  <p className="mt-1 text-sm leading-relaxed text-slate-900">{result.summary}</p>
                </div>
                <div>
                  <div className="text-xs font-medium text-slate-500">Εκτιμώμενη Αξία</div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">
                    {result.estimatedBudget}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-medium text-slate-500">Κριτήριο Ανάθεσης</div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">
                    {result.awardCriterion}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-medium text-slate-500">Εγγύηση Συμμετοχής</div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">
                    {result.guaranteeParticipation}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-medium text-slate-500">Εγγύηση Καλής Εκτέλεσης</div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">
                    {result.guaranteePerformance}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div className="rounded-xl border border-red-200 bg-white p-5">
                  <div className="flex items-center gap-2 text-sm font-bold text-red-700">
                    <AlertTriangle className="h-4 w-4" />
                    <span>Σημεία Προσοχής & Παγίδες Αποκλεισμού</span>
                  </div>
                  <ul className="mt-3 space-y-2.5 text-sm text-slate-800">
                    {result.risksAndTraps.map((item, idx) => (
                      <li
                        key={idx}
                        className="border-b border-slate-100 pb-2 last:border-none last:pb-0"
                      >
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>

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

                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-sm font-bold text-slate-900">Κρίσιμες Προθεσμίες</div>
                  <ul className="mt-3 space-y-2 text-sm text-slate-700">
                    {result.deadlines.map((d, idx) => (
                      <li
                        key={idx}
                        className="border-b border-slate-100 pb-2 last:border-none last:pb-0"
                      >
                        {d}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-sm font-bold text-slate-900">
                    Απαιτούμενη Τάξη ΜΕΕΠ / Πιστοποιήσεις
                  </div>
                  <ul className="mt-3 space-y-2 text-sm text-slate-700">
                    {result.requiredQualifications.map((q, idx) => (
                      <li
                        key={idx}
                        className="border-b border-slate-100 pb-2 last:border-none last:pb-0"
                      >
                        {q}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
