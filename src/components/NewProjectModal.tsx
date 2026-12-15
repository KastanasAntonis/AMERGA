import React, { useState } from "react";
import { X, FileSpreadsheet, Activity } from "lucide-react";
import type { OrganizationSettings, ProjectPhase, ProjectStatus, PublicWorkProject } from "../types/publicWorks";

interface NewProjectModalProps {
  isOpen: boolean;
  organization: OrganizationSettings;
  onClose: () => void;
  onCreate: (project: PublicWorkProject) => void;
}

type CreationMode = "study" | "monitoring";

export const NewProjectModal: React.FC<NewProjectModalProps> = ({
  isOpen,
  organization,
  onClose,
  onCreate,
}) => {
  const today = new Date().toISOString().split("T")[0];
  const [creationMode, setCreationMode] = useState<CreationMode>("study");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<PublicWorkProject["category"]>("Οδοποιία");
  const [phase, setPhase] = useState<ProjectPhase>("Εκτέλεση Εργασιών");
  const [authority, setAuthority] = useState(organization.name);
  const [khmdisCode, setKhmdisCode] = useState("");
  const [esidisCode, setEsidisCode] = useState("");
  const [supervisor, setSupervisor] = useState(organization.defaultSupervisor);
  const [studyBudget, setStudyBudget] = useState("150000");
  const [discountPercent, setDiscountPercent] = useState("0");
  const [durationDays, setDurationDays] = useState("180");
  const [contractDate, setContractDate] = useState(today);
  const [status, setStatus] = useState<ProjectStatus>("Ενεργό");

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    const isMonitoring = creationMode === "monitoring";
    const days = isMonitoring ? Math.max(1, Number(durationDays) || 180) : 180;
    const baseDate = isMonitoring ? contractDate || today : today;
    const start = new Date(baseDate);
    const end = new Date(start);
    end.setDate(end.getDate() + days);
    const endDateStr = end.toISOString().split("T")[0];

    const installDue = new Date(start);
    installDue.setDate(installDue.getDate() + 15);

    const resolvedPhase: ProjectPhase = isMonitoring ? phase : "Μελέτη & Τεύχη";
    const resolvedStatus: ProjectStatus = isMonitoring ? status : "Ενεργό";

    const newProject: PublicWorkProject = {
      id: `proj-${Date.now()}`,
      title: title.trim(),
      category,
      authority: authority.trim() || organization.name,
      khmdisCode: khmdisCode.trim(),
      esidisCode: esidisCode.trim(),
      cpv: "45000000-7 (Κατασκευαστικές εργασίες)",
      contractor: "",
      contractorAfm: "",
      supervisor: supervisor.trim() || organization.defaultSupervisor,
      studyBudget: isMonitoring ? Math.max(0, Number(studyBudget) || 0) : 0,
      discountPercent: isMonitoring ? Math.min(99, Math.max(0, Number(discountPercent) || 0)) : 0,
      geoePercent: organization.defaultGeoePercent,
      geoeIncludedInPrices: false,
      contingenciesPercent: 9,
      vatPercent: organization.defaultVatPercent,
      withholdingPercent: organization.defaultWithholdingPercent,
      contractDate: baseDate,
      endDate: endDateStr,
      durationDays: days,
      status: resolvedStatus,
      phase: resolvedPhase,
      accountNumber: 1,
      boqItems: [],
      measurements: [],
      milestones: [
        {
          id: `ms-${Date.now()}-1`,
          title: "Σύνταξη Μελέτης & Τευχών Δημοπράτησης",
          articleRef: "Ν. 4412/2016",
          dueDate: baseDate,
          status: resolvedPhase === "Μελέτη & Τεύχη" ? "Σε Εξέλιξη" : "Ολοκληρώθηκε",
          notes: "Αυτόματη καταχώριση κατά τη δημιουργία έργου.",
        },
        {
          id: `ms-${Date.now()}-2`,
          title: "Υποβολή Χρονοδιαγράμματος Εργασιών",
          articleRef: "Άρθρο 145 Ν. 4412/2016",
          dueDate: installDue.toISOString().split("T")[0],
          status: "Εκκρεμεί",
          notes: "Υποβάλλεται από τον ανάδοχο προς έγκριση.",
        },
        {
          id: `ms-${Date.now()}-3`,
          title: "Συμβατική Περαίωση Εργασιών",
          articleRef: "Άρθρο 168 Ν. 4412/2016",
          dueDate: endDateStr,
          status: "Εκκρεμεί",
          notes: `Συμβατική προθεσμία ${days} ημερών.`,
        },
      ],
      savedDocuments: [],
    };

    onCreate(newProject);
    setCreationMode("study");
    setTitle("");
    setKhmdisCode("");
    setEsidisCode("");
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex items-start justify-between border-b border-slate-200 pb-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Καταχώριση Νέου Δημοσίου Έργου</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Επιλέξτε αν συντάσσετε νέα μελέτη (ο προϋπολογισμός προκύπτει από τη μελέτη) ή αν παρακολουθείτε άλλο έργο.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {/* Mode Switcher */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setCreationMode("study")}
              className={`flex items-start gap-3 rounded-lg border p-3.5 text-left transition-colors ${
                creationMode === "study"
                  ? "border-blue-800 bg-blue-50/70"
                  : "border-slate-200 bg-white hover:bg-slate-50"
              }`}
            >
              <FileSpreadsheet
                className={`mt-0.5 h-4 w-4 shrink-0 ${
                  creationMode === "study" ? "text-blue-800" : "text-slate-400"
                }`}
              />
              <div>
                <div className="text-xs font-bold text-slate-900">
                  Νέα Μελέτη Έργου (Προεπιλογή)
                </div>
                <div className="mt-0.5 text-[11px] text-slate-600">
                  Ο προϋπολογισμός υπολογίζεται αυτόματα από τα άρθρα & τις προμετρήσεις της μελέτης.
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setCreationMode("monitoring")}
              className={`flex items-start gap-3 rounded-lg border p-3.5 text-left transition-colors ${
                creationMode === "monitoring"
                  ? "border-blue-800 bg-blue-50/70"
                  : "border-slate-200 bg-white hover:bg-slate-50"
              }`}
            >
              <Activity
                className={`mt-0.5 h-4 w-4 shrink-0 ${
                  creationMode === "monitoring" ? "text-blue-800" : "text-slate-400"
                }`}
              />
              <div>
                <div className="text-xs font-bold text-slate-900">
                  Παρακολούθηση Άλλου Έργου
                </div>
                <div className="mt-0.5 text-[11px] text-slate-600">
                  Δηλώνετε υφιστάμενο προϋπολογισμό, έκπτωση & φάση σύμβασης (ο ανάδοχος ορίζεται στην παρακολούθηση).
                </div>
              </div>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700">Τίτλος Έργου *</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="π.χ. Ασφαλτόστρωση & Ανάπλαση Οδού Ελευθερίας"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Κατηγορία Έργου</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as PublicWorkProject["category"])}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
              >
                <option value="Οδοποιία">Οδοποιία</option>
                <option value="Κτιριακά">Κτιριακά</option>
                <option value="Υδραυλικά">Υδραυλικά</option>
                <option value="Η/Μ & Φωτισμός">Η/Μ & Φωτισμός</option>
                <option value="Περιβάλλων Χώρος">Περιβάλλων Χώρος</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Αναθέτουσα Αρχή / Φορέας</label>
              <input
                type="text"
                value={authority}
                onChange={(e) => setAuthority(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Επιβλέπων / Μελετητής Μηχανικός</label>
              <input
                type="text"
                value={supervisor}
                onChange={(e) => setSupervisor(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Κωδικός ΚΗΜΔΗΣ / ΑΔΑΜ</label>
              <input
                type="text"
                value={khmdisCode}
                onChange={(e) => setKhmdisCode(e.target.value)}
                placeholder="Προαιρετικό · π.χ. 26SYMV015..."
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Αριθμός ΕΣΗΔΗΣ</label>
              <input
                type="text"
                value={esidisCode}
                onChange={(e) => setEsidisCode(e.target.value)}
                placeholder="Προαιρετικό · π.χ. ΕΣΗΔΗΣ-260112"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
              />
            </div>
          </div>

          {creationMode === "study" ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
              <span className="font-semibold text-slate-900">Αυτόματος Προϋπολογισμός Μελέτης:</span>{" "}
              Το έργο ξεκινά με <span className="font-mono font-semibold">0,00 €</span> στη φάση{" "}
              <span className="font-semibold">Μελέτη & Τεύχη</span> και ο προϋπολογισμός διαμορφώνεται αυτόματα από τα άρθρα και τις προμετρήσεις που θα προσθέσετε.
            </div>
          ) : (
            <div className="space-y-4 rounded-lg border border-slate-200 bg-slate-50/70 p-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Φάση Έργου</label>
                  <select
                    value={phase}
                    onChange={(e) => setPhase(e.target.value as ProjectPhase)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
                  >
                    <option value="Δημοπράτηση (ΕΣΗΔΗΣ)">Δημοπράτηση (ΕΣΗΔΗΣ)</option>
                    <option value="Ανάθεση / Υπογραφή">Ανάθεση / Υπογραφή</option>
                    <option value="Εκτέλεση Εργασιών">Εκτέλεση Εργασιών</option>
                    <option value="Α.Π.Ε. / Επιμετρήσεις">Α.Π.Ε. / Επιμετρήσεις</option>
                    <option value="Προσωρινή / Οριστική Παραλαβή">Προσωρινή / Οριστική Παραλαβή</option>
                    <option value="Μελέτη & Τεύχη">Μελέτη & Τεύχη</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Κατάσταση</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as ProjectStatus)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
                  >
                    <option value="Ενεργό">Ενεργό</option>
                    <option value="Σε Δημοπράτηση">Σε Δημοπράτηση</option>
                    <option value="Αναμονή Υπογραφής">Αναμονή Υπογραφής</option>
                    <option value="Ολοκληρωμένο">Ολοκληρωμένο</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Προϋπ/σμός Μελέτης (€)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={studyBudget}
                    onChange={(e) => setStudyBudget(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-800 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Έκπτωση (%)</label>
                  <input
                    type="number"
                    min="0"
                    max="99"
                    step="0.1"
                    value={discountPercent}
                    onChange={(e) => setDiscountPercent(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-800 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Ημ/νία Σύμβασης</label>
                  <input
                    type="date"
                    value={contractDate}
                    onChange={(e) => setContractDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Διάρκεια (ημέρες)</label>
                  <input
                    type="number"
                    min="1"
                    value={durationDays}
                    onChange={(e) => setDurationDays(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-800 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Ακύρωση
            </button>
            <button
              type="submit"
              className="rounded-lg bg-blue-800 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-900"
            >
              {creationMode === "study" ? "Έναρξη Μελέτης" : "Αποθήκευση Έργου"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
